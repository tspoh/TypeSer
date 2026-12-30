-- UI projection. Admission, RLS and write/delete triggers remain authoritative.
CREATE SEQUENCE IF NOT EXISTS a_capability_epoch;
REVOKE ALL ON SEQUENCE a_capability_epoch FROM PUBLIC, r1_runtime;

-- The sequence allocates without a hot row. The marker becomes visible together
-- with the change; commits can occur in a different order from allocation.
CREATE TABLE IF NOT EXISTS a_capability_change (
    transaction_id xid8 PRIMARY KEY,
    revision bigint NOT NULL DEFAULT nextval('a_capability_epoch')
);
REVOKE ALL ON a_capability_change FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_invalidate_capabilities() RETURNS void LANGUAGE sql VOLATILE AS $$
    -- Old transactions can no longer commit out of order below the oldest active snapshot.
    DELETE FROM a_capability_change WHERE transaction_id < pg_snapshot_xmin(pg_current_snapshot())
        AND revision < (SELECT max(revision) FROM a_capability_change WHERE transaction_id < pg_snapshot_xmin(pg_current_snapshot()));
    INSERT INTO a_capability_change(transaction_id) VALUES (pg_current_xact_id()) ON CONFLICT(transaction_id) DO UPDATE SET revision=excluded.revision;
$$;

CREATE TABLE IF NOT EXISTS a_capability_command (
    site a_site_ref NOT NULL, code integer NOT NULL, modifies_data boolean NOT NULL, PRIMARY KEY (site,code)
);
REVOKE ALL ON a_capability_command FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_site_commands(in_site a_site_ref)
RETURNS TABLE(code integer, modifies_data boolean) LANGUAGE sql STABLE AS $$
    SELECT c.code,c.modifies_data FROM a_capability_command c WHERE c.site=in_site;
$$;

CREATE TABLE IF NOT EXISTS a_capability_report (
    site a_site_ref NOT NULL, code integer NOT NULL, report_code text NOT NULL,
    PRIMARY KEY (site,code), UNIQUE (site,report_code)
);
REVOKE ALL ON a_capability_report FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_site_reports(in_site a_site_ref)
RETURNS TABLE(code integer, report_code text) LANGUAGE sql STABLE AS $$
    SELECT r.code,r.report_code FROM a_capability_report r WHERE r.site=in_site;
$$;

-- A new publication replaces the previous configuration's optional hooks.
CREATE OR REPLACE PROCEDURE a_reset_capability_hooks() LANGUAGE plpgsql AS $reset$
BEGIN
    CREATE OR REPLACE FUNCTION on_resolve_capabilities(ctx a_ctx, defaults jsonb)
        RETURNS jsonb LANGUAGE plpgsql STABLE AS $$ BEGIN RETURN defaults || jsonb_build_object('object_types','[]'::jsonb); END $$;
    CREATE OR REPLACE FUNCTION on_read_shared_print_template(ctx a_ctx, template_code int)
        RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false';
    CREATE OR REPLACE FUNCTION on_resolve_object_capabilities(ctx a_ctx, type_name text, object_ref uuid)
        RETURNS jsonb LANGUAGE plpgsql STABLE AS $$ BEGIN RETURN NULL; END $$;
END $reset$;
DO $install$
BEGIN
    IF to_regprocedure('on_resolve_capabilities(a_ctx,jsonb)') IS NULL OR
       to_regprocedure('on_resolve_object_capabilities(a_ctx,text,uuid)') IS NULL THEN CALL a_reset_capability_hooks(); END IF;
    IF to_regprocedure('on_read_shared_print_template(a_ctx,integer)') IS NULL THEN
        CREATE FUNCTION on_read_shared_print_template(ctx a_ctx, template_code int)
            RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false';
    END IF;
END $install$;
REVOKE ALL ON PROCEDURE a_reset_capability_hooks() FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_capabilities_epoch(ctx a_ctx, admin boolean, writable boolean)
RETURNS text LANGUAGE sql STABLE AS $$
    SELECT md5(concat_ws('/',current_schema(),ctx.site,ctx.real_user_ref,ctx.current_user_ref,admin,writable,string_agg(revision::text,',' ORDER BY transaction_id)))
    FROM a_capability_change;
$$;

