import assert from "node:assert/strict"
import {spawnSync} from "node:child_process"
import {randomUUID} from "node:crypto"
import {appendFileSync, readFileSync, realpathSync} from "node:fs"
import path from "node:path"
import {connection} from "./psql-session.mjs"

// Destructive accounting checks use an explicitly provisioned, disposable database.
// They must never discover credentials or targets from a developer's application.
export function accountingStand() {
    const file = process.env.TYPESER_ACCOUNTING_FIXTURE
    assert(file, "Set TYPESER_ACCOUNTING_FIXTURE to a disposable test profile")
    const root = realpathSync(path.resolve(import.meta.dirname, "../../.."))
    const local = path.join(root, ".local")
    const physical = realpathSync(file)
    assert(physical.startsWith(local + path.sep) && path.resolve(file) === physical, "Fixture must be under this checkout's .local")
    const t = JSON.parse(readFileSync(physical, "utf8"))
    assert.equal(t.profile, "dev")
    assert.equal(t.host, "127.0.0.1")
    assert(Number.isInteger(t.port) && t.port > 1023 && t.port <= 65535 && ![5432, 5532, 17432].includes(t.port), "Unsafe PG port")
    assert.match(t.run, /^[a-z][a-z0-9_]{7,47}$/)
    assert.match(t.cluster, /^(?:ax_ts|accounting_test)_[a-z0-9_]+$/)
    assert.match(t.system, /^[0-9]{16,20}$/)
    assert.match(t.database, /^(?:ax|accounting_test)_[a-z0-9_]{4,46}$/)
    assert.match(t.user, /^[a-z][a-z0-9_]{0,62}$/)
    assert.equal(t.owner, t.user)
    assert(Number.isSafeInteger(t.databaseOid) && t.databaseOid > 0)
    assert(Number.isInteger(t.version) && Math.floor(t.version / 10000) === 18)
    return Object.freeze({...t, file: physical})
}

function environment() {
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^PG/i.test(k)))
    if (process.env.PGPASSWORD) env.PGPASSWORD = process.env.PGPASSWORD
    if (process.env.PGPASSFILE) env.PGPASSFILE = process.env.PGPASSFILE
    return {...env, PGSSLMODE: "disable", PGCONNECT_TIMEOUT: "5", PGCLIENTENCODING: "UTF8",
        PGOPTIONS: "-c search_path=pg_catalog -c statement_timeout=120000 -c lock_timeout=10000 -c client_min_messages=warning"}
}

function args(t) {
    return ["-h", t.host, "-p", String(t.port), "-U", t.user, "-d", t.database]
}

function targetGuard(t, owner) {
    assert.deepEqual(t, accountingStand(), "Accounting test profile changed")
    const schema = owner ? namespaceGuard(t, owner) : ""
    return `DO $check_target$
    BEGIN
        IF current_database() <> '${t.database}' OR current_user <> '${t.user}' OR current_user <> session_user
           OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port() IS DISTINCT FROM ${t.port}
           OR current_setting('cluster_name') <> '${t.cluster}'
           OR current_setting('server_version_num')::int <> ${t.version} OR pg_is_in_recovery()
           OR (SELECT system_identifier::text FROM pg_catalog.pg_control_system()) <> '${t.system}'
           OR current_setting('transaction_read_only') <> 'off'
           OR NOT EXISTS (SELECT FROM pg_catalog.pg_database d WHERE d.datname=current_database()
                   AND d.oid=${t.databaseOid} AND d.datdba=current_user::regrole
                   AND pg_catalog.shobj_description(d.oid,'pg_database')='accounting/${t.run}')
        THEN RAISE EXCEPTION 'Wrong accounting test database'; END IF;
        ${schema}
    END $check_target$;
    `
}

function namespaceGuard(t, owner) {
    if (owner.name.startsWith("dev_")) {
        assert.match(t.solution, /^[a-z][a-z0-9_]{0,45}$/)
        assert.equal(owner.name, "dev_" + t.solution)
    } else {
        assert.match(owner.name, /^(?:accounting_test|ax)_[a-z0-9_]{1,46}$/)
    }
    assert(Number.isSafeInteger(owner.oid) && owner.oid > 0)
    assert.match(owner.label, new RegExp(`^accounting/${t.run}/[a-f0-9-]{36}$`))
    return `IF NOT EXISTS (SELECT FROM pg_catalog.pg_namespace n
               WHERE n.nspname='${owner.name}' AND n.oid=${owner.oid}
                 AND n.nspowner=current_user::regrole AND pg_catalog.obj_description(n.oid,'pg_namespace')='${owner.label}')
            THEN RAISE EXCEPTION 'Accounting test schema changed'; END IF;`
}

