-- Run as owner on an isolated published schema first on search_path.
-- Requires 72 ordinary managed search / ordering indexes and an empty queue.
BEGIN;
SET LOCAL plpgsql.check_asserts = on;
SET LOCAL typeser.batch_indexes = 'on';
DO $test$
DECLARE
    names text[];
    definitions text[];
    markers text[];
    messages text[];
    revision bigint;
    n integer;
    target oid;
BEGIN
    SELECT pg_version + 1 INTO STRICT revision FROM a_runtime_publication WHERE singleton;
    ASSERT NOT EXISTS (SELECT FROM a_pending_representation_index);
    ASSERT NOT has_table_privilege('r1_runtime','a_pending_representation_index','SELECT,INSERT,UPDATE,DELETE');
    ASSERT NOT has_function_privilege('r1_runtime','a_build_representation_index_batch(bigint,integer)','EXECUTE');
    SELECT array_agg(name ORDER BY name), array_agg(def ORDER BY name), array_agg(marker ORDER BY name)
    INTO names, definitions, markers
    FROM (
        SELECT c.relname::text AS name, pg_get_indexdef(c.oid) AS def, obj_description(c.oid,'pg_class') AS marker
        FROM unnest(a_conf_representation_specs(NULL)) s
        JOIN pg_class c ON c.relnamespace = current_schema()::regnamespace AND c.relname::text = s->>'name'
        JOIN pg_index i ON i.indexrelid = c.oid
        WHERE s->>'batch_oid' IS NOT NULL AND NOT i.indisunique AND i.indisvalid AND i.indisready
        ORDER BY c.relname::text LIMIT 72
    ) wanted;
    ASSERT cardinality(names) = 72;
    EXECUTE format('DROP INDEX %I.%I', current_schema(), names[1]);
    CALL a_call_conf_publish_representation_indexes(messages);
    ASSERT to_regclass(format('%I.%I', current_schema(), names[1])) IS NOT NULL;
    ASSERT NOT EXISTS (SELECT FROM a_pending_representation_index), 'Small save must remain synchronous';

    FOR n IN 1..72 LOOP
        EXECUTE format('DROP INDEX %I.%I', current_schema(), names[n]);
    END LOOP;
    CALL a_call_conf_publish_representation_indexes(messages);
    ASSERT (SELECT count(*) FROM a_pending_representation_index WHERE pg_version = revision) = 72;
    ASSERT a_build_representation_index_batch(revision) = -1;
    UPDATE a_runtime_publication SET pg_version = revision WHERE singleton;
    ASSERT a_build_representation_index_batch(revision - 1) = -1;
    BEGIN
        PERFORM a_build_representation_index_batch(revision, 33);
        ASSERT false, 'Reject oversized batches';
    EXCEPTION WHEN raise_exception THEN
        ASSERT SQLERRM LIKE 'Expected a publication version%';
    END;
    ASSERT a_build_representation_index_batch(revision) = 32;
    ASSERT a_build_representation_index_batch(revision) = 32;
    ASSERT (SELECT count(*) FROM a_pending_representation_index) = 8;
    EXECUTE format('CREATE TABLE %I.%I (id int)', current_schema(), names[72]);
    BEGIN
        PERFORM a_build_representation_index_batch(revision);
        ASSERT false, 'Must not replace an unmanaged object';
    EXCEPTION WHEN duplicate_table OR duplicate_object THEN NULL;
    END;
    ASSERT to_regclass(format('%I.%I', current_schema(), names[64])) IS NOT NULL;
    ASSERT to_regclass(format('%I.%I', current_schema(), names[65])) IS NULL;
    ASSERT (SELECT count(*) FROM a_pending_representation_index) = 8, 'Failed batch must roll back all its builds';
    EXECUTE format('DROP TABLE %I.%I', current_schema(), names[72]);
    BEGIN
        UPDATE a_pending_representation_index SET request_hash = ''::bytea WHERE index_name = names[72];
        PERFORM a_build_representation_index_batch(revision);
        ASSERT false, 'Reject a changed request';
    EXCEPTION WHEN raise_exception THEN
        ASSERT SQLERRM LIKE 'Representation index target changed:%';
    END;
    ASSERT a_build_representation_index_batch(revision, 3) = 3;
    ASSERT a_build_representation_index_batch(revision) = 5;
    ASSERT a_build_representation_index_batch(revision) = 0;
    ASSERT NOT EXISTS (SELECT FROM a_pending_representation_index);
    FOR n IN 1..72 LOOP
        target := to_regclass(format('%I.%I', current_schema(), names[n]));
        ASSERT pg_get_indexdef(target) = definitions[n];
        ASSERT obj_description(target, 'pg_class') = markers[n];
        ASSERT (SELECT indisvalid AND indisready FROM pg_index WHERE indexrelid = target);
    END LOOP;
END $test$;
ROLLBACK;