-- The list may open before its first visible row exists. Server-owned output can
-- additionally require a visible row when permission depends on row data.
CREATE OR REPLACE FUNCTION a_capability_can_read(relation oid, require_visible_row boolean)
RETURNS boolean LANGUAGE plpgsql STABLE AS $read$
DECLARE possible boolean; unconditional boolean;
BEGIN
    IF relation IS NULL OR NOT has_table_privilege('r1_runtime',relation,'SELECT') THEN RETURN false; END IF;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=relation) THEN RETURN true; END IF;
    WITH applicable AS (
        SELECT polpermissive, pg_get_expr(polqual,polrelid) AS qual FROM pg_policy
        WHERE polrelid=relation AND polcmd IN ('*','r') AND
            (0=ANY(polroles) OR EXISTS (SELECT FROM unnest(polroles) r WHERE r<>0 AND pg_has_role('r1_runtime',r,'USAGE')))
    )
    SELECT bool_or(polpermissive AND qual IS NOT NULL AND qual NOT IN ('false','NULL::boolean'))
               AND bool_and(polpermissive OR qual IS NULL OR qual NOT IN ('false','NULL::boolean')),
           bool_or(polpermissive AND qual='true') AND bool_and(polpermissive OR qual IS NULL OR qual='true')
        INTO possible,unconditional FROM applicable;
    IF possible IS NOT TRUE THEN RETURN false; END IF;
    IF NOT require_visible_row OR unconditional IS TRUE THEN RETURN true; END IF;
    RETURN a_execute_rls_register_array_query(format('SELECT EXISTS(SELECT FROM %s)',relation::regclass),
        current_schema(),ARRAY[]::text[])::boolean;
END $read$;

CREATE OR REPLACE FUNCTION a_capability_can_read(relation oid)
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT a_capability_can_read(relation,false) $$;

