-- Run in a disposable database restored from a published demo's custom-format dump.
BEGIN;
SET LOCAL search_path=demo_typeser,pg_temp;
ALTER FUNCTION a_execute_rls_register_array_query(text,text,text[]) OWNER TO CURRENT_USER;
CALL a_refresh_restored_type_map();
CREATE TEMP TABLE original_types AS SELECT * FROM a_type_map;
CREATE TEMP TABLE original_functions AS SELECT * FROM a_generated_register_function_map;
CREATE TEMP TABLE original_fields AS SELECT * FROM a_type_field_map;
DO $swap$
DECLARE ids text[]; funcs oid[]; v uuid;
BEGIN
    SELECT array_agg(id) INTO ids FROM (SELECT id FROM a_type_map WHERE type_oid IS NOT NULL ORDER BY id LIMIT 2) t;
    ASSERT cardinality(ids)=2;
    UPDATE a_type_map SET type_oid=NULL WHERE id=ANY(ids);
    UPDATE a_type_map SET type_oid=(SELECT type_oid FROM original_types WHERE id=ids[2]) WHERE id=ids[1];
    UPDATE a_type_map SET type_oid=(SELECT type_oid FROM original_types WHERE id=ids[1]) WHERE id=ids[2];
    SELECT view_ref,(array_agg(function_oid ORDER BY function_oid))[1:2] INTO STRICT v,funcs
        FROM original_functions GROUP BY view_ref HAVING count(*)>=2 LIMIT 1;
    DELETE FROM a_generated_register_function_map WHERE view_ref=v AND function_oid=ANY(funcs);
    INSERT INTO a_generated_register_function_map
        SELECT f.* FROM original_functions old CROSS JOIN LATERAL jsonb_populate_record(NULL::a_generated_register_function_map,
            to_jsonb(old)||jsonb_build_object('function_oid',CASE WHEN old.function_oid=funcs[1] THEN funcs[2] ELSE funcs[1] END)) f
        WHERE old.view_ref=v AND old.function_oid=ANY(funcs);
    UPDATE a_type_field_map SET attnum=attnum+100;
END $swap$;
CALL a_refresh_restored_type_map();
DO $verify$
DECLARE v record;
BEGIN
    ASSERT (SELECT proowner='r1_runtime'::regrole FROM pg_proc WHERE oid='a_execute_rls_register_array_query(text,text,text[])'::regprocedure);
    ASSERT NOT EXISTS (TABLE original_types EXCEPT TABLE a_type_map);
    ASSERT NOT EXISTS (TABLE original_functions EXCEPT TABLE a_generated_register_function_map);
    ASSERT NOT EXISTS (TABLE original_fields EXCEPT TABLE a_type_field_map);
    ASSERT NOT EXISTS (SELECT FROM a_dynamic_view_map d JOIN a_type_map m ON m.id=d.register_result_type_id
        WHERE d.source_kind='register_virtual' AND d.source_sql IS NULL AND d.source_relation_oid IS DISTINCT FROM m.class_oid);
    ASSERT NOT EXISTS (SELECT FROM a_dynamic_view_map d WHERE d.source_kind='register_virtual' AND d.source_sql IS NOT NULL
        AND obj_description(d.source_relation_oid,'pg_class') IS DISTINCT FROM 'R1 custom Dynamic View '||d.view_ref::text);
    FOR v IN SELECT DISTINCT source_type_id,function_name FROM a_generated_register_function_map
        WHERE function_name IN ('balance','turnovers') AND view_ref='00000000-0000-0000-0000-000000000000' LOOP
        EXECUTE format('SELECT * FROM %I(NULL::%s) LIMIT 1',v.function_name,
            (SELECT class_oid::regclass FROM a_type_map WHERE id=v.source_type_id));
    END LOOP;
END $verify$;
ROLLBACK;

-- Reproduce a --no-owner restore under an ordinary schema owner. The role,
-- memberships, schema ownership and grants below are rolled back together.
BEGIN;
SET LOCAL search_path=demo_typeser,pg_temp;
CREATE ROLE restore_owner_fixture NOSUPERUSER;
GRANT r1_runtime TO restore_owner_fixture;
ALTER SCHEMA demo_typeser OWNER TO restore_owner_fixture;
GRANT USAGE ON SCHEMA app TO restore_owner_fixture;
GRANT ALL ON a_type_map,a_type_field_map,a_dynamic_view_map,a_generated_register_function_map TO restore_owner_fixture;
GRANT EXECUTE ON PROCEDURE a_refresh_restored_type_map() TO restore_owner_fixture;
ALTER FUNCTION a_execute_rls_register_array_query(text,text,text[]) OWNER TO restore_owner_fixture;
REVOKE CREATE ON SCHEMA demo_typeser FROM r1_runtime;
SET LOCAL ROLE restore_owner_fixture;
CALL a_refresh_restored_type_map();
DO $$ BEGIN
    ASSERT NOT has_schema_privilege('r1_runtime',current_schema(),'CREATE');
    ASSERT (SELECT proowner='r1_runtime'::regrole FROM pg_proc WHERE oid='a_execute_rls_register_array_query(text,text,text[])'::regprocedure);
END $$;
GRANT CREATE ON SCHEMA demo_typeser TO r1_runtime;
ALTER FUNCTION a_execute_rls_register_array_query(text,text,text[]) OWNER TO restore_owner_fixture;
CALL a_refresh_restored_type_map();
DO $$ BEGIN ASSERT has_schema_privilege('r1_runtime',current_schema(),'CREATE'); END $$;
ROLLBACK;
