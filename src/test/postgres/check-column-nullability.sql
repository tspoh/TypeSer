-- Run after Save to PG in the selected disposable database.
-- psql -X -h localhost -p 5432 -d <test-db> -U <test-user> -v database=<test-db> \
--   -v schema=demo_typeser -v suite=demo -v stage=created -f src/test/postgres/check-column-nullability.sql
-- Suites empty/demo cover supplied models. Suite neutral requires an empty-derived
-- independent fixture with the exact objects/fields in the explicit matrix below:
-- nullability_probe: scalar, reference, scalar-array, single-union-array, ordinary
-- composite, full scalar/ref union, reference-only union, single_field union, tree.
-- nullability_tree_row is the tree's composite row type (label plus parent_id$).
-- Full union is a non-null composite even with all-null internal branches.
-- After the first run, retain its focus_table_oid. Change the neutral fixture's
-- scalar metadata (e.g. widen its string type), use ordinary Save to PG, then run:
--   -v schema=<fixture-schema> -v suite=neutral -v stage=rebuilt \
--   -v before_oid=<first-focus_table_oid> -f src/test/postgres/check-column-nullability.sql
-- The old/new heap OIDs must differ; saved data/refs and NULL branch values are
-- compared by the connected test alongside this catalog assertion.
\set ON_ERROR_STOP on
\if :{?database}
\else
  DO $$ BEGIN RAISE EXCEPTION 'Supply -v database=<disposable-test-database>'; END $$;
\endif
\if :{?schema}
\else
  DO $$ BEGIN RAISE EXCEPTION 'Supply -v schema=<disposable-test-schema>'; END $$;
\endif
\if :{?suite}
\else
  DO $$ BEGIN RAISE EXCEPTION 'Supply -v suite=empty|demo|neutral'; END $$;
\endif
\if :{?stage}
\else
  DO $$ BEGIN RAISE EXCEPTION 'Supply -v stage=created|rebuilt'; END $$;
\endif
\if :{?target_port}
\else
  \set target_port 5432
\endif
\if :{?before_oid}
\else
  \set before_oid 0
\endif

BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT format($statement$
DO $column_test$
DECLARE
    schema_name text := %L;
    suite_name text := %L;
    stage_name text := %L;
    old_oid_text text := %L;
    expected record;
    actual record;
    focus record;
    seed_valid boolean;
BEGIN
    IF current_database() <> %L OR inet_server_port() IS DISTINCT FROM %L::integer
       OR host(inet_server_addr()) NOT IN ('127.0.0.1','::1') THEN
        RAISE EXCEPTION 'Column test requires the selected disposable database and loopback port';
    END IF;
    IF schema_name !~ '^[a-z][a-z0-9_]*$' OR suite_name NOT IN ('empty','demo','neutral')
       OR stage_name NOT IN ('created','rebuilt') OR old_oid_text !~ '^[0-9]+$' THEN
        RAISE EXCEPTION 'Invalid explicit column-test inputs';
    END IF;

    FOR expected IN
        SELECT * FROM (VALUES
            ('all','app_user','ref$',true,'r'),
            ('all','app_user','version$',true,'r'),
            ('all','app_user','description$',true,'r'),
            ('all','app_user','predefined_name$',false,'r'),
            ('demo','demo_request','version$',true,'r'),
            ('demo','demo_request','description$',true,'r'),
            ('demo','demo_request','state$',true,'r'),
            ('demo','demo_request','requested_by$',true,'r'),
            ('demo','demo_request','predefined_name$',false,'r'),
            ('demo','demo_request_state','version$',true,'r'),
            ('demo','demo_request_permission','user$',true,'r'),
            ('demo','demo_request_permission','can_edit_requests$',true,'r'),
            ('neutral','nullability_probe','version$',true,'r'),
            ('neutral','nullability_probe','predefined_name$',false,'r'),
            ('neutral','nullability_probe','scalar$',true,'r'),
            ('neutral','nullability_probe','reference$',true,'r'),
            ('neutral','nullability_probe','array$',true,'r'),
            ('neutral','nullability_probe','union_array$',true,'r'),
            ('neutral','nullability_probe','composite$',true,'r'),
            ('neutral','nullability_probe','full_union$',true,'r'),
            ('neutral','nullability_probe','reference_union$',false,'r'),
            ('neutral','nullability_probe','single_field$',false,'r'),
            ('neutral','nullability_probe','tree$',true,'r'),
            ('neutral','nullability_tree_row','parent_id$',false,'c'),
            ('neutral','nullability_tree_row','label$',false,'c')
        ) AS cases(suite,relation_name,column_name,required,relation_kind)
        WHERE suite IN ('all',suite_name)
    LOOP
        SELECT a.attnotnull, c.relkind::text AS relation_kind INTO actual
        FROM pg_namespace n JOIN pg_class c ON c.relnamespace=n.oid
        JOIN pg_attribute a ON a.attrelid=c.oid
        WHERE n.nspname=schema_name AND c.relname=expected.relation_name
          AND a.attname=expected.column_name AND a.attnum>0 AND NOT a.attisdropped;
        IF NOT FOUND THEN RAISE EXCEPTION 'Missing expected column: %%.%%.%%',
            schema_name,expected.relation_name,expected.column_name; END IF;
        IF actual.attnotnull IS DISTINCT FROM expected.required
           OR actual.relation_kind IS DISTINCT FROM expected.relation_kind THEN
            RAISE EXCEPTION 'Wrong column contract: %%.%%.%%; expected NOT NULL %%, kind %%; got %%',
                schema_name,expected.relation_name,expected.column_name,
                expected.required,expected.relation_kind,row_to_json(actual);
        END IF;
    END LOOP;

    EXECUTE format('SELECT count(*)=1 AND bool_and(u."version$"=0 AND u."predefined_name$" IS NULL) '
        'FROM %%I.app_user u JOIN %%I.a_auth_user a ON u."ref$"::uuid=a.id::uuid '
        'WHERE a.email=''1@localhost'' AND a.dba IS TRUE',schema_name,schema_name)
        INTO seed_valid;
    IF seed_valid IS DISTINCT FROM true THEN RAISE EXCEPTION 'Initial DBA1 application-user version0/ref is not preserved'; END IF;

    SELECT c.oid,c.relfilenode INTO STRICT focus FROM pg_class c
        JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname=schema_name AND c.relname=
            CASE WHEN suite_name='neutral' THEN 'nullability_probe' ELSE 'app_user' END;
    IF stage_name='rebuilt' AND (old_oid_text='0' OR focus.oid::text=old_oid_text) THEN
        RAISE EXCEPTION 'Expected an actual shadow heap rebuild, not a repeated catalog read';
    END IF;
    RAISE NOTICE 'column-nullability PASS: %%',
        json_build_object('schema',schema_name,'suite',suite_name,'stage',stage_name,
                          'focus_table_oid',focus.oid,'relfilenode',focus.relfilenode);
END;
$column_test$;
$statement$, :'schema', :'suite', :'stage', :'before_oid', :'database', :'target_port') \gexec
ROLLBACK;
