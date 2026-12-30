-- Run against a disposable published empty_template as its schema owner.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = empty_template, pg_temp;
SET LOCAL plpgsql.check_asserts = on;

DO $diagnostics$
DECLARE
    actor a_ctx;
    result a_result;
    reply jsonb;
    payload jsonb;
    msg text;
BEGIN
    actor.is_debug := false;
    actor.proc := 'conf-save';

    -- Missing reports is valid. Reject explicit non-arrays before preparing storage.
    INSERT INTO a_skd_report_map(site,report_code,type_code,report_name,query_sql)
    VALUES ('00000000-0000-0000-0000-000000000001','retained',901,'Retained','SELECT 1');
    INSERT INTO a_capability_report(site,code,report_code)
    VALUES ('00000000-0000-0000-0000-000000000001',901,'retained');
    FOR payload IN SELECT value FROM jsonb_array_elements('[null, {}, false, "bad"]') LOOP
        result := NULL;
        result.failed := false;
        BEGIN
            CALL a_call_conf(actor, result, jsonb_build_object(
                'schema_name',current_schema(), 'types','[]'::jsonb, 'reports',payload,
                'triggers','[]'::jsonb, 'rls_policies','[]'::jsonb, 'configuration_pre_policies','[]'::jsonb,
                'configuration_saved','[]'::jsonb, 'dynamic_views','[]'::jsonb, 'active_dynamic_views','[]'::jsonb,
                'dynamic_query_value_roles','[]'::jsonb, 'trigger_dispatch_sql','SELECT 1'
            ), reply);
            ASSERT false, 'Malformed reports reached configuration publication';
        EXCEPTION WHEN raise_exception THEN
            ASSERT SQLERRM = 'Configuration reports must be a JSON array', SQLERRM;
        END;
        ASSERT EXISTS (
            SELECT FROM a_skd_report_map m JOIN a_capability_report c USING (site,report_code)
            WHERE m.report_code = 'retained' AND c.code = m.type_code AND m.type_code = 901
        ), 'Invalid reports changed published reports or permissions';
    END LOOP;

    result.failed := false;
    -- A malformed storage prefix fails inside the same guarded block as DDL.
    CALL a_call_conf(actor, result, '{
        "schema_name":"empty_template","types":[{"t_typ":"d","typ":"md_string","id":"badid",
        "new_name":"bad_domain","new_checks":[],"attributes":[]}],
        "triggers":[],"rls_policies":[],"configuration_pre_policies":[],"configuration_saved":[],
        "dynamic_views":[],"active_dynamic_views":[],"dynamic_query_value_roles":[],"trigger_dispatch_sql":"SELECT 1"
    }', reply);
    msg := array_to_string(result.msg,' ');
    ASSERT result.failed AND msg LIKE '%Configuration SQL Error:%invalid hexadecimal%phase=validate pid=' || pg_backend_pid() || '%', msg;
    ASSERT msg NOT LIKE '%hint=max_locks%', msg;

    actor.proc := 'conf-save-finalize';
    result := NULL;
    result.failed := false;
    payload := jsonb_build_object('configuration_saved', jsonb_build_array(jsonb_build_object(
        'file_name','test-on_configuration_saved.sql',
        'sql', $script$DO $fault$ BEGIN
            ASSERT a_tx_publication_exclusive(), 'missing schema fence inside publication';
            RAISE EXCEPTION USING ERRCODE='53200', MESSAGE='out of shared memory',
                HINT='increase max_locks_per_transaction (private_hint)', DETAIL='private_detail';
        END $fault$ /* private_sql */$script$)));
    CALL a_call_conf_finalize(actor, result, payload, reply);
    ASSERT NOT a_tx_publication_exclusive(), 'finalize leaked its lock scope after rollback';
    msg := array_to_string(result.msg,' ');
    ASSERT result.failed AND msg LIKE '%Configuration finalize SQL Error:53200-%phase=configuration-saved pid='
        || pg_backend_pid() || '%hint=max_locks_per_transaction detail=withheld]%', msg;
    ASSERT msg NOT LIKE '%private_%', msg;

    msg := a_conf_error_location('shadow','other hint','',
        E'SQL statement "SELECT private_data"\nPL/pgSQL function a_conf_restructure_shadow(a_ctx,a_result,jsonb) line 123 at EXECUTE');
    ASSERT msg = format(' [phase=shadow pid=%s at=a_conf_restructure_shadow:123 hint=withheld]',pg_backend_pid()), msg;
END $diagnostics$;
ROLLBACK;
