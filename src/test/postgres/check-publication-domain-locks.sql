-- Run with ON_ERROR_STOP in a disposable application schema.
BEGIN;
SET LOCAL plpgsql.check_asserts = on;
CREATE DOMAIN __tmp_domain_norm AS integer;
CREATE TEMP TABLE domain_probe_guard (n __tmp_domain_norm) ON COMMIT DROP;
DO $test$
DECLARE
    start_count integer;
    end_count integer;
    normalized text[];
BEGIN
    PERFORM a_domain_normalize('integer',ARRAY['CHECK (VALUE >= 0)']);
    SELECT count(*) INTO start_count FROM pg_locks
        WHERE pid=pg_backend_pid() AND locktype='object'
          AND classid IN ('pg_type'::regclass,'pg_constraint'::regclass);
    FOR i IN 1..100 LOOP
        normalized := a_domain_normalize('int4',ARRAY[format('CHECK (VALUE >= %s)',i)]);
        ASSERT normalized[1]='integer' AND cardinality(normalized)=2
            AND normalized[2]=format('CHECK (VALUE >= %s)',i);
    END LOOP;
    SELECT count(*) INTO end_count FROM pg_locks
        WHERE pid=pg_backend_pid() AND locktype='object'
          AND classid IN ('pg_type'::regclass,'pg_constraint'::regclass);
    ASSERT start_count=end_count, 'Probe domain locks accumulated';
    ASSERT to_regtype('pg_temp.__tmp_domain_norm') IS NULL;
    ASSERT (SELECT atttypid='__tmp_domain_norm'::regtype FROM pg_attribute
        WHERE attrelid='pg_temp.domain_probe_guard'::regclass AND attname='n');
    BEGIN
        PERFORM a_domain_normalize('int4',ARRAY['CHECK (unknown_column > 0)']);
        ASSERT false, 'Invalid CHECK was silently accepted';
    EXCEPTION WHEN undefined_column THEN NULL;
    END;
END $test$;
ROLLBACK;