CREATE OR REPLACE FUNCTION a_capability_register_write(relation oid, operation "char")
RETURNS boolean LANGUAGE sql STABLE AS $write$
    WITH applicable AS (
        SELECT polpermissive, pg_get_expr(polqual,polrelid) AS qual,
            pg_get_expr(coalesce(polwithcheck,polqual),polrelid) AS check_qual
        FROM pg_policy WHERE polrelid=relation AND polcmd IN ('*',operation)
            AND (0=ANY(polroles) OR EXISTS (SELECT FROM unnest(polroles) r WHERE r<>0 AND pg_has_role('r1_runtime',r,'USAGE')))
    )
    SELECT has_table_privilege('r1_runtime',relation,CASE operation WHEN 'a' THEN 'INSERT' WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' END)
        AND (NOT (SELECT relrowsecurity FROM pg_class WHERE oid=relation) OR coalesce(
            (operation='a' OR (bool_or(polpermissive AND qual IS NOT NULL AND qual NOT IN ('false','NULL::boolean'))
                AND bool_and(polpermissive OR qual IS NULL OR qual NOT IN ('false','NULL::boolean')))) AND
            (operation='d' OR (bool_or(polpermissive AND check_qual IS NOT NULL AND check_qual NOT IN ('false','NULL::boolean'))
                AND bool_and(polpermissive OR check_qual IS NULL OR check_qual NOT IN ('false','NULL::boolean')))), false))
    FROM applicable;
$write$;

CREATE OR REPLACE FUNCTION a_capabilities(ctx a_ctx, known_epoch text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE
    admin boolean := a_reference_admin(ctx);
    writable boolean := a_runtime_write_refusal(ctx) IS NULL;
    epoch text;
    types jsonb;
    report_defaults jsonb;
    commands jsonb;
    system_mask int;
    resolved jsonb;
BEGIN
    epoch := a_capabilities_epoch(ctx,admin,writable);
    IF epoch = known_epoch THEN RETURN jsonb_build_object('epoch',epoch); END IF;

    SELECT coalesce(jsonb_object_agg(('x'||right(t.id,4))::bit(16)::int,
        CASE WHEN NOT a_capability_can_read(m.class_oid) THEN 0 ELSE 1 | CASE WHEN writable THEN
            (CASE WHEN t.kind IN ('md_info_register','md_accumulation_register','md_turnover_register','md_accounting_register') THEN 0
                  WHEN t.kind='md_independent_info_register' THEN
                      2*a_capability_register_write(m.class_oid,'a')::int | 4*a_capability_register_write(m.class_oid,'w')::int
                  ELSE 6 END)
            | CASE WHEN t.marked THEN 8 ELSE 0 END
            | CASE WHEN cardinality(m.before_delete) > 0 OR (t.kind='md_independent_info_register' AND a_capability_register_write(m.class_oid,'d')) THEN 16 ELSE 0 END
            | CASE WHEN t.kind = 'md_document' AND EXISTS (SELECT FROM a_type_field_map f WHERE
                f.owner_id=t.id AND f.field_type_typ='md_boolean' AND
                (f.field_name='posted$' OR (f.field_name='is_logged$' AND f.field_id='-10'))) THEN 96 ELSE 0 END
        ELSE 0 END END), '{}') INTO types
    FROM a_reference_tables() t JOIN a_type_map m USING(id) WHERE ctx.site=ANY(t.sites);
    SELECT types || coalesce(jsonb_object_agg(('x'||right(id,4))::bit(16)::int,
        a_capability_can_read(class_oid)::int),'{}') INTO types FROM a_type_map
    WHERE t_typ='t' AND typ='md_enum' AND ctx.site=ANY(sites);
    -- Published SKD reports participate in the unified capability snapshot with a fail-closed default
    -- (site administrators receive read access by default; all other users require explicit policy grant).
    SELECT types || coalesce(jsonb_object_agg(r.code,
        CASE WHEN ctx.current_user_ref IS NOT NULL THEN 1 ELSE 0 END),'{}'),
        coalesce(jsonb_object_agg(r.code, CASE WHEN admin THEN 1 ELSE 0 END),'{}')
        INTO types, report_defaults FROM a_site_reports(ctx.site) r;
    SELECT coalesce(jsonb_object_agg(code, CASE WHEN writable OR NOT modifies_data THEN 1 ELSE 0 END),'{}')
        INTO commands FROM a_site_commands(ctx.site);
    -- All functions (1) and Find references (4) browse data visible to the session.
    -- Delete marked objects (2) and Recalculate totals (8) are independent grants.
    system_mask := 1 | 4 | CASE WHEN admin AND writable THEN 2 | 8 ELSE 0 END;
    resolved := on_resolve_capabilities(ctx,jsonb_build_object('types',types || report_defaults,'commands',commands,'system',system_mask,'object_types','[]'::jsonb));
    -- Only published keys survive. Omitted grants in a configured policy fail closed.
    SELECT coalesce(jsonb_object_agg(key, CASE WHEN (coalesce((resolved->'types'->>key)::int,0) & 1)=0 THEN 0
        ELSE value::int & (resolved->'types'->>key)::int END), '{}')
        INTO types FROM jsonb_each_text(types);
    SELECT coalesce(jsonb_object_agg(key, value::int & coalesce((resolved->'commands'->>key)::int,0)), '{}')
        INTO commands FROM jsonb_each_text(commands);
    RETURN jsonb_build_object('epoch',epoch,'types',types,'commands',commands,
        'system',system_mask & coalesce((resolved->>'system')::int,0)) ||
        CASE WHEN resolved ? 'write_scopes' THEN jsonb_build_object('write_scopes',resolved->'write_scopes')
            ELSE '{}'::jsonb END ||
        CASE WHEN jsonb_typeof(resolved->'functional_options')='object' THEN jsonb_build_object('functional_options',resolved->'functional_options')
            ELSE '{}'::jsonb END ||
        CASE WHEN jsonb_typeof(resolved->'object_types')='array' THEN jsonb_build_object('object_types',
            (SELECT coalesce(jsonb_agg(key::int ORDER BY key::int),'[]') FROM jsonb_object_keys(types) key
             WHERE resolved->'object_types' @> jsonb_build_array(key::int))) ELSE '{}'::jsonb END;
END $$;

-- Legacy clients reject the whole snapshot when system exceeds seven.
-- Keep one mask for policies and authorization. Split only the wire response.
CREATE OR REPLACE FUNCTION a_www_capabilities(ctx a_ctx, known_epoch text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $wire$
DECLARE
    snapshot jsonb := a_capabilities(ctx,known_epoch);
    mask int := (snapshot->>'system')::int;
BEGIN
    IF mask > 7 THEN
        RETURN snapshot || jsonb_build_object('system',mask & 7,'system_ext',mask & ~7);
    END IF;
    RETURN snapshot;
END $wire$;
REVOKE ALL ON FUNCTION a_www_capabilities(a_ctx,text) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_object_capabilities(ctx a_ctx, type_id text, object_ref uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE
    decision jsonb;
BEGIN
    SELECT on_resolve_object_capabilities(ctx,m.type_name,object_ref) INTO decision FROM a_type_map m
        WHERE m.id=type_id AND ctx.site=ANY(m.sites);
    IF decision IS NULL THEN RETURN NULL; END IF;
    -- Instance grants are additional restrictions, intersected with the session's type mask.
    RETURN jsonb_strip_nulls(jsonb_build_object('mask',coalesce((decision->>'mask')::int,0) & 127,
        'reason',nullif(left(decision->>'reason',240),''), 'epoch',a_capabilities_epoch(ctx,a_reference_admin(ctx),a_runtime_write_refusal(ctx) IS NULL)));
END $$;

REVOKE ALL ON FUNCTION a_capability_register_write(oid,"char"), a_capability_can_read(oid), a_capability_can_read(oid,boolean), on_read_shared_print_template(a_ctx,int), a_invalidate_capabilities(), a_site_commands(a_site_ref), a_site_reports(a_site_ref), on_resolve_capabilities(a_ctx,jsonb),
    on_resolve_object_capabilities(a_ctx,text,uuid), a_capabilities_epoch(a_ctx,boolean,boolean), a_capabilities(a_ctx,text), a_object_capabilities(a_ctx,text,uuid)
    FROM PUBLIC, r1_runtime;
