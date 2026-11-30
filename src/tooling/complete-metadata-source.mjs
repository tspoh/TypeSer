// Check or write missing metadata identities and normalize imports in a configuration's source files.
import fs from "node:fs/promises"
import {realpathSync} from "node:fs"
import path from "node:path"
import {randomUUID} from "node:crypto"
import {completeSourceIdentities$, normalizeAuthoringImports$, sourceModulePaths$} from "../platform/configurator/source-authoring.ts"

async function main$() {
    const arguments$ = process.argv.slice(2)
    const configuration$ = arguments$.find(value$ => !value$.startsWith("--"))
    if (!configuration$ || !/^(?:solutions(?:\.demo)?\/[a-z0-9][a-z0-9_-]*|src\/[A-Za-z0-9_/-]+)\/md\.tsx$/.test(configuration$)) throw new Error("Expected a configuration md.tsx under solutions.demo/ or solutions/ and --check or --write")
    if (arguments$.includes("--check") === arguments$.includes("--write")) throw new Error("Choose exactly one of --check / --write")
    const root$ = realpathSync(process.cwd()), directory$ = path.posix.dirname(configuration$)
    const sources$ = new Map(), pending$ = [configuration$, directory$ + "/md-forms.tsx"]
    for (let index$ = 0; index$ < pending$.length; index$++) {
        const file$ = pending$[index$]
        if (sources$.has(file$)) continue
        if (!file$.startsWith(directory$ + "/") || file$.split("/").some(part$ => ['.', '..', '.git', 'node_modules'].includes(part$))) throw new Error("Source outside configuration: " + file$)
        const absolute$ = path.resolve(root$, file$), physical$ = realpathSync(absolute$)
        if (physical$ !== absolute$) throw new Error("Source links are not allowed: " + file$)
        const source$ = await fs.readFile(absolute$, "utf8"); sources$.set(file$, source$)
        for (const module$ of sourceModulePaths$(source$)) {
            if (module$.includes("?") || !module$.startsWith(".") && !module$.startsWith(directory$ + "/")) continue
            const target$ = module$.startsWith(".") ? path.posix.normalize(path.posix.join(path.posix.dirname(file$), module$)) : module$
            if (!target$.startsWith(directory$ + "/") || target$.includes("/sites/")) continue
            if (target$.split("/").some(part$ => ['.', '..', '.git', 'node_modules'].includes(part$))) throw new Error("Restricted reference source: " + target$)
            for (const extension$ of ["", ".tsx", ".ts"]) {
                const candidate$ = target$ + extension$
                if (!/\.tsx?$/.test(candidate$)) continue
                try { if ((await fs.stat(path.resolve(root$, candidate$))).isFile()) { pending$.push(candidate$); break } }
                catch (error$) { if (error$.code !== "ENOENT") throw error$ }
            }
        }
    }
    const planned$ = completeSourceIdentities$(sources$)
    for (const [file$, source$] of planned$) planned$.set(file$, normalizeAuthoringImports$(source$, file$, planned$))
    const changed$ = [...planned$].filter(([file$, source$]) =>
        source$.replaceAll("\r\n", "\n") !== sources$.get(file$).replaceAll("\r\n", "\n"))
    if (arguments$.includes("--check")) {
        if (changed$.length) throw new Error("Run --write to complete: " + changed$.map(([file$]) => file$).join(", "))
        console.log(`PASS: ${sources$.size} current configuration source files; identities/imports complete`); return
    }
    // Preflight every baseline before any write; recheck each file at its operation boundary.
    for (const [file$] of changed$) if (await fs.readFile(path.resolve(root$, file$), "utf8") !== sources$.get(file$)) throw new Error("Source changed since planning: " + file$)
    for (const [file$, source$] of changed$) {
        const absolute$ = path.resolve(root$, file$)
        if (realpathSync(absolute$) !== absolute$ || await fs.readFile(absolute$, "utf8") !== sources$.get(file$)) throw new Error("Source changed during completion: " + file$)
        const staged$ = absolute$ + ".authoring-" + randomUUID() + ".tmp"
        try { await fs.writeFile(staged$, source$, {flag: "wx"}); await fs.rename(staged$, absolute$) }
        finally { await fs.rm(staged$, {force: true}) }
    }
    console.log(`Completed ${changed$.length} files from ${sources$.size} current configuration sources; reload before Save to PG`)
}
await main$()