function execute(t, input) {
    const r = spawnSync(process.env.PSQL || "psql", ["-XwqAt", "-v", "ON_ERROR_STOP=1", ...args(t)],
        {env: environment(), input, windowsHide: true, encoding: "utf8", maxBuffer: 128 * 1024 * 1024, timeout: 180000})
    if (r.error || r.status !== 0) {
        throw new Error(`psql failed (${r.status}): ${r.error?.message ?? ""}\n${r.stderr?.trim().slice(0, 2000) ?? ""}${r.stderr?.length > 2000 ? "\n...\n" + r.stderr.slice(-2000) : ""}`)
    }
    return r.stdout.trim()
}

function record(t, event) {
    appendFileSync(t.file + ".schemas.jsonl", JSON.stringify({at: new Date().toISOString(), run: t.run,
        databaseOid: t.databaseOid, ...event}) + "\n", {flush: true})
}

export function createAccountingSchema(t, {name = "accounting_test_" + randomUUID().replaceAll("-", ""), bootstrap = false} = {}) {
    if (name.startsWith("dev_")) {
        // Some solution triggers qualify their own schema. Such installations
        // require an explicit solution and bootstrap, and never permit a drop.
        assert.equal(bootstrap, true)
        assert.match(t.solution, /^[a-z][a-z0-9_]{0,45}$/)
        assert.equal(name, "dev_" + t.solution)
    } else {
        assert.match(name, /^accounting_test_[0-9a-f]{32}$/)
    }
    const label = "accounting/" + t.run + "/" + randomUUID()
    const guard = targetGuard(t)
    const create = bootstrap ? readFileSync(path.resolve(import.meta.dirname, "../../sql/bootstrap/0300-configuration.sql"), "utf8") : `CREATE SCHEMA ${name};`
    record(t, {stage: "intend", name, label})
    // The receipt is returned only after a successful commit. A failed bootstrap
    // rolls back CREATE itself and never confers the right to drop this name.
    const oid = Number(execute(t, `${guard}
        BEGIN;
        SET LOCAL search_path = ${name};
        ${create}
        COMMENT ON SCHEMA ${name} IS '${label}';
        SELECT n.oid FROM pg_catalog.pg_namespace n WHERE n.nspname='${name}'
          AND n.nspowner=current_user::regrole AND pg_catalog.obj_description(n.oid,'pg_namespace')='${label}';
        COMMIT;`))
    assert(Number.isSafeInteger(oid) && oid > 0, "Creation was not confirmed")
    const owner = Object.freeze({name, oid, label})
    record(t, {stage: "created", ...owner})
    accountingSql(t, owner, "SELECT 1;")
    return owner
}

export function dropAccountingSchema(t, owner) {
    assert.match(owner.name, /^accounting_test_[0-9a-f]{32}$/)
    // A cooperating advisory lock alone cannot stop an independent DROP/CREATE,
    // RENAME or COMMENT. Serialize catalog changes before the final fresh check.
    execute(t, `${targetGuard(t)}
        BEGIN ISOLATION LEVEL READ COMMITTED;
        LOCK TABLE pg_catalog.pg_namespace, pg_catalog.pg_description IN SHARE ROW EXCLUSIVE MODE;
        ${targetGuard(t, owner)}
        DROP SCHEMA ${owner.name} CASCADE;
        COMMIT;`)
    record(t, {stage: "dropped", ...owner})
}

export function accountingSql(t, owner, sql) {
    assert(owner, "Missing schema receipt")
    return execute(t, targetGuard(t, owner) + `SET search_path=${owner.name},pg_catalog,pg_temp;\n` + sql)
}

export async function accountingSession(t, owner) {
    assert(owner, "Missing schema receipt")
    const check = targetGuard(t, owner)
    const c = connection(args(t), environment())
    try {
        await c.query(check + `SET search_path=${owner.name},pg_catalog,pg_temp;`)
        return c
    } catch (error) {
        await c.close()
        throw error
    }
}
