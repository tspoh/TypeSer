-- Run with psql as the selected PostgreSQL administrator in the local server's maintenance database.
SET search_path = pg_catalog;
SET lock_timeout = '15s';
SELECT pg_advisory_lock(hashtextextended('create-typeser:provision-server', 0));
SELECT set_config('typeser.setup_database', :'database', false),
       set_config('typeser.setup_owner', :'owner', false),
       set_config('typeser.setup_id', :'setup_id', false);

BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT NOT EXISTS (SELECT FROM pg_database WHERE datname = :'database') AS create_database,
       NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'owner') AS create_owner,
       NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'r1_runtime') AS create_runtime \gset
DO $check$
DECLARE
    app_owner pg_roles;
    runtime pg_roles;
    db pg_database;
BEGIN
    IF current_setting('server_version_num')::int < 180000 OR pg_is_in_recovery() OR current_setting('transaction_read_only')::boolean THEN
        RAISE EXCEPTION 'Select a writable PostgreSQL 18+ server';
    END IF;
    SELECT * INTO app_owner FROM pg_roles WHERE rolname = current_setting('typeser.setup_owner');
    IF FOUND AND (shobj_description(app_owner.oid, 'pg_authid') IS DISTINCT FROM current_setting('typeser.setup_id')
        OR NOT app_owner.rolcanlogin OR app_owner.rolsuper OR app_owner.rolcreaterole OR app_owner.rolcreatedb
        OR app_owner.rolinherit OR app_owner.rolreplication OR app_owner.rolbypassrls) THEN
        RAISE EXCEPTION 'The application login already exists and cannot be reused for this installation';
    END IF;
    SELECT * INTO db FROM pg_database WHERE datname = current_setting('typeser.setup_database');
    IF FOUND AND db.datdba IS DISTINCT FROM app_owner.oid THEN
        RAISE EXCEPTION 'Database "%" already exists. Start in a fresh project directory and choose an unused database name.', db.datname;
    END IF;
    SELECT * INTO runtime FROM pg_roles WHERE rolname = 'r1_runtime';
    IF FOUND AND (runtime.rolcanlogin OR runtime.rolsuper OR runtime.rolcreaterole OR runtime.rolcreatedb
        OR runtime.rolinherit OR runtime.rolreplication OR runtime.rolbypassrls
        OR EXISTS (SELECT FROM pg_auth_members WHERE member = runtime.oid)) THEN
        RAISE EXCEPTION 'Existing r1_runtime role has incompatible privileges';
    END IF;
    IF app_owner.oid IS NOT NULL AND (NOT EXISTS (
        SELECT FROM pg_auth_members WHERE member = app_owner.oid AND roleid = runtime.oid
          AND set_option AND NOT inherit_option AND NOT admin_option)
        OR EXISTS (SELECT FROM pg_auth_members WHERE member = app_owner.oid
            AND (roleid <> runtime.oid OR inherit_option OR admin_option))) THEN
        RAISE EXCEPTION 'Application login membership has changed; verify its r1_runtime grant before retrying';
    END IF;
END;
$check$;

\if :create_runtime
    CREATE ROLE r1_runtime NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
\endif
\if :create_owner
    \getenv verifier TYPESER_SETUP_VERIFIER
    CREATE ROLE :"owner" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'verifier';
    COMMENT ON ROLE :"owner" IS :'setup_id';
    GRANT r1_runtime TO :"owner" WITH INHERIT FALSE, SET TRUE;
\endif
COMMIT;

-- CREATE DATABASE runs outside a transaction. Ownership identifies our database on retry.
\if :create_database
    CREATE DATABASE :"database" OWNER :"owner" TEMPLATE template0 ENCODING 'UTF8'
        LOCALE_PROVIDER builtin LOCALE 'C' BUILTIN_LOCALE 'C.UTF-8' ALLOW_CONNECTIONS false;
\endif
BEGIN;
REVOKE ALL ON DATABASE :"database" FROM PUBLIC;
ALTER ROLE :"owner" IN DATABASE :"database" SET lc_messages = 'C';
ALTER DATABASE :"database" ALLOW_CONNECTIONS true;
COMMIT;
