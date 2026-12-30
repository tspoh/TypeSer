-- Refresh the configuration type map from published metadata.
DROP PROCEDURE IF EXISTS a_call_conf_refresh_type_map CASCADE;

-- Only the runtime installer replaces the physical maps, policies and indexes.
DO $install_maps$
DECLARE
    platform_role name;
BEGIN

    SELECT roles.rolname
      INTO platform_role
      FROM pg_proc procedures
      JOIN pg_namespace namespaces ON namespaces.oid = procedures.pronamespace
      JOIN pg_roles roles ON roles.oid = procedures.proowner
     WHERE namespaces.nspname = current_schema()
       AND procedures.proname = 'a_call_dba'
       AND procedures.prokind = 'p'
     ORDER BY procedures.oid DESC
     LIMIT 1;
    IF platform_role IS NULL THEN
        RAISE EXCEPTION 'Cannot resolve the platform database role from a_call_dba owner';
    END IF;

    DROP TABLE IF EXISTS a_type_field_map CASCADE;
    DROP TABLE IF EXISTS a_type_map CASCADE;

    CREATE TABLE a_type_map (
        t_typ          a_t_typ      NOT NULL,
        typ            a_type_typ   NOT NULL,
        id             text             NOT NULL,

        type_name      text             NOT NULL,
        pg_object_kind text             NOT NULL, -- domain / type / table

        type_oid       oid,
        class_oid      oid,
        presentation_function_oid oid,
        reference_type_ids text[] NOT NULL DEFAULT '{}',
        reference_family boolean NOT NULL DEFAULT false,

        sites          a_site_ref[] NOT NULL DEFAULT '{}',
        before_write   text[]           NOT NULL DEFAULT '{}',
        on_write       text[]           NOT NULL DEFAULT '{}',
        register_periodicity text,
        before_delete text[] NOT NULL DEFAULT '{}',
        on_delete text[] NOT NULL DEFAULT '{}',
        numbering_scope text,
        numbering_series_id text,
        auto_numbering boolean,
        check_unique boolean,

        CONSTRAINT a_type_map_pk PRIMARY KEY (id),
        CONSTRAINT a_type_map_hex_id_ck CHECK (id ~ '^([0-9a-f]{4}|[1-6][0-9a-f]{4})$'),
        CONSTRAINT a_type_map_type_name_uq UNIQUE (type_name),
        CONSTRAINT a_type_map_type_oid_uq UNIQUE (type_oid),
        CONSTRAINT a_type_map_logical_uq UNIQUE (t_typ, typ, id),
        CONSTRAINT a_type_map_register_periodicity_ck CHECK (
            register_periodicity IS NULL OR register_periodicity IN (
                'nonperiodic', 'second', 'day', 'month', 'quarter', 'year', 'recorder_position'
            )
        )
    );

    CREATE TABLE a_type_field_map (
        owner_t_typ       a_t_typ     NOT NULL,
        owner_typ         a_type_typ  NOT NULL,
        owner_id          text            NOT NULL,
        owner_name        text            NOT NULL,

        field_typ         a_attr_typ  NOT NULL,
        field_id          text            NOT NULL,
        field_name        text            NOT NULL,
        field_type_id     text            NOT NULL,

        field_type_t_typ  a_t_typ,
        field_type_typ    a_type_typ,
        field_type_name   text,
        included_in_representation boolean,
        included_in_search_representation boolean,
        indexing text,
        use_for text CHECK (use_for IN ('for_item', 'for_folder', 'for_folder_and_item')),
        is_master boolean NOT NULL DEFAULT false,
        deny_incomplete_values boolean NOT NULL DEFAULT false,
        CONSTRAINT a_type_field_map_dimension_check_ck CHECK (NOT deny_incomplete_values OR
            field_typ='d' AND owner_typ IN ('md_independent_info_register','md_info_register',
                'md_accumulation_register','md_turnover_register')),

        pg_object_kind    text            NOT NULL, -- type / table

        type_oid          oid,
        class_oid         oid,
        attnum            smallint        NOT NULL,

        CONSTRAINT a_type_field_map_pk PRIMARY KEY (owner_id, field_id),
        CONSTRAINT a_type_field_map_owner_hex_id_ck CHECK (owner_id ~ '^([0-9a-f]{4}|[1-6][0-9a-f]{4})$'),
        CONSTRAINT a_type_field_map_target_hex_id_ck CHECK (field_type_id ~ '^([0-9a-f]{4}|[12][0-9a-f]{4})$'),
        CONSTRAINT a_type_field_map_owner_field_name_uq UNIQUE (owner_id, field_name),
        CONSTRAINT a_type_field_map_owner_name_field_name_uq UNIQUE (owner_name, field_name)
    );

    ALTER TABLE a_type_map ENABLE ROW LEVEL SECURITY;
    ALTER TABLE a_type_field_map ENABLE ROW LEVEL SECURITY;
    REVOKE SELECT ON TABLE a_type_map, a_type_field_map FROM r1_runtime;
    EXECUTE format(
        'CREATE POLICY a_rls_platform ON %I.a_type_map AS PERMISSIVE FOR ALL TO %I USING (true) WITH CHECK (true)',
        current_schema(),
        platform_role
    );
    EXECUTE format(
        'CREATE POLICY a_rls_platform ON %I.a_type_field_map AS PERMISSIVE FOR ALL TO %I USING (true) WITH CHECK (true)',
        current_schema(),
        platform_role
    );

    -- Indexes for lookup by id/name.

    CREATE INDEX a_type_map_typ_id_idx
        ON a_type_map (typ, id);

    CREATE INDEX a_type_map_typ_name_idx
        ON a_type_map (typ, type_name);

    CREATE INDEX a_type_map_class_oid_idx
        ON a_type_map (class_oid);

    CREATE INDEX a_type_field_map_owner_name_idx
        ON a_type_field_map (owner_name);

    CREATE INDEX a_type_field_map_field_id_idx
        ON a_type_field_map (field_id);

    CREATE INDEX a_type_field_map_field_name_idx
        ON a_type_field_map (field_name);

    CREATE INDEX a_type_field_map_field_type_id_idx
        ON a_type_field_map (field_type_id);

    CREATE INDEX a_type_field_map_class_oid_idx
        ON a_type_field_map (class_oid);

    CREATE INDEX a_type_field_map_owner_attnum_idx
        ON a_type_field_map (owner_id, attnum);

