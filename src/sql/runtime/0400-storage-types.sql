-- Persistent runtime types belong to the selected configuration schema.
-- PG snapshot comparison check: comments are part of the published platform text.
-- Never DROP them during a repeatable runtime update.
CREATE TABLE IF NOT EXISTS a_runtime_publication (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    pg_version bigint NOT NULL CHECK (pg_version > 0)
);

-- A confirmed publication may still need optional search/order indexes.
-- Store identities and fingerprints only, never executable SQL.
CREATE TABLE IF NOT EXISTS a_pending_representation_index (
    index_name text PRIMARY KEY,
    pg_version bigint NOT NULL CHECK (pg_version > 0),
    table_name text NOT NULL,
    table_oid oid NOT NULL,
    request_hash bytea NOT NULL
);
REVOKE ALL ON TABLE a_pending_representation_index FROM PUBLIC, r1_runtime;

-- Disposable evidence for repeat publication. A full installation never
-- inherits evidence from an earlier set of routines or a restored database.
DROP TABLE IF EXISTS a_runtime_installation;
CREATE TABLE a_runtime_installation (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    scripts_hash text NOT NULL,
    routine_versions jsonb NOT NULL,
    catalog_hash text,
    published_version bigint
);
DROP TABLE IF EXISTS a_presentation_cache;
CREATE TABLE a_presentation_cache (
    argument_type oid PRIMARY KEY,
    function_oid oid NOT NULL UNIQUE,
    function_version xid NOT NULL,
    function_tuple tid NOT NULL,
    definition_sql text NOT NULL
);
REVOKE ALL ON a_runtime_installation, a_presentation_cache FROM PUBLIC, r1_runtime;

-- Entry points publish independently. Both tables survive Save to PG routine replacement.
CREATE TABLE IF NOT EXISTS a_runtime_site_publication (
    entry_point_id integer PRIMARY KEY,
    deploy_version bigint NOT NULL CHECK (deploy_version > 0),
    deployed_pg_version bigint NOT NULL CHECK (deployed_pg_version > 0),
    bundle_id uuid NOT NULL,
    published_at timestamptz,
    git_sha text CHECK (git_sha ~ '^([0-9a-f]{40}|[0-9a-f]{64})$'),
    CHECK ((published_at IS NULL) = (git_sha IS NULL))
);
DO $storage$
DECLARE
    item record;
    type_oid oid;
    actual_labels text[];
BEGIN
    IF current_schema() IS NULL OR current_schema() IN ('app', 'pg_catalog', 'information_schema')
       OR left(current_schema(), 3) = 'pg_' THEN
        RAISE EXCEPTION 'Select an existing configuration schema before installing runtime SQL';
    END IF;
    CREATE TEMP TABLE a_init_type_check (value boolean) ON COMMIT DROP;
    FOR item IN SELECT * FROM (VALUES
        ('a_request_mode_enum', ARRAY['www','auth','dba','dev','corp']),
        ('a_auth_vendor_enum', ARRAY['google','apple','microsoft','debug']),
        ('a_type_typ', ARRAY['md_boolean','md_number','md_string','md_temporal','md_ref_union','md_scalar_ref_union','md_memory_object','md_site','md_catalog','md_document','md_enum','md_characteristic_type_plan','md_settings','md_info_register','md_accumulation_register','md_turnover_register','md_blob','md_independent_info_register','md_exchange_plan','md_chart_of_accounts','md_accounting_register']),
        ('a_t_typ', ARRAY['d','f','u','s','c','r','t']),
        ('a_attr_typ', ARRAY['s','a','e','t','d','i','r','q'])
    ) AS definitions(type_name, labels)
    LOOP
        IF item.type_name = 'a_type_typ' AND EXISTS (SELECT FROM a_solution_scalar) THEN
            item.labels := array_append(item.labels, 'md_shared_scalar');
        END IF;
        SELECT t.oid INTO type_oid FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = current_schema() AND t.typname = item.type_name;
        IF type_oid IS NULL THEN
            EXECUTE format('CREATE TYPE %I.%I AS ENUM (%s)', current_schema(), item.type_name,
                (SELECT string_agg(quote_literal(label), ',') FROM unnest(item.labels) AS label));
        ELSE
            SELECT array_agg(enumlabel::text ORDER BY enumsortorder) INTO actual_labels
            FROM pg_enum WHERE enumtypid = type_oid;
            IF actual_labels IS DISTINCT FROM item.labels THEN
                IF item.type_name = 'a_type_typ' THEN
                    RAISE EXCEPTION 'Runtime enum a_type_typ is incompatible'
                        USING HINT = 'Check the ordered labels and scalar declarations. See docs/operations.md for explicit exchange and accounting migrations.';
                END IF;
                RAISE EXCEPTION 'Runtime enum % requires configuration schema recreation', item.type_name;
            END IF;
        END IF;
    END LOOP;
    FOR item IN SELECT * FROM (VALUES
        ('a_table_id_domain', 'text', 'VALUE ~ ''^[0-9a-f]{4}$'''),
        ('a_auth_user_uuid', 'uuid', 'RIGHT(VALUE::text, 4) = ''0001'''),
        ('a_session_uuid', 'uuid', 'RIGHT(VALUE::text, 4) = ''0002'''),
        ('a_site_ref', 'uuid', NULL)
    ) AS definitions(type_name, base_name, check_sql)
    LOOP
        SELECT t.oid INTO type_oid FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = current_schema() AND t.typname = item.type_name;
        IF type_oid IS NULL THEN
            EXECUTE format('CREATE DOMAIN %I.%I AS %s%s', current_schema(), item.type_name,
                item.base_name, CASE WHEN item.check_sql IS NULL THEN ''
                    ELSE format(' CONSTRAINT %I CHECK (%s)', item.type_name || '_check', item.check_sql) END);
        ELSIF NOT EXISTS (SELECT 1 FROM pg_type WHERE oid = type_oid AND typtype = 'd'
            AND typbasetype = to_regtype('pg_catalog.' || item.base_name) AND typtypmod = -1
            AND NOT typnotnull AND typdefault IS NULL) THEN
            RAISE EXCEPTION 'Runtime domain % requires configuration schema recreation', item.type_name;
        END IF;
        -- Compare a parsed expected constraint, including its expression, without changing the stored domain.
        EXECUTE format('CREATE DOMAIN pg_temp.a_expected_domain AS %s%s', item.base_name,
            CASE WHEN item.check_sql IS NULL THEN '' ELSE ' CHECK (' || item.check_sql || ')' END);
        IF (SELECT array_agg(pg_get_constraintdef(oid) ORDER BY pg_get_constraintdef(oid))
            FROM pg_constraint WHERE contypid = to_regtype(format('%I.%I', current_schema(), item.type_name)))
           IS DISTINCT FROM
           (SELECT array_agg(pg_get_constraintdef(oid) ORDER BY pg_get_constraintdef(oid))
            FROM pg_constraint WHERE contypid = to_regtype('pg_temp.a_expected_domain')) THEN
            RAISE EXCEPTION 'Runtime domain % constraints require configuration schema recreation', item.type_name;
        END IF;
        DROP DOMAIN pg_temp.a_expected_domain;
    END LOOP;
    DROP TABLE pg_temp.a_init_type_check;
END;
$storage$;

-- Installed runtime declaration, not bootstrap/storage provenance.
CREATE FUNCTION a_runtime_contract() RETURNS text
LANGUAGE sql IMMUTABLE
AS $contract$SELECT 'typeser-v2/0.1/storage-1/runtime-1'::text$contract$;
