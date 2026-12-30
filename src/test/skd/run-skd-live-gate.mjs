/**
 * Full SKD Live + Browser E2E Gate Runner (Wave 0–7).
 *
 * Spins up an isolated copy of the SKD fixture stand against the local non-superuser
 * PostgreSQL 18 cluster (127.0.0.1:19432, managed by `skd-stand.mjs`), runs:
 *   1. `save-to-pg dev skd_test` (with optional `--fresh-schema`)
 *   2. Optional `--check-save-cli`: `save-to-ts` (SKM-12) & `save-sites` (SKM-03/06)
 *   3. `check-skd-live-slice.mjs` (live HTTP + PG + RLS)
 *   4. `check-skd-browser.mjs` (headless Chromium E2E, 0 console/page errors)
 *   5. Always stops Java, Vite, and SKD PG on exit.
 */
import assert from "node:assert/strict"
import {spawn, spawnSync} from "node:child_process"
import crypto from "node:crypto"
import {cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync} from "node:fs"
import path from "node:path"
import {fileURLToPath} from "node:url"
import {loadSkdStand, runSkdSql} from "./skd-stand.mjs"

const ROOT = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)))
const STAND_DIR = path.join(ROOT, ".local", "verification", "skd-waves-live")
const APPS_JSON = path.join(STAND_DIR, ".local", "skd-apps.json")
const MODE = process.argv.slice(2)
const FRESH_DB = MODE.includes("--fresh-schema")
const SKIP_BROWSER = MODE.includes("--skip-browser")
const CHECK_SAVE_CLI = MODE.includes("--check-save-cli")

function readOwnerPassword(pgpassFile) {
    const lines = readFileSync(pgpassFile, "utf8").split(/\r?\n/)
    for (const raw of lines) {
        const line = raw.trim()
        if (!line || line.startsWith("#")) continue
        const parts = line.split(":")
        if (parts.length >= 5 && parts[1] === "19432" && parts[3] === "skd_owner") {
            return parts.slice(4).join(":")
        }
    }
    throw new Error("skd_owner entry not found in pgpass.conf")
}

function killTree(child) {
    if (!child || !child.pid) return
    if (process.platform === "win32") {
        spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {stdio: "ignore", windowsHide: true})
    } else {
        try { process.kill(-child.pid, "SIGKILL") } catch { try { child.kill("SIGKILL") } catch {} }
    }
}

async function waitHttp(url, timeoutMs = 60000) {
    const deadline = Date.now() + timeoutMs
    let lastErr = ""
    while (Date.now() < deadline) {
        try {
            const res = await fetch(url)
            if (res.status < 500) return
            lastErr = `HTTP ${res.status}`
        } catch (err) {
            lastErr = err instanceof Error ? err.message : String(err)
        }
        await new Promise(r => setTimeout(r, 300))
    }
    throw new Error(`Timed out waiting for ${url} (${lastErr})`)
}

function runSyncChecked(cmd, args, opts = {}) {
    const res = spawnSync(cmd, args, {encoding: "utf8", windowsHide: true, ...opts})
    if (res.error || res.status !== 0) {
        throw new Error(
            `Command failed (${res.status}): ${cmd} ${args.join(" ")}\n` +
            `stdout:\n${(res.stdout ?? "").slice(-3000)}\nstderr:\n${(res.stderr ?? "").slice(-3000)}`
        )
    }
    return res
}

