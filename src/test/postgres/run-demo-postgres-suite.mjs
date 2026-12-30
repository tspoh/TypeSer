import assert from "node:assert/strict"
import {spawnSync} from "node:child_process"
import crypto from "node:crypto"
import {existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync} from "node:fs"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import {fileURLToPath} from "node:url"
import {Script} from "node:vm"
import {build} from "vite"
import {devClassSourcePlugin} from "../../tooling/vite-dev-class-source.ts"
import {createFixtureBrowserContext} from "../fixtures/browser-context.mjs"

export const DEMO_SCHEMA = "demo_typeser"
export const DISPOSABLE_TEST_DB = "typeser_post208_verification"
export const DEMO_SQL_SUITES = [
    "src/test/postgres/check-word-search.sql",
    "src/test/demo/check-warehouse-commerce.sql",
    "src/test/demo/check-warehouse-access-publication.sql",
    "src/test/postgres/check-pub05-cascade-delete.sql",
    "src/test/postgres/check-characteristics-shared-and-numbers.sql",
    "src/test/postgres/check-marked-deletion.sql",
    "src/test/postgres/check-register-totals.sql",
    "src/test/postgres/check-register-totals-publication.sql",
    "src/test/postgres/check-live-capabilities.sql",
    "src/test/postgres/check-save-obj-params.sql",
    "src/test/postgres/check-standard-object-commands.sql",
    "src/test/postgres/check-safe-number-range.sql",
    "src/test/postgres/check-event-log.sql",
    "src/test/postgres/check-edit-lock-permissions.sql",
    "src/test/postgres/check-public-invalid-cookie.sql",
    "src/test/postgres/check-runtime-refusal.sql",
]
export const DEMO_CONCURRENCY_SUITES = [
    "src/test/postgres/check-warehouse-commerce-concurrency.mjs",
    "src/test/postgres/check-cascade-and-master-concurrency.mjs",
]

const ROOT = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)))
const EXE = process.platform === "win32" ? ".exe" : ""

function findFreePort() {
    return new Promise((resolve, reject) => {
        const srv = net.createServer()
        srv.unref()
        srv.on("error", reject)
        srv.listen(0, "127.0.0.1", () => {
            const addr = srv.address()
            const port = typeof addr === "object" && addr ? addr.port : 0
            srv.close(() => resolve(port))
        })
    })
}

export function cleanLibpqEnv(baseEnv, overrides = {}) {
    const clean = {}
    for (const [key, value] of Object.entries(baseEnv)) {
        if (/^pg/i.test(key)) continue
        clean[key] = value
    }
    return {...clean, ...overrides}
}

export function resolvePostgres18Binaries() {
    const candidates = []
    if (process.env.TYPESER_PG_BIN) candidates.push(process.env.TYPESER_PG_BIN)
    if (process.env.PSQL) {
        const dir = path.dirname(process.env.PSQL)
        if (dir && dir !== ".") candidates.push(dir)
    }
    if (process.platform === "win32") {
        candidates.push("C:\\Program Files\\PostgreSQL\\18\\bin")
    } else {
        candidates.push(
            "/usr/lib/postgresql/18/bin",
            "/opt/homebrew/opt/postgresql@18/bin",
            "/usr/local/opt/postgresql@18/bin",
            "/Library/PostgreSQL/18/bin",
        )
    }
    candidates.push("") // PATH fallback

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
    throw new Error(
        "PostgreSQL 18+ binaries (initdb, pg_ctl, psql) were not found. " +
        "Install PostgreSQL 18 or set TYPESER_PG_BIN to its bin directory."
    )
}