END $install_maps$;

CREATE PROCEDURE a_call_conf_refresh_type_map()
LANGUAGE plpgsql AS $refresh$
BEGIN
    -- Reconcile against the physical catalog, including comments repaired by
    -- this publication. A source checksum alone cannot detect a stale mapping.
    LOCK TABLE a_type_map, a_type_field_map IN SHARE ROW EXCLUSIVE MODE;
    CREATE TEMP TABLE conf_next_types (LIKE a_type_map INCLUDING DEFAULTS) ON COMMIT DROP;
    CREATE TEMP TABLE conf_next_fields (LIKE a_type_field_map INCLUDING DEFAULTS) ON COMMIT DROP;

    INSERT INTO pg_temp.conf_next_types (
        t_typ,
        typ,
        id,
        type_name,
        pg_object_kind,
        type_oid,
        class_oid,
        presentation_function_oid, reference_type_ids, reference_family,
        sites,
        before_write,
        on_write,
        register_periodicity, before_delete, on_delete, numbering_scope, numbering_series_id, auto_numbering, check_unique
    )
    WITH raw_types AS (

        /* ============================================================
           DOMAINS
           comment source: pg_type
           ============================================================ */
        SELECT
            'domain'::text       AS pg_object_kind,
            t.oid                AS type_oid,
            NULL::oid            AS class_oid,
            t.typname::text      AS pg_name,
            string_to_array(d.description, ':') AS c
        FROM pg_type t
        JOIN pg_namespace n
          ON n.oid = t.typnamespace
        JOIN pg_description d
          ON d.objoid = t.oid
         AND d.classoid = 'pg_type'::regclass
         AND d.objsubid = 0
        WHERE t.typtype = 'd'
          AND n.nspname = current_schema()
          AND d.description LIKE '$:%'

        UNION ALL

        /* ============================================================
           COMPOSITE TYPES
           comment source: pg_type
           ============================================================ */
        SELECT
            'type'::text         AS pg_object_kind,
            t.oid                AS type_oid,
            t.typrelid           AS class_oid,
            t.typname::text      AS pg_name,
            string_to_array(d.description, ':') AS c
        FROM pg_type t
        JOIN pg_namespace n
          ON n.oid = t.typnamespace
        JOIN pg_description d
          ON d.objoid = t.oid
         AND d.classoid = 'pg_type'::regclass
         AND d.objsubid = 0
        WHERE t.typtype = 'c'
          AND n.nspname = current_schema()
          AND d.description LIKE '$:%'

        UNION ALL

        /* ============================================================
           TABLES
           comment source: pg_class
           ============================================================ */
        SELECT
            'table'::text        AS pg_object_kind,
            NULL::oid            AS type_oid,
            c.oid                AS class_oid,
            c.relname::text      AS pg_name,
            string_to_array(d.description, ':') AS c
        FROM pg_class c
        JOIN pg_namespace n
          ON n.oid = c.relnamespace
        JOIN pg_description d
          ON d.objoid = c.oid
         AND d.classoid = 'pg_class'::regclass
         AND d.objsubid = 0
        WHERE c.relkind = 'r'
          AND n.nspname = current_schema()
          AND d.description LIKE '$:%'
    )

    SELECT
        c[2]::a_t_typ     AS t_typ,
        c[3]::a_type_typ  AS typ,
        c[4]::text            AS id,

        pg_name               AS type_name,
        raw_types.pg_object_kind,

        raw_types.type_oid,
        raw_types.class_oid,

        -- These bindings come from the presentation pass, not the comments.
        -- Preserve them until that pass checks the current publication.
        CASE WHEN c[2] = 't' THEN previous.presentation_function_oid END,
        CASE WHEN c[2] IN ('f','u') THEN coalesce(previous.reference_type_ids, '{}') ELSE '{}' END,
        c[2] IN ('f','u') AND coalesce(previous.reference_family, false),

        CASE
            WHEN coalesce(c[5], '') = '' THEN '{}'::a_site_ref[]
            WHEN c[5] ~ '^[0-9a-f-]{36}(,[0-9a-f-]{36})*$'
                THEN string_to_array(c[5], ',')::a_site_ref[]
            /* Legacy publications stored site names; the following conf-save
               republishes every type with domain references. */
            ELSE '{}'::a_site_ref[]
        END                   AS sites,
        CASE
            WHEN coalesce(c[6], '') = '' THEN '{}'::text[]
            ELSE string_to_array(c[6], ',')
        END                   AS before_write,
        CASE
            WHEN coalesce(c[7], '') = '' THEN '{}'::text[]
            ELSE string_to_array(c[7], ',')
        END                   AS on_write,
        nullif(c[8], '')      AS register_periodicity,
        coalesce(string_to_array(nullif(c[9], ''), ','), '{}'::text[]) AS before_delete,
        coalesce(string_to_array(nullif(c[10], ''), ','), '{}'::text[]) AS on_delete,
        nullif(c[11], '') AS numbering_scope, nullif(c[12], '') AS numbering_series_id,
        nullif(c[13], '')::boolean AS auto_numbering, nullif(c[14], '')::boolean AS check_unique

    FROM raw_types
    LEFT JOIN a_type_map previous ON previous.id = c[4] AND previous.t_typ::text = c[2];

    IF EXISTS (SELECT FROM a_solution_scalar WHERE published_sites IS NOT NULL) THEN
        INSERT INTO pg_temp.conf_next_types(t_typ,typ,id,type_name,pg_object_kind,type_oid,sites)
        SELECT 'd', 'md_shared_scalar', s.type_id, s.domain_name, 'domain', d.oid, s.published_sites::a_site_ref[]
        FROM a_solution_scalar s JOIN pg_catalog.pg_type d ON d.typnamespace = 'app'::regnamespace
            AND d.typname = s.domain_name AND d.typtype = 'd'
        WHERE s.published_sites IS NOT NULL;
    END IF;

    -- After large publications pg_description may still estimate one match.
    -- Both joins need indexed lookups even before the next catalog ANALYZE.
    CREATE UNIQUE INDEX ON pg_temp.conf_next_types (id);
    CREATE INDEX ON pg_temp.conf_next_types (class_oid) WHERE class_oid IS NOT NULL;
    ANALYZE pg_temp.conf_next_types(id, t_typ, class_oid);
    INSERT INTO pg_temp.conf_next_fields (
        owner_t_typ,
        owner_typ,
        owner_id,
        owner_name,

        field_typ,
        field_id,
        field_name,
        field_type_id,

        field_type_t_typ,
        field_type_typ,
        field_type_name,
        included_in_representation,
        included_in_search_representation,
        indexing, use_for, is_master, deny_incomplete_values,

        pg_object_kind,

        type_oid,
        class_oid,
        attnum
    )
    WITH raw_fields AS (
        SELECT
            tm.t_typ      AS owner_t_typ,
            tm.typ        AS owner_typ,
            tm.id         AS owner_id,
            tm.type_name  AS owner_name,

            tm.pg_object_kind,
            tm.type_oid,
            tm.class_oid,

            a.attnum,
            a.attname::text AS field_name,

            string_to_array(ad.description, ':') AS fc

        FROM pg_temp.conf_next_types tm
        JOIN pg_attribute a
          ON a.attrelid = tm.class_oid
        JOIN pg_description ad
          ON ad.objoid = a.attrelid
         AND ad.classoid = 'pg_class'::regclass
         AND ad.objsubid = a.attnum
        WHERE tm.class_oid IS NOT NULL
          AND tm.t_typ IN ('c', 'r', 't')
          AND a.attnum > 0
          AND NOT a.attisdropped
          AND ad.description LIKE '$:%'
    ),

    parsed_fields AS (
        SELECT
            owner_t_typ,
            owner_typ,
            owner_id,
            owner_name,

            pg_object_kind,
            type_oid,
            class_oid,

            attnum,

            fc[2]::a_attr_typ AS field_typ,
            fc[3]::text           AS field_id,
            field_name,
            fc[4]::text           AS field_type_id,
            CASE fc[5] WHEN 'true' THEN true WHEN 'false' THEN false ELSE NULL END AS included_in_representation,
            CASE fc[6] WHEN 'true' THEN true WHEN 'false' THEN false ELSE NULL END AS included_in_search_representation,
            coalesce(nullif(fc[7], ''), 'Auto') AS indexing,
            nullif(fc[8], '') AS use_for,
            coalesce(fc[9] = 'true', false) AS is_master,
            coalesce(fc[10] = 'true', false) AS deny_incomplete_values

        FROM raw_fields
    )

    SELECT
        f.owner_t_typ,
        f.owner_typ,
        f.owner_id,
        f.owner_name,

        f.field_typ,
        f.field_id,
        f.field_name,
        f.field_type_id,

        ft.t_typ       AS field_type_t_typ,
        ft.typ         AS field_type_typ,
        ft.type_name   AS field_type_name,
        f.included_in_representation,
        f.included_in_search_representation,
        f.indexing, f.use_for, f.is_master, f.deny_incomplete_values,

        f.pg_object_kind,

        f.type_oid,
        f.class_oid,
        f.attnum

    FROM parsed_fields f
    LEFT JOIN pg_temp.conf_next_types ft ON ft.id = f.field_type_id;

    -- The journal has synthetic metadata and a presentation of its own.
    -- An empty bootstrap does not have the required system domains yet.
    IF EXISTS (SELECT FROM pg_temp.conf_next_types) THEN
        PERFORM a_event_log_publish_read_model();
    END IF;

    -- Reject duplicate source keys before discarding matching rows. Otherwise
    -- an existing match can hide a second, conflicting definition in the diff.
    IF EXISTS (SELECT FROM pg_temp.conf_next_fields GROUP BY owner_id, field_id HAVING count(*) > 1) THEN
        RAISE unique_violation USING MESSAGE = 'Duplicate published field ID for owner', CONSTRAINT = 'a_type_field_map_pk';
    END IF;

    -- Remove obsolete versions before inserting replacements. A pair of
    -- renames can exchange unique names or OIDs. Compare the whole record
    -- (including NULLs), so a newly added map column participates as well.
    ANALYZE pg_temp.conf_next_fields(owner_id, field_id);
    CREATE TEMP TABLE conf_type_delta ON COMMIT DROP AS
    SELECT m.id AS old_id, n AS desired
    FROM a_type_map m FULL JOIN pg_temp.conf_next_types n ON n.id = m.id
    WHERE m IS DISTINCT FROM n;
    IF EXISTS (SELECT FROM pg_temp.conf_type_delta) THEN
        DELETE FROM a_type_map m USING pg_temp.conf_type_delta d WHERE m.id = d.old_id;
        INSERT INTO a_type_map SELECT (d.desired).* FROM pg_temp.conf_type_delta d
        WHERE (d.desired).id IS NOT NULL;
        ANALYZE a_type_map;
    END IF;

    CREATE TEMP TABLE conf_field_delta ON COMMIT DROP AS
    SELECT m.owner_id AS old_owner, m.field_id AS old_id, n AS desired
    FROM a_type_field_map m FULL JOIN pg_temp.conf_next_fields n
      ON n.owner_id = m.owner_id AND n.field_id = m.field_id
    WHERE m IS DISTINCT FROM n;
    IF EXISTS (SELECT FROM pg_temp.conf_field_delta) THEN
        DELETE FROM a_type_field_map m USING pg_temp.conf_field_delta d
        WHERE m.owner_id = d.old_owner AND m.field_id = d.old_id;
        INSERT INTO a_type_field_map SELECT (d.desired).* FROM pg_temp.conf_field_delta d
        WHERE (d.desired).owner_id IS NOT NULL;
        ANALYZE a_type_field_map;
    END IF;

    DROP TABLE pg_temp.conf_field_delta, pg_temp.conf_type_delta,
        pg_temp.conf_next_fields, pg_temp.conf_next_types;