function prepareStandDir(ownerPassword) {
    if (existsSync(STAND_DIR)) {
        const nm = path.join(STAND_DIR, "node_modules")
        if (existsSync(nm)) rmSync(nm, {recursive: true, force: true})
        rmSync(STAND_DIR, {recursive: true, force: true})
    }
    mkdirSync(path.join(STAND_DIR, ".local", "tmp", "tomcat"), {recursive: true})
    mkdirSync(path.join(STAND_DIR, ".local", "tmp", "uploads"), {recursive: true})
    mkdirSync(path.join(STAND_DIR, "secrets"), {recursive: true})
    mkdirSync(path.join(STAND_DIR, "src", "test"), {recursive: true})
    mkdirSync(path.join(STAND_DIR, "dist"), {recursive: true})

    symlinkSync(path.join(ROOT, "node_modules"), path.join(STAND_DIR, "node_modules"), process.platform === "win32" ? "junction" : "dir")

    for (const file of ["pom.xml", "package.json", "tsconfig.json", "tsconfig.node.json", "vite.config.ts", "css-modules.d.ts"]) {
        if (existsSync(path.join(ROOT, file))) cpSync(path.join(ROOT, file), path.join(STAND_DIR, file))
    }
    mkdirSync(path.join(STAND_DIR, "common-resources"), {recursive: true})
    cpSync(path.join(ROOT, "common-resources", "typeser-demo-apps.json"), path.join(STAND_DIR, "common-resources", "typeser-demo-apps.json"))
    for (const dir of ["scripts", "src/platform", "src/sql", "src/auth", "src/tooling", "src/java", "src/test/skd"]) {
        cpSync(path.join(ROOT, dir), path.join(STAND_DIR, dir), {recursive: true})
    }
    if (existsSync(path.join(ROOT, "src/env.d.ts"))) {
        cpSync(path.join(ROOT, "src/env.d.ts"), path.join(STAND_DIR, "src/env.d.ts"))
    }
    cpSync(path.join(ROOT, "dist", "typeser-host.jar"), path.join(STAND_DIR, "dist", "typeser-host.jar"))
    cpSync(path.join(ROOT, ".local", "skd-stand.json"), path.join(STAND_DIR, ".local", "skd-stand.json"))
    cpSync(path.join(ROOT, "secrets", "pgpass.conf"), path.join(STAND_DIR, "secrets", "pgpass.conf"))

    const deployToken = crypto.randomBytes(24).toString("hex")
    writeFileSync(path.join(STAND_DIR, "secrets", "dev-secrets.json"), JSON.stringify({
        TYPESER_DATABASE_URL: "jdbc:postgresql://127.0.0.1:19432/typeser_skd",
        TYPESER_DATABASE_USER: "skd_owner",
        TYPESER_DATABASE_PASSWORD: ownerPassword,
        TYPESER_DEPLOY_TOKEN: deployToken,
    }, null, 2) + "\n", {mode: 0o600})

    const appsManifest = {
        version: 1,
        environments: {
            dev: {
                database: "typeser_skd",
                authoringProfile: "dev",
                authoringPort: 19002,
                runtimeProfile: null,
                runtimePort: null,
                rootOrigin: null,
            },
        },
        schemas: {
            skd_test: {
                name: "configuration",
                sourcePath: "src/test/skd/fixture-app",
                localNumber: 1,
                primaryApplication: "skd_test.app",
                declareStorage: false,
                targets: {dev: {authOrigin: "http://localhost:19211"}},
            },
        },
        assets: {},
        applications: {
            "skd_test.dba": {
                name: "SKD configurator",
                schema: "skd_test",
                sourcePath: "src/test/skd/fixture-app/dba",
                siteId: 1,
                requestMode: "dba",
                authoring: {start: true, publish: false},
                actions: ["start"],
                groups: ["skd"],
                prepare: [],
                assets: {publicDir: "src/test/skd/fixture-app/dba/public", shared: null},
                targets: {dev: {entryPointId: 19200, origin: null, profiles: ["dev"]}},
            },
            "skd_test.auth": {
                name: "SKD auth",
                schema: "skd_test",
                sourcePath: "src/auth",
                siteId: 1,
                requestMode: "auth",
                authoring: {start: true, publish: false},
                actions: ["start"],
                groups: ["skd"],
                prepare: [],
                assets: {publicDir: "src/auth/public", shared: null},
                targets: {dev: {entryPointId: 19210, origin: null, profiles: ["dev"]}},
            },
            "skd_test.app": {
                name: "SKD app",
                schema: "skd_test",
                sourcePath: "src/test/skd/fixture-app/app",
                siteId: 2,
                requestMode: "corp",
                authoring: {start: true, publish: false},
                actions: ["start"],
                groups: ["skd"],
                prepare: [],
                assets: {publicDir: "src/test/skd/fixture-app/app/public", shared: null},
                targets: {dev: {entryPointId: 19220, origin: null, profiles: ["dev"]}},
            },
        },
    }
    writeFileSync(APPS_JSON, JSON.stringify(appsManifest, null, 2) + "\n", "utf8")
}