async function buildDemoPayload(rootDir) {
    const entryDir = mkdtempSync(path.join(os.tmpdir(), "typeser-pg-payload-"))
    const entryFile = path.join(entryDir, "entry.ts")
    writeFileSync(entryFile, `
import {initMetadata} from "src/platform/metadata/metadata-init";
import {buildPostgresConfigurationPayload$} from "src/platform/configurator/save-to-pg";
import * as md$ from "solutions.demo/demo_typeser/md";
import {forms as forms$} from "solutions.demo/demo_typeser/md-forms";
export function buildDemoPayload$() {
    initMetadata(md$.configuration, true, forms$);
    return buildPostgresConfigurationPayload$(md$.configuration, "${DEMO_SCHEMA}", []).payload$;
}
`)
    try {
        const built = await build({
            configFile: false,
            envFile: false,
            root: rootDir,
            logLevel: "error",
            plugins: [devClassSourcePlugin({sourceRoot: rootDir, ideaProject: "fixture"}).plugin],
            resolve: {
                alias: {
                    src: path.join(rootDir, "src"),
                    "solutions.demo": path.join(rootDir, "solutions.demo"),
                    "typeser-apps.json": path.join(rootDir, "common-resources/typeser-demo-apps.json"),
                },
            },
            define: {__IS_DEV__: "1", __DEV_TOKEN__: '"fixture"', "process.env.NODE_ENV": '"production"'},
            build: {
                write: false,
                minify: false,
                target: "esnext",
                lib: {entry: entryFile, name: "DemoPayload", formats: ["iife"]},
            },
        })
        const code = [built].flat().flatMap(c => c.output).find(f => f.isEntry).code
        const ctx = createFixtureBrowserContext()
        new Script(code).runInContext(ctx, {timeout: 30000})
        return ctx.DemoPayload.buildDemoPayload$()
    } finally {
        rmSync(entryDir, {recursive: true, force: true})
    }
}

function runChecked(exe, args, options = {}) {
    const res = spawnSync(exe, args, {encoding: "utf8", windowsHide: true, ...options})
    if (res.error || res.status !== 0) {
        const detail = [
            res.error ? `Error: ${res.error.message}` : `Exit code: ${res.status}`,
            res.stdout?.trim() ? `stdout:\n${res.stdout.trim()}` : "",
            res.stderr?.trim() ? `stderr:\n${res.stderr.trim()}` : "",
        ].filter(Boolean).join("\n")
        throw new Error(`Command failed: ${exe} ${args.join(" ")}\n${detail}`)
    }
    return res
}

