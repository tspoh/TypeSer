-- Run as the publication owner in an isolated published schema on search_path.
-- Compare membership predicates on actual list SQL, with the one runtime role.
-- All permission data below is synthetic. No business rules belong in the compiler.
-- SET client_min_messages = debug1 before including this test to print JSON plans.
-- Pass -v large_scope=1 to psql for the 10,000-organization comparison.
\if :{?large_scope}
\set scope_width 10000
\else
\set scope_width 100
\endif
BEGIN;
SET LOCAL plpgsql.check_asserts = on;
CREATE TEMP TABLE scope_right (id int PRIMARY KEY, parent int, folder boolean NOT NULL);
CREATE TEMP TABLE scope_member (subject uuid, grp int, PRIMARY KEY (subject, grp));
CREATE TEMP TABLE scope_grant (grp int, permission int, org int, PRIMARY KEY (grp, permission, org));
CREATE TEMP TABLE scope_doc (id uuid PRIMARY KEY, org int NOT NULL, stamp int NOT NULL);
INSERT INTO scope_right VALUES (1,NULL,true), (2,1,false), (3,1,false);
INSERT INTO scope_member VALUES
    ('00000000-0000-0000-0000-000000010001',1),
    ('00000000-0000-0000-0000-000000010001',2),
    ('00000000-0000-0000-0000-000000020001',3);
-- Direct members of groups 1 and 2 have two distinct grants to leaf 2.
-- An overlap must not double the sum. A folder and a sibling grant nothing.
INSERT INTO scope_grant VALUES (1,2,11),(2,2,11),(2,2,18),(1,1,19),(1,3,20),(3,2,55);
INSERT INTO scope_member VALUES ('00000000-0000-0000-0000-000000050001',5);
INSERT INTO scope_grant SELECT 5,2,i FROM generate_series(0,:scope_width-1) i;
INSERT INTO scope_doc SELECT md5(i::text)::uuid, i % :scope_width, i FROM generate_series(1,50000) i;
CREATE INDEX scope_doc_filter ON scope_doc(org, stamp DESC NULLS LAST, id);
CREATE INDEX scope_doc_order ON scope_doc(stamp DESC NULLS LAST, id);
ANALYZE scope_right;
ANALYZE scope_member;
ANALYZE scope_grant;
ANALYZE scope_doc;
GRANT SELECT ON scope_doc TO r1_runtime;
ALTER TABLE scope_doc ENABLE ROW LEVEL SECURITY;

-- A caller may see its own allowed organization IDs, never the full grant register.
-- Overlap between two groups is intentional. A membership test must not multiply rows.
CREATE TEMP VIEW scope_allowed WITH (security_barrier=true) AS
SELECT g.org FROM pg_temp.scope_member m
JOIN pg_temp.scope_grant g USING (grp)
JOIN pg_temp.scope_right p ON p.id=g.permission
WHERE m.subject=a_current_user_ref() AND p.id=2 AND NOT p.folder;
GRANT SELECT ON scope_allowed TO r1_runtime;