END $refresh$;

-- Rebind restored catalog identities without removing application tables, views, grants or policies.
CREATE OR REPLACE PROCEDURE a_refresh_restored_type_map()
LANGUAGE plpgsql AS $restore$
DECLARE
    item record;
    saved_types jsonb;
    saved_functions jsonb;
    new_type oid;
    new_relation oid;
    new_presentation oid;
    new_function oid;
    runtime_signature text;
    temporary_create boolean := false;
BEGIN
    LOCK TABLE a_type_map, a_type_field_map, a_dynamic_view_map, a_generated_register_function_map IN EXCLUSIVE MODE;
    -- These SECURITY DEFINER helpers must execute with the application's RLS.
    -- Restoring with --no-owner can otherwise leave them owned by the DBA.
    FOREACH runtime_signature IN ARRAY ARRAY['a_execute_rls_info_register_statement(text,text)',
        'a_execute_rls_register_array_query(text,text,text[])','a_execute_rls_register_array_query(text,text,jsonb)',
        'a_execute_rls_list_query(text,uuid,text)','a_execute_rls_list_query(text,uuid,text,jsonb)'] LOOP
        SELECT oid INTO new_function FROM pg_proc
            WHERE oid=to_regprocedure(format('%I.%s',current_schema(),runtime_signature))
              AND prosecdef AND proowner<>'r1_runtime'::regrole;
        IF FOUND THEN
            IF NOT has_schema_privilege('r1_runtime',current_schema(),'CREATE') THEN
                EXECUTE format('GRANT CREATE ON SCHEMA %I TO r1_runtime',current_schema());
                temporary_create := true;
            END IF;
            EXECUTE format('ALTER FUNCTION %s OWNER TO r1_runtime',new_function::regprocedure);
        END IF;
    END LOOP;
    IF temporary_create THEN EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM r1_runtime',current_schema()); END IF;
    SELECT jsonb_agg(to_jsonb(m)) INTO saved_types FROM a_type_map m;
    SELECT jsonb_agg(to_jsonb(f)) INTO saved_functions FROM a_generated_register_function_map f;
    UPDATE a_type_map SET type_oid=NULL;
    DELETE FROM a_generated_register_function_map;
    FOR item IN SELECT * FROM jsonb_populate_recordset(NULL::a_type_map,saved_types) LOOP
        SELECT t.oid, nullif(t.typrelid,0) INTO STRICT new_type,new_relation
          FROM pg_type t WHERE t.typnamespace=(CASE WHEN item.typ::text='md_shared_scalar' THEN 'app' ELSE current_schema() END)::regnamespace
              AND t.typname=item.type_name;
        new_presentation := NULL;
        IF item.presentation_function_oid IS NOT NULL THEN
            new_presentation := format('%I.presentation(%I.%I)',current_schema(),current_schema(),item.type_name)::regprocedure;
        END IF;
        UPDATE a_type_map SET type_oid=CASE WHEN item.type_oid IS NOT NULL THEN new_type END,
            class_oid=CASE WHEN item.class_oid IS NOT NULL THEN new_relation END,
            presentation_function_oid=new_presentation WHERE id=item.id;
        UPDATE a_type_field_map SET type_oid=CASE WHEN type_oid IS NOT NULL THEN new_type END,
            class_oid=CASE WHEN class_oid IS NOT NULL THEN new_relation END,
            attnum=(SELECT a.attnum FROM pg_attribute a WHERE a.attrelid=new_relation
                AND a.attname=field_name AND a.attnum>0 AND NOT a.attisdropped)
            WHERE owner_id=item.id;
    END LOOP;
    FOR item IN SELECT * FROM a_dynamic_view_map LOOP
        IF item.source_kind='view' OR item.source_kind='register_virtual' AND item.source_sql IS NOT NULL THEN
            SELECT c.oid INTO STRICT new_relation FROM pg_class c WHERE c.relnamespace=current_schema()::regnamespace
                AND c.relkind='v' AND obj_description(c.oid,'pg_class')='R1 custom Dynamic View '||item.view_ref;
        ELSE
            SELECT class_oid INTO STRICT new_relation FROM a_type_map
                WHERE id=CASE WHEN item.source_kind='register_virtual' THEN item.register_result_type_id ELSE item.main_type_id END;
        END IF;
        UPDATE a_dynamic_view_map SET source_relation_oid=new_relation WHERE view_ref=item.view_ref;
    END LOOP;
    FOR item IN SELECT * FROM jsonb_populate_recordset(NULL::a_generated_register_function_map,saved_functions) LOOP
        IF to_jsonb(item)->>'function_identity' IS NOT NULL THEN
            new_function := (to_jsonb(item)->>'function_identity')::regprocedure;
        ELSE
            SELECT p.oid INTO STRICT new_function FROM pg_proc p
            JOIN a_type_map t ON t.id=item.source_type_id JOIN pg_class c ON c.oid=t.class_oid AND c.reltype=p.proargtypes[0]
            JOIN a_type_map r ON r.id=item.result_type_id JOIN pg_class rc ON rc.oid=r.class_oid AND rc.reltype=p.prorettype
            WHERE p.pronamespace=current_schema()::regnamespace AND p.proname=item.function_name AND p.proretset AND NOT p.prosecdef
              AND ((item.view_ref='00000000-0000-0000-0000-000000000000' AND p.pronargs=1)
                OR EXISTS (SELECT FROM a_dynamic_view_map v JOIN pg_rewrite w ON w.ev_class=v.source_relation_oid
                    JOIN pg_depend d ON d.classid='pg_rewrite'::regclass AND d.objid=w.oid
                    AND d.refclassid='pg_proc'::regclass AND d.refobjid=p.oid WHERE v.view_ref=item.view_ref));
        END IF;
        INSERT INTO a_generated_register_function_map
            SELECT * FROM jsonb_populate_record(NULL::a_generated_register_function_map,
                to_jsonb(item)||jsonb_build_object('function_oid',new_function));
    END LOOP;
    IF EXISTS (
        SELECT 1 FROM pg_proc
         WHERE pronamespace = current_schema()::regnamespace
           AND proname = 'a_refresh_balance_policy_projection'
           AND prokind = 'p' AND pronargs = 0
    ) THEN
        EXECUTE format('CALL %I.a_refresh_balance_policy_projection()', current_schema());
    END IF;
END;
$restore$;
REVOKE ALL ON PROCEDURE a_refresh_restored_type_map() FROM PUBLIC,r1_runtime;
