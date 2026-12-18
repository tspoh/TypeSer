// Check or write missing metadata identities and normalize imports in a configuration's source files.
import fs from "node:fs/promises"
import {realpathSync} from "node:fs"
import path from "node:path"
import {randomUUID} from "node:crypto"
import {planModelSources} from "./model-sources.mjs"

async function main$() {
    const arguments$ = process.argv.slice(2)
    const configuration$ = arguments$.find(value$ => !value$.startsWith("--"))
    if (!configuration$ || !/^(?:solutions(?:\.demo)?\/[a-z0-9][a-z0-9_-]*|src\/[A-Za-z0-9_/-]+)\/md\.tsx$/.test(configuration$)) throw new Error("Expected a configuration md.tsx under solutions.demo/ or solutions/ and --check or --write")
    if (arguments$.includes("--check") === arguments$.includes("--write")) throw new Error("Choose exactly one of --check / --write")
    const root$ = realpathSync(process.cwd()), directory$ = path.posix.dirname(configuration$)
    const {sources: sources$, changed: changed$} = planModelSources(root$, directory$, {strict: false})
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