async function main() {
    runSyncChecked(process.execPath, [path.join(ROOT, "src/test/skd/skd-stand.mjs"), "--init"], {cwd: ROOT})
    const stand = loadSkdStand()
    const ownerPassword = readOwnerPassword(stand.pgpassFile)

    if (FRESH_DB) {
        runSkdSql(`DROP SCHEMA IF EXISTS skd_test CASCADE;`, {t: stand})
        runSkdSql(`DELETE FROM app.entity_root_entry_point WHERE schema = 'skd_test'; DELETE FROM app.entity_schema WHERE id = 'skd_test';`, {t: stand})
    }

    prepareStandDir(ownerPassword)

    const procs = []
    try {
        const javaLog = []
        const javaProc = spawn("java", [
            `-Dtypeser.project-root=${STAND_DIR}`,
            `-Dr1.apps.file=${APPS_JSON}`,
            "-Dspring.profiles.active=dev",
            "-jar", path.join(STAND_DIR, "dist", "typeser-host.jar"),
        ], {cwd: STAND_DIR, windowsHide: true})
        procs.push(javaProc)
        javaProc.stdout.on("data", d => javaLog.push(d.toString()))
        javaProc.stderr.on("data", d => javaLog.push(d.toString()))
        javaProc.on("exit", code => {
            if (code) console.error("Java host exited early:", code, javaLog.join("").slice(-2000))
        })

        await waitHttp("http://127.0.0.1:19002/api/health", 60000).catch(async () => {
            await waitHttp("http://127.0.0.1:19002/", 5000)
        })
        console.log("Java host 19002 ready.")

        const cliEnv = {...process.env, TYPESER_APPS_FILE: APPS_JSON}

        // 1. Save to PG (publishes skd_test with latest runtime SQL and generators)
        const savePgRes = spawnSync(process.execPath, ["scripts/typeser.mjs", "save-to-pg", "dev", "skd_test"], {
            cwd: STAND_DIR, env: cliEnv, encoding: "utf8", windowsHide: true, timeout: 120000,
        })
        if (savePgRes.error || savePgRes.status !== 0) {
            throw new Error(
                `save-to-pg failed (${savePgRes.status}):\nstdout:\n${savePgRes.stdout}\nstderr:\n${savePgRes.stderr}\njavaLog:\n${javaLog.join("").slice(-3000)}`
            )
        }
        console.log("save-to-pg PASS:", savePgRes.stdout.trim().split(/\r?\n/).slice(-3).join(" | "))

        if (CHECK_SAVE_CLI) {
            const reportsDir = path.join(STAND_DIR, "src/test/skd/fixture-app/reports")
            const beforeSummary = readFileSync(path.join(reportsDir, "skd_summary_report.skd.json"), "utf8")
            const beforeRegBal = readFileSync(path.join(reportsDir, "skd_register_balance_report.skd.json"), "utf8")
            runSyncChecked(process.execPath, ["scripts/typeser.mjs", "save-to-ts", "dev", "skd_test"], {
                cwd: STAND_DIR, env: cliEnv, timeout: 120000,
            })
            assert.equal(readFileSync(path.join(reportsDir, "skd_summary_report.skd.json"), "utf8"), beforeSummary, "SKM-12: clean save-to-ts rewrote skd_summary_report.skd.json")
            assert.equal(readFileSync(path.join(reportsDir, "skd_register_balance_report.skd.json"), "utf8"), beforeRegBal, "SKM-12: clean save-to-ts rewrote skd_register_balance_report.skd.json")
            console.log("PASS SKM-12: clean save-to-ts left .skd.json untouched")

            runSyncChecked(process.execPath, ["scripts/typeser.mjs", "save-sites", "dev", "skd_test"], {
                cwd: STAND_DIR, env: cliEnv, timeout: 120000,
            })
            const siteMdPath = path.join(STAND_DIR, "src/test/skd/fixture-app/sites/app$/md.tsx")
            const siteMd = readFileSync(siteMdPath, "utf8")
            assert(!siteMd.includes(".skd.json?raw"), "SKM-03: sites/app$/md.tsx leaked .skd.json?raw import!")
            assert(!siteMd.includes("schema_json$"), "SKM-03: sites/app$/md.tsx leaked schema_json$!")
            assert(!siteMd.includes("src/platform/query/report-metadata"), "SKM-06: sites/app$/md.tsx imported internal report-metadata path!")
            console.log("PASS SKM-03 & SKM-06: save-sites stripped schema_json$ & .skd.json?raw and imported md_report from typeser")
        }

        // Start Vite servers for skd_test.dba (19201) and skd_test.app (19221)
        const startVite = (appKey, port) => {
            const p = spawn(process.execPath, ["scripts/typeser.mjs", "start", "dev", appKey], {
                cwd: STAND_DIR, env: cliEnv, windowsHide: true,
            })
            procs.push(p)
            p.stderr.on("data", d => {
                const s = d.toString()
                if (s.includes("ERROR") || s.includes("Error")) console.error(`[vite:${appKey}]`, s.slice(0, 500))
            })
            return waitHttp(`http://localhost:${port}/`, 60000)
        }
        await Promise.all([
            startVite("skd_test.dba", 19201),
            startVite("skd_test.app", 19221),
        ])
        console.log("Vite 19201 & 19221 ready.")

        // 2. Run check-skd-live-slice.mjs
        const liveRes = runSyncChecked(process.execPath, ["src/test/skd/check-skd-live-slice.mjs"], {
            cwd: STAND_DIR, env: cliEnv, timeout: 180000,
        })
        console.log(liveRes.stdout.trim())

        // 3. Run check-skd-browser.mjs (and optionally --settings)
        if (!SKIP_BROWSER) {
            const browserRes = runSyncChecked(process.execPath, ["src/test/skd/check-skd-browser.mjs"], {
                cwd: STAND_DIR, env: cliEnv, timeout: 300000,
            })
            console.log(browserRes.stdout.trim())
            if (process.argv.includes("--browser-settings")) {
                const settingsRes = runSyncChecked(process.execPath, ["src/test/skd/check-skd-browser.mjs", "--settings"], {
                    cwd: STAND_DIR, env: cliEnv, timeout: 300000,
                })
                console.log(settingsRes.stdout.trim())
            }
        }
    } finally {
        for (const p of procs) killTree(p)
        spawnSync(process.execPath, [path.join(ROOT, "src/test/skd/skd-stand.mjs"), "--stop"], {cwd: ROOT, stdio: "inherit", windowsHide: true})
    }
}

main().catch(err => {
    console.error("SKD LIVE GATE RUNNER FAILED:", err)
    process.exit(1)
})
