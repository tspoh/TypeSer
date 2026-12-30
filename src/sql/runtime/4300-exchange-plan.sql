-- Exchange plans. The installer runs under the configuration owner with the
-- selected schema first and pg_temp last. No table here is a public API.
-- Persistent records are keyed by stable physical ids, never by a display name.
CREATE TABLE IF NOT EXISTS a_exchange_plan_binding (
    plan_type_id text PRIMARY KEY,
    plan_table_name text NOT NULL UNIQUE,
    this_node uuid NOT NULL UNIQUE,
    node_check oid,
    contract_id text,
    mapping jsonb NOT NULL DEFAULT '{}',
    dictionary uuid NOT NULL DEFAULT gen_random_uuid(),
    address text, partner text,
    number_mode text CHECK (number_mode IN ('greater','next','any')),
    descriptor jsonb, domains jsonb, local_names jsonb
);
CREATE TABLE IF NOT EXISTS a_exchange_plan_content (
    plan_type_id text NOT NULL,
    target_type_id text NOT NULL,
    target_table_name text NOT NULL,
    target_typ a_type_typ NOT NULL,
    auto_record text NOT NULL CHECK (auto_record IN ('allow','deny')),
    dependency_order smallint NOT NULL,
    chngr_table_name text NOT NULL,
    queue_oid oid NOT NULL,
    key_kind text NOT NULL CHECK (key_kind IN ('ref','info_key','recorder')),
    key_columns jsonb NOT NULL,
    PRIMARY KEY (plan_type_id,target_type_id)
);
-- Order belongs to the local plan. Its published content is replaced in
-- full, without reordering keys in a queue or elements in an issued file.
ALTER TABLE a_exchange_plan_content ADD COLUMN IF NOT EXISTS content_position integer;
CREATE INDEX IF NOT EXISTS a_exchange_by_target ON a_exchange_plan_content(target_type_id,plan_type_id);

-- Only data descriptors are retained. No code or expressions from a message.
CREATE TABLE IF NOT EXISTS a_exchange_type (
    id text PRIMARY KEY, name text NOT NULL UNIQUE, storage text NOT NULL,
    kind a_type_typ NOT NULL, application boolean NOT NULL, spec jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS a_exchange_field (
    owner_id text NOT NULL, id text NOT NULL, name text NOT NULL, type_id text NOT NULL,
    kind text NOT NULL, position integer NOT NULL, transferable boolean NOT NULL,
    spec jsonb NOT NULL,
    PRIMARY KEY (owner_id,id), UNIQUE (owner_id,name)
);
CREATE TABLE IF NOT EXISTS a_exchange_operation (
    trigger_id integer PRIMARY KEY CHECK (trigger_id>0),
    procedure_name text NOT NULL UNIQUE, direction text NOT NULL CHECK (direction IN ('export','import')),
    sites uuid[] NOT NULL, input_id text NOT NULL, output_id text NOT NULL,
    parameters jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS a_exchange_contract (
    plan_type_id text NOT NULL, contract_id text NOT NULL, descriptor jsonb NOT NULL,
    PRIMARY KEY(plan_type_id,contract_id)
);
CREATE TABLE IF NOT EXISTS a_exchange_peer (
    plan_type_id text NOT NULL, node_ref uuid NOT NULL, address text NOT NULL,
    state text NOT NULL CHECK (state IN ('local','preparing','prepared','committed','active',
        'frozen','closing','closed','retired','cancelling')),
    channel_id uuid UNIQUE, PRIMARY KEY (plan_type_id,node_ref), UNIQUE (plan_type_id,address)
);
CREATE TABLE IF NOT EXISTS a_exchange_channel (
    channel_id uuid PRIMARY KEY CHECK (channel_id <> '00000000-0000-0000-0000-000000000000'),
    plan_type_id text NOT NULL, peer uuid NOT NULL, local_node uuid NOT NULL, remote_node uuid,
    local_code text NOT NULL, remote_code text NOT NULL, contract_id text NOT NULL,
    number_mode text NOT NULL,
    op_id uuid NOT NULL UNIQUE, stage text NOT NULL,
    local_domains jsonb NOT NULL, remote_domains jsonb, prior_state text,
    acknowledged bigint NOT NULL DEFAULT 0, sent bigint NOT NULL DEFAULT 0, received bigint NOT NULL DEFAULT 0,
    closure jsonb, opened_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS a_exchange_node_map (
    channel_id uuid NOT NULL, plan_type_id text NOT NULL, node_ref uuid NOT NULL, address text NOT NULL,
    PRIMARY KEY(channel_id,plan_type_id,node_ref), UNIQUE(channel_id,plan_type_id,address)
);
CREATE TABLE IF NOT EXISTS a_exchange_acl (
    plan_type_id text NOT NULL, peer_code text NOT NULL, actor uuid NOT NULL, site uuid NOT NULL,
    rights text[] NOT NULL, PRIMARY KEY (plan_type_id,peer_code,actor,site)
);
-- Configuration administrators can suspend and resume a previously granted
-- capability without an implicit grant on the next publication.
CREATE TABLE IF NOT EXISTS a_exchange_suspension (
    plan_type_id text NOT NULL, peer_code text NOT NULL, actor uuid NOT NULL, site uuid NOT NULL,
    capability text NOT NULL, PRIMARY KEY (plan_type_id,peer_code,actor,site,capability)
);

CREATE TABLE IF NOT EXISTS a_exchange_audit (
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(), actor uuid,
    plan_type_id text, peer uuid, channel_id uuid, operation text NOT NULL, details jsonb NOT NULL
);

-- A surrogate only for compact internal joins. Equality always compares all
-- stable field ids and typed, normalized values. The queue itself is typed.
CREATE TABLE IF NOT EXISTS a_exchange_key (
    key_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    target_type_id text NOT NULL, val jsonb NOT NULL, generation bigint NOT NULL DEFAULT 0,
    last_scope jsonb
);
CREATE INDEX IF NOT EXISTS a_exchange_key_value ON a_exchange_key USING hash(val);
CREATE INDEX IF NOT EXISTS a_exchange_key_type ON a_exchange_key(target_type_id);
CREATE TABLE IF NOT EXISTS a_exchange_packet (
    channel_id uuid NOT NULL, outgoing boolean NOT NULL, number bigint NOT NULL CHECK(number BETWEEN 1 AND 9999999999),
    ack bigint NOT NULL, export_id uuid, actor uuid NOT NULL, site uuid NOT NULL,
    original_filter jsonb, selected_filter jsonb, dictionary uuid, contract_id text NOT NULL,
    body text, summary jsonb, accepted boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(channel_id,outgoing,number), UNIQUE(channel_id,export_id)
);
CREATE TABLE IF NOT EXISTS a_exchange_fingerprint (
    channel_id uuid NOT NULL, outgoing boolean NOT NULL, number bigint NOT NULL, digest text NOT NULL,
    PRIMARY KEY(channel_id,outgoing,number)
);
-- Retain the row-policy inputs of each disclosure for repeat authorization.
-- A later export of the same key can contain different data.
CREATE TABLE IF NOT EXISTS a_exchange_disclosure (
    channel_id uuid NOT NULL, number bigint NOT NULL, key_id bigint NOT NULL,
    generation bigint NOT NULL, scope jsonb NOT NULL, part_no integer NOT NULL,
    PRIMARY KEY(channel_id,number,key_id,part_no)
);
CREATE TABLE IF NOT EXISTS a_exchange_visibility (
    channel_id uuid NOT NULL, key_id bigint NOT NULL, generation bigint NOT NULL,
    PRIMARY KEY(channel_id,key_id)
);

-- Files issued before publication keep their RLS inputs in the original
-- relations. Read just this range without copying or updating those tables.
CREATE FUNCTION a_exchange_archive_scope(cid uuid,first_no bigint,last_no bigint)
RETURNS SETOF a_exchange_disclosure LANGUAGE plpgsql STABLE AS $$
BEGIN
    RETURN QUERY SELECT d.* FROM a_exchange_disclosure d
        WHERE d.channel_id=cid AND d.number BETWEEN first_no AND last_no;
    IF FOUND AND first_no=last_no THEN RETURN; END IF;
    IF to_regclass(format('%I.a_exchange_delivery',current_schema())) IS NOT NULL AND
       to_regclass(format('%I.a_exchange_revision',current_schema())) IS NOT NULL THEN
        RETURN QUERY SELECT d.channel_id,d.number,d.key_id,r.generation,r.scope,1
            FROM a_exchange_delivery d JOIN a_exchange_revision r USING(channel_id,key_id,change_id)
            WHERE d.channel_id=cid AND d.number BETWEEN first_no AND last_no
                AND r.outgoing AND r.scope IS NOT NULL;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS a_exchange_settlement (
    channel_id uuid NOT NULL, operation_id uuid NOT NULL, step text NOT NULL, details jsonb NOT NULL,
    PRIMARY KEY(channel_id,operation_id,step)
);

-- These records live only for the caller's transaction. Every phase checks the
-- backend AND the full xid. A deferred guard below prevents committing a phase.
CREATE TABLE IF NOT EXISTS a_exchange_incomplete (
    marker boolean PRIMARY KEY CHECK (false)
);
CREATE TABLE IF NOT EXISTS a_exchange_context (
    incomplete boolean NOT NULL DEFAULT true REFERENCES a_exchange_incomplete DEFERRABLE INITIALLY DEFERRED,
    pid integer NOT NULL DEFAULT pg_backend_pid(), xid xid8 NOT NULL DEFAULT pg_current_xact_id(),
    actor uuid, site uuid, operation text, proc_name text, raw_value jsonb, auth jsonb,
    plan_type_id text, peer uuid, channel_id uuid, phase text, number bigint,
    header jsonb, export_id uuid, items jsonb, original_filter jsonb, selected_filter jsonb,
    allowed_mode text, summary jsonb, active_key bigint,
    sentinel bigint, dictionary uuid, linked boolean DEFAULT false,
    PRIMARY KEY(pid,xid)
);
-- Both values live only until the end or cancellation of this read.
-- allowed_mode pins the channel policy, read_mode is the effective choice.
ALTER TABLE a_exchange_context ADD COLUMN IF NOT EXISTS read_mode text;
CREATE TABLE IF NOT EXISTS a_exchange_scope (
    incomplete boolean NOT NULL DEFAULT true REFERENCES a_exchange_incomplete DEFERRABLE INITIALLY DEFERRED,
    pid integer NOT NULL DEFAULT pg_backend_pid(), xid xid8 NOT NULL DEFAULT pg_current_xact_id(),
    depth integer NOT NULL, target_type_id text NOT NULL, load_mode boolean NOT NULL,
    actor uuid, site uuid, sender uuid, sender_plan text, recipients uuid[] NOT NULL,
    automatic uuid[] NOT NULL, explicit_nodes uuid[] NOT NULL DEFAULT '{}', auto_fill boolean NOT NULL DEFAULT true,
    expected jsonb, allowed_key bigint,
    PRIMARY KEY(pid,xid,depth)
);

-- currval is session-local and does not rewind when a handler catches an
-- exception. A caller cannot turn a prohibited continuation/write into success.
CREATE SEQUENCE IF NOT EXISTS a_exchange_denial;
-- Publication checks run independently of the TypeScript producer. A table
-- id starts with 1. Its four-character reference domain is a different id.
CREATE FUNCTION a_exchange_width(types jsonb, target text, stack text[] DEFAULT '{}')
RETURNS integer LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    t jsonb := types->target;
    bytes integer;
    field jsonb;
BEGIN
    IF t IS NULL OR target = ANY(stack) THEN RAISE EXCEPTION 'exchange_key_type: %',target; END IF;
    IF t->>'t_typ' IN ('u','f') OR t->>'new_base'='uuid' THEN RETURN 16; END IF;
    IF t->>'typ' IN ('md_temporal','md_boolean') THEN RETURN 8; END IF;
    IF t->>'typ'='md_number' AND (t->>'new_base'='integer' OR
        t->>'new_base' ~ '^numeric\(([1-9]|1[0-5]),([0-9]|1[0-5])\)$') THEN RETURN 32; END IF;
    IF t->>'new_base' ~ '^varchar\([1-9][0-9]*\)$' THEN
        bytes := 4 + substring(t->>'new_base' FROM '[0-9]+')::integer *
            pg_encoding_max_length(pg_char_to_encoding(getdatabaseencoding()));
        RETURN ((bytes+7)/8)*8;
    END IF;
    IF t->>'t_typ'='c' AND t->>'typ'='md_scalar_ref_union' THEN
        bytes := 32;
        FOR field IN SELECT value FROM jsonb_array_elements(t->'attributes') LOOP
            bytes := bytes + a_exchange_width(types,field->>'new_type',stack||target);
        END LOOP;
        RETURN bytes;
    END IF;
    RAISE EXCEPTION 'exchange_unbounded_index: %',t->>'new_name';
END $$;

CREATE FUNCTION a_exchange_open(p text) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT FROM a_exchange_peer WHERE plan_type_id=p AND state NOT IN ('local','retired','closed'))
       OR EXISTS (SELECT FROM a_exchange_channel WHERE plan_type_id=p AND stage NOT IN ('closed','cancelled'));
$$;

-- Follow embedded structures only. References are transferred by identity.
-- Report the logical path before any shadow relation is created.
CREATE FUNCTION a_exchange_check_fields(types jsonb, owner text, prefix text, seen text[] DEFAULT '{}')
RETURNS void LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE f jsonb; t jsonb; path text; target text;
BEGIN
    IF owner=ANY(seen) THEN RETURN; END IF;
    FOR f IN SELECT value FROM jsonb_array_elements(types->owner->'attributes') LOOP
        path:=prefix||'.'||(f->>'new_name');
        target:=f->>'new_type';
        t:=types->target;
        IF t->>'typ'='md_blob' THEN
            RAISE EXCEPTION 'exchange_unavailable_type: % md_blob',path;
        END IF;
        IF f#>>'{exchange,role}' IN ('attr_tree','attr_persistent','attr_memory_union',
            'attr_memory_union_list','attr_data_path','attr_dynamic_view') OR t->>'t_typ'='t'
            OR (f#>>'{exchange,role}' IN ('attr_type','attr_type_list')
                AND f#>>'{exchange,value_target}'='attr_field') THEN
            RAISE EXCEPTION 'exchange_unsupported_role: % %',path,f#>>'{exchange,role}';
        END IF;
        IF t->>'typ'='md_memory_object' THEN
            PERFORM a_exchange_check_fields(types,CASE WHEN t->>'t_typ'='s' THEN '2'||right(target,4)
                ELSE target END,path,seen||owner);
        END IF;
    END LOOP;
END $$;

-- The same key definition governs both membership and its removal.
CREATE FUNCTION a_exchange_key_ids(t jsonb,kind text) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce(jsonb_agg(f->'id' ORDER BY CASE WHEN f->>'id'='-13' THEN 0 ELSE ord END),
        CASE WHEN kind='info_key' THEN '[]'::jsonb END)
    FROM jsonb_array_elements(t->'attributes') WITH ORDINALITY a(f,ord)
    WHERE CASE kind WHEN 'ref' THEN f->>'id'='-1' AND f->>'new_name'='ref$'
        WHEN 'recorder' THEN f->>'id'='-14' AND f->>'new_name'='recorder$'
        ELSE (f->>'typ'='d' OR f->>'id'='-13') AND coalesce((f#>>'{exchange,main_filter}')::boolean,true) END
$$;

CREATE PROCEDURE a_exchange_prepare_storage(payload jsonb) LANGUAGE plpgsql AS $$
DECLARE
    types jsonb;
    plans jsonb := coalesce(payload->'exchange_plan_bindings','[]'::jsonb);
    apps jsonb := payload->'exchange_application_types';
    b jsonb; c jsonb; t jsonb; field jsonb; kind text; cols jsonb; ids jsonb;
    p text; target text; pos integer; dep integer; content_pos integer; bytes integer; f_name text; q_name text;
    id_limit integer := current_setting('max_identifier_length')::int;
    key_limit integer := current_setting('max_index_keys')::int;
    width_limit integer := least(2400, current_setting('block_size')::int/3-256);
    distinct_names text[];
BEGIN
    CREATE TEMP TABLE tmp_exchange_plan(plan_id text PRIMARY KEY, table_name text UNIQUE) ON COMMIT DROP;
    CREATE TEMP TABLE tmp_exchange_content(
        plan_id text, target_id text, table_name text, typ a_type_typ, auto_record text,
        dependency_order smallint, queue_name text, key_kind text, columns jsonb, content_position integer,
        PRIMARY KEY(plan_id,target_id)
    ) ON COMMIT DROP;
    CREATE TEMP TABLE tmp_exchange_restore(
        target_id text, source jsonb, columns jsonb
    ) ON COMMIT DROP;
    SELECT jsonb_object_agg(x->>'id',x) INTO types FROM jsonb_array_elements(payload->'types') x;
    IF jsonb_typeof(plans) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'exchange_invalid_plans'; END IF;
    FOR b IN SELECT value FROM jsonb_array_elements(plans) LOOP
        p := b->>'plan_type_id'; t := types->p;
        IF (p ~ '^1[0-9a-f]{4}$' AND right(p,4) BETWEEN '0001' AND 'feff'
            AND p<>'1f830' AND apps ? p AND t->>'typ'='md_exchange_plan' AND t->>'t_typ'='t'
            AND t->>'new_name' !~ '^(a_|pg_|md_dynamic_view$|sys_event_log_entry$)'
            AND jsonb_typeof(b->'content')='array' AND t->'predefined_values'='[]'::jsonb) IS NOT TRUE
        THEN RAISE EXCEPTION 'exchange_invalid_plan: %',p; END IF;
        IF (SELECT jsonb_object_agg(f->>'new_name',f->'id') FROM jsonb_array_elements(t->'attributes') f
             WHERE (f->>'id')::integer<0) IS DISTINCT FROM
           '{"ref$":-1,"description$":-2,"code$":-3,"is_deleted$":-9,"predefined_name$":-15,
             "version$":-16,"sent_no$":-20,"received_no$":-21,"exchange_date$":-22}'::jsonb
           OR EXISTS (SELECT FROM jsonb_array_elements(t->'attributes') f
            WHERE (f->>'new_name' IN ('code$','description$') AND
                  (types->(f->>'new_type')->>'typ' IS DISTINCT FROM 'md_string' OR
                   types->(f->>'new_type')->>'new_base'='uuid'))
               OR f->>'new_name'='ref$' AND f->>'new_type' IS DISTINCT FROM right(p,4)
               OR f->>'new_name' IN ('parent$','owner$','is_group$','recorder$')
               OR f->>'new_name' IN ('sent_no$','received_no$') AND (
                    types->(f->>'new_type')->>'new_name' IS DISTINCT FROM 'sys_exchange_number' OR
                    types->(f->>'new_type')->>'new_base' IS DISTINCT FROM 'numeric(10,0)' OR
                    NOT types->(f->>'new_type')->'new_checks' @> '["check (VALUE >= 0)"]'::jsonb)
               OR f->>'new_name'='exchange_date$' AND types->(f->>'new_type')->>'new_name' IS DISTINCT FROM 'sys_timestamp'
               OR f->>'new_name'='version$' AND types->(f->>'new_type')->>'new_name' IS DISTINCT FROM 'sys_integer'
               OR f->>'new_name'='is_deleted$' AND types->(f->>'new_type')->>'new_name' IS DISTINCT FROM 'sys_bool'
               OR (f->>'id')::integer>0 AND coalesce(f#>>'{exchange,role}','') NOT IN
                    ('attr_scalar','attr_ref','attr_ref_union','attr_scalar_ref_union','attr_table'))
        THEN RAISE EXCEPTION 'exchange_invalid_node_fields: %',t->>'new_name'; END IF;
        INSERT INTO tmp_exchange_plan VALUES(p,t->>'new_name');
        FOR c,content_pos IN SELECT value,ordinality FROM jsonb_array_elements(b->'content') WITH ORDINALITY LOOP
            target := c->>'target_type_id'; t := types->target;
            dep := CASE WHEN t->>'typ'='md_chart_of_accounts' THEN 35
                ELSE array_position(ARRAY['md_settings','md_characteristic_type_plan','md_catalog','md_document',
                    'md_independent_info_register','md_info_register','md_accumulation_register','md_turnover_register',
                    'md_accounting_register'],t->>'typ')*10 END;
            IF (dep IS NOT NULL AND dep = (c->>'dependency_order')::int AND apps ? target
                -- f830 is the bootstrap event journal, not a configuration table.
                AND target ~ '^1[0-9a-f]{4}$' AND target<>'1f830' AND right(target,4) BETWEEN '0001' AND 'feff'
                AND t->>'t_typ'='t' AND t->>'new_name' !~ '^(a_|pg_|md_dynamic_view$|sys_event_log_entry$)'
                AND c->>'auto_record' IN ('allow','deny')) IS NOT TRUE
            THEN RAISE EXCEPTION 'exchange_invalid_content: % %',p,target; END IF;
            PERFORM a_exchange_check_fields(types,target,(types->p->>'new_name')||'.'||(t->>'new_name'));
            kind := CASE WHEN dep<50 THEN 'ref' WHEN dep=50 THEN 'info_key' ELSE 'recorder' END;
            -- An empty main filter means one set for the entire register.
            ids := a_exchange_key_ids(t,kind);
            IF kind IS DISTINCT FROM c->>'key_kind' OR ids IS NULL OR ids IS DISTINCT FROM c->'key_ids'
               OR jsonb_array_length(ids)+3>key_limit
            THEN RAISE EXCEPTION 'exchange_invalid_key: % %.% limit %',p,t->>'new_name',ids,key_limit-3; END IF;
            IF octet_length(t->>'new_name')>id_limit THEN
                RAISE EXCEPTION 'exchange_target_name: plan % type % limit %',p,t->>'new_name',id_limit;
            END IF;
            q_name := (t->>'new_name')||'$chngr';
            IF octet_length(q_name)>id_limit OR EXISTS (SELECT FROM jsonb_each(types) x WHERE x.value->>'new_name'=q_name)
               OR (to_regclass(format('%I.%I',current_schema(),q_name)) IS NOT NULL AND NOT EXISTS (
                    SELECT FROM a_exchange_plan_content WHERE chngr_table_name=q_name))
            THEN q_name := 'a_exchange_q_'||target; END IF;
            IF octet_length(q_name)>id_limit OR EXISTS(SELECT FROM tmp_exchange_content
                WHERE queue_name=q_name AND target_id<>target)
              OR (to_regclass(format('%I.%I',current_schema(),q_name)) IS NOT NULL AND NOT EXISTS (
                SELECT FROM a_exchange_plan_content WHERE chngr_table_name=q_name))
            THEN RAISE EXCEPTION 'exchange_queue_collision: %',q_name; END IF;
            cols := '[]'; pos := 0; bytes := 0;
            distinct_names := ARRAY['plan_type_id$','node_ref$','message_no$','change_id$','channel_id$','key_id$'];
            FOR field IN SELECT f FROM jsonb_array_elements_text(ids) WITH ORDINALITY k(id,ord)
                JOIN jsonb_array_elements(t->'attributes') f ON f->>'id'=k.id ORDER BY k.ord
            LOOP
                f_name := field->>'new_name';
                IF f_name=ANY(distinct_names) THEN f_name := 'a_key_'||replace(field->>'id','-','s'); END IF;
                IF f_name=ANY(distinct_names) OR octet_length(f_name)>id_limit THEN
                    RAISE EXCEPTION 'exchange_column_collision: %.%',target,f_name;
                END IF;
                distinct_names := distinct_names||f_name;
                pos := pos+1;
                cols := cols||jsonb_build_array(jsonb_build_object('id',field->>'id','name',field->>'new_name',
                    'column',f_name,'type',field->>'new_type','position',pos));
                bytes := bytes + a_exchange_width(types,field->>'new_type');
            END LOOP;
            IF bytes+64>width_limit THEN
                RAISE EXCEPTION 'exchange_index_width: plan %, type %, bytes %/% limit %',p,t->>'new_name',bytes+64,bytes+56,width_limit;
            END IF;
            INSERT INTO tmp_exchange_content VALUES(p,target,t->>'new_name',(t->>'typ')::a_type_typ,c->>'auto_record',
                dep,q_name,kind,cols,content_pos);
        END LOOP;
    END LOOP;
    IF EXISTS (SELECT FROM jsonb_each(types) x WHERE x.value->>'t_typ'='t' AND x.value->>'typ'='md_exchange_plan'
         AND NOT EXISTS (SELECT FROM tmp_exchange_plan WHERE plan_id=x.key))
    THEN RAISE EXCEPTION 'exchange_binding_missing'; END IF;

    -- A missing binding alone is insufficient. Keep physical removals,
    -- non-application targets and key changes on the guarded DDL path.
    CREATE TEMP TABLE tmp_exchange_excluded ON COMMIT DROP AS
    SELECT old.plan_type_id,old.target_type_id
    FROM a_exchange_plan_content old JOIN tmp_exchange_plan p ON p.plan_id=old.plan_type_id
    CROSS JOIN LATERAL (SELECT types->old.target_type_id AS spec) n
    WHERE NOT EXISTS (SELECT FROM tmp_exchange_content f
        WHERE f.plan_id=old.plan_type_id AND f.target_id=old.target_type_id)
      AND apps ? old.target_type_id AND n.spec->>'typ'=old.target_typ::text AND n.spec->>'t_typ'='t'
      AND a_exchange_key_ids(n.spec,old.key_kind)=
          (SELECT coalesce(jsonb_agg((v->>'id')::int ORDER BY i),'[]')
           FROM jsonb_array_elements(old.key_columns) WITH ORDINALITY k(v,i));
END $$;

CREATE PROCEDURE a_exchange_detach_storage() LANGUAGE plpgsql AS $$
DECLARE
    old record; fresh record; changed boolean; has_rows boolean; rebuild boolean; dropped boolean; removed text;
BEGIN
    -- The normal shadow planner has resolved the full dependency graph. Do
    -- not remove arbitrary user constraints, even ones with a familiar name.
    FOR old IN SELECT b.*,t.affected,t.new_name,t.class_oid FROM a_exchange_plan_binding b
        LEFT JOIN pg_temp.tmp_types t ON t.id=b.plan_type_id ORDER BY b.plan_type_id
    LOOP
        IF NOT EXISTS (SELECT FROM pg_constraint WHERE oid=old.node_check AND conrelid=old.class_oid AND
            conname='a_exchange_node_'||old.plan_type_id AND contype='c' AND convalidated)
        THEN RAISE EXCEPTION 'exchange_node_constraint_missing: %',old.plan_table_name; END IF;
        IF old.new_name IS NULL AND (a_exchange_open(old.plan_type_id) OR EXISTS (
            SELECT FROM a_exchange_peer WHERE plan_type_id=old.plan_type_id AND state NOT IN ('closed','retired')))
        THEN RAISE EXCEPTION 'exchange_plan_in_use: %',old.plan_table_name; END IF;
        IF old.affected OR old.new_name IS NULL OR EXISTS (
            SELECT FROM pg_constraint WHERE oid=old.node_check AND pg_get_expr(conbin,conrelid) ~ '(is_deleted|code)[$]') THEN
            EXECUTE format('ALTER TABLE %I.%I DROP CONSTRAINT %I',current_schema(),old.plan_table_name,
                'a_exchange_node_'||old.plan_type_id);
        END IF;
    END LOOP;
    FOR old IN SELECT * FROM a_exchange_plan_content ORDER BY target_type_id,plan_type_id LOOP
        SELECT * INTO fresh FROM tmp_exchange_content c
        WHERE c.target_id=old.target_type_id AND c.plan_id=old.plan_type_id;
        dropped := NOT FOUND;
        IF dropped AND EXISTS (SELECT FROM tmp_exchange_excluded e JOIN pg_temp.tmp_types t ON t.id=e.target_type_id
            WHERE e.plan_type_id=old.plan_type_id AND e.target_type_id=old.target_type_id
              AND t.new_name IS NOT NULL AND NOT t.affected) THEN CONTINUE; END IF;
        changed := dropped OR old.key_kind IS DISTINCT FROM fresh.key_kind OR old.target_typ IS DISTINCT FROM fresh.typ OR
            (SELECT jsonb_agg(e-'name'-'column' ORDER BY ord) FROM jsonb_array_elements(old.key_columns) WITH ORDINALITY a(e,ord))
             IS DISTINCT FROM
            (SELECT jsonb_agg(e-'name'-'column' ORDER BY ord) FROM jsonb_array_elements(fresh.columns) WITH ORDINALITY a(e,ord));
        IF changed THEN
            EXECUTE format('SELECT EXISTS(SELECT FROM %I.%I WHERE plan_type_id$=$1)',current_schema(),old.chngr_table_name)
                INTO has_rows USING old.plan_type_id;
            IF has_rows OR a_exchange_open(old.plan_type_id) THEN
                RAISE EXCEPTION 'exchange_pending_content: %.%',old.plan_type_id,old.target_table_name;
            END IF;
        END IF;
    END LOOP;
    FOR old IN SELECT DISTINCT ON (target_type_id) * FROM a_exchange_plan_content ORDER BY target_type_id LOOP
        IF NOT EXISTS (SELECT FROM pg_class WHERE oid=old.queue_oid AND relowner=current_user::regrole
                AND relnamespace=current_schema()::regnamespace AND relname=old.chngr_table_name
                AND obj_description(oid,'pg_class')='exchange queue '||old.target_type_id)
        THEN RAISE EXCEPTION 'exchange_queue_not_owned: %',old.chngr_table_name; END IF;
        -- Verify ownership before DML. Purge only excluded plans, across
        -- all recipients and message numbers, before any shadow copy.
        SELECT * INTO fresh FROM tmp_exchange_content WHERE target_id=old.target_type_id LIMIT 1;
        IF NOT FOUND THEN
            EXECUTE format('DROP TABLE %I.%I RESTRICT',current_schema(),old.chngr_table_name);
            CONTINUE;
        END IF;
        FOR removed IN SELECT plan_type_id FROM tmp_exchange_excluded WHERE target_type_id=old.target_type_id LOOP
            EXECUTE format('DELETE FROM %I.%I WHERE plan_type_id$=$1',current_schema(),old.chngr_table_name)
                USING removed;
        END LOOP;
        rebuild := fresh.columns IS DISTINCT FROM old.key_columns OR fresh.queue_name<>old.chngr_table_name
           OR EXISTS (SELECT FROM jsonb_array_elements(old.key_columns) col JOIN pg_temp.tmp_types t ON t.id=col->>'type'
                      WHERE t.affected OR t.new_name IS NULL);
        IF rebuild THEN
            EXECUTE format('INSERT INTO pg_temp.tmp_exchange_restore SELECT $1,to_jsonb(q),$2 FROM %I.%I q',
                current_schema(),old.chngr_table_name) USING old.target_type_id,old.key_columns;
            EXECUTE format('DROP TABLE %I.%I RESTRICT',current_schema(),old.chngr_table_name);
        END IF;
    END LOOP;
END $$;

CREATE PROCEDURE a_exchange_publish_queues() LANGUAGE plpgsql AS $$
DECLARE
    r record; cols text; keys text; q text; obj oid; restore_sql text; prior_check name;
BEGIN
    FOR r IN SELECT DISTINCT ON (target_id) * FROM tmp_exchange_content ORDER BY target_id LOOP
        q := format('%I.%I',current_schema(),r.queue_name);
        obj := to_regclass(q);
        SELECT string_agg(format('%I %s NOT NULL',x->>'column',format_type(a.atttypid,a.atttypmod)),', ' ORDER BY k.ord),
               string_agg(format('%I',x->>'column'),', ' ORDER BY k.ord)
        INTO cols,keys
        FROM jsonb_array_elements(r.columns) WITH ORDINALITY k(x,ord)
        JOIN a_type_field_map f ON f.owner_id=r.target_id AND f.field_id=x->>'id'
            AND f.field_type_id=x->>'type' AND f.field_name=x->>'name'
        JOIN pg_attribute a ON a.attrelid=f.class_oid AND a.attnum=f.attnum
        HAVING count(*)=jsonb_array_length(r.columns);
        IF (cols IS NULL AND r.columns<>'[]') OR NOT EXISTS(SELECT FROM a_type_map WHERE id=r.target_id AND t_typ='t'
              AND typ=r.typ AND type_name=r.table_name AND pg_object_kind='table')
        THEN RAISE EXCEPTION 'exchange_queue_target_mismatch: %',r.table_name; END IF;
        IF obj IS NULL THEN
            EXECUTE format('CREATE TABLE %s (
                plan_type_id$ text NOT NULL CHECK(plan_type_id$ ~ ''^1[0-9a-f]{4}$''),
                node_ref$ uuid NOT NULL, message_no$ bigint CHECK (message_no$ BETWEEN 0 AND 9999999999),
                change_id$ uuid NOT NULL CHECK(change_id$<>''00000000-0000-0000-0000-000000000000''),
                channel_id$ uuid, key_id$ bigint NOT NULL%s)',q,', '||cols);
            EXECUTE format('COMMENT ON TABLE %s IS %L',q,'exchange queue '||r.target_id);
            EXECUTE format('CREATE UNIQUE INDEX %I ON %s(plan_type_id$,node_ref$,message_no$%s)',
                           'a_exchange_number_'||r.target_id,q,','||keys);
            EXECUTE format('CREATE UNIQUE INDEX %I ON %s(%s) NULLS NOT DISTINCT',
                           'a_exchange_identity_'||r.target_id,q,concat_ws(',',keys,'plan_type_id$,node_ref$'));
            -- Restore by field id. JSON numeric values never leave PostgreSQL.
            restore_sql := format('INSERT INTO %s SELECT (jsonb_populate_record(NULL::%s,
                    (b.source-ARRAY(SELECT c->>''column'' FROM jsonb_array_elements(b.columns)c)) ||
                    (SELECT coalesce(jsonb_object_agg(n->>''column'', b.source->(o->>''column'')),''{}'')
                     FROM jsonb_array_elements(b.columns) o JOIN jsonb_array_elements($2) n ON n->>''id''=o->>''id''))).*
                FROM pg_temp.tmp_exchange_restore b WHERE b.target_id=$1',q,q);
            EXECUTE restore_sql USING r.target_id,r.columns;
            obj := to_regclass(q);
        ELSIF NOT EXISTS (SELECT FROM a_exchange_plan_content WHERE queue_oid=obj AND target_type_id=r.target_id) THEN
            RAISE EXCEPTION 'exchange_queue_collision: %',q;
        ELSE
            -- A local SelectChanges can assign zero. Relax only the
            -- earlier publisher's exact check on this verified queue.
            -- Keep its OID, both indexes and all existing rows.
            SELECT conname INTO prior_check FROM pg_constraint
                WHERE conrelid=obj AND contype='c' AND conkey=ARRAY[3]::smallint[]
                AND pg_get_expr(conbin,conrelid)=$expr$(("message_no$" >= 1) AND ("message_no$" <= '9999999999'::bigint))$expr$;
            IF FOUND THEN
                EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I, ADD CONSTRAINT %I
                    CHECK (message_no$ BETWEEN 0 AND 9999999999)',q,prior_check,prior_check);
            END IF;
        END IF;
        IF (SELECT count(*) FROM pg_index i JOIN pg_class c ON i.indexrelid=c.oid
            WHERE i.indrelid=obj AND i.indisunique AND i.indisvalid AND i.indisready
              AND ((i.indnullsnotdistinct AND c.relname='a_exchange_identity_'||r.target_id)
                OR (NOT i.indnullsnotdistinct AND c.relname='a_exchange_number_'||r.target_id)))<>2
        THEN RAISE EXCEPTION 'exchange_queue_indexes: %',q; END IF;
        EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC,r1_runtime',q);
    END LOOP;
    DELETE FROM a_exchange_plan_content;
    INSERT INTO a_exchange_plan_content
    SELECT plan_id,target_id,table_name,typ,auto_record,dependency_order,queue_name,
        to_regclass(format('%I.%I',current_schema(),queue_name)),key_kind,columns,content_position FROM tmp_exchange_content;
END $$;

CREATE FUNCTION a_exchange_plan(p text) RETURNS a_exchange_plan_binding
LANGUAGE plpgsql STABLE AS $$
DECLARE b a_exchange_plan_binding;
BEGIN
    SELECT * INTO b FROM a_exchange_plan_binding WHERE plan_table_name=p;
    IF NOT FOUND THEN RAISE EXCEPTION 'exchange_unknown_plan'; END IF;
    RETURN b;
END $$;

CREATE FUNCTION a_exchange_this_node(p text) RETURNS uuid LANGUAGE plpgsql STABLE AS $$
DECLARE b a_exchange_plan_binding := a_exchange_plan(p); actual uuid;
BEGIN
    EXECUTE format('SELECT ref$ FROM %I.%I WHERE predefined_name$=''this_node$''',
        current_schema(),b.plan_table_name) INTO STRICT actual;
    IF actual<>b.this_node THEN RAISE EXCEPTION 'exchange_this_node_changed'; END IF;
    RETURN actual;
EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'exchange_this_node_missing';
END $$;

CREATE FUNCTION a_exchange_node_by_code(p text, code text) RETURNS uuid LANGUAGE plpgsql STABLE AS $$
DECLARE b a_exchange_plan_binding := a_exchange_plan(p); actual uuid;
BEGIN
    IF code IS NULL THEN RAISE EXCEPTION 'exchange_invalid_address'; END IF;
    EXECUTE format('SELECT ref$ FROM %I.%I WHERE code$=$1',current_schema(),b.plan_table_name)
        INTO STRICT actual USING code;
    RETURN actual;
EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'exchange_unknown_node';
END $$;

-- Configuration lookup, distinct from exact addressing for delivery.
-- Use the node index's comparison and return only a row visible to the
-- current principal. A missing or hidden row has the plan's empty UUID.
CREATE FUNCTION a_exchange_find_by_code(ctx a_ctx,p text,code text) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE b a_exchange_plan_binding:=a_exchange_plan(p); matches integer; refs jsonb;
BEGIN
    IF code IS NULL THEN RAISE EXCEPTION 'exchange_invalid_address'; END IF;
    IF ctx.current_user_ref IS NULL OR ctx.current_user_ref IS DISTINCT FROM a_current_user_ref()
       OR ctx.real_user_ref IS DISTINCT FROM a_real_user_ref()
       OR NOT EXISTS(SELECT FROM a_type_map t WHERE t.id=b.plan_type_id AND ctx.site=ANY(t.sites)
          AND has_table_privilege('r1_runtime',t.class_oid,'SELECT'))
    THEN RAISE EXCEPTION 'exchange_access_denied'; END IF;
    SELECT q.row_count,q.rows INTO STRICT matches,refs FROM a_execute_rls_list_query(format(
        'SELECT count(*)::integer,jsonb_agg(ref$) FROM %I.%I
         WHERE lower(rtrim(code$) COLLATE pg_catalog.pg_unicode_fast)
             = lower(rtrim($2->>0) COLLATE pg_catalog.pg_unicode_fast)',
        current_schema(),b.plan_table_name),NULL,current_schema(),jsonb_build_array(code)) q;
    IF matches=0 THEN RETURN ('00000000-0000-0000-0000-00000000'||right(b.plan_type_id,4))::uuid; END IF;
    IF matches IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'exchange_unknown_node'; END IF;
    RETURN (refs->>0)::uuid;
END $$;

CREATE PROCEDURE a_exchange_publish_nodes() LANGUAGE plpgsql AS $$
DECLARE
    r record; local_ref uuid; q text; cols text; expressions text; c oid; idx text; changed boolean;
BEGIN
    -- A grant is addressed by plan and code. It can predate the first
    -- peer and must not authorize another plan reusing the metadata ID.
    -- Channel identities and their history remain available for audit.
    FOR r IN SELECT b.plan_type_id FROM a_exchange_plan_binding b WHERE NOT EXISTS (
        SELECT FROM tmp_exchange_plan p WHERE p.plan_id=b.plan_type_id) LOOP
        DELETE FROM a_exchange_suspension WHERE plan_type_id=r.plan_type_id;
        DELETE FROM a_exchange_acl WHERE plan_type_id=r.plan_type_id;
        DELETE FROM a_exchange_plan_binding WHERE plan_type_id=r.plan_type_id;
    END LOOP;
    FOR r IN SELECT * FROM tmp_exchange_plan ORDER BY plan_id LOOP
        q := format('%I.%I',current_schema(),r.table_name);
        SELECT this_node INTO local_ref FROM a_exchange_plan_binding WHERE plan_type_id=r.plan_id;
        IF FOUND THEN
            UPDATE a_exchange_plan_binding SET plan_table_name=r.table_name WHERE plan_type_id=r.plan_id;
            PERFORM a_exchange_this_node(r.table_name);
        ELSE
            -- Older publications could drop the binding but leave grants for
            -- future addresses. Start this plan with its own permissions,
            -- before OnConfigurationSaved grants access to any peers.
            DELETE FROM a_exchange_suspension WHERE plan_type_id=r.plan_id;
            DELETE FROM a_exchange_acl WHERE plan_type_id=r.plan_id;
            local_ref := a_uuid_v7(right(r.plan_id,4)::a_table_id_domain);
            SELECT string_agg(format('%I',field_name),',' ORDER BY attnum),
                   string_agg(CASE field_id WHEN '-1' THEN '$1' WHEN '-15' THEN quote_literal('this_node$')
                       ELSE a_conf_json_value_sql('field',field_type_id,field_typ,'null') END,',' ORDER BY attnum)
              INTO cols,expressions FROM a_type_field_map WHERE owner_id=r.plan_id;
            EXECUTE format('INSERT INTO %s (%s) VALUES (%s)',q,cols,expressions) USING local_ref;
            INSERT INTO a_exchange_plan_binding(plan_type_id,plan_table_name,this_node)
                VALUES(r.plan_id,r.table_name,local_ref);
        END IF;
        SELECT oid INTO c FROM pg_constraint WHERE conrelid=to_regclass(q) AND conname='a_exchange_node_'||r.plan_id;
        IF c IS NULL THEN
            EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I CHECK (
                ((ref$=%L AND predefined_name$ IS NOT DISTINCT FROM ''this_node$''
                  AND sent_no$=0 AND received_no$=0)
                 OR (ref$<>%L AND predefined_name$ IS NULL))
                AND version$>=0 AND sent_no$ BETWEEN 0 AND 9999999999 AND received_no$ BETWEEN 0 AND 9999999999)',
                q,'a_exchange_node_'||r.plan_id,local_ref,local_ref);
            SELECT oid INTO STRICT c FROM pg_constraint WHERE conrelid=to_regclass(q) AND conname='a_exchange_node_'||r.plan_id;
        END IF;
        UPDATE a_exchange_plan_binding SET node_check=c WHERE plan_type_id=r.plan_id;
        FOREACH idx IN ARRAY ARRAY['a_exchange_this_'||r.plan_id,'a_exchange_code_'||r.plan_id] LOOP
            -- Earlier publications indexed the literal address. Replace only
            -- our own plain code index. The stored spelling is the wire address.
            IF idx='a_exchange_code_'||r.plan_id AND EXISTS (
                SELECT FROM pg_index WHERE indrelid=to_regclass(q) AND indisunique AND indisvalid
                  AND indexrelid=to_regclass(format('%I.%I',current_schema(),idx)) AND indexprs IS NULL
                  AND obj_description(indexrelid,'pg_class')='r1:exchange:'||r.plan_id) THEN
                EXECUTE format('DROP INDEX %I.%I',current_schema(),idx);
            END IF;
            IF to_regclass(format('%I.%I',current_schema(),idx)) IS NULL THEN
                EXECUTE format('CREATE UNIQUE INDEX %I ON %s %s',idx,q,
                    CASE WHEN idx='a_exchange_code_'||r.plan_id THEN '(lower(rtrim(code$) COLLATE pg_catalog.pg_unicode_fast))'
                       ELSE '(predefined_name$) WHERE predefined_name$ IS NOT NULL' END);
                EXECUTE format('COMMENT ON INDEX %I IS %L',idx,'r1:exchange:'||r.plan_id);
            ELSIF NOT EXISTS (SELECT FROM pg_index WHERE indrelid=to_regclass(q) AND indisunique AND indisvalid
                AND indexrelid=to_regclass(format('%I.%I',current_schema(),idx))
                AND obj_description(indexrelid,'pg_class')='r1:exchange:'||r.plan_id)
            THEN RAISE EXCEPTION 'exchange_index_collision: %',idx; END IF;
        END LOOP;
        EXECUTE format('ALTER TABLE %s ALTER sent_no$ SET DEFAULT 0, ALTER received_no$ SET DEFAULT 0,
            ALTER exchange_date$ SET DEFAULT timestamp ''0001-01-01''',q);
        EXECUTE format('SELECT EXISTS(SELECT FROM %s n FULL JOIN
             (SELECT * FROM a_exchange_peer WHERE plan_type_id=$1 AND state<>''retired'') p ON n.ref$=p.node_ref
            WHERE n.ref$ IS DISTINCT FROM $2 AND (n.code$ IS DISTINCT FROM p.address OR p.node_ref IS NULL))',q)
            INTO changed USING r.plan_id,local_ref;
        IF changed THEN RAISE EXCEPTION 'exchange_peer_mismatch'; END IF;
    END LOOP;
END $$;

CREATE PROCEDURE a_exchange_publish_operations(payload jsonb) LANGUAGE plpgsql AS $$
DECLARE
    op record; expected jsonb; actual jsonb; args jsonb; site uuid; sites uuid[]; output_name text;
BEGIN
    DELETE FROM a_exchange_operation;
    FOR op IN SELECT * FROM jsonb_to_recordset(coalesce(payload->'exchange_operations','[]'::jsonb))
         t(id integer, procedure text, operation text, sites uuid[], input_id text, output_id text)
    LOOP
        IF op.operation='export' THEN
            expected := '{"node_code$":"sys_string","expected_channel_id$":"sys_uuid","export_id$":"sys_uuid","retry_message_no$":"sys_exchange_number"}';
            output_name := 'message_json$';
        ELSIF op.operation='import' THEN
            expected := '{"message_json$":"sys_string","allowed_mode$":"sys_string"}';
            output_name := 'result_json$';
        ELSE RAISE EXCEPTION 'exchange_bad_operation'; END IF;
        SELECT jsonb_object_agg(field_name,field_type_name),jsonb_object_agg(field_name,field_id)
            INTO actual,args FROM a_type_field_map WHERE owner_id=op.input_id AND owner_typ='md_memory_object';
        IF actual IS DISTINCT FROM expected OR
            (SELECT jsonb_object_agg(field_name,field_type_name) FROM a_type_field_map WHERE owner_id=op.output_id
                AND owner_typ='md_memory_object') IS DISTINCT FROM jsonb_build_object(output_name,'sys_string')
        THEN RAISE EXCEPTION 'exchange_bad_parameters'; END IF;
        SELECT array_agg(u) INTO sites FROM unnest((SELECT t.sites FROM a_type_map t WHERE id=op.input_id)) u
        WHERE (cardinality(op.sites)=0 OR u=ANY(op.sites)) AND EXISTS(SELECT FROM a_type_map t
            WHERE t.id=op.output_id AND u=ANY(t.sites)) AND a_get_custom_trigger_name_by_id(op.id,u::a_site_ref)=op.procedure;
        IF cardinality(sites) IS NULL OR NOT op.sites <@ sites THEN RAISE EXCEPTION 'exchange_bad_sites'; END IF;
        INSERT INTO a_exchange_operation VALUES(op.id,op.procedure,op.operation,sites,op.input_id,op.output_id,args);
    END LOOP;
END $$;

CREATE TABLE IF NOT EXISTS a_exchange_name (
    plan_id text NOT NULL, scope text NOT NULL, local_id text NOT NULL, local_name text NOT NULL, wire_name text NOT NULL,
    PRIMARY KEY(plan_id,scope,local_id), UNIQUE(plan_id,scope,local_name), UNIQUE(plan_id,scope,wire_name),
    CHECK (wire_name ~ '^[a-z][a-z0-9_$]*$' AND octet_length(wire_name)<=63)
);
CREATE FUNCTION a_exchange_name_for(p text, scope_name text, id text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT wire_name FROM a_exchange_name WHERE plan_id=p AND scope=scope_name AND local_id=id
$$;
CREATE FUNCTION a_exchange_resolve(p text, scope_name text, wire text) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE resolved text;
BEGIN
    SELECT local_id INTO resolved FROM a_exchange_name WHERE plan_id=p AND scope=scope_name AND wire_name=wire;
    IF NOT FOUND THEN RAISE EXCEPTION 'exchange_unknown_name'; END IF;
    RETURN resolved;
END $$;

CREATE PROCEDURE a_exchange_publish(payload jsonb) LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS(SELECT FROM tmp_exchange_plan) AND NOT EXISTS(SELECT FROM a_exchange_plan_binding) AND
       coalesce(payload->'exchange_operations','[]')='[]'::jsonb THEN RETURN; END IF;
    CALL a_exchange_publish_nodes();
    CALL a_exchange_publish_queues();
    DELETE FROM a_exchange_type;
    DELETE FROM a_exchange_field;
    IF EXISTS (SELECT FROM tmp_exchange_plan) THEN
        INSERT INTO a_exchange_type
        SELECT m.id,m.type_name,m.t_typ::text,m.typ,coalesce((payload->'exchange_application_types') ? m.id,false),
            t - ARRAY['before_write','on_write','before_delete','on_delete','presentation_template','attributes','predefined_values'] ||
            jsonb_build_object('predefined',coalesce((SELECT jsonb_object_agg(v->>'name',v->>'ref')
                FROM jsonb_array_elements(t->'predefined_values') v WHERE v->>'name' IS NOT NULL),'{}'))
        FROM jsonb_array_elements(payload->'types') t JOIN a_type_map m
        ON m.id=t->>'id' AND m.type_name=t->>'new_name' AND m.typ=(t->>'typ')::a_type_typ;
        INSERT INTO a_exchange_field
        -- The sender reads a set in declared dimension order. Physical
        -- columns need not follow a later reordering in the configuration.
        SELECT m.owner_id,m.field_id,m.field_name,m.field_type_id,m.field_typ::text,a.ordinality,
               m.field_id NOT IN ('-1','-15','-16','-17') AND NOT (m.owner_typ='md_settings' AND m.field_id='-2'),
               coalesce(f->'exchange','{}'::jsonb) - 'required' || jsonb_build_object('use_for',m.use_for)
        FROM jsonb_array_elements(payload->'types') t
        CROSS JOIN LATERAL jsonb_array_elements(t->'attributes') WITH ORDINALITY a(f,ordinality)
        JOIN a_type_field_map m ON m.owner_id=t->>'id' AND m.field_id=f->>'id' AND m.field_type_id=f->>'new_type'
            AND m.field_name=f->>'new_name';

        -- A sparse position is absent only when both columns are null.
        -- Keep the local link by field id so renaming either column is safe.
        WITH slots AS (
            SELECT r.id,s.slot FROM jsonb_each(payload#>'{accounting_bindings,register}') r(id,b)
            JOIN a_exchange_type t ON t.id=r.id AND t.kind='md_accounting_register'
            CROSS JOIN LATERAL jsonb_array_elements(r.b->'ext_slots_dr'||(r.b->'ext_slots_cr')||
                (r.b->'ext_slots_single')) s(slot)
        )
        UPDATE a_exchange_field k SET spec=k.spec||jsonb_build_object('accounting_value_id',v.id)
        FROM slots s JOIN a_exchange_field v ON v.owner_id=s.id AND v.name=s.slot->>'val_col'
        WHERE k.owner_id=s.id AND k.name=s.slot->>'kind_col';

        -- Preserve NULL for unavailable accounting fields across a full
        -- set transfer. This attribute is derived locally, never from wire data.
        UPDATE a_exchange_field f SET spec=spec||'{"accounting_nullable":true}'::jsonb
        FROM jsonb_each(payload#>'{accounting_bindings,register}') r(id,b)
        WHERE f.owner_id=r.id AND f.name=ANY(a_accounting_sparse_columns(r.b))
          AND NOT f.spec ? 'accounting_value_id'
          AND NOT EXISTS (SELECT FROM a_exchange_field k WHERE k.owner_id=f.owner_id
                          AND k.spec->>'accounting_value_id'=f.id);
    END IF;
    CALL a_exchange_publish_operations(payload);
END $$;

-- The name map is provided exclusively by trusted local configuration SQL.
-- The logical descriptor, compared separately, contains no storage identifiers.
CREATE PROCEDURE a_exchange_configure(p text, contract text, own_code text, peer_code text,
    numbers text, names jsonb DEFAULT '{}') LANGUAGE plpgsql AS $$
DECLARE b a_exchange_plan_binding := a_exchange_plan(p);
BEGIN
    IF (contract<>'' AND own_code<>'' AND peer_code<>'' AND own_code<>peer_code AND
        numbers IN ('greater','next','any') AND
        jsonb_typeof(names)='object' AND names-ARRAY['types','fields','predefined']='{}') IS NOT TRUE
    THEN RAISE EXCEPTION 'exchange_bad_configuration'; END IF;
    IF b.contract_id IS NOT NULL AND a_exchange_open(b.plan_type_id) AND
       (b.contract_id,b.address) IS DISTINCT FROM (contract,own_code) THEN
        RAISE EXCEPTION 'exchange_active_contract';
    END IF;
    UPDATE a_exchange_plan_binding SET contract_id=contract,mapping=names,address=own_code,partner=peer_code,
        number_mode=numbers WHERE plan_type_id=b.plan_type_id;
END $$;

CREATE PROCEDURE a_exchange_grant(p text, peer_code text, email text, site_no integer, rights text[])
LANGUAGE plpgsql AS $$
DECLARE b a_exchange_plan_binding := a_exchange_plan(p); who uuid; site_ref uuid := a_runtime_site_ref(site_no::smallint);
BEGIN
    SELECT u.id INTO STRICT who FROM a_auth_user u WHERE u.email=a_exchange_grant.email;
    IF site_ref IS NULL OR peer_code IS NULL OR array_position(rights,NULL) IS NOT NULL OR
       NOT rights <@ ARRAY['export','import','ack','read','write','absent','any','erase',
            'record','configure','close','send_back','scope'] THEN RAISE EXCEPTION 'exchange_bad_grant'; END IF;
    -- Initial grants are not silently reissued by a subsequent Save to PG.
    INSERT INTO a_exchange_acl VALUES(b.plan_type_id,peer_code,who,site_ref,rights) ON CONFLICT DO NOTHING;
END $$;

-- Previously published descriptors and setup receipts included local
-- writer and form settings. They cannot change the meaning of a field or
-- a key in an outstanding message. Compare the remaining wire contract.
CREATE FUNCTION a_exchange_wire_descriptor(d jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT jsonb_set(d,'{types}',coalesce(jsonb_object_agg(t.key,
        jsonb_set(t.value - ARRAY['numbering','auto_numbering','check_unique','series'],
            '{fields}',coalesce((SELECT jsonb_object_agg(f.key,f.value - ARRAY['required','master'])
                FROM jsonb_each(t.value->'fields') f),'{}'),false)),'{}'),false)
    FROM jsonb_each(d->'types') t
$$;

-- Publish accounting semantics in wire names. Storage names, allocation
-- order, physical splitters and the local totals window are not part of a file.
CREATE FUNCTION a_exchange_column(p text,owner_id text,col text) RETURNS text
LANGUAGE plpgsql STABLE STRICT AS $$
DECLARE wire text;
BEGIN
    SELECT wire_name INTO STRICT wire FROM a_exchange_name
    WHERE plan_id=p AND scope='field:'||owner_id AND local_name=col;
    RETURN wire;
END $$;

CREATE FUNCTION a_exchange_accounting_contract(p text,target text,kind a_type_typ) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    model jsonb; chart jsonb; binding jsonb; chart_id text; row_id text; shape jsonb;
    category text; part jsonb; fields jsonb; first_col text; credit_col text;
BEGIN
    IF kind NOT IN ('md_chart_of_accounts','md_accounting_register') THEN RETURN NULL; END IF;
    SELECT bindings INTO STRICT model FROM a_accounting_binding_store WHERE id=1;
    binding:=model->'register'->target;
    chart_id:=CASE WHEN kind='md_chart_of_accounts' THEN target ELSE binding->>'coa_type_id' END;
    chart:=model->'coa'->chart_id;
    IF chart IS NULL THEN RAISE EXCEPTION 'exchange_accounting_binding'; END IF;
    IF chart->>'ext_dim_field' IS NOT NULL THEN
        SELECT f.type_id INTO STRICT row_id FROM a_exchange_field f
        WHERE f.owner_id=chart_id AND f.name=chart->>'ext_dim_field';
    END IF;
    IF kind='md_chart_of_accounts' THEN
        RETURN jsonb_build_object(
            'mask',chart->'code_mask','auto_order',chart->'auto_order_by_code','order_length',chart->'order_length',
            'width',chart->'max_ext_dimension_count','plan',a_exchange_name_for(p,'type',chart->>'plan_type_id'),
            'assignments',a_exchange_column(p,chart_id,chart->>'ext_dim_field'),
            'kind',a_exchange_column(p,row_id,chart->>'ext_dim_kind_field'),
            'turnovers_only',a_exchange_column(p,row_id,chart->>'ext_dim_to_field'),
            'flags',(SELECT jsonb_object_agg(a_exchange_column(p,chart_id,f->>'col'),true)
                     FROM jsonb_array_elements(chart->'accounting_flags') f),
            'assignment_flags',(SELECT jsonb_object_agg(a_exchange_column(p,row_id,f->>'col'),true)
                     FROM jsonb_array_elements(chart->'ext_dimension_accounting_flags') f));
    END IF;

    shape:=jsonb_build_object('extra_keys',1,'chart',a_exchange_name_for(p,'type',chart_id),
        'plan',a_exchange_name_for(p,'type',binding->>'plan_type_id'),
        'correspondence',binding->'correspondence','adjustment',binding->'period_adjustment_length',
        'width',binding->'max_ext_dimension_count');
    FOREACH category IN ARRAY ARRAY['dimensions','resources'] LOOP
        fields:='{}';
        FOR part IN SELECT value FROM jsonb_array_elements(binding->category) LOOP
            first_col:=a_exchange_column(p,target,coalesce(part->>'dr_col',part->>'col'));
            credit_col:=a_exchange_column(p,target,part->>'cr_col');
            IF fields ? first_col THEN RAISE EXCEPTION 'exchange_accounting_binding'; END IF;
            fields:=fields||jsonb_build_object(first_col,jsonb_build_object(
                'credit',credit_col,'balance',part->'balance','precision',part->'precision',
                'deny_incomplete',part->'deny_incomplete_values',
                'flag',a_exchange_column(p,chart_id,part->>'accounting_flag'),
                'assignment_flag',a_exchange_column(p,row_id,part->>'ext_dim_flag')));
        END LOOP;
        shape:=shape||jsonb_build_object(category,fields);
    END LOOP;
    FOREACH category IN ARRAY ARRAY['ext_slots_dr','ext_slots_cr','ext_slots_single'] LOOP
        SELECT jsonb_agg(jsonb_build_array(a_exchange_column(p,target,s->>'kind_col'),
            a_exchange_column(p,target,s->>'val_col')) ORDER BY (s->>'slot')::integer)
        INTO fields FROM jsonb_array_elements(binding->category) s;
        shape:=shape||jsonb_build_object(category,fields);
    END LOOP;
    RETURN shape;
END $$;

CREATE PROCEDURE a_exchange_compile_contract(p text) LANGUAGE plpgsql AS $$
<<calc>>
DECLARE
    b a_exchange_plan_binding := a_exchange_plan(p);
    id_plan text := b.plan_type_id; names jsonb := b.mapping;
    descriptor jsonb; addresses jsonb; dictionary jsonb; r record; bad text;
    previous jsonb; history jsonb;
BEGIN
    DELETE FROM a_exchange_name WHERE plan_id=id_plan;
    INSERT INTO a_exchange_name
    SELECT id_plan,'type',t.id,t.name,coalesce(names->'types'->>t.name,t.name)
    FROM a_exchange_type t WHERE t.storage NOT IN ('f','r') AND t.id NOT LIKE '2%' AND
        (t.application OR t.storage IN ('d','u','c','s') AND t.kind NOT IN ('md_blob','md_site'))
        AND t.kind<>'md_site' AND t.name !~ '^(a_|md_dynamic_view$|sys_event_log_entry$)';
    -- System enumerations use integer storage. Keep their type tokens
    -- distinct from the integer domain, including inside embedded data.
    INSERT INTO a_exchange_name
    SELECT DISTINCT id_plan,'type','enum:'||v.name,v.name,names->'types'->>v.name
    FROM a_exchange_field f CROSS JOIN LATERAL (VALUES(f.spec->>'system_enum')) v(name)
    WHERE v.name IS NOT NULL AND names->'types' ? v.name;
    INSERT INTO a_exchange_name
    SELECT id_plan,'field:'||t.id,f.id,f.name,coalesce(names->'fields'->coalesce(outer_type.name,t.name)->>f.name,f.name)
    FROM a_exchange_type t JOIN a_exchange_field f ON f.owner_id=t.id
    LEFT JOIN a_exchange_type outer_type ON t.storage='r' AND outer_type.storage='s'
        AND outer_type.id='1'||right(t.id,4)
    WHERE f.transferable AND (t.application OR t.storage IN ('c','r'));
    INSERT INTO a_exchange_name
    SELECT id_plan,'predefined:'||t.id,v.value,v.key,coalesce(names->'predefined'->t.name->>v.key,v.key)
    FROM a_exchange_type t CROSS JOIN LATERAL jsonb_each_text(t.spec->'predefined') v
    WHERE t.application AND t.kind NOT IN ('md_settings','md_exchange_plan','md_site');
    IF EXISTS (SELECT FROM jsonb_each(coalesce(names->'types','{}')) k
        WHERE jsonb_typeof(k.value)<>'string' OR (k.value#>>'{}') ~ '^(a_|pg_|md_dynamic_view$|sys_event_log_entry$)'
           OR NOT EXISTS (SELECT FROM a_exchange_name n
            WHERE n.plan_id=id_plan AND n.scope='type' AND n.local_name=k.key))
    THEN RAISE EXCEPTION 'exchange_invalid_type_map'; END IF;
    FOR r IN SELECT k.key,k.value,x.scope FROM (VALUES ('fields','field:'),('predefined','predefined:')) x(category,scope)
             CROSS JOIN LATERAL jsonb_each(coalesce(names->x.category,'{}')) k LOOP
        IF NOT EXISTS(SELECT FROM a_exchange_type WHERE name=r.key) OR EXISTS(
            SELECT FROM jsonb_each(r.value) e WHERE jsonb_typeof(e.value)<>'string' OR NOT EXISTS(
                SELECT FROM a_exchange_name n JOIN a_exchange_type t ON t.name=r.key AND n.scope=r.scope||
                CASE WHEN t.storage='s' THEN '2'||right(t.id,4) ELSE t.id END
                 WHERE n.plan_id=id_plan AND n.local_name=e.key))
        THEN RAISE EXCEPTION 'exchange_invalid_field_map'; END IF;
    END LOOP;

    -- Traverse only dependencies of data in this plan. A referenced node
    -- contributes its address family, never the local contact details.
    DROP TABLE IF EXISTS pg_temp.tmp_exchange_reachable;
    CREATE TEMP TABLE tmp_exchange_reachable ON COMMIT DROP AS
    WITH RECURSIVE fields AS MATERIALIZED (
        SELECT f.owner_id,f.type_id,f.spec FROM a_exchange_field f JOIN a_exchange_type t ON t.id=f.owner_id
         WHERE f.transferable AND (t.storage<>'t' OR EXISTS(SELECT FROM a_exchange_plan_content
            WHERE plan_type_id=id_plan AND target_type_id=t.id))
    ), edges(owner,child) AS (
        SELECT owner_id,type_id FROM fields
        UNION SELECT t.id,x FROM a_exchange_type t CROSS JOIN LATERAL jsonb_array_elements_text(t.spec->'reference_type_ids') x
        UNION SELECT f.owner_id,x FROM fields f CROSS JOIN LATERAL jsonb_array_elements_text(f.spec->'choices') x
        UNION SELECT t.id,'2'||right(t.id,4) FROM a_exchange_type t WHERE t.storage='s'
    ), reached(id) AS (
        SELECT target_type_id FROM a_exchange_plan_content WHERE plan_type_id=id_plan
        UNION SELECT e.child FROM reached a JOIN edges e ON e.owner=a.id
    ) SELECT * FROM reached;
    SELECT t.name INTO bad FROM tmp_exchange_reachable x LEFT JOIN a_exchange_type t ON t.id=x.id
    WHERE t.id IS NULL OR t.kind::text IN ('md_blob','md_shared_scalar','md_site') OR
        (t.storage='t' AND (NOT t.application OR t.name ~ '^(a_|md_dynamic_view$|sys_event_log_entry$)')) LIMIT 1;
    IF FOUND THEN RAISE EXCEPTION 'exchange_unavailable_type: %.%',p,bad; END IF;
    SELECT jsonb_object_agg(n.scope||'.'||n.local_id,n.local_name) INTO dictionary
      FROM a_exchange_name n WHERE n.plan_id=id_plan AND n.scope NOT LIKE 'predefined:%';
    SELECT a_exchange_wire_descriptor(h.descriptor) INTO previous FROM a_exchange_contract h
        WHERE h.plan_type_id=id_plan AND h.contract_id=b.contract_id;

    -- The current offer exposes only the reachable graph. Recompile the
    -- earlier wire shapes from today's names and fields as well, including
    -- those needed only for an outstanding packet or a later re-inclusion.
    WITH shape AS MATERIALIZED (
        SELECT m.wire_name,x.id IS NOT NULL AS reachable,c.target_type_id IS NOT NULL AS member,
            CASE WHEN t.storage='t' AND t.kind IN ('md_catalog','md_document','md_characteristic_type_plan','md_chart_of_accounts')
                 THEN right(t.id,4) END AS suffix,
            jsonb_strip_nulls(jsonb_build_object('kind',t.kind,'storage',t.storage,
                'content',coalesce(c.key_kind,h.spec->>'content'),
           'period',t.spec->'register_periodicity',
           'accounting',a_exchange_accounting_contract(id_plan,t.id,t.kind),
           'base',CASE WHEN t.storage='d' THEN t.spec->'new_base' END,
           'constraints',CASE WHEN t.storage='d' THEN t.spec->'new_checks' END,
           'predefined',(SELECT jsonb_agg(n.wire_name ORDER BY n.wire_name COLLATE "C") FROM a_exchange_name n
               WHERE n.plan_id=id_plan AND n.scope='predefined:'||t.id),
           'members',a_exchange_members(id_plan,t.id),
           'fields',CASE WHEN c.target_type_id IS NOT NULL OR h.spec ? 'content' OR t.storage IN ('c','s') THEN
               a_exchange_field_contract(id_plan,CASE WHEN t.storage='s' THEN '2'||right(t.id,4) ELSE t.id END) END)) AS spec
        FROM a_exchange_type t JOIN a_exchange_name m ON m.plan_id=id_plan AND m.scope='type' AND m.local_id=t.id
        LEFT JOIN tmp_exchange_reachable x ON x.id=t.id
        LEFT JOIN a_exchange_plan_content c ON c.plan_type_id=id_plan AND c.target_type_id=t.id
        CROSS JOIN LATERAL (SELECT previous->'types'->m.wire_name AS spec) h
        WHERE t.storage NOT IN ('f','r') AND t.id NOT LIKE '2%' AND (x.id IS NOT NULL OR h.spec IS NOT NULL)
            AND (t.storage<>'t' OR t.application)
    )
    SELECT jsonb_build_object('plan',a_exchange_name_for(id_plan,'type',id_plan),
             'types',coalesce(jsonb_object_agg(wire_name,CASE WHEN NOT member AND spec ? 'content'
                 THEN spec - ARRAY['content','fields'] ELSE spec END) FILTER (WHERE reachable),'{}')),
           jsonb_build_object('plan',a_exchange_name_for(id_plan,'type',id_plan),
             'types',coalesce(jsonb_object_agg(wire_name,spec),'{}')),
           jsonb_object_agg(wire_name,suffix) FILTER (WHERE suffix IS NOT NULL)
      INTO descriptor,history,addresses FROM shape;
    IF b.contract_id IS NOT NULL THEN
        -- Promotion of a reference adds a key and fields. It cannot
        -- redefine any previously agreed part of the reference.
        IF previous IS NOT NULL THEN
            SELECT d.key INTO bad FROM jsonb_each(previous->'types') d
            WHERE d.value IS DISTINCT FROM CASE
                WHEN d.value->>'storage'='t' AND NOT d.value ? 'content' AND history->'types'->d.key ? 'content'
                THEN (history->'types'->d.key) - ARRAY['content','fields']
                ELSE history->'types'->d.key END
            ORDER BY (d.value ? 'content') DESC,d.key COLLATE "C" LIMIT 1;
            IF previous->'plan' IS DISTINCT FROM history->'plan' OR bad IS NOT NULL THEN
                RAISE EXCEPTION 'exchange_contract_changed: % % — % %. Keep agreed fields and aliases after removal from Content. Finish outstanding messages, close channels and coordinate a new contract ID on both sides with a_exchange_configure.',
                    p,b.contract_id,coalesce(bad,previous->>'plan'),
                    CASE WHEN bad IS NULL THEN 'plan alias changed'
                         WHEN history->'types' ? bad THEN 'wire definition changed'
                         ELSE 'type or alias removed' END;
            END IF;
        END IF;
        INSERT INTO a_exchange_contract VALUES(id_plan,b.contract_id,history)
        ON CONFLICT (plan_type_id,contract_id) DO UPDATE SET descriptor=excluded.descriptor;
    END IF;
    IF a_exchange_open(id_plan) AND NOT coalesce(addresses,'{}') @> b.domains THEN
        RAISE EXCEPTION 'exchange_open_contract: %',p;
    END IF;
    UPDATE a_exchange_plan_binding x SET descriptor=calc.descriptor,
        domains=coalesce(addresses,'{}'), local_names=calc.dictionary,
        dictionary=CASE WHEN x.local_names IS DISTINCT FROM calc.dictionary
                        THEN gen_random_uuid() ELSE x.dictionary END WHERE plan_type_id=id_plan;
END $$;

CREATE FUNCTION a_exchange_members(p text, value_type text) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_agg(a_exchange_name_for(p,'type',s) ORDER BY a_exchange_name_for(p,'type',s) COLLATE "C")
    FROM a_exchange_type t CROSS JOIN LATERAL jsonb_array_elements_text(t.spec->'reference_type_ids') s
    WHERE t.id=value_type
$$;

CREATE FUNCTION a_exchange_field_contract(p text, owner text) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_object_agg(coalesce(a_exchange_name_for(p,'field:'||owner,f.id),f.name),
        (f.spec - ARRAY['choices','values','accounting_value_id']) ||
        CASE WHEN f.spec ? 'accounting_value_id' THEN jsonb_build_object('accounting_value',
            a_exchange_name_for(p,'field:'||owner,f.spec->>'accounting_value_id')) ELSE '{}'::jsonb END ||
        CASE WHEN f.spec ? 'system_enum' THEN jsonb_build_object('system_enum',
            coalesce(a_exchange_name_for(p,'type','enum:'||(f.spec->>'system_enum')),f.spec->>'system_enum'))
            ELSE '{}'::jsonb END ||
        -- Public field aliases cannot turn an owner into a parent, a
        -- recorder into an ordinary reference, or a folder flag into data.
        CASE WHEN f.id IN ('-4','-5','-6','-7','-8','-10','-11','-12','-13','-14','-19',
                           '-23','-24','-25','-26','-27','-28','-29','-30')
            THEN jsonb_build_object('semantic',CASE f.id WHEN '-10' THEN 'posted$' ELSE f.name END)
            ELSE '{}'::jsonb END ||
        jsonb_build_object('kind',f.kind,
            'target',CASE WHEN t.storage='f' THEN a_exchange_name_for(p,'type','1'||t.id)
                 WHEN t.id LIKE '2%' THEN NULL ELSE a_exchange_name_for(p,'type',t.id) END,
            'members',a_exchange_members(p,t.id),
            'values',(SELECT jsonb_agg(x ORDER BY x COLLATE "C") FROM jsonb_object_keys(f.spec->'values') x),
            'choices',(SELECT jsonb_agg(a_exchange_name_for(p,'type',x) ORDER BY a_exchange_name_for(p,'type',x) COLLATE "C")
                 FROM jsonb_array_elements_text(f.spec->'choices') x)))
    FROM a_exchange_field f JOIN a_exchange_type t ON t.id=f.type_id
    WHERE f.owner_id=owner AND f.transferable
$$;

CREATE PROCEDURE a_exchange_finalize_publication() LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
    PERFORM a_tx_mark(ARRAY[a_tx_key(1,'publication','{}')]);
    FOR r IN SELECT plan_table_name FROM a_exchange_plan_binding ORDER BY plan_type_id LOOP
        PERFORM a_exchange_this_node(r.plan_table_name);
        CALL a_exchange_compile_contract(r.plan_table_name);
        CALL a_exchange_check_identities(a_exchange_plan(r.plan_table_name));
    END LOOP;
    FOR r IN SELECT p.oid::regprocedure AS obj FROM pg_proc p WHERE p.pronamespace=current_schema()::regnamespace AND
        (p.proname IN (SELECT procedure_name FROM a_exchange_operation) OR p.proname='a_custom_trigger_dispatch') LOOP
        EXECUTE format('REVOKE ALL ON ROUTINE %s FROM PUBLIC,r1_runtime',r.obj);
    END LOOP;
END $$;

-- Publication always comes first, including for a write outside a plan
-- whose handler may write a participating object. Only publication advances
-- the schema witness. A fixed snapshot must not reuse the old dictionary.
CREATE PROCEDURE a_exchange_barrier(removing_marked boolean DEFAULT false) LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_advisory_xact_lock_shared(hashtext(current_database()),hashtext(current_schema()));
    IF current_setting('transaction_isolation') IN ('repeatable read','serializable') THEN
        PERFORM a_tx_check(ARRAY[a_tx_key(1,'publication','{}')]);
    END IF;
    -- A confirmed marked deletion scans all reference sources. Let writers
    -- already inside finish before its NOWAIT relation locks and fresh scan.
    PERFORM a_tx_lock(a_tx_key(2,'reference-scan','{}'),NOT removing_marked);
END $$;

CREATE FUNCTION a_exchange_pair_key(p text,node uuid) RETURNS bigint LANGUAGE sql STABLE STRICT AS $$
    SELECT a_tx_key(5,'pair:'||p,to_jsonb(node))
$$;
CREATE FUNCTION a_exchange_membership(p text) RETURNS bigint LANGUAGE sql STABLE STRICT AS $$
    SELECT a_tx_key(10,'members',to_jsonb(p))
$$;
CREATE FUNCTION a_exchange_address_key(p text,node uuid) RETURNS bigint LANGUAGE sql STABLE STRICT AS $$
    SELECT a_tx_key(15,'address:'||p,to_jsonb(node))
$$;
CREATE FUNCTION a_exchange_range(p text,node uuid,target text) RETURNS bigint LANGUAGE sql STABLE STRICT AS $$
    SELECT a_tx_key(20,'queue-range:'||p||':'||node,to_jsonb(target))
$$;
-- A full registration reads business rows even if their automatic
-- registration was disabled. Keep its snapshot witness separate from
-- queue ranges so an unregistered change cannot invalidate an export.
CREATE FUNCTION a_exchange_contents_key(target text) RETURNS bigint LANGUAGE sql STABLE STRICT AS $$
    SELECT a_tx_key(21,'contents',to_jsonb(target))
$$;
CREATE FUNCTION a_exchange_data_key(target text,k jsonb) RETURNS bigint LANGUAGE sql STABLE STRICT AS $$
    -- A deletion owns D before it can enumerate R(D). A set writer
    -- must pin D first, even when the hash of the set sorts below D.
    SELECT a_tx_key(CASE WHEN k ? '-14' THEN 31 ELSE 30 END,'data:'||target,k)
$$;
CREATE FUNCTION a_exchange_queue_key(p text,node uuid,target text,k jsonb)
RETURNS bigint LANGUAGE sql STABLE STRICT AS $$
    SELECT a_tx_key(50,'queue:'||p||':'||node||':'||target,k)
$$;
CREATE FUNCTION a_exchange_identity_key(target text,k jsonb) RETURNS bigint LANGUAGE sql STABLE STRICT AS $$
    SELECT a_tx_key(55,'key-id:'||target,k)
$$;

-- Pair sequencing does not pin an address for registration. Transitions
-- participate in both protocols. Insert/remove also changes the actual set
-- enumerated by every ordinary writer of a member type.
CREATE PROCEDURE a_exchange_transition(p text,node uuid,membership_change boolean DEFAULT false)
LANGUAGE plpgsql AS $$
DECLARE address_id bigint:=a_exchange_address_key(p,node); members bigint:=a_exchange_membership(p);
BEGIN
    CALL a_exchange_barrier();
    IF node IS NULL THEN RAISE EXCEPTION 'exchange_unknown_node'; END IF;
    PERFORM a_tx_lock(a_exchange_pair_key(p,node));
    PERFORM a_tx_lock(members,NOT membership_change);
    IF membership_change THEN PERFORM a_tx_mark(ARRAY[members]);
    ELSE PERFORM a_tx_check(ARRAY[members]); END IF;
    PERFORM a_tx_lock(address_id);
    PERFORM a_tx_mark(ARRAY[address_id]);
    PERFORM a_tx_check(ARRAY[address_id],true);
END $$;

CREATE PROCEDURE a_exchange_pin(p text,nodes uuid[]) LANGUAGE plpgsql AS $$
DECLARE ids bigint[]; membership_id bigint:=a_exchange_membership(p);
BEGIN
    IF array_position(nodes,NULL) IS NOT NULL THEN RAISE EXCEPTION 'exchange_unknown_node'; END IF;
    PERFORM a_tx_lock(membership_id,true);
    PERFORM a_tx_check(ARRAY[membership_id]);
    SELECT array_agg(a_exchange_address_key(p,n)) INTO ids FROM unnest(nodes) n;
    PERFORM a_tx_locks('{}',ids);
    PERFORM a_tx_check(ids);
END $$;

-- A registration needs the same domain and physical existence checks as
-- the channel path, without owning the message counter. The self node
-- exists but is not an addressable peer. Keep these denials distinct.
CREATE PROCEDURE a_exchange_pin_node(b a_exchange_plan_binding,node uuid) LANGUAGE plpgsql AS $$
DECLARE present boolean;
BEGIN
    IF node IS NULL OR right(node::text,4)<>right(b.plan_type_id,4) OR
        node<='00000000-0000-0000-0000-00000000ffff'::uuid THEN RAISE EXCEPTION 'exchange_unknown_node'; END IF;
    CALL a_exchange_pin(b.plan_type_id,ARRAY[node,b.this_node]);
    EXECUTE format('SELECT EXISTS(SELECT FROM %I.%I WHERE ref$=$1)',current_schema(),b.plan_table_name)
        INTO present USING node;
    IF NOT present THEN RAISE EXCEPTION 'exchange_unknown_node'; END IF;
END $$;

-- Read the plan list from the published dictionary, then protect each
-- membership before enumerating peers. One object can be in several plans.
CREATE FUNCTION a_exchange_members(targets text[]) RETURNS text[] LANGUAGE plpgsql AS $$
DECLARE plans text[]; members bigint[];
BEGIN
    SELECT array_agg(plan_type_id),array_agg(a_exchange_membership(plan_type_id))
        INTO plans,members FROM a_exchange_plan_content WHERE target_type_id=ANY(targets);
    IF members IS NOT NULL THEN
        PERFORM a_tx_locks('{}',members);
        PERFORM a_tx_check(members);
    END IF;
    RETURN plans;
END $$;

-- Packet protection covers multiple types. Include closed peers: activation,
-- freeze, suspension and restart affect the recipient decision.
CREATE PROCEDURE a_exchange_targets(targets text[]) LANGUAGE plpgsql AS $$
DECLARE addresses bigint[]; ranges bigint[];
BEGIN
    IF a_exchange_members(targets) IS NULL THEN RETURN; END IF;
    SELECT array_agg(DISTINCT a_exchange_address_key(r.plan_type_id,r.node_ref)),
           array_agg(a_exchange_range(r.plan_type_id,r.node_ref,t.target_type_id))
        INTO addresses,ranges FROM a_exchange_plan_content t JOIN a_exchange_peer r USING(plan_type_id)
        WHERE t.target_type_id=ANY(targets) AND r.state<>'retired';
    IF addresses IS NULL THEN RETURN; END IF;
    PERFORM a_tx_locks('{}',addresses||ranges);
    PERFORM a_tx_check(addresses);
END $$;

-- The actual typed key is independent of plan and channel. The sender of
-- an incoming write is special: a new registration after acceptance
-- must survive and belongs to the next export. Existing decisions and ACKs
-- are locked in the import preparation phase.
CREATE PROCEDURE a_exchange_write_keys(target text,keys jsonb[],loading boolean DEFAULT false,
    preliminary boolean DEFAULT false)
LANGUAGE plpgsql AS $$
DECLARE ids bigint[]; addresses bigint[]; ranges bigint[]; sender uuid; pending_ids bigint[]; docs bigint[];
    plans text[]; r record; k jsonb;
BEGIN
    IF coalesce(cardinality(keys),0)=0 THEN RETURN; END IF;
    plans:=a_exchange_members(ARRAY[target]);
    IF loading THEN
        SELECT peer INTO sender FROM a_exchange_context WHERE pid=pg_backend_pid() AND xid=pg_current_xact_id()
            AND phase='applying' AND active_key IS NOT NULL AND NOT EXISTS (
                SELECT FROM a_exchange_scope WHERE pid=pg_backend_pid() AND xid=pg_current_xact_id());
    END IF;
    FOREACH k IN ARRAY keys LOOP
        ids:=array_append(ids,a_exchange_data_key(target,k));
        IF NOT loading AND k ? '-14' THEN
            docs:=array_append(docs,a_exchange_data_key('1'||right(k->>'-14',4),jsonb_build_object('-1',k->'-14')));
        END IF;
    END LOOP;
    -- A single target only needs one pass over the pinned peer list.
    -- Order all resources together, including data outside the plan.
    IF plans IS NOT NULL THEN
        FOR r IN SELECT plan_type_id,node_ref FROM a_exchange_peer
            WHERE plan_type_id=ANY(plans) AND state<>'retired' LOOP
            addresses:=array_append(addresses,a_exchange_address_key(r.plan_type_id,r.node_ref));
            ranges:=array_append(ranges,a_exchange_range(r.plan_type_id,r.node_ref,target));
            IF r.node_ref IS DISTINCT FROM sender THEN
                FOREACH k IN ARRAY keys LOOP
                    pending_ids:=array_append(pending_ids,a_exchange_queue_key(r.plan_type_id,r.node_ref,target,k));
                END LOOP;
            END IF;
        END LOOP;
    END IF;
    -- Only an ordinary recorder set outside all plans can use the schema
    -- fence in place of its set and document locks. Keep snapshot checks
    -- and change witnesses, including for a previously absent set.
    IF plans IS NOT NULL OR loading IS NOT FALSE OR preliminary IS NOT FALSE
       OR cardinality(keys)<>1 OR docs IS NULL OR NOT a_tx_publication_exclusive() THEN
        PERFORM a_tx_locks(ids||pending_ids,addresses||ranges||docs);
    END IF;
    PERFORM a_tx_check(addresses||docs||pending_ids||CASE WHEN preliminary THEN ids END);
    IF NOT preliminary THEN
        PERFORM a_tx_mark(ids);
        IF plans IS NOT NULL THEN PERFORM a_tx_mark(addresses||a_exchange_contents_key(target),true); END IF;
    END IF;
END $$;

CREATE PROCEDURE a_exchange_object(target text,ref uuid,loading boolean,member_change boolean)
LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS(SELECT FROM a_exchange_plan_binding WHERE plan_type_id=target) THEN
        CALL a_exchange_transition(target,ref,member_change);
    ELSIF EXISTS(SELECT FROM a_exchange_plan_content WHERE target_type_id=target) OR
          EXISTS(SELECT FROM a_type_map WHERE id=target AND typ='md_document') THEN
        CALL a_exchange_write_keys(target,ARRAY[jsonb_build_object('-1',ref)],loading);
    END IF;
END $$;

CREATE PROCEDURE a_exchange_lock_node(p text, node uuid) LANGUAGE plpgsql AS $$
DECLARE tab text; actual uuid; local_node uuid;
BEGIN
    CALL a_exchange_barrier();
    SELECT plan_table_name,this_node INTO tab,local_node FROM a_exchange_plan_binding WHERE plan_type_id=p;
    IF tab IS NULL OR node IS NULL OR right(node::text,4)<>right(p,4) OR
       node<='00000000-0000-0000-0000-00000000ffff'::uuid THEN RAISE EXCEPTION 'exchange_unknown_node'; END IF;
    PERFORM a_tx_lock(a_exchange_pair_key(p,node));
    -- A suspension can change permission without modifying either counter.
    -- Check both addresses even on an empty export, a retry or a bare ACK.
    CALL a_exchange_pin(p,ARRAY[node,local_node]);
    EXECUTE format('SELECT ref$ FROM %I.%I WHERE ref$=$1 FOR UPDATE',current_schema(),tab)
        INTO STRICT actual USING node;
EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'exchange_unknown_node';
END $$;

CREATE FUNCTION a_exchange_has(p text, code text, who uuid, at_site uuid, capability text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS(SELECT FROM a_exchange_acl a JOIN a_auth_user u ON u.id=a.actor
        WHERE a.actor=who AND a.site=at_site AND a.plan_type_id=p AND a.peer_code=code
        AND capability=ANY(a.rights) AND NOT EXISTS(SELECT FROM a_exchange_suspension s
            WHERE (s.plan_type_id,s.peer_code,s.actor,s.site)=(a.plan_type_id,a.peer_code,a.actor,a.site)
                AND s.capability=a_exchange_has.capability));
$$;

CREATE PROCEDURE a_exchange_require(ctx a_ctx, p text, node uuid, capability text)
LANGUAGE plpgsql AS $$
DECLARE code text;
BEGIN
    SELECT address INTO code FROM a_exchange_peer WHERE plan_type_id=p AND node_ref=node AND state<>'retired';
    IF ctx.real_user_ref IS DISTINCT FROM ctx.current_user_ref OR
       NOT a_exchange_has(p,code,ctx.current_user_ref,ctx.site,capability) THEN
        RAISE EXCEPTION 'exchange_access_denied';
    END IF;
END $$;

-- Node assignment and the file envelope have different number domains.
-- Normalize local integer arguments before casting them to a typed row.
CREATE FUNCTION a_exchange_node_number(p text,node uuid,v jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE STRICT AS $$
DECLARE n numeric;
BEGIN
    IF jsonb_typeof(v)<>'number' THEN RAISE EXCEPTION 'exchange_invalid_number'; END IF;
    n:=v::numeric;
    IF n<>trunc(n) THEN RAISE EXCEPTION 'exchange_invalid_number'; END IF;
    IF n BETWEEN 0 AND 4294967295 THEN RETURN v; END IF;
    IF EXISTS(SELECT FROM a_exchange_peer WHERE plan_type_id=p AND node_ref=node AND state NOT IN ('local','closed'))
        OR EXISTS(SELECT FROM a_exchange_plan_binding WHERE plan_type_id=p AND this_node=node)
    THEN
        PERFORM a_exchange_number(v,true);
        RETURN v;
    END IF;
    RETURN to_jsonb(mod(mod(n,4294967296)+4294967296,4294967296));
END $$;

-- Nodes are managed objects. JSON writes never set predefined_name$. Restore
-- the one protected name on the typed candidate before handing it to handlers.
CREATE PROCEDURE a_exchange_check_node(p text, node uuid, old_row jsonb, candidate regclass, stage text,
    INOUT fields jsonb)
LANGUAGE plpgsql AS $$
DECLARE b a_exchange_plan_binding; v jsonb; original jsonb; addr text; mine boolean; restoring boolean:=false;
BEGIN
    SELECT * INTO STRICT b FROM a_exchange_plan_binding WHERE plan_type_id=p;
    mine := node=b.this_node;
    IF old_row IS NOT NULL THEN
        CALL a_exchange_lock_node(p,node);
    END IF;
    IF candidate IS NULL THEN v:=fields;
    ELSE EXECUTE format('SELECT to_jsonb(c) FROM %s c',candidate) INTO STRICT v;
    END IF;
    IF stage<>'stored' AND NOT mine AND
        ((v->>'sent_no$')::bigint>4294967295 OR (v->>'received_no$')::bigint>4294967295) THEN
        -- The typed server path and BeforeWrite can supply a value
        -- directly in the wider transport domain.
        v:=v||jsonb_build_object('sent_no$',a_exchange_node_number(p,node,v->'sent_no$')::bigint,
            'received_no$',a_exchange_node_number(p,node,v->'received_no$')::bigint);
        IF candidate IS NOT NULL THEN
            EXECUTE format('UPDATE %s SET sent_no$=$1,received_no$=$2',candidate)
                USING (v->>'sent_no$')::bigint,(v->>'received_no$')::bigint;
        END IF;
    END IF;
    IF stage='start' AND mine AND v->>'predefined_name$' IS NULL THEN
        IF candidate IS NOT NULL THEN
            EXECUTE format('UPDATE %s SET predefined_name$=''this_node$''',candidate);
        END IF;
        v := v||'{"predefined_name$":"this_node$"}'::jsonb;
    END IF;
    IF candidate IS NULL THEN fields:=v; END IF;
    addr := v->>'code$';
    -- A trusted reload may recreate the same local-only peer after clearing
    -- a dataset. Keep the tombstone through validation. Only the existing
    -- stored transition below may replace it, under the membership lock.
    IF old_row IS NULL AND NOT mine AND b.contract_id IS NULL AND EXISTS (
        SELECT FROM a_exchange_peer WHERE plan_type_id=p AND node_ref=node
            AND address=addr AND state='retired' AND channel_id IS NULL
    ) THEN
        restoring := (a_exchange_current_scope()).load_mode IS TRUE
            AND NOT EXISTS (SELECT FROM a_exchange_plan_content WHERE plan_type_id=p)
            AND NOT EXISTS (SELECT FROM a_exchange_contract WHERE plan_type_id=p)
            AND NOT EXISTS (SELECT FROM a_exchange_channel WHERE plan_type_id=p)
            AND NOT EXISTS (SELECT FROM a_exchange_node_map WHERE plan_type_id=p)
            AND NOT EXISTS (SELECT FROM a_exchange_acl WHERE plan_type_id=p);
    END IF;
    original := coalesce(old_row,'{"sent_no$":0,"received_no$":0,"exchange_date$":"0001-01-01T00:00:00"}'::jsonb);
    IF (v->>'ref$')::uuid IS DISTINCT FROM node OR
       (v->>'predefined_name$') IS DISTINCT FROM (CASE WHEN mine THEN 'this_node$' END)
       OR (mine OR EXISTS (SELECT FROM a_exchange_peer WHERE plan_type_id=p AND node_ref=node
            AND state NOT IN ('local','closed'))) AND NOT restoring AND
          (v->'sent_no$',v->'received_no$',v->'exchange_date$') IS DISTINCT FROM
          (original->'sent_no$',original->'received_no$',original->'exchange_date$')
       OR mine AND (old_row IS NULL OR (v->>'is_deleted$')::boolean IS DISTINCT FROM false
            AND NOT (a_exchange_current_scope()).load_mode)
       OR old_row IS NOT NULL AND (old_row->>'ref$')::uuid<>node
       OR addr IS NULL OR mine AND addr IS DISTINCT FROM b.address AND a_exchange_open(p)
       OR EXISTS (SELECT FROM a_exchange_peer WHERE plan_type_id=p AND
           (address=addr AND node_ref<>node AND state<>'retired'
             OR node_ref=node AND (state='retired' AND NOT restoring
                OR address<>addr AND state NOT IN ('local','closed'))))
       OR NOT mine AND old_row IS NOT NULL AND NOT EXISTS (
           SELECT FROM a_exchange_peer WHERE plan_type_id=p AND node_ref=node)
       OR old_row->>'code$' IS DISTINCT FROM addr AND old_row IS NOT NULL AND EXISTS (
          SELECT FROM a_exchange_node_map m JOIN a_exchange_channel c USING(channel_id)
          WHERE m.plan_type_id=p AND m.node_ref=node AND c.stage NOT IN ('closed','cancelled'))
    THEN RAISE EXCEPTION 'exchange_node_protected'; END IF;
    IF stage='stored' AND (old_row IS NULL OR old_row->>'code$' IS DISTINCT FROM addr) THEN
        -- A retired address is reusable. The old mapping in a transport
        -- archive stays tied to its UUID, never to the new peer.
        DELETE FROM a_exchange_peer WHERE plan_type_id=p AND state='retired' AND address=addr;
        IF mine THEN
            UPDATE a_exchange_plan_binding SET address=addr WHERE plan_type_id=p;
        ELSIF old_row IS NULL THEN
            INSERT INTO a_exchange_peer(plan_type_id,node_ref,address,state) VALUES (p,node,addr,'local');
        ELSE
            UPDATE a_exchange_peer SET address=addr WHERE plan_type_id=p AND node_ref=node;
        END IF;
    END IF;
END $$;

CREATE PROCEDURE a_exchange_check_node(p text, node uuid, old_row jsonb, candidate regclass, stage text)
LANGUAGE plpgsql AS $$
DECLARE fields jsonb;
BEGIN
    CALL a_exchange_check_node(p,node,old_row,candidate,stage,fields);
END $$;

CREATE FUNCTION a_exchange_deletable(p text, node uuid, loading boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT loading IS TRUE AND EXISTS(
        SELECT FROM a_exchange_plan_binding WHERE plan_type_id=p AND this_node=node)
        OR EXISTS(SELECT FROM a_exchange_peer r WHERE r.plan_type_id=p AND r.node_ref=node
        AND (r.state='local' AND r.channel_id IS NULL OR r.state='closed' AND
             EXISTS(SELECT FROM a_exchange_channel WHERE channel_id=r.channel_id AND stage='closed'))
        AND NOT EXISTS (SELECT FROM a_exchange_channel c WHERE c.plan_type_id=p AND c.peer=node
            AND c.stage NOT IN ('cancelled','closed')));
$$;

CREATE PROCEDURE a_exchange_retire_node(p text, node uuid, finish boolean, loading boolean)
LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
    IF NOT finish THEN CALL a_exchange_lock_node(p,node); END IF;
    IF NOT a_exchange_deletable(p,node,loading) THEN RAISE EXCEPTION 'exchange_node_in_use'; END IF;
    IF NOT finish THEN RETURN; END IF;
    FOR r IN SELECT * FROM a_exchange_plan_content WHERE plan_type_id=p ORDER BY target_type_id LOOP
        EXECUTE format('DELETE FROM %I.%I WHERE plan_type_id$=$1 AND node_ref$=$2 AND channel_id$ IS NULL',
            current_schema(),r.chngr_table_name) USING p,node;
        EXECUTE format('SELECT EXISTS(SELECT FROM %I.%I WHERE plan_type_id$=$1 AND node_ref$=$2)',
            current_schema(),r.chngr_table_name) INTO finish USING p,node;
        IF finish THEN RAISE EXCEPTION 'exchange_node_in_use'; END IF;
    END LOOP;
    -- Keep the address as a tombstone, including for $node keys of cascaded rows.
    UPDATE a_exchange_peer SET state='retired' WHERE plan_type_id=p AND node_ref=node;
END $$;

CREATE FUNCTION a_exchange_addressable(p text, node uuid) RETURNS a_exchange_peer LANGUAGE plpgsql STABLE AS $$
DECLARE r a_exchange_peer;
BEGIN
    SELECT * INTO r FROM a_exchange_peer WHERE plan_type_id=p AND node_ref=node;
    IF NOT FOUND OR r.state NOT IN ('local','preparing','prepared','committed','active','closing','frozen','closed','cancelling')
    THEN RAISE EXCEPTION 'exchange_unavailable_recipient'; END IF;
    RETURN r;
END $$;

CREATE FUNCTION a_exchange_key_of(target text, source_row jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE cols jsonb; k jsonb;
BEGIN
    SELECT key_columns INTO cols FROM a_exchange_plan_content WHERE target_type_id=target LIMIT 1;
    IF cols IS NULL THEN RETURN NULL; END IF;
    IF cols='[]' THEN RETURN '{}'; END IF;
    SELECT jsonb_object_agg(f->>'id',source_row->(f->>'name')) INTO k FROM jsonb_array_elements(cols) f;
    IF k IS NULL OR EXISTS(SELECT FROM jsonb_each(k) WHERE value='null') THEN
        RAISE EXCEPTION 'exchange_incomplete_key';
    END IF;
    RETURN k;
END $$;

CREATE FUNCTION a_exchange_key_id(target text, k jsonb, make boolean DEFAULT true)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE id bigint;
BEGIN
    IF k IS NULL OR jsonb_typeof(k)<>'object' OR EXISTS(SELECT FROM jsonb_each(k) WHERE value='null')
       OR k='{}' AND NOT EXISTS (SELECT FROM a_exchange_plan_content
           WHERE target_type_id=target AND key_kind='info_key' AND key_columns='[]')
        THEN RAISE EXCEPTION 'exchange_incomplete_key'; END IF;
    SELECT key_id INTO id FROM a_exchange_key WHERE target_type_id=target AND val=k;
    IF id IS NULL AND make THEN
        CALL a_exchange_barrier();
        PERFORM a_tx_lock(a_exchange_identity_key(target,k));
        PERFORM a_tx_mark(ARRAY[a_exchange_identity_key(target,k)]);
        SELECT key_id INTO id FROM a_exchange_key WHERE target_type_id=target AND val=k;
        IF id IS NULL THEN
            INSERT INTO a_exchange_key(target_type_id,val) VALUES(target,k) RETURNING key_id INTO id;
        END IF;
    END IF;
    RETURN id;
END $$;

-- Read a registration without taking a tuple lock ahead of the ordered
-- address/key lock. Mutations already hold that lock (or the whole range).
-- Import also checks for newly visible sender registrations at decision time.
CREATE FUNCTION a_exchange_pending(p text, node uuid, kid bigint) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE tab text; value jsonb;
BEGIN
    SELECT c.chngr_table_name INTO tab FROM a_exchange_plan_content c JOIN a_exchange_key k
        ON c.target_type_id=k.target_type_id WHERE c.plan_type_id=p AND k.key_id=kid;
    IF tab IS NULL THEN RETURN NULL; END IF;
    EXECUTE format('SELECT jsonb_build_object(''id'',change_id$, ''number'',message_no$, ''channel'',channel_id$)
        FROM %I.%I WHERE plan_type_id$=$1 AND node_ref$=$2 AND key_id$=$3',current_schema(),tab)
        INTO value USING p,node,kid;
    RETURN value;
END $$;

-- Advance point and range witnesses for membership, changes of first
-- number and removals. Administrative readers check the per-address range.
CREATE PROCEDURE a_exchange_queue_changed(p text,node uuid,target text,kids bigint[])
LANGUAGE plpgsql AS $$
DECLARE q bigint[];
BEGIN
    IF coalesce(cardinality(kids),0)=0 THEN RETURN; END IF;
    SELECT array_agg(a_exchange_queue_key(p,node,target,k.val)) INTO q FROM a_exchange_key k
        WHERE k.target_type_id=target AND k.key_id=ANY(kids);
    PERFORM a_tx_locks(q);
    PERFORM a_tx_mark(q);
    PERFORM a_tx_mark(ARRAY[a_exchange_range(p,node,target),a_exchange_address_key(p,node)],true);
END $$;

-- One change id per key AND recipient. There is no payload in a queue.
CREATE FUNCTION a_exchange_enqueue(p text, node uuid, kid bigint, reserved uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE c a_exchange_plan_content; r a_exchange_peer; k jsonb; keys text; cols jsonb; next_id uuid:=coalesce(reserved,gen_random_uuid());
BEGIN
    r := a_exchange_addressable(p,node);
    SELECT t.* INTO STRICT c FROM a_exchange_plan_content t JOIN a_exchange_key a USING(target_type_id)
        WHERE a.key_id=kid AND t.plan_type_id=p;
    SELECT val INTO STRICT k FROM a_exchange_key WHERE key_id=kid;
    CALL a_exchange_queue_changed(p,node,c.target_type_id,ARRAY[kid]);
    SELECT string_agg(format('%I',x->>'column'),',' ORDER BY ord),
           jsonb_object_agg(x->>'column',k->(x->>'id'))
        INTO keys,cols FROM jsonb_array_elements(c.key_columns) WITH ORDINALITY e(x,ord);
    EXECUTE format('INSERT INTO %1$I.%2$I SELECT (jsonb_populate_record(NULL::%1$I.%2$I,$1)).*
        ON CONFLICT (%3$s) DO UPDATE SET
        message_no$=NULL,change_id$=excluded.change_id$,channel_id$=excluded.channel_id$,key_id$=excluded.key_id$',
        current_schema(),c.chngr_table_name,concat_ws(',',keys,'plan_type_id$,node_ref$'))
        USING coalesce(cols,'{}')||jsonb_build_object('node_ref$',node,'plan_type_id$',p,'change_id$',next_id,
            'key_id$',kid,'channel_id$',CASE WHEN r.state IN ('active','closing','frozen') THEN r.channel_id END);
    RETURN next_id;
END $$;

CREATE PROCEDURE a_exchange_violation(reason text) LANGUAGE plpgsql AS $$
BEGIN
    PERFORM nextval('a_exchange_denial');
    RAISE EXCEPTION USING MESSAGE=reason;
END $$;

CREATE FUNCTION a_exchange_current_scope() RETURNS a_exchange_scope LANGUAGE plpgsql AS $$
DECLARE s a_exchange_scope;
BEGIN
    SELECT * INTO s FROM a_exchange_scope WHERE pid=pg_backend_pid() AND xid=pg_current_xact_id()
        ORDER BY depth DESC LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'exchange_no_operation'; END IF;
    RETURN s;
END $$;

CREATE FUNCTION a_exchange_write_context() RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE s a_exchange_scope:=a_exchange_current_scope();
BEGIN
    RETURN jsonb_build_object('load_mode',s.load_mode,'sender',s.sender,
        'sender_plan',(SELECT plan_table_name FROM a_exchange_plan_binding WHERE plan_type_id=s.sender_plan),
        'auto_fill',s.auto_fill,'recipients',s.recipients,'replacement',s.expected IS NOT NULL,
        'filter',s.expected);
END $$;

CREATE PROCEDURE a_exchange_auto_fill(enabled boolean) LANGUAGE plpgsql AS $$
DECLARE s a_exchange_scope:=a_exchange_current_scope();
BEGIN
    IF enabled IS NULL THEN RAISE EXCEPTION 'exchange_bad_auto_fill'; END IF;
    -- Never refill after an event. Enabling this flag does not re-add a removed node.
    UPDATE a_exchange_scope SET auto_fill=enabled,
        recipients=CASE WHEN enabled THEN recipients ELSE explicit_nodes END
        WHERE (pid,xid,depth)=(s.pid,s.xid,s.depth);
END $$;

CREATE PROCEDURE a_exchange_recipient(p text, node uuid, include boolean DEFAULT true)
LANGUAGE plpgsql AS $$
DECLARE s a_exchange_scope:=a_exchange_current_scope(); b a_exchange_plan_binding:=a_exchange_plan(p);
    r a_exchange_peer;
BEGIN
    CALL a_exchange_pin_node(b,node);
    r:=a_exchange_addressable(b.plan_type_id,node);
    IF include IS NULL OR NOT EXISTS(SELECT FROM a_exchange_plan_content WHERE
          plan_type_id=b.plan_type_id AND target_type_id=s.target_type_id)
       OR include AND NOT a_exchange_has(b.plan_type_id,r.address,s.actor,s.site,'record')
    THEN RAISE EXCEPTION 'exchange_recipient_denied'; END IF;
    UPDATE a_exchange_scope SET
        recipients=CASE WHEN NOT include THEN array_remove(recipients,node)
            WHEN node=ANY(recipients) THEN recipients ELSE recipients||node END,
        explicit_nodes=CASE WHEN NOT include THEN array_remove(explicit_nodes,node)
            WHEN node=ANY(explicit_nodes) THEN explicit_nodes ELSE explicit_nodes||node END
        WHERE (pid,xid,depth)=(s.pid,s.xid,s.depth);
END $$;

-- Trusted BeforeWrite/BeforeDelete can emulate loading from a known node
-- outside the file transport. An actual message owns its authenticated sender.
CREATE PROCEDURE a_exchange_set_sender(ctx a_ctx,p text,node uuid) LANGUAGE plpgsql AS $$
DECLARE s a_exchange_scope:=a_exchange_current_scope(); c a_exchange_channel;
BEGIN
    IF s.allowed_key IS NOT NULL OR (ctx.current_user_ref,ctx.site) IS DISTINCT FROM (s.actor,s.site)
       OR EXISTS (SELECT FROM a_exchange_plan_binding WHERE plan_type_id=s.target_type_id) THEN
        RAISE EXCEPTION 'exchange_sender_denied';
    END IF;
    c:=a_exchange_channel_for(ctx,p,node,'import',NULL,true);
    PERFORM a_exchange_content(c.plan_type_id,(SELECT type_name FROM a_type_map WHERE id=s.target_type_id));
    UPDATE a_exchange_scope SET sender=node,sender_plan=c.plan_type_id WHERE (pid,xid,depth)=(s.pid,s.xid,s.depth);
END $$;

CREATE PROCEDURE a_exchange_clear_recipients() LANGUAGE plpgsql AS $$
DECLARE s a_exchange_scope:=a_exchange_current_scope();
BEGIN
    UPDATE a_exchange_scope SET recipients='{}',explicit_nodes='{}' WHERE (pid,xid,depth)=(s.pid,s.xid,s.depth);
END $$;

CREATE PROCEDURE a_exchange_begin_scope(ctx a_ctx, target text, loading boolean, k jsonb DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE parent a_exchange_scope; op a_exchange_context; nodes uuid[]; permit bigint; wanted jsonb;
BEGIN
    IF NOT EXISTS(SELECT FROM a_exchange_plan_binding) THEN RETURN; END IF;
    -- Writes made by the wrapper before or after an item are independent.
    -- Only a top-level load of the active item inherits its sender and key.
    SELECT * INTO parent FROM a_exchange_scope WHERE pid=pg_backend_pid() AND xid=pg_current_xact_id()
        ORDER BY depth DESC LIMIT 1;
    SELECT * INTO op FROM a_exchange_context WHERE pid=pg_backend_pid() AND xid=pg_current_xact_id()
        AND phase='applying';
    IF parent.depth IS NULL AND op.active_key IS NOT NULL AND loading THEN
        permit:=op.active_key;
    END IF;
    IF permit IS NOT NULL THEN
        SELECT CASE WHEN t.kind='md_independent_info_register' THEN a.val END INTO wanted
        FROM a_exchange_key a JOIN a_exchange_type t ON a.target_type_id=t.id
        WHERE a.key_id=permit AND a.target_type_id=target AND (k IS NULL OR k=a.val);
        IF NOT FOUND OR op.peer IS NULL THEN CALL a_exchange_violation('exchange_unplanned_change'); END IF;
    END IF;
    SELECT coalesce(array_agg(r.node_ref ORDER BY r.plan_type_id,r.node_ref),'{}') INTO nodes
    FROM a_exchange_plan_content c JOIN a_exchange_peer r USING(plan_type_id)
    WHERE c.target_type_id=target AND c.auto_record='allow' AND r.state<>'retired';
    INSERT INTO a_exchange_scope(depth,target_type_id,load_mode,actor,site,sender,sender_plan,
            recipients,automatic,allowed_key,expected)
        VALUES(coalesce(parent.depth,0)+1,target,loading IS TRUE,ctx.current_user_ref,ctx.site,
            CASE WHEN permit IS NOT NULL THEN op.peer END,CASE WHEN permit IS NOT NULL THEN op.plan_type_id END,
            nodes,nodes,permit,wanted);
END $$;

CREATE PROCEDURE a_exchange_end_scope(target text) LANGUAGE plpgsql AS $$
DECLARE s a_exchange_scope;
BEGIN
    IF NOT EXISTS(SELECT FROM a_exchange_plan_binding) THEN RETURN; END IF;
    s:=a_exchange_current_scope();
    IF target<>s.target_type_id THEN RAISE EXCEPTION 'exchange_scope_mismatch'; END IF;
    DELETE FROM a_exchange_scope WHERE (pid,xid,depth)=(s.pid,s.xid,s.depth);
END $$;


-- Store authorization witnesses by stable field id. Only rows leaving a key
-- and rows actually disclosed in an immutable packet require such witnesses.
CREATE FUNCTION a_exchange_scope_fields(target text)
RETURNS TABLE(id text,name text,sql_type text) LANGUAGE sql STABLE AS $$
    SELECT f.field_id,f.field_name,format_type(a.atttypid,a.atttypmod) FROM a_type_field_map f
        JOIN pg_attribute a ON a.attrelid=f.class_oid AND a.attnum=f.attnum
    WHERE f.owner_id=target AND (f.field_typ='d' OR f.field_id IN ('-1','-12','-13','-14') OR
        EXISTS (SELECT FROM pg_depend d JOIN pg_policy p ON p.oid=d.objid
            WHERE d.classid='pg_policy'::regclass AND p.polrelid=f.class_oid AND
                d.refclassid='pg_class'::regclass AND d.refobjid=f.class_oid AND d.refobjsubid=f.attnum));
$$;

CREATE FUNCTION a_exchange_witness(target text, rows jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(v),'[]') FROM (
        SELECT (SELECT jsonb_object_agg(f.id,r->f.name)
                FROM a_exchange_scope_fields(target) f) v FROM jsonb_array_elements(rows) r
    ) w;
$$;

CREATE PROCEDURE a_exchange_changed(target text, k jsonb, gone boolean DEFAULT false, prior_rows jsonb DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE s a_exchange_scope; kid bigint; gen bigint; a record;
BEGIN
    IF NOT EXISTS(SELECT FROM a_exchange_plan_content WHERE target_type_id=target) THEN RETURN; END IF;
    s:=a_exchange_current_scope();
    IF s.target_type_id<>target THEN RAISE EXCEPTION 'exchange_scope_mismatch'; END IF;
    kid:=a_exchange_key_id(target,k);
    IF s.allowed_key IS NOT NULL AND s.allowed_key<>kid THEN
        CALL a_exchange_violation('exchange_unplanned_change');
    END IF;
    UPDATE a_exchange_key key_data SET generation=key_data.generation+1,
        last_scope=CASE WHEN prior_rows IS NOT NULL AND jsonb_array_length(prior_rows)>0
              THEN a_exchange_witness(target,prior_rows)
            WHEN a_exchange_changed.gone THEN key_data.last_scope END
        WHERE key_data.key_id=kid RETURNING key_data.generation INTO gen;
    IF prior_rows IS NOT NULL AND jsonb_array_length(prior_rows)>0 THEN
        INSERT INTO a_exchange_departure(key_id,generation,witness)
            VALUES(kid,gen,a_exchange_witness(target,prior_rows));
    END IF;
    FOR a IN
        SELECT r.*,c.chngr_table_name FROM a_exchange_plan_content c JOIN a_exchange_peer r USING(plan_type_id)
        WHERE c.target_type_id=target AND r.state<>'retired'
        ORDER BY r.plan_type_id,r.node_ref
    LOOP
        IF (a.plan_type_id,a.node_ref) IS NOT DISTINCT FROM (s.sender_plan,s.sender) THEN
            -- An independent register write excludes the sender but
            -- preserves its existing registration, including the first
            -- number. Objects and sets by recorder consume it on write.
            IF s.allowed_key IS NULL AND NOT EXISTS (SELECT FROM a_type_map
                WHERE id=target AND typ='md_independent_info_register') THEN
                CALL a_exchange_queue_changed(a.plan_type_id,a.node_ref,target,ARRAY[kid]);
                EXECUTE format('DELETE FROM %I.%I WHERE plan_type_id$=$1 AND node_ref$=$2 AND key_id$=$3',
                    current_schema(),a.chngr_table_name) USING a.plan_type_id,a.node_ref,kid;
            END IF;
        ELSIF a.node_ref=ANY(s.recipients) THEN
            PERFORM a_exchange_enqueue(a.plan_type_id,a.node_ref,kid);
        END IF;
    END LOOP;
END $$;

CREATE FUNCTION a_exchange_top_key() RETURNS bigint LANGUAGE sql AS $$
    SELECT active_key FROM a_exchange_context WHERE pid=pg_backend_pid() AND xid=pg_current_xact_id()
        AND phase='applying' AND NOT EXISTS(SELECT FROM a_exchange_scope WHERE pid=pg_backend_pid()
        AND xid=pg_current_xact_id());
$$;

-- $1 for owner statements, $2 for the existing RLS executor. Generate the
-- predicate exclusively from the published column types and field ids.
CREATE FUNCTION a_exchange_match(target text, rls boolean DEFAULT false) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE cols jsonb; predicate text;
BEGIN
    SELECT key_columns INTO STRICT cols FROM a_exchange_plan_content WHERE target_type_id=target LIMIT 1;
    IF cols='[]' THEN
        RETURN CASE WHEN rls THEN '$2' ELSE '$1' END || '=''{}''::jsonb';
    END IF;
    SELECT string_agg(format('target.%I=(SELECT v FROM jsonb_to_record(jsonb_build_object(''v'',%s->%L)) k(v %s))',
        f.field_name,CASE WHEN rls THEN '$2' ELSE '$1' END,f.field_id,format_type(a.atttypid,a.atttypmod)),
        ' AND ' ORDER BY n)
    INTO predicate FROM jsonb_array_elements(cols) WITH ORDINALITY c(x,n)
        JOIN a_type_field_map f ON f.owner_id=target AND f.field_id=x->>'id'
        JOIN pg_attribute a ON a.attrelid=f.class_oid AND a.attnum=f.attnum
    HAVING count(*)=jsonb_array_length(cols);
    IF predicate IS NULL THEN RAISE EXCEPTION 'exchange_key_mismatch'; END IF;
    RETURN predicate;
END $$;

CREATE FUNCTION a_exchange_rows(target text, k jsonb, rls boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE tab text; statement text; records jsonb;
BEGIN
    SELECT target_table_name INTO STRICT tab FROM a_exchange_plan_content WHERE target_type_id=target LIMIT 1;
    statement:=format('SELECT count(*)::integer,coalesce(jsonb_agg(to_jsonb(target) ORDER BY to_jsonb(target)),''[]'') AS records
        FROM %I.%I target WHERE %s',current_schema(),tab,a_exchange_match(target,rls));
    IF rls THEN
        SELECT q.rows INTO records FROM a_execute_rls_list_query(statement,NULL,current_schema(),k) q;
    ELSE
        EXECUTE 'SELECT x.records FROM ('||statement||') x' INTO records USING k;
    END IF;
    IF EXISTS (SELECT FROM a_type_map WHERE id=target AND typ='md_accounting_register') THEN
        RETURN a_accounting_with_keys(target,records,false);
    END IF;
    RETURN records;
END $$;

-- A group may lose just one row through an editor UPDATE. Preserve evidence
-- for that row even when visible rows remain in the same group.
CREATE TABLE IF NOT EXISTS a_exchange_departure (
    key_id bigint NOT NULL, generation bigint NOT NULL, witness jsonb NOT NULL,
    PRIMARY KEY(key_id,generation)
);

CREATE FUNCTION a_exchange_replacement(target text) RETURNS jsonb LANGUAGE sql AS $$
    SELECT val FROM a_exchange_key WHERE key_id=a_exchange_top_key() AND target_type_id=target;
$$;

CREATE PROCEDURE a_exchange_guard_group(target text, candidate anyarray)
LANGUAGE plpgsql AS $$
DECLARE wanted jsonb; outside_group boolean;
BEGIN
    SELECT expected INTO wanted FROM a_exchange_scope
        WHERE pid=pg_backend_pid() AND xid=pg_current_xact_id() ORDER BY depth DESC LIMIT 1;
    IF wanted IS NULL THEN RETURN; END IF;
    SELECT EXISTS(SELECT FROM unnest(candidate) c WHERE a_exchange_key_of(target,to_jsonb(c))<>wanted)
        INTO outside_group;
    IF outside_group THEN RAISE EXCEPTION 'exchange_wrong_group'; END IF;
END $$;

CREATE PROCEDURE a_exchange_groups_changed(target text, old_rows jsonb, saved_rows jsonb)
LANGUAGE plpgsql AS $$
DECLARE r record; empty_group boolean; k jsonb;
BEGIN
    IF NOT EXISTS(SELECT FROM a_exchange_plan_content WHERE target_type_id=target) THEN RETURN; END IF;
    PERFORM a_tx_mark(ARRAY(SELECT a_exchange_address_key(a.plan_type_id,a.node_ref)
        FROM a_exchange_plan_content c JOIN a_exchange_peer a USING(plan_type_id)
        WHERE c.target_type_id=target AND a.state<>'retired'
        UNION ALL SELECT a_exchange_contents_key(target) WHERE old_rows<>'[]' OR saved_rows<>'[]'),true);
    -- The main filter identifies a replacement even when both sets are empty.
    IF old_rows='[]' AND saved_rows='[]' AND (a_exchange_current_scope()).expected IS NOT NULL THEN
        k:=(a_exchange_current_scope()).expected;
        PERFORM a_tx_mark(ARRAY[a_exchange_data_key(target,k)]);
        CALL a_exchange_changed(target,k,true);
        RETURN;
    END IF;
    FOR r IN SELECT a_exchange_key_of(target,value) AS group_key,
            jsonb_agg(value) FILTER(WHERE was_old) AS previous
        FROM (SELECT value,true AS was_old FROM jsonb_array_elements(old_rows)
              UNION ALL SELECT value,false FROM jsonb_array_elements(saved_rows)) all_rows
        GROUP BY 1 ORDER BY 1
    LOOP
        k:=r.group_key;
        PERFORM a_tx_mark(ARRAY[a_exchange_data_key(target,k)]);
        empty_group:=a_exchange_rows(target,k)='[]';
        CALL a_exchange_changed(target,k,empty_group,r.previous);
    END LOOP;
END $$;

CREATE FUNCTION a_exchange_logical_key(target text, stored jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_object_agg(f.field_id,stored->f.field_name),'{}')
        FROM a_type_field_map f JOIN a_type_map t ON f.owner_id=t.id
        WHERE f.owner_id=target AND (f.field_typ='d' OR f.field_id='-13' AND
            t.register_periodicity IN ('second','day','month','quarter','year'));
$$;

CREATE FUNCTION a_exchange_master_hit(h a_reference_hit) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT h.source_key IS NOT NULL AND EXISTS (SELECT FROM a_exchange_plan_binding WHERE
        plan_type_id='1'||right(h.target_ref::text,4)) AND EXISTS (
        SELECT FROM a_type_field_map f WHERE f.owner_id=h.source_type_id
            AND f.owner_typ='md_independent_info_register' AND f.field_typ='d' AND f.is_master
            AND coalesce((h.source_key->f.field_name)->>'r',h.source_key->>f.field_name)=h.target_ref::text);
$$;

-- Build only from installed policies, never from data. Evaluate old or proposed
-- rows as r1_runtime, with the same permissive/restrictive policy composition.
CREATE FUNCTION a_exchange_policy(target text, operation text, proposed boolean DEFAULT false)
RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE allow_expr text; restrict_expr text;
BEGIN
    SELECT string_agg('('||expr||')',' OR ') FILTER (WHERE polpermissive),
           string_agg('('||expr||')',' AND ') FILTER (WHERE NOT polpermissive)
    INTO allow_expr,restrict_expr FROM (
        SELECT p.polpermissive,coalesce(pg_get_expr(CASE WHEN proposed
               THEN coalesce(p.polwithcheck,p.polqual) ELSE p.polqual END,p.polrelid),'true') AS expr
        FROM pg_policy p JOIN a_type_map t ON t.class_oid=p.polrelid WHERE t.id=target AND
            p.polcmd::text IN ('*',operation) AND (0=ANY(p.polroles) OR
                EXISTS(SELECT FROM pg_roles r WHERE r.oid=ANY(p.polroles) AND pg_has_role('r1_runtime',r.oid,'USAGE')))
    ) policies;
    RETURN '('||coalesce(allow_expr,'false')||') AND ('||coalesce(restrict_expr,'true')||')';
END $$;

CREATE FUNCTION a_exchange_node_clearance(ctx a_ctx,p text,node uuid,loading boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE h a_reference_hit; predicate text; visible integer;
BEGIN
    IF NOT a_reference_admin(ctx) OR NOT a_exchange_deletable(p,node,loading) OR NOT EXISTS(
        SELECT FROM a_type_map t WHERE t.id=p AND ctx.site=ANY(t.sites) AND cardinality(t.before_delete)>0)
    THEN RETURN false; END IF;
    FOR h IN SELECT DISTINCT ON (source_type_id,source_key) * FROM a_find_references(ARRAY[node]) hit
        WHERE a_exchange_master_hit(hit) LOOP
        IF NOT EXISTS(SELECT FROM a_type_map t WHERE t.id=h.source_type_id AND ctx.site=ANY(t.sites)
            AND has_table_privilege('r1_runtime',t.class_oid,'DELETE')) THEN RETURN false; END IF;
        SELECT string_agg(format('to_jsonb(%I.%I)=$2->%L',h.source_type,f.field_name,f.field_name),' AND ')
            INTO predicate FROM a_type_field_map f WHERE f.owner_id=h.source_type_id AND
                (f.field_typ='d' OR f.field_id='-13');
        SELECT q.row_count INTO visible FROM a_execute_rls_list_query(format(
            'SELECT count(*)::integer,NULL::jsonb FROM %I.%I WHERE %s AND (%s)',
            current_schema(),h.source_type,predicate,a_exchange_policy(h.source_type_id,'d')),NULL,
            current_schema(),h.source_key) q;
        IF visible<>1 THEN RETURN false; END IF;
    END LOOP;
    RETURN true;
END $$;

-- The server APIs below are invoker-only and revoked from both PUBLIC and
-- the runtime role. Administrative receipts cross a trusted, separate path.
CREATE FUNCTION a_exchange_uuid(value text, allow_zero boolean DEFAULT false) RETURNS uuid
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
    IF value IS NULL OR value !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR NOT allow_zero AND value='00000000-0000-0000-0000-000000000000'
    THEN RAISE EXCEPTION 'exchange_invalid_uuid'; END IF;
    RETURN value::uuid;
END $$;

CREATE FUNCTION a_exchange_number(value jsonb, allow_zero boolean DEFAULT false) RETURNS bigint
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
    IF jsonb_typeof(value) IS DISTINCT FROM 'number' OR value::text !~ '^(0|[1-9][0-9]{0,9})$'
        OR NOT allow_zero AND value='0' THEN RAISE EXCEPTION 'exchange_invalid_number'; END IF;
    RETURN value::text::bigint;
END $$;

-- Only an exchange node has a cyclic version. Both the ordinary writer
-- and the transport compute the successor directly in the locked UPDATE.
CREATE FUNCTION a_exchange_next_version(v integer) RETURNS integer
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
    SELECT CASE WHEN v=2147483647 THEN 0 ELSE v+1 END
$$;

CREATE PROCEDURE a_exchange_touch_node(p text,node uuid,sent bigint,received bigint,restart boolean DEFAULT false)
LANGUAGE plpgsql AS $$
DECLARE tab text; affected int;
BEGIN
    IF sent NOT BETWEEN 0 AND 9999999999 OR received NOT BETWEEN 0 AND 9999999999 THEN
        RAISE EXCEPTION 'exchange_number_exhausted';
    END IF;
    SELECT plan_table_name INTO STRICT tab FROM a_exchange_plan_binding WHERE plan_type_id=p AND this_node<>node;
    CALL a_exchange_lock_node(p,node);
    EXECUTE format('UPDATE %I.%I SET sent_no$=$1, received_no$=$2, version$=a_exchange_next_version(version$),
        exchange_date$=CASE WHEN $4 THEN timestamp ''0001-01-01'' ELSE
            date_trunc(''milliseconds'',clock_timestamp() AT TIME ZONE ''UTC'') END
        WHERE ref$=$3 AND ($4 OR (sent_no$<=$1 AND received_no$<=$2))',
        current_schema(),tab) USING sent,received,node,restart;
    GET DIAGNOSTICS affected=ROW_COUNT;
    IF affected<>1 THEN RAISE EXCEPTION 'exchange_node_protected'; END IF;
END $$;

CREATE FUNCTION a_exchange_node_status(p text,node uuid) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE b a_exchange_plan_binding; data jsonb;
BEGIN
    CALL a_exchange_barrier();
    b:=a_exchange_plan(p);
    CALL a_exchange_lock_node(b.plan_type_id,node);
    EXECUTE format('SELECT jsonb_build_object(''sent'',n.sent_no$, ''received'',n.received_no$,
        ''version'',n.version$, ''remaining'',2147483647-n.version$, ''state'',r.state,
        ''channel'',r.channel_id,''ack'',c.acknowledged)
        FROM %I.%I n JOIN a_exchange_peer r ON n.ref$=r.node_ref
        LEFT JOIN a_exchange_channel c USING(channel_id) WHERE r.plan_type_id=$1 AND n.ref$=$2',
        current_schema(),b.plan_table_name) INTO STRICT data USING b.plan_type_id,node;
    RETURN data;
END $$;

CREATE FUNCTION a_exchange_addresses(p text) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_object_agg(name,addresses),'{}') FROM (
        SELECT n.wire_name AS name,jsonb_agg(code ORDER BY code COLLATE "C") AS addresses
        FROM a_exchange_name n JOIN (
            SELECT plan_type_id,address AS code FROM a_exchange_peer WHERE state<>'retired'
            UNION ALL SELECT plan_type_id,address FROM a_exchange_plan_binding WHERE address IS NOT NULL
        ) r ON r.plan_type_id=n.local_id
        WHERE n.plan_id=p AND n.scope='type' AND code ~ '[^[:space:]]' GROUP BY n.wire_name
    ) x;
$$;

CREATE FUNCTION a_exchange_admin(ctx a_ctx,p text,node uuid,capability text)
RETURNS a_exchange_peer LANGUAGE plpgsql AS $$
DECLARE r a_exchange_peer;
BEGIN
    CALL a_exchange_transition(p,node);
    CALL a_exchange_lock_node(p,node);
    IF NOT a_reference_admin(ctx) OR NOT EXISTS(SELECT FROM a_type_map WHERE id=p AND ctx.site=ANY(sites))
        THEN RAISE EXCEPTION 'exchange_admin_denied'; END IF;
    CALL a_exchange_require(ctx,p,node,capability);
    SELECT * INTO STRICT r FROM a_exchange_peer WHERE plan_type_id=p AND node_ref=node AND state<>'retired';
    RETURN r;
END $$;

-- Only an existing channel needs the domains of its earlier messages.
-- A new channel can pair with a freshly installed peer with no such history.
CREATE FUNCTION a_exchange_offer_domains(b a_exchange_plan_binding) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_object_agg(k,v),'{}') FROM jsonb_each(b.domains) e(k,v)
    WHERE b.descriptor->'types' ? k
$$;

-- During cancellation an offer can contain today's descriptor and the
-- dictionary from an earlier publication. Validate the two independently.
-- Neither becomes a binding as a result of cancellation.
CREATE PROCEDURE a_exchange_check_cancellation(c a_exchange_channel, remote jsonb)
LANGUAGE plpgsql AS $$
DECLARE
    d jsonb:=remote->'descriptor'; spec jsonb; list_property record;
    name_pattern CONSTANT text:='^[a-z][a-z0-9_$]*$';
BEGIN
    IF NOT a_exchange_shape(remote,ARRAY['channel','operation','stage','from','to','contract',
            'node','numbers','descriptor','domains','addresses'])
       OR EXISTS(SELECT FROM jsonb_each(remote) e WHERE e.key NOT IN ('descriptor','domains','addresses')
            AND jsonb_typeof(e.value)<>'string')
       OR remote->>'numbers' NOT IN ('next','greater','any')
       OR NOT a_exchange_shape(d,ARRAY['plan','types'])
       OR jsonb_typeof(d->'plan') IS DISTINCT FROM 'string'
       OR jsonb_typeof(d->'types') IS DISTINCT FROM 'object'
       OR (c.remote_node IS NULL)<>(c.remote_domains IS NULL)
    THEN RAISE EXCEPTION 'exchange_contract_mismatch'; END IF;
    PERFORM a_exchange_uuid(remote->>'node');
    IF EXISTS(SELECT FROM (
        SELECT jsonb_object_keys(d->'types') AS name
        UNION ALL SELECT jsonb_object_keys(remote->'domains')
        UNION ALL SELECT jsonb_object_keys(remote->'addresses')
        UNION ALL SELECT d->>'plan'
    ) names WHERE name !~ name_pattern OR octet_length(name)>63)
    THEN RAISE EXCEPTION 'exchange_contract_mismatch'; END IF;
    IF (remote->'addresses'->(d->>'plan') ?& ARRAY[c.local_code,c.remote_code]) IS NOT TRUE
    THEN RAISE EXCEPTION 'exchange_address_mismatch'; END IF;
    FOR spec IN SELECT value FROM jsonb_each(d->'types') LOOP
        -- Optional properties may be absent. An explicit JSON null, like
        -- any other value of the wrong JSON type, is not an omission.
        IF jsonb_typeof(spec->'kind') IS DISTINCT FROM 'string' OR spec->>'kind' !~ '^md_[a-z0-9_]+$'
           OR jsonb_typeof(spec->'storage') IS DISTINCT FROM 'string' OR spec->>'storage' NOT IN ('t','d','u','c','s')
           OR jsonb_typeof(spec->'fields')<>'object'
           OR jsonb_typeof(spec->'base')<>'string' OR jsonb_typeof(spec->'period')<>'string'
           OR jsonb_typeof(spec->'content')<>'string'
        THEN RAISE EXCEPTION 'exchange_contract_mismatch'; END IF;
        IF EXISTS(SELECT FROM jsonb_each(spec->'fields') f
                  WHERE f.key !~ name_pattern OR octet_length(f.key)>63
                     OR jsonb_typeof(f.value->'kind') IS DISTINCT FROM 'string' OR f.value->>'kind' !~ '^[a-z]$'
                     OR jsonb_typeof(f.value->'main_filter')<>'boolean'
                     OR jsonb_typeof(f.value->'target')<>'string'
                     OR f.value->>'target' !~ name_pattern OR octet_length(f.value->>'target')>63
                     OR jsonb_typeof(f.value->'role')<>'string'
                     OR jsonb_typeof(f.value->'use_for')<>'string'
                     OR jsonb_typeof(f.value->'semantic')<>'string'
                     OR jsonb_typeof(f.value->'system_enum')<>'string')
        THEN RAISE EXCEPTION 'exchange_contract_mismatch'; END IF;
        -- Check the received lists in isolation. An unagreed peer may
        -- legitimately name types absent from our current dictionary.
        FOR list_property IN
            SELECT key,value FROM jsonb_each(spec) WHERE key IN ('members','predefined','constraints')
            UNION ALL
            SELECT a.key,a.value FROM jsonb_each(spec->'fields') f CROSS JOIN LATERAL jsonb_each(f.value) a
            WHERE a.key IN ('members','choices','values')
        LOOP
            IF jsonb_typeof(list_property.value)<>'array' THEN RAISE EXCEPTION 'exchange_contract_mismatch'; END IF;
            IF EXISTS(SELECT FROM jsonb_array_elements(list_property.value) e
                      WHERE jsonb_typeof(e.value)<>'string'
                         OR list_property.key IN ('members','choices','predefined')
                            AND ((e.value#>>'{}') !~ name_pattern OR octet_length(e.value#>>'{}')>63))
            THEN RAISE EXCEPTION 'exchange_contract_mismatch'; END IF;
        END LOOP;
    END LOOP;
END $$;

CREATE PROCEDURE a_exchange_check_offer(b a_exchange_plan_binding, c a_exchange_channel,
    remote jsonb, required_stage text) LANGUAGE plpgsql AS $$
BEGIN
    IF (remote->>'channel',remote->>'operation',remote->>'from',remote->>'to',remote->>'contract',remote->>'stage')
       IS DISTINCT FROM (c.channel_id::text,c.op_id::text,c.remote_code,c.local_code,c.contract_id,required_stage)
       OR jsonb_typeof(remote->'domains') IS DISTINCT FROM 'object'
    THEN RAISE EXCEPTION 'exchange_contract_mismatch'; END IF;
    IF EXISTS(SELECT FROM jsonb_each(remote->'domains') e WHERE jsonb_typeof(e.value)<>'string'
              OR (e.value#>>'{}') !~ '^[0-9a-f]{4}$')
       OR EXISTS(SELECT FROM jsonb_each_text(remote->'domains') GROUP BY value HAVING count(*)>1)
    THEN RAISE EXCEPTION 'exchange_contract_mismatch'; END IF;
    IF jsonb_typeof(remote->'addresses') IS DISTINCT FROM 'object' OR
       EXISTS(SELECT FROM jsonb_each(remote->'addresses') n WHERE jsonb_typeof(n.value)<>'array') THEN
        RAISE EXCEPTION 'exchange_address_mismatch';
    END IF;
    IF EXISTS(SELECT FROM jsonb_each(remote->'addresses') n, LATERAL jsonb_array_elements(n.value) a
        GROUP BY n.key,a.value HAVING count(*)>1 OR jsonb_typeof(a.value)<>'string'
        OR (a.value#>>'{}') !~ '[^[:space:]]')
    THEN RAISE EXCEPTION 'exchange_address_mismatch'; END IF;

    IF required_stage='cancelling' AND c.stage='cancelling' THEN
        CALL a_exchange_check_cancellation(c,remote);
        -- A local agree binds both values atomically. The opposite peer
        -- may have agreed even when this peer has no binding.
        IF c.remote_node IS NULL AND c.remote_domains IS NULL THEN
            RETURN;
        END IF;
    END IF;
    IF a_exchange_wire_descriptor(remote->'descriptor') IS DISTINCT FROM b.descriptor
       OR EXISTS(SELECT FROM jsonb_object_keys(remote->'domains') k WHERE NOT c.local_domains ? k)
       OR EXISTS(SELECT FROM jsonb_object_keys(c.local_domains) k WHERE NOT (remote->'domains') ? k)
       OR c.remote_domains IS NOT NULL AND (c.remote_domains,c.remote_node) IS DISTINCT FROM
        (remote->'domains',a_exchange_uuid(remote->>'node'))
    THEN RAISE EXCEPTION 'exchange_contract_mismatch'; END IF;
END $$;

-- Each side persists its offer BEFORE it can be sent. The driver relays
-- committed results only. A commitment locks the pair even at counters 0/0.
CREATE FUNCTION a_exchange_setup(ctx a_ctx,p text,node uuid,cycle uuid,operation_id uuid,
    action text,remote jsonb DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    b a_exchange_plan_binding; r a_exchange_peer; c a_exchange_channel;
    memo jsonb; data jsonb; new_state text; q record; any_row boolean; affected bigint;
BEGIN
    CALL a_exchange_barrier();
    b:=a_exchange_plan(p);
    r:=a_exchange_admin(ctx,b.plan_type_id,node,'configure');
    PERFORM a_exchange_uuid(cycle::text);
    PERFORM a_exchange_uuid(operation_id::text);
    SELECT * INTO c FROM a_exchange_channel WHERE channel_id=cycle FOR UPDATE;
    IF FOUND AND (c.plan_type_id,c.peer,c.op_id) IS DISTINCT FROM (b.plan_type_id,node,operation_id)
        THEN RAISE EXCEPTION 'exchange_operation_mismatch'; END IF;
    SELECT details INTO memo FROM a_exchange_settlement x WHERE x.channel_id=cycle
        AND x.operation_id=a_exchange_setup.operation_id AND x.step='setup/'||action;
    IF FOUND THEN
        IF memo->'input' IS DISTINCT FROM coalesce(remote,'null') OR c.stage IN ('cancelled','cancelling')
            AND action NOT IN ('cancel','cancelled') THEN RAISE EXCEPTION 'exchange_stale_setup'; END IF;
        RETURN memo->'output';
    END IF;
    IF action='offer' THEN
        IF r.state NOT IN ('local','closed') OR c.channel_id IS NOT NULL OR remote IS NOT NULL
           OR b.contract_id IS NULL OR b.descriptor IS NULL OR b.address !~ '[^[:space:]]' OR r.address !~ '[^[:space:]]' OR
           a_exchange_node_by_code(p,b.address) IS DISTINCT FROM a_exchange_this_node(p)
           OR a_exchange_node_by_code(p,r.address) IS DISTINCT FROM node
           OR r.address=b.address OR EXISTS (SELECT FROM a_exchange_channel WHERE plan_type_id=b.plan_type_id
                AND peer=node AND stage NOT IN ('cancelled','closed'))
        THEN RAISE EXCEPTION 'exchange_setup_unavailable'; END IF;
        CALL a_exchange_check_identities(b);
        -- Older installations have an additional NOT NULL text column.
        -- jsonb_populate_record ignores this inert placeholder on fresh schemas.
        c:=jsonb_populate_record(NULL::a_exchange_channel,jsonb_build_object(
            'channel_id',cycle,'plan_type_id',b.plan_type_id,'peer',node,'local_node',b.this_node,
            'local_code',b.address,'remote_code',r.address,'contract_id',b.contract_id,
            'number_mode',b.number_mode,'op_id',operation_id,'stage','preparing',
            'local_domains',a_exchange_offer_domains(b),'prior_state',r.state,'sent',0,'received',0,
            'acknowledged',0,'opened_at',clock_timestamp(),'conflict_mode',''));
        INSERT INTO a_exchange_channel SELECT c.*;
        new_state:='preparing';
    ELSIF c.channel_id IS NULL OR r.channel_id IS DISTINCT FROM cycle OR c.stage<>r.state THEN
        RAISE EXCEPTION 'exchange_stale_setup';
    ELSIF action='agree' AND c.stage='preparing' THEN
        CALL a_exchange_check_offer(b,c,remote,'preparing');
        UPDATE a_exchange_channel SET remote_domains=remote->'domains',remote_node=a_exchange_uuid(remote->>'node')
            WHERE channel_id=cycle;
        -- Keep only explicitly agreed addresses. An old mapping may identify
        -- the group of a retired node, never a successor with the same code.
        INSERT INTO a_exchange_node_map
        SELECT cycle,m.plan_type_id,m.ref,m.code FROM (
            SELECT plan_type_id,node_ref AS ref,address AS code FROM a_exchange_peer WHERE state<>'retired'
            UNION ALL SELECT plan_type_id,this_node,address FROM a_exchange_plan_binding WHERE address IS NOT NULL
        ) m WHERE (remote->'addresses'->a_exchange_name_for(b.plan_type_id,'type',m.plan_type_id)) ? m.code;
        IF (SELECT count(*) FROM a_exchange_node_map WHERE channel_id=cycle AND plan_type_id=b.plan_type_id
            AND node_ref IN (b.this_node,node))<>2 THEN RAISE EXCEPTION 'exchange_address_mismatch'; END IF;
        new_state:='prepared';
    ELSIF action='commit' AND c.stage='prepared' THEN
        CALL a_exchange_check_offer(b,c,remote,'prepared');
        new_state:='committed';
    ELSIF action='open' AND c.stage='committed' THEN
        CALL a_exchange_check_offer(b,c,remote,'committed');
        CALL a_exchange_check_identities(b);
        FOR q IN SELECT * FROM a_exchange_plan_content WHERE plan_type_id=b.plan_type_id ORDER BY target_type_id LOOP
            EXECUTE format('SELECT EXISTS(SELECT FROM %I.%I WHERE plan_type_id$=$1 AND node_ref$=$2
                AND channel_id$ IS NOT NULL)',current_schema(),q.chngr_table_name)
                INTO any_row USING b.plan_type_id,node;
            IF any_row THEN RAISE EXCEPTION 'exchange_previous_cycle'; END IF;
            EXECUTE format('UPDATE %I.%I SET channel_id$=$3 WHERE plan_type_id$=$1 AND node_ref$=$2',
                current_schema(),q.chngr_table_name) USING b.plan_type_id,node,cycle;
            GET DIAGNOSTICS affected=ROW_COUNT;
            IF affected>0 THEN CALL a_exchange_require(ctx,b.plan_type_id,node,'record'); END IF;
        END LOOP;
        IF c.prior_state<>'local' THEN
            CALL a_exchange_touch_node(c.plan_type_id,node,0,0,true);
        ELSE
            -- A standalone node may already have message numbers. Use the
            -- locked values as the initial positions of its first channel.
            data:=a_exchange_node_status(p,node);
            UPDATE a_exchange_channel SET sent=(data->>'sent')::bigint,received=(data->>'received')::bigint
                WHERE channel_id=cycle;
        END IF;
        new_state:='active';
    ELSIF action='cancel' AND c.stage IN ('preparing','prepared') AND remote IS NULL THEN
        new_state:='cancelling';
    ELSIF action='cancelled' AND c.stage='cancelling' THEN
        CALL a_exchange_check_offer(b,c,remote,'cancelling');
        new_state:='cancelled';
    ELSE
        RAISE EXCEPTION 'exchange_setup_phase';
    END IF;
    UPDATE a_exchange_channel SET stage=new_state WHERE channel_id=cycle;
    UPDATE a_exchange_peer SET state=CASE WHEN new_state='cancelled' THEN c.prior_state ELSE new_state END,
        channel_id=CASE WHEN new_state='cancelled' THEN
            (SELECT channel_id FROM a_exchange_channel x WHERE x.plan_type_id=b.plan_type_id AND
                x.peer=node AND x.stage='closed' ORDER BY opened_at DESC LIMIT 1)
            ELSE cycle END WHERE plan_type_id=b.plan_type_id AND node_ref=node;
    data:=jsonb_build_object('stage',new_state,'operation',operation_id,'channel',cycle,'node',b.this_node,
        'from',c.local_code,'to',c.remote_code,'contract',c.contract_id,'numbers',c.number_mode,
        'descriptor',b.descriptor,'domains',c.local_domains,
        'addresses',a_exchange_addresses(b.plan_type_id));
    INSERT INTO a_exchange_settlement VALUES(cycle,operation_id,'setup/'||action,jsonb_build_object('input',remote,'output',data));
    INSERT INTO a_exchange_audit(actor,plan_type_id,peer,channel_id,operation,details)
        VALUES(ctx.current_user_ref,b.plan_type_id,node,cycle,'setup/'||action,jsonb_build_object('operation',operation_id));
    RETURN data;
END $$;

-- Additive publication can extend the UUID dictionary of an active pair.
-- Existing names, numeric domains, node mappings and issued bytes stay fixed.
CREATE FUNCTION a_exchange_extend(ctx a_ctx,p text,node uuid,cycle uuid,remote jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE b a_exchange_plan_binding; c a_exchange_channel; r a_exchange_peer;
BEGIN
    CALL a_exchange_barrier();
    b:=a_exchange_plan(p);
    r:=a_exchange_admin(ctx,b.plan_type_id,node,'configure');
    SELECT * INTO c FROM a_exchange_channel WHERE channel_id=cycle FOR UPDATE;
    IF r.state<>'active' OR r.channel_id IS DISTINCT FROM cycle OR c.stage IS DISTINCT FROM 'active'
        OR (c.plan_type_id,c.local_node,c.local_code,c.peer,c.remote_code,c.contract_id)
        IS DISTINCT FROM (b.plan_type_id,b.this_node,b.address,node,r.address,b.contract_id)
        OR NOT b.domains @> c.local_domains THEN RAISE EXCEPTION 'exchange_contract_mismatch'; END IF;
    CALL a_exchange_check_identities(b);
    c.local_domains:=c.local_domains||a_exchange_offer_domains(b);
    IF remote IS NOT NULL THEN
        IF NOT (remote->'domains') @> c.remote_domains OR remote->>'node' IS DISTINCT FROM c.remote_node::text
        THEN RAISE EXCEPTION 'exchange_contract_mismatch'; END IF;
        c.remote_domains:=NULL;
        CALL a_exchange_check_offer(b,c,remote,'active');
        UPDATE a_exchange_channel SET local_domains=c.local_domains,remote_domains=remote->'domains'
            WHERE channel_id=cycle AND (local_domains,remote_domains) IS DISTINCT FROM (c.local_domains,remote->'domains');
        IF FOUND THEN
            INSERT INTO a_exchange_audit(actor,plan_type_id,peer,channel_id,operation,details)
                VALUES(ctx.current_user_ref,b.plan_type_id,node,cycle,'extend',jsonb_build_object('dictionary',b.dictionary));
        END IF;
    END IF;
    RETURN jsonb_build_object('stage','active','operation',c.op_id,'channel',cycle,'node',b.this_node,
        'from',c.local_code,'to',c.remote_code,'contract',c.contract_id,'numbers',c.number_mode,
        'descriptor',b.descriptor,'domains',c.local_domains,'addresses',a_exchange_addresses(b.plan_type_id));
END $$;

-- Wire codec. The in-memory local representation is to_jsonb(typed row).
-- Only the final adapter emits the field-id format of the existing writers.
CREATE FUNCTION a_exchange_shape(v jsonb, names text[]) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN jsonb_typeof(v)='object' THEN v ?& names AND v-names='{}' ELSE false END
$$;

CREATE FUNCTION a_exchange_normalize_ref(in_ref uuid, in_target_type_id text)
RETURNS uuid LANGUAGE plpgsql STABLE AS $$
BEGIN
    IF in_ref IS NULL OR NOT EXISTS (SELECT FROM a_exchange_type WHERE id=in_target_type_id AND application
        AND storage='t' AND kind IN ('md_catalog','md_document','md_characteristic_type_plan','md_chart_of_accounts'))
        THEN RAISE EXCEPTION 'exchange_reference_type'; END IF;
    RETURN (left(in_ref::text,32)||right(in_target_type_id,4))::uuid;
END $$;

CREATE FUNCTION a_exchange_reference(c a_exchange_channel,target text,v jsonb,mode text,
    empty_ok boolean DEFAULT true) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    t a_exchange_type; p text:=c.plan_type_id; wire text; value uuid; address_code text;
    mapped text; suffix text; raw text; local_empty uuid; token jsonb; special boolean;
    encode_value boolean:=mode='encode';
BEGIN
    SELECT * INTO t FROM a_exchange_type WHERE id=target AND storage='t' AND application;
    wire:=a_exchange_name_for(p,'type',target);
    IF NOT FOUND OR wire IS NULL OR mode NOT IN ('encode','decode','local') THEN
        RAISE EXCEPTION 'exchange_reference_type';
    END IF;
    local_empty:=('00000000-0000-0000-0000-00000000'||right(target,4))::uuid;
    special:=t.kind IN ('md_enum','md_exchange_plan','md_settings');
    IF encode_value THEN
        value:=a_exchange_uuid(v#>>'{}');
        IF right(value::text,4)<>right(target,4) THEN RAISE EXCEPTION 'exchange_source_domain'; END IF;
        IF value=local_empty AND NOT empty_ok THEN RAISE EXCEPTION 'exchange_empty_reference'; END IF;
    END IF;
    IF t.kind='md_exchange_plan' THEN
        IF encode_value THEN
            IF value=local_empty THEN RETURN jsonb_build_object('$node',jsonb_build_object('plan',wire,'$empty',true)); END IF;
            SELECT address INTO address_code FROM a_exchange_node_map WHERE channel_id=c.channel_id
                AND plan_type_id=target AND node_ref=value;
            IF c.channel_id IS NULL THEN
                SELECT code$ INTO address_code FROM a_exchange_local_nodes(target) n WHERE n.ref$=value;
            END IF;
        ELSE
            token:=v->'$node';
            IF NOT a_exchange_shape(v,ARRAY['$node']) OR token->'plan' IS DISTINCT FROM to_jsonb(wire)
            THEN RAISE EXCEPTION 'exchange_node_format'; END IF;
            IF empty_ok AND a_exchange_shape(token,ARRAY['plan','$empty']) AND token->'$empty'='true' THEN
                RETURN to_jsonb(local_empty);
            END IF;
            IF NOT a_exchange_shape(token,ARRAY['plan','code']) OR jsonb_typeof(token->'code')<>'string'
            THEN RAISE EXCEPTION 'exchange_node_format'; END IF;
            address_code:=token->>'code';
            SELECT node_ref INTO value FROM a_exchange_node_map WHERE channel_id=c.channel_id
                AND plan_type_id=target AND address=address_code;
            IF c.channel_id IS NULL THEN
                SELECT ref$ INTO value FROM a_exchange_local_nodes(target) n WHERE n.code$=address_code;
            END IF;
        END IF;
        -- A channel's negotiated map identifies the original UUID even
        -- after its peer is deleted or a different peer reuses the code.
        -- A reference does not confer the right to send to that UUID.
        IF address_code IS NULL OR value IS NULL THEN RAISE EXCEPTION 'exchange_unmapped_node'; END IF;
        RETURN CASE WHEN encode_value THEN jsonb_build_object('$node',jsonb_build_object('plan',wire,'code',address_code))
            ELSE to_jsonb(value) END;
    ELSIF t.kind='md_settings' THEN
        SELECT e.value::uuid INTO STRICT value FROM jsonb_each_text(t.spec->'predefined') e;
        IF encode_value AND v<>to_jsonb(value) OR NOT encode_value AND v IS DISTINCT FROM '{"$settings":true}'
        THEN RAISE EXCEPTION 'exchange_settings_reference'; END IF;
        RETURN CASE WHEN encode_value THEN '{"$settings":true}'::jsonb ELSE to_jsonb(value) END;
    ELSIF t.kind='md_enum' THEN
        IF encode_value THEN
            IF value=local_empty THEN RETURN jsonb_build_object('$enum',wire,'$empty',true); END IF;
            mapped:=a_exchange_bound_name(p,target,value);
            IF mapped IS NULL THEN RAISE EXCEPTION 'exchange_unknown_enum'; END IF;
            RETURN jsonb_build_object('$enum',wire,'$value',mapped);
        END IF;
        IF v->'$enum' IS DISTINCT FROM to_jsonb(wire) THEN RAISE EXCEPTION 'exchange_unknown_enum'; END IF;
        IF empty_ok AND a_exchange_shape(v,ARRAY['$enum','$empty']) AND v->'$empty'='true' THEN RETURN to_jsonb(local_empty); END IF;
        IF NOT a_exchange_shape(v,ARRAY['$enum','$value']) OR jsonb_typeof(v->'$value')<>'string' THEN
            RAISE EXCEPTION 'exchange_unknown_enum';
        END IF;
        value:=a_exchange_resolve(p,'predefined:'||target,v->>'$value')::uuid;
        PERFORM a_exchange_bound_name(p,target,value);
        RETURN to_jsonb(value);
    END IF;
    IF special OR t.kind NOT IN ('md_catalog','md_document','md_characteristic_type_plan','md_chart_of_accounts') THEN
        RAISE EXCEPTION 'exchange_reference_type';
    END IF;
    IF encode_value THEN
        mapped:=a_exchange_bound_name(p,target,value);
        IF mapped IS NOT NULL THEN RETURN jsonb_build_object('$predefined',mapped); END IF;
    ELSIF a_exchange_shape(v,ARRAY['$predefined']) AND jsonb_typeof(v->'$predefined')='string' THEN
        value:=a_exchange_resolve(p,'predefined:'||target,v->>'$predefined')::uuid;
        PERFORM a_exchange_bound_name(p,target,value);
        RETURN to_jsonb(value);
    END IF;
    -- Resolve the declared member in the SOURCE dictionary before changing
    -- even a single digit of an ordinary or typed-empty UUID.
    suffix:=CASE WHEN mode='decode' THEN c.remote_domains->>wire ELSE c.local_domains->>wire END;
    raw:=v#>>'{}';
    IF jsonb_typeof(v)<>'string' OR suffix IS NULL OR right(raw,4) IS DISTINCT FROM suffix THEN
        RAISE EXCEPTION 'exchange_source_domain';
    END IF;
    value:=a_exchange_uuid(raw);
    IF left(replace(raw,'-',''),28)=repeat('0',28) THEN
        IF NOT empty_ok THEN RAISE EXCEPTION 'exchange_empty_reference'; END IF;
    ELSIF left(replace(raw,'-',''),23)=repeat('0',23) THEN
        RAISE EXCEPTION 'exchange_reserved_reference';
    END IF;
    IF NOT encode_value THEN
        value:=a_exchange_normalize_ref(value,target);
        IF a_exchange_name_for(p,'predefined:'||target,value::text) IS NOT NULL THEN
            RAISE EXCEPTION 'exchange_reserved_reference';
        END IF;
    END IF;
    -- For private comparisons retain the typed 112-bit identity. An
    -- ordinary UUID scalar never enters the reference codec.
    RETURN to_jsonb(value);
END $$;

CREATE FUNCTION a_exchange_local_nodes(p text) RETURNS TABLE(ref$ uuid,code$ text)
LANGUAGE plpgsql STABLE AS $$
DECLARE tab text;
BEGIN
    SELECT plan_table_name INTO STRICT tab FROM a_exchange_plan_binding WHERE plan_type_id=p;
    RETURN QUERY EXECUTE format('SELECT ref$::uuid,code$::text FROM %I.%I',current_schema(),tab);
    RETURN QUERY SELECT r.node_ref,r.address FROM a_exchange_peer r
        WHERE r.plan_type_id=p AND r.state='retired';
END $$;

CREATE FUNCTION a_exchange_scalar(t a_exchange_type,v jsonb,mode text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE base text:=t.spec->>'new_base'; s text:=v#>>'{}'; fmt text:='YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';
    dt timestamp; token jsonb; qualifiers text[]; num numeric;
BEGIN
    IF t.kind='md_boolean' THEN
        IF jsonb_typeof(v)<>'boolean' THEN RAISE EXCEPTION 'exchange_boolean'; END IF;
    ELSIF t.kind='md_temporal' THEN
        IF jsonb_typeof(v)<>'string' OR mode<>'encode' AND s !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
            THEN RAISE EXCEPTION 'exchange_temporal'; END IF;
        dt:=s::timestamp;
        IF NOT isfinite(dt) OR dt<timestamp '0001-01-01' OR dt>=timestamp '10000-01-01'
           OR dt<>date_trunc('milliseconds',dt) OR mode<>'encode' AND s<>to_char(dt,fmt)
        THEN RAISE EXCEPTION 'exchange_temporal'; END IF;
        IF mode='encode' THEN RETURN to_jsonb(to_char(dt,fmt)); END IF;
        v:=to_jsonb(dt);
    ELSIF t.kind='md_string' THEN
        IF jsonb_typeof(v)<>'string' THEN RAISE EXCEPTION 'exchange_string'; END IF;
        IF base='uuid' THEN PERFORM a_exchange_uuid(s,true);
        ELSIF base LIKE 'varchar(%)' AND char_length(s)>substring(base FROM '[0-9]+')::int THEN
            RAISE EXCEPTION 'exchange_string_length';
        END IF;
    ELSIF t.kind='md_number' THEN
        IF jsonb_typeof(v)<>'number' THEN RAISE EXCEPTION 'exchange_number'; END IF;
        num:=s::numeric;
        IF base='integer' THEN
            IF num<>trunc(num) OR num NOT BETWEEN -2147483648 AND 2147483647 THEN
                RAISE EXCEPTION 'exchange_number_range';
            END IF;
        ELSE
            qualifiers:=regexp_match(base,'^numeric\(([0-9]+),([0-9]+)\)$');
            IF qualifiers IS NULL OR qualifiers[1]::int>15 OR scale(trim_scale(num))>qualifiers[2]::int
               OR abs(num)>=power(10::numeric,qualifiers[1]::int-qualifiers[2]::int) THEN
                RAISE EXCEPTION 'exchange_precision';
            END IF;
        END IF;
    ELSE
        RAISE EXCEPTION 'exchange_scalar_type';
    END IF;
    IF mode<>'encode' THEN
        -- Check the actual published domain, including inequalities and regexp.
        EXECUTE format('SELECT to_jsonb(v) FROM jsonb_to_record(jsonb_build_object(''v'',$1)) r(v %I.%I)',
            current_schema(),t.name) INTO token USING v;
        IF token IS DISTINCT FROM v THEN RAISE EXCEPTION 'exchange_scalar_conversion'; END IF;
    END IF;
    RETURN v;
END $$;

CREATE FUNCTION a_exchange_type_token(c a_exchange_channel,f a_exchange_field,v jsonb,mode text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE id_local text; wire text; storage_kind text;
BEGIN
    IF mode='encode' THEN
        IF jsonb_typeof(v)<>'string' THEN RAISE EXCEPTION 'exchange_type_token'; END IF;
        id_local:=v#>>'{}';
        IF id_local='' THEN RETURN '{"$typeName":""}'; END IF;
        IF length(id_local)=4 THEN id_local:='1'||id_local; END IF;
        wire:=a_exchange_name_for(c.plan_type_id,'type',id_local);
    ELSE
        IF NOT a_exchange_shape(v,ARRAY['$typeName']) OR jsonb_typeof(v->'$typeName')<>'string' THEN
            RAISE EXCEPTION 'exchange_type_token';
        END IF;
        wire:=v->>'$typeName';
        IF wire='' THEN RETURN '""'; END IF;
        id_local:=a_exchange_resolve(c.plan_type_id,'type',wire);
    END IF;
    SELECT storage INTO storage_kind FROM a_exchange_type WHERE id=id_local;
    IF wire IS NULL OR coalesce(f.spec->'choices' ? id_local,false) IS FALSE OR storage_kind NOT IN ('t','d') THEN
        RAISE EXCEPTION 'exchange_type_choice';
    END IF;
    IF mode='encode' THEN RETURN jsonb_build_object('$typeName',wire); END IF;
    RETURN to_jsonb(CASE WHEN storage_kind='t' THEN right(id_local,4) ELSE id_local END);
END $$;

CREATE FUNCTION a_exchange_union(c a_exchange_channel,t a_exchange_type,v jsonb,mode text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE ref_only boolean:=t.storage='u'; members jsonb; selected text; value jsonb; scalar_type a_exchange_type;
    target text; wire text; answer jsonb; branches int; item jsonb; arm text;
BEGIN
    IF ref_only THEN members:=t.spec->'reference_type_ids';
    ELSE
        SELECT b.spec->'reference_type_ids' INTO members FROM a_exchange_field f JOIN a_exchange_type b ON b.id=f.type_id
            WHERE f.owner_id=t.id AND f.name='r';
    END IF;
    IF mode='encode' THEN
        IF ref_only THEN
            selected:='r'; item:=v;
        ELSIF v IS DISTINCT FROM 'null' THEN
            SELECT count(*),min(key) INTO branches,selected FROM jsonb_each(v) x WHERE x.value<>'null';
            IF branches>1 THEN RAISE EXCEPTION 'exchange_union'; END IF;
            item:=v->selected;
        END IF;
        IF selected IS NULL OR item='null' THEN
            RETURN 'null';
        END IF;
        IF selected='r' THEN
            target:='1'||right(item#>>'{}',4);
            IF coalesce(members ? target,false) IS FALSE THEN RAISE EXCEPTION 'exchange_union_member'; END IF;
            RETURN jsonb_build_object('$type',a_exchange_name_for(c.plan_type_id,'type',target),
                '$ref',a_exchange_reference(c,target,item,mode,true));
        END IF;
        wire:=CASE selected WHEN 'b' THEN 'boolean' WHEN 'n' THEN 'number' WHEN 's' THEN 'string' WHEN 't' THEN 'temporal' END;
        SELECT b.* INTO STRICT scalar_type FROM a_exchange_field f JOIN a_exchange_type b ON b.id=f.type_id
            WHERE f.owner_id=t.id AND f.name=selected;
        RETURN jsonb_build_object('$type',wire,'$value',a_exchange_scalar(scalar_type,item,mode));
    END IF;
    IF NOT ref_only THEN
        SELECT jsonb_object_agg(name,'null'::jsonb) INTO answer FROM a_exchange_field WHERE owner_id=t.id;
    END IF;
    IF v='null' THEN RETURN coalesce(answer,'null'); END IF;
    IF jsonb_typeof(v->'$type') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'exchange_union'; END IF;
    wire:=v->>'$type';
    IF a_exchange_shape(v,ARRAY['$type','$ref']) THEN
        target:=a_exchange_resolve(c.plan_type_id,'type',wire);
        IF coalesce(members ? target,false) IS FALSE THEN RAISE EXCEPTION 'exchange_union_member'; END IF;
        item:=a_exchange_reference(c,target,v->'$ref',mode,true);
        IF ref_only THEN RETURN item; END IF;
        RETURN answer||jsonb_build_object('r',item);
    END IF;
    IF ref_only OR NOT a_exchange_shape(v,ARRAY['$type','$value']) OR v->'$value'='null' THEN
        RAISE EXCEPTION 'exchange_union';
    END IF;
    selected:=CASE wire WHEN 'boolean' THEN 'b' WHEN 'number' THEN 'n' WHEN 'string' THEN 's' WHEN 'temporal' THEN 't' END;
    SELECT b.* INTO scalar_type FROM a_exchange_field f JOIN a_exchange_type b ON b.id=f.type_id
        WHERE f.owner_id=t.id AND f.name=selected;
    IF NOT FOUND THEN RAISE EXCEPTION 'exchange_union_member'; END IF;
    RETURN answer||jsonb_build_object(selected,a_exchange_scalar(scalar_type,v->'$value',mode));
END $$;

CREATE FUNCTION a_exchange_value(c a_exchange_channel,f a_exchange_field,v jsonb,mode text,
    element boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    -- Form fill checking is not performed by a write or by the codec.
    -- Require the declared representation. Check document dates and
    -- accumulation periods in the writers, after BeforeWrite.
    t a_exchange_type;
    result jsonb; val jsonb; wire text; member text; raw_id text; current_name text;
BEGIN
    IF v IS NULL THEN RAISE EXCEPTION 'exchange_missing_field'; END IF;
    SELECT * INTO STRICT t FROM a_exchange_type WHERE id=f.type_id;
    IF f.kind='t' AND NOT element THEN
        IF jsonb_typeof(v)<>'array' THEN RAISE EXCEPTION 'exchange_list'; END IF;
        SELECT coalesce(jsonb_agg(a_exchange_value(c,f,x,mode,true) ORDER BY ord),'[]')
            INTO result FROM jsonb_array_elements(v) WITH ORDINALITY a(x,ord);
        RETURN result;
    END IF;
    IF t.kind IN ('md_ref_union','md_scalar_ref_union') THEN
        RETURN a_exchange_union(c,t,v,mode);
    END IF;
    IF v='null' THEN
        IF t.storage='s' OR f.spec ? 'accounting_nullable' THEN RETURN 'null'; END IF;
        RAISE EXCEPTION 'exchange_null_field';
    END IF;
    IF f.spec ? 'system_enum' THEN
        current_name:=f.spec->>'system_enum';
        wire:=coalesce(a_exchange_name_for(c.plan_type_id,'type','enum:'||current_name),current_name);
        IF mode='encode' THEN
            SELECT key INTO member FROM jsonb_each(f.spec->'values') e WHERE e.value=v;
            IF member IS NULL THEN RAISE EXCEPTION 'exchange_system_enum'; END IF;
            RETURN jsonb_build_object('$sysEnum',wire,'$value',member);
        END IF;
        IF NOT a_exchange_shape(v,ARRAY['$sysEnum','$value']) OR v->'$sysEnum' IS DISTINCT FROM to_jsonb(wire)
           OR jsonb_typeof(v->'$value')<>'string' OR NOT (f.spec->'values' ? (v->>'$value'))
        THEN RAISE EXCEPTION 'exchange_system_enum'; END IF;
        RETURN f.spec->'values'->(v->>'$value');
    ELSIF f.kind='q' OR f.spec->>'role' IN ('attr_type','attr_type_list') THEN
        RETURN a_exchange_type_token(c,f,v,mode);
    ELSIF t.storage='f' THEN
        -- The filled recorder is required in the filter. A row can
        -- carry a different or typed empty reference until BeforeWrite.
        RETURN a_exchange_reference(c,'1'||t.id,v,mode,true);
    ELSIF t.storage IN ('c','s','r') THEN
        raw_id:=CASE WHEN t.storage='s' THEN '2'||right(t.id,4) ELSE t.id END;
        RETURN a_exchange_row(c,raw_id,v,mode,false);
    ELSIF t.storage='d' THEN
        RETURN a_exchange_scalar(t,v,mode);
    END IF;
    RAISE EXCEPTION 'exchange_unsupported_field';
END $$;

-- An extra key uses the same kind domain and typed union as an assigned
-- position, including reference and predefined mapping in both directions.
CREATE FUNCTION a_exchange_accounting_dimensions(c a_exchange_channel,target text,items jsonb,mode text)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    k a_exchange_field;
    v a_exchange_field;
    item jsonb;
    pair jsonb;
    result jsonb:='[]';
    paired boolean;
BEGIN
    IF jsonb_typeof(items)<>'array' OR items='[]' THEN RAISE EXCEPTION 'exchange_accounting_dimensions'; END IF;
    SELECT (b.ext_slots_dr||b.ext_slots_single)->0,b.correspondence INTO pair,paired
      FROM a_accounting_register_binding b WHERE b.type_id=target;
    IF pair IS NULL THEN RAISE EXCEPTION 'exchange_accounting_dimensions'; END IF;
    SELECT * INTO STRICT k FROM a_exchange_field WHERE owner_id=target AND name=pair->>'kind_col';
    SELECT * INTO STRICT v FROM a_exchange_field WHERE owner_id=target AND name=pair->>'val_col';
    FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
        IF NOT a_exchange_shape(item,ARRAY['side','kind','value'])
           OR NOT (item->'side'='0' OR paired AND item->'side'='1') THEN
            RAISE EXCEPTION 'exchange_accounting_dimensions';
        END IF;
        result:=result||jsonb_build_array(jsonb_build_object(
            'side',item->'side',
            'kind',a_exchange_value(c,k,item->'kind',mode),
            'value',a_exchange_value(c,v,item->'value',mode)));
    END LOOP;
    RETURN result;
END $$;

CREATE FUNCTION a_exchange_row(c a_exchange_channel,target text,v jsonb,mode text,
    only_key boolean DEFAULT false,partial boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    result jsonb:='{}'; f a_exchange_field; cols jsonb; wire text; from_key text; to_key text;
    rest jsonb:=v; item jsonb; is_group boolean; applicability text; kind_name text; active boolean;
    ordering boolean:=mode='order';
    value_key text;
BEGIN
    -- Both images of a replaced group use the wire order. An unrelated
    -- local attribute can refer to a node outside this channel's map.
    IF ordering THEN mode:='encode'; END IF;
    IF jsonb_typeof(v) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'exchange_row'; END IF;
    IF only_key THEN
        SELECT key_columns INTO cols FROM a_exchange_plan_content WHERE plan_type_id=c.plan_type_id
            AND target_type_id=target AND key_kind='info_key';
        IF NOT FOUND THEN
            -- A local IsChangeRecorded probe of an excluded register can
            -- validate its filter from the application fields alone.
            IF mode<>'local' OR NOT partial THEN RAISE EXCEPTION 'exchange_type_not_in_plan'; END IF;
            SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id)),'[]') INTO cols
                FROM a_exchange_field a WHERE a.owner_id=target AND (a.kind='d' OR a.id='-13')
                  AND coalesce((a.spec->>'main_filter')::boolean,true);
        END IF;
    END IF;
    kind_name:=CASE WHEN mode='decode' THEN a_exchange_name_for(c.plan_type_id,'field:'||target,'-7') ELSE 'is_group$' END;
    is_group:=coalesce(v->kind_name='true',false);
    FOR f IN SELECT * FROM a_exchange_field a WHERE owner_id=target AND transferable AND
        (NOT ordering OR a.kind='d' OR a.id='-13') AND
        (NOT only_key OR EXISTS (SELECT FROM jsonb_array_elements(cols) x WHERE x->>'id'=id))
        ORDER BY position LOOP
        wire:=a_exchange_name_for(c.plan_type_id,'field:'||target,f.id);
        IF wire IS NULL THEN RAISE EXCEPTION 'exchange_unknown_field'; END IF;
        from_key:=CASE WHEN mode='decode' THEN wire ELSE f.name END;
        to_key:=CASE WHEN mode='encode' THEN wire ELSE f.name END;
        IF partial AND only_key AND NOT v ? from_key THEN CONTINUE; END IF;
        IF NOT v ? from_key OR result ? to_key THEN RAISE EXCEPTION 'exchange_missing_field'; END IF;
        rest:=rest-from_key;
        item:=v->from_key;
        applicability:=f.spec->>'use_for';
        IF applicability=(CASE WHEN is_group THEN 'for_item' ELSE 'for_folder' END) THEN
            IF item IS DISTINCT FROM 'null' THEN RAISE EXCEPTION 'exchange_inapplicable_field'; END IF;
        ELSIF item='null' AND f.spec ? 'accounting_value_id' THEN
            SELECT CASE WHEN mode='decode' THEN a_exchange_name_for(c.plan_type_id,'field:'||target,part.id)
                        ELSE part.name END INTO STRICT value_key
            FROM a_exchange_field part WHERE part.owner_id=target AND part.id=f.spec->>'accounting_value_id';
            IF v->value_key IS DISTINCT FROM 'null' THEN RAISE EXCEPTION 'exchange_unbound_accounting_value'; END IF;
        ELSE
            item:=a_exchange_value(c,f,item,mode,false);
            IF (only_key OR f.kind='d' OR f.id='-13') AND item='null' THEN
                RAISE EXCEPTION 'exchange_incomplete_key';
            END IF;
        END IF;
        result:=result||jsonb_build_object(to_key,item);
    END LOOP;
    IF rest ? '@dimensions' AND NOT only_key AND EXISTS (
        SELECT FROM a_type_map WHERE id=target AND typ='md_accounting_register'
    ) THEN
        IF result ? '@dimensions' THEN RAISE EXCEPTION 'exchange_duplicate_field'; END IF;
        result:=result||jsonb_build_object('@dimensions',
            a_exchange_accounting_dimensions(c,target,rest->'@dimensions',mode));
        rest:=rest-'@dimensions';
    END IF;
    IF mode<>'encode' AND rest<>'{}' THEN RAISE EXCEPTION 'exchange_extra_field'; END IF;
    RETURN result;
END $$;

CREATE FUNCTION a_exchange_writer_value(f a_exchange_field,v jsonb, element boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE t a_exchange_type; result jsonb;
BEGIN
    IF v IS NULL OR v='null' THEN RETURN 'null'; END IF;
    SELECT * INTO STRICT t FROM a_exchange_type WHERE id=f.type_id;
    IF f.kind='t' AND NOT element THEN
        SELECT coalesce(jsonb_agg(a_exchange_writer_value(f,item,true) ORDER BY n),'[]')
            INTO result FROM jsonb_array_elements(v) WITH ORDINALITY e(item,n);
        RETURN result;
    END IF;
    IF t.storage='c' AND t.kind='md_scalar_ref_union' THEN
        -- Decoded fields are physical values. The ordinary writer expects
        -- tagged values, including 0/1 for the Boolean arm.
        RETURN coalesce(a_conf_union_json(t.id,v),'null'::jsonb);
    END IF;
    IF t.storage IN ('c','s','r') THEN
        RETURN a_exchange_writer_row(CASE WHEN t.storage='s' THEN '2'||right(t.id,4) ELSE t.id END,v);
    END IF;
    IF t.kind='md_temporal' THEN RETURN to_jsonb(to_char((v#>>'{}')::timestamp,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')); END IF;
    RETURN v;
END $$;

CREATE FUNCTION a_exchange_writer_row(target text,raw jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_object_agg(f.id,a_exchange_writer_value(f,raw->f.name)),'{}')
    FROM a_exchange_field f WHERE f.owner_id=target AND raw ? f.name AND f.id NOT IN ('-15','-16','-17');
$$;

-- typed comparison, independent of the database collation and of attnum
DO $sort$
BEGIN
    IF to_regtype(format('%I.a_exchange_sort_atom',current_schema())) IS NULL THEN
        CREATE TYPE a_exchange_sort_atom AS (category integer,member bytea,n numeric,bytes bytea);
    END IF;
END $sort$;

CREATE FUNCTION a_exchange_atom(v jsonb,is_ref boolean) RETURNS a_exchange_sort_atom LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE atom a_exchange_sort_atom; data jsonb:=v; str text;
BEGIN
    IF v ? '$type' THEN
        atom.member:=convert_to(v->>'$type','UTF8');
        is_ref:=v ? '$ref';
        data:=coalesce(v->'$ref',v->'$value');
    END IF;
    IF data='null' THEN atom.category:=0;
    ELSIF jsonb_typeof(data)='boolean' THEN atom.category:=1; atom.n:=(data='true')::int;
    ELSIF jsonb_typeof(data)='number' THEN atom.category:=2; atom.n:=(data#>>'{}')::numeric;
    ELSIF jsonb_typeof(data)='string' THEN
        atom.category:=3; str:=data#>>'{}';
        IF is_ref THEN str:=left(str,32); END IF;
    ELSIF data ? '$predefined' THEN atom.category:=4; str:=data->>'$predefined';
    ELSIF data ? '$enum' OR data ? '$sysEnum' THEN atom.category:=5; str:=coalesce(data->>'$value','');
    ELSIF data ? '$node' THEN atom.category:=6; str:=coalesce(data->'$node'->>'code','');
    ELSIF data ? '$typeName' THEN atom.category:=7; str:=data->>'$typeName';
    ELSIF data ? '$settings' THEN atom.category:=8;
    ELSE RAISE EXCEPTION 'exchange_unsortable_key'; END IF;
    atom.bytes:=convert_to(str,'UTF8');
    RETURN atom;
END $$;

CREATE FUNCTION a_exchange_order(p text,target text,wire_row jsonb) RETURNS a_exchange_sort_atom[]
LANGUAGE sql STABLE AS $$
    SELECT array_agg(a_exchange_atom(wire_row->n.wire_name,t.storage='f')
        ORDER BY (f.id='-13') DESC,f.position)
    FROM a_exchange_field f JOIN a_exchange_name n ON n.scope='field:'||f.owner_id AND n.local_id=f.id
        JOIN a_exchange_type t ON t.id=f.type_id
        WHERE f.owner_id=target AND (f.kind='d' OR f.id='-13') AND n.plan_id=p AND f.transferable
$$;

CREATE FUNCTION a_exchange_local_order(target text,local_row jsonb) RETURNS a_exchange_sort_atom[]
LANGUAGE plpgsql AS $$
DECLARE c a_exchange_channel;
BEGIN
    SELECT ch.* INTO STRICT c FROM a_exchange_context x JOIN a_exchange_channel ch USING(channel_id)
        WHERE x.pid=pg_backend_pid() AND x.xid=pg_current_xact_id() AND x.phase='applying';
    RETURN a_exchange_order(c.plan_type_id,target,a_exchange_row(c,target,local_row,'order'));
END $$;

CREATE FUNCTION a_exchange_key_row(target text,k jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_object_agg(f.name,k->f.id),'{}') FROM a_exchange_field f WHERE f.owner_id=target AND k ? f.id
$$;

CREATE FUNCTION a_exchange_state(c a_exchange_channel,kid bigint) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    a a_exchange_key; content a_exchange_plan_content; records jsonb; wire text; payload jsonb; body jsonb;
    doc text; value jsonb; tag text; wire_rows jsonb; specific jsonb;
BEGIN
    SELECT * INTO STRICT a FROM a_exchange_key WHERE key_id=kid;
    SELECT * INTO STRICT content FROM a_exchange_plan_content WHERE plan_type_id=c.plan_type_id AND target_type_id=a.target_type_id;
    wire:=a_exchange_name_for(c.plan_type_id,'type',a.target_type_id);
    records:=a_exchange_rows(a.target_type_id,a.val);
    IF content.key_kind='ref' THEN
        value:=a_exchange_reference(c,a.target_type_id,a.val->'-1','encode',false);
        IF records='[]' THEN
            IF jsonb_typeof(value)<>'string' THEN RAISE EXCEPTION 'exchange_protected_deletion'; END IF;
            tag:='deletion';
            payload:=jsonb_build_object('ref',value);
        ELSE
            tag:='object';
            payload:=jsonb_build_object('ref',value,'data',a_exchange_row(c,a.target_type_id,records->0,'encode',false));
        END IF;
    ELSIF content.key_kind='info_key' THEN
        tag:='info_register_set';
        SELECT coalesce(jsonb_agg(x ORDER BY a_exchange_order(c.plan_type_id,a.target_type_id,x)),'[]')
            INTO wire_rows FROM (SELECT a_exchange_row(c,a.target_type_id,u,'encode',false) AS x
                FROM jsonb_array_elements(records) u) rows;
        payload:=jsonb_build_object('filter',a_exchange_row(c,a.target_type_id,
            a_exchange_key_row(a.target_type_id,a.val),'encode',true),'rows',wire_rows);
    ELSE
        tag:='recorder_register_set';
        doc:='1'||right(a.val->>'-14',4);
        IF NOT a_exchange_recorder(a.target_type_id,doc) THEN RAISE EXCEPTION 'exchange_recorder'; END IF;
        SELECT coalesce(jsonb_agg(a_exchange_row(c,a.target_type_id,u,'encode',false) ORDER BY (u->>'rn$')::int),'[]')
            INTO wire_rows FROM jsonb_array_elements(records) u;
        payload:=jsonb_build_object('recorder_type',a_exchange_name_for(c.plan_type_id,'type',doc),
            'recorder',a_exchange_reference(c,doc,a.val->'-14','encode',false),'rows',wire_rows);
    END IF;
    RETURN jsonb_build_object('kind',tag,'type',wire)||payload;
END $$;

CREATE FUNCTION a_exchange_recorder(target text,doc text) RETURNS boolean LANGUAGE sql STABLE AS $$
    -- Slice projections also carry recorder$. They are maintained by the
    -- register writer and cannot independently own a movement or an intent.
    SELECT EXISTS (SELECT FROM a_exchange_field f JOIN a_exchange_type t ON f.type_id=t.id
         JOIN a_exchange_type r ON r.id=f.owner_id AND r.storage='t' AND r.application
            AND r.kind IN ('md_info_register','md_accumulation_register','md_turnover_register','md_accounting_register')
         JOIN a_exchange_type d ON d.id=doc AND d.kind='md_document' AND d.application
         WHERE f.owner_id=target AND f.id='-14' AND t.spec->'reference_type_ids' ? doc)
$$;

CREATE FUNCTION a_exchange_parse_key(c a_exchange_channel,content a_exchange_plan_content,key_data jsonb,
    mode text,operation text DEFAULT 'record') RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE k jsonb; doc text; target text:=content.target_type_id; fields jsonb;
    reading boolean:=mode='local' AND operation IN ('select','probe'); per text;
BEGIN
    IF content.key_kind='ref' AND a_exchange_shape(key_data,ARRAY['ref']) THEN
        doc:=target;
        k:=a_exchange_reference(c,target,key_data->'ref',mode,reading);
    ELSIF content.key_kind='recorder' AND reading AND key_data='{}' THEN
        -- A record set without a recorder matches no registrations.
        RETURN NULL;
    ELSIF content.key_kind='recorder' AND a_exchange_shape(key_data,ARRAY['recorder_type','recorder']) THEN
        IF mode='decode' THEN doc:=a_exchange_resolve(c.plan_type_id,'type',key_data->>'recorder_type');
        ELSE SELECT id INTO doc FROM a_exchange_type WHERE name=key_data->>'recorder_type'; END IF;
        IF NOT a_exchange_recorder(target,doc) THEN RAISE EXCEPTION 'exchange_recorder'; END IF;
        k:=a_exchange_reference(c,doc,key_data->'recorder',mode,reading);
    ELSIF content.key_kind='info_key' AND a_exchange_shape(key_data,ARRAY['filter']) THEN
        fields:=key_data->'filter';
        -- RecordChanges, DeleteChangeRecords and IsChangeRecorded use
        -- the main filter only. SelectChanges queries the change table,
        -- where a non-main field cannot be used as a condition.
        IF mode='local' AND operation<>'select' AND jsonb_typeof(fields)='object' THEN
            fields:=fields-ARRAY(SELECT name FROM a_exchange_field WHERE owner_id=target
                AND (kind='d' OR id='-13') AND spec->'main_filter'='false' AND fields ? name);
        END IF;
        IF reading THEN
            fields:=a_exchange_row(c,target,fields,mode,true,true);
            SELECT coalesce(jsonb_object_agg(x->>'id',fields->(x->>'name')),'{}') INTO k
                FROM jsonb_array_elements(content.key_columns) x WHERE fields ? (x->>'name');
            IF operation='probe' AND EXISTS(SELECT FROM jsonb_array_elements(content.key_columns) x
                WHERE NOT k ? (x->>'id')) THEN RETURN NULL; END IF;
        ELSE
            k:=a_exchange_key_of(target,a_exchange_row(c,target,fields,mode,true));
        END IF;
        -- A date-valued condition preserves its day, including a
        -- day in the middle of a month. Only a record is truncated
        -- to the start of its storage period.
        IF k ? '-13' THEN
            SELECT register_periodicity INTO STRICT per FROM a_type_map WHERE id=target;
            k:=jsonb_set(k,'{-13}',to_jsonb(date_trunc(CASE WHEN per='second' THEN 'second' ELSE 'day' END,
                (k->>'-13')::timestamp)));
        END IF;
        RETURN k;
    ELSE
        RAISE EXCEPTION 'exchange_incomplete_key';
    END IF;
    -- Keep the type/domain check even for a typed empty reference.
    IF reading AND k=to_jsonb('00000000-0000-0000-0000-00000000'||right(doc,4)) THEN RETURN NULL; END IF;
    RETURN jsonb_build_object(CASE content.key_kind WHEN 'ref' THEN '-1' ELSE '-14' END,k);
END $$;

CREATE TABLE IF NOT EXISTS a_exchange_field_denial (
    plan_type_id text NOT NULL, peer uuid NOT NULL, actor uuid NOT NULL, site uuid NOT NULL,
    target_type_id text NOT NULL, field_id text NOT NULL, operation text NOT NULL CHECK(operation IN ('read','write')),
    PRIMARY KEY(plan_type_id,peer,actor,site,target_type_id,field_id,operation)
);

CREATE PROCEDURE a_exchange_check_scope(target text,witness jsonb,operation text DEFAULT 'r',
    proposed boolean DEFAULT false) LANGUAGE plpgsql AS $$
DECLARE
    tab text; defs text; mapped jsonb; invalid integer; predicate text;
BEGIN
    IF witness IS NULL OR witness='[]' THEN RETURN; END IF;
    SELECT type_name INTO STRICT tab FROM a_type_map WHERE id=target;
    IF EXISTS (SELECT FROM jsonb_array_elements(witness) row_value CROSS JOIN a_exchange_scope_fields(target) f
        WHERE NOT row_value ? f.id) THEN RAISE EXCEPTION 'exchange_scope_unknown'; END IF;
    SELECT string_agg(format('%I %s',name,sql_type),',' ORDER BY id) INTO defs FROM a_exchange_scope_fields(target);
    SELECT jsonb_agg((SELECT jsonb_object_agg(name,w->id) FROM a_exchange_scope_fields(target)))
        INTO mapped FROM jsonb_array_elements(witness) w;
    predicate:=a_exchange_policy(target,operation,proposed);
    IF defs IS NULL THEN RAISE EXCEPTION 'exchange_scope_unknown'; END IF;
    SELECT q.row_count INTO invalid FROM a_execute_rls_list_query(format(
        'SELECT count(*) FILTER (WHERE (%s) IS NOT TRUE)::integer,NULL::jsonb
         FROM jsonb_to_recordset($2) AS %I(%s)',predicate,tab,defs),NULL,current_schema(),mapped) q;
    IF invalid IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'exchange_access_denied'; END IF;
END $$;

CREATE PROCEDURE a_exchange_check_fields_access(ctx a_ctx,c a_exchange_channel,target text,capability text)
LANGUAGE plpgsql AS $$
BEGIN
    CALL a_exchange_require(ctx,c.plan_type_id,c.peer,capability);
    IF ctx.current_user_ref IS DISTINCT FROM a_current_user_ref() OR
        ctx.real_user_ref IS DISTINCT FROM a_real_user_ref() OR NOT EXISTS (
        SELECT FROM a_type_map t JOIN a_exchange_type atype ON atype.id=t.id AND atype.application AND atype.storage='t'
         WHERE t.id=target AND ctx.site=ANY(t.sites)
            AND NOT EXISTS (SELECT FROM a_exchange_field f WHERE f.owner_id=target AND f.transferable AND
                (NOT has_column_privilege('r1_runtime',t.class_oid,f.name,'SELECT') OR EXISTS (
                    SELECT FROM a_exchange_field_denial d WHERE d.plan_type_id=c.plan_type_id AND
                        d.peer=c.peer AND d.site=ctx.site AND d.actor=ctx.current_user_ref AND
                        d.target_type_id=target AND d.field_id=f.id AND d.operation=capability))))
    THEN RAISE EXCEPTION 'exchange_access_denied'; END IF;
END $$;

CREATE PROCEDURE a_exchange_type_access(ctx a_ctx,c a_exchange_channel,target text,capability text)
LANGUAGE plpgsql AS $$
BEGIN
    CALL a_exchange_check_fields_access(ctx,c,target,capability);
    IF NOT EXISTS (SELECT FROM a_exchange_plan_content pc
        WHERE pc.plan_type_id=c.plan_type_id AND pc.target_type_id=target)
    THEN RAISE EXCEPTION 'exchange_access_denied'; END IF;
END $$;

-- SELECT the complete unit as owner, then as the effective RLS principal.
-- A missing physical row and one hidden by policy must never be conflated.
CREATE FUNCTION a_exchange_readable(ctx a_ctx,c a_exchange_channel,target text,k jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE actual jsonb;
BEGIN
    CALL a_exchange_type_access(ctx,c,target,'read');
    actual:=a_exchange_rows(target,k);
    IF actual IS DISTINCT FROM a_exchange_rows(target,k,true) THEN
        RAISE EXCEPTION 'exchange_access_denied';
    END IF;
    RETURN actual;
END $$;

-- Absence from the internal key index is not proof of an empty register
-- or authorization to inspect an absent object. Lookups do not create keys.
CREATE FUNCTION a_exchange_lookup(ctx a_ctx,c a_exchange_channel,target text,k jsonb)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE kid bigint:=a_exchange_key_id(target,k,false);
BEGIN
    IF kid IS NULL THEN
        IF a_exchange_readable(ctx,c,target,k)='[]' THEN
            CALL a_exchange_require(ctx,c.plan_type_id,c.peer,'absent');
        END IF;
    END IF;
    RETURN kid;
END $$;

CREATE FUNCTION a_exchange_access(ctx a_ctx,c a_exchange_channel,kid bigint,disclose boolean,
    archive jsonb DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE a a_exchange_key; actual jsonb; history jsonb; proof jsonb; boundary bigint;
BEGIN
    SELECT * INTO STRICT a FROM a_exchange_key WHERE key_id=kid;
    actual:=a_exchange_readable(ctx,c,a.target_type_id,a.val);
    IF disclose THEN
        SELECT generation INTO boundary FROM a_exchange_visibility WHERE channel_id=c.channel_id AND key_id=kid;
        IF NOT FOUND AND to_regclass(format('%I.a_exchange_progress',current_schema())) IS NOT NULL THEN
            -- Earlier installations recorded this RLS boundary beside the former policy.
            SELECT basis_generation INTO boundary FROM a_exchange_progress WHERE channel_id=c.channel_id AND key_id=kid;
        END IF;
        SELECT coalesce(jsonb_agg(DISTINCT row_scope),'[]') INTO history FROM a_exchange_departure d
            CROSS JOIN LATERAL jsonb_array_elements(d.witness) row_scope
            WHERE d.key_id=kid AND d.generation>coalesce(boundary,-1);
        proof:=a_exchange_witness(a.target_type_id,actual)||history||
            (CASE WHEN actual='[]' THEN coalesce(a.last_scope,'[]') ELSE '[]'::jsonb END);
        IF actual='[]' AND proof='[]' OR archive='[]' THEN
            CALL a_exchange_require(ctx,c.plan_type_id,c.peer,'absent');
        END IF;
        CALL a_exchange_check_scope(a.target_type_id,proof);
        CALL a_exchange_check_scope(a.target_type_id,archive);
        RETURN proof;
    END IF;
    RETURN actual;
END $$;

CREATE PROCEDURE a_exchange_write_access(ctx a_ctx,c a_exchange_channel,kid bigint,previous jsonb,proposed jsonb)
LANGUAGE plpgsql AS $$
DECLARE a a_exchange_key; kind a_type_typ; gone jsonb; created jsonb; edited jsonb; before_edit jsonb;
BEGIN
    SELECT * INTO STRICT a FROM a_exchange_key WHERE key_id=kid;
    CALL a_exchange_type_access(ctx,c,a.target_type_id,'write');
    SELECT typ INTO STRICT kind FROM a_type_map WHERE id=a.target_type_id;
    IF proposed='[]' AND previous='[]' THEN
        IF a.last_scope IS NULL THEN CALL a_exchange_require(ctx,c.plan_type_id,c.peer,'absent');
        ELSE CALL a_exchange_check_scope(a.target_type_id,a.last_scope); END IF;
    END IF;
    IF kind<>'md_independent_info_register' THEN
        -- Objects and recorder-owned sets use their ordinary authorization
        -- events. The complete resulting state is checked again after DML.
        RETURN;
    END IF;
    WITH old_rows AS (
        SELECT a_exchange_physical_key(a.target_type_id,r) k,r FROM jsonb_array_elements(previous) r
    ), next_rows AS (
        SELECT a_exchange_physical_key(a.target_type_id,r) k,r FROM jsonb_array_elements(proposed) r
    )
    SELECT coalesce(jsonb_agg(o.r) FILTER (WHERE n.k IS NULL),'[]'),
           coalesce(jsonb_agg(n.r) FILTER (WHERE o.k IS NULL),'[]'),
           coalesce(jsonb_agg(o.r) FILTER (WHERE o.k=n.k AND o.r<>n.r),'[]'),
           coalesce(jsonb_agg(n.r) FILTER (WHERE o.k=n.k AND o.r<>n.r),'[]')
    INTO gone,created,before_edit,edited FROM old_rows o FULL JOIN next_rows n USING(k);
    CALL a_exchange_check_scope(a.target_type_id,a_exchange_witness(a.target_type_id,gone),'d');
    CALL a_exchange_check_scope(a.target_type_id,a_exchange_witness(a.target_type_id,created),'a',true);
    CALL a_exchange_check_scope(a.target_type_id,a_exchange_witness(a.target_type_id,before_edit),'w');
    CALL a_exchange_check_scope(a.target_type_id,a_exchange_witness(a.target_type_id,edited),'w',true);
END $$;

-- A BeforeWrite handler can change the effective permissions even when
-- it leaves the candidate untouched. Re-read through RLS and check each
-- part of the actual difference before touching any business row.
CREATE PROCEDURE a_exchange_recheck_group(ctx a_ctx,target text,candidate jsonb)
LANGUAGE plpgsql AS $$
DECLARE s a_exchange_scope:=a_exchange_current_scope(); c a_exchange_channel; previous jsonb;
BEGIN
    SELECT ch.* INTO STRICT c FROM a_exchange_context x JOIN a_exchange_channel ch USING(channel_id)
        WHERE (x.pid,x.xid,x.active_key,x.phase)=(s.pid,s.xid,s.allowed_key,'applying')
            AND s.target_type_id=target AND s.expected IS NOT NULL;
    previous:=a_exchange_access(ctx,c,s.allowed_key,false);
    -- Record sets have no object version. Authorize replacement of the
    -- group as it stands after the handlers, under the same key lock.
    CALL a_exchange_write_access(ctx,c,s.allowed_key,previous,candidate);
    CALL a_exchange_check_scope(target,a_exchange_witness(target,candidate));
END $$;

CREATE FUNCTION a_exchange_physical_key(target text,record_row jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_object_agg(id,record_row->name) FROM a_exchange_field WHERE owner_id=target AND (kind='d' OR id='-13')
$$;

CREATE FUNCTION a_exchange_channel_for(ctx a_ctx,p text,node uuid,capability text,
    expected uuid DEFAULT NULL, local_ok boolean DEFAULT false, retry boolean DEFAULT false)
RETURNS a_exchange_channel LANGUAGE plpgsql AS $$
DECLARE b a_exchange_plan_binding; r a_exchange_peer; c a_exchange_channel; visible integer; counters jsonb;
BEGIN
    CALL a_exchange_barrier();
    b:=a_exchange_plan(p);
    IF local_ok THEN
        CALL a_exchange_pin_node(b,node);
    ELSE
        -- Revoking a right or changing the read mode must exclude current
        -- users of this address and invalidate earlier fixed snapshots.
        IF capability='configure' THEN CALL a_exchange_transition(b.plan_type_id,node); END IF;
        CALL a_exchange_lock_node(b.plan_type_id,node);
    END IF;
    CALL a_exchange_require(ctx,b.plan_type_id,node,capability);
    IF ctx.current_user_ref IS DISTINCT FROM a_current_user_ref() OR ctx.real_user_ref IS DISTINCT FROM a_real_user_ref()
       OR NOT EXISTS(SELECT FROM a_type_map t WHERE t.id=b.plan_type_id AND ctx.site=ANY(t.sites))
    THEN RAISE EXCEPTION 'exchange_access_denied'; END IF;
    SELECT * INTO STRICT r FROM a_exchange_peer WHERE plan_type_id=b.plan_type_id AND node_ref=node;
    IF expected IS NOT NULL AND r.channel_id IS DISTINCT FROM expected THEN RAISE EXCEPTION 'exchange_wrong_channel'; END IF;
    IF a_exchange_node_by_code(p,r.address) IS DISTINCT FROM node THEN RAISE EXCEPTION 'exchange_address_mismatch'; END IF;
    SELECT q.row_count INTO visible FROM a_execute_rls_list_query(format(
        'SELECT count(*)::integer,NULL::jsonb FROM %I.%I WHERE ref$=$1 OR ref$=($2->>0)::uuid',
        current_schema(),p),node,current_schema(),jsonb_build_array(b.this_node)) q;
    IF visible IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'exchange_access_denied'; END IF;
    IF local_ok AND r.state IN ('local','preparing','prepared','committed','cancelling','closed') THEN
        c.plan_type_id:=b.plan_type_id; c.peer:=node; c.local_node:=b.this_node;
        c.local_domains:=b.domains; c.local_code:=b.address; c.remote_code:=r.address;
        RETURN c;
    END IF;
    IF r.state NOT IN ('active','closing') AND NOT (r.state='frozen' AND (local_ok OR retry AND capability='export'))
        THEN RAISE EXCEPTION 'exchange_channel_inactive'; END IF;
    IF local_ok THEN
        -- Compare counters in one statement snapshot. Sending a message may
        -- change both while an unrelated registration remains in progress.
        EXECUTE format('SELECT h.* FROM a_exchange_channel h JOIN %I.%I n
            ON n.ref$=h.peer AND (h.sent,h.received)=(n.sent_no$,n.received_no$)
            WHERE h.channel_id=$1',current_schema(),b.plan_table_name) INTO c USING r.channel_id;
        IF c.channel_id IS NULL THEN RAISE EXCEPTION 'exchange_counter_mismatch'; END IF;
    ELSE
        SELECT * INTO c FROM a_exchange_channel WHERE channel_id=r.channel_id FOR UPDATE;
    END IF;
    IF c.channel_id IS NULL OR (c.local_node,c.peer,c.local_code,c.remote_code,c.contract_id,c.stage,c.plan_type_id)
       IS DISTINCT FROM (a_exchange_this_node(p),node,b.address,r.address,b.contract_id,r.state,b.plan_type_id)
       OR c.local_code=c.remote_code OR a_exchange_node_by_code(p,c.local_code)<>b.this_node
        OR NOT b.domains @> c.local_domains OR c.remote_domains IS NULL
    THEN RAISE EXCEPTION 'exchange_channel_mismatch'; END IF;
    IF local_ok THEN RETURN c; END IF;
    counters:=a_exchange_node_status(p,node);
    IF (c.sent,c.received) IS DISTINCT FROM ((counters->>'sent')::bigint,(counters->>'received')::bigint)
    THEN RAISE EXCEPTION 'exchange_counter_mismatch'; END IF;
    RETURN c;
END $$;

CREATE FUNCTION a_exchange_content(p text,target text) RETURNS a_exchange_plan_content LANGUAGE plpgsql STABLE AS $$
DECLARE c a_exchange_plan_content;
BEGIN
    SELECT pc.* INTO c FROM a_exchange_plan_content pc JOIN a_exchange_type t
        ON t.id=pc.target_type_id AND t.application AND t.name=pc.target_table_name
        WHERE pc.plan_type_id=p AND pc.target_table_name=target;
    IF NOT FOUND THEN RAISE EXCEPTION 'exchange_type_not_in_plan'; END IF;
    RETURN c;
END $$;

CREATE FUNCTION a_exchange_current_keys(pc a_exchange_plan_content) RETURNS SETOF bigint LANGUAGE plpgsql AS $$
DECLARE stmt text;
BEGIN
    PERFORM a_tx_check(ARRAY[a_exchange_contents_key(pc.target_type_id)],true);
    stmt:=format('SELECT DISTINCT a_exchange_key_of($1,to_jsonb(t)) AS val FROM %I.%I t',
        current_schema(),pc.target_table_name);
    -- Only first identities need creation locks. The caller pins the
    -- actual target range (or transitions its address exclusively).
    RETURN QUERY EXECUTE format('SELECT a_exchange_key_id($1,g.val) FROM (%s) g
        ORDER BY a_exchange_identity_key($1,g.val)',stmt) USING pc.target_type_id;
END $$;

CREATE FUNCTION a_exchange_keys(ctx a_ctx,c a_exchange_channel,pc a_exchange_plan_content,keys jsonb,make boolean DEFAULT true)
RETURNS bigint[] LANGUAGE plpgsql AS $$
DECLARE elem jsonb; ids bigint[]:='{}'; k bigint; raw jsonb;
BEGIN
    IF jsonb_typeof(keys)='object' THEN keys:=jsonb_build_array(keys); END IF;
    IF jsonb_typeof(keys) IS DISTINCT FROM 'array' OR keys='[]' THEN RAISE EXCEPTION 'exchange_incomplete_key'; END IF;
    FOR elem IN SELECT value FROM jsonb_array_elements(keys) LOOP
        raw:=a_exchange_parse_key(c,pc,elem,'local');
        k:=CASE WHEN make THEN a_exchange_key_id(pc.target_type_id,raw)
            ELSE a_exchange_lookup(ctx,c,pc.target_type_id,raw) END;
        IF k IS NOT NULL THEN ids:=array_append(ids,k); END IF;
    END LOOP;
    -- A batch is equivalent to recording (or removing) each key.
    -- Repeated references name one registration for this node.
    RETURN ARRAY(SELECT DISTINCT id FROM unnest(ids) id ORDER BY id);
END $$;

CREATE PROCEDURE a_exchange_register_many(c a_exchange_channel,pc a_exchange_plan_content,kids bigint[])
LANGUAGE plpgsql AS $$
DECLARE keys text;
BEGIN
    IF coalesce(cardinality(kids),0)=0 THEN RETURN; END IF;
    CALL a_exchange_queue_changed(c.plan_type_id,c.peer,pc.target_type_id,kids);
    SELECT string_agg(format('%I',x->>'column'),',' ORDER BY k) INTO keys
        FROM jsonb_array_elements(pc.key_columns) WITH ORDINALITY f(x,k);
    EXECUTE format('INSERT INTO %1$I.%2$I
        SELECT r.* FROM a_exchange_key a CROSS JOIN LATERAL jsonb_populate_record(NULL::%1$I.%2$I,
            jsonb_build_object(''node_ref$'',$1,''plan_type_id$'',$2,''channel_id$'',$3,
                ''change_id$'',gen_random_uuid(),''key_id$'',a.key_id)||
            (SELECT coalesce(jsonb_object_agg(x->>''column'',a.val->(x->>''id'')),''{}'')
                FROM jsonb_array_elements($4) x)) r
        WHERE a.key_id=ANY($5)
        ON CONFLICT (%3$s) DO UPDATE SET
            message_no$=NULL,change_id$=excluded.change_id$,channel_id$=excluded.channel_id$,key_id$=excluded.key_id$',
        current_schema(),pc.chngr_table_name,concat_ws(',',keys,'plan_type_id$,node_ref$'))
        USING c.peer,c.plan_type_id,c.channel_id,pc.key_columns,kids;
END $$;

-- One pass over the requested addresses and typed keys, before the first
-- pending-row lock. Full type/plan operations really inspect the entire
-- addressed range. A single registration owns only its queue entry.
CREATE PROCEDURE a_exchange_manual_locks(ctx a_ctx,b a_exchange_plan_binding,node_refs uuid[],
    target text,keys jsonb,action text) LANGUAGE plpgsql AS $$
DECLARE n uuid; c a_exchange_channel; pc a_exchange_plan_content; ranges bigint[];
    values_in jsonb[]; q bigint[]; d bigint[]; missing bigint[];
BEGIN
    CALL a_exchange_pin(b.plan_type_id,node_refs||b.this_node);
    FOR n IN SELECT DISTINCT u FROM unnest(node_refs) u ORDER BY 1 LOOP
        c:=a_exchange_channel_for(ctx,b.plan_table_name,n,action,NULL,true);
    END LOOP;
    SELECT array_agg(a_exchange_range(b.plan_type_id,u,t.target_type_id)) INTO ranges
        FROM a_exchange_plan_content t CROSS JOIN unnest(node_refs) u
        WHERE t.plan_type_id=b.plan_type_id AND (target IS NULL OR t.target_table_name=target);
    IF keys IS NULL THEN
        PERFORM a_tx_locks(ranges);
        PERFORM a_tx_check(ranges,true);
        RETURN;
    END IF;
    PERFORM a_tx_locks('{}',ranges);
    pc:=a_exchange_content(b.plan_type_id,target);
    CALL a_exchange_type_access(ctx,c,pc.target_type_id,'read');
    IF jsonb_typeof(keys)='object' THEN keys:=jsonb_build_array(keys); END IF;
    IF jsonb_typeof(keys)<>'array' OR keys='[]' THEN RAISE EXCEPTION 'exchange_incomplete_key'; END IF;
    SELECT array_agg(a_exchange_parse_key(c,pc,v,'local')) INTO values_in FROM jsonb_array_elements(keys) v;
    SELECT array_agg(a_exchange_data_key(pc.target_type_id,k)) INTO d FROM unnest(values_in) k;
    SELECT array_agg(a_exchange_queue_key(b.plan_type_id,u,pc.target_type_id,k)) INTO q
        FROM unnest(values_in) k CROSS JOIN unnest(node_refs) u;
    -- Registration owns a queue key. The data key may already belong to
    -- an import with no sender intent. The import observes any change of
    -- that decision, and never removes an unseen concurrent registration.
    PERFORM a_tx_locks(q,CASE WHEN action='erase' THEN d END);
    PERFORM a_tx_check(d||q);
    IF action<>'erase' THEN
        SELECT array_agg(a_exchange_identity_key(pc.target_type_id,k)) INTO missing FROM unnest(values_in) k
            WHERE NOT EXISTS(SELECT FROM a_exchange_key a WHERE a.target_type_id=pc.target_type_id AND a.val=k);
        IF missing IS NOT NULL THEN PERFORM a_tx_locks(missing); END IF;
    END IF;
END $$;

CREATE PROCEDURE a_exchange_manual(ctx a_ctx,p text,node_refs uuid[],target text,keys jsonb,
    erase boolean) LANGUAGE plpgsql AS $$
DECLARE b a_exchange_plan_binding; node uuid; c a_exchange_channel; pc a_exchange_plan_content;
    ids bigint[]; kid bigint; k a_exchange_key;
    action text:=CASE WHEN erase THEN 'erase' ELSE 'record' END;
BEGIN
    CALL a_exchange_barrier();
    b:=a_exchange_plan(p);
    IF node_refs IS NULL OR array_position(node_refs,NULL) IS NOT NULL
       OR array_ndims(node_refs)<>1 OR target IS NULL AND (keys IS NOT NULL OR cardinality(node_refs)<>1)
    THEN RAISE EXCEPTION 'exchange_registration_arguments'; END IF;
    IF target IS NOT NULL THEN PERFORM a_exchange_content(b.plan_type_id,target); END IF;
    IF cardinality(node_refs)=0 THEN RETURN; END IF;
    CALL a_exchange_manual_locks(ctx,b,node_refs,target,keys,action);
    FOR node IN SELECT DISTINCT u FROM unnest(node_refs) u ORDER BY u LOOP
        c:=a_exchange_channel_for(ctx,p,node,action,NULL,true);
        FOR pc IN SELECT * FROM a_exchange_plan_content WHERE plan_type_id=b.plan_type_id
            AND (target IS NULL OR target_table_name=target) ORDER BY target_type_id LOOP
            CALL a_exchange_type_access(ctx,c,pc.target_type_id,'read');
            IF keys IS NOT NULL THEN
                ids:=a_exchange_keys(ctx,c,pc,keys,NOT erase);
            ELSIF erase THEN
                EXECUTE format('SELECT array_agg(key_id$) FROM %I.%I WHERE plan_type_id$=$1 AND node_ref$=$2',
                    current_schema(),pc.chngr_table_name) INTO ids USING b.plan_type_id,node;
            ELSE
                SELECT array_agg(id) INTO ids FROM a_exchange_current_keys(pc) id;
            END IF;
            FOR kid IN SELECT DISTINCT i FROM unnest(ids) i WHERE i IS NOT NULL ORDER BY i LOOP
                SELECT * INTO STRICT k FROM a_exchange_key WHERE key_id=kid AND target_type_id=pc.target_type_id;
                PERFORM a_exchange_access(ctx,c,kid,true);
            END LOOP;
            IF erase THEN
                CALL a_exchange_queue_changed(c.plan_type_id,node,pc.target_type_id,ids);
                EXECUTE format('DELETE FROM %I.%I WHERE plan_type_id$=$1 AND node_ref$=$2
                    AND channel_id$ IS NOT DISTINCT FROM $3 AND key_id$=ANY($4)',
                    current_schema(),pc.chngr_table_name) USING c.plan_type_id,node,c.channel_id,ids;
            ELSE
                CALL a_exchange_register_many(c,pc,ids);
            END IF;
        END LOOP;
        INSERT INTO a_exchange_audit(actor,plan_type_id,peer,channel_id,operation,details)
            VALUES(ctx.current_user_ref,c.plan_type_id,node,c.channel_id,action,
                jsonb_build_object('target',target,'scope',CASE WHEN target IS NULL THEN 'plan'
                    WHEN keys IS NULL THEN 'type' ELSE 'keys' END));
    END LOOP;
END $$;

CREATE PROCEDURE a_exchange_record_changes(ctx a_ctx,p text,node_refs uuid[],target text DEFAULT NULL,
    keys jsonb DEFAULT NULL) LANGUAGE plpgsql AS $$
BEGIN
    CALL a_exchange_manual(ctx,p,node_refs,target,keys,false);
END $$;

CREATE FUNCTION a_exchange_is_change_recorded(ctx a_ctx,p text,node uuid,target text,key_data jsonb)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE c a_exchange_channel; pc a_exchange_plan_content; kid bigint; k jsonb; data_id bigint; present boolean;
BEGIN
    c:=a_exchange_channel_for(ctx,p,node,'record',NULL,true);
    SELECT p1.* INTO pc FROM a_exchange_plan_content p1 JOIN a_exchange_type t
        ON t.id=p1.target_type_id AND t.application AND t.name=p1.target_table_name
        WHERE p1.plan_type_id=c.plan_type_id AND p1.target_table_name=target;
    IF NOT FOUND THEN
        -- A previously participating type cannot be recorded in this
        -- plan. Validate the local key and privileges without
        -- consulting another plan, a data row, a key or the archive.
        SELECT t.id,h.descriptor->'types'->n.wire_name->>'content'
            INTO pc.target_type_id,pc.key_kind FROM a_exchange_plan_binding b
            JOIN a_exchange_contract h USING(plan_type_id,contract_id)
            JOIN a_exchange_name n ON n.plan_id=b.plan_type_id AND n.scope='type'
            JOIN a_exchange_type t ON t.id=n.local_id AND t.name=target AND t.application
            WHERE b.plan_type_id=c.plan_type_id AND h.descriptor->'types'->n.wire_name ? 'content';
        IF NOT FOUND THEN RAISE EXCEPTION 'exchange_type_not_in_plan'; END IF;
        CALL a_exchange_check_fields_access(ctx,c,pc.target_type_id,'read');
        PERFORM a_exchange_parse_key(c,pc,key_data,'local','probe');
        RETURN false;
    END IF;
    CALL a_exchange_type_access(ctx,c,pc.target_type_id,'read');
    k:=a_exchange_parse_key(c,pc,key_data,'local','probe');
    IF k IS NULL THEN RETURN false; END IF;
    data_id:=a_exchange_data_key(pc.target_type_id,k);
    PERFORM a_tx_lock(data_id,true);
    PERFORM a_tx_check(ARRAY[data_id,a_exchange_queue_key(c.plan_type_id,node,pc.target_type_id,k)]);
    kid:=a_exchange_lookup(ctx,c,pc.target_type_id,k);
    IF kid IS NULL THEN RETURN false; END IF;
    PERFORM a_exchange_access(ctx,c,kid,true);
    -- Read the committed queue without taking a pending-row lock. Two
    -- observations, and observation vs registration, are compatible.
    EXECUTE format('SELECT EXISTS(SELECT FROM %I.%I WHERE plan_type_id$=$1 AND node_ref$=$2 AND key_id$=$3)',
        current_schema(),pc.chngr_table_name) INTO present USING c.plan_type_id,node,kid;
    RETURN present;
END $$;

CREATE PROCEDURE a_exchange_delete_change_records(ctx a_ctx,p text,node_refs uuid[],target text DEFAULT NULL,
    keys jsonb DEFAULT NULL,up_to_message_no bigint DEFAULT NULL) LANGUAGE plpgsql AS $$
DECLARE c a_exchange_channel; x a_exchange_context; removed bigint; receipt boolean:=false;
BEGIN
    IF up_to_message_no IS NULL THEN
        CALL a_exchange_manual(ctx,p,node_refs,target,keys,true);
        RETURN;
    END IF;
    IF cardinality(node_refs) IS DISTINCT FROM 1 OR node_refs[1] IS NULL OR target IS NOT NULL
        OR keys IS NOT NULL THEN RAISE EXCEPTION 'exchange_registration_arguments'; END IF;
    SELECT * INTO x FROM a_exchange_context WHERE pid=pg_backend_pid() AND xid=pg_current_xact_id();
    IF FOUND THEN
        IF x.auth IS DISTINCT FROM to_jsonb(ctx) THEN RAISE EXCEPTION 'exchange_access_denied'; END IF;
        receipt:=(x.phase IN ('reading','prepared','applied') AND node_refs[1]=x.peer
            AND x.plan_type_id=(a_exchange_plan(p)).plan_type_id AND up_to_message_no=(x.header->>'received_no')::bigint) IS TRUE;
    END IF;
    IF receipt THEN
        c:=a_exchange_channel_for(ctx,p,x.peer,'ack',x.channel_id);
    ELSE
        -- An explicit local removal also works during a reader or
        -- writer. It uses normal erase rights and the local 32-bit
        -- argument. Only the authenticated receipt has ack authority.
        c:=a_exchange_channel_for(ctx,p,node_refs[1],'erase',NULL,true);
        up_to_message_no:=up_to_message_no & 4294967295::bigint;
    END IF;
    CALL a_exchange_remove_number(ctx,c,up_to_message_no,receipt,removed);
    IF receipt THEN
        UPDATE a_exchange_context SET summary=coalesce(summary,'{}')||jsonb_build_object(
            'removed',coalesce((summary->>'removed')::bigint,0)+removed)
            WHERE pid=x.pid AND xid=x.xid;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS a_exchange_selection (
    pid integer NOT NULL DEFAULT pg_backend_pid(), xid xid8 NOT NULL DEFAULT pg_current_xact_id(),
    key_id bigint NOT NULL, target_type_id text NOT NULL, change_id uuid NOT NULL,
    initial_number bigint, dependency_order smallint NOT NULL, generation bigint,
    witness jsonb, part_no integer NOT NULL,
    PRIMARY KEY(pid,xid,part_no,key_id), UNIQUE(pid,xid,change_id)
);
-- Only transient, transaction-owned staging rows use this key. No file,
-- registration or application row is rewritten when updating an installation.
DO $stage$
BEGIN
    IF NOT EXISTS(SELECT FROM pg_attribute WHERE attrelid='a_exchange_selection'::regclass
            AND attname='part_no' AND NOT attisdropped) THEN
        IF EXISTS(SELECT FROM a_exchange_selection) THEN RAISE EXCEPTION 'exchange_incomplete_operation'; END IF;
        ALTER TABLE a_exchange_selection ADD COLUMN part_no integer NOT NULL,
            DROP CONSTRAINT a_exchange_selection_pkey, ADD PRIMARY KEY(pid,xid,part_no,key_id);
    END IF;
END $stage$;

CREATE FUNCTION a_exchange_phase(required text DEFAULT NULL) RETURNS a_exchange_context LANGUAGE plpgsql AS $$
DECLARE x a_exchange_context;
BEGIN
    SELECT * INTO x FROM a_exchange_context WHERE pid=pg_backend_pid() AND xid=pg_current_xact_id();
    IF NOT FOUND OR required IS NOT NULL AND x.phase IS DISTINCT FROM required THEN
        RAISE EXCEPTION 'exchange_invalid_phase';
    END IF;
    IF x.sentinel IS DISTINCT FROM currval('a_exchange_denial') THEN RAISE EXCEPTION 'exchange_forbidden_continuation'; END IF;
    RETURN x;
END $$;

CREATE PROCEDURE a_exchange_start(ctx a_ctx,op text) LANGUAGE plpgsql AS $$
DECLARE x a_exchange_context;
BEGIN
    IF ctx.real_user_ref IS DISTINCT FROM ctx.current_user_ref OR ctx.current_user_ref IS NULL
        OR ctx.site IS NULL OR ctx.current_user_ref IS DISTINCT FROM a_current_user_ref()
        OR ctx.real_user_ref IS DISTINCT FROM a_real_user_ref()
    THEN RAISE EXCEPTION 'exchange_access_denied'; END IF;
    SELECT * INTO x FROM a_exchange_context WHERE pid=pg_backend_pid() AND xid=pg_current_xact_id();
    IF NOT FOUND THEN
        IF ctx.proc='custom_trigger' OR EXISTS(SELECT FROM a_exchange_scope WHERE pid=pg_backend_pid()
            AND xid=pg_current_xact_id()) THEN RAISE EXCEPTION 'exchange_entry_required'; END IF;
        INSERT INTO a_exchange_context(actor,site,operation,phase,auth,sentinel)
            VALUES(ctx.current_user_ref,ctx.site,op,'ready',to_jsonb(ctx),nextval('a_exchange_denial'));
    ELSE
        x:=a_exchange_phase('ready');
        IF (x.actor,x.site,x.operation) IS DISTINCT FROM (ctx.current_user_ref::uuid,ctx.site::uuid,op)
            THEN RAISE EXCEPTION 'exchange_invalid_phase'; END IF;
    END IF;
END $$;

CREATE PROCEDURE a_exchange_finish(cancelled boolean DEFAULT false) LANGUAGE plpgsql AS $$
DECLARE x a_exchange_context:=a_exchange_phase();
BEGIN
    IF EXISTS(SELECT FROM a_exchange_scope WHERE pid=x.pid AND xid=x.xid)
    THEN RAISE EXCEPTION 'exchange_incomplete_operation'; END IF;
    DELETE FROM a_exchange_work WHERE pid=x.pid AND xid=x.xid;
    DELETE FROM a_exchange_selection WHERE pid=x.pid AND xid=x.xid;
    IF x.linked AND NOT cancelled THEN
        UPDATE a_exchange_context SET phase='finished',active_key=NULL WHERE pid=x.pid AND xid=x.xid;
    ELSE
        DELETE FROM a_exchange_context WHERE pid=x.pid AND xid=x.xid;
        IF x.linked THEN
            -- Cancel the reader/writer, not the admitted call or its transaction.
            -- A linked caller still owes the verified result for this request.
            INSERT INTO a_exchange_context(actor,site,operation,proc_name,raw_value,auth,phase,sentinel,linked)
                VALUES(x.actor,x.site,x.operation,x.proc_name,x.raw_value,x.auth,'ready',x.sentinel,true);
        END IF;
    END IF;
END $$;

-- Validate the syntax before resolving the dictionary. Retain the order
-- of values within each type for the actual SelectChanges call.
CREATE FUNCTION a_exchange_filter_syntax(in_filter jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE item jsonb; name text; result jsonb:='{}'; keys jsonb; by_key boolean;
BEGIN
    IF in_filter IS NULL THEN RETURN NULL; END IF;
    IF jsonb_typeof(in_filter)<>'array' THEN RAISE EXCEPTION 'exchange_filter'; END IF;
    FOR item IN SELECT value FROM jsonb_array_elements(in_filter) LOOP
        name:=item->>'type';
        IF jsonb_typeof(item->'type') IS DISTINCT FROM 'string' OR name='' OR
           item-ARRAY['type','keys']<>'{}' THEN RAISE EXCEPTION 'exchange_filter'; END IF;
        -- One SelectChanges takes a list of metadata objects or a list
        -- of data values. Combine repeated entries by OR. Keep every
        -- key for validation and for replaying the original request.
        IF by_key IS NOT NULL AND by_key<>(item ? 'keys') THEN RAISE EXCEPTION 'exchange_filter'; END IF;
        by_key:=item ? 'keys';
        keys:=NULL;
        IF by_key THEN
            IF jsonb_typeof(item->'keys')<>'array' OR item->'keys'='[]' THEN RAISE EXCEPTION 'exchange_filter'; END IF;
            IF EXISTS(SELECT FROM jsonb_array_elements(item->'keys') k WHERE jsonb_typeof(k)<>'object')
                THEN RAISE EXCEPTION 'exchange_filter'; END IF;
            keys:=coalesce(result->name,'[]')||(item->'keys');
        END IF;
        result:=result||jsonb_build_object(name,keys);
    END LOOP;
    RETURN result;
END $$;

-- Caller order is not a safe acquisition order for first identities,
-- in particular against a manual key list.
-- Resolve the typed values first, without allocating ids or reading rows.
CREATE FUNCTION a_exchange_filter_values(ctx a_ctx,c a_exchange_channel,original jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE pc a_exchange_plan_content; item record; answer jsonb:='{}'; vals jsonb; by_ref boolean;
BEGIN
    -- An empty filter array selects every pending registration.
    IF original IS NULL OR original='{}' THEN RETURN NULL; END IF;
    FOR item IN SELECT * FROM jsonb_each(original) ORDER BY key COLLATE "C" LOOP
        pc:=a_exchange_content(c.plan_type_id,item.key);
        CALL a_exchange_type_access(ctx,c,pc.target_type_id,'read');
        vals:=NULL;
        IF item.value<>'null' THEN
            -- A filter may contain references of different types, or
            -- different record sets. Combining the two takes two calls.
            IF by_ref IS NOT NULL AND by_ref<>(pc.key_kind='ref') THEN RAISE EXCEPTION 'exchange_filter'; END IF;
            by_ref:=pc.key_kind='ref';
            WITH decoded AS MATERIALIZED (
                SELECT a_exchange_parse_key(c,pc,v,'local','select') AS k,pos
                FROM jsonb_array_elements(item.value) WITH ORDINALITY t(v,pos)
            )
            -- No recorder or a typed empty reference matches nothing.
            -- An empty independent-set condition alone selects this type.
            -- Alongside conditions it adds no term. Where the plan
            -- declares no main fields, {} is itself the complete key.
            SELECT CASE WHEN bool_and(k IS NULL) THEN '[]'::jsonb
                    ELSE jsonb_agg(k ORDER BY first_pos) FILTER (WHERE k IS NOT NULL AND
                        (pc.key_kind<>'info_key' OR pc.key_columns='[]' OR k<>'{}')) END INTO vals
                FROM (SELECT k,min(pos) AS first_pos FROM decoded GROUP BY k) distinct_keys;
        END IF;
        answer:=answer||jsonb_build_object(pc.target_type_id,vals);
    END LOOP;
    RETURN answer;
END $$;

-- Called after taking data and queue locks. Create missing identities in
-- type/lock order, then check access in the original bound key order.
CREATE FUNCTION a_exchange_filter(ctx a_ctx,c a_exchange_channel,typed_filter jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE item record; answer jsonb:='{}'; ids bigint[]; missing bigint[]; kid bigint; raw_key jsonb;
BEGIN
    IF typed_filter IS NULL THEN RETURN NULL; END IF;
    FOR item IN SELECT * FROM jsonb_each(typed_filter) ORDER BY key LOOP
        ids:=NULL;
        IF item.value<>'null' THEN
            ids:='{}';
            SELECT array_agg(a_exchange_identity_key(item.key,k)) INTO missing
                FROM jsonb_array_elements(item.value) k WHERE NOT EXISTS(
                    SELECT FROM a_exchange_key a WHERE a.target_type_id=item.key AND a.val=k);
            IF missing IS NOT NULL THEN PERFORM a_tx_locks(missing); END IF;
            FOR raw_key IN SELECT value FROM jsonb_array_elements(item.value) LOOP
                kid:=a_exchange_key_id(item.key,raw_key);
                PERFORM a_exchange_access(ctx,c,kid,true);
                ids:=array_append(ids,kid);
            END LOOP;
        END IF;
        answer:=answer||jsonb_build_object(item.key,ids);
    END LOOP;
    RETURN answer;
END $$;

CREATE PROCEDURE a_exchange_begin_write(IN ctx a_ctx,IN p text,IN peer uuid,IN expected_channel_id uuid,
    IN export_id uuid,OUT header jsonb) LANGUAGE plpgsql AS $$
DECLARE c a_exchange_channel; b a_exchange_plan_binding;
BEGIN
    PERFORM a_exchange_uuid(expected_channel_id::text);
    PERFORM a_exchange_uuid(export_id::text);
    CALL a_exchange_start(ctx,'export');
    c:=a_exchange_channel_for(ctx,p,peer,'export',expected_channel_id);
    b:=a_exchange_plan(p);
    IF EXISTS (SELECT FROM a_exchange_packet m WHERE m.channel_id=c.channel_id AND m.outgoing
        AND m.export_id=a_exchange_begin_write.export_id) THEN RAISE EXCEPTION 'exchange_export_exists'; END IF;
    IF c.sent>=9999999999 THEN RAISE EXCEPTION 'exchange_number_exhausted'; END IF;
    header:=jsonb_build_object('exchange_plan',a_exchange_name_for(c.plan_type_id,'type',c.plan_type_id),
        'from',c.local_code,'to',c.remote_code,'channel_id',c.channel_id,'contract_id',c.contract_id,
        'message_no',c.sent+1,'received_no',c.received);
    UPDATE a_exchange_context SET phase='writing',plan_type_id=c.plan_type_id,peer=c.peer,channel_id=c.channel_id,
        export_id=a_exchange_begin_write.export_id,header=a_exchange_begin_write.header,number=c.sent+1,dictionary=b.dictionary
        WHERE pid=pg_backend_pid() AND xid=pg_current_xact_id();
END $$;

CREATE PROCEDURE a_exchange_cancel_write(p text,peer uuid) LANGUAGE plpgsql AS $$
DECLARE x a_exchange_context:=a_exchange_phase();
BEGIN
    IF x.phase NOT IN ('writing','selected') OR x.peer IS DISTINCT FROM peer OR
        x.plan_type_id IS DISTINCT FROM (a_exchange_plan(p)).plan_type_id
    THEN RAISE EXCEPTION 'exchange_invalid_phase'; END IF;
    CALL a_exchange_finish(true);
END $$;

-- Use one scalar dimension per requested partial key as a necessary
-- condition. The published queue has these typed columns already. The
-- full JSON predicate still decides each match, including intersections.
CREATE FUNCTION a_exchange_queue_predicate(pc a_exchange_plan_content,parts jsonb,names text[])
RETURNS text LANGUAGE sql STABLE AS $$
    WITH columns AS MATERIALIZED (
        SELECT x->>'id' AS id,x->>'column' AS col,
            coalesce(nullif(t.typbasetype,0),t.oid)::regtype AS base,ord
        FROM jsonb_array_elements(pc.key_columns) WITH ORDINALITY f(x,ord)
        JOIN pg_attribute a ON a.attrelid=to_regclass(format('%I.%I',current_schema(),pc.chngr_table_name))
            AND a.attname=x->>'column' AND NOT a.attisdropped
        JOIN pg_type t ON t.oid=a.atttypid
    ), pivots AS (
        SELECT p.id,p.col,p.base,count(*) AS n,min(s.pos)-1 AS pos
        FROM jsonb_array_elements(parts) WITH ORDINALITY s(v,pos)
        LEFT JOIN LATERAL (
            SELECT * FROM columns f WHERE jsonb_typeof(s.v->f.id) IN ('number','string','boolean')
                AND f.base IN ('text'::regtype,'varchar'::regtype,'numeric'::regtype,'uuid'::regtype,
                               'boolean'::regtype,'timestamp'::regtype,'integer'::regtype)
            ORDER BY f.ord LIMIT 1
        ) p ON true
        WHERE NOT s.v ?& names
        GROUP BY p.id,p.col,p.base
    )
    -- Exact keys are supplied separately, whether present or absent.
    -- If a partial key has no scalar pivot, keep the full queue scan.
    -- Bind filter values through $4. Only metadata and ordinals enter SQL.
    SELECT CASE WHEN bool_and(id IS NOT NULL) THEN
        string_agg(CASE WHEN n=1 THEN
            format('q.%I=($4->%s->>%L)::%s',col,pos,id,base)
        ELSE
            format('q.%I=ANY(ARRAY(SELECT (r.v->>%L)::%s FROM requested r WHERE NOT r.v ?& $5 AND r.v ? %L))',
                col,id,base,id)
        END,' OR ' ORDER BY id) FILTER (WHERE id IS NOT NULL)
    ELSE 'true' END
    FROM pivots
$$;

-- A partial record-set condition can match several registrations.
-- Expand only against this queue. Keep exact keys for access checks
-- even when absent. Delivery order is determined after locking.
CREATE FUNCTION a_exchange_match_filters(c a_exchange_channel,pc a_exchange_plan_content,
    parts jsonb,names text[]) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE found_keys jsonb;
BEGIN
    EXECUTE format('WITH requested AS MATERIALIZED (SELECT v FROM jsonb_array_elements($4) v),
        matches AS (
            SELECT k.val
            FROM %I.%I q JOIN a_exchange_key k ON k.key_id=q.key_id$
            WHERE q.plan_type_id$=$1 AND q.node_ref$=$2 AND q.channel_id$ IS NOT DISTINCT FROM $3
                AND (%s) AND EXISTS (SELECT FROM requested r WHERE k.val @> r.v)
            UNION
            SELECT v FROM requested WHERE v ?& $5
        )
        SELECT coalesce(jsonb_agg(val ORDER BY val),''[]'') FROM matches',
        current_schema(),pc.chngr_table_name,a_exchange_queue_predicate(pc,parts,names))
        INTO found_keys USING c.plan_type_id,c.peer,c.channel_id,parts,names;
    RETURN found_keys;
END $$;

-- Build a candidate list from this filter alone. A writer that wins
-- before the locks are acquired may change or remove a candidate. The
-- subsequent query reads its current registration and data under lock.
CREATE PROCEDURE a_exchange_select_keys(IN c a_exchange_channel,INOUT selected jsonb,OUT ids bigint[])
LANGUAGE plpgsql AS $$
DECLARE pc a_exchange_plan_content; part jsonb; wanted bigint[]; found_ids bigint[];
    ranges bigint[]; checked bigint[]:='{}'; data_ids bigint[]; q bigint[];
    whole boolean; names text[];
BEGIN
    ids:='{}';
    SELECT array_agg(a_exchange_range(c.plan_type_id,c.peer,target_type_id)) INTO ranges
        FROM a_exchange_plan_content WHERE plan_type_id=c.plan_type_id;
    PERFORM a_tx_locks('{}',ranges);
    FOR pc IN SELECT * FROM a_exchange_plan_content WHERE plan_type_id=c.plan_type_id ORDER BY target_type_id LOOP
        part:=selected->pc.target_type_id;
        whole:=selected IS NULL OR coalesce(part='null',false);
        wanted:=NULL;
        IF jsonb_typeof(part)='array' THEN
            IF pc.key_kind='info_key' THEN
                names:=ARRAY(SELECT f->>'id' FROM jsonb_array_elements(pc.key_columns) f);
                IF EXISTS(SELECT FROM jsonb_array_elements(part) v WHERE NOT v ?& names) THEN
                    -- Match partial record-set filters only against this
                    -- recipient's queue. Never allocate a partial identity.
                    checked:=array_append(checked,a_exchange_range(c.plan_type_id,c.peer,pc.target_type_id));
                    part:=a_exchange_match_filters(c,pc,part,names);
                    selected:=jsonb_set(selected,ARRAY[pc.target_type_id],part);
                END IF;
            END IF;
            SELECT array_agg(k.key_id) INTO wanted FROM jsonb_array_elements(part) v
                JOIN a_exchange_key k ON k.target_type_id=pc.target_type_id AND k.val=v;
        END IF;
        IF NOT whole AND part IS NULL THEN CONTINUE; END IF;
        EXECUTE format('SELECT array_agg(key_id$) FROM %I.%I WHERE plan_type_id$=$1 AND node_ref$=$2
            AND channel_id$ IS NOT DISTINCT FROM $3 AND ($4 OR key_id$=ANY($5))',current_schema(),pc.chngr_table_name)
            INTO found_ids USING c.plan_type_id,c.peer,c.channel_id,whole,wanted;
        ids:=ids||found_ids;
        IF whole THEN
            checked:=array_append(checked,a_exchange_range(c.plan_type_id,c.peer,pc.target_type_id));
        ELSIF part IS NOT NULL THEN
            PERFORM a_tx_check(ARRAY(SELECT a_exchange_queue_key(c.plan_type_id,c.peer,pc.target_type_id,v)
                FROM jsonb_array_elements(part) v));
        END IF;
    END LOOP;
    -- Include explicitly named keys even when the current queue is empty.
    -- Resolving a filter discloses both current and historical scopes.
    WITH guarded AS (
        SELECT k.target_type_id,k.val FROM a_exchange_key k WHERE k.key_id=ANY(ids)
        UNION ALL SELECT f.key,v FROM jsonb_each(selected) f
            CROSS JOIN LATERAL jsonb_array_elements(nullif(f.value,'null'::jsonb)) v
    )
    SELECT array_agg(a_exchange_data_key(k.target_type_id,k.val)) INTO data_ids FROM guarded k;
    PERFORM a_tx_locks('{}',data_ids);
    PERFORM a_tx_check(data_ids);
    SELECT array_agg(a_exchange_queue_key(c.plan_type_id,c.peer,k.target_type_id,k.val)) INTO q
        FROM a_exchange_key k WHERE k.key_id=ANY(ids);
    PERFORM a_tx_locks(q);
    PERFORM a_tx_check(q);
    PERFORM a_tx_check(checked,true);
END $$;

-- Only published server code passes a qualified callback. The packet and
-- entry point never select routines, roles, actions or permissions.
CREATE FUNCTION a_exchange_decision(ctx a_ctx,p text,c a_exchange_channel,n bigint,direction text,
    source_role text,kid bigint,item jsonb,proposed jsonb,local_rows jsonb,handler regprocedure,
    registration jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE proc_name name; event jsonb; decision jsonb; k a_exchange_key; target text;
BEGIN
    IF handler IS NULL THEN RETURN '{"action":"auto"}'; END IF;
    SELECT proname INTO proc_name FROM pg_proc
        WHERE oid=handler AND pronamespace=current_schema()::regnamespace AND prokind='f'
          AND NOT proretset AND NOT prosecdef AND prorettype='jsonb'::regtype AND pronargs=2
          AND proargtypes[0]='a_ctx'::regtype AND proargtypes[1]='jsonb'::regtype
          AND NOT has_function_privilege('r1_runtime',handler,'execute');
    IF proc_name IS NULL THEN RAISE EXCEPTION 'exchange_invalid_handler'; END IF;
    SELECT * INTO STRICT k FROM a_exchange_key WHERE key_id=kid;
    SELECT target_table_name INTO STRICT target FROM a_exchange_plan_content
        WHERE plan_type_id=c.plan_type_id AND target_type_id=k.target_type_id;
    event:=jsonb_build_object('plan',p,'node',c.peer,'number',n,'direction',direction,'source_role',source_role,
        'target',target,'key',k.val,'kind',item->>'kind','item',item,'data',proposed,'local',local_rows,
        'registration',CASE WHEN direction='send' THEN a_exchange_pending(c.plan_type_id,c.peer,kid)
                            ELSE registration END);
    EXECUTE format('SELECT %I.%I($1,$2)',current_schema(),proc_name) INTO decision USING ctx,event;
    IF jsonb_typeof(decision) IS DISTINCT FROM 'object'
        OR decision-ARRAY['action','send_back']<>'{}'
        OR decision ? 'action' AND (jsonb_typeof(decision->'action')<>'string'
            OR decision->>'action' NOT IN ('auto','ignore','refuse',
                CASE direction WHEN 'send' THEN 'delete' ELSE 'accept' END))
        OR decision ? 'send_back' AND (direction<>'receive' OR jsonb_typeof(decision->'send_back')<>'boolean')
    THEN RAISE EXCEPTION 'exchange_invalid_decision'; END IF;
    IF decision->>'action'='refuse' THEN RAISE EXCEPTION 'exchange_item_refused'; END IF;
    RETURN '{"action":"auto"}'::jsonb||decision;
END $$;

-- A low-level writer may have selected several times with different
-- filters. Recheck all their scopes, including empty selections.
CREATE FUNCTION a_exchange_filter_scopes(filters jsonb) RETURNS TABLE(key text,value jsonb)
LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT f.* FROM jsonb_array_elements(CASE WHEN jsonb_typeof(filters)='array' THEN filters
        ELSE jsonb_build_array(filters) END) u(scope)
        CROSS JOIN LATERAL jsonb_each(nullif(scope,'null'::jsonb)) f WHERE f.key<>'$source'
$$;

CREATE PROCEDURE a_exchange_check_filter(ctx a_ctx,c a_exchange_channel,filters jsonb)
LANGUAGE plpgsql AS $$
DECLARE v record; kid bigint;
BEGIN
    FOR v IN SELECT * FROM a_exchange_filter_scopes(filters) LOOP
        CALL a_exchange_type_access(ctx,c,v.key,'read');
        IF jsonb_typeof(v.value)='array' THEN
            FOR kid IN SELECT value::bigint FROM jsonb_array_elements_text(v.value) LOOP
                PERFORM a_exchange_access(ctx,c,kid,true);
            END LOOP;
        END IF;
    END LOOP;
END $$;

-- The file always belongs to its actual receiver. A separately selected
-- queue is an additional authorization scope, even for an empty part.
-- Keep the original ordinal. Reuse the single disclosure scan below.
CREATE FUNCTION a_exchange_check_sources(ctx a_ctx,p text,filters jsonb)
RETURNS a_exchange_channel[] LANGUAGE plpgsql STRICT AS $$
DECLARE src a_exchange_channel; sources a_exchange_channel[]; part record;
BEGIN
    FOR part IN SELECT scope,idx FROM jsonb_array_elements(CASE WHEN jsonb_typeof(filters)='array'
        THEN filters ELSE jsonb_build_array(filters) END) WITH ORDINALITY t(scope,idx)
        WHERE scope ? '$source' LOOP
        src:=a_exchange_channel_for(ctx,p,(part.scope->>'$source')::uuid,'export',NULL,true);
        CALL a_exchange_check_filter(ctx,src,part.scope);
        sources[part.idx]:=src;
    END LOOP;
    RETURN sources;
END $$;

-- Bind each part before resolving its names. The transport recognizes
-- the same set of keys in a different order, including archived requests
-- made before a rename. Canonicalize here only, never for delivery.
CREATE FUNCTION a_exchange_selection_request(original jsonb,src uuid,stamp bigint,dest uuid,n bigint)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN src=dest AND stamp=n THEN f
        ELSE jsonb_build_object('$source',src,'$number',stamp,'$filter',f) END
    FROM (
        SELECT coalesce(jsonb_object_agg(t,CASE WHEN vals='null' THEN vals ELSE
            (SELECT jsonb_agg(k ORDER BY k) FROM jsonb_array_elements(vals) v(k)) END),original) AS f
        FROM jsonb_each(original) a(t,vals)
    ) request
$$;

-- Only trusted code supplies this list. The wire request and the file do
-- not contain queue selectors. Each plain array inherits the writer's
-- node and number. A server may supply both explicitly instead.
CREATE FUNCTION a_exchange_file_parts(filters jsonb,peer uuid,n bigint)
RETURNS TABLE(src uuid,stamp bigint,part jsonb) LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE spec jsonb;
BEGIN
    IF jsonb_typeof(filters) IS DISTINCT FROM 'array' OR jsonb_typeof(filters->0) IS DISTINCT FROM 'array'
        AND NOT coalesce(filters->0 ? 'source',false) THEN
        RETURN QUERY SELECT peer,n,filters;
        RETURN;
    END IF;
    FOR spec IN SELECT value FROM jsonb_array_elements(filters) LOOP
        IF jsonb_typeof(spec)='array' THEN
            src:=peer; stamp:=n; part:=spec;
        ELSIF a_exchange_shape(spec,ARRAY['source','number','filter']) THEN
            src:=a_exchange_uuid(spec->>'source');
            IF jsonb_typeof(spec->'number')<>'number' OR spec->>'number' !~ '^[0-9]+$' THEN
                RAISE EXCEPTION 'exchange_invalid_number';
            END IF;
            stamp:=(spec->>'number')::bigint;
            IF stamp<>n THEN stamp:=stamp & 4294967295::bigint; END IF;
            part:=nullif(spec->'filter','null');
        ELSE
            RAISE EXCEPTION 'exchange_filter';
        END IF;
        RETURN NEXT;
    END LOOP;
END $$;

-- File database reference order for unfiltered entries. The UUID's
-- clock sequence and node precede high, middle and low time fields.
CREATE FUNCTION a_exchange_ref_order(id text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT substr(id,20)||substr(id,15,4)||substr(id,10,4)||left(id,8)
$$;

-- Local selection and a writer share the queue operation. Each call
-- owns its staging rows. Only a writer appends them to a file.
CREATE PROCEDURE a_exchange_collect_changes(IN p text,IN peer uuid,IN n bigint,OUT items jsonb,
    IN in_filter jsonb,IN expected_dictionary uuid,IN handler regprocedure,IN local_only boolean)
LANGUAGE plpgsql AS $$
DECLARE x a_exchange_context:=a_exchange_phase(); ctx a_ctx:=jsonb_populate_record(NULL::a_ctx,x.auth);
    c a_exchange_channel; original jsonb; typed_filter jsonb; selected jsonb; pc a_exchange_plan_content; keys bigint[];
    all_keys boolean; part jsonb; v record; witness_data jsonb; proposal jsonb; chosen bigint[]; numbered bigint;
    local_rows jsonb; action text; batch_index integer:=1; scopes jsonb; destination a_exchange_channel;
    delivered jsonb[]:='{}';
BEGIN
    IF n IS NULL OR n<0 THEN RAISE EXCEPTION 'exchange_invalid_number'; END IF;
    IF local_only THEN
        c:=a_exchange_channel_for(ctx,p,peer,'export',NULL,true);
        destination:=c;
        SELECT coalesce(min(part_no) FILTER (WHERE part_no<0),0)-1 INTO batch_index
            FROM a_exchange_selection WHERE pid=x.pid AND xid=x.xid;
    ELSE
        IF x.phase NOT IN ('writing','selected') OR x.plan_type_id IS DISTINCT FROM (a_exchange_plan(p)).plan_type_id THEN
            RAISE EXCEPTION 'exchange_invalid_phase';
        END IF;
        destination:=a_exchange_channel_for(ctx,p,x.peer,'export',x.channel_id);
        IF peer=x.peer THEN c:=destination;
        ELSE c:=a_exchange_channel_for(ctx,p,peer,'export',NULL,true);
        END IF;
        IF in_filter IS NOT NULL AND x.dictionary IS DISTINCT FROM expected_dictionary THEN
            RAISE EXCEPTION 'exchange_dictionary_changed';
        END IF;
    END IF;
    -- A file counter is a transport identity. Explicit local method
    -- arguments can differ from that counter, including zero.
    IF local_only OR n<>x.number THEN n:=n & 4294967295::bigint; END IF;
    original:=a_exchange_filter_syntax(in_filter);
    typed_filter:=a_exchange_filter_values(ctx,c,original);
    CALL a_exchange_select_keys(c,typed_filter,chosen);
    selected:=a_exchange_filter(ctx,c,typed_filter);
    IF NOT local_only THEN
        scopes:=selected;
        IF peer<>x.peer THEN
            -- Explicit server selection from another recipient's queue.
            -- Both addresses authorize the disclosure, including on replay.
            CALL a_exchange_check_filter(ctx,destination,selected);
            scopes:=coalesce(selected,'{}')||jsonb_build_object('$source',peer);
        END IF;
        original:=a_exchange_selection_request(original,peer,n,x.peer,x.number);
        IF x.phase='selected' THEN
            original:=CASE WHEN jsonb_typeof(x.original_filter)='array' THEN x.original_filter
                ELSE jsonb_build_array(x.original_filter) END||jsonb_build_array(original);
            scopes:=CASE WHEN jsonb_typeof(x.selected_filter)='array' THEN x.selected_filter
                ELSE jsonb_build_array(x.selected_filter) END||jsonb_build_array(scopes);
            -- Count empty and skipped selections too. The index identifies
            -- the authorization scope for each part of an archived file.
            batch_index:=jsonb_array_length(scopes);
        END IF;
        UPDATE a_exchange_context SET original_filter=original,selected_filter=scopes
            WHERE pid=x.pid AND xid=x.xid;
    END IF;
    FOR pc IN SELECT * FROM a_exchange_plan_content WHERE plan_type_id=c.plan_type_id ORDER BY target_type_id LOOP
        part:=selected->pc.target_type_id;
        all_keys:=selected IS NULL OR coalesce(part='null',false);
        keys:=CASE WHEN all_keys THEN chosen WHEN jsonb_typeof(part)='array' THEN
            ARRAY(SELECT value::bigint FROM jsonb_array_elements_text(part) WHERE value::bigint=ANY(chosen)) END;
        EXECUTE format('INSERT INTO a_exchange_selection(key_id,target_type_id,change_id,initial_number,dependency_order,generation,part_no)
            SELECT q.key_id$,k.target_type_id,CASE WHEN $6<>1 AND EXISTS(SELECT FROM a_exchange_selection s
                    WHERE s.pid=pg_backend_pid() AND s.xid=pg_current_xact_id() AND s.change_id=q.change_id$)
                THEN gen_random_uuid() ELSE q.change_id$ END,q.message_no$,$4,k.generation,$6 FROM %I.%I q
            JOIN a_exchange_key k ON k.key_id=q.key_id$ WHERE plan_type_id$=$1 AND node_ref$=$2
                AND channel_id$ IS NOT DISTINCT FROM $3 AND key_id$=ANY($5) ORDER BY key_id$',current_schema(),pc.chngr_table_name)
            USING c.plan_type_id,c.peer,c.channel_id,pc.dependency_order,keys,batch_index;
    END LOOP;
    FOR pc IN SELECT * FROM a_exchange_plan_content WHERE plan_type_id=c.plan_type_id ORDER BY target_type_id LOOP
        SELECT array_agg(key_id) INTO keys FROM a_exchange_selection
            WHERE pid=x.pid AND xid=x.xid AND part_no=batch_index AND target_type_id=pc.target_type_id AND initial_number IS NULL;
        IF keys IS NULL THEN CONTINUE; END IF;
        CALL a_exchange_queue_changed(c.plan_type_id,c.peer,pc.target_type_id,keys);
        -- Probe the unique change id and check both its part and key. The
        -- transient selection has no useful row count for a join estimate.
        EXECUTE format('UPDATE %I.%I q SET message_no$=$4
            WHERE q.plan_type_id$=$1 AND q.node_ref$=$2 AND q.channel_id$ IS NOT DISTINCT FROM $3 AND q.message_no$ IS NULL
            AND q.key_id$=ANY($6) AND (SELECT s.initial_number IS NULL FROM a_exchange_selection s
                WHERE s.pid=pg_backend_pid() AND s.xid=$5 AND s.part_no=$7 AND s.key_id=q.key_id$ AND s.change_id=q.change_id$)',
            current_schema(),pc.chngr_table_name) USING c.plan_type_id,c.peer,c.channel_id,n,x.xid,keys,batch_index;
        GET DIAGNOSTICS numbered = ROW_COUNT;
        IF numbered<>cardinality(keys) THEN RAISE EXCEPTION 'exchange_revision_changed'; END IF;
    END LOOP;
    -- Selection assigns the first number even to data skipped by OnSend.
    -- Lock acquisition has finished. A single pass determines callback
    -- and file order, including deletions. Separate calls keep their order.
    -- Plans of characteristic types precede catalogs and documents.
    -- Members of each class and all register sets follow plan order.
    -- An explicit list orders references and single-field set keys.
    -- Composite set conditions select a subset in queue order, even
    -- when every field of every condition was specified.
    FOR v IN
        WITH requested AS (
            SELECT r.key AS type_id,a.id::bigint AS kid,a.pos
            FROM jsonb_each(selected) r CROSS JOIN LATERAL
                jsonb_array_elements_text(nullif(r.value,'null')) WITH ORDINALITY a(id,pos)
        )
        SELECT s.key_id,s.change_id,t.target_typ
        FROM a_exchange_selection s JOIN a_exchange_plan_content t USING(target_type_id)
            JOIN a_exchange_key k ON k.key_id=s.key_id
            LEFT JOIN requested r ON r.type_id=s.target_type_id AND r.kid=s.key_id
        WHERE s.pid=x.pid AND s.xid=x.xid AND s.part_no=batch_index AND t.plan_type_id=c.plan_type_id
        ORDER BY least(s.dependency_order,50),t.content_position,
            CASE WHEN t.key_kind<>'info_key' OR jsonb_array_length(t.key_columns)=1 THEN r.pos END,
            coalesce(s.initial_number,n),
            a_exchange_ref_order(coalesce(k.val->>'-1',k.val->>'-14')) COLLATE "C",k.val
    LOOP
        witness_data:=a_exchange_access(ctx,destination,v.key_id,true);
        IF peer<>destination.peer THEN
            PERFORM a_exchange_access(ctx,c,v.key_id,true);
        END IF;
        proposal:=a_exchange_state(destination,v.key_id)||jsonb_build_object('change_id',v.change_id);
        IF handler IS NOT NULL THEN
            local_rows:=a_exchange_access(ctx,destination,v.key_id,false);
            action:=a_exchange_decision(ctx,p,destination,CASE WHEN local_only THEN n ELSE x.number END,
                'send',NULL,v.key_id,proposal,local_rows,local_rows,handler)->>'action';
            IF action='ignore' THEN
                DELETE FROM a_exchange_selection WHERE pid=x.pid AND xid=x.xid AND part_no=batch_index AND key_id=v.key_id;
                CONTINUE;
            ELSIF action='delete' THEN
                IF proposal->>'kind'='object' AND v.target_typ<>'md_settings' THEN
                    -- Only an ordinary reference can identify a deletion.
                    IF jsonb_typeof(proposal->'ref') IS DISTINCT FROM 'string' THEN
                        RAISE EXCEPTION 'exchange_protected_deletion';
                    END IF;
                    proposal:=(proposal-'data')||'{"kind":"deletion"}';
                ELSIF proposal ? 'rows' THEN
                    proposal:=proposal||'{"rows":[]}';
                END IF;
            END IF;
        END IF;
        delivered:=array_append(delivered,proposal);
        IF NOT local_only THEN
            UPDATE a_exchange_selection SET witness=witness_data
                WHERE pid=x.pid AND xid=x.xid AND part_no=batch_index AND key_id=v.key_id;
        END IF;
    END LOOP;
    items:=to_jsonb(delivered);
    IF local_only THEN
        DELETE FROM a_exchange_selection WHERE pid=x.pid AND xid=x.xid AND part_no=batch_index;
    ELSE
        UPDATE a_exchange_context SET phase='selected',items=coalesce(x.items,'[]')||a_exchange_collect_changes.items
            WHERE pid=x.pid AND xid=x.xid;
    END IF;
END $$;

CREATE PROCEDURE a_exchange_select_changes(IN p text,IN peer uuid,IN n bigint,OUT items jsonb,
    IN in_filter jsonb DEFAULT NULL,IN expected_dictionary uuid DEFAULT NULL,IN handler regprocedure DEFAULT NULL)
LANGUAGE plpgsql AS $$
BEGIN
    CALL a_exchange_collect_changes(p,peer,n,items,in_filter,expected_dictionary,handler,false);
END $$;

-- SelectChanges can also run without a writer or a remote installation.
-- Its caller supplies a registration number, never a sent counter.
CREATE PROCEDURE a_exchange_select_changes(IN ctx a_ctx,IN p text,IN peer uuid,IN n bigint,OUT items jsonb,
    IN in_filter jsonb DEFAULT NULL,IN handler regprocedure DEFAULT NULL) LANGUAGE plpgsql AS $$
DECLARE own boolean; x a_exchange_context;
BEGIN
    SELECT * INTO x FROM a_exchange_context WHERE pid=pg_backend_pid() AND xid=pg_current_xact_id();
    own:=NOT FOUND;
    IF own THEN
        CALL a_exchange_start(ctx,'export');
        UPDATE a_exchange_context SET phase='selecting' WHERE pid=pg_backend_pid() AND xid=pg_current_xact_id();
    ELSIF x.auth IS DISTINCT FROM to_jsonb(ctx) THEN
        RAISE EXCEPTION 'exchange_access_denied';
    END IF;
    CALL a_exchange_collect_changes(p,peer,n,items,in_filter,NULL,handler,true);
    IF own THEN CALL a_exchange_finish(); END IF;
END $$;

CREATE FUNCTION a_exchange_wire(header jsonb,items jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_build_object('protocol','typeser-exchange/2','header',header,'items',items)::text
$$;

CREATE PROCEDURE a_exchange_end_write(p text,peer uuid,n bigint,wire_text text) LANGUAGE plpgsql AS $$
DECLARE x a_exchange_context:=a_exchange_phase(); ctx a_ctx:=jsonb_populate_record(NULL::a_ctx,x.auth);
    c a_exchange_channel; v record; sources a_exchange_channel[];
BEGIN
    IF x.phase='writing' THEN x.items:='[]'; END IF;
    IF x.phase NOT IN ('writing','selected') OR (x.plan_type_id,x.peer,x.number,wire_text) IS DISTINCT FROM
       ((a_exchange_plan(p)).plan_type_id,peer,n,a_exchange_wire(x.header,x.items))
    THEN RAISE EXCEPTION 'exchange_invalid_phase'; END IF;
    c:=a_exchange_channel_for(ctx,p,peer,'export',x.channel_id);
    IF c.sent+1<>n OR c.received<>(x.header->>'received_no')::bigint THEN RAISE EXCEPTION 'exchange_invalid_phase'; END IF;
    sources:=a_exchange_check_sources(ctx,p,x.selected_filter);
    FOR v IN SELECT * FROM a_exchange_selection WHERE pid=x.pid AND xid=x.xid AND part_no>0 ORDER BY target_type_id,key_id LOOP
        PERFORM a_exchange_access(ctx,c,v.key_id,true,v.witness);
        IF (sources[v.part_no]).peer IS NOT NULL THEN
            PERFORM a_exchange_access(ctx,sources[v.part_no],v.key_id,true,v.witness);
        END IF;
    END LOOP;
    INSERT INTO a_exchange_packet(channel_id,outgoing,number,ack,export_id,actor,site,original_filter,
        selected_filter,dictionary,contract_id,body)
    VALUES(c.channel_id,true,n,c.received,x.export_id,x.actor,x.site,x.original_filter,x.selected_filter,
        x.dictionary,c.contract_id,wire_text);
    INSERT INTO a_exchange_fingerprint VALUES(c.channel_id,true,n,a_exchange_digest(wire_text::jsonb));
    INSERT INTO a_exchange_disclosure(channel_id,number,key_id,generation,scope,part_no)
        SELECT c.channel_id,n,key_id,generation,witness,part_no FROM a_exchange_selection WHERE pid=x.pid AND xid=x.xid AND part_no>0;
    CALL a_exchange_touch_node(c.plan_type_id,peer,n,c.received);
    UPDATE a_exchange_channel SET sent=n WHERE channel_id=c.channel_id;
    IF x.linked THEN
        UPDATE a_exchange_context SET summary=to_jsonb(wire_text) WHERE pid=x.pid AND xid=x.xid;
    END IF;
    CALL a_exchange_finish();
END $$;

CREATE PROCEDURE a_exchange_export_message(IN ctx a_ctx,INOUT result a_result,IN p text,IN peer uuid,
    IN expected_channel_id uuid,IN export_id uuid,OUT message_text text,IN in_filter jsonb DEFAULT NULL,
    IN retry_no bigint DEFAULT 0,IN expected_dictionary uuid DEFAULT NULL,IN handler regprocedure DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE c a_exchange_channel; header jsonb; items jsonb; saved a_exchange_packet; v record; sources a_exchange_channel[];
    original jsonb; n bigint; request jsonb; archive_keys bigint[];
    part record; uses_dictionary boolean;
BEGIN
    IF result.failed IS TRUE THEN RAISE EXCEPTION 'exchange_request_refused'; END IF;
    PERFORM a_exchange_uuid(expected_channel_id::text);
    IF retry_no IS NULL OR retry_no NOT BETWEEN 0 AND 9999999999 OR retry_no>0 AND in_filter IS NOT NULL THEN
        RAISE EXCEPTION 'exchange_invalid_number'; END IF;
    IF retry_no=0 OR export_id IS NOT NULL THEN PERFORM a_exchange_uuid(export_id::text); END IF;
    CALL a_exchange_start(ctx,'export');
    c:=a_exchange_channel_for(ctx,p,peer,'export',expected_channel_id,false,true);
    request:=(a_exchange_phase('ready')).raw_value;
    -- The filter is a server-side choice. The raw request still binds
    -- the address, channel, export ID and retrieval number, never the filter.
    IF request IS NOT NULL AND (
        (request->>'node_code$',(request->>'expected_channel_id$')::uuid,
            nullif(request->>'export_id$','00000000-0000-0000-0000-000000000000')::uuid,
            coalesce((request->>'retry_message_no$')::bigint,0))
            IS DISTINCT FROM (c.remote_code,expected_channel_id,export_id,retry_no)) THEN
        RAISE EXCEPTION 'exchange_invalid_parameters'; END IF;
    SELECT * INTO saved FROM a_exchange_packet m WHERE m.channel_id=c.channel_id AND m.outgoing AND
        (retry_no>0 AND m.number=retry_no OR retry_no=0 AND m.export_id=a_exchange_export_message.export_id);
    IF FOUND THEN
        IF (saved.actor,saved.site,saved.contract_id) IS DISTINCT FROM
            (ctx.current_user_ref::uuid,ctx.site::uuid,c.contract_id)
            OR export_id IS NOT NULL AND saved.export_id<>export_id THEN RAISE EXCEPTION 'exchange_export_mismatch'; END IF;
        IF retry_no=0 THEN
            SELECT jsonb_agg(a_exchange_selection_request(a_exchange_filter_syntax(u.part),u.src,u.stamp,peer,saved.number)
                    ORDER BY u.idx),bool_or(u.part IS NOT NULL) INTO original,uses_dictionary
                FROM a_exchange_file_parts(in_filter,peer,saved.number) WITH ORDINALITY u(src,stamp,part,idx);
            IF jsonb_array_length(original)=1 THEN original:=nullif(original->0,'null'); END IF;
            IF original IS DISTINCT FROM saved.original_filter OR
                uses_dictionary AND saved.dictionary IS DISTINCT FROM expected_dictionary THEN
                RAISE EXCEPTION 'exchange_export_mismatch';
            END IF;
        END IF;
        -- The archived bytes are immutable, but returning them still
        -- discloses data. Pin the rows whose current RLS and historical
        -- scopes are checked, including explicit filter ids.
        WITH refs AS (
            SELECT key_id FROM a_exchange_archive_scope(c.channel_id,saved.number,saved.number)
            UNION SELECT id::bigint FROM a_exchange_filter_scopes(saved.selected_filter) f
                CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(f.value)='array'
                    THEN f.value ELSE '[]'::jsonb END) id
        )
        SELECT array_agg(a_exchange_data_key(k.target_type_id,k.val)) INTO archive_keys FROM refs JOIN a_exchange_key k USING(key_id);
        PERFORM a_tx_locks('{}',archive_keys);
        PERFORM a_tx_check(archive_keys);
        CALL a_exchange_check_filter(ctx,c,saved.selected_filter);
        sources:=a_exchange_check_sources(ctx,p,saved.selected_filter);
        IF saved.accepted OR saved.body IS NULL THEN RAISE EXCEPTION 'export_released'; END IF;
        IF jsonb_array_length(saved.body::jsonb->'items') IS DISTINCT FROM
            (SELECT count(*) FROM a_exchange_archive_scope(c.channel_id,saved.number,saved.number))
        THEN RAISE EXCEPTION 'exchange_archive_scope_missing'; END IF;
        FOR v IN SELECT * FROM a_exchange_archive_scope(c.channel_id,saved.number,saved.number) LOOP
            PERFORM a_exchange_access(ctx,c,v.key_id,true,v.scope);
            IF (sources[v.part_no]).peer IS NOT NULL THEN
                PERFORM a_exchange_access(ctx,sources[v.part_no],v.key_id,true,v.scope);
            END IF;
        END LOOP;
        message_text:=saved.body;
        UPDATE a_exchange_context SET summary=to_jsonb(message_text) WHERE pid=pg_backend_pid()
            AND xid=pg_current_xact_id() AND linked;
        CALL a_exchange_finish();
        RETURN;
    END IF;
    IF retry_no>0 THEN RAISE EXCEPTION 'exchange_no_archive'; END IF;
    CALL a_exchange_begin_write(ctx,p,peer,expected_channel_id,export_id,header);
    n:=(header->>'message_no')::bigint;
    FOR part IN SELECT * FROM a_exchange_file_parts(in_filter,peer,n) LOOP
        CALL a_exchange_select_changes(p,part.src,part.stamp,items,part.part,expected_dictionary,handler);
    END LOOP;
    items:=(a_exchange_phase('selected')).items;
    message_text:=a_exchange_wire(header,items);
    CALL a_exchange_end_write(p,peer,n,message_text);
END $$;

-- The original item and its typed local values are separate. Only
-- identities actually received can be staged in this transaction.
CREATE TABLE IF NOT EXISTS a_exchange_work (
    pid integer NOT NULL DEFAULT pg_backend_pid(), xid xid8 NOT NULL DEFAULT pg_current_xact_id(),
    key_id bigint NOT NULL, target_type_id text NOT NULL, tag text NOT NULL,
    change_id uuid, item jsonb, previous jsonb NOT NULL, proposed jsonb NOT NULL,
    document uuid, outcome text, item_no integer NOT NULL, read_tid tid,
    PRIMARY KEY(pid,xid,key_id,item_no), UNIQUE(pid,xid,change_id)
);
-- Only transient, transaction-owned staging rows use this key. No file,
-- registration or application row is rewritten when updating an installation.
DO $stage$
BEGIN
    IF NOT EXISTS(SELECT FROM pg_attribute WHERE attrelid='a_exchange_work'::regclass
            AND attname='item_no' AND NOT attisdropped) THEN
        IF EXISTS(SELECT FROM a_exchange_work) THEN RAISE EXCEPTION 'exchange_incomplete_operation'; END IF;
        ALTER TABLE a_exchange_work ADD COLUMN item_no integer NOT NULL,
            DROP CONSTRAINT a_exchange_work_pkey, ADD PRIMARY KEY(pid,xid,key_id,item_no);
    END IF;
    IF NOT EXISTS(SELECT FROM pg_attribute WHERE attrelid='a_exchange_work'::regclass
            AND attname='read_tid' AND NOT attisdropped) THEN
        ALTER TABLE a_exchange_work ADD COLUMN read_tid tid;
    END IF;
END $stage$;

-- The read instance belongs to one callback and one transaction. Its
-- physical row identifier detects delete + reinsert with version$ reset.
-- Neither the version nor the tuple identifier comes from the packet.
CREATE FUNCTION a_exchange_object_read(target text) RETURNS TABLE(snapshot jsonb, read_tid tid)
LANGUAGE sql AS $$
    SELECT w.previous,w.read_tid FROM a_exchange_work w
    WHERE w.pid=pg_backend_pid() AND w.xid=pg_current_xact_id() AND w.key_id=(SELECT a_exchange_top_key())
        AND w.target_type_id=target AND w.tag='object' AND w.outcome='applied'
    ORDER BY w.item_no DESC LIMIT 1
$$;

-- Pending work cannot span a publication. The legacy staging table has
-- an additional required column which is no longer used by the reader.
DO $upgrade$
BEGIN
    IF EXISTS(SELECT FROM pg_attribute WHERE attrelid='a_exchange_work'::regclass AND attname='generation' AND attnotnull)
    THEN ALTER TABLE a_exchange_work ALTER COLUMN generation DROP NOT NULL; END IF;
END $upgrade$;
ALTER TABLE a_exchange_work ADD COLUMN IF NOT EXISTS send_back boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS decision jsonb;

-- Identify the registrations whose FIRST number falls within a receipt.
-- A change made since the export has no number and survives the receipt.
CREATE FUNCTION a_exchange_numbered(c a_exchange_channel,n bigint) RETURNS bigint[] LANGUAGE plpgsql AS $$
DECLARE pc a_exchange_plan_content; result bigint[]:='{}'; ids bigint[];
BEGIN
    IF n IS NULL THEN RETURN result; END IF;
    PERFORM a_tx_locks('{}',ARRAY(SELECT a_exchange_range(c.plan_type_id,c.peer,target_type_id)
        FROM a_exchange_plan_content WHERE plan_type_id=c.plan_type_id));
    FOR pc IN SELECT * FROM a_exchange_plan_content WHERE plan_type_id=c.plan_type_id ORDER BY target_type_id LOOP
        EXECUTE format('SELECT array_agg(key_id$) FROM %I.%I WHERE plan_type_id$=$1 AND node_ref$=$2
            AND channel_id$ IS NOT DISTINCT FROM $3 AND message_no$ IS NOT NULL AND message_no$<=$4',
            current_schema(),pc.chngr_table_name) INTO ids USING c.plan_type_id,c.peer,c.channel_id,n;
        result:=result||ids;
    END LOOP;
    RETURN result;
END $$;

CREATE PROCEDURE a_exchange_remove_number(IN ctx a_ctx,IN c a_exchange_channel,IN n bigint,IN receipt boolean,OUT removed bigint)
LANGUAGE plpgsql AS $$
DECLARE t record; affected bigint; ids bigint[]:=a_exchange_numbered(c,n); kid bigint; d bigint[]; q bigint[];
BEGIN
    removed:=0;
    IF cardinality(ids)=0 THEN RETURN; END IF;
    SELECT array_agg(a_exchange_queue_key(c.plan_type_id,c.peer,target_type_id,val)),
            array_agg(a_exchange_data_key(target_type_id,val)) INTO q,d FROM a_exchange_key WHERE key_id=ANY(ids);
    PERFORM a_tx_locks(q,d);
    PERFORM a_tx_check(q||d);
    IF NOT receipt THEN
        FOREACH kid IN ARRAY ids LOOP
            PERFORM a_exchange_access(ctx,c,kid,true);
        END LOOP;
    END IF;
    FOR t IN SELECT pc.target_type_id,pc.chngr_table_name,array_agg(k.key_id) kids FROM a_exchange_key k
        JOIN a_exchange_plan_content pc USING(target_type_id) WHERE pc.plan_type_id=c.plan_type_id AND k.key_id=ANY(ids)
        GROUP BY 1,2 ORDER BY 1 LOOP
        CALL a_exchange_queue_changed(c.plan_type_id,c.peer,t.target_type_id,t.kids);
        EXECUTE format('DELETE FROM %I.%I WHERE plan_type_id$=$1 AND node_ref$=$2 AND channel_id$ IS NOT DISTINCT FROM $3
            AND message_no$ IS NOT NULL AND message_no$<=$4 AND key_id$=ANY($5)',current_schema(),t.chngr_table_name)
            USING c.plan_type_id,c.peer,c.channel_id,n,t.kids;
        GET DIAGNOSTICS affected=ROW_COUNT;
        removed:=removed+affected;
    END LOOP;
END $$;

-- A trusted reader may narrow the accepted numbers for one operation.
-- This does not grant access to an Any channel without the Any right.
CREATE PROCEDURE a_exchange_check_read_mode(ctx a_ctx,c a_exchange_channel,policy text,effective text)
LANGUAGE plpgsql AS $$
BEGIN
    IF c.number_mode IS DISTINCT FROM policy OR (CASE policy
        WHEN 'any' THEN effective IN ('any','greater','next')
        WHEN 'greater' THEN effective IN ('greater','next')
        WHEN 'next' THEN effective='next'
        END) IS NOT TRUE
    THEN RAISE EXCEPTION 'exchange_mode_denied'; END IF;
    IF policy='any' THEN CALL a_exchange_require(ctx,c.plan_type_id,c.peer,'any'); END IF;
END $$;

CREATE PROCEDURE a_exchange_begin_read(IN ctx a_ctx,IN p text,IN header jsonb,
    OUT session jsonb,IN allowed_mode text DEFAULT NULL,IN read_mode text DEFAULT NULL) LANGUAGE plpgsql AS $$
DECLARE c a_exchange_channel; sender uuid; n bigint; ack bigint; x a_exchange_context; effective text;
BEGIN
    CALL a_exchange_start(ctx,'import');
    CALL a_exchange_barrier();
    IF NOT a_exchange_shape(header,ARRAY['exchange_plan','from','to','channel_id','contract_id','message_no','received_no'])
        OR EXISTS(SELECT FROM jsonb_each(header) WHERE key NOT IN ('message_no','received_no')
            AND (jsonb_typeof(value)<>'string' OR btrim(value#>>'{}')=''))
        OR header->>'from'=header->>'to' THEN RAISE EXCEPTION 'exchange_invalid_header'; END IF;
    SELECT node_ref INTO sender FROM a_exchange_peer
        WHERE plan_type_id=(a_exchange_plan(p)).plan_type_id AND address=header->>'from';
    IF sender IS NULL OR sender=a_exchange_this_node(p) THEN RAISE EXCEPTION 'exchange_address_mismatch'; END IF;
    c:=a_exchange_channel_for(ctx,p,sender,'import',a_exchange_uuid(header->>'channel_id'));
    IF (header->>'exchange_plan',header->>'from',header->>'to',header->>'contract_id') IS DISTINCT FROM
        (a_exchange_name_for(c.plan_type_id,'type',c.plan_type_id),c.remote_code,c.local_code,c.contract_id)
    THEN RAISE EXCEPTION 'exchange_address_mismatch'; END IF;
    x:=a_exchange_phase('ready');
    IF x.linked AND (x.raw_value->>'allowed_mode$') IS DISTINCT FROM allowed_mode
    THEN RAISE EXCEPTION 'exchange_invalid_parameters'; END IF;
    IF allowed_mode IS NOT NULL AND allowed_mode<>c.number_mode THEN RAISE EXCEPTION 'exchange_mode_denied'; END IF;
    effective:=coalesce(read_mode,c.number_mode);
    CALL a_exchange_check_read_mode(ctx,c,c.number_mode,effective);
    n:=a_exchange_number(header->'message_no');
    ack:=a_exchange_number(header->'received_no',true);
    IF ack>0 THEN CALL a_exchange_require(ctx,c.plan_type_id,c.peer,'ack'); END IF;
    IF n<=c.received AND effective<>'any' THEN RAISE EXCEPTION 'exchange_old_number'; END IF;
    IF effective='next' AND n<>c.received+1 THEN RAISE EXCEPTION 'exchange_number_gap:%',c.received+1; END IF;
    UPDATE a_exchange_context SET phase='reading',plan_type_id=c.plan_type_id,peer=c.peer,channel_id=c.channel_id,
        header=a_exchange_begin_read.header,number=n,allowed_mode=c.number_mode,read_mode=effective,summary='{"removed":0}'
        WHERE pid=pg_backend_pid() AND xid=pg_current_xact_id();
    session:=jsonb_build_object('sender',c.peer,'number',n,'ack',ack);
END $$;

CREATE PROCEDURE a_exchange_cancel_read(p text,sender uuid) LANGUAGE plpgsql AS $$
DECLARE x a_exchange_context:=a_exchange_phase();
BEGIN
    IF x.operation<>'import' OR x.phase NOT IN ('reading','prepared','applied')
        OR x.plan_type_id IS DISTINCT FROM (a_exchange_plan(p)).plan_type_id OR x.peer IS DISTINCT FROM sender
    THEN RAISE EXCEPTION 'exchange_invalid_phase'; END IF;
    CALL a_exchange_finish(true);
END $$;

CREATE PROCEDURE a_exchange_decode_item(ctx a_ctx,c a_exchange_channel,proposal jsonb,OUT decoded jsonb)
LANGUAGE plpgsql AS $$
DECLARE
    tag_name text:=proposal->>'kind'; rev uuid; content a_exchange_plan_content; target text;
    fields jsonb; k jsonb; local_row jsonb; local_rows jsonb:='[]'; row_item jsonb;
    position_no bigint:=0; doc uuid; per text;
BEGIN
    IF jsonb_typeof(proposal) IS DISTINCT FROM 'object' OR NOT proposal ?& ARRAY['kind','type','change_id']
        OR jsonb_typeof(proposal->'type')<>'string' THEN RAISE EXCEPTION 'exchange_invalid_item'; END IF;
    rev:=a_exchange_uuid(proposal->>'change_id');
    SELECT local_id INTO target FROM a_exchange_name
        WHERE plan_id=c.plan_type_id AND scope='type' AND wire_name=proposal->>'type';
    SELECT * INTO content FROM a_exchange_plan_content WHERE plan_type_id=c.plan_type_id AND target_type_id=target;
    IF NOT FOUND THEN RAISE EXCEPTION 'exchange_out_of_plan'; END IF;
    CALL a_exchange_type_access(ctx,c,target,'read');
    fields:=proposal-ARRAY['kind','type','change_id'];
    IF content.key_kind='ref' AND tag_name IN ('object','deletion') THEN
        IF tag_name='object' THEN
            local_row:=a_exchange_row(c,target,fields->'data','decode');
            fields:=fields-'data';
        ELSIF jsonb_typeof(fields->'ref') IS DISTINCT FROM 'string' THEN
            RAISE EXCEPTION 'exchange_protected_deletion';
        END IF;
        k:=a_exchange_parse_key(c,content,fields,'decode');
        IF tag_name='object' THEN
            local_rows:=jsonb_build_array(local_row||jsonb_build_object('ref$',k->'-1'));
        END IF;
    ELSIF (content.key_kind='info_key' AND tag_name='info_register_set' OR
            content.key_kind='recorder' AND tag_name='recorder_register_set')
        AND jsonb_typeof(fields->'rows')='array' THEN
        k:=a_exchange_parse_key(c,content,fields-'rows','decode');
        IF content.key_kind='recorder' THEN
            doc:=(k->>'-14')::uuid;
        END IF;
        SELECT register_periodicity INTO STRICT per FROM a_type_map WHERE id=target;
        FOR row_item IN SELECT value FROM jsonb_array_elements(fields->'rows') LOOP
            local_row:=a_exchange_row(c,target,row_item,'decode');
            -- Plan locks using the same periods as the register writers.
            -- The replacement guard checks the stored period against
            -- the set filter on Write, after the configuration's decision.
            IF per IN ('second','day','month','quarter','year') THEN
                local_row:=jsonb_set(local_row,'{period$}',to_jsonb(date_trunc(per,(local_row->>'period$')::timestamp)));
            END IF;
            -- Keep the received sequence. Group membership and duplicates
            -- concern the final set, after BeforeWrite. Only movement rows
            -- have an explicit line number in the file format.
            IF content.key_kind='recorder' THEN
                IF (local_row->>'rn$')::bigint IS NULL OR (local_row->>'rn$')::bigint<=position_no THEN
                    RAISE EXCEPTION 'exchange_row_order'; END IF;
                position_no:=(local_row->>'rn$')::bigint;
            END IF;
            local_rows:=local_rows||jsonb_build_array(local_row);
        END LOOP;
    ELSE RAISE EXCEPTION 'exchange_invalid_item';
    END IF;

    decoded:=jsonb_build_object('type',target,'key',k,'rows',local_rows,'doc',doc,'wire',proposal);
END $$;

-- Decode the complete packet first. An item contains no trusted key id.
-- Lock the actual items and, if requested, the keys covered by the
-- receipt. Recorder references are values, not additional participants.
CREATE PROCEDURE a_exchange_lock_incoming(c a_exchange_channel,decoded jsonb[],ack bigint)
LANGUAGE plpgsql AS $$
DECLARE parts jsonb[]; targets text[]; d bigint[]; paths bigint[]; acked bigint[]; old_data bigint[];
    q bigint[]; present bigint[]; affected bigint[]; ids bigint[]; missing bigint[]; pc record;
BEGIN
    WITH expanded AS (SELECT v->>'type' AS t,v->'key' AS k FROM unnest(decoded) v)
    SELECT array_agg(jsonb_build_object('type',t,'key',k)),array_agg(DISTINCT t),
           array_agg(a_exchange_data_key(t,k)),
           array_agg(a_hierarchy_key((k->>'-1')::uuid)) FILTER(WHERE k ? '-1'
               AND t IN (SELECT owner_id FROM a_type_field_map WHERE field_id='-6'))
        INTO parts,targets,d,paths FROM expanded;
    IF targets IS NOT NULL THEN CALL a_exchange_targets(targets); END IF;
    acked:=a_exchange_numbered(c,ack);
    IF cardinality(acked)>0 THEN
        SELECT array_agg(a_exchange_data_key(k.target_type_id,k.val)) INTO old_data
            FROM a_exchange_key k WHERE k.key_id=ANY(acked);
    ELSIF parts IS NULL THEN RETURN; END IF;
    SELECT array_agg(key_id) INTO ids FROM unnest(decoded) item
        CROSS JOIN LATERAL unnest(a_info_master_keys(item->>'type',item->'rows')) key_id
        WHERE item->'wire'->>'kind'='info_register_set';
    PERFORM a_tx_locks(d||paths,old_data||ids);
    PERFORM a_tx_check(d||old_data);
    SELECT array_agg(a_exchange_queue_key(r.plan_type_id,r.node_ref,p->>'type',p->'key'))
        INTO q FROM unnest(parts) p JOIN a_exchange_plan_content t ON t.target_type_id=p->>'type'
            JOIN a_exchange_peer r USING(plan_type_id) WHERE r.state<>'retired' AND r.node_ref<>c.peer;
    -- Do not reserve a previously empty slot for the sender merely because
    -- an item arrived. Existing registrations and explicitly requested
    -- receipts must be locked before the decision.
    SELECT array_agg(k.key_id) INTO ids FROM unnest(parts) p JOIN a_exchange_key k
        ON k.target_type_id=p->>'type' AND k.val=p->'key';
    affected:=acked;
    FOR pc IN SELECT * FROM a_exchange_plan_content WHERE plan_type_id=c.plan_type_id
        AND target_type_id=ANY(targets) ORDER BY target_type_id LOOP
        EXECUTE format('SELECT array_agg(key_id$) FROM %I.%I WHERE plan_type_id$=$1 AND node_ref$=$2
            AND key_id$=ANY($3)',current_schema(),pc.chngr_table_name)
            INTO present USING c.plan_type_id,c.peer,ids;
        affected:=affected||present;
    END LOOP;
    q:=q||ARRAY(SELECT a_exchange_queue_key(c.plan_type_id,c.peer,k.target_type_id,k.val)
        FROM a_exchange_key k WHERE k.key_id=ANY(affected));
    PERFORM a_tx_locks(q);
    PERFORM a_tx_check(q||ARRAY(SELECT a_exchange_queue_key(c.plan_type_id,c.peer,p->>'type',p->'key')
        FROM unnest(parts) p));
    SELECT array_agg(a_exchange_identity_key(p->>'type',p->'key')) INTO missing FROM unnest(parts) p
        WHERE NOT EXISTS(SELECT FROM a_exchange_key k WHERE k.target_type_id=p->>'type' AND k.val=p->'key');
    IF missing IS NOT NULL THEN PERFORM a_tx_locks(missing); END IF;
END $$;

CREATE PROCEDURE a_exchange_stage_item(ctx a_ctx,c a_exchange_channel,decoded jsonb,seq integer)
LANGUAGE plpgsql AS $$
DECLARE proposal jsonb:=decoded->'wire'; target text:=decoded->>'type'; k jsonb:=decoded->'key';
    tag_name text:=proposal->>'kind'; rev uuid:=(proposal->>'change_id')::uuid;
    local_rows jsonb:=decoded->'rows'; prior jsonb; kid bigint; doc uuid:=(decoded->>'doc')::uuid;
BEGIN
    kid:=a_exchange_key_id(target,k);
    IF EXISTS(SELECT FROM a_exchange_work w WHERE w.pid=pg_backend_pid() AND w.xid=pg_current_xact_id()
        AND (w.change_id=rev OR w.key_id=kid AND
            w.item-ARRAY['kind','data','rows','change_id']<>proposal-ARRAY['kind','data','rows','change_id']))
        THEN RAISE EXCEPTION 'exchange_duplicate_key'; END IF;
    prior:=a_exchange_access(ctx,c,kid,false);
    IF EXISTS(SELECT FROM a_type_map WHERE id=target AND typ='md_settings') THEN
        IF prior='[]' THEN RAISE EXCEPTION 'exchange_settings_missing'; END IF;
        local_rows:=jsonb_set(local_rows,'{0,description$}',prior->0->'description$');
    END IF;
    INSERT INTO a_exchange_work(key_id,target_type_id,tag,change_id,item,previous,proposed,document,item_no)
        VALUES(kid,target,tag_name,rev,proposal,prior,local_rows,doc,seq);
END $$;

-- Protect the exact data units and logical register keys being written.
CREATE PROCEDURE a_exchange_protect() LANGUAGE plpgsql AS $$
DECLARE x a_exchange_context:=a_exchange_phase('reading'); logical_ids bigint[];
BEGIN
    -- Share the definition lock used by the normal assignment writer,
    -- including writers of registers outside the exchange composition.
    PERFORM pg_advisory_xact_lock(hashtextextended(current_schema()||':'||(k.val->>'-1'),0))
        FROM a_exchange_work w JOIN a_exchange_key k USING(key_id)
        JOIN a_type_map t ON t.id=k.target_type_id AND t.typ='md_characteristic_type_plan'
        WHERE w.pid=x.pid AND w.xid=x.xid AND w.outcome IS NULL ORDER BY k.val->>'-1';
    SELECT array_agg(DISTINCT a_tx_key(38,'logical:'||w.target_type_id,a_exchange_logical_key(t.id,v)))
        INTO logical_ids FROM a_exchange_work w
            JOIN a_type_map t ON t.id=w.target_type_id
            CROSS JOIN LATERAL jsonb_array_elements(w.previous||w.proposed) v
        WHERE w.pid=x.pid AND w.xid=x.xid AND t.typ='md_info_register' AND t.register_periodicity<>'recorder_position';
    IF logical_ids IS NOT NULL THEN
        PERFORM a_tx_locks(logical_ids);
        PERFORM a_tx_check(logical_ids);
    END IF;
END $$;

-- Read the current state at the point at which the configuration receives
-- this item. A handler on an earlier item can legitimately have changed it.
CREATE FUNCTION a_exchange_decide(ctx a_ctx,p text,c a_exchange_channel,n bigint,w a_exchange_work,
    handler regprocedure,source_role text) RETURNS a_exchange_work LANGUAGE plpgsql AS $$
DECLARE choice jsonb; chosen text; slot bigint; tab text;
BEGIN
    w.previous:=a_exchange_access(ctx,c,w.key_id,false);
    w.decision:=a_exchange_pending(c.plan_type_id,c.peer,w.key_id);
    IF w.decision IS NOT NULL THEN
        SELECT a_exchange_queue_key(c.plan_type_id,c.peer,w.target_type_id,val)
            INTO STRICT slot FROM a_exchange_key WHERE key_id=w.key_id;
        PERFORM a_tx_lock(slot);
        PERFORM a_tx_check(ARRAY[slot]);
        w.decision:=a_exchange_pending(c.plan_type_id,c.peer,w.key_id);
    END IF;
    IF w.tag='object' AND w.previous<>'[]' THEN
        SELECT target_table_name INTO STRICT tab FROM a_exchange_plan_content
            WHERE plan_type_id=c.plan_type_id AND target_type_id=w.target_type_id;
        EXECUTE format('SELECT ctid FROM %I.%I WHERE "ref$"=$1',current_schema(),tab)
            INTO STRICT w.read_tid USING (w.previous->0->>'ref$')::uuid;
    END IF;
    choice:=a_exchange_decision(ctx,p,c,n,'receive',source_role,w.key_id,w.item,w.proposed,w.previous,handler,w.decision);
    chosen:=choice->>'action';
    w.send_back:=coalesce((choice->>'send_back')::boolean,false);
    IF chosen='auto' THEN
        chosen:=CASE WHEN source_role='slave' AND w.decision IS NOT NULL AND w.tag<>'deletion'
            THEN 'ignore' ELSE 'accept' END;
    END IF;
    IF w.send_back THEN
        CALL a_exchange_require(ctx,c.plan_type_id,c.peer,'send_back');
        CALL a_exchange_require(ctx,c.plan_type_id,c.peer,'record');
    END IF;
    IF chosen='accept' THEN
        -- A deletion addresses the reference as it stands at Write. A
        -- record set also replaces current rows. The callback may have
        -- changed them. Recheck visibility and rights on those rows.
        IF handler IS NOT NULL AND w.tag<>'object' THEN
            w.previous:=a_exchange_access(ctx,c,w.key_id,false);
        END IF;
        CALL a_exchange_write_access(ctx,c,w.key_id,w.previous,w.proposed);
        w.outcome:=CASE WHEN w.tag='deletion' AND w.previous='[]' THEN 'deleted_noop'
            WHEN w.tag='deletion' THEN 'deleted' ELSE 'applied' END;
    ELSE
        w.outcome:='ignore';
    END IF;
    UPDATE a_exchange_work AS t SET outcome=w.outcome,send_back=w.send_back,previous=w.previous,decision=w.decision,read_tid=w.read_tid
        WHERE (t.pid,t.xid,t.key_id,t.item_no)=(w.pid,w.xid,w.key_id,w.item_no);
    RETURN w;
END $$;

-- Wire order is not lock order. Two disjoint groups (e.g. different
-- periods) can still touch the same slices. Include replaced rows and
-- clears in the table and pair order of a_call_data_lock.
CREATE PROCEDURE a_exchange_prepare_writes(x a_exchange_context) LANGUAGE plpgsql AS $$
DECLARE batch jsonb;
BEGIN
    SELECT jsonb_object_agg(id,rows_in) INTO batch FROM (
        SELECT w.target_type_id AS id,coalesce(jsonb_agg(v) FILTER(WHERE v IS NOT NULL),'[]') AS rows_in
        FROM a_exchange_work w JOIN a_exchange_key a USING(key_id)
        LEFT JOIN LATERAL jsonb_array_elements(CASE WHEN w.tag IN ('object','deletion')
            THEN jsonb_build_array(jsonb_build_object('ref$',a.val->'-1'))
            ELSE w.previous||w.proposed END) v ON true
        WHERE w.pid=x.pid AND w.xid=x.xid AND (w.tag<>'deletion' OR w.previous<>'[]')
        GROUP BY w.target_type_id
    ) changes;
    CALL a_reserve_storage_writes(batch);
END $$;

-- Reserve known old and new code keys in a stable order. The actual
-- writer marks the data only if the application accepts the item.
CREATE PROCEDURE a_exchange_prepare_objects(x a_exchange_context) LANGUAGE plpgsql AS $$
DECLARE codes bigint[]; areas bigint[];
BEGIN
    WITH numbers AS MATERIALIZED (
        SELECT n AS prior,a_number_value(m.id,(k.val->>'-1')::uuid,m.numbering_series_id,
                a_number_scope(m.numbering_scope,w.proposed->0),w.proposed->0) AS candidate
        FROM a_exchange_work w JOIN a_exchange_key k USING(key_id)
        JOIN a_type_map m ON m.id=w.target_type_id LEFT JOIN a_object_number n ON n.object_ref=(k.val->>'-1')::uuid
        WHERE w.pid=x.pid AND w.xid=x.xid AND (m.auto_numbering OR m.check_unique)
            AND (w.tag='object' OR w.tag='deletion' AND w.previous<>'[]')
    )
    SELECT array_agg(a_number_code(v)),array_agg(a_number_area(v.series_id,v.scope_key))
        INTO codes,areas FROM numbers n CROSS JOIN LATERAL unnest(ARRAY[n.prior,n.candidate]) v
        WHERE n.prior IS DISTINCT FROM n.candidate AND v.object_ref IS NOT NULL;
    IF codes IS NOT NULL THEN
        PERFORM a_tx_locks(codes,areas);
        PERFORM a_tx_check(codes);
    END IF;
END $$;

-- Finish each accepted write before processing later items. A nested
-- write by this transaction can explicitly create or remove a pending
-- change. A concurrent writer's new intent must never be consumed.
CREATE PROCEDURE a_exchange_finish_item(ctx a_ctx,c a_exchange_channel,kid bigint,source_role text) LANGUAGE plpgsql AS $$
DECLARE w a_exchange_work; actual jsonb; slot bigint; pending jsonb; consume boolean; q text; removed bigint;
BEGIN
    SELECT * INTO STRICT w FROM a_exchange_work
        WHERE pid=pg_backend_pid() AND xid=pg_current_xact_id() AND key_id=kid
            AND outcome IS NOT NULL ORDER BY item_no DESC LIMIT 1;
    IF w.outcome<>'ignore' THEN
        actual:=a_exchange_access(ctx,c,kid,false);
        CALL a_exchange_write_access(ctx,c,kid,w.previous,actual);
        INSERT INTO a_exchange_visibility(channel_id,key_id,generation)
            SELECT c.channel_id,kid,generation FROM a_exchange_key WHERE key_id=kid
            ON CONFLICT(channel_id,key_id) DO UPDATE SET generation=excluded.generation;
    END IF;
    consume:=w.outcome IN ('applied','deleted') AND w.tag<>'info_register_set';
    IF NOT consume AND NOT w.send_back THEN RETURN; END IF;
    SELECT a_exchange_queue_key(c.plan_type_id,c.peer,w.target_type_id,val)
        INTO STRICT slot FROM a_exchange_key WHERE key_id=kid;
    IF w.send_back THEN
        PERFORM a_tx_lock(slot);
        PERFORM a_tx_check(ARRAY[slot]);
    END IF;
    pending:=a_exchange_pending(c.plan_type_id,c.peer,kid);
    IF pending IS DISTINCT FROM w.decision AND NOT EXISTS(SELECT FROM a_change_witness
        WHERE resource=slot AND seat=-1 AND writer=w.xid) THEN
        RAISE EXCEPTION 'Concurrent registration changed the decision. Retry the whole transaction.' USING ERRCODE='40001';
    END IF;
    IF consume AND pending IS NOT NULL THEN
        SELECT chngr_table_name INTO STRICT q FROM a_exchange_plan_content
            WHERE plan_type_id=c.plan_type_id AND target_type_id=w.target_type_id;
        CALL a_exchange_queue_changed(c.plan_type_id,c.peer,w.target_type_id,ARRAY[kid]);
        EXECUTE format('DELETE FROM %I.%I WHERE plan_type_id$=$1 AND node_ref$=$2 AND channel_id$=$3
            AND key_id$=$4 AND change_id$=$5',current_schema(),q)
            USING c.plan_type_id,c.peer,c.channel_id,kid,(pending->>'id')::uuid;
        GET DIAGNOSTICS removed=ROW_COUNT;
        IF removed<>1 THEN RAISE EXCEPTION 'exchange_decision_changed'; END IF;
    END IF;
    -- In a distributed exchange, returning an accepted independent set
    -- starts a new registration after OnWrite. An ignored set retains
    -- its registration, as does a universal Load with a sender.
    IF w.send_back AND (consume OR pending IS NULL OR
        (source_role IN ('master','slave') AND w.outcome='applied' AND w.tag='info_register_set')) THEN
        PERFORM a_exchange_access(ctx,c,kid,true);
        PERFORM a_exchange_enqueue(c.plan_type_id,c.peer,kid);
    END IF;
END $$;

-- Lock order is independent of application order. The configuration can
-- issue nested writes, including to a key preceding or following this one.
CREATE PROCEDURE a_exchange_execute(ctx a_ctx,INOUT result a_result,p text,c a_exchange_channel,
    handler regprocedure,source_role text) LANGUAGE plpgsql AS $$
DECLARE x a_exchange_context:=a_exchange_phase('applying'); r record; w a_exchange_work; fields jsonb;
    saved jsonb; did_remove boolean; audit jsonb;
    params jsonb;
BEGIN
    IF source_role IS NULL OR source_role NOT IN ('universal','master','slave')
    THEN RAISE EXCEPTION 'exchange_invalid_role'; END IF;
    CALL a_exchange_prepare_writes(x);
    CALL a_exchange_prepare_objects(x);
    FOR r IN SELECT t AS staged,a.val FROM a_exchange_work t JOIN a_exchange_key a USING(key_id)
        WHERE t.pid=x.pid AND t.xid=x.xid ORDER BY t.item_no LOOP
        UPDATE a_exchange_context SET active_key=NULL WHERE pid=x.pid AND xid=x.xid;
        w:=a_exchange_decide(ctx,p,c,x.number,r.staged,handler,source_role);
        IF w.outcome IN ('deleted_noop','ignore') THEN
            CALL a_exchange_finish_item(ctx,c,w.key_id,source_role);
            CONTINUE;
        END IF;
        UPDATE a_exchange_context SET active_key=w.key_id
            WHERE pid=x.pid AND xid=x.xid;
        saved:=NULL;
        IF w.tag='deletion' THEN
            CALL a_delete_obj_tracked(ctx,result,w.target_type_id,(r.val->>'-1')::uuid,
                (w.previous->0->>'version$')::bigint,true,did_remove,audit);
            PERFORM a_exchange_phase('applying');
            IF did_remove IS NOT TRUE THEN RAISE EXCEPTION 'exchange_delete_refused'; END IF;
        ELSIF w.tag='object' THEN
            fields:=a_exchange_writer_row(w.target_type_id,w.proposed->0);
            CALL a_call_json_save_obj(ctx,result,w.target_type_id,fields,saved,NULL,NULL,true);
            PERFORM a_exchange_phase('applying');
            IF saved->'-1' IS DISTINCT FROM r.val->'-1' THEN RAISE EXCEPTION 'exchange_object_refused'; END IF;
        ELSE
            SELECT coalesce(jsonb_agg(a_exchange_writer_row(w.target_type_id,v) ORDER BY pos),'[]') INTO fields
                FROM jsonb_array_elements(w.proposed) WITH ORDINALITY u(v,pos);
            IF w.tag='info_register_set' THEN
                CALL a_call_json_info_register(ctx,result,w.target_type_id,'write',fields,'{}',saved,NULL,true);
            ELSE
                params:=NULL;
                IF EXISTS (SELECT FROM a_type_map WHERE id=w.target_type_id AND typ='md_accounting_register') THEN
                    SELECT jsonb_build_object('accounting_dimensions',jsonb_agg(jsonb_build_object(
                        'line',pos,'side',part->'side','kind',part->'kind','value',a_conf_union_json(
                        b.ext_dim_union_type_id,part->'value')) ORDER BY pos,n))
                    INTO params FROM jsonb_array_elements(w.proposed) WITH ORDINALITY u(v,pos)
                    CROSS JOIN LATERAL jsonb_array_elements(v->'@dimensions') WITH ORDINALITY entries(part,n)
                    JOIN a_accounting_register_binding b ON b.type_id=w.target_type_id
                    HAVING count(*)>0;
                END IF;
                CALL a_call_json_register_set(ctx,result,w.target_type_id,'replace',w.document,fields,saved,params,true);
            END IF;
            PERFORM a_exchange_phase('applying');
        END IF;
        IF result.failed IS NOT FALSE THEN RAISE EXCEPTION 'exchange_write_refused'; END IF;
        CALL a_exchange_finish_item(ctx,c,w.key_id,source_role);
    END LOOP;
    IF result.failed IS NOT FALSE THEN RAISE EXCEPTION 'exchange_write_refused'; END IF;
    UPDATE a_exchange_context SET active_key=NULL WHERE pid=x.pid AND xid=x.xid;
END $$;

-- Decode before taking the data locks. A wrapper that will explicitly
-- remove registrations can reserve its numbered keys in the same pass.
CREATE PROCEDURE a_exchange_prepare_read(ctx a_ctx,p text,sender uuid,items jsonb,reserve_receipt boolean DEFAULT false)
LANGUAGE plpgsql AS $$
DECLARE x a_exchange_context:=a_exchange_phase('reading'); c a_exchange_channel;
    ack bigint:=(x.header->>'received_no')::bigint; proposal jsonb; batch jsonb[]:='{}'; decoded jsonb; seq integer:=0;
BEGIN
    IF x.peer IS DISTINCT FROM sender OR x.auth IS DISTINCT FROM to_jsonb(ctx)
        OR jsonb_typeof(items) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'exchange_invalid_phase'; END IF;
    c:=a_exchange_channel_for(ctx,p,sender,'import',x.channel_id);
    CALL a_exchange_check_read_mode(ctx,c,x.allowed_mode,x.read_mode);
    IF x.linked AND (x.raw_value->>'message_json$')::jsonb IS DISTINCT FROM a_exchange_wire(x.header,items)::jsonb
        THEN RAISE EXCEPTION 'exchange_invalid_parameters'; END IF;
    IF ack>0 OR items='[]' THEN CALL a_exchange_require(ctx,c.plan_type_id,sender,'ack'); END IF;
    IF EXISTS(SELECT FROM a_exchange_fingerprint f WHERE f.channel_id=c.channel_id AND NOT f.outgoing AND f.number=x.number
        AND f.digest<>a_exchange_digest(a_exchange_wire(x.header,items)::jsonb)) THEN RAISE EXCEPTION 'message_mismatch'; END IF;
    UPDATE a_exchange_context SET items=a_exchange_prepare_read.items
        WHERE pid=x.pid AND xid=x.xid;
    FOR proposal IN SELECT value FROM jsonb_array_elements(items) LOOP
        CALL a_exchange_decode_item(ctx,c,proposal,decoded);
        batch:=array_append(batch,decoded);
    END LOOP;
    CALL a_exchange_lock_incoming(c,batch,CASE WHEN reserve_receipt THEN ack END);
    FOREACH decoded IN ARRAY batch LOOP
        seq:=seq+1;
        CALL a_exchange_stage_item(ctx,c,decoded,seq);
    END LOOP;
    CALL a_exchange_protect();
    UPDATE a_exchange_context SET phase='prepared' WHERE pid=x.pid AND xid=x.xid;
END $$;

CREATE PROCEDURE a_exchange_apply_items(IN ctx a_ctx,INOUT result a_result,IN p text,IN sender uuid,
    IN items jsonb,OUT stats jsonb,IN handler regprocedure DEFAULT NULL,IN source_role text DEFAULT 'universal')
LANGUAGE plpgsql AS $$
DECLARE x a_exchange_context:=a_exchange_phase(); c a_exchange_channel; ack bigint:=(x.header->>'received_no')::bigint;
BEGIN
    IF x.phase='reading' THEN CALL a_exchange_prepare_read(ctx,p,sender,items); END IF;
    x:=a_exchange_phase('prepared');
    IF result.failed IS NOT FALSE OR x.peer IS DISTINCT FROM sender OR x.auth IS DISTINCT FROM to_jsonb(ctx)
        OR x.items IS DISTINCT FROM items THEN RAISE EXCEPTION 'exchange_invalid_phase'; END IF;
    c:=a_exchange_channel_for(ctx,p,sender,'import',x.channel_id);
    CALL a_exchange_check_read_mode(ctx,c,x.allowed_mode,x.read_mode);
    UPDATE a_exchange_context SET phase='applying' WHERE pid=x.pid AND xid=x.xid;
    CALL a_exchange_execute(ctx,result,p,c,handler,source_role);
    -- Validate the complete package before reporting acceptance or advancing ACK.
    CALL a_accounting_finish_removals();
    x:=a_exchange_phase('applying');
    SELECT x.summary||jsonb_build_object('status','accepted','number',x.number,'ack',ack,
        'applied',count(*) FILTER (WHERE outcome='applied'),'deleted',count(*) FILTER (WHERE outcome='deleted'),
        'deleted_noop',count(*) FILTER (WHERE outcome='deleted_noop'),
        'ignore',count(*) FILTER (WHERE outcome='ignore'),'send_back',count(*) FILTER (WHERE send_back))
        INTO stats FROM a_exchange_work WHERE pid=x.pid AND xid=x.xid;
    UPDATE a_exchange_context SET phase='applied',summary=stats WHERE pid=x.pid AND xid=x.xid;
END $$;

CREATE PROCEDURE a_exchange_end_read(p text,sender uuid,n bigint) LANGUAGE plpgsql AS $$
DECLARE x a_exchange_context:=a_exchange_phase(); c a_exchange_channel;
    ctx a_ctx:=jsonb_populate_record(NULL::a_ctx,x.auth); receipt_no bigint:=(x.header->>'received_no')::bigint;
    result a_result:=(false,'{}',false)::a_result; stats jsonb;
BEGIN
    IF x.phase='prepared' AND x.items='[]' THEN
        CALL a_exchange_apply_items(ctx,result,p,sender,x.items,stats);
        x:=a_exchange_phase('applied');
    END IF;
    IF x.operation<>'import' OR x.phase<>'applied' OR
        (x.plan_type_id,x.peer,x.number) IS DISTINCT FROM ((a_exchange_plan(p)).plan_type_id,sender,n)
    THEN RAISE EXCEPTION 'exchange_invalid_phase'; END IF;
    c:=a_exchange_channel_for(ctx,p,sender,'import',x.channel_id);
    CALL a_exchange_check_read_mode(ctx,c,x.allowed_mode,x.read_mode);
    IF receipt_no>0 OR x.items='[]' THEN CALL a_exchange_require(ctx,c.plan_type_id,sender,'ack'); END IF;
    INSERT INTO a_exchange_packet(channel_id,outgoing,number,ack,actor,site,contract_id,body,summary,accepted)
        VALUES(c.channel_id,false,n,receipt_no,x.actor,x.site,c.contract_id,a_exchange_wire(x.header,x.items),x.summary,true)
        ON CONFLICT(channel_id,outgoing,number) DO UPDATE SET summary=excluded.summary;
    INSERT INTO a_exchange_fingerprint VALUES(c.channel_id,false,n,a_exchange_digest(a_exchange_wire(x.header,x.items)::jsonb))
        ON CONFLICT DO NOTHING;
    -- A transport receipt releases issued files, never registrations.
    -- Any may also receive an old envelope with an older receipt.
    IF receipt_no>c.acknowledged AND receipt_no<=c.sent THEN
        INSERT INTO a_exchange_visibility AS v(channel_id,key_id,generation)
            SELECT c.channel_id,key_id,max(generation) FROM a_exchange_archive_scope(c.channel_id,c.acknowledged+1,receipt_no)
                GROUP BY key_id
            ON CONFLICT(channel_id,key_id) DO UPDATE SET generation=greatest(v.generation,excluded.generation);
        UPDATE a_exchange_packet SET body=NULL,accepted=true WHERE channel_id=c.channel_id AND outgoing
            AND number>c.acknowledged AND number<=receipt_no;
        c.acknowledged:=receipt_no;
    END IF;
    c.received:=greatest(n,c.received);
    CALL a_exchange_touch_node(c.plan_type_id,sender,c.sent,c.received);
    UPDATE a_exchange_channel SET received=c.received,acknowledged=c.acknowledged WHERE channel_id=x.channel_id;
    CALL a_exchange_finish();
END $$;

-- File entry for a configuration. The caller chooses whether and when
-- to call DeleteChangeRecords. Reading alone has no such side effect.
CREATE PROCEDURE a_exchange_read_message(IN ctx a_ctx,IN p text,IN message_text text,
    OUT session jsonb,IN allowed_mode text DEFAULT NULL,IN reserve_receipt boolean DEFAULT false,
    IN read_mode text DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE envelope jsonb; x a_exchange_context;
BEGIN
    IF message_text IS NULL OR message_text IS NOT JSON OBJECT WITH UNIQUE KEYS THEN
        RAISE EXCEPTION 'exchange_invalid_json'; END IF;
    CALL a_exchange_start(ctx,'import');
    x:=a_exchange_phase('ready');
    IF x.linked AND (x.raw_value->>'message_json$',x.raw_value->>'allowed_mode$')
            IS DISTINCT FROM (message_text,allowed_mode) THEN RAISE EXCEPTION 'exchange_invalid_parameters'; END IF;
    envelope:=message_text::jsonb;
    IF NOT a_exchange_shape(envelope,ARRAY['protocol','header','items'])
        OR envelope->>'protocol' IS DISTINCT FROM 'typeser-exchange/2'
        OR jsonb_typeof(envelope->'items')<>'array' THEN RAISE EXCEPTION 'exchange_invalid_envelope'; END IF;
    CALL a_exchange_begin_read(ctx,p,envelope->'header',session,allowed_mode,read_mode);
    CALL a_exchange_prepare_read(ctx,p,(session->>'sender')::uuid,envelope->'items',reserve_receipt);
END $$;
-- Select the special path from the installed operation id, never a name in
-- client data. Scan *all* raw trigger_id occurrences before jsonb collapses
-- duplicate members. Unmarked operations retain their usual CALL-only path.
CREATE FUNCTION a_exchange_marked(request text) RETURNS boolean LANGUAGE plpgsql STABLE AS $$
BEGIN
    IF NOT EXISTS(SELECT FROM a_exchange_operation) OR request IS NOT JSON OBJECT THEN RETURN false; END IF;
    RETURN EXISTS (SELECT FROM json_each(request::json) field JOIN a_exchange_operation x
        ON x.trigger_id=CASE WHEN field.key='trigger_id' AND json_typeof(field.value)='number'
                            THEN (field.value::text)::numeric END);
END $$;

CREATE PROCEDURE a_exchange_forbid_hook() LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS(SELECT FROM a_exchange_context WHERE pid=pg_backend_pid() AND xid=pg_current_xact_id_if_assigned()) THEN
        CALL a_exchange_violation('exchange_hook_forbidden');
    END IF;
END $$;

CREATE PROCEDURE a_exchange_admission(ctx a_ctx,INOUT result a_result,request jsonb)
LANGUAGE plpgsql AS $$
DECLARE op a_exchange_operation; completed boolean:=false;
BEGIN
    SELECT * INTO STRICT op FROM a_exchange_operation WHERE procedure_name=ctx.dispatch_target
        AND trigger_id=(request->>'trigger_id')::int AND ctx.site=ANY(sites);
    IF ctx.session_id IS NULL OR ctx.real_user_ref IS DISTINCT FROM ctx.current_user_ref OR
        ctx.current_user_ref IS NULL OR (ctx.hook).operation_id IS NOT NULL
    THEN RAISE EXCEPTION 'exchange_access_denied'; END IF;
    INSERT INTO a_exchange_context(actor,site,operation,proc_name,auth,phase,sentinel,linked)
        VALUES(ctx.current_user_ref,ctx.site,op.direction,op.procedure_name,to_jsonb(ctx),'admitting',
            nextval('a_exchange_denial'),true);
    -- Admission is mandatory on a retry as well. Retain its decision, roll
    -- back application writes and registrations even on a successful check.
    BEGIN
        CALL a_run_on_user_request_triggers(ctx,result);
        completed:=true;
        RAISE SQLSTATE 'P43AR';
    EXCEPTION WHEN SQLSTATE 'P43AR' THEN
        IF NOT completed THEN RAISE; END IF;
    END;
    PERFORM a_exchange_phase('admitting');
END $$;

CREATE PROCEDURE a_exchange_parameters(ctx a_ctx,request jsonb) LANGUAGE plpgsql AS $$
DECLARE x a_exchange_context:=a_exchange_phase('admitting'); op a_exchange_operation; fields jsonb;
    v jsonb:=request->'value'; retry_no bigint:=0;
BEGIN
    IF request ? 'operation_id' THEN RAISE EXCEPTION 'exchange_operation_id_forbidden'; END IF;
    SELECT * INTO STRICT op FROM a_exchange_operation WHERE procedure_name=ctx.dispatch_target
        AND trigger_id=(request->>'trigger_id')::int AND ctx.site=ANY(sites);
    IF x.auth IS DISTINCT FROM to_jsonb(ctx) OR x.operation<>op.direction OR
        EXISTS(SELECT FROM jsonb_object_keys(v) k WHERE k NOT IN (SELECT value FROM jsonb_each_text(op.parameters)))
    THEN RAISE EXCEPTION 'exchange_invalid_parameters'; END IF;
    SELECT coalesce(jsonb_object_agg(k,v->i),'{}') INTO fields FROM jsonb_each_text(op.parameters) f(k,i) WHERE v ? i;
    IF op.direction='export' THEN
        IF jsonb_typeof(fields->'node_code$') IS DISTINCT FROM 'string' OR btrim(fields->>'node_code$')=''
            OR jsonb_typeof(fields->'expected_channel_id$') IS DISTINCT FROM 'string'
            THEN RAISE EXCEPTION 'exchange_invalid_parameters'; END IF;
        PERFORM a_exchange_uuid(fields->>'expected_channel_id$');
        IF fields ? 'retry_message_no$' THEN retry_no:=a_exchange_number(fields->'retry_message_no$',true); END IF;
        IF retry_no=0 OR fields ? 'export_id$' THEN
            IF jsonb_typeof(fields->'export_id$') IS DISTINCT FROM 'string'
                THEN RAISE EXCEPTION 'exchange_invalid_parameters'; END IF;
            PERFORM a_exchange_uuid(fields->>'export_id$',retry_no>0);
        END IF;
    ELSE
        IF jsonb_typeof(fields->'message_json$') IS DISTINCT FROM 'string' THEN
            RAISE EXCEPTION 'exchange_invalid_parameters'; END IF;
        IF fields ? 'allowed_mode$' AND (fields->>'allowed_mode$' IN ('greater','next','any')) IS NOT TRUE
        THEN RAISE EXCEPTION 'exchange_mode_denied'; END IF;
    END IF;
    UPDATE a_exchange_context SET phase='ready',raw_value=fields WHERE pid=x.pid AND xid=x.xid;
END $$;

CREATE PROCEDURE a_exchange_require_entry(ctx a_ctx,direction text) LANGUAGE plpgsql AS $$
DECLARE x a_exchange_context:=a_exchange_phase('ready');
BEGIN
    IF NOT x.linked OR x.auth IS DISTINCT FROM to_jsonb(ctx) OR x.proc_name<>ctx.dispatch_target
        OR x.operation IS DISTINCT FROM direction OR ctx.proc<>'custom_trigger' THEN
        CALL a_exchange_violation('exchange_entry_required');
    END IF;
END $$;

CREATE FUNCTION a_exchange_parameter(ctx a_ctx,field_name text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
    CALL a_exchange_require_entry(ctx,'import');
    RETURN (a_exchange_phase('ready')).raw_value->>field_name;
END $$;

CREATE PROCEDURE a_exchange_verify_dispatch(ctx a_ctx,data jsonb) LANGUAGE plpgsql AS $$
DECLARE x a_exchange_context:=a_exchange_phase('finished'); output_field text; expected text;
BEGIN
    SELECT f.field_id INTO STRICT output_field FROM a_exchange_operation op JOIN a_type_field_map f
        ON f.owner_id=op.output_id WHERE op.procedure_name=x.proc_name AND ctx.site=ANY(op.sites);
    expected:=CASE x.operation WHEN 'export' THEN x.summary#>>'{}' ELSE x.summary::text END;
    IF NOT x.linked OR x.auth IS DISTINCT FROM to_jsonb(ctx) OR expected IS NULL
        OR data IS DISTINCT FROM jsonb_build_object(output_field,expected)
        OR a_hook_pending(ctx) IS NOT NULL THEN RAISE EXCEPTION 'exchange_incomplete_operation'; END IF;
END $$;

-- The public code and the ordinary non-debug message carry the same
-- allow-listed reason. Never return SQL text, a key, row count or a handler's
-- arbitrary exception.
CREATE FUNCTION a_exchange_error(reason text) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE code text; expected bigint;
BEGIN
    IF reason ~ '^exchange_number_gap:[1-9][0-9]{0,9}$' THEN
        code:='exchange_number_gap'; expected:=split_part(reason,':',2)::bigint;
    ELSIF reason IN ('export_released','message_mismatch','exchange_item_refused',
        'exchange_access_denied','exchange_wrong_channel','exchange_invalid_header',
        'exchange_invalid_json','exchange_invalid_envelope','exchange_mode_denied','exchange_invalid_parameters',
        'exchange_invalid_uuid','exchange_invalid_number','exchange_operation_id_forbidden','exchange_hook_forbidden',
        'exchange_forbidden_continuation','exchange_incomplete_operation','exchange_old_number',
        'exchange_export_mismatch','exchange_no_archive',
        'exchange_number_exhausted','exchange_channel_inactive','exchange_address_mismatch',
        'exchange_revision_changed','exchange_invalid_item','exchange_out_of_plan','exchange_source_domain',
        'exchange_invalid_phase','exchange_duplicate_key','exchange_inapplicable_field','exchange_missing_field',
        'exchange_unplanned_change','exchange_wrong_group','exchange_extra_field','exchange_dictionary_changed',
        'exchange_atomic_required')
    THEN code:=reason;
    ELSE code:='exchange_refused'; END IF;
    RETURN jsonb_strip_nulls(jsonb_build_object('ok',0,'code',code,'expected',expected,
        'msg',jsonb_build_array(a_message_wire('e','typeser-exchange/2 '||code))));
END $$;

CREATE PROCEDURE a_exchange_runtime(IN request_mode varchar,IN site_no smallint,IN entry_no int,IN origin varchar,
    IN cookie varchar,IN raw_request varchar,IN by_user varchar,IN client_ip inet,IN continuation boolean,
    OUT response jsonb) LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx; result a_result; request jsonb; initial boolean; data jsonb:='{}'; x a_exchange_context;
    replay boolean:=false;
BEGIN
    IF raw_request IS NOT JSON OBJECT WITH UNIQUE KEYS THEN
        response:=a_exchange_error('exchange_invalid_json'); RETURN;
    END IF;
    CALL a_exchange_forbid_hook();
    CALL a_exchange_barrier();
    BEGIN
        ctx.client_ip:=client_ip;
        CALL a_prepare_runtime_request(request_mode,site_no,entry_no,origin,cookie,'','','custom_trigger',
            raw_request,by_user,ctx,result,request,initial);
        IF result.failed IS NOT FALSE THEN RAISE EXCEPTION 'exchange_access_denied'; END IF;
        IF continuation THEN RAISE EXCEPTION 'exchange_hook_forbidden'; END IF;
        CALL a_exchange_parameters(ctx,request);
        CALL a_proc_mapping(ctx,result,request,data);
        x:=a_exchange_phase();
        IF result.failed IS NOT FALSE THEN RAISE EXCEPTION 'exchange_refused'; END IF;
        CALL a_exchange_verify_dispatch(ctx,data->'data');
        response:=data||jsonb_build_object('ok',1);
        -- Only returning an archived file is a transport retry. Roll back
        -- any writes in its wrapper. Any-mode reads execute normally.
        IF x.operation='export' AND x.export_id IS NULL THEN
            replay:=true;
            RAISE SQLSTATE 'P43RP';
        END IF;
        DELETE FROM a_exchange_context WHERE pid=x.pid AND xid=x.xid;
    EXCEPTION WHEN serialization_failure OR deadlock_detected THEN RAISE;
    WHEN OTHERS THEN
        IF replay AND SQLSTATE='P43RP' THEN RETURN; END IF;
        response:=a_exchange_error(CASE WHEN SQLSTATE='2D000' THEN 'exchange_atomic_required' ELSE SQLERRM END);
    END;
END $$;

CREATE FUNCTION a_exchange_receipt(c a_exchange_channel,operation_id uuid,step text,payload jsonb)
RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('request',operation_id,'step',step,'channel',c.channel_id,'contract',c.contract_id,
        'from',c.local_code,'to',c.remote_code,'plan',a_exchange_name_for(c.plan_type_id,'type',c.plan_type_id),
        'payload',payload)
$$;

CREATE FUNCTION a_exchange_verify_receipt(c a_exchange_channel,receipt jsonb,step text)
RETURNS uuid LANGUAGE plpgsql STABLE AS $$
DECLARE request_id uuid:=a_exchange_uuid(receipt->>'request');
BEGIN
    IF receipt IS DISTINCT FROM (a_exchange_receipt(c,request_id,step,receipt->'payload')
            ||jsonb_build_object('from',c.remote_code,'to',c.local_code))
        THEN RAISE EXCEPTION 'exchange_wrong_receipt'; END IF;
    RETURN request_id;
END $$;
CREATE FUNCTION a_exchange_digest(data jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT encode(sha256(convert_to(data::text,'UTF8')),'hex')
$$;

-- The closing handshake binds transport identities and counters only.
-- Unsent registrations remain local and can join the next channel.
CREATE FUNCTION a_exchange_checkpoint(c a_exchange_channel,purpose text) RETURNS jsonb LANGUAGE sql AS $$
    SELECT jsonb_build_object('mode',purpose,'sent',c.sent,'received',c.received,'ack',c.acknowledged)
$$;
CREATE FUNCTION a_exchange_close(ctx a_ctx,p text,node uuid,cycle uuid,op uuid,purpose text,
    action text,remote jsonb DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE b a_exchange_plan_binding; peer_state a_exchange_peer; c a_exchange_channel; prior jsonb; request jsonb;
    reply jsonb; checks jsonb; other jsonb; wanted text; state_name text; closure_data jsonb; pc a_exchange_plan_content;
BEGIN
    CALL a_exchange_barrier();
    PERFORM a_exchange_uuid(op::text);
    b:=a_exchange_plan(p);
    peer_state:=a_exchange_admin(ctx,b.plan_type_id,node,'close');
    IF (purpose IN ('disconnect','rotate','emergency')) IS NOT TRUE OR
        (action IN ('drain','inspect','freeze','approve','finish')) IS NOT TRUE
        THEN RAISE EXCEPTION 'exchange_close_arguments'; END IF;
    SELECT * INTO c FROM a_exchange_channel WHERE channel_id=cycle AND peer=node AND plan_type_id=b.plan_type_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'exchange_wrong_channel'; END IF;
    request:=jsonb_build_object('mode',purpose,'other',remote);
    SELECT details INTO prior FROM a_exchange_settlement WHERE channel_id=cycle AND operation_id=op
        AND step='close_'||action;
    IF FOUND THEN
        IF prior->'input'<>request THEN RAISE EXCEPTION 'exchange_wrong_receipt'; END IF;
        RETURN prior->'reply';
    END IF;
    IF (peer_state.channel_id,peer_state.state) IS DISTINCT FROM (cycle,c.stage) OR
        c.local_node<>b.this_node OR b.contract_id<>c.contract_id OR c.local_code<>b.address OR
        c.remote_code<>peer_state.address OR c.remote_node IS NULL THEN RAISE EXCEPTION 'exchange_wrong_channel'; END IF;
    closure_data:=c.closure;
    state_name:=c.stage;
    IF action='drain' AND c.stage='active' AND remote IS NULL THEN
        state_name:='closing';
        closure_data:=jsonb_build_object('op',op,'mode',purpose);
    ELSIF (closure_data->>'op',closure_data->>'mode') IS DISTINCT FROM (op::text,purpose) THEN
        RAISE EXCEPTION 'exchange_close_phase';
    ELSIF action='inspect' AND remote IS NULL AND c.stage='closing' THEN
        RETURN a_exchange_receipt(c,op,'close_inspect',a_exchange_checkpoint(c,purpose));
    ELSE
        wanted:=CASE action WHEN 'freeze' THEN 'inspect' WHEN 'approve' THEN 'freeze' WHEN 'finish' THEN 'approve' END;
        IF wanted IS NULL OR a_exchange_verify_receipt(c,remote,'close_'||wanted)<>op OR
           remote#>>'{payload,mode}' IS DISTINCT FROM purpose THEN RAISE EXCEPTION 'exchange_wrong_receipt'; END IF;
        other:=remote->'payload';
        checks:=a_exchange_checkpoint(c,purpose);
        IF action='freeze' AND c.stage='closing' THEN
            IF purpose<>'emergency' AND (checks->'sent',checks->'received') IS DISTINCT FROM
                (other->'received',other->'sent') THEN RAISE EXCEPTION 'exchange_close_mismatch'; END IF;
            state_name:='frozen';
            closure_data:=closure_data||jsonb_build_object('checkpoint',checks,'remote',other);
        ELSIF action IN ('approve','finish') AND c.stage='frozen' THEN
            IF checks IS DISTINCT FROM closure_data->'checkpoint'
                OR other IS DISTINCT FROM ((closure_data->'remote')||jsonb_build_object('peer',a_exchange_digest(checks)))
            THEN RAISE EXCEPTION 'exchange_close_mismatch'; END IF;
            IF action='approve' THEN
                closure_data:=closure_data||jsonb_build_object('approved',true);
            ELSE
                IF closure_data->'approved' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'exchange_close_phase'; END IF;
                FOR pc IN SELECT * FROM a_exchange_plan_content WHERE plan_type_id=c.plan_type_id ORDER BY target_type_id LOOP
                    EXECUTE format('UPDATE %I.%I SET channel_id$=NULL,message_no$=NULL
                        WHERE plan_type_id$=$1 AND node_ref$=$2 AND channel_id$=$3',current_schema(),pc.chngr_table_name)
                        USING c.plan_type_id,node,cycle;
                END LOOP;
                state_name:='closed';
            END IF;
        ELSE RAISE EXCEPTION 'exchange_close_phase'; END IF;
    END IF;
    UPDATE a_exchange_channel SET stage=state_name,closure=closure_data WHERE channel_id=cycle;
    UPDATE a_exchange_peer SET state=state_name WHERE channel_id=cycle;
    reply:=a_exchange_receipt(c,op,'close_'||action,CASE WHEN action IN ('approve','freeze')
        THEN checks||jsonb_build_object('peer',a_exchange_digest(closure_data->'remote'))
        ELSE jsonb_build_object('mode',purpose,'state',state_name) END);
    INSERT INTO a_exchange_settlement VALUES(cycle,op,'close_'||action,jsonb_build_object('input',request,'reply',reply));
    INSERT INTO a_exchange_audit(actor,plan_type_id,peer,channel_id,operation,details)
        VALUES(ctx.current_user_ref,c.plan_type_id,node,cycle,'close_'||action,jsonb_build_object('op',op,'mode',purpose));
    RETURN reply;
END $$;

CREATE PROCEDURE a_exchange_suspend(ctx a_ctx,p text,node uuid,cycle uuid,
    email text,capability text,suspended boolean) LANGUAGE plpgsql AS $$
DECLARE c a_exchange_channel; who uuid;
BEGIN
    c:=a_exchange_channel_for(ctx,p,node,'configure',a_exchange_uuid(cycle::text));
    IF NOT a_reference_admin(ctx) OR suspended IS NULL OR c.stage<>'active'
        THEN RAISE EXCEPTION 'exchange_admin_denied'; END IF;
    SELECT u.id INTO STRICT who FROM a_auth_user u JOIN a_exchange_acl a ON a.actor=u.id
        WHERE a.plan_type_id=c.plan_type_id AND a.peer_code=c.remote_code AND a.site=ctx.site
        AND u.email=a_exchange_suspend.email AND u.id<>ctx.current_user_ref AND capability=ANY(a.rights);
    IF suspended THEN
        INSERT INTO a_exchange_suspension VALUES(c.plan_type_id,c.remote_code,who,ctx.site,capability)
            ON CONFLICT DO NOTHING;
    ELSE
        DELETE FROM a_exchange_suspension a WHERE a.plan_type_id=c.plan_type_id AND a.peer_code=c.remote_code
            AND a.actor=who AND a.site=ctx.site AND a.capability=a_exchange_suspend.capability;
    END IF;
    INSERT INTO a_exchange_audit(actor,plan_type_id,peer,channel_id,operation,details)
        VALUES(ctx.current_user_ref,c.plan_type_id,c.peer,cycle,'permission',
            jsonb_build_object('actor',who,'site',ctx.site,'right',capability,'suspended',suspended));
END $$;

-- The local receiver chooses its numbering rule. The client can request
-- a matching mode but cannot turn a strict check off.
CREATE PROCEDURE a_exchange_set_number_mode(ctx a_ctx,p text,node uuid,cycle uuid,mode text)
LANGUAGE plpgsql AS $$
DECLARE c a_exchange_channel;
BEGIN
    c:=a_exchange_channel_for(ctx,p,node,'configure',a_exchange_uuid(cycle::text));
    IF NOT a_reference_admin(ctx) OR (mode IN ('next','greater','any')) IS NOT TRUE
        OR c.stage<>'active' THEN RAISE EXCEPTION 'exchange_admin_denied'; END IF;
    -- A configure administrator selects a local number mode. The importing
    -- principal is checked for the 'any' permission at BeginRead.
    UPDATE a_exchange_channel SET number_mode=mode WHERE channel_id=cycle;
    INSERT INTO a_exchange_audit(actor,plan_type_id,peer,channel_id,operation,details)
        VALUES(ctx.current_user_ref,c.plan_type_id,node,cycle,'numbers',jsonb_build_object('mode',mode));
END $$;
CREATE FUNCTION a_exchange_budget(ctx a_ctx,p text,node uuid,cycle uuid,
    sends bigint,reads bigint,restart boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE b a_exchange_plan_binding:=a_exchange_plan(p); r a_exchange_peer; c a_exchange_channel;
    status jsonb; needed bigint;
BEGIN
    IF (sends BETWEEN 0 AND 9999999999 AND reads BETWEEN 0 AND 9999999999) IS NOT TRUE OR restart IS NULL
        THEN RAISE EXCEPTION 'exchange_invalid_number'; END IF;
    r:=a_exchange_admin(ctx,b.plan_type_id,node,'close');
    IF r.channel_id IS DISTINCT FROM cycle OR cycle IS NULL THEN RAISE EXCEPTION 'exchange_wrong_channel'; END IF;
    SELECT * INTO STRICT c FROM a_exchange_channel WHERE channel_id=cycle;
    status:=a_exchange_node_status(p,node);
    needed:=sends+reads+CASE WHEN restart THEN 1 ELSE 0 END;
    -- remaining is the distance to MAX, not a limit on future operations.
    RETURN status||jsonb_build_object('needed',needed,
        'sufficient',c.sent+sends<=9999999999 AND c.received+reads<=9999999999);
END $$;

CREATE FUNCTION a_exchange_bound_name(p text,target text,object_id uuid) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE mapping a_exchange_name; tab text; label text;
BEGIN
    SELECT * INTO mapping FROM a_exchange_name
        WHERE plan_id=p AND scope='predefined:'||target AND local_id=object_id::text;
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT name INTO STRICT tab FROM a_exchange_type WHERE id=target;
    EXECUTE format('SELECT predefined_name$ FROM %I.%I WHERE ref$=$1',current_schema(),tab)
        INTO label USING object_id;
    IF label IS DISTINCT FROM mapping.local_name THEN RAISE EXCEPTION 'exchange_predefined_unbound'; END IF;
    RETURN mapping.wire_name;
END $$;

-- Five hex digits before the suffix are reserved for predefined numbers.
-- Check rows, typed references and pending raw keys independently. In
-- particular a deletion or an empty group has no live row to discover.
-- Resolve reserved predefined identities from the metadata dictionary.
-- Ordinary references (including recorder and parent) have no row lookup.
CREATE FUNCTION a_exchange_predefined_refs(plan_id text,first_ordinary uuid) RETURNS SETOF uuid
LANGUAGE plpgsql STABLE AS $$
DECLARE path record; types text[];
BEGIN
    SELECT array_agg(id) INTO types FROM a_exchange_type WHERE storage='t' AND application
        AND kind IN ('md_catalog','md_characteristic_type_plan','md_document','md_chart_of_accounts');
    FOR path IN SELECT p.*,c.target_table_name FROM a_reference_paths(types) p
        JOIN a_exchange_plan_content c ON c.plan_type_id=plan_id AND c.target_type_id=p.root_id LOOP
        RETURN QUERY EXECUTE format('SELECT %1$s::uuid FROM %2$I.%3$I t%4$s
            WHERE %1$s::uuid>''00000000-0000-0000-0000-00000000ffff''::uuid AND %1$s::uuid<$2
            AND (''1''||right((%1$s::uuid)::text,4))=ANY($1)',
            path.value_sql,current_schema(),path.target_table_name,path.joins_sql) USING types,first_ordinary;
    END LOOP;
END $$;

CREATE PROCEDURE a_exchange_check_identities(b a_exchange_plan_binding) LANGUAGE plpgsql AS $$
DECLARE t record; pc a_exchange_plan_content; bad boolean;
    first_ordinary constant uuid:='00000000-0000-0000-0000-001000000000';
BEGIN
    FOR t IN SELECT a.*,EXISTS(SELECT FROM a_exchange_field f WHERE f.owner_id=a.id
            AND f.name='predefined_name$') AS has_name
        FROM a_exchange_type a JOIN a_exchange_name n ON n.plan_id=b.plan_type_id AND n.scope='type' AND n.local_id=a.id
        WHERE a.storage='t' AND a.application AND b.descriptor->'types' ? n.wire_name
            AND a.kind IN ('md_catalog','md_characteristic_type_plan','md_document','md_chart_of_accounts','md_enum') LOOP
        EXECUTE format('SELECT EXISTS(
            SELECT FROM (SELECT ref$::uuid AS value,%s AS label FROM %I.%I WHERE ref$::uuid<$1 %s) live
            FULL JOIN jsonb_each_text($2) expected ON live.value=expected.value::uuid
            WHERE expected.key IS NULL OR live.label IS DISTINCT FROM expected.key)',
            CASE WHEN t.has_name THEN 'predefined_name$::text' ELSE 'NULL::text' END,
            current_schema(),t.name,CASE WHEN t.has_name THEN 'OR predefined_name$ IS NOT NULL' ELSE '' END)
            INTO bad USING first_ordinary,t.spec->'predefined';
        IF bad THEN RAISE EXCEPTION 'exchange_predefined_unbound: %',t.name; END IF;
    END LOOP;
    IF EXISTS(SELECT FROM a_exchange_predefined_refs(b.plan_type_id,first_ordinary) edge(destination)
        WHERE NOT EXISTS (
            SELECT FROM a_exchange_name n WHERE n.plan_id=b.plan_type_id
              AND n.scope='predefined:1'||right(edge.destination::text,4) AND n.local_id=edge.destination::text))
    THEN RAISE EXCEPTION 'exchange_predefined_reference'; END IF;
    FOR pc IN SELECT * FROM a_exchange_plan_content WHERE plan_type_id=b.plan_type_id LOOP
        EXECUTE format($validate$
            SELECT EXISTS (SELECT FROM %I.%I q JOIN a_exchange_key k ON k.key_id=q.key_id$
                JOIN a_exchange_field f ON f.owner_id=k.target_type_id AND k.val ? f.id
                JOIN a_exchange_type v ON v.id=f.type_id
                CROSS JOIN LATERAL (SELECT CASE WHEN v.kind='md_scalar_ref_union' THEN k.val->f.id->>'r'
                    WHEN v.storage IN ('f','u') OR f.id='-1' THEN k.val->>f.id END AS value) key
                JOIN a_exchange_type obj ON obj.id='1'||right(key.value,4)
                WHERE q.plan_type_id$=$1 AND obj.kind IN ('md_catalog','md_document','md_characteristic_type_plan','md_chart_of_accounts','md_enum')
                    AND key.value::uuid>'00000000-0000-0000-0000-00000000ffff' AND key.value::uuid<$2
                    AND NOT EXISTS(SELECT FROM a_exchange_name n WHERE n.plan_id=$1
                        AND n.scope='predefined:'||obj.id AND n.local_id=key.value))
        $validate$,current_schema(),pc.chngr_table_name) INTO bad USING b.plan_type_id,first_ordinary;
        IF bad THEN RAISE EXCEPTION 'exchange_predefined_pending: %',pc.target_table_name; END IF;
    END LOOP;
END $$;

-- Reapply after each installation and after generation of configuration
-- handlers. Keep owner checks even when the database has permissive defaults.
DO $private$
DECLARE r record;
BEGIN
    FOR r IN SELECT c.oid::regclass AS obj,c.relkind FROM pg_class c
        WHERE c.relnamespace=current_schema()::regnamespace AND c.relname ~ '^a_exchange_'
          AND c.relkind IN ('r','p','S') LOOP
        EXECUTE format('REVOKE ALL ON %s %s FROM PUBLIC,r1_runtime',
              CASE WHEN r.relkind='S' THEN 'SEQUENCE' ELSE 'TABLE' END,r.obj);
    END LOOP;
    FOR r IN SELECT p.oid::regprocedure AS obj FROM pg_proc p
          WHERE p.pronamespace=current_schema()::regnamespace AND p.proname ~ '^a_exchange_' LOOP
        EXECUTE format('REVOKE ALL ON ROUTINE %s FROM PUBLIC,r1_runtime',r.obj);
    END LOOP;
END $private$;
