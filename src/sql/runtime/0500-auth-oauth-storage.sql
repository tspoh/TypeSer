-- Private configuration-local OAuth state survives repeatable runtime installation.
-- Create missing tables without changing existing auth/session storage or OAuth rows.
CREATE TABLE IF NOT EXISTS a_auth_oauth_client (
    client_id text PRIMARY KEY CHECK (length(client_id) BETWEEN 1 AND 256),
    redirect_uri text NOT NULL CHECK (length(redirect_uri) BETWEEN 1 AND 2048),
    resource text NOT NULL CHECK (length(resource) BETWEEN 1 AND 2048),
    site_id smallint NOT NULL CHECK (site_id BETWEEN 1 AND 7),
    request_mode a_request_mode_enum NOT NULL CHECK (request_mode = 'www'),
    scope text NOT NULL CHECK (scope = 'mcp:call')
);
CREATE TABLE IF NOT EXISTS a_auth_oauth_request (
    id uuid PRIMARY KEY,
    client_id text NOT NULL REFERENCES a_auth_oauth_client(client_id),
    redirect_uri text NOT NULL,
    resource text NOT NULL,
    site_id smallint NOT NULL CHECK (site_id BETWEEN 1 AND 7),
    request_mode a_request_mode_enum NOT NULL CHECK (request_mode = 'www'),
    scope text NOT NULL CHECK (scope = 'mcp:call'),
    state text NOT NULL CHECK (length(state) BETWEEN 1 AND 2048),
    code_challenge text NOT NULL CHECK (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
    login_hash bytea NOT NULL CHECK (octet_length(login_hash) = 32),
    expires_at timestamptz NOT NULL,
    session_id a_session_uuid UNIQUE REFERENCES a_auth_session(id) ON DELETE CASCADE
);
REVOKE ALL ON a_auth_oauth_client, a_auth_oauth_request FROM PUBLIC, r1_runtime;
