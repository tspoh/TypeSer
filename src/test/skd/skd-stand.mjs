import assert from "node:assert/strict"
import {spawnSync} from "node:child_process"
import crypto from "node:crypto"
import {existsSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync} from "node:fs"
import path from "node:path"
import {fileURLToPath} from "node:url"

export const SKD_PORT = 19432
export const SKD_HOST = "127.0.0.1"
export const SKD_CLUSTER = "typeser_skd_pg18"
export const SKD_DB = "typeser_skd"
export const SKD_USER = "skd_owner"
export const SKD_COMMENT = "skd/isolated"

const FORBIDDEN_PORTS = new Set([5432, 5532, 17432, 18432])
const ROOT = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)))
const LOCAL_DIR = path.join(ROOT, ".local")
const SECRETS_DIR = path.join(ROOT, "secrets")
const DATA_DIR = path.join(LOCAL_DIR, "pg18")
const LOG_FILE = path.join(LOCAL_DIR, "pg18.log")
const STAND_FILE = path.join(LOCAL_DIR, "skd-stand.json")
const PGPASS_FILE = path.join(SECRETS_DIR, "pgpass.conf")
const EXE = process.platform === "win32" ? ".exe" : ""

export function resolvePgBinaries() {
    const candidates = []
    if (process.env.TYPESER_PG_BIN) candidates.push(process.env.TYPESER_PG_BIN)
    if (process.platform === "win32") candidates.push("C:\\Program Files\\PostgreSQL\\18\\bin")
    candidates.push("")
    for (const dir of candidates) {
        const bin = name => (dir ? path.join(dir, name + EXE) : name + EXE)
        const psql = bin("psql")
        const initdb = bin("initdb")
        const pgCtl = bin("pg_ctl")
        if (dir && (!existsSync(psql) || !existsSync(initdb) || !existsSync(pgCtl))) continue
        const probe = spawnSync(psql, ["--version"], {encoding: "utf8", windowsHide: true})
        if (probe.error || probe.status !== 0) continue
        const match = /(\d+)\./.exec(probe.stdout || "")
        if (!match || Number(match[1]) < 18) continue
        return {psql, initdb, pgCtl, version: (probe.stdout || "").trim()}
    }
    throw new Error("PostgreSQL 18+ binaries (initdb, pg_ctl, psql) not found")
}

function cleanEnv(overrides = {}) {
    const env = {}
    for (const [k, v] of Object.entries(process.env)) {
        if (/^pg/i.test(k)) continue
        env[k] = v
    }
    return {
        ...env,
        PGSSLMODE: "disable",
        PGCONNECT_TIMEOUT: "5",
        PGCLIENTENCODING: "UTF8",
        ...overrides,
    }
}

function runChecked(exe, args, options = {}) {
    const res = spawnSync(exe, args, {encoding: "utf8", windowsHide: true, ...options})
    if (res.error || res.status !== 0) {
        const detail = [
            res.error ? `Error: ${res.error.message}` : `Exit code: ${res.status}`,
            res.stdout?.trim() ? `stdout:\n${res.stdout.trim().slice(0, 2000)}` : "",
            res.stderr?.trim() ? `stderr:\n${res.stderr.trim().slice(0, 2000)}` : "",
        ].filter(Boolean).join("\n")
        throw new Error(`Command failed: ${exe} ${args.join(" ")}\n${detail}`)
    }
    return res
}

function formatPgPassLine(host, port, database, user, password) {
    const esc = s => String(s).replace(/\\/g, "\\\\").replace(/:/g, "\\:")
    return `${esc(host)}:${port}:${esc(database)}:${esc(user)}:${esc(password)}`
}

export function loadSkdStand() {
    assert(existsSync(STAND_FILE), `Missing ${STAND_FILE}; run: node src/test/skd/skd-stand.mjs --init`)
    const physical = realpathSync(STAND_FILE)
    assert(physical.startsWith(realpathSync(LOCAL_DIR) + path.sep), "Stand profile must be under .local")
    const t = JSON.parse(readFileSync(physical, "utf8"))
    assert.equal(t.host, SKD_HOST)
    assert.equal(t.port, SKD_PORT)
    assert(!FORBIDDEN_PORTS.has(t.port), "Unsafe PG port")
    assert.equal(t.cluster, SKD_CLUSTER)
    assert.equal(t.database, SKD_DB)
    assert.equal(t.user, SKD_USER)
    assert.match(t.system, /^[0-9]{16,20}$/)
    assert(Number.isSafeInteger(t.databaseOid) && t.databaseOid > 0)
    assert(Number.isInteger(t.version) && Math.floor(t.version / 10000) === 18)
    assert(existsSync(PGPASS_FILE), `Missing ${PGPASS_FILE}`)
    return Object.freeze({...t, file: physical, pgpassFile: PGPASS_FILE})
}

export function skdEnv(t = loadSkdStand(), overrides = {}) {
    return cleanEnv({
        PGHOST: t.host,
        PGPORT: String(t.port),
        PGDATABASE: t.database,
        PGUSER: t.user,
        PGPASSFILE: t.pgpassFile,
        ...overrides,
    })
}

