-- Define the PostgreSQL request, response, and execution types used by the runtime.
DROP TYPE IF EXISTS a_http_result CASCADE;
CREATE TYPE a_http_result AS (
    outcome a_http_outcome, status integer, headers jsonb, body_base64 text, elapsed_ms bigint
);
DROP TYPE IF EXISTS a_hook_ctx CASCADE;
CREATE TYPE a_hook_ctx AS (
    operation_id uuid, request jsonb, step integer, state jsonb, response a_http_result
);
drop type if exists a_ctx CASCADE ;
CREATE TYPE a_ctx AS (
    is_debug boolean,
    proc text,
    request_mode a_request_mode_enum,
    email text,
    current_user_ref a_auth_user_uuid,
    real_user_ref a_auth_user_uuid,
    site a_site_ref,
    dispatch_target text,
    request_id uuid,
    session_id uuid,
    hook a_hook_ctx,
    client_ip inet
);

DROP TYPE IF EXISTS a_result CASCADE;
CREATE TYPE a_result AS (
    failed boolean,
    msg text[],
    user_substitution_allowed boolean
);

-- Ephemeral auth wire response. Never a hook terminal or persistent record.
DROP TYPE IF EXISTS a_auth_http_response CASCADE;
DROP TYPE IF EXISTS a_http_cookie_command CASCADE;
DROP TYPE IF EXISTS a_http_cookie_purpose CASCADE;
DROP TYPE IF EXISTS a_http_cookie_action CASCADE;
DROP TYPE IF EXISTS a_auth_delivery CASCADE;
CREATE TYPE a_http_cookie_purpose AS ENUM ('auth_intent');
CREATE TYPE a_http_cookie_action AS ENUM ('set','clear');
CREATE TYPE a_auth_delivery AS ENUM ('browser','redirect');
CREATE TYPE a_http_cookie_command AS (
    purpose a_http_cookie_purpose, action a_http_cookie_action, binding uuid, value text, max_age integer
);
CREATE TYPE a_auth_http_response AS (status integer, headers jsonb, body text, cookies a_http_cookie_command[]);

-- Transient PG route policy; no persistent column uses these types.
DROP TYPE IF EXISTS a_site_http_policy CASCADE;
DROP TYPE IF EXISTS a_http_credential_source CASCADE;
CREATE TYPE a_http_credential_source AS ENUM ('none','bearer');
CREATE TYPE a_site_http_policy AS (
    credential a_http_credential_source, protected boolean, target text, resource text
);

-- Durable create receipts survive runtime SQL reinstall. Keep them while the
-- configuration exists: deleting a business object never permits key reuse.
CREATE TABLE IF NOT EXISTS a_object_creation_receipt (
    creation_key uuid PRIMARY KEY,
    real_user_ref uuid NOT NULL,
    effective_user_ref uuid NOT NULL,
    type_id text NOT NULL,
    object_ref uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

DROP TYPE IF EXISTS a_before_view_ctx CASCADE;
CREATE TYPE a_before_view_ctx AS (
    view_ref uuid, request jsonb, settings jsonb, command jsonb,
    subscriber integer, outcome a_view_outcome, summary text, question text, clarification_id uuid,
    cache_hit boolean, subscriber_state jsonb, query_context jsonb
);

DROP TYPE IF EXISTS a_custom_trigger_result CASCADE;

DROP TYPE IF EXISTS a_write_ctx CASCADE;
DROP TYPE IF EXISTS a_before_write_ctx CASCADE;
CREATE TYPE a_before_write_ctx AS (
    operation text,
    type_id text,
    ref uuid,
    expected_version bigint,
    old_data_rel regclass,
    candidate_data_rel regclass
);

DROP TYPE IF EXISTS a_on_write_ctx CASCADE;
CREATE TYPE a_on_write_ctx AS (
    operation text,
    type_id text,
    ref uuid,
    expected_version bigint,
    old_data_rel regclass,
    stored_data_rel regclass
);

DROP TYPE IF EXISTS a_register_before_write_ctx CASCADE;
DROP TYPE IF EXISTS a_delete_ctx CASCADE;
CREATE TYPE a_delete_ctx AS (
    type_id text,
    ref uuid,
    expected_version bigint,
    old_data_rel regclass
);

CREATE TYPE a_register_before_write_ctx AS (
    operation text,
    type_id text,
    old_data_rel regclass,
    candidate_data_rel regclass,
    original_keys jsonb
);

DROP TYPE IF EXISTS a_register_on_write_ctx CASCADE;
CREATE TYPE a_register_on_write_ctx AS (
    operation text,
    type_id text,
    old_data_rel regclass,
    stored_data_rel regclass,
    original_keys jsonb,
    final_keys jsonb
);

DROP TYPE IF EXISTS a_query_parts CASCADE;

CREATE TYPE a_query_parts AS (
    select_expr text,
    from_parts  text[],
    next_alias  integer
);

drop type if exists a_conf_attrs cascade;
create type a_conf_attrs as (
    typ      a_attr_typ,
    id       text,
    name text,
    type text,
    use_for text
);

drop type if exists a_conf_attrs_restruct cascade;
create type a_conf_attrs_restruct as (
    typ      a_attr_typ,
    id       text,
    old_name text,
    old_type text,
    new_name text,
    new_type text,
    old_use_for text,
    new_use_for text
);

--
