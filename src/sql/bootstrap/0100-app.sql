-- Run once on an empty Java infrastructure schema, before starting Java.
-- On a shared cluster, r1_runtime and SET membership must already be provisioned.
-- This bootstrap validates them; it never changes cluster-wide roles or membership.
BEGIN;
CREATE SCHEMA app;
DO $role$
DECLARE
    runtime_role record;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'r1_runtime') THEN
        RAISE EXCEPTION 'Existing r1_runtime role is required; provision it separately before database bootstrap';
    END IF;

    SELECT rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin,
           rolreplication, rolbypassrls
    INTO STRICT runtime_role
    FROM pg_roles
    WHERE rolname = 'r1_runtime';

    IF runtime_role.rolsuper OR runtime_role.rolinherit
       OR runtime_role.rolcreaterole OR runtime_role.rolcreatedb
       OR runtime_role.rolcanlogin OR runtime_role.rolreplication
       OR runtime_role.rolbypassrls THEN
        RAISE EXCEPTION
            'r1_runtime has unsafe attributes: super=%, inherit=%, createrole=%, createdb=%, login=%, replication=%, bypassrls=%',
            runtime_role.rolsuper, runtime_role.rolinherit,
            runtime_role.rolcreaterole, runtime_role.rolcreatedb,
            runtime_role.rolcanlogin, runtime_role.rolreplication,
            runtime_role.rolbypassrls;
    END IF;
    IF NOT pg_has_role(current_user, 'r1_runtime', 'SET') THEN
        RAISE EXCEPTION 'Existing SET permission for r1_runtime is required before database bootstrap';
    END IF;
END;
$role$;
-- Publication transfers executor ownership using the pre-existing SET permission.
REVOKE ALL ON SCHEMA app FROM PUBLIC, r1_runtime;

CREATE TABLE app.entity_schema (
    id varchar(63) PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9_]*$'
        AND id NOT IN ('app', 'information_schema') AND left(id, 3) <> 'pg_'),
    local_number integer NOT NULL UNIQUE CHECK (local_number BETWEEN 1 AND 99),
    auth_origin varchar(2048)
);
CREATE TABLE app.entity_root_entry_point (
    -- Assigned local Vite port; schema/site/mode are explicit and never decoded from this id.
    -- ROOT alone uses id=0 and the independent Java server.port.
    id integer PRIMARY KEY,
    site_id smallint NOT NULL,
    schema varchar(63) REFERENCES app.entity_schema(id),
    request_mode varchar(255),
    deleted boolean NOT NULL DEFAULT false,
    secret uuid,
    -- One external HTTP origin for incoming routing and application auth/API origin checks.
    -- NULL means no external route; localhost origins still follow the Java port contract.
    origin varchar(2048)
);
CREATE TABLE app.entity_root_entry_point_file (
    entry_point_id integer NOT NULL REFERENCES app.entity_root_entry_point(id) ON DELETE CASCADE,
    bundle_id uuid NOT NULL,
    name varchar(2048) NOT NULL,
    secret boolean NOT NULL,
    size bigint NOT NULL CHECK (size >= 0),
    sha256 char(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    data bytea NOT NULL CHECK (octet_length(data) = size),
    PRIMARY KEY (entry_point_id, bundle_id, name)
);
REVOKE ALL ON TABLE app.entity_schema, app.entity_root_entry_point, app.entity_root_entry_point_file FROM PUBLIC, r1_runtime;
-- Java authoring bootstrap registers ROOT and configurations from typeser-demo-apps.json.
-- Shared event-log storage is installed by src/sql/runtime/0100-event-log-queue.sql
-- during Java bootstrap; no psql-only includes or migration flags are needed.
COMMIT;