export function targetGuardSql(t) {
    return `DO $skd_guard$
    BEGIN
        IF current_database() <> '${t.database}'
           OR current_user <> '${t.user}'
           OR current_user <> session_user
           OR inet_server_addr() IS DISTINCT FROM '${t.host}'::inet
           OR inet_server_port() IS DISTINCT FROM ${t.port}
           OR current_setting('cluster_name') <> '${t.cluster}'
           OR current_setting('server_version_num')::int <> ${t.version}
           OR pg_is_in_recovery()
           OR (SELECT system_identifier::text FROM pg_catalog.pg_control_system()) <> '${t.system}'
           OR NOT EXISTS (
               SELECT FROM pg_catalog.pg_database d
               WHERE d.datname = current_database()
                 AND d.oid = ${t.databaseOid}
                 AND d.datdba = current_user::regrole
                 AND pg_catalog.shobj_description(d.oid, 'pg_database') = '${SKD_COMMENT}'
           )
        THEN
            RAISE EXCEPTION 'Wrong SKD test database target';
        END IF;
    END $skd_guard$;`
}

export function runSkdSql(sql, {schema = null, t = loadSkdStand(), tuplesOnly = true, guard = true} = {}) {
    const {psql} = resolvePgBinaries()
    const prefix = []
    if (guard) prefix.push(targetGuardSql(t))
    if (schema) prefix.push(`SET search_path = "${schema}", pg_catalog, pg_temp;`)
    const input = [...prefix, sql].join("\n")
    const flags = tuplesOnly ? ["-X", "-w", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"] : ["-X", "-w", "-v", "ON_ERROR_STOP=1"]
    const res = runChecked(psql, [...flags, "-h", t.host, "-p", String(t.port), "-U", t.user, "-d", t.database], {
        env: skdEnv(t),
        input,
        maxBuffer: 64 * 1024 * 1024,
        timeout: 120000,
    })
    return res.stdout.trim()
}

export function runSkdFile(filePath, {schema = null, t = loadSkdStand()} = {}) {
    const sql = readFileSync(filePath, "utf8")
    return runSkdSql(sql, {schema, t})
}

export function ensureClusterStarted(pgCtl) {
    const status = spawnSync(pgCtl, ["-D", DATA_DIR, "status"], {env: cleanEnv(), encoding: "utf8", windowsHide: true})
    if (status.status === 0) return false
    // Use stdio: "ignore" so background postgres.exe does not hold parent pipes open on Windows.
    const startRes = spawnSync(pgCtl, [
        "-D", DATA_DIR, "-l", LOG_FILE, "-w",
        "-o", `-p ${SKD_PORT} -h ${SKD_HOST}`, "start",
    ], {env: cleanEnv(), stdio: "ignore", windowsHide: true})
    if (startRes.error || startRes.status !== 0) {
        const logText = existsSync(LOG_FILE) ? readFileSync(LOG_FILE, "utf8") : ""
        throw new Error(`pg_ctl start failed (exit ${startRes.status ?? "err"}):\n${startRes.error?.message ?? ""}\n${logText}`)
    }
    return true
}

function initStand() {
    const {psql, initdb, pgCtl, version} = resolvePgBinaries()
    mkdirSync(LOCAL_DIR, {recursive: true})
    mkdirSync(SECRETS_DIR, {recursive: true})

    if (existsSync(STAND_FILE)) {
        ensureClusterStarted(pgCtl)
        const t = loadSkdStand()
        const out = runSkdSql("SELECT current_database() || '|' || current_user || '|' || current_setting('cluster_name');", {t})
        console.log(`SKD PG already initialized (${version}): ${out}`)
        return
    }

    assert(!existsSync(DATA_DIR), `${DATA_DIR} exists without ${STAND_FILE}; refusing to overwrite`)
    const superPass = crypto.randomBytes(24).toString("base64url")
    const ownerPass = crypto.randomBytes(24).toString("base64url")
    const pwFile = path.join(SECRETS_DIR, "pg-init-pw.tmp")
    writeFileSync(pwFile, superPass, {mode: 0o600})
    try {
        runChecked(initdb, [
            "-D", DATA_DIR, "-U", "postgres", "-A", "scram-sha-256", "--pwfile", pwFile,
            "-E", "UTF8", "--no-locale",
        ], {env: cleanEnv()})
    } finally {
        if (existsSync(pwFile)) unlinkSync(pwFile)
    }

    const confPath = path.join(DATA_DIR, "postgresql.conf")
    const extraConf = [
        "",
        "# TypeSer isolated SKD cluster",
        `listen_addresses = '${SKD_HOST}'`,
        `port = ${SKD_PORT}`,
        `cluster_name = '${SKD_CLUSTER}'`,
        "wal_level = logical",
        "max_replication_slots = 8",
        "max_wal_senders = 8",
        "max_connections = 100",
        "shared_buffers = 128MB",
        "",
    ].join("\n")
    writeFileSync(confPath, readFileSync(confPath, "utf8") + extraConf, "utf8")

    ensureClusterStarted(pgCtl)

    const passLines = [
        formatPgPassLine(SKD_HOST, SKD_PORT, "*", "postgres", superPass),
        formatPgPassLine(SKD_HOST, SKD_PORT, "*", SKD_USER, ownerPass),
        formatPgPassLine(SKD_HOST, SKD_PORT, SKD_DB, SKD_USER, ownerPass),
    ].join("\n") + "\n"
    writeFileSync(PGPASS_FILE, passLines, {mode: 0o600})

    const adminEnv = cleanEnv({
        PGHOST: SKD_HOST,
        PGPORT: String(SKD_PORT),
        PGUSER: "postgres",
        PGPASSWORD: superPass,
        PGDATABASE: "postgres",
    })
    const adminPsql = sql => runChecked(psql, ["-X", "-w", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"], {
        env: adminEnv,
        input: sql,
        timeout: 60000,
    }).stdout.trim()

    adminPsql(`CREATE ROLE r1_runtime NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION NOBYPASSRLS;`)
    adminPsql(`CREATE ROLE ${SKD_USER} LOGIN CREATEDB REPLICATION PASSWORD '${ownerPass}';`)
    adminPsql(`GRANT r1_runtime TO ${SKD_USER} WITH SET TRUE, INHERIT FALSE;`)
    adminPsql(`CREATE DATABASE ${SKD_DB} OWNER ${SKD_USER};`)
    adminPsql(`COMMENT ON DATABASE ${SKD_DB} IS '${SKD_COMMENT}';`)

    const ownerEnv = cleanEnv({
        PGHOST: SKD_HOST,
        PGPORT: String(SKD_PORT),
        PGUSER: SKD_USER,
        PGPASSWORD: ownerPass,
        PGDATABASE: SKD_DB,
    })
    const metaRaw = runChecked(psql, ["-X", "-w", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"], {
        env: ownerEnv,
        input: [
            "SELECT json_build_object(",
            "  'databaseOid', (SELECT oid::bigint FROM pg_catalog.pg_database WHERE datname = current_database()),",
            "  'system', (SELECT system_identifier::text FROM pg_catalog.pg_control_system()),",
            "  'version', current_setting('server_version_num')::int",
            ")::text;",
        ].join("\n"),
    }).stdout.trim()
    const meta = JSON.parse(metaRaw)

    runChecked(psql, ["-X", "-w", "-v", "ON_ERROR_STOP=1", "-f", path.join(ROOT, "src/sql/bootstrap/0100-app.sql")], {
        env: ownerEnv,
        timeout: 60000,
    })

    const stand = {
        profile: "dev",
        host: SKD_HOST,
        port: SKD_PORT,
        cluster: SKD_CLUSTER,
        database: SKD_DB,
        user: SKD_USER,
        databaseOid: meta.databaseOid,
        system: meta.system,
        version: meta.version,
        createdAt: new Date().toISOString(),
    }
    writeFileSync(STAND_FILE, JSON.stringify(stand, null, 2) + "\n", "utf8")

    // Remove postgres superuser line from pgpass after bootstrap? Keep for diagnostics if needed only in ignored secrets.
    const verified = runSkdSql("SELECT current_database() || '|' || current_user || '|' || current_setting('cluster_name');")
    console.log(`SKD PG initialized (${version}): ${verified}`)
}

function stopStand() {
    const {pgCtl} = resolvePgBinaries()
    if (!existsSync(DATA_DIR)) return
    const status = spawnSync(pgCtl, ["-D", DATA_DIR, "status"], {env: cleanEnv(), encoding: "utf8", windowsHide: true})
    if (status.status !== 0) {
        console.log("SKD PG is not running")
        return
    }
    runChecked(pgCtl, ["-D", DATA_DIR, "-m", "fast", "-w", "stop"], {env: cleanEnv()})
    console.log("SKD PG stopped")
}

function statusStand() {
    const {pgCtl} = resolvePgBinaries()
    if (!existsSync(DATA_DIR)) {
        console.log("SKD PG not initialized")
        return
    }
    const status = spawnSync(pgCtl, ["-D", DATA_DIR, "status"], {env: cleanEnv(), encoding: "utf8", windowsHide: true})
    console.log(status.stdout.trim() || status.stderr.trim())
    if (status.status === 0 && existsSync(STAND_FILE)) {
        console.log(runSkdSql("SELECT current_database() || '|' || current_user || '|' || current_setting('cluster_name') || '|' || inet_server_addr() || ':' || inet_server_port();"))
    }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
if (isMain) {
    const cmd = process.argv[2]
    if (cmd === "--init") initStand()
    else if (cmd === "--start") { ensureClusterStarted(resolvePgBinaries().pgCtl); statusStand() }
    else if (cmd === "--stop") stopStand()
    else if (cmd === "--status") statusStand()
    else {
        console.error("Usage: node src/test/skd/skd-stand.mjs --init|--start|--stop|--status")
        process.exit(1)
    }
}
