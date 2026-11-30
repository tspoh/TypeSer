-- Java installs this file once per new configuration in the bootstrap transaction.
-- search_path must contain only the configuration schema name. An existing schema is an error.
-- Install runtime SQL in filename order before seeding the development administrator.

DO $new_schema$
DECLARE
    schema_name text := current_setting('search_path');
    table_name text;
    platform_role name := current_user;
BEGIN
    IF schema_name IS NULL OR schema_name !~ '^[a-z][a-z0-9_]{0,62}$'
       OR schema_name IN ('app', 'information_schema')
       OR left(schema_name, 3) = 'pg_' THEN
        RAISE EXCEPTION 'Invalid configuration schema name: %', schema_name;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'app')
       OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'r1_runtime') THEN
        RAISE EXCEPTION 'Run init-app.sql before creating a configuration schema';
    END IF;

    EXECUTE format('CREATE SCHEMA %I', schema_name);
    EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM PUBLIC', schema_name);
    PERFORM set_config('search_path', format('%I, pg_temp', schema_name), true);

    -- Permanent auth storage types; ../init/0-storage-types.sql validates these
    -- definitions and creates the remaining persistent types during installation.
    CREATE DOMAIN a_auth_user_uuid AS uuid
        CONSTRAINT a_auth_user_uuid_check CHECK (RIGHT(VALUE::text, 4) = '0001');
    CREATE DOMAIN a_session_uuid AS uuid
        CONSTRAINT a_session_uuid_check CHECK (RIGHT(VALUE::text, 4) = '0002');
    CREATE DOMAIN a_auth_version AS integer DEFAULT 0 NOT NULL;
    CREATE TYPE a_auth_vendor_enum AS ENUM ('google', 'apple', 'microsoft', 'debug');
    CREATE TYPE a_request_mode_enum AS ENUM ('www', 'auth', 'dba', 'dev', 'corp');

    CREATE TABLE a_auth_user
    (
        id                  a_auth_user_uuid PRIMARY KEY,
        email               varchar(254) unique,
        auth_vendor         a_auth_vendor_enum,--last vendor
        auth_subject        varchar(255) CHECK (auth_subject IS NULL OR (length(auth_subject) BETWEEN 1 AND 255 AND auth_vendor IS NOT NULL)),
        refresh_token       text,
        name_from_vendor    text not null,
        picture_from_vendor text,
        refreshed           timestamptz,
        version             a_auth_version NOT NULL DEFAULT 0,
        dba                 bool,
        corp                bool,
        dev                 bool,
        debug               bool
    );
    CREATE UNIQUE INDEX a_auth_user_vendor_subject_key ON a_auth_user (auth_vendor, auth_subject)
        WHERE auth_subject IS NOT NULL;
    INSERT INTO a_auth_user(id, email, name_from_vendor)
    VALUES ('00000000-0000-0000-0001-000000000001', '<undefined>', '<undefined>');



    CREATE TABLE a_auth_session
    (
        id               a_session_uuid PRIMARY KEY,
        owner            a_auth_user_uuid NOT NULL REFERENCES a_auth_user (id),
        site_id          smallint NOT NULL CHECK (site_id BETWEEN 1 AND 7),
        token_hash      bytea UNIQUE CHECK (octet_length(token_hash) = 32),
        bootstrap_hash   bytea CHECK (octet_length(bootstrap_hash) = 32),
        bootstrap_expire timestamptz CHECK (bootstrap_expire <= expire),
        expire           timestamptz NOT NULL,
        version          a_auth_version NOT NULL, -- from a_auth_user.version
        CONSTRAINT a_auth_session_credential_check CHECK (
            (token_hash IS NOT NULL AND bootstrap_hash IS NULL AND bootstrap_expire IS NULL)
            OR (token_hash IS NULL AND bootstrap_hash IS NOT NULL AND bootstrap_expire IS NOT NULL))
    );
    CREATE INDEX a_auth_session_owner_idx ON a_auth_session (owner);

    ALTER TABLE a_auth_user ENABLE ROW LEVEL SECURITY;
    ALTER TABLE a_auth_session ENABLE ROW LEVEL SECURITY;
    REVOKE SELECT ON TABLE a_auth_user, a_auth_session FROM r1_runtime;

    EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM r1_runtime', current_schema());
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO r1_runtime', current_schema());

    FOREACH table_name IN ARRAY ARRAY['a_auth_user', 'a_auth_session']
    LOOP
        EXECUTE format(
            'CREATE POLICY a_rls_platform ON %I.%I AS PERMISSIVE FOR ALL TO %I USING (true) WITH CHECK (true)',
            current_schema(),
            table_name,
            platform_role
        );
    END LOOP;
END;
$new_schema$;
