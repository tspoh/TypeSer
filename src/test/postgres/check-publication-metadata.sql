-- Run as schema owner on a disposable empty_template after runtime installation.
-- The deliberate stop isolates real DDL, comments and debug output from any
-- application-specific system types or generated procedures.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = empty_template, pg_temp;
SET LOCAL plpgsql.check_asserts = on;
DO $guard$
BEGIN
    ASSERT current_schema() = 'empty_template' AND NOT EXISTS (SELECT FROM a_type_map),
        'An unpublished disposable schema is required';
END $guard$;

CREATE OR REPLACE PROCEDURE a_call_conf_refresh_type_map() LANGUAGE plpgsql AS $stop$
BEGIN
    ASSERT col_description('test_enum'::regclass, 1) = '$:s:-2:104cf:true:false:Auto';
    ASSERT col_description('test_enum'::regclass, 2) = '$:d:-1:006a:::Auto';
    ASSERT col_description('test_pair'::regclass, 1) = '$:a:1:104cf:false::Auto';
    ASSERT col_description('test_pair'::regclass, 2) = '$:a:2:104cf:::No';
    RAISE EXCEPTION 'stop after publication comments';
END $stop$;

DO $test$
DECLARE
    actor a_ctx;
    result a_result;
    reply jsonb;
    debug boolean;
    payload jsonb := $payload${
      "schema_name":"empty_template",
      "types":[
        {"id":"104cf","typ":"md_string","t_typ":"d","new_base":"varchar(48)","new_name":"test_caption","attributes":[],"new_checks":[]},
        {"id":"006a","typ":"md_enum","t_typ":"f","new_base":"uuid","new_name":"test_enum$_ref","attributes":[],
         "new_checks":["check (VALUE::text ~ '006a$')"],"reference_type_ids":["1006a"]},
        {"id":"1006a","typ":"md_enum","t_typ":"t","new_name":"test_enum","new_checks":[],"attributes":[
          {"id":-1,"typ":"d","new_name":"ref$","new_type":"006a"},
          {"id":-2,"typ":"s","new_name":"description$","new_type":"104cf","included_in_representation":true,"included_in_search_representation":false,"indexing":"Auto"}
        ],"presentation_template":[],"predefined_values":[]},
        {"id":"105af","typ":"md_memory_object","t_typ":"c","new_name":"test_pair","new_checks":[],"attributes":[
          {"id":"1","typ":"a","new_name":"left$","new_type":"104cf","included_in_representation":false},
          {"id":2,"typ":"a","new_name":"right$","new_type":"104cf","indexing":"No"}
        ]}
      ],
      "triggers":[],"rls_policies":[],"configuration_pre_policies":[],
      "configuration_saved":[],"dynamic_views":[],"active_dynamic_views":[],"dynamic_query_value_roles":[],"trigger_dispatch_sql":"SELECT 1"
    }$payload$;
    bad jsonb;
    logs text[];
    command text;
BEGIN
    bad := jsonb_set(payload->'types','{0,new_base}','"uuid"');
    BEGIN
        PERFORM a_conf_validate_standard_fields(bad);
        ASSERT false, 'UUID caption was accepted';
    EXCEPTION WHEN raise_exception THEN
        ASSERT SQLERRM LIKE 'sys_uuid is unavailable%';
    END;
    bad := jsonb_set(payload->'types','{2,attributes,1,new_type}','"missing"');
    BEGIN
        PERFORM a_conf_validate_representation(bad);
        ASSERT false, 'Missing target silently removed a representation field';
    EXCEPTION WHEN raise_exception THEN
        ASSERT SQLERRM LIKE '%scalar-only representation%';
    END;
    FOREACH debug IN ARRAY ARRAY[true,false] LOOP
        actor.is_debug := debug;
        actor.proc := 'conf-save';
        result.failed := false;
        result.msg := ARRAY[a_message_wire('i','start')];
        BEGIN
            CALL a_call_conf(actor, result, payload, reply);
            -- Discard the transaction-local planner tables before the next trial.
            RAISE SQLSTATE 'ZX001';
        EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
        END;
        ASSERT result.failed AND result.msg[1] = a_message_wire('i','start');
        SELECT array_agg((substring(m FROM 3)::jsonb)->>'text' ORDER BY n) INTO logs
        FROM unnest(result.msg) WITH ORDINALITY messages(m,n);
        ASSERT logs[cardinality(logs)] LIKE '%stop after publication comments%phase=type-and-field-maps%', logs;
        ASSERT to_regclass('test_enum') IS NULL AND to_regtype('test_pair') IS NULL, 'Failed DDL persisted';
        IF debug THEN
            ASSERT (SELECT count(*) FROM unnest(logs) l WHERE l LIKE '%COMMENT ON COLUMN %') = 4;
            SELECT l INTO STRICT command FROM unnest(logs) l WHERE l LIKE '%COMMENT ON COLUMN test_pair."right$"%';
            ASSERT array_position(logs, command) < array_position(logs, 'SQL Error:P0001-stop after publication comments');
        ELSE
            ASSERT cardinality(logs) = 2, logs;
        END IF;
    END LOOP;
END $test$;
ROLLBACK;