-- Configuration-owned logic, analogous to a set of accessible enterprises.
-- The fixture owner reads the grants, the runtime role can only ask about itself.
CREATE FUNCTION pg_temp.scope_orgs() RETURNS int[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path FROM CURRENT AS $scope$
    SELECT ARRAY(SELECT DISTINCT g.org FROM pg_temp.scope_member m
                 JOIN pg_temp.scope_grant g USING (grp)
                 JOIN pg_temp.scope_right p ON p.id=g.permission
                 WHERE m.subject=a_current_user_ref() AND p.id=2 AND NOT p.folder)
$scope$;
REVOKE ALL ON FUNCTION pg_temp.scope_orgs() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pg_temp.scope_orgs() TO r1_runtime;
CREATE FUNCTION pg_temp.scope_readable(org_id int) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path FROM CURRENT AS $scope$
    SELECT org_id = ANY(pg_temp.scope_orgs())
$scope$;
REVOKE ALL ON FUNCTION pg_temp.scope_readable(int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pg_temp.scope_readable(int) TO r1_runtime;
CREATE POLICY scope_read ON scope_doc FOR SELECT TO r1_runtime USING (false);

DO $probe$
DECLARE
    ctx a_ctx;
    statement_sql text;
    policy_sql text;
    identity_number int;
    expected_ids jsonb;
    visible_orgs int[];
    response jsonb;
    org_count int := (SELECT count(*) FROM pg_temp.scope_grant WHERE grp=5);
    expected_count int;
    expected_sum bigint;
    plan jsonb;
    actual_count int;
BEGIN
    ASSERT NOT has_table_privilege('r1_runtime','pg_temp.scope_grant','SELECT');
    statement_sql := a_list_window_query_expanded(
        jsonb_build_object('1','00000000-0000-0000-0000-00000001'||a_www_type_suffix_from_code(-1430),'4',50),
        'pg_temp.scope_doc r','r.stamp > 100','to_jsonb(r.id)','to_jsonb(r.id)','true',
        'to_jsonb(r.org)','NULL::jsonb',
        '[{"expr":"r.stamp","direction":" DESC NULLS LAST"},{"expr":"r.id","slot":"key","direction":" ASC","native_type":"uuid"}]',
        true,'false',false,', r.stamp AS __c0',NULL,NULL,'jsonb_build_array(sum(b.__c0))');
    FOREACH policy_sql IN ARRAY ARRAY[
        'pg_temp.scope_readable(org)',
        'EXISTS (SELECT FROM pg_temp.scope_allowed a WHERE a.org=scope_doc.org)',
        'org IN (SELECT org FROM pg_temp.scope_allowed)',
        'org IN (SELECT unnest(pg_temp.scope_orgs()))',
        'org = ANY((SELECT pg_temp.scope_orgs())::int[])'
    ] LOOP
        -- The wide comparison exercises set predicates only.
        IF org_count=10000 AND policy_sql='pg_temp.scope_readable(org)' THEN CONTINUE; END IF;
        EXECUTE format('ALTER POLICY scope_read ON pg_temp.scope_doc USING (%s)',policy_sql);
        FOR identity_number IN 1..5 LOOP
            IF identity_number = 4 THEN
                -- Same identity as the first iteration, after losing both groups.
                DELETE FROM pg_temp.scope_member WHERE grp IN (1,2);
            END IF;
            ctx.current_user_ref := ('00000000-0000-0000-0000-0000000' ||
                CASE WHEN identity_number=4 THEN 1 ELSE identity_number END || '0001')::uuid;
            ctx.real_user_ref := ctx.current_user_ref;
            CALL a_set_user_context(ctx);
            visible_orgs := CASE identity_number WHEN 1 THEN ARRAY[11,18] WHEN 2 THEN ARRAY[55]
                WHEN 5 THEN ARRAY(SELECT generate_series(0,org_count-1)) ELSE '{}'::int[] END;
            SELECT count(*),sum(stamp) INTO expected_count,expected_sum
            FROM pg_temp.scope_doc WHERE stamp>100 AND org=ANY(visible_orgs);
            SELECT coalesce(jsonb_agg(id ORDER BY stamp DESC, id),'[]') INTO expected_ids
            FROM (SELECT id,stamp FROM pg_temp.scope_doc WHERE stamp>100 AND org=ANY(visible_orgs)
                  ORDER BY stamp DESC, id LIMIT 50) page;
            SELECT e.row_count,e.rows INTO actual_count,response
            FROM a_execute_rls_list_query(statement_sql,NULL,current_schema(),'{}'::jsonb) e;
            ASSERT actual_count=least(50,expected_count);
            ASSERT response->'report'=jsonb_build_array(expected_count,jsonb_build_array(expected_sum));
            ASSERT response#>>'{window,2}'=(expected_count-actual_count)::text;
            ASSERT (SELECT coalesce(jsonb_agg(v->'key' ORDER BY n),'[]')
                    FROM jsonb_array_elements(response->'rows') WITH ORDINALITY t(v,n))=expected_ids;
            IF identity_number IN (1,5) AND current_setting('client_min_messages') = 'debug1' THEN
                EXECUTE 'SET LOCAL ROLE r1_runtime';
                EXECUTE 'EXPLAIN (ANALYZE,BUFFERS,TIMING OFF,FORMAT JSON) '||statement_sql INTO plan;
                EXECUTE 'RESET ROLE';
                RAISE DEBUG 'scope plan % % %',identity_number,policy_sql,plan;
            END IF;
        END LOOP;
        INSERT INTO scope_member VALUES ('00000000-0000-0000-0000-000000010001',1),
                                        ('00000000-0000-0000-0000-000000010001',2);
    END LOOP;
END $probe$;
ROLLBACK;
\unset scope_width