export async function runDemoPostgresSuite({
    rootDir = ROOT,
    sqlSuites = DEMO_SQL_SUITES,
    nodeSuites = DEMO_CONCURRENCY_SUITES,
    jdbc = false,
    log = console.log,
} = {}) {
    const {psql, initdb, pgCtl, version} = resolvePostgres18Binaries()
    const payload = await buildDemoPayload(rootDir)
    log(`Built ${DEMO_SCHEMA} PG payload (${payload.types.length} types, ${payload.configuration_saved.length} on_configuration_saved) for ${version}`)

    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "typeser-demo-pg-"))
    const dataDir = path.join(tmpDir, "pgdata")
    const logFile = path.join(tmpDir, "pg.log")
    const pwFile = path.join(tmpDir, "pw.txt")
    const payloadFile = path.join(tmpDir, "payload.json")
    const superPass = crypto.randomBytes(18).toString("base64url")
    writeFileSync(pwFile, superPass, {mode: 0o600})
    writeFileSync(payloadFile, JSON.stringify(payload))

    const basePgEnv = cleanLibpqEnv(process.env)
    let started = false
    let mainError = null
    let summary = ""

    try {
        try {
            runChecked(initdb, [
                "-D", dataDir, "-U", "postgres", "-A", "scram-sha-256", "--pwfile", pwFile,
                "-E", "UTF8", "--no-locale",
            ], {env: basePgEnv})
        } finally {
            if (existsSync(pwFile)) unlinkSync(pwFile)
        }

        const port = await findFreePort()
        // Use stdio: "ignore" so background postgres.exe does not hold parent pipes open on Windows.
        const startRes = spawnSync(pgCtl, [
            "-D", dataDir, "-l", logFile, "-w",
            "-o", `-p ${port} -h 127.0.0.1`, "start",
        ], {env: basePgEnv, stdio: "ignore", windowsHide: true})
        if (startRes.error || startRes.status !== 0) {
            const logText = existsSync(logFile) ? readFileSync(logFile, "utf8") : ""
            throw new Error(`pg_ctl start failed (exit ${startRes.status ?? "err"}):\n${startRes.error?.message ?? ""}\n${logText}`)
        }
        started = true

        const adminEnv = cleanLibpqEnv(process.env, {
            PGHOST: "127.0.0.1",
            PGPORT: String(port),
            PGUSER: "postgres",
            PGPASSWORD: superPass,
            PGDATABASE: "postgres",
            PGSSLMODE: "disable",
            PSQL: psql,
        })
        const testEnv = {
            ...adminEnv,
            PGDATABASE: DISPOSABLE_TEST_DB,
            PGSCHEMA: DEMO_SCHEMA,
            TYPESER_DISPOSABLE_PG: "1",
        }
        const runPsql = (dbEnv, args) =>
            runChecked(psql, ["-X", "-w", "-v", "ON_ERROR_STOP=1", ...args], {env: dbEnv})

        // Bootstrap disposable database and runtime role.
        runPsql(adminEnv, ["-c", "CREATE ROLE r1_runtime NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION NOBYPASSRLS;"])
        runPsql(adminEnv, ["-c", `CREATE DATABASE ${DISPOSABLE_TEST_DB};`])

        runPsql(testEnv, ["-f", path.join(rootDir, "src/sql/bootstrap/0100-app.sql")])
        runPsql(testEnv, ["-c", `SET search_path = ${DEMO_SCHEMA};`, "-f", path.join(rootDir, "src/sql/bootstrap/0300-configuration.sql")])
        const runtimeDir = path.join(rootDir, "src/sql/runtime")
        const scripts = readdirSync(runtimeDir).filter(n => n.endsWith(".sql")).sort().map(n => path.join(runtimeDir,n))
        for (const file of scripts) {
            runPsql(testEnv, ["-c", `SET search_path = ${DEMO_SCHEMA}, pg_temp;`, "-f", file])
        }
        runPsql(testEnv, ["-c", `SET search_path = ${DEMO_SCHEMA}, pg_temp;`, "-f", path.join(rootDir, "src/sql/bootstrap/0400-configuration-admin.sql")])

        const publishSql = path.join(tmpDir, "publish.sql")
        writeFileSync(publishSql, `
SET search_path = ${DEMO_SCHEMA}, pg_temp;
SET typeser.environment = 'dev';
SELECT set_config('r1.publish_payload_file', :'payload_file', false);
DO $$
DECLARE
    ctx a_ctx;
    r a_result;
    out_j jsonb;
    p jsonb := pg_read_file(current_setting('r1.publish_payload_file'))::jsonb;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email = '1@localhost' AND dba;
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.is_debug := true;
    ctx.proc := 'conf-save';
    r.failed := false;
    CALL a_call_conf(ctx, r, p, out_j);
    IF r.failed THEN RAISE EXCEPTION 'a_call_conf failed: %', r.msg; END IF;
    ctx.proc := 'conf-save-finalize';
    r := NULL; r.failed := false;
    CALL a_call_conf_finalize(ctx, r, jsonb_build_object('configuration_saved', p -> 'configuration_saved'), out_j);
    IF r.failed THEN RAISE EXCEPTION 'a_call_conf_finalize failed: %', r.msg; END IF;
END $$;
`)
        runPsql(testEnv, ["-v", `payload_file=${payloadFile.replaceAll("\\", "/")}`, "-f", publishSql])
        log(`Published ${DEMO_SCHEMA} into disposable database ${DISPOSABLE_TEST_DB} on 127.0.0.1:${port}`)

        const reinstall = path.join(tmpDir, "reinstall.sql")
        for (const suite of sqlSuites) {
            const publicationArgs = []
            if (suite === "src/test/postgres/check-register-totals-publication.sql" ||
                suite === "src/test/demo/check-warehouse-access-publication.sql") {
                // A second publication replaces the old routines before it
                // replaces table row types. Exercise the actual installer SQL.
                if (!existsSync(reinstall)) {
                    const installer = readFileSync(path.join(rootDir,"src/java/p/root/PgRuntimeInstaller.java"),"utf8")
                    // Full reinstall uses removeRoutines(statement, false) with an empty retained clause.
                    const reset = installer.match(/DO \$routines\$[\s\S]+?\$routines\$;/)?.[0]
                        .replace('""" + retained + """', '')
                    assert.ok(reset, "PostgreSQL routine installation step not found")
                    writeFileSync(reinstall, [reset, ...scripts.map(file => readFileSync(file,"utf8"))].join("\n"))
                }
                publicationArgs.push("-v", `payload_file=${payloadFile.replaceAll("\\","/")}`,
                    "-v", `reinstall_file=${reinstall.replaceAll("\\","/")}`, "-v", `publish_file=${publishSql.replaceAll("\\","/")}`)
            }
            const res = runPsql(testEnv, [
                "-v", `schema=${DEMO_SCHEMA}`,
                ...publicationArgs,
                "-c", `SET search_path = ${DEMO_SCHEMA}, pg_temp;`,
                "-f", path.resolve(rootDir, suite),
            ])
            const passLines = res.stdout.trim().split(/\r?\n/).filter(line => line.includes("PASS")).join(" | ")
            log(`PASS ${suite}${passLines ? ` (${passLines})` : ""}`)
        }

        for (const script of nodeSuites) {
            const res = runChecked(process.execPath, [path.resolve(rootDir, script)], {env: testEnv, cwd: rootDir})
            if (res.stdout.trim()) log(res.stdout.trim())
            log(`PASS ${script}`)
        }

        if (sqlSuites.includes("src/test/postgres/check-runtime-refusal.sql")) {
            runPsql(testEnv, ["-f", path.join(rootDir, "src/test/postgres/check-write-boundary.sql")])
            log("PASS OnWrite rollback and ordinary commit across PostgreSQL connections")
            if (jdbc) {
                const args = ["-B", "-Dtest=RefusedMultipartTests", "test"]
                if (process.platform === "win32") runChecked("cmd.exe", ["/d", "/c", "mvn.cmd", ...args], {env: testEnv, cwd: rootDir})
                else runChecked("mvn", args, {env: testEnv, cwd: rootDir})
                log("PASS multipart OnWrite rollback through JDBC")
            }
        }

        summary = `PASS demo_typeser PostgreSQL suite (${sqlSuites.length} SQL + ${nodeSuites.length} concurrency suites on disposable ${DISPOSABLE_TEST_DB}, port ${port})`
    } catch (err) {
        mainError = err
        throw err
    } finally {
        let cleanupError = null
        const pidFile = path.join(dataDir, "postmaster.pid")
        const needsStop = started || existsSync(pidFile)
        let canRemoveDir = !needsStop

        if (needsStop) {
            const stopRes = spawnSync(pgCtl, ["-D", dataDir, "-m", "immediate", "-w", "stop"], {
                env: basePgEnv, encoding: "utf8", windowsHide: true,
            })
            const stopFailed = Boolean(stopRes.error) || stopRes.status !== 0
            if (!stopFailed) {
                canRemoveDir = true
            } else {
                const statusRes = spawnSync(pgCtl, ["-D", dataDir, "status"], {
                    env: basePgEnv, encoding: "utf8", windowsHide: true,
                })
                const confirmedStopped = !statusRes.error && statusRes.status === 3
                if (confirmedStopped) {
                    canRemoveDir = true
                    cleanupError = new Error(`Temporary PostgreSQL pg_ctl stop failed (exit ${stopRes.status}), though server is confirmed stopped`)
                } else {
                    canRemoveDir = false
                    cleanupError = new Error(
                        `Temporary PostgreSQL pg_ctl stop failed (exit ${stopRes.status}); preserved cluster directory ${tmpDir} (logFile=${logFile})`
                    )
                }
            }
        }

        if (canRemoveDir) {
            try {
                rmSync(tmpDir, {recursive: true, force: true})
            } catch (rmErr) {
                const msg = `Failed to remove temporary cluster directory ${tmpDir}: ${rmErr.message}`
                cleanupError = cleanupError ? new Error(`${cleanupError.message}; ${msg}`) : new Error(msg)
            }
        }

        if (cleanupError) {
            if (mainError) throw new Error(`${mainError.message}\nCleanup error: ${cleanupError.message}`)
            throw cleanupError
        }
    }

    log(summary)
    return {tmpDir, summary}
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isDirectRun) {
    runDemoPostgresSuite({jdbc: process.argv.includes("--jdbc")}).catch(err => {
        console.error(err?.stack || err?.message || String(err))
        process.exit(1)
    })
}
