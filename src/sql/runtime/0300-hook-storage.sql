-- Durable, private continuation state; reinstalling routines must not reset receipts.
DO $hook_types$
BEGIN
    IF to_regtype(format('%I.a_hook_status', current_schema())) IS NULL THEN
        CREATE TYPE a_hook_status AS ENUM ('pending', 'claimed', 'consumed');
    END IF;
    IF to_regtype(format('%I.a_operation_status', current_schema())) IS NULL THEN
        CREATE TYPE a_operation_status AS ENUM ('pending', 'terminal', 'expired');
    END IF;
    IF to_regtype(format('%I.a_http_outcome', current_schema())) IS NULL THEN
        CREATE TYPE a_http_outcome AS ENUM ('response', 'not_sent', 'unknown');
    END IF;
    IF to_regtype(format('%I.a_view_outcome', current_schema())) IS NULL THEN
        CREATE TYPE a_view_outcome AS ENUM ('continue', 'applied', 'clarification', 'refusal');
    END IF;
END; $hook_types$;

CREATE TABLE IF NOT EXISTS a_hook_operation (
    operation_id uuid PRIMARY KEY,
    authority jsonb NOT NULL,
    input_digest text NOT NULL,
    publication bigint NOT NULL,
    real_version a_auth_version NOT NULL,
    effective_version a_auth_version NOT NULL,
    status a_operation_status NOT NULL DEFAULT 'pending',
    deadline timestamptz NOT NULL DEFAULT clock_timestamp() + interval '90 seconds',
    retain_until timestamptz NOT NULL DEFAULT clock_timestamp() + interval '1 day',
    terminal jsonb,
    steps integer NOT NULL DEFAULT 0 CHECK (steps BETWEEN 0 AND 4)
);
CREATE TABLE IF NOT EXISTS a_hook (
    hook_id uuid PRIMARY KEY,
    operation_id uuid NOT NULL REFERENCES a_hook_operation(operation_id) ON DELETE CASCADE,
    status a_hook_status NOT NULL DEFAULT 'pending',
    step integer NOT NULL CHECK (step > 0),
    state jsonb NOT NULL,
    request jsonb NOT NULL,
    response jsonb,
    consumed_output jsonb,
    receipt_token_hash bytea,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS a_hook_operation_retention ON a_hook_operation(retain_until);
CREATE INDEX IF NOT EXISTS a_hook_by_operation ON a_hook(operation_id, created_at);
ALTER TABLE a_hook_operation ENABLE ROW LEVEL SECURITY;
ALTER TABLE a_hook ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON a_hook_operation, a_hook FROM PUBLIC, r1_runtime;

