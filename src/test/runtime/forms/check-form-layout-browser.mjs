import {checkDocumentRepost, checkDocumentWritesBrowser, checkPostingConfigurator, checkPostingRoundTrip} from "./check-document-writes-browser.mjs"
import {checkHierarchyBrowser, checkHierarchyConfigurator} from "./check-hierarchy-browser.mjs"
import {checkDemoLanding} from "../../demo/check-warehouse-portal-browser.mjs"
import {checkAppearanceBrowser, checkStyleConfigurator} from "./check-appearance-browser.mjs"
import {checkListOptionsBrowser} from "./check-list-options-browser.mjs"
import {checkIndependentPeriodicBrowser, checkIndependentPeriodicConfigurator} from "./check-independent-periodic-browser.mjs"
import assert from "node:assert/strict"
import {checkSheetViewer} from "../spreadsheet/check-viewer.mjs"
import {checkSpreadsheetBrowser} from "./check-spreadsheet-browser.mjs"
import {checkDemoReferenceFields} from "./check-reference-field-browser.mjs"
import {checkShortcutsBrowser, checkDemoShortcutsBrowser} from "./check-shortcuts-browser.mjs"
import {checkRequiredBrowser, checkTableEntryBrowser} from "./check-table-entry-browser.mjs"
import {checkTableFillCheckBrowser, checkThemeScopePortalBrowser} from "./check-table-fill-check-browser.mjs"
import {checkDemoTablesBrowser, checkTableActionsBrowser} from "./check-table-actions-browser.mjs"
import {spawn} from "node:child_process"
import {existsSync} from "node:fs"
import {mkdtemp, readFile, rm} from "node:fs/promises"
import {createServer} from "node:http"
import {tmpdir} from "node:os"
import path from "node:path"
import {setTimeout as delay} from "node:timers/promises"
import {fileURLToPath} from "node:url"
import {build} from "vite"
import {devClassSourcePlugin} from "../../../tooling/vite-dev-class-source.ts"

const root = fileURLToPath(new URL("../../../../", import.meta.url))
const result = await build({
    configFile: false, envFile: false, root, logLevel: "error",
    plugins: [devClassSourcePlugin({sourceRoot: root, ideaProject: "fixture"}).plugin],
    resolve: {alias: {src: path.join(root, "src"), "typeser-apps.json": path.join(root, "common-resources/typeser-demo-apps.json")}},
    define: {__IS_DEV__: "1", __DEV_TOKEN__: '"fixture"', "process.env.NODE_ENV": '"production"'},
    build: {write: false, minify: false, target: "esnext", lib: {
        entry: fileURLToPath(new URL(process.argv.includes("--spreadsheet-viewer")?"../spreadsheet/viewer-fixture.tsx":"./layout-browser-fixture.tsx", import.meta.url)), formats: ["es"],
    }},
})
const output = [result].flat().flatMap(chunk => chunk.output)
const js = output.find(file => file.isEntry).code
const chunks = new Map(output.filter(file => file.type === "chunk").map(file => ["/" + file.fileName, file.code]))
const css = output.find(file => file.fileName.endsWith(".css")).source
const boundary = process.argv.includes("--spreadsheet-viewer") ? "" : '<div id="boundary"></div>'
const html = '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/fixture.css"><style>body{font:16px Arial,sans-serif;--v-border:1px solid #888} .fls-window{box-sizing:border-box;width:391px;height:205px} #boundary{position:fixed;inset:16px} .authored-layout{display:grid;gap:3px} .fls-css{display:block;box-sizing:border-box;width:137px;height:41px;max-width:none;min-height:0} .custom-portal-theme{--ts-portal-accent:rgb(98, 76, 54);--v-border-color:rgb(98, 76, 54)}</style>' + boundary + '<div id="root"></div><script type="module" src="/fixture.js"></script>'
const themeCss = await readFile(path.join(root, "src/platform/styles/common-preload.css"), "utf8")
const server = createServer((req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname
    const [type, content] = pathname === "/fixture.js" ? ["text/javascript", js] :
        chunks.has(pathname) ? ["text/javascript", chunks.get(pathname)] :
        pathname === "/fixture.css" ? ["text/css", css] : pathname === "/theme.css" ? ["text/css", themeCss] :
        ["text/html", (req.url.includes("grid=") || req.url.includes("?erp")) ? html.replace("<style>", '<link rel="stylesheet" href="/theme.css"><style>') : html]
    res.writeHead(200, {"Content-Type": type})
    res.end(content)
})
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve))
const url = "http://127.0.0.1:" + server.address().port
if (process.argv.includes("--serve")) console.log("Layout fixture at " + url)
else try { await checkBrowser() } finally { server.closeAllConnections(); server.close() }

