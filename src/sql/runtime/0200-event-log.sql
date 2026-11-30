-- Legacy typed SQL read model, retained until authorized file-read adaptation.
-- New registration events go to FileJournal; this table is not a file projection.
-- GUID references intentionally have no object/user FK: audit must survive deletion and rollback.
DO $audit_ref$
BEGIN
    IF to_regtype(format('%I.a_event_log_ref', current_schema())) IS NULL THEN
        CREATE DOMAIN a_event_log_ref AS uuid CHECK (right(VALUE::text, 4) = 'f830');
    END IF;
END;
$audit_ref$;
CREATE TABLE IF NOT EXISTS a_event_log (
    ref$ a_event_log_ref PRIMARY KEY,
    version$ bigint NOT NULL DEFAULT 1 CHECK (version$ > 0),
    occurred_at timestamptz NOT NULL,
    event text NOT NULL,
    level smallint NOT NULL CHECK (level BETWEEN 1 AND 4),
    transaction_mode smallint NOT NULL CHECK (transaction_mode IN (1, 2)),
    transaction_status smallint NOT NULL CHECK (transaction_status BETWEEN 1 AND 4),
    transaction_id xid8,
    real_user_ref uuid,
    current_user_ref uuid,
    real_user_presentation text NOT NULL DEFAULT '',
    current_user_presentation text NOT NULL DEFAULT '',
    object_ref uuid,
    data_presentation text NOT NULL DEFAULT '',
    data_presentation_before text NOT NULL DEFAULT '',
    comment text NOT NULL DEFAULT '',
    request_id uuid,
    session_id uuid,
    application text NOT NULL DEFAULT '',
    site uuid,
    operation text NOT NULL DEFAULT '',
    source_lsn pg_lsn NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS a_event_log_time_idx ON a_event_log (occurred_at DESC, ref$);
CREATE INDEX IF NOT EXISTS a_event_log_object_idx ON a_event_log (object_ref, occurred_at DESC);
CREATE INDEX IF NOT EXISTS a_event_log_user_idx ON a_event_log (current_user_ref, occurred_at DESC);
CREATE INDEX IF NOT EXISTS a_event_log_transaction_idx ON a_event_log (transaction_id)
    WHERE transaction_status = 1;

ALTER TABLE a_event_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON a_event_log FROM PUBLIC, r1_runtime;
DO $audit_policy$
DECLARE table_name text;
BEGIN
    FOREACH table_name IN ARRAY ARRAY['a_event_log'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = to_regclass(table_name)
            AND polname = 'a_rls_platform') THEN
            EXECUTE format('CREATE POLICY a_rls_platform ON %I AS PERMISSIVE FOR ALL TO %I USING (true) WITH CHECK (true)',
                table_name, current_user);
        END IF;
    END LOOP;
END;
$audit_policy$;
