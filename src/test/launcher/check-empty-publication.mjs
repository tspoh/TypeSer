import assert from "node:assert/strict"
import {execFileSync} from "node:child_process"
import {fileURLToPath} from "node:url"

const root = fileURLToPath(new URL("../../../", import.meta.url))
const cli = ["scripts/typeser.mjs"]
const args = ["dev", "empty_template.app"]
function run(args, capture = false) {
    return execFileSync(process.execPath, args, {cwd: root, encoding: "utf8", windowsHide: true,
        stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit"})
}
const [target] = JSON.parse(run([...cli, "inspect", ...args], true))
assert.equal(target.requestMode, "corp")
for (const origin of [target.deployOrigin, target.bundleOrigin]) {
    assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname), "Local publication host required")
}
run([...cli, "build", ...args])
run([...cli, "publish", ...args])
const response = await fetch(new URL("/api/health-status", target.deployOrigin))
assert.equal(response.status, 200)
const app = (await response.json()).apps[target.entryPointId]
assert.equal(app.ready, true)
assert.equal(app.pg, app.jsPg)
const revision = execFileSync("git", ["rev-parse", "HEAD"], {cwd: root, encoding: "utf8", windowsHide: true}).trim()
assert.equal(app.gitSha, revision)
const page = await fetch(new URL("/home", target.bundleOrigin))
assert.equal(page.status, 200)
const entry = (await page.text()).match(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/)?.[1]
assert.match(entry ?? "", /^\/launcher-[^/]+\.mjs$/, "Published corporate HTML must load the public launcher")
const launcher = await fetch(new URL(entry, target.bundleOrigin))
assert.equal(launcher.status, 200)
assert.match(launcher.headers.get("content-type") ?? "", /javascript/)
console.log("PASS published HTML serves its public launcher at revision", revision)
run(["src/test/runtime/forms/check-form-layout-browser.mjs", "--published-empty-home", "--demo-origin=" + target.bundleOrigin])