async function checkBrowser() {
    const executable = [process.env.CHROME_BIN, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
        "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/chromium", "/usr/bin/google-chrome",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(file => file && existsSync(file))
    assert.ok(executable, "Set CHROME_BIN to a Chromium/Chrome/Edge executable")
    const profile = await mkdtemp(path.join(tmpdir(), "typeser-layout-"))
    const proc = spawn(executable, ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-extensions",
        "--disable-background-networking", "--remote-debugging-port=0", "--user-data-dir=" + profile,
        ...(process.getuid?.() === 0 ? ["--no-sandbox"] : []), "about:blank"], {stdio: "ignore", windowsHide: true})
    const exited = new Promise(resolve => proc.once("exit", resolve))
    let ws, closeBrowser
    try {
        const port = await until(async () => (await readFile(path.join(profile, "DevToolsActivePort"), "utf8").catch(() => "")).split(/\r?\n/)[0])
        const tabs = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json()
        ws = new WebSocket(tabs.find(tab => tab.type === "page").webSocketDebuggerUrl)
        await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
        const pending = new Map(), errors = []
        const dialogs = []
        let sequence = 0, observeNetwork
        ws.onmessage = ({data}) => {
            const msg = JSON.parse(data)
            if (msg.method?.startsWith("Network.") || msg.method === "Fetch.requestPaused") observeNetwork?.(msg.method,msg.params)
            if (msg.method === "Page.javascriptDialogOpening" && (process.argv.includes("--hierarchy") ||
                msg.params.type === "beforeunload" && (process.argv.includes("--reference-fields") || process.argv.includes("--feature-editors") || process.argv.includes("--posting-roundtrip")))) {
                dialogs.push(msg.params)
                void send("Page.handleJavaScriptDialog",{accept:true})
            }
            if (msg.method === "Network.responseReceived" && ["Script","Stylesheet"].includes(msg.params.type) && msg.params.response.status >= 400) {
                errors.push("HTTP "+msg.params.response.status+" for "+new URL(msg.params.response.url).pathname)
            }
            if (msg.method === "Runtime.exceptionThrown") errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text)
            if (pending.has(msg.id)) {
                const {resolve, reject} = pending.get(msg.id)
                pending.delete(msg.id)
                if (msg.error) reject(Error(msg.error.message))
                else resolve(msg.result)
            }
        }
        const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
            pending.set(++sequence, {resolve, reject})
            ws.send(JSON.stringify({id: sequence, method, params, sessionId}))
        })
        closeBrowser = () => send("Browser.close")
        const evaluate = async expression => {
            const {result, exceptionDetails} = await send("Runtime.evaluate", {expression, awaitPromise: true, returnByValue: true})
            if (exceptionDetails) throw Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
            return result.value
        }
        const viewport = (width, height) => send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: false})
        const frames = () => evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))")
        const key = async (key, code, modifiers = 0) => {
            for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", {type, key, code: key, windowsVirtualKeyCode: code, modifiers})
            await frames()
        }
        await send("Runtime.enable")
        await send("Page.addScriptToEvaluateOnNewDocument",{source:"performance.setResourceTimingBufferSize(2000)"})
        await viewport(1280, 820)
        const demoOrigin = process.argv.find(arg => arg.startsWith("--demo-origin="))?.slice("--demo-origin=".length)
        if (process.argv.includes("--sizing") || !process.argv.slice(2).length) {
            for (const scale of [100,125]) {
                await send("Page.navigate", {url: url+"?sizing&scale="+scale})
                await until(() => evaluate("!!document.getElementById('fls-label') && !!window.sizingForm"))
                await frames()
                const dimensions=await evaluate(`(() => {
                    const box=id=>document.getElementById(id).getBoundingClientRect()
                    const windowBox = window.sizingForm.layout_states_$.element$.getBoundingClientRect()
                    const group = window.sizingForm.items$.Column$.coverRef$.current
                    const page = window.sizingForm.items$.Narrow$.coverRef$.current
                    return {windowWidth: windowBox.width, windowHeight: windowBox.height,
                        gaps: [group.parentElement, group.lastElementChild, page.firstElementChild].map(e=>getComputedStyle(e).rowGap),
                        editor:document.getElementById("fls-input").parentElement.getBoundingClientRect().height,
                        label:box("fls-label").height, picture:box("fls-picture").height}
                })()`)
                assert.equal(dimensions.windowWidth, 548, "floating form width at " + scale)
                assert.equal(dimensions.windowHeight, 399, "floating form height at " + scale)
                assert.deepEqual(dimensions.gaps, Array(3).fill(scale===100?"5px":"6px"), "Auto spacing on form, group and tab page at " + scale)
                for(const [name,expected] of Object.entries(scale===100?{editor:55,label:34,picture:47}:{editor:67,label:42,picture:59})) {
                    assert.ok(Math.abs(dimensions[name]-expected)<=1,"Measured "+name+" at "+scale+": "+JSON.stringify(dimensions))
                }
            }
            await send("Page.navigate",{url:url+"?sizing&css&window-css"})
            await until(()=>evaluate("!!document.getElementById('fls-label') && !!window.sizingForm"))
            const kinds=["input","unbound","label","check","picture","file","map","sheet","decoration","button","group","pages","page","bar","buttons","popup","table"]
            const result=await evaluate(`(${JSON.stringify(kinds)}).map(name=>{const e=document.querySelector(".fls-"+name); if(!e)return {name,missing:true};
                return {name,properties:[...e.style].filter(p=>/^(width|height|min-|max-|flex|align-self|margin|row-gap|column-gap|gap)/.test(p)),width:e.getBoundingClientRect().width}})`)
            for(const entry of result) {
                assert.equal(entry.missing,undefined,entry.name+" must be mounted")
                assert.deepEqual(entry.properties,[],entry.name+" must leave layout to authored CSS")
                assert.ok(Math.abs(entry.width-137)<1,entry.name+" authored width "+entry.width)
            }
            const formBox = await evaluate(`(() => {
                const element = window.sizingForm.layout_states_$.element$
                const {width, height} = element.getBoundingClientRect()
                return [width, height, ...Array.from(element.style).filter(p => /^(width|height|min-|max-)/.test(p))]
            })()`)
            assert.deepEqual(formBox, [391, 205], "the authored class controls the initial floating form size")
            console.log("PASS 17 authored CSS controls, floating form geometry and measured heights at 100/125%")
            if(process.argv.includes("--sizing")) return
        }
        if (process.argv.includes("--erp-controls")) {
            const {checkErpControlsBrowser} = await import("./check-erp-controls.mjs")
            await checkErpControlsBrowser({send, evaluate, frames, key, until, viewport, errors}, demoOrigin ? new URL("/2547?token=1", demoOrigin).href : url + "?erp")
            return
        }
        if (process.argv.includes("--choice-union-p1")) {
            const {checkChoiceUnionBrowser} = await import("./check-choice-union-browser.mjs")
            await checkChoiceUnionBrowser({send, evaluate, frames, key, until, errors}, demoOrigin)
            return
        }
        if (process.argv.includes("--workspace-controls")) {
            const {checkWorkspaceControls} = await import("./check-workspace-controls-browser.mjs")
            await checkWorkspaceControls({send, evaluate, frames, key, until, viewport, errors}, demoOrigin)
            return
        }
        if (process.argv.includes("--feature-lists")) {
            const {checkFeatureLists} = await import("./check-feature-lists-browser.mjs")
            await checkFeatureLists({send, evaluate, key, until, viewport, errors}, demoOrigin)
            return
        }
        if (process.argv.includes("--feature-editors")) {
            const {checkFeatureEditors} = await import("./check-feature-editors-browser.mjs")
            await checkFeatureEditors({send, evaluate, frames, key, until, viewport, errors}, demoOrigin)
            return
        }
        if (process.argv.includes("--feature-subscriptions")) {
            const {checkFeatureSubscriptions} = await import("./check-feature-subscriptions-browser.mjs")
            await checkFeatureSubscriptions({send, evaluate, frames, key, until, viewport, errors}, demoOrigin)
            return
        }
        if (process.argv.includes("--feature-tabs")) {
            const {checkFeatureTabs} = await import("./check-feature-tabs-browser.mjs")
            await checkFeatureTabs({send, evaluate, frames, key, until, viewport, errors}, demoOrigin)
            return
        }
        if (process.argv.includes("--warehouse-layout")) {
            assert.ok(demoOrigin, "Pass --demo-origin for the warehouse site")
            for (const [route, heading] of [["goods-receipts", "Number"], ["warehouses", "Document prefix"]]) {
                await viewport(1440, 650)
                await send("Page.navigate", {url: new URL(route, demoOrigin).href})
                const table = `[...document.querySelectorAll("table")].find(t => t.tHead?.innerText.includes(${JSON.stringify(heading)}))`
                await until(() => evaluate(`!!(${table})?.tBodies[0]?.querySelector("tr[aria-rowindex]")`))
                const measureList = () => evaluate(`(() => {
                    const t=${table}, v=t.parentElement.getBoundingClientRect()
                    const rows=[...t.tBodies[0].querySelectorAll("tr[aria-rowindex]")].map(r=>r.getBoundingClientRect().height)
                    return {viewport:v.height,row:rows[0],uniform:rows.every(h=>Math.abs(h-rows[0])<1)}
                })()`)
                const small=await measureList()
                await viewport(1440,900)
                await until(async () => (await measureList()).viewport > small.viewport+240)
                const large=await measureList()
                assert.ok(Math.abs(large.viewport-small.viewport-250)<2 && small.row===large.row && large.uniform,route+" resizes the table viewport and preserves row height "+JSON.stringify({small,large}))
                console.log("PASS "+route+" at 650/900", small, large)
            }
            return
        }
        if (process.argv.includes("--developer-demo") || process.argv.includes("--feature-presentation")) {
            const {checkDeveloperDemo} = await import("../../demo/check-developer-demo-browser.mjs")
            await checkDeveloperDemo({send,evaluate,until,viewport,errors,key},demoOrigin)
            return
        }
        if (process.argv.includes("--hierarchy-null") || process.argv.includes("--hierarchy-null-pictures")) {
            const {checkHierarchyNullGroups,checkHierarchyNullPictures} = await import("./check-hierarchy-null-browser.mjs")
            const check = process.argv.includes("--hierarchy-null") ? checkHierarchyNullGroups : checkHierarchyNullPictures
            await check({send,evaluate,until,errors},demoOrigin)
            return
        }
        if (process.argv.includes("--stock-opening")) {
            const {checkStockOpening} = await import("../../demo/check-warehouse-portal-browser.mjs")
            await checkStockOpening({send,evaluate,until,errors,onNetwork:fn=>{observeNetwork=fn}},demoOrigin,
                process.argv.find(arg=>arg.startsWith("--stock-row="))?.slice(12),process.argv.includes("--loaded-pack"))
            return
        }
        if (process.argv.includes("--stock-mobile")) {
            const {checkStockMobile} = await import("../../demo/check-warehouse-portal-browser.mjs")
            await checkStockMobile({send, evaluate, until, frames, errors}, demoOrigin)
            return
        }
        if (process.argv.includes("--demo-landing")) {
            await send("Network.enable")
            await checkDemoLanding({send,evaluate,until,viewport},demoOrigin)
            assert.deepEqual(errors,[])
            return
        }
        if (process.argv.includes("--warehouse-sign-in")) {
            const {checkWarehouseSignIn} = await import("../../demo/check-warehouse-portal-browser.mjs")
            await checkWarehouseSignIn({send,evaluate,until,errors},demoOrigin)
            return
        }
        if (process.argv.includes("--warehouse-portal")) {
            const {checkWarehousePortal} = await import("../../demo/check-warehouse-portal-browser.mjs")
            await checkWarehousePortal({send,evaluate,until,viewport,errors,profile},demoOrigin)
            return
        }
        const publishedDemo = process.argv.includes("--published-demo-features")
        if (publishedDemo || process.argv.includes("--warehouse-workspace")) await send("Network.enable")
        if (process.argv.includes("--warehouse-workspace")) {
            const {checkStandardWorkspace} = await import("../../demo/check-warehouse-portal-browser.mjs")
            await checkStandardWorkspace({send,evaluate,until,errors,profile,viewport},demoOrigin,true)
            return
        }
        if (process.argv.includes("--published-empty-home") || publishedDemo) {
            const homeText = publishedDemo ? "One model, three sites" : "Blank application"
            const origin = new URL(demoOrigin).origin
            assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname))
            const bootstrap = process.env.TYPESER_TEST_AUTH_BOOTSTRAP
            if (bootstrap) await send("Page.addScriptToEvaluateOnNewDocument", {source:
                "if (location.origin === "+JSON.stringify(origin)+") sessionStorage.setItem('r1-auth-bootstrap',"+JSON.stringify(bootstrap)+")"})
            await send("Page.navigate", {url: new URL("/home", origin).href})
            const state = await until(() => evaluate(`(() => {
                if (document.body?.innerText.includes(${JSON.stringify(homeText)})) return "home"
                if ([...document.querySelectorAll("button")].some(button => button.textContent.trim() === "Log in")) return "login"
                return false
            })()`)).catch(() => {
                throw Error("Published Home and its sign-in screen both failed to render. Browser exceptions: " + errors.join(", "))
            })
            if (state === "login") {
                await send("Runtime.evaluate",{userGesture:true,expression:
                    "[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Log in').click()"})
                const popup = await until(async () => (await (await fetch("http://127.0.0.1:"+port+"/json/list")).json())
                    .find(tab => tab.type==="page" && tab.url.startsWith("http://localhost:") && new URL(tab.url).origin!==origin))
                const auth = new WebSocket(popup.webSocketDebuggerUrl)
                await new Promise((resolve,reject)=>{auth.onopen=resolve;auth.onerror=reject})
                let authId = 0
                const authEval = expression => new Promise((resolve,reject)=>{
                    const id=++authId
                    auth.onmessage=event=>{const message=JSON.parse(event.data);if(message.id===id) {
                        if(message.error||message.result?.exceptionDetails)reject(Error("Local sign-in form failed"))
                        else resolve(message.result.result.value)
                    }}
                    auth.send(JSON.stringify({id,method:"Runtime.evaluate",params:{expression,returnByValue:true,userGesture:true}}))
                })
                try {
                    await until(()=>authEval("!!document.querySelector('input[aria-label=\"Development account\"]')"))
                    await authEval("(()=>{const f=document.querySelector('input[aria-label=\"Development account\"]');"+
                        "Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(f,'1');"+
                        "f.dispatchEvent(new Event('input',{bubbles:true}));f.form.requestSubmit();return true})()")
                } finally {auth.close()}
                await until(()=>evaluate("document.body?.innerText.includes("+JSON.stringify(homeText)+")"))
            }
            assert.ok(await evaluate("performance.getEntriesByType('resource').some(e => new URL(e.name).pathname === '/-main.mjs')"))
            assert.deepEqual(errors, [])
            if (publishedDemo) {
                const {checkStandardWorkspace} = await import("../../demo/check-warehouse-portal-browser.mjs")
                await checkStandardWorkspace({send,evaluate,until,errors,profile,onNetwork:fn=>{observeNetwork=fn}},origin,false)
                await checkListOptionsBrowser({send,evaluate,frames,until,viewport,errors},origin,true)
                return
            }
            console.log("PASS published empty_template Home loaded the protected main module in Chromium")
            return
        }
        if (process.argv.includes("--review-warehouse")) {
            const {checkReviewWarehouse} = await import("./check-review-warehouse.mjs")
            await checkReviewWarehouse({send,evaluate,frames,key,until,viewport,errors},demoOrigin)
            return
        }
        if (process.argv.includes("--command-groups") || process.argv.includes("--chooser")) {
            const {checkCommandGroups} = await import("./check-command-groups-browser.mjs")
            await checkCommandGroups({send, evaluate, frames, key, until, errors}, demoOrigin)
            return
        }
        if (process.argv.includes("--appearance") || process.argv.includes("--style-configurator")) {
            assert.ok(demoOrigin, "Pass the local application or configurator origin")
            const check = process.argv.includes("--appearance") ? checkAppearanceBrowser : checkStyleConfigurator
            await check({send, evaluate, frames, until, viewport, errors}, demoOrigin)
            return
        }
        if (process.argv.includes("--list-options")) {
            assert.ok(demoOrigin, "Pass the local Warehouse application origin")
            await checkListOptionsBrowser({send, evaluate, frames, until, viewport, errors}, demoOrigin)
            return
        }
        if (process.argv.includes("--hierarchy")) {
            assert.ok(demoOrigin, "Pass the disposable hierarchy fixture application origin")
            await checkHierarchyBrowser({send,evaluate,frames,key,until,dialogs}, demoOrigin)
            return
        }
        if (process.argv.includes("--hierarchy-configurator")) {
            assert.ok(demoOrigin, "Pass the DBA origin of the hierarchy fixture")
            await checkHierarchyConfigurator({send,evaluate,frames,until},demoOrigin)
            return
        }
        if (process.argv.includes("--independent-configurator")) {
            assert.ok(demoOrigin, "Pass the DBA origin for the disposable periodic-register fixture")
            await checkIndependentPeriodicConfigurator({send,evaluate,frames,until,key}, demoOrigin)
            return
        }
        if (process.argv.includes("--independent-periodic")) {
            assert.ok(demoOrigin, "Pass the root of the isolated periodic-register application")
            await checkIndependentPeriodicBrowser({send,evaluate,frames,until,key}, demoOrigin)
            return
        }
        if (process.argv.includes("--spreadsheet-viewer")) {
            await checkSheetViewer({send,evaluate,until,frames,key},url)
            return
        }
        if (process.argv.includes("--spreadsheet")) {
            assert.ok(demoOrigin, "Pass --demo-origin for the local Warehouse application")
            await checkSpreadsheetBrowser({send,evaluate,frames,until,key,viewport,errors},demoOrigin)
            return
        }
        if (process.argv.includes("--reference-fields")) {
            assert.ok(demoOrigin, "Pass --demo-origin for the local Warehouse application")
            await checkDemoReferenceFields({send, evaluate, key, frames, until, viewport, errors}, demoOrigin, process.argv.includes("--write-reference-fixture"))
            return
        }
        if (process.argv.includes("--posting-configurator")) {
            await checkPostingConfigurator({send, evaluate, key, frames, until, errors}, demoOrigin)
            return
        }
        if (process.argv.includes("--document-repost") || process.argv.includes("--posting-roundtrip")) {
            const check = process.argv.includes("--document-repost") ? checkDocumentRepost : checkPostingRoundTrip
            await check({send,evaluate,key,frames,until,errors,watch:listener=>{observeNetwork=listener}},demoOrigin)
            return
        }
        if (process.argv.includes("--document-writes")) {
            await checkDocumentWritesBrowser({send,evaluate,key,frames,errors,watch:listener=>{observeNetwork=listener}},demoOrigin)
            return
        }
        if (process.argv.includes("--shortcuts")) {
            const context = {send, url, evaluate, key, frames, until, viewport, errors}
            if (demoOrigin) await checkDemoShortcutsBrowser(context, demoOrigin)
            else await checkShortcutsBrowser(context)
            return
        }
        if (demoOrigin) {
            await checkDemoTablesBrowser({send, evaluate, frames, key, until, viewport, errors}, demoOrigin)
            return
        }
        if (process.argv.includes("--table-actions")) {
            await checkTableActionsBrowser({send, url, evaluate, key, frames, until, viewport, errors})
            return
        }
        if (process.argv.includes("--table-fill-check")) {
            await checkTableFillCheckBrowser({send, url, evaluate, key, frames, until, viewport, errors})
            await checkThemeScopePortalBrowser({send, url, evaluate, key, frames, until, viewport, errors})
            return
        }
        if (process.argv.includes("--required")) {
            await checkRequiredBrowser({send, url, evaluate, frames, until, errors})
            return
        }
        if (process.argv.includes("--table")) {
            await checkTableEntryBrowser({send, url, evaluate, key, frames, until, viewport, errors})
            return
        }
        await send("Page.navigate", {url})
        await until(async () => {
            if (errors.length) throw Error(errors.join("\n"))
            return evaluate("!!window.layoutProbe?.cover('Narrow$')")
        })
        const probe = "window.layoutProbe"
        const measure = () => evaluate(probe + ".measure()")
        const select = async name => {
            await evaluate(probe + ".select(" + JSON.stringify(name) + ")")
            await until(() => evaluate(probe + ".active(" + JSON.stringify(name) + ")"))
            await frames()
        }
        const first = await measure()
        assert.ok(first.tableWidth > 400 && first.width >= first.tableWidth, "the initial window fits the inactive table: " + JSON.stringify(first))
        assert.ok(first.elasticWidth > first.fixedWidth * 2 && first.elasticRightGap <= 2, "stretch on first tab: " + JSON.stringify(first))
        assert.ok(first.tallHeight > first.height * .65, "the tall page contributes on first layout")
        assert.deepEqual(first.guard, [false, false, true, "none", false], "inactive panel access, inert, pointer events, focus")
        assert.equal(first.optional, false)
        assert.equal(first.labelled, true, "each page and its tab reference one another")
        assert.equal(first.custom, true)
        assert.equal(first.captions, true, "shared field control start across a nested group")
        assert.equal(first.implicitReference, true, "the reference metadata stretches its Auto parent on opening")
        assert.equal(first.scrollGroup, true, "only the bounded group with local scrolling becomes a scroll container")
        assert.equal(first.rightAligned, true, "a rigid field follows right alignment in its group")
        assert.equal(first.sharedHeight, true, "two Auto groups share extra height between their textarea editors")
        assert.ok(first.memoCaptionGaps.every(gap => gap >= -1 && gap < 9), "stretched editors stay next to their top or bottom caption: " + first.memoCaptionGaps)
        assert.equal(first.row, true, "horizontal row, spacing, and flexible sibling")
        assert.deepEqual(first.gaps, {vertical: 5, horizontal: 5, none: 0, custom: "3px"}, "sibling gaps for Auto, None and authored CSS")
        const geometry = m => [m.x, m.y, m.width, m.height]
        const initial = geometry(first)
        await until(() => evaluate(probe + ".opening()"))
        assert.deepEqual(await evaluate(probe + ".opening()"), initial, "geometry on the first rendered frame")
        assert.ok(first.fixedInput > 90, "caption leaves room for the fixed-width editor")
        const popupTrigger = "[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Fixture actions')"
        assert.equal(await evaluate(popupTrigger), false)
        await evaluate(probe + ".enableAction(true)")
        await until(() => evaluate(popupTrigger))
        await evaluate(probe + ".enableAction(false)")
        await until(async () => !(await evaluate(popupTrigger)))
        await viewport(1280, 1650)
        await frames()
        const roomy = await measure()
        assert.ok(roomy.height < 1610, "the height witness is free of the viewport cap")
        assert.ok(roomy.preferredTableHeight > 0 && roomy.visibleTableHeight >= roomy.preferredTableHeight - 2,
            "the inactive table reserves height for its configured rows")
        await viewport(1280, 820)
        await frames()
        assert.deepEqual(geometry(await measure()), initial, "auto window follows the workspace")
        const point = await evaluate(probe + ".inactivePoint()")
        for (const type of ["mousePressed", "mouseReleased"])
            await send("Input.dispatchMouseEvent", {type, x: point[0], y: point[1], button: "left", clickCount: 1})
        assert.ok(await evaluate(probe + ".active('Narrow') && " + probe + ".active('Inner one')"), "pointer reached an inactive panel")
        for (const name of ["Wide", "Inner two", "Tall", "Narrow"]) {
            await select(name)
            assert.deepEqual(geometry(await measure()), initial, "stable geometry after " + name)
        }
        assert.equal(await evaluate(probe + ".openInnerMenu()"), false, "the registered menu of an inactive page refuses activation")
        await select("Wide")
        assert.equal(await evaluate(probe + ".openInnerMenu()"), true, "All tabs remains reachable when every tab fits")
        await key("Escape", 27)
        await until(async () => !await evaluate(probe + ".innerMenuVisible()"))
        await evaluate(probe + ".limitInnerTabs(\u002790px\u0027)")
        await frames()
        assert.equal(await evaluate(probe + ".openInnerMenu()"), true, "overflowed tabs can be reached from the menu")
        assert.equal(await evaluate(probe + ".innerMenuVisible()"), true)
        await evaluate(probe + ".switchFromCode()")
        await until(async () => !await evaluate(probe + ".innerMenuVisible()"))
        await evaluate(probe + ".limitInnerTabs('')")
        assert.equal(await evaluate(probe + ".active('Tall')"), true, "hiding the owner closes its portaled menu")
        await select("Narrow")
        assert.equal(first.autoParent, false)
        await evaluate(probe + ".leafStretch(true)")
        await frames()
        assert.equal((await measure()).autoParent, true, "a nested field changing its horizontal stretch updates the ancestor")
        await evaluate(probe + ".leafStretch(false)")
        await frames()
        assert.equal((await measure()).autoParent, false)
        await evaluate(probe + ".focusFirst()")
        for (let i = 0; i < 12; i++) {
            await key("Tab", 9)
            assert.equal(await evaluate(probe + ".focusIsHidden()"), false, "Tab entered an inactive panel")
        }
        await evaluate(probe + ".popup()")
        await until(() => evaluate(probe + ".popupOpen()"))
        await key("Escape", 27)
        assert.equal(await evaluate(probe + ".popupOpen()"), false, "Escape closes the native group popup")
        await evaluate(probe + ".collapse()")
        await frames()
        assert.equal((await measure()).collapsed, true)
        await select("Tall")
        await select("Narrow")
        assert.equal((await measure()).collapsed, true)
        await evaluate(probe + ".reveal(true)")
        await until(async () => (await measure()).optional)
        const expanded = geometry(await measure())
        assert.ok(expanded[2] > initial[2] && expanded[2] <= 1240, "newly visible page grows within the work area: " + expanded)
        await select("Optional")
        assert.deepEqual(geometry(await measure()), expanded)
        await evaluate(probe + ".reveal(false)")
        await until(async () => !(await measure()).optional)
        assert.deepEqual(geometry(await measure()), initial, "hiding the oversized page releases its width")
        const dynamicAlignment = () => evaluate(probe + ".cover('Dynamic$').style.alignSelf")
        const generatedWidth = () => evaluate(probe + ".cover('Generated$').getBoundingClientRect().width")
        await evaluate(probe + ".dynamic('reference')")
        await until(() => evaluate("!!" + probe + ".cover('Generated$')"))
        assert.equal(await dynamicAlignment(), "stretch", "a newly bound reference stretches its group before the first focus")
        const openingFieldWidth = await generatedWidth()
        await evaluate(probe + ".cover('Generated$').querySelector('input').focus()")
        await frames()
        assert.equal(await generatedWidth(), openingFieldWidth, "focusing a generated input preserves its opening width")
        await evaluate(probe + ".dynamic('text')")
        await frames()
        assert.equal(await dynamicAlignment(), "flex-start", "rebinding to fixed-width text releases group stretch")
        await evaluate(probe + ".dynamic('reference')")
        await frames()
        assert.equal(await dynamicAlignment(), "stretch", "rebinding restores the reference width without moving focus")
        await evaluate(probe + ".dynamic('wide')")
        await frames()
        assert.ok((await measure()).width > initial[2], "a generated field changes the intrinsic size of an open form")
        await evaluate(probe + ".dynamic(null)")
        await frames()
        assert.deepEqual(geometry(await measure()), initial, "removing the generated field releases its width")
        const windowControl = label => `document.querySelector('header button[aria-label="${label}"]')`
        const maximize = windowControl("Maximize form"), restore = windowControl("Restore form size")
        const available = () => evaluate("['x','y','width','height'].map(k => document.getElementById('boundary').getBoundingClientRect()[k])")
        assert.equal(await evaluate(maximize + '.nextElementSibling.getAttribute("aria-label")'), "Close form")
        await evaluate(maximize + ".click()")
        await frames()
        assert.deepEqual(geometry(await measure()), await available(), "maximized window fits all four workspace edges")
        await evaluate(probe + ".reveal(true)")
        await until(async () => (await measure()).optional)
        await evaluate(probe + ".showWindow(false)")
        await until(() => evaluate("!" + restore))
        await evaluate(probe + ".showWindow(true)")
        await until(() => evaluate("!!" + restore))
        await evaluate(restore + ".focus()")
        assert.equal(await evaluate("document.activeElement === " + restore), true, "restore accepts keyboard focus")
        await send("Input.dispatchKeyEvent", {type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r"})
        await send("Input.dispatchKeyEvent", {type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13})
        await frames()
        assert.equal(await evaluate("!!" + maximize), true, "Enter activates the restore button")
        assert.ok((await measure()).width >= initial[2], "restored auto-sized form measures its larger contents")
        await evaluate(probe + ".reveal(false)")
        await frames()
        assert.deepEqual(geometry(await measure()),initial,"restored auto-size follows the original content again")
        const start = await evaluate(probe + ".resizeCorner()")
        for (const [type, x, y, buttons] of [["mousePressed", ...start, 1], ["mouseMoved", start[0]-110, start[1]-90, 1], ["mouseReleased", start[0]-110, start[1]-90, 0]])
            await send("Input.dispatchMouseEvent", {type, x, y, button: "left", buttons, clickCount: 1})
        await frames()
        const manual = geometry(await measure())
        assert.ok(manual[2] < initial[2]-90 && manual[3] < initial[3]-70, "native window resize: " + manual)
        await evaluate(maximize + ".click()")
        await viewport(430, 540)
        await frames()
        assert.deepEqual(geometry(await measure()), await available(), "maximized window tracks a smaller workspace")
        await viewport(1280, 820)
        await frames()
        const titlePoint = await evaluate("(()=>{const r=document.querySelector('section > header strong').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()")
        for (const count of [1, 2]) for (const type of ["mousePressed","mouseReleased"])
            await send("Input.dispatchMouseEvent", {type, x:titlePoint[0], y:titlePoint[1], button:"left", clickCount:count})
        await frames()
        assert.deepEqual(geometry(await measure()), manual, "double-click restores the manually sized window at its original position")
        await select("Wide")
        assert.deepEqual(geometry(await measure()), manual)
        await viewport(430, 540)
        await frames()
        const narrow = await measure()
        assert.ok(narrow.x >= 16 && narrow.y >= 16 && narrow.x+narrow.width <= 414 && narrow.y+narrow.height <= 524, "clamp on workspace resize")
        assert.ok(narrow.tableScroll, "wide table scrolls in the narrower window")
        await select("Tall")
        assert.ok((await measure()).tallScroll, "tall page scrolls in the smaller window")
        await select("Narrow")
        assert.equal((await measure()).adaptive, true, "HorizontalIfPossible keeps a row on the narrow viewport")
        await viewport(1280, 820)
        await frames()
        assert.deepEqual(geometry(await measure()), manual, "restoring the work area restores the manual size")
        await send("Page.navigate", {url: url + "/?modal=1"})
        await until(() => evaluate("!!window.layoutProbe?.opening() && window.layoutProbe.isLocked()"))
        assert.deepEqual(geometry(await measure()), initial, "owner-locked form uses the same initial geometry")
        await select("Wide")
        assert.deepEqual(geometry(await measure()), initial, "modal geometry is stable on tab change")
        assert.deepEqual(errors, [], "browser exceptions")
        await checkTableEntryBrowser({send, url, evaluate, key, frames, until, viewport, errors})
        await checkTableActionsBrowser({send, url, evaluate, key, frames, until, viewport, errors})
        await checkShortcutsBrowser({send, url, evaluate, key, frames, until, viewport, errors})
        console.log("PASS form layout in Chromium: initial " + initial + ", manual " + manual + ", small " + geometry(narrow))
    } finally {
        if (ws?.readyState === WebSocket.OPEN && closeBrowser) {
            await closeBrowser().catch(() => {})
            await Promise.race([exited, delay(1500)])
        }
        ws?.close()
        if (proc.exitCode === null) proc.kill()
        await exited
        await rm(profile, {recursive: true, force: true, maxRetries: 8, retryDelay: 100})
    }
}
async function until(check, attempts = 150) {
    for (let attempt = 0; attempt < attempts; ++attempt) {
        const result = await check()
        if (result) return result
        await delay(80)
    }
    throw Error("Browser condition timed out: " + check)
}
