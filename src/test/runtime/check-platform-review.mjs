import {spawnSync} from "node:child_process"
import {fileURLToPath} from "node:url"

function check$() {
    const launcher$ = fileURLToPath(new URL("../../../scripts/typeser.mjs", import.meta.url))
    const checks$ = [
        ["check-persistent-codec"], ["check-metadata-source-context"], ["check-tree-interaction"],
        ["check-ordinary-interaction"], ["check-ui-intent"], ["check-demo-form-playback"],
        ["check-form-reinitialize"], ["check-review-runtime"], ["check-review-fixes"],
        ["check-reactive-scan"], ["check-postcommit-notification"], ["check-source-authoring"],
        ["check-review-a10-a20"], ["check-runtime-fixtures"], ["check-browser-settings-mangled"],
        ["check-filter-semantics", "--browser-only"],
    ]
    for (const [script$, ...args$] of checks$) {
        const result$ = spawnSync(process.execPath, [launcher$, "tool", script$, ...args$], {stdio: "inherit"})
        if (result$.error) throw result$.error
        if (result$.status !== 0) throw new Error(`${script$} failed: ${result$.status}`)
    }
    console.log(`PASS ${checks$.length} platform review checks`)
}
check$()
