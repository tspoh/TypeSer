import assert from "node:assert/strict"
import {spawn} from "node:child_process"
import crypto from "node:crypto"
import {writeFileSync, existsSync, mkdtempSync, readFileSync, rmSync} from "node:fs"
import os from "node:os"
import path from "node:path"
import {inflateRawSync} from "node:zlib"
import {runSkdSql} from "./skd-stand.mjs"

const SCHEMA = "skd_test"
const APP_ORIGIN = "http://localhost:19221"
const DBA_VITE_ORIGIN = "http://localhost:19201"

function findBrowserExecutable() {
    const candidates = [
        process.env.CHROME_BIN,
        "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
        "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
        "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    ]
    const hit = candidates.find(p => p && existsSync(p))
    if (!hit) throw new Error("No Chromium/Edge executable found on host")
    return hit
}

function mintDevCookieObj(origin, entryPointId, siteId, email, sessSuffix) {
    const token = crypto.randomBytes(24).toString("base64url")
    const tokenHashHex = crypto.createHash("sha256").update(token, "utf8").digest("hex")
    const originHash = crypto.createHash("sha256").update(origin, "utf8").digest("hex")
    const name = `R1_SESSION_${SCHEMA}_${entryPointId}_${originHash}`
    const sessId = `90000000-0000-0000-0000-${sessSuffix}0002`
    runSkdSql(`
        DELETE FROM a_auth_session WHERE id = '${sessId}';
        INSERT INTO a_auth_session (id, owner, site_id, token_hash, expire, version)
        SELECT '${sessId}', id, ${siteId}, decode('${tokenHashHex}', 'hex'), clock_timestamp() + interval '1 hour', version
          FROM a_auth_user WHERE email = '${email}';
    `, {schema: SCHEMA})
    return {name, value: token, url: origin, path: "/", httpOnly: true, sameSite: "Lax"}
}

function seedObsoleteSettings(issue="resource") {
    const sample = {
        resource: '{"resources":["quantity$","op_no$"]}',
        selection: '{"selection":["quantity$","missing$"]}',
        flags: '{"detailMode":"something","includeDetails":"other","showGrandTotal":"off","totalsPlacement":"other"}',
    }[issue]
    assert(sample)
    const inserted = runSkdSql(`
        INSERT INTO a_skd_user_settings(user_ref,site,report_code,variant_name,schema_version,settings)
        SELECT u.id,'00000000-0000-0000-0000-000000020066','skd_summary_report','Default',
               p.pg_version,'${sample}'
          FROM a_auth_user u CROSS JOIN a_runtime_publication p WHERE u.email='1@localhost'
        ON CONFLICT (user_ref,site,report_code,variant_name,settings_key) DO UPDATE
           SET generation=a_skd_user_settings.generation+1, schema_version=excluded.schema_version, settings=excluded.settings
         WHERE a_skd_user_settings.settings='null'::jsonb
        RETURNING 1;
    `, {schema:SCHEMA})
    assert.equal(inserted, "1", "Expected an empty fixture profile")
}

async function resetTestSettings(cookie) {
    // Only the initially empty test profile, including incomplete runs.
    const saved=()=>runSkdSql(`
        SELECT report_code,variant_name FROM a_skd_user_settings
         WHERE site='00000000-0000-0000-0000-000000020066'
           AND report_code IN ('skd_summary_report','skd_stock_bt_report','skd_ledger_report','skd_require_begin','skd_require_end')
           AND settings <> 'null'::jsonb AND user_ref = (SELECT id FROM a_auth_user WHERE email = '1@localhost');
    `, {schema:SCHEMA})
    for (const row of saved().split("\n").filter(Boolean)) {
        const [reportCode,variantName]=row.split("|")
        assert(["Default","Daily","Pivot","CustomPivot","CustomLayout","ThreeLevel"].includes(variantName))
        const response=await fetch(APP_ORIGIN+"/api/runtime/skd_report",{
            method:"POST",headers:{"Content-Type":"application/json",Origin:APP_ORIGIN,Cookie:cookie.name+"="+cookie.value},
            body:JSON.stringify({action:"settings_reset",reportCode,variantName})
        })
        assert.equal((await response.json()).ok,1)
    }
    assert.equal(saved(),"")
}

function readZipEntries(buf) {
    const entries = new Map()
    let offset = 0
    while (offset + 30 <= buf.length) {
        const sig = buf.readUInt32LE(offset)
        if (sig !== 0x04034b50) break
        const method = buf.readUInt16LE(offset + 8)
        const compSize = buf.readUInt32LE(offset + 18)
        const nameLen = buf.readUInt16LE(offset + 26)
        const extraLen = buf.readUInt16LE(offset + 28)
        const name = buf.subarray(offset + 30, offset + 30 + nameLen).toString("utf8")
        const dataStart = offset + 30 + nameLen + extraLen
        const comp = buf.subarray(dataStart, dataStart + compSize)
        const raw = method === 0 ? comp : method === 8 ? inflateRawSync(comp) : Buffer.alloc(0)
        entries.set(name, raw.toString("utf8"))
        offset = dataStart + compSize
    }
    return entries
}

class CdpClient {
    constructor(wsUrl) {
        this.ws = new WebSocket(wsUrl)
        this.nextId = 1
        this.pending = new Map()
        this.listeners = new Map()
        this.ready = new Promise((resolve, reject) => {
            this.ws.addEventListener("open", () => resolve(), {once: true})
            this.ws.addEventListener("error", err => reject(err), {once: true})
        })
        this.ws.addEventListener("message", ev => {
            const msg = JSON.parse(String(ev.data))
            if (msg.id && this.pending.has(msg.id)) {
                const {resolve, reject} = this.pending.get(msg.id)
                this.pending.delete(msg.id)
                if (msg.error) reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`))
                else resolve(msg.result)
            } else if (msg.method) {
                for (const fn of this.listeners.get(msg.method) ?? []) fn(msg.params)
            }
        })
    }
    on(method, fn) {
        if (!this.listeners.has(method)) this.listeners.set(method, [])
        this.listeners.get(method).push(fn)
    }
    send(method, params = {}) {
        const id = this.nextId++
        return new Promise((resolve, reject) => {
            this.pending.set(id, {resolve, reject})
            this.ws.send(JSON.stringify({id, method, params}))
        })
    }
    async eval(expression) {
        const res = await this.send("Runtime.evaluate", {
            expression,
            returnByValue: true,
            awaitPromise: true,
        })
        if (res.exceptionDetails) {
            const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text
            throw new Error(`Page eval error: ${desc}`)
        }
        return res.result?.value
    }
    async waitFor(description, predicateExpr, timeoutMs = 20000) {
        const start = Date.now()
        let lastVal
        while (Date.now() - start < timeoutMs) {
            try {
                lastVal = await this.eval(predicateExpr)
                if (lastVal) return lastVal
            } catch { /* retry while navigating */ }
            await new Promise(r => setTimeout(r, 120))
        }
        const bodyText = await this.eval("document.body ? document.body.innerText.slice(0, 1200) : ''").catch(() => "")
        throw new Error(`Timed out waiting for ${description} after ${timeoutMs}ms (last=${JSON.stringify(lastVal)})\nURL: ${await this.eval("location.pathname").catch(() => "")}\nBody:\n${bodyText}`)
    }
    close() {
        try { this.ws.close() } catch {}
    }
}

async function launchBrowser() {
    const exe = findBrowserExecutable()
    const profileDir = mkdtempSync(path.join(os.tmpdir(), "skd-cdp-"))
    const downloadDir = mkdtempSync(path.join(os.tmpdir(), "skd-dl-"))
    const proc = spawn(exe, [
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-background-networking",
        "--window-size=1280,720",
        "--remote-debugging-port=0",
        `--user-data-dir=${profileDir}`,
        "about:blank",
    ], {stdio: ["ignore", "pipe", "pipe"], windowsHide: true})

    const wsUrl = await new Promise((resolve, reject) => {
        let buf = ""
        const onData = chunk => {
            buf += chunk.toString("utf8")
            const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf)
            if (m) {
                proc.stderr.off("data", onData)
                resolve(m[1])
            }
        }
        proc.stderr.on("data", onData)
        proc.once("exit", code => reject(new Error(`Browser exited early (${code}): ${buf}`)))
        setTimeout(() => reject(new Error(`Timed out starting browser: ${buf}`)), 15000).unref()
    })

    const cdp = new CdpClient(wsUrl)
    await cdp.ready
    const downloads = new Map()
    cdp.on("Browser.downloadWillBegin", ev => downloads.set(ev.guid, {name:ev.suggestedFilename, state:"started"}))
    cdp.on("Browser.downloadProgress", ev => {
        const file=downloads.get(ev.guid)
        if(file) file.state=ev.state
    })
    return {
        downloadDir,
        async newPage(label) {
            const {browserContextId} = await cdp.send("Target.createBrowserContext")
            const {targetId} = await cdp.send("Target.createTarget", {url: "about:blank", browserContextId})
            const origin = new URL(wsUrl)
            const targets = await (await fetch(`http://${origin.host}/json/list`)).json()
            const target = targets.find(t => t.id === targetId)
            assert(target?.webSocketDebuggerUrl, `Missing debugger URL for target ${label}`)
            const page = new CdpClient(target.webSocketDebuggerUrl)
            await page.ready
            const errors = []
            await page.send("Page.enable")
            await page.send("Page.addScriptToEvaluateOnNewDocument",{source:"performance.setResourceTimingBufferSize(4000)"})
            await page.send("Runtime.enable")
            await page.send("Network.enable")
            await page.send("Log.enable")
            await page.send("Emulation.setDeviceMetricsOverride", {width: 1280, height: 720, deviceScaleFactor: 1, mobile: false})
            page.downloads=downloads
            await cdp.send("Browser.setDownloadBehavior", {behavior:"allowAndName", eventsEnabled:true,
                downloadPath:downloadDir, browserContextId})
            page.on("Runtime.consoleAPICalled", ev => {
                if (ev.type === "error") {
                    const text = (ev.args ?? []).map(a => a.value ?? a.description ?? "").join(" ")
                    errors.push(`[${label}] console.error: ${text}`)
                }
            })
            page.on("Runtime.exceptionThrown", ev => {
                errors.push(`[${label}] exception: ${ev.exceptionDetails?.exception?.description ?? ev.exceptionDetails?.text}`)
            })
            page.on("Log.entryAdded", ev => {
                if (ev.entry?.level === "error") {
                    errors.push(`[${label}] log.error (${ev.entry.source}): ${ev.entry.text}`)
                }
            })
            return {
                page,
                errors,
                async close() {
                    page.close()
                    await cdp.send("Target.disposeBrowserContext", {browserContextId}).catch(() => {})
                },
            }
        },
        async shutdown() {
            cdp.close()
            proc.kill()
            await new Promise(r => proc.once("exit", () => r()))
            rmSync(profileDir, {recursive: true, force: true})
            rmSync(downloadDir, {recursive: true, force: true})
        },
    }
}

const childTabOpen = `Boolean(document.querySelector('[data-form-content]:not([hidden]) [data-testid="skd-fixed-badge"]'))`

async function closeActiveTab(page) {
    const before = await page.eval(`document.querySelectorAll('[data-only-tabs] [role="tab"]').length`)
    const beforeReqs = await page.eval(`performance.getEntriesByType("resource").filter(r => r.name.includes("skd_report")).length`)
    await page.eval(`(() => {
        const btn = document.querySelector('[data-only-tabs] [role="tab"][aria-selected="true"] [aria-label="Close"]');
        if (!btn) throw new Error("Active workspace tab close button not found");
        btn.click();
    })()`)
    await page.waitFor("Child workspace tab closed", `document.querySelectorAll('[data-only-tabs] [role="tab"]').length < ${before}`, 10000)
    await page.waitFor("Child close_window settled", `performance.getEntriesByType("resource").filter(r => r.name.includes("skd_report")).length > ${beforeReqs}`, 3000).catch(() => {})
}

async function setDateParamsAndGenerate(page, startLabel, startVal, endLabel, endVal) {
    await page.eval(`(() => {
        const vis = sel => [...document.querySelectorAll(sel)].find(el => el.offsetParent !== null);
        const sInp = vis(${JSON.stringify(`input[aria-label="${startLabel}"]`)});
        const eInp = vis(${JSON.stringify(`input[aria-label="${endLabel}"]`)});
        if (!sInp || !eInp) throw new Error("Period inputs not found: " + ${JSON.stringify(startLabel)});
        const iSet = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        iSet.call(sInp, ${JSON.stringify(startVal)});
        sInp.dispatchEvent(new Event("input", {bubbles: true}));
        sInp.dispatchEvent(new Event("change", {bubbles: true}));
        iSet.call(eInp, ${JSON.stringify(endVal)});
        eInp.dispatchEvent(new Event("input", {bubbles: true}));
        eInp.dispatchEvent(new Event("change", {bubbles: true}));
        const btn = [...document.querySelectorAll("button")].find(b => b.offsetParent !== null && b.innerText.trim() === "Generate");
        if (!btn) throw new Error("Generate button not found");
        btn.click();
    })()`)
}

async function switchVariantAndGenerate(page, variantName) {
    const reqExpr = `performance.getEntriesByType("resource").filter(r => r.name.includes("skd_report")).length`
    const prevReqs = await page.eval(reqExpr)
    const ok = await page.eval(`(() => {
        const sel = [...document.querySelectorAll('select[aria-label="Report variant"]')].find(el => el.offsetParent !== null);
        if (!sel) return false;
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
        setter.call(sel, ${JSON.stringify(variantName)});
        sel.dispatchEvent(new Event("change", {bubbles: true}));
        return sel.value === ${JSON.stringify(variantName)};
    })()`)
    assert.equal(ok, true, `Failed to switch variant to ${variantName}`)
    await page.waitFor("Generate enabled", `(() => {
        const btn = [...document.querySelectorAll("button")].find(b => b.offsetParent !== null && b.innerText.trim() === "Generate");
        if (btn && !btn.disabled) { btn.click(); return true; }
        return false;
    })()`, 10000)
    await page.waitFor(`Variant ${variantName} executed`, `${reqExpr} > ${prevReqs} && !document.body.innerText.includes("Settings changed") && [...document.querySelectorAll("button")].some(b => b.offsetParent !== null && b.innerText.trim() === "Generate" && !b.disabled)`, 15000)
}

async function clickCellAndChooseAction(page, cellMatcherExpr, menuLabelRegex) {
    const prevTabs = await page.eval(`document.querySelectorAll('[data-only-tabs] [role="tab"]').length`)
    const clicked = await page.eval(`(() => {
        const tds = [...document.querySelectorAll("td[data-row][data-col]")].filter(t => t.offsetParent !== null);
        const td = tds.find(${cellMatcherExpr});
        if (!td) return null;
        td.dispatchEvent(new MouseEvent("dblclick", {bubbles: true, cancelable: true}));
        return {row: td.getAttribute("data-row"), col: td.getAttribute("data-col"), text: td.innerText.trim()};
    })()`)
    assert(clicked, `Cell not found for action ${menuLabelRegex}`)
    await page.waitFor(`Action picker or new tab for ${clicked.text}`, `(() => {
        const menu = [...document.querySelectorAll('[data-testid="skd-action-picker"]')].find(el => el.getClientRects().length > 0);
        if (menu) return true;
        return document.querySelectorAll('[data-only-tabs] [role="tab"]').length > ${prevTabs};
    })()`, 12000)
    const choseMenu = await page.eval(`(() => {
        const menu = [...document.querySelectorAll('[data-testid="skd-action-picker"]')].find(el => el.getClientRects().length > 0);
        if (!menu) return "auto";
        const rx = new RegExp(${JSON.stringify(menuLabelRegex)}, "i");
        const btn = [...menu.querySelectorAll('button[role="menuitem"]')].find(b => rx.test(b.innerText.trim()));
        if (!btn) return "missing:" + [...menu.querySelectorAll('button[role="menuitem"]')].map(b => b.innerText.trim()).join("|");
        btn.click();
        return "clicked:" + btn.innerText.trim();
    })()`)
    assert(!choseMenu.startsWith("missing:"), `Action menu missing ${menuLabelRegex}: ${choseMenu}`)
    return {clicked, choseMenu}
}

// A real pointer press must drop the first cell's action before selecting the next cell.
async function switchCellAndDrill(page) {
    const cell = amount => `Array.from(document.getElementsByTagName("td")).find(el =>
        el.getClientRects().length && el.dataset.row && el.innerText.trim() === ${JSON.stringify(amount)})`
    const menus = 'Array.from(document.getElementsByTagName("div")).filter(el => el.dataset.testid==="skd-action-picker" && el.getClientRects().length)'
    const press = async (target, count = 1) => {
        const point = await page.waitFor("Unobstructed target " + target, `(() => {
            const el = ${target}
            if (!el) return false
            const r = el.getBoundingClientRect(), x = r.x + r.width/2, y = r.y + r.height/2
            return el.contains(document.elementFromPoint(x, y)) && {x, y}
        })()`)
        for (let clickCount = 1; clickCount <= count; clickCount++) {
            for (const type of ["mousePressed", "mouseReleased"]) {
                await page.send("Input.dispatchMouseEvent", {type, ...point, button: "left", clickCount})
            }
        }
    }
    await press(cell("35.00"), 2)
    await page.waitFor("Initial menu", menus + ".length===1")
    await press(cell("65.00"))
    await page.waitFor("Selection changed without an extra click", menus + ".length===0 && " + cell("65.00") + '.getAttribute("aria-selected")==="true"')
    for (const type of ["keyDown", "keyUp"]) {
        await page.send("Input.dispatchKeyEvent", {type, key: "F10", code: "F10", modifiers: 8, windowsVirtualKeyCode: 121})
    }
    await page.waitFor("New menu for 65.00", menus + ".length===1")
    await press(`Array.from(${menus}[0].getElementsByTagName("button")).find(el => /^Drill down by product$/i.test(el.innerText.trim()))`)
}

async function clickButton(page, text) {
    await page.eval(`(() => {
        const btn = [...document.querySelectorAll("button")].find(b => b.innerText.trim() === ${JSON.stringify(text)} && b.offsetParent !== null);
        if (!btn) throw new Error("Button not found: " + ${JSON.stringify(text)});
        btn.click();
    })()`)
}

function evidence(name, bytes) {
    if (process.env.SKD_EVIDENCE_DIR) writeFileSync(path.join(process.env.SKD_EVIDENCE_DIR, name), bytes)
}

async function screenshot(page, name) {
    if (!process.env.SKD_EVIDENCE_DIR) return
    await page.eval("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))")
    const [width,height] = await page.eval("[innerWidth,innerHeight]")
    const {data} = await page.send("Page.captureScreenshot", {
        format:"png", clip:{x:0, y:52, width, height:height-52, scale:1},
    })
    evidence(name + ".png", Buffer.from(data, "base64"))
}

function worksheet(entries,name) {
    const strings = Array.from(entries.get("xl/sharedStrings.xml").matchAll(/<si><t[^>]*>(.*?)<\/t><\/si>/gs), m=>m[1])
    if(name.startsWith("totals-")||name==="CustomLayout"){
        const xml=entries.get("xl/worksheets/sheet1.xml")
        const bottom=name==="totals-end"||name==="CustomLayout"
        assert.equal(xml.match(/summaryBelow="([01])"/)?.[1],bottom?"1":"0")
        const levels=Array.from(xml.matchAll(/<row [^>]*>/g),m=>m[0].match(/outlineLevel="(\d+)"/)?.[1]??"0")
        assert.equal(levels.join(""),bottom?"0122212210122100":"00122120120")
    }
    const styles = entries.get("xl/styles.xml")
    const formats = new Map(Array.from(styles.matchAll(/<numFmt numFmtId="(\d+)" formatCode="(.*?)"/g), m=>[m[1],m[2]]))
    formats.set("14","date")
    formats.set("22","datetime")
    const xf = Array.from(styles.split("<cellXfs")[1].split("</cellXfs>")[0].matchAll(/<xf ([^>]+)/g),m=>({
        format:formats.get(m[1].match(/numFmtId="(\d+)"/)[1]) ?? "General",
        fill:Number(m[1].match(/fillId="(\d+)"/)[1]),
    }))
    const rows = Array.from(entries.get("xl/worksheets/sheet1.xml").matchAll(/<row [^>]*>(.*?)<\/row>/gs),m=>
        Array.from(m[1].matchAll(/<c r="(\w+)" s="(\d+)"(?: t="(\w+)")?(?:\/>|><v>(.*?)<\/v><\/c>)/g), ([,cell,style,type,v])=>
            ({cell,style:Number(style),type:type ?? "blank",value:type==="s"?strings[Number(v)]:type==="n"?Number(v):v,...xf[Number(style)]})))
    assert(rows.length>0,name)
    evidence(name+".json",JSON.stringify(rows,null,2))
    const money = (cell,n) => {
        assert.equal(cell.type,"n",name+" "+cell.cell)
        assert.equal(cell.value,n)
        assert.match(cell.format,/0\.00$/)
    }
    if (name === "daily") {
        const turnover = rows[0].findIndex(c => c.value === "Turnover")
        const day = serial => rows.find(r => r[0].value === serial && !r[1].value)
        assert.equal(day(45665)[turnover].type, "n")
        assert.equal(day(45665)[turnover].value, 0)
        assert.equal(day(45667)[turnover].type, "blank")
    }
    if (name === "north") {
        const moves = rows.filter(r => r[0].type === "n")
        assert.equal(moves.length, 1)
        assert.equal(moves[0][0].format, "datetime")
        assert.equal(moves[0][0].value, 45665 + 9 / 24)
        assert.equal(moves[0].at(-1).value, -20)
    }
    if (name.startsWith("CustomLayout")) {
        const foot = rows.find(r=>r[0]?.value==="CUSTOM FOOT")
        assert.equal(foot.filter(c=>c.value===65).length,1)
        money(foot.find(c=>c.value===65),65)
        money(rows.find(r=>r.some(c=>c.value==="CUSTOM") && r.some(c=>c.value===35)).find(c=>c.value===35),35)
        money(rows.find(r=>r[0]?.value==="CUSTOM GRAND").find(c=>c.value===105),105)
    }
    if (name.includes("Pivot")) {
        const transposed = name.endsWith("-transposed")
        const custom = name.startsWith("Custom")
        const hdr = rows.find(r=>r.some(c=>c.value==="Quantity"))
        const qty = hdr.map((c,i)=>c.value==="Quantity"?i:-1).filter(i=>i>=0)
        assert.equal(qty.length,3)
        for(const [label,pairs] of [
            [transposed?"X":"A",transposed?[3,35,4,40,7,75]:[3,35,3,30,6,65]],
            [transposed?"Y":"B",transposed?[3,30,null,null,3,30]:[4,40,null,null,4,40]],
            ["Grand Total",transposed?[6,65,4,40,10,105]:[7,75,3,30,10,105]],
        ]) {
            const row = rows.find(r=>r[0]?.value===label)
            for (const [j,q] of qty.entries()) {
                const at = i=>row.find(c=>c.cell.replace(/\d+/g,"")===hdr[i].cell.replace(/\d+/g,""))
                const quantity=at(q), amount=at(q+1)
                assert.equal(hdr[q+1].value,"Amount")
                if(pairs[j*2]===null) {
                    assert.equal(quantity.type,"blank")
                    assert.equal(amount.type,"blank")
                    continue
                }
                assert.equal(quantity.type,"n")
                assert.equal(quantity.value,pairs[j*2])
                money(amount,pairs[j*2+1])
                if(custom && j<2 && label!=="Grand Total")assert(amount.fill>1 && quantity.fill>1)
            }
        }
    }
    return rows
}

async function workbook(page, dir, name) {
    // Different variants may use the same file name. Match the browser's
    // completion event to this export by GUID before reading its bytes.
    const before = new Set(page.downloads.keys())
    const pause = (page.lastDownload ?? 0) + 1100 - Date.now()
    if(pause>0) await new Promise(resolve=>setTimeout(resolve,pause))
    // Use a real user gesture for each download, including repeated exports
    // in the same Chromium context. Wait for the button to be unobstructed.
    const point=await page.waitFor("XLSX ready for "+name,`(() => {
        const button=Array.from(document.getElementsByTagName("button")).find(
            b=>b.offsetParent && !b.disabled && b.innerText.trim()==="XLSX")
        if(!button)return false
        const box=button.getBoundingClientRect(), x=box.left+box.width/2, y=box.top+box.height/2
        return button.contains(document.elementFromPoint(x,y)) && {x,y}
    })()`)
    await page.send("Input.dispatchMouseEvent",{type:"mousePressed",...point,button:"left",clickCount:1})
    await page.send("Input.dispatchMouseEvent",{type:"mouseReleased",...point,button:"left",clickCount:1})
    for (let n = 0; n < 200; n++) {
        const file = [...page.downloads.keys()].find(id=>!before.has(id))
        const event=page.downloads.get(file)
        assert.notEqual(event?.state,"canceled","Browser canceled download for "+name)
        if (event?.state!=="completed") { await new Promise(r => setTimeout(r, 100)); continue }
        assert(event.name.endsWith(".xlsx"))
        page.lastDownload=Date.now()
        const buf = readFileSync(path.join(dir, file))
        rmSync(path.join(dir,file))
        const entries = readZipEntries(buf)
        assert(entries.has("xl/worksheets/sheet1.xml") && entries.has("xl/styles.xml"))
        for (const content of entries.values()) assert.doesNotMatch(content, /skd_action\$|actionToken|drillContext|resultId/i)
        evidence(name + ".xlsx",buf)
        return worksheet(entries,name)
    }
    assert.fail("Missing XLSX download for " + name + ", states: " + [...page.downloads].filter(([id])=>!before.has(id)).map(([,e])=>e.state))
}

async function checkPivotActions(page,rowTexts) {
    for (const [match,ops,total] of [
        ['td.innerText.trim()==="3" && td.nextElementSibling?.innerText.trim()==="35.00"',[1,2],"35.00|3"],
        ['td.innerText.trim()==="35.00"',[1,2],"35.00|3"],
        ['td.innerText.trim()==="75.00"',[1,2,4],"75.00|7"],
        ['td.innerText.trim()==="105.00"',[1,2,3,4],"105.00|10"],
    ]) {
        await clickCellAndChooseAction(page,"td=>"+match,"Open Operations")
        await page.waitFor("pivot operations",`${childTabOpen} && ${rowTexts}.some(r=>r.startsWith("Grand Total|")&&r.endsWith("${total}"))`,6000)
        const rows=await page.eval(rowTexts)
        assert.deepEqual(rows.filter(r=>/^\d+\|2026-/.test(r)).map(r=>Number(r.split("|")[0])).sort(),ops)
        await closeActiveTab(page)
        await page.waitFor("restored matrix",`${rowTexts}.some(r=>r.startsWith("Grand Total|")&&r.endsWith("|10|105.00"))`)
    }
}

async function run() {
    const rowTexts = `Array.from(document.getElementsByTagName('tr')).filter(r=>r.offsetParent!==null).map(r=>Array.from(r.cells).filter(c=>c.tagName==='TD').map(c=>c.innerText.trim()).filter(t=>t!=="CROSS").join('|'))`

    console.log("== SKD Headless Chromium Browser E2E Verification v2 (1280×720) ==")
    assert.equal(runSkdSql(`SELECT count(*) FROM a_skd_user_settings WHERE settings <> 'null'::jsonb AND site='00000000-0000-0000-0000-000000020066' AND report_code IN ('skd_summary_report','skd_stock_bt_report','skd_ledger_report','skd_require_begin','skd_require_end')
        AND user_ref=(SELECT id FROM a_auth_user WHERE email='1@localhost')`, {schema:SCHEMA}), "0", "Use a clean fixture account")
    const pgVerBefore = Number(runSkdSql("SELECT pg_version::bigint FROM a_runtime_publication LIMIT 1;", {schema: SCHEMA}))
    console.log(`  Initial pg_version: ${pgVerBefore}`)

    const browser = await launchBrowser()
    if (process.argv[2] === "--authoring") {
        try {
            const {exerciseDesigner} = await import("./skd-browser-authoring.mjs")
            await exerciseDesigner(process.argv[3], {browser,clickButton,closeActiveTab,childTabOpen,screenshot,workbook,setDateParamsAndGenerate,
                switchVariantAndGenerate,clickCellAndChooseAction,rowTexts,DBA_VITE_ORIGIN,APP_ORIGIN})
        } finally {
            await browser.shutdown()
        }
        return
    }
    const allErrors = []
    const adminCookie = mintDevCookieObj(APP_ORIGIN, 19220, 2, "1@localhost", "00000101")

    try {
        // -------------------------------------------------------------------
        // Session 1: 1@localhost on skd_test.app (19221)
        // -------------------------------------------------------------------
        const s1 = await browser.newPage("app-admin")
        try {
            await s1.page.send("Network.setCookie", adminCookie)
            await s1.page.send("Page.navigate", {url: `${APP_ORIGIN}/skd-summary`})
            await s1.page.waitFor("Summary unfiltered (155.00)", `(() => {
                const txt = document.body?.innerText || "";
                return document.querySelectorAll("td[data-row][data-col]").length > 0 && txt.includes("155.00") && txt.includes("115.00") && txt.includes("40.00");
            })()`, 25000)

            const settings = async () => {
                const {checkSettings}=await import("./skd-browser-settings.mjs")
                const makeProfile = (targetPage) => async(reportCode,variantName,parameters)=>{
                    const response=await fetch(APP_ORIGIN+"/api/runtime/skd_report",{
                        method:"POST",
                        headers:{"Content-Type":"application/json",Origin:APP_ORIGIN,Cookie:adminCookie.name+"="+adminCookie.value},
                        body:JSON.stringify({reportCode,variantName,schemaVersion:pgVerBefore,
                            ...(parameters?{action:"settings_save",settings:{parameters}}:{action:"settings_reset"})})
                    })
                    const data=await response.json()
                    assert.equal(data.ok,1,JSON.stringify(data.msg))
                    // Keep browser-side UserSettings (localStorage) synchronized with out-of-band test profile resets.
                    await targetPage.eval(`(() => {
                        const suffix = ":" + encodeURIComponent(${JSON.stringify(variantName)}) + ":default";
                        for (const k of Object.keys(localStorage)) {
                            if (k.startsWith("r1.skd-user-settings.v1:") && k.endsWith(suffix)) {
                                localStorage.removeItem(k);
                            }
                        }
                    })()`).catch(() => {})
                }
                const baseControls={seedObsoleteSettings,APP_ORIGIN,rowTexts,clickButton,closeActiveTab,childTabOpen,clickCellAndChooseAction,
                    setDateParamsAndGenerate,switchVariantAndGenerate,screenshot,workbook}
                const periods=await browser.newPage("app-periods")
                try {
                    await periods.page.send("Network.setCookie",adminCookie)
                    await checkSettings(periods.page,browser.downloadDir,{...baseControls,profile:makeProfile(periods.page)},true)
                    assert.deepEqual(periods.errors,[])
                } finally {
                    await periods.close()
                }
                if(process.argv.includes("--calendar"))return
                await checkSettings(s1.page,browser.downloadDir,{...baseControls,profile:makeProfile(s1.page)})
            }
            if (process.argv.includes("--settings") || process.argv.includes("--calendar")) {
                await settings()
                assert.deepEqual(s1.errors,[])
                return
            }
            const panelInput = async (label,value,index=0) => {
                const input=`Array.from(document.getElementsByTagName("input")).filter(i=>i.offsetParent && i.getAttribute("aria-label")===${JSON.stringify(label)})[${index}]`
                await s1.page.waitFor("editable "+label,`Boolean(${input})`)
                await s1.page.eval(`(()=>{
                    const el=${input}
                    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,${JSON.stringify(value)})
                    el.dispatchEvent(new Event("input",{bubbles:true}))
                    el.dispatchEvent(new Event("change",{bubbles:true}))
                })()`)
            }
            await clickButton(s1.page,"Settings")
            await s1.page.waitFor("parameter tab",`Array.from(document.getElementsByTagName("button")).some(b=>b.offsetParent && b.innerText.trim()==="Parameters")`)
            await clickButton(s1.page,"Parameters")
            await panelInput("Start Date","2026-02-01",1)
            await panelInput("End Date","2026-02-28",1)
            await screenshot(s1.page,"parameters")
            await clickButton(s1.page,"Save")
            await s1.page.waitFor("saved dates",`document.body.innerText.includes("Settings changed")`)
            // Wave 1: verify BrowserSkdUserSettingsStorage$ persisted strictly ID-only payload in localStorage!
            const storedBrowserInfo = await s1.page.eval(`(() => {
                const keys = Object.keys(localStorage).filter(k => k.startsWith("r1.skd-user-settings.v1:"));
                const key = keys.find(k => k.includes(":111:Default:default"));
                return {keys, key, raw: key ? localStorage.getItem(key) : null};
            })()`)
            assert(storedBrowserInfo.key && storedBrowserInfo.raw, `Expected browser localStorage entry for report 111/Default: ${JSON.stringify(storedBrowserInfo)}`)
            for (const forbidden of ["warehouse$", "product$", "amount$", "quantity$", "StartDate", "EndDate"]) {
                assert(!storedBrowserInfo.raw.includes(forbidden), `Browser localStorage must NOT contain string identifier '${forbidden}': ${storedBrowserInfo.raw}`)
            }
            await clickButton(s1.page,"Generate")
            await s1.page.waitFor("February from settings",`${rowTexts}.includes("Grand Total||||10|105.00")`)
            // Wave 1 (SKB-14): bump pg_version + 1 and reload -> browser ID-only settings MUST survive!
            runSkdSql(`UPDATE a_runtime_publication SET pg_version = pg_version + 1;`, {schema: SCHEMA})
            try {
                const firstPage = await s1.page.eval("performance.timeOrigin")
                await s1.page.send("Page.reload")
                await s1.page.waitFor("new document",`performance.timeOrigin!==${firstPage}`)
                await s1.page.waitFor("February after reload + pg_version bump",`${rowTexts}.includes("Grand Total||||10|105.00") && ["2026-02-01","2026-02-28"].every(d=>Array.from(document.getElementsByTagName('input')).some(i=>i.value===d))`)
            } finally {
                runSkdSql(`UPDATE a_runtime_publication SET pg_version = ${pgVerBefore};`, {schema: SCHEMA})
            }
            await clickButton(s1.page,"Reset")
            await s1.page.waitFor("cleared period",`document.body.innerText.includes("Settings changed") && !Array.from(document.getElementsByTagName("input")).some(i=>i.value==="2026-02-01")`)
            await clickButton(s1.page,"Generate")
            await s1.page.waitFor("reset to 155",`${rowTexts}.some(r=>r.startsWith("Grand Total|") && r.endsWith("|155.00"))`)

            // Wave 1 E2E: QuickAccessDemo (QuickAccess filter in toolbar, Normal in Simple Settings, Inaccessible hidden, SKM-16 #1 & #5, custom variant Save-As/Delete)
            await switchVariantAndGenerate(s1.page, "QuickAccessDemo")
            await s1.page.waitFor("QuickAccessDemo quick filter visible", `Boolean(document.querySelector('[data-testid="skd-quick-filter"]'))`, 15000)
            const qaToolbar = await s1.page.eval(`(() => {
                const bar = document.body.innerText;
                return {
                    hasQuickWh: Boolean(document.querySelector('input[aria-label="Quick filter Warehouse filter"]')),
                    hasNormalProdInBar: Boolean(document.querySelector('input[aria-label="Quick filter Product filter"]')),
                    hasInaccInBar: bar.includes("Hidden Amount Floor"),
                };
            })()`)
            assert.equal(qaToolbar.hasQuickWh, true, "QuickAccess filter must appear in report toolbar")
            assert.equal(qaToolbar.hasNormalProdInBar, false, "Normal filter must NOT appear in report toolbar")
            assert.equal(qaToolbar.hasInaccInBar, false, "Inaccessible filter must NEVER appear in toolbar")
            // Enable quick filter Warehouse=A in toolbar & Generate -> 115.00 (all warehouse A ops)
            await s1.page.eval(`document.querySelector('input[aria-label="Quick filter Warehouse filter"]').click()`)
            await clickButton(s1.page, "Generate")
            await s1.page.waitFor("QuickAccessDemo Warehouse=A (115.00)", `${rowTexts}.some(r=>r.startsWith("Grand Total|") && r.endsWith("|115.00"))`, 15000)
            // Open Settings -> Simple mode default showing QuickAccess + Normal with read-only leftValue, hiding Inaccessible!
            await clickButton(s1.page, "Settings")
            await s1.page.waitFor("Simple settings panel", `Boolean(document.querySelector('[data-testid="skd-simple-settings"]'))`, 10000)
            const simpleCheck = await s1.page.eval(`(() => {
                const panel = document.querySelector('[data-testid="skd-simple-settings"]');
                const txt = panel?.innerText || "";
                const roSpans = [...(panel?.querySelectorAll('[data-readonly-left="true"]') || [])].map(s => s.innerText.trim());
                return {
                    hasWh: txt.includes("Warehouse filter"),
                    hasProd: txt.includes("Product filter"),
                    hasInacc: txt.includes("Hidden Amount Floor"),
                    roSpans,
                };
            })()`)
            assert.equal(simpleCheck.hasWh, true, "Simple mode must show QuickAccess filter")
            assert.equal(simpleCheck.hasProd, true, "Simple mode must show Normal filter")
            assert.equal(simpleCheck.hasInacc, false, "Simple mode must NEVER show Inaccessible filter")
            assert(simpleCheck.roSpans.includes("Warehouse filter") && simpleCheck.roSpans.includes("Product filter"), `Individual UserSettings filters must have read-only leftValue: ${JSON.stringify(simpleCheck.roSpans)}`)
            // Switch to Advanced mode -> verify SKM-16 #5 inline pivot warning & SKM-16 #1 CA condition editor
            await s1.page.eval(`document.querySelector('[data-testid="skd-settings-mode-advanced"]').click()`)
            await s1.page.waitFor("Structure tab in Advanced", `Array.from(document.querySelectorAll("button")).some(b=>b.offsetParent && b.innerText.trim()==="Structure")`, 10000)
            await clickButton(s1.page, "Structure")
            await s1.page.waitFor("Pivot row select", `Boolean(document.querySelector('select[aria-label="Pivot row axis"]'))`, 10000)
            await s1.page.eval(`(() => {
                const r = document.querySelector('select[aria-label="Pivot row axis"]');
                const s = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
                s.call(r, "warehouse$"); r.dispatchEvent(new Event("change", {bubbles: true}));
            })()`)
            await s1.page.waitFor("SKM-16 #5 inline pivot warning", `Boolean(document.querySelector('[data-testid="skd-pivot-warning"]'))`, 5000)
            await s1.page.eval(`(() => {
                const r = document.querySelector('select[aria-label="Pivot row axis"]');
                const s = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
                s.call(r, ""); r.dispatchEvent(new Event("change", {bubbles: true}));
            })()`)
            await clickButton(s1.page, "Conditional Appearance")
            await s1.page.waitFor("Add appearance rule btn", `Array.from(document.querySelectorAll("button")).some(b=>b.offsetParent && /Add appearance rule/i.test(b.innerText))`, 10000)
            await s1.page.eval(`Array.from(document.querySelectorAll("button")).find(b=>b.offsetParent && /Add appearance rule/i.test(b.innerText)).click()`)
            await s1.page.waitFor("SKM-16 #1 CA condition editor", `Boolean(document.querySelector('[data-testid="skd-ca-rule-0"] select[aria-label="Filter field"]')) && Boolean(document.querySelector('[data-testid="skd-ca-rule-0"] select[aria-label="Comparison operator"]'))`, 5000)
            await s1.page.eval(`(() => {
                const rule = document.querySelector('[data-testid="skd-ca-rule-0"]');
                const fSel = rule.querySelector('select[aria-label="Filter field"]');
                const vInp = rule.querySelector('input[aria-label="Filter value"]');
                const setSel = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
                const setInp = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
                setSel.call(fSel, "warehouse$"); fSel.dispatchEvent(new Event("change", {bubbles: true}));
                setInp.call(vInp, "A"); vInp.dispatchEvent(new Event("input", {bubbles: true})); vInp.dispatchEvent(new Event("change", {bubbles: true}));
            })()`)
            // Save custom variant via Save variant as...
            await s1.page.eval(`document.querySelector('[data-testid="skd-save-variant-as"]').click()`)
            await s1.page.waitFor("Save variant form", `Boolean(document.querySelector('[data-testid="skd-save-variant-form"]'))`, 5000)
            await s1.page.eval(`(() => {
                const inp = document.querySelector('input[aria-label="Variant presentation"]');
                const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
                s.call(inp, "My Saved Wave1 Variant"); inp.dispatchEvent(new Event("input", {bubbles: true})); inp.dispatchEvent(new Event("change", {bubbles: true}));
                const keyInp = document.querySelector('input[aria-label="Variant key"]');
                s.call(keyInp, "my_wave1_variant"); keyInp.dispatchEvent(new Event("input", {bubbles: true})); keyInp.dispatchEvent(new Event("change", {bubbles: true}));
            })()`)
            await s1.page.eval(`document.querySelector('[data-testid="skd-save-variant-confirm"]').click()`)
            await s1.page.waitFor("Custom variant selected", `document.querySelector('select[aria-label="Report variant"]')?.value === "my_wave1_variant"`, 10000)
            await clickButton(s1.page, "Generate")
            await s1.page.waitFor("Custom variant generated", `!document.body.innerText.includes("Settings changed") && ${rowTexts}.some(r=>r.startsWith("Grand Total|"))`, 15000)
            // Delete custom variant cleanly
            await clickButton(s1.page, "Settings")
            await s1.page.waitFor("Delete variant btn", `Boolean(document.querySelector('[data-testid="skd-delete-variant"]'))`, 10000)
            await s1.page.eval(`document.querySelector('[data-testid="skd-delete-variant"]').click()`)
            await s1.page.waitFor("Deleted custom variant", `document.querySelector('select[aria-label="Report variant"]')?.value !== "my_wave1_variant"`, 10000)
            await switchVariantAndGenerate(s1.page, "Default")
            await s1.page.waitFor("Back to Default 155", `${rowTexts}.some(r=>r.startsWith("Grand Total|") && r.endsWith("|155.00"))`, 15000)
            console.log("  PASS Wave 1: browser ID-only localStorage, pg_version+1 survival, QuickAccess/Normal/Inaccessible, read-only leftValue, SKM-16 #1/#5, custom variant Save-As/Delete")

            // Wave 2 E2E: Lazy attr_ref field tree (warehouse_ref$.parent$.description$), NO expand on md_union, ID-only localStorage reload!
            await s1.page.send("Page.navigate", {url: `${APP_ORIGIN}/skd-ref-tree`})
            await s1.page.waitFor("Ref Tree Demo rendered (175.00)", `${rowTexts}.some(r=>r.startsWith("Grand Total|") && r.endsWith("|175.00"))`, 20000)
            await clickButton(s1.page, "Settings")
            await s1.page.waitFor("Field tree visible in Settings", `Boolean(document.querySelector('[data-testid="skd-field-tree"]'))`, 10000)
            const treeFlags = await s1.page.eval(`({
                whExpandable: Boolean(document.querySelector('[data-testid="skd-expand-warehouse_ref$"]')),
                unionExpandable: Boolean(document.querySelector('[data-testid="skd-expand-subject_union$"]')),
                unionMarked: document.querySelector('[data-field-path="subject_union$"]')?.getAttribute("data-is-union") === "true",
            })`)
            assert.equal(treeFlags.whExpandable, true, "Single attr_ref warehouse_ref$ must have expand button")
            assert.equal(treeFlags.unionExpandable, false, "md_union subject_union$ must NOT have expand button")
            assert.equal(treeFlags.unionMarked, true, "md_union subject_union$ must be marked data-is-union=true")
            // Lazily expand warehouse_ref$ -> then lazily expand warehouse_ref$.parent$!
            await s1.page.eval(`document.querySelector('[data-testid="skd-expand-warehouse_ref$"]').click()`)
            await s1.page.waitFor("Level 1 children loaded", `Boolean(document.querySelector('[data-testid="skd-expand-warehouse_ref$.parent$"]'))`, 10000)
            await s1.page.eval(`document.querySelector('[data-testid="skd-expand-warehouse_ref$.parent$"]').click()`)
            await s1.page.waitFor("Level 2 children loaded", `Boolean(document.querySelector('[data-field-path="warehouse_ref$.parent$.description$"] input[type="checkbox"]'))`, 10000)
            await s1.page.eval(`(() => {
                document.querySelector('[data-field-path="warehouse_ref$.code$"] input[type="checkbox"]').click();
                document.querySelector('[data-field-path="warehouse_ref$.parent$.description$"] input[type="checkbox"]').click();
            })()`)
            await clickButton(s1.page, "Save")
            await s1.page.waitFor("Dot-walk settings saved", `document.body.innerText.includes("Settings changed")`, 10000)
            const w2Store = await s1.page.eval(`(() => {
                const k = Object.keys(localStorage).find(x => x.startsWith("r1.skd-user-settings.v1:") && x.includes(":133:Default:default"));
                return k ? localStorage.getItem(k) : null;
            })()`)
            assert(w2Store && w2Store.includes("[2,-3]") && w2Store.includes("[2,-6,-2]"), `Expected numeric ID paths [2,-3] and [2,-6,-2] in localStorage: ${w2Store}`)
            for (const forbidden of ["warehouse_ref$", "parent$", "description$", "code$"]) {
                assert(!w2Store.includes(forbidden), `Wave 2 localStorage must NOT contain string name '${forbidden}': ${w2Store}`)
            }
            await clickButton(s1.page, "Generate")
            await s1.page.waitFor("Central Region rendered with 175.00", `document.body.innerText.includes("Central Region") && ${rowTexts}.some(r=>r.startsWith("RE-3|25.00")) && ${rowTexts}.some(r=>r.startsWith("Grand Total|175.00"))`, 15000)
            // Reload page -> browser ID-only [2,-6,-2] restores Central Region & empty-ref row without string names!
            const w2ReloadBefore = await s1.page.eval("performance.timeOrigin")
            await s1.page.send("Page.reload")
            await s1.page.waitFor("Ref tree reloaded", `performance.timeOrigin!==${w2ReloadBefore} && document.body.innerText.includes("Central Region") && ${rowTexts}.some(r=>r.startsWith("RE-3|25.00")) && ${rowTexts}.some(r=>r.startsWith("Grand Total|175.00"))`, 20000)

            // Wave 6 SKV-06 E2E: Reopen Settings after reload -> saved browser dot-walk fields [2,-3] & [2,-6,-2] MUST survive Save + Generate!
            await clickButton(s1.page, "Settings")
            await s1.page.waitFor("SKV-06 reopened Settings", `Boolean(document.querySelector('[data-testid="skd-field-tree"]'))`, 10000)
            await clickButton(s1.page, "Save")
            await s1.page.waitFor("SKV-06 re-saved", `document.body.innerText.includes("Settings changed")`, 10000)
            const w6StoreAfterResave = await s1.page.eval(`(() => {
                const k = Object.keys(localStorage).find(x => x.startsWith("r1.skd-user-settings.v1:") && x.includes(":133:Default:default"));
                return k ? localStorage.getItem(k) : null;
            })()`)
            assert(
                w6StoreAfterResave && w6StoreAfterResave.includes("[2,-3]") && w6StoreAfterResave.includes("[2,-6,-2]"),
                `SKV-06: reopening Settings & clicking Save MUST NOT lose browser-saved dot-walk fields: ${w6StoreAfterResave}`,
            )
            await clickButton(s1.page, "Generate")
            await s1.page.waitFor("SKV-06 Central Region still rendered", `document.body.innerText.includes("Central Region") && ${rowTexts}.some(r=>r.startsWith("Grand Total|175.00"))`, 15000)

            // Wave 6 SKV-11#3 + SKV-04 E2E: Structure tab groupTypes selector (Hierarchy) on real skd_warehouse (EmptyRef parent$)
            await clickButton(s1.page, "Settings")
            await s1.page.waitFor("Structure tab visible", `Array.from(document.querySelectorAll('button, [role="tab"]')).some(b => b.innerText.trim() === 'Structure' && b.offsetParent !== null)`, 10000)
            await s1.page.eval(`(() => {
                const tab = Array.from(document.querySelectorAll('button, [role="tab"]')).find(b => b.innerText.trim() === 'Structure' && b.offsetParent !== null);
                if (!tab) throw new Error('Structure tab not found');
                tab.click();
            })()`)
            await s1.page.waitFor("Structure field tree", `(() => {
                const cb = document.querySelector('[data-testid="skd-structure-panel"] [data-field-path="warehouse_ref$"] input[type="checkbox"]');
                return Boolean(cb && cb.offsetParent !== null);
            })()`, 10000)
            await s1.page.eval(`(() => {
                const cb = document.querySelector('[data-testid="skd-structure-panel"] [data-field-path="warehouse_ref$"] input[type="checkbox"]');
                if (cb && !cb.checked) cb.click();
            })()`)
            await s1.page.waitFor("GroupType selector visible", `Boolean(document.querySelector('[data-testid="skd-group-type-warehouse_ref$"]'))`, 10000)
            await s1.page.eval(`(() => {
                const sel = document.querySelector('[data-testid="skd-group-type-warehouse_ref$"]');
                Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(sel, "hierarchy");
                sel.dispatchEvent(new Event("change", {bubbles: true}));
            })()`)
            await clickButton(s1.page, "Save")
            await s1.page.waitFor("Hierarchy saved", `document.body.innerText.includes("Settings changed")`, 10000)
            await clickButton(s1.page, "Generate")
            await s1.page.waitFor("Hierarchy rendered without phantom EmptyRef", `document.body.innerText.includes("Central Region") && !document.body.innerText.includes("00000000-0000-0000-0000-000000000069")`, 15000)

            await clickButton(s1.page, "Reset")
            await s1.page.waitFor("Ref tree reset", `document.body.innerText.includes("Settings changed")`, 10000)
            await s1.page.send("Page.navigate", {url: `${APP_ORIGIN}/skd-summary`})
            await s1.page.waitFor("Back on Summary 155.00", `${rowTexts}.some(r=>r.startsWith("Grand Total|") && r.endsWith("|155.00"))`, 20000)
            console.log("  PASS Wave 2 + Wave 6 (SKV-04/06/11#3): lazy attr_ref tree, md_union blocked, reopened Settings keeps [2,-6,-2], Structure groupTypes=hierarchy (no phantom EmptyRef)")
            // Wave 6 SKV-11#4 E2E: QuickAccess toolbar dates persisted in BrowserSkdUserSettingsStorage$ on Generate -> survives page reload!
            await setDateParamsAndGenerate(s1.page, "Start Date", "2026-02-01", "End Date", "2026-02-28")
            await s1.page.waitFor("SKV-11#4 Feb 2026 (105.00)", `${rowTexts}.some(r=>r.startsWith("Grand Total|") && r.endsWith("|105.00"))`, 15000)
            const qaReloadBefore = await s1.page.eval("performance.timeOrigin")
            await s1.page.send("Page.reload")
            await s1.page.waitFor("SKV-11#4 QuickAccess persisted across reload (105.00)", `performance.timeOrigin!==${qaReloadBefore} && ${rowTexts}.some(r=>r.startsWith("Grand Total|") && r.endsWith("|105.00"))`, 20000)
            await clickButton(s1.page, "Reset")
            await s1.page.waitFor("SKV-11#4 reset", `document.body.innerText.includes("Settings changed")`, 10000)
            await clickButton(s1.page, "Generate")
            await s1.page.waitFor("SKV-11#4 restored 155.00", `${rowTexts}.some(r=>r.startsWith("Grand Total|") && r.endsWith("|155.00")) && !document.body.innerText.includes("Settings changed")`, 15000)
            console.log("  PASS Wave 6 SKV-11#4: QuickAccess toolbar parameter edit persisted on Generate across reload (105.00)")

            // 1. Feb 2026 Default -> 105.00, 65.00, 40.00, 35.00, human headers, clean date, NO SQL leaked
            await setDateParamsAndGenerate(s1.page, "Start Date", "2026-02-01", "End Date", "2026-02-28")
            await s1.page.waitFor("Summary Feb 2026 (105.00)", `(() => {
                const txt = document.body?.innerText || "";
                return txt.includes("105.00") && txt.includes("65.00") && txt.includes("40.00") && txt.includes("35.00") && !txt.includes("155.00");
            })()`, 15000)
            const bodyFeb = await s1.page.eval("document.body.innerText")
            assert(bodyFeb.includes("Warehouse") && bodyFeb.includes("Product") && bodyFeb.includes("Amount"), "Expected human headers")
            assert(!bodyFeb.includes("T00:00:00"), "Dates must not show raw T00:00:00 timestamp")
            console.log("  PASS 1. Summary Default Feb 2026: 105.00, 65.00, 40.00, 35.00, human headers, clean dates")

            await screenshot(s1.page, "summary")
            // 2. Pivot variant (normal + Settings shows axes + transpose -> Save -> Generate -> Reset)
            for (const pivot of ["Pivot","CustomPivot"]) {
                await switchVariantAndGenerate(s1.page, pivot)
                await s1.page.waitFor("Pivot rows and totals", `(() => {
                    const rows = ${rowTexts};
                    const isCustom = ${JSON.stringify(pivot === "CustomPivot")};
                    return (isCustom ? document.body.innerText.includes("CROSS") : !document.body.innerText.includes("CROSS")) &&
                         rows.some(r=>r.includes("A|3|35.00|3|30.00|6|65.00")) &&
                         rows.some(r=>r.includes("B|4|40.00|||4|40.00")) &&
                         rows.some(r=>r.replace(/\\|+/g,"|").includes("Grand Total|7|75.00|3|30.00|10|105.00"));
                })()`, 15000)
                await screenshot(s1.page,pivot)
                await workbook(s1.page,browser.downloadDir,pivot)
                await checkPivotActions(s1.page,rowTexts)
                await clickButton(s1.page, "Settings")
                await s1.page.waitFor("Settings Structure tab", `(() => {
                    const tab = [...document.querySelectorAll("button, [role='tab']")].find(el => el.innerText.trim() === "Structure");
                    if (tab) { tab.click(); return true; }
                    return false;
                })()`, 10000)
                await s1.page.waitFor("Pivot axis selects populated", `Boolean(document.querySelector('select[aria-label="Pivot row axis"]'))`, 10000)
                const axes = await s1.page.eval(`(() => ({
                    row: document.querySelector('select[aria-label="Pivot row axis"]').value,
                    col: document.querySelector('select[aria-label="Pivot column axis"]').value,
                    hasSql: document.body.innerText.includes("SELECT op_no$")
                }))()`)
                assert.equal(axes.row, "warehouse$", "Settings must show actual Pivot row axis")
                assert.equal(axes.col, "product$", "Settings must show actual Pivot col axis")
                assert.equal(axes.hasSql, false, "Settings must NOT leak SQL text to end user")
                // Transpose axes: product$ rows x warehouse$ cols
                await s1.page.eval(`(() => {
                    const r = document.querySelector('select[aria-label="Pivot row axis"]');
                    const c = document.querySelector('select[aria-label="Pivot column axis"]');
                    const s = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
                    s.call(r, "product$"); r.dispatchEvent(new Event("change", {bubbles: true}));
                    s.call(c, "warehouse$"); c.dispatchEvent(new Event("change", {bubbles: true}));
                    [...document.querySelectorAll("button")].find(b => /^Save$/i.test(b.innerText.trim())).click();
                })()`)
                await s1.page.waitFor("Settings closed after Pivot transpose", `!document.querySelector('select[aria-label="Pivot row axis"]')`, 10000)
                await clickButton(s1.page, "Generate")
                await s1.page.waitFor("Transposed Pivot matrix", `(() => {
                    const tds = [...document.querySelectorAll("td[data-row][data-col]")].map(t => t.innerText.trim());
                    return tds.some(t => t.includes("Product \\\\ Warehouse")) && tds.includes("3") && tds.includes("35.00");
                })()`, 15000)
                await screenshot(s1.page,pivot+"-transposed")
                await workbook(s1.page,browser.downloadDir,pivot+"-transposed")
                await checkPivotActions(s1.page,rowTexts)
                await clickButton(s1.page, "Reset")
                await s1.page.waitFor("Pivot reset banner", `(() => {
                    const rst = [...document.querySelectorAll("button")].find(b => b.innerText.trim() === "Reset");
                    return (document.body?.innerText || "").includes("Settings changed") && rst && !rst.disabled;
                })()`, 10000)
                await setDateParamsAndGenerate(s1.page, "Start Date", "2026-02-01", "End Date", "2026-02-28")
                await s1.page.waitFor("original axes", `${rowTexts}.some(r=>r.includes("A|3|35.00|3|30.00|6|65.00"))`)
            }
            console.log("  PASS 2. Pivot matrix (normal + Settings axes shown + no SQL leak + transposed + Reset)")

            // 3. Ratio variant
            await switchVariantAndGenerate(s1.page, "Ratio")
            await s1.page.waitFor("Ratio variant (11.67, 10.83, 10.50)", `(() => {
                const tds = [...document.querySelectorAll("td[data-row][data-col]")].map(t => t.innerText.trim());
                return tds.includes("11.67") && tds.includes("10.83") && tds.includes("10.50");
            })()`, 15000)
            console.log("  PASS 3. Ratio variant rendered (11.67, 10.83, 10.50)")

            // 4. SKDN-05c + SKB-03 + SKM-16 #4 (New workspace tabs for drill-down, intact parent tab, locked params)
            await switchVariantAndGenerate(s1.page, "Default")
            await s1.page.waitFor("Default restored (65.00, 35.00)", `document.body.innerText.includes("65.00") && document.body.innerText.includes("35.00") && !document.body.innerText.includes("11.67")`, 15000)
            await switchCellAndDrill(s1.page)
            await s1.page.waitFor("Drill-down by product in new tab (35.00 and 30.00)", `(() => {
                const txt = document.body.innerText;
                return ${childTabOpen} && document.querySelectorAll('[data-only-tabs] [role="tab"]').length >= 2 && txt.includes("35.00") && txt.includes("30.00") && !txt.includes("40.00");
            })()`, 15000)
            // SKM-16 #4: verify fixed parameters are locked (disabled + readOnly + data-locked-parameter="true") in toolbar & Settings
            const lockedToolbar = await s1.page.eval(`["Start Date","End Date"].every(lbl => {
                const inp = [...document.querySelectorAll('input[aria-label="' + lbl + '"]')].find(e => e.offsetParent !== null);
                return inp && inp.disabled && inp.readOnly && inp.dataset.lockedParameter === "true";
            })`)
            assert.equal(lockedToolbar, true, "SKM-16 #4: Child tab parameters must be locked in toolbar")
            await clickButton(s1.page, "Settings")
            await s1.page.waitFor("Settings Parameters tab", `[...document.querySelectorAll("button")].some(b => b.offsetParent !== null && b.innerText.trim() === "Parameters")`, 10000)
            await clickButton(s1.page, "Parameters")
            await s1.page.waitFor("Locked parameter in Settings", `Boolean(document.querySelector('[data-locked-parameter="true"]'))`, 5000)
            const lockedInSettings = await s1.page.eval(`["Start Date","End Date"].every(lbl => {
                const inps = [...document.querySelectorAll('input[aria-label="' + lbl + '"]')].filter(e => e.offsetParent !== null);
                return inps.length >= 2 && inps.at(-1).disabled && inps.at(-1).readOnly && inps.at(-1).dataset.lockedParameter === "true";
            })`)
            assert.equal(lockedInSettings, true, "SKM-16 #4: Child tab parameters must be locked in Settings dialog")
            await clickButton(s1.page, "Cancel")
            await s1.page.waitFor("Settings closed", `![...document.querySelectorAll("button")].some(b => b.offsetParent !== null && b.innerText.trim() === "Save")`, 10000)
            await clickCellAndChooseAction(s1.page, `td => td.innerText.trim() === "35.00"`, "Show details")
            await s1.page.waitFor("SKDN-05c details ops 1 & 2 (20.00 & 15.00)", `(() => {
                const txt = document.body.innerText;
                return ${childTabOpen} && document.querySelectorAll('[data-only-tabs] [role="tab"]').length >= 3 && txt.includes("20.00") && txt.includes("15.00") && !txt.includes("30.00");
            })()`, 15000)
            await closeActiveTab(s1.page)
            await closeActiveTab(s1.page)
            await s1.page.waitFor("Intact parent tab Default 105.00", `!${childTabOpen} && document.body.innerText.includes("105.00") && document.body.innerText.includes("65.00")`, 15000)
            console.log("  PASS 4. SKDN-05c + SKB-03 + SKM-16 #4: New-tab drill-down A 65 -> X 35 -> ops 1/2 (20/15), locked params in toolbar & Settings, close tabs -> intact parent")

            // 5. SKDN-05d + SKB-09 (Configuration default_report_form$: A/X 35.00 -> Open Operations -> Op 2 -> Open Summary -> 15.00)
            await clickCellAndChooseAction(s1.page, `td => td.innerText.trim() === "35.00"`, "Open Operations")
            await s1.page.waitFor("Operations drilled in new tab (20.00 & 15.00)", `(() => {
                const txt = document.body.innerText;
                return ${childTabOpen} && txt.includes("Operations") && txt.includes("20.00") && txt.includes("15.00") && !txt.includes("40.00");
            })()`, 15000)
            await clickCellAndChooseAction(s1.page, `td => td.innerText.trim() === "15.00"`, "Open Summary")
            await s1.page.waitFor("Reverse drill-down to Summary Op 2 (15.00 only)", `(() => {
                const txt = document.body.innerText;
                return ${childTabOpen} && txt.includes("15.00") && !txt.includes("20.00") && !txt.includes("40.00");
            })()`, 15000)
            await closeActiveTab(s1.page)
            await closeActiveTab(s1.page)
            await s1.page.waitFor("Parent Default 105.00 restored", `!${childTabOpen} && document.body.innerText.includes("105.00")`, 15000)
            console.log("  PASS 5. SKDN-05d + SKB-09: Cross-report via fixture default_report_form$: A/X 35 -> Operations [1,2] -> Op 2 -> Summary 15")

            // 5b. Wave 3 SKB-11: Column header double-click toggles Order & dimension cell offers Filter/Order/Group/Highlight
            await s1.page.eval(`(() => {
                const hdr = [...document.querySelectorAll("td[data-row][data-col]")].find(t => t.offsetParent !== null && t.innerText.trim() === "Amount");
                if (!hdr) throw new Error("Amount header cell not found");
                hdr.dispatchEvent(new MouseEvent("dblclick", {bubbles: true, cancelable: true}));
            })()`)
            await s1.page.waitFor("Header sort applied cleanly", `document.body.innerText.includes("105.00") && !document.body.innerText.includes("Settings changed")`, 15000)
            await clickCellAndChooseAction(s1.page, `td => td.innerText.trim() === "A" && Number(td.dataset.row) > 1`, "Filter Warehouse = A")
            await s1.page.waitFor("SKB-11 Filter Warehouse = A (65.00, no 40.00)", `document.body.innerText.includes("65.00") && !document.body.innerText.includes("40.00")`, 15000)
            await clickButton(s1.page, "Reset")
            await s1.page.waitFor("SKB-11 Reset pending", `document.body.innerText.includes("Settings changed")`, 10000)
            await setDateParamsAndGenerate(s1.page, "Start Date", "2026-02-01", "End Date", "2026-02-28")
            await s1.page.waitFor("SKB-11 Restored 105.00", `document.body.innerText.includes("105.00") && document.body.innerText.includes("40.00")`, 15000)
            console.log("  PASS 5b. Wave 3 SKB-11: Header double-click Order & cell action Filter Warehouse = A (65.00) + Reset")

            // 6. SKDN-05e & 05f (CustomLayout: NAMED HEAD, CUSTOM FOOT 65/40, CUSTOM GRAND 10/105, shifted 35.00 cell!)
            await switchVariantAndGenerate(s1.page, "CustomLayout")
            await s1.page.waitFor("CustomLayout rendered", `(() => {
                const txt = document.body.innerText;
                return txt.includes("NAMED HEAD") && txt.includes("CUSTOM FOOT") && txt.includes("CUSTOM GRAND") && txt.includes("65.00") && txt.includes("40.00") && txt.includes("105.00");
            })()`, 15000)
            await clickCellAndChooseAction(s1.page, `td => td.innerText.trim() === "35.00"`, "Show details")
            await s1.page.waitFor("SKDN-05e CustomLayout details (20/15)", `(() => {
                const txt = document.body.innerText;
                return ${childTabOpen} && txt.includes("20.00") && txt.includes("15.00") && !txt.includes("40.00");
            })()`, 15000)
            await closeActiveTab(s1.page)
            await s1.page.waitFor("Back to CustomLayout", `!${childTabOpen} && document.body.innerText.includes("NAMED HEAD")`, 15000)

            await clickCellAndChooseAction(s1.page, `td => td.innerText.trim() === "35.00"`, "Open Operations")
            await s1.page.waitFor("SKDN-05f Operations from CustomLayout", `${childTabOpen} && document.body.innerText.includes("Operations") && document.body.innerText.includes("20.00") && document.body.innerText.includes("15.00") && !document.body.innerText.includes("NAMED HEAD")`, 15000)
            await clickCellAndChooseAction(s1.page, `td => td.innerText.trim() === "15.00"`, "Open Summary")
            await s1.page.waitFor("SKDN-05f Reverse Summary (15.00 only)", `${childTabOpen} && document.body.innerText.includes("15.00") && !document.body.innerText.includes("20.00")`, 15000)
            await closeActiveTab(s1.page)
            await closeActiveTab(s1.page)
            await s1.page.waitFor("Back to CustomLayout", `!${childTabOpen} && document.body.innerText.includes("NAMED HEAD")`, 15000)
            console.log("  PASS 6. SKDN-05e & 05f CustomLayout: NAMED HEAD/CUSTOM FOOT/CUSTOM GRAND, shifted 35 -> same & cross -> 15")

            // 7. Real XLSX download & Print Preview (SKDN-05g)
            await screenshot(s1.page,"CustomLayout")
            await workbook(s1.page,browser.downloadDir,"CustomLayout")
            await clickButton(s1.page, "Print")
            await s1.page.waitFor("Print Preview opened", 'document.body.innerText.includes("Download ▾")')
            await screenshot(s1.page,"preview")
            console.log("  PASS 7b. Print Preview opened cleanly")

            // 8. Settings persistence (product$ Like X% -> 75.00), variant isolation (ProductOnly still 105.00), reload
            await s1.page.send("Page.navigate", {url: `${APP_ORIGIN}/skd-summary`})
            await s1.page.waitFor("Summary reloaded", `document.querySelectorAll("td[data-row][data-col]").length > 0`, 20000)
            await setDateParamsAndGenerate(s1.page, "Start Date", "2026-02-01", "End Date", "2026-02-28")
            await s1.page.waitFor("Feb 2026 105.00", `document.body.innerText.includes("105.00")`, 15000)
            await clickButton(s1.page, "Settings")
            await s1.page.waitFor("Filter tab", `(() => {
                const tab = [...document.querySelectorAll("button, [role='tab']")].find(el => el.innerText.trim() === "Filter");
                if (tab) { tab.click(); return true; }
                return false;
            })()`, 10000)
            await s1.page.waitFor("Add condition button", `[...document.querySelectorAll("button")].some(b => /Add condition/i.test(b.innerText))`, 10000)
            await s1.page.eval(`(() => {
                [...document.querySelectorAll("button")].find(b => /Add condition/i.test(b.innerText)).click();
            })()`)
            await s1.page.waitFor("Filter controls", `Boolean(document.querySelector('select[aria-label="Filter field"]'))`, 10000)
            await s1.page.eval(`(() => {
                const s = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
                const i = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
                const fs = document.querySelector('select[aria-label="Filter field"]');
                s.call(fs, "product$"); fs.dispatchEvent(new Event("change", {bubbles: true}));
                const op = document.querySelector('select[aria-label="Comparison operator"]');
                s.call(op, "like"); op.dispatchEvent(new Event("change", {bubbles: true}));
                const val = document.querySelector('input[aria-label="Filter value"]');
                i.call(val, "X%"); val.dispatchEvent(new Event("input", {bubbles: true})); val.dispatchEvent(new Event("change", {bubbles: true}));
                [...document.querySelectorAll("button")].find(b => /^Save$/i.test(b.innerText.trim())).click();
            })()`)
            await s1.page.waitFor("Settings closed", `!document.querySelector('select[aria-label="Filter field"]')`, 10000)
            await clickButton(s1.page, "Generate")
            await s1.page.waitFor("Like X% total 75.00 & TWO 35.00 cells", `(() => {
                const tds = [...document.querySelectorAll("td[data-row][data-col]")].map(t => t.innerText.trim());
                return tds.includes("75.00") && tds.filter(t => t === "35.00").length === 2 && !tds.includes("105.00");
            })()`, 15000)
            await screenshot(s1.page,"product-x")
            await panelInput("End Date","2026-03-01")
            await clickCellAndChooseAction(s1.page,'td=>td.innerText.trim()==="35.00" && td.parentElement.innerText.includes("X")',"Open Operations")
            const childRows=`${rowTexts}.includes("Grand Total||||35.00|3") && ${rowTexts}.includes("1|2026-02-01|X|A|20.00|2") && ${rowTexts}.includes("2|2026-02-02|X|A|15.00|1")`
            await s1.page.waitFor("February child", childRows)
            await clickButton(s1.page,"Reset")
            await s1.page.waitFor("child reset",`document.body.innerText.includes("Settings changed")`)
            await clickButton(s1.page,"Generate")
            await s1.page.waitFor("child regenerated",`!document.body.innerText.includes('Settings changed') && ${childRows}`)
            assert(await s1.page.eval(`["2026-02-01","2026-02-28"].every(d=>Array.from(document.getElementsByTagName("input")).some(i=>i.offsetParent!==null && i.value===d && i.readOnly && i.disabled && i.dataset.lockedParameter==="true"))`))
            await screenshot(s1.page,"operations-after-reset")
            await closeActiveTab(s1.page)
            await s1.page.waitFor("March draft with February result",`!${childTabOpen} && ${rowTexts}.includes("Grand Total||||7|75.00") && Array.from(document.getElementsByTagName('input')).some(i=>i.offsetParent!==null && i.value==="2026-03-01")`)
            await screenshot(s1.page,"parent-draft")
            await clickButton(s1.page,"Generate")
            await s1.page.waitFor("applying the draft",`${rowTexts}.some(r=>r.includes("X|") && r.endsWith("|85.00"))`)
            await screenshot(s1.page,"parent-march")
            // SKV-11#4 persisted QuickAccess End Date = 2026-03-01 on Generate; restore Feb 2026 via QuickAccess + Generate
            await setDateParamsAndGenerate(s1.page, "Start Date", "2026-02-01", "End Date", "2026-02-28")
            await s1.page.waitFor("Feb 2026 restored (75.00)", `document.body.innerText.includes("75.00") && !document.body.innerText.includes("85.00")`, 15000)
            // Variant isolation: ProductOnly still 105.00!
            await switchVariantAndGenerate(s1.page, "ProductOnly")
            await s1.page.waitFor("ProductOnly unaffected (105.00, 75.00, 30.00)", `(() => {
                const tds = [...document.querySelectorAll("td[data-row][data-col]")].map(t => t.innerText.trim());
                return tds.includes("105.00") && tds.includes("75.00") && tds.includes("30.00");
            })()`, 15000)
            // Reload page & verify Default still persisted Like X% (75.00)!
            await s1.page.send("Page.navigate", {url: `${APP_ORIGIN}/skd-summary`})
            await s1.page.waitFor("Saved dates after reload", `["2026-02-01","2026-02-28"].every(d=>Array.from(document.getElementsByTagName('input')).some(i=>i.value===d))`)
            await s1.page.waitFor("Persisted Like X% = 75.00 after reload", `document.body.innerText.includes("75.00") && !document.body.innerText.includes("105.00")`, 15000)
            await clickButton(s1.page, "Reset")
            await s1.page.waitFor("Reset banner", `(() => {
                const rst = [...document.querySelectorAll("button")].find(b => b.innerText.trim() === "Reset");
                return rst && !rst.disabled && (document.body?.innerText || "").includes("Settings changed");
            })()`, 10000)
            console.log("  PASS 8. SKDN-02b/03b: Like X%=75.00 (2 cells 35.00), ProductOnly isolated=105.00, persisted across reload, Reset")

            // 9. SKDN-06a/b Balance UI on /skd-stock-bt
            await s1.page.send("Page.navigate", {url: `${APP_ORIGIN}/skd-stock-bt`})
            await s1.page.waitFor("Stock B&T opened", `Boolean(document.querySelector('input[aria-label="Begin"]')) && document.querySelectorAll("td[data-row][data-col]").length > 0 && [...document.querySelectorAll("button")].some(b => b.innerText.trim() === "Generate" && !b.disabled)`, 20000)
            await setDateParamsAndGenerate(s1.page, "Begin", "2025-05-16T00:00", "End", "2025-05-19T23:59")
            const mayTotal = "Grand Total|91|18|109|"
            await s1.page.waitFor("May 16-19 total", `${rowTexts}.includes(${JSON.stringify(mayTotal)})`)
            const warehouses = [
                "North warehouse|71|0|71|Carry-forward (no movements)",
                "South warehouse|20|0|20|Carry-forward (no movements)",
                "West cold storage|0|18|18|",
            ]
            for(const row of warehouses) assert((await s1.page.eval(rowTexts)).includes(row),row)
            await screenshot(s1.page,"may")
            await clickCellAndChooseAction(s1.page,'td=>td.innerText.trim()==="109"', "Show details")
            await s1.page.waitFor("109 broken down by warehouse", `${rowTexts}.includes("West cold storage|0|18|18|") && ${childTabOpen}`)
            const breakdown = await s1.page.eval(rowTexts)
            for (const row of warehouses) assert(breakdown.includes(row),row)
            await screenshot(s1.page,"may-warehouses")
            const turnover = 'td=>td.innerText.trim()==="18" && td.previousElementSibling?.innerText.trim()==="0" && td.parentElement.innerText.includes("West cold storage")'
            await clickCellAndChooseAction(s1.page,turnover,"Show details")
            await s1.page.waitFor("West only",`${childTabOpen} && document.body.innerText.includes("West cold storage") && !document.body.innerText.includes("South warehouse")`)
            const westRows=await s1.page.eval(rowTexts)
            assert(westRows.includes("Grand Total|||0|18|18|"))
            assert(westRows.some(r=>r.startsWith("2025-05-19|West cold storage|Control SKU|18|0|18|Carry-forward")))
            await screenshot(s1.page,"west")
            await closeActiveTab(s1.page)
            await s1.page.waitFor("West restored",`document.body.innerText.includes("South warehouse")`)
            await clickCellAndChooseAction(s1.page,turnover,"Open Movements")
            await s1.page.waitFor("West movements",`${rowTexts}.some(r=>r.includes("24")) && ${rowTexts}.some(r=>r.includes("-6"))`)
            assert.deepEqual((await s1.page.eval(rowTexts)).filter(r=>r.startsWith("2025-")).sort(),[
                "2025-05-17 11:45:00|West cold storage|Control SKU|24|0|24",
                "2025-05-17 12:45:00|West cold storage|Control SKU|0|6|-6",
            ])
            await screenshot(s1.page,"west-movements")
            await closeActiveTab(s1.page)
            await closeActiveTab(s1.page)
            await s1.page.waitFor("Back to Stock B&T 109", `!${childTabOpen} && ${rowTexts}.includes(${JSON.stringify(mayTotal)})`)
            // Wave 3 SKAZ-03 E2E: StockFlows Receipt cell (24) -> Open Movements -> ONLY +24 receipt (no -6 expense!)
            await switchVariantAndGenerate(s1.page, "StockFlows")
            await s1.page.waitFor("StockFlows West 24/6", `${rowTexts}.some(r => r.includes("Control SKU") && r.includes("|24|6|18|"))`, 15000)
            await clickCellAndChooseAction(s1.page, `td => td.innerText.trim() === "24" && td.parentElement.innerText.includes("Control SKU")`, "Open Movements")
            await s1.page.waitFor("SKAZ-03 Receipt-only movement (+24 only)", `${childTabOpen} && ${rowTexts}.some(r => r.includes("11:45:00") && r.endsWith("|24")) && !${rowTexts}.some(r => r.includes("12:45:00"))`, 15000)
            await closeActiveTab(s1.page)
            await s1.page.waitFor("StockFlows restored", `!${childTabOpen} && ${rowTexts}.some(r => r.includes("|24|6|18|"))`, 10000)
            console.log("  PASS 9a. Wave 3 SKAZ-03: StockFlows Receipt (24) -> Open Movements shows ONLY +24 receipt (no -6)")
            await switchVariantAndGenerate(s1.page, "MovementsOnly")
            await s1.page.waitFor("MovementsOnly 0/18/18", `${rowTexts}.includes("Grand Total|0|18|18|")`)
            await setDateParamsAndGenerate(s1.page, "Begin", "2025-01-07T00:00", "End", "2025-01-12T23:59")
            await s1.page.waitFor("January activity",`document.body.innerText.includes("-9")`)
            await switchVariantAndGenerate(s1.page,"Daily")
            await s1.page.waitFor("Daily North",`${rowTexts}.some(r=>r.includes("-20")) && document.body.innerText.includes("2025-01-10")`)
            const dailyRows=await s1.page.eval(rowTexts)
            assert(dailyRows.includes("2025-01-08|||92|0|92|"))
            assert(dailyRows.includes("2025-01-08|North warehouse|Control SKU|92|-20|72|"))
            assert(dailyRows.includes("2025-01-08|South warehouse|Control SKU|0|20|20|"))
            assert(dailyRows.some(s=>s.startsWith("2025-01-10|||91||91|Carry-forward")))
            assert(dailyRows.includes("Grand Total|||100|-9|91|"))
            await screenshot(s1.page,"daily")
            await workbook(s1.page,browser.downloadDir,"daily")
            const north = "2025-01-08 09:00:00|North warehouse|Control SKU|0|20|-20"
            const south = "2025-01-08 09:00:00|South warehouse|Control SKU|20|0|20"
            for (const [label,warehouse,amount,moves] of [
                ["day", "", "0", [north,south]],
                ["north", "North warehouse", "-20", [north]],
                ["south", "South warehouse", "20", [south]],
            ]) {
                const cell = `td=>td.getAttribute('data-col')==='5' && td.innerText.trim()===${JSON.stringify(amount)}
                    && Array.from(td.parentElement.cells).filter(c=>c.tagName==="TD")[0].innerText.trim()==="2025-01-08"
                    && Array.from(td.parentElement.cells).filter(c=>c.tagName==="TD")[1].innerText.trim()===${JSON.stringify(warehouse)}`
                for (const movement of [false,true]) {
                    await clickCellAndChooseAction(s1.page,cell,movement?"Open Movements":"Show details")
                    await s1.page.waitFor("Jan 8 "+label,`${rowTexts}.some(r=>r.startsWith("Grand Total|")) &&
                        !${rowTexts}.some(r=>r.startsWith("2025-01-10")) && ${childTabOpen}`)
                    const rows = await s1.page.eval(rowTexts)
                    if (movement) {
                        assert.deepEqual(rows.filter(r=>r.startsWith("2025-")).sort(),moves)
                        await screenshot(s1.page,label)
                        if(label==="north")await workbook(s1.page,browser.downloadDir,"north")
                    } else {
                        const records = rows.filter(r=>r.includes("|Control SKU|"))
                        assert.deepEqual(records.map(r=>r.split("|").slice(0,3).join("|")+"|"+r.split("|")[4]).sort(),
                            moves.map(r=>r.slice(0,10)+r.slice(19).split("|").slice(0,3).join("|")+"|"+r.split("|").at(-1)))
                        assert.equal(rows.find(r=>r.startsWith("Grand Total|")).split("|")[4],amount)
                        await screenshot(s1.page,label+"-same")
                    }
                    await closeActiveTab(s1.page)
                    await s1.page.waitFor("Daily restored",`!${childTabOpen} && ${rowTexts}.includes("Grand Total|||100|-9|91|")`)
                    assert.deepEqual(await s1.page.eval(rowTexts),dailyRows)
                }
            }
            console.log("  PASS Jan 8 in both reports: day=[-20,20], North=[-20], South=[20], six returns to Daily")
            console.log("  PASS 9. SKDN-06a Balance UI: May 91/18/109 -> 71/20/18 -> 24/6 -> Back, MovementsOnly 0/18/18")
            await settings()
        } finally {
            if (s1.errors.length > 0) console.error("  [app-admin errors]:", s1.errors)
            allErrors.push(...s1.errors)
            await s1.close()
        }

        // -------------------------------------------------------------------
        // Session 2: user_b@localhost RLS isolation
        // -------------------------------------------------------------------
        const s2 = await browser.newPage("app-user-b")
        try {
            await s2.page.send("Network.setCookie", mintDevCookieObj(APP_ORIGIN, 19220, 2, "user_b@localhost", "00000102"))
            await s2.page.send("Page.navigate", {url: `${APP_ORIGIN}/skd-summary`})
            await s2.page.waitFor("RLS user_b summary table (only B=40.00)", `(() => {
                const tds = [...document.querySelectorAll("td[data-row][data-col]")].map(td => td.innerText.trim());
                return tds.length > 0 && tds.includes("40.00") && tds.includes("4") && tds.includes("B") && !tds.includes("65.00") && !tds.includes("105.00");
            })()`, 25000)
            for(const route of ["Show details","Open Operations"]){
                await clickCellAndChooseAction(s2.page,'td=>td.innerText.trim()==="40.00"',route)
                await s2.page.waitFor("only operation 4",`${rowTexts}.some(r=>r.includes("4|2026-02-03")) && ${childTabOpen}`)
                const rls = await workbook(s2.page,browser.downloadDir,route==="Show details"?"restricted-details":"restricted-operations")
                assert(!rls.flat().some(c=>c.value==="A" || c.value===35 || c.value===65))
                assert(rls.flat().some(c=>c.value==="B") && rls.flat().some(c=>c.value===40))
                await closeActiveTab(s2.page)
                await s2.page.waitFor("RLS back",`!${childTabOpen} && ${rowTexts}.includes("||B||4|40.00")`)
            }
            console.log("  PASS 10. RLS user_b@localhost sees only Warehouse B (qty=4, amount=40.00)")
        } finally {
            if (s2.errors.length > 0) console.error("  [app-user-b errors]:", s2.errors)
            allErrors.push(...s2.errors)
            await s2.close()
        }

        // -------------------------------------------------------------------
        // Session 3: 1@localhost Configurator Designer (1280×720, zero overlap, '$' hint, Cancel)
        // -------------------------------------------------------------------
        const s3 = await browser.newPage("dba-designer")
        try {
            await s3.page.send("Network.setCookie", mintDevCookieObj(DBA_VITE_ORIGIN, 19200, 1, "1@localhost", "00000103"))
            await s3.page.send("Page.navigate", {url: `${DBA_VITE_ORIGIN}/?mode=md&md=${encodeURIComponent("configuration>md_report>skd_summary_report")}`})
            await s3.page.waitFor("Edit SKD Schema button", `[...document.querySelectorAll("button")].some(b => b.innerText.trim() === "Edit SKD Schema")`, 25000)
            await clickButton(s3.page, "Edit SKD Schema")
            await s3.page.waitFor("SKD Report Designer opened with Summary title", `(() => {
                const txt = document.body?.innerText || "";
                return txt.includes("Query & Fields") && txt.includes("Summary — SKD Schema") && [...document.querySelectorAll("button")].some(b => b.innerText.trim() === "Describe");
            })()`, 15000)

            // Verify Summary recognized fields/resources/variants with ZERO resource(undefined)
            const designerInfo = await s3.page.eval(`(() => {
                const txt = document.body.innerText;
                return {
                    hasResourceUndefined: txt.includes("resource(undefined)"),
                    hasMissingStartDate: txt.includes('unknown source field "StartDate"'),
                    hasFields: txt.includes("op_no$") && txt.includes("amount$"),
                };
            })()`)
            assert.equal(designerInfo.hasResourceUndefined, false, "Must NOT show resource(undefined)")
            assert.equal(designerInfo.hasMissingStartDate, false, "Must NOT flag StartDate parameter as missing field")
            assert.equal(designerInfo.hasFields, true, "Expected Summary fields listed in interactive table")

            // Bounding-box overlap check across genuinely VISIBLE interactive controls inside the open SKD designer dialog at 1280×720
            const overlaps = await s3.page.eval(`(() => {
                const dialog = [...document.querySelectorAll("div, section, form")].find(el =>
                    el.innerText.includes("Summary — SKD Schema") && el.querySelector("textarea")
                ) || document.body;
                const isActuallyVisible = el => {
                    if (el.offsetParent === null) return false;
                    if (typeof el.checkVisibility === "function" && !el.checkVisibility({checkOpacity: true, checkVisibilityCSS: true})) return false;
                    let cur = el;
                    while (cur && cur !== dialog) {
                        const cs = getComputedStyle(cur);
                        if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0 || cur.getAttribute("aria-hidden") === "true" || cur.hidden) return false;
                        cur = cur.parentElement;
                    }
                    const r = el.getBoundingClientRect();
                    return r.width > 2 && r.height > 2;
                };
                const controls = [...dialog.querySelectorAll("button, input, select, textarea")].filter(isActuallyVisible);
                const hits = [];
                for (let i = 0; i < controls.length; i++) {
                    const a = controls[i];
                    const ra = a.getBoundingClientRect();
                    for (let j = i + 1; j < controls.length; j++) {
                        const b = controls[j];
                        if (a.contains(b) || b.contains(a)) continue;
                        const rb = b.getBoundingClientRect();
                        const ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
                        const oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
                        if (ox > 3 && oy > 3) {
                            hits.push({
                                a: a.tagName + ":" + (a.innerText || a.getAttribute("aria-label") || "").trim().slice(0, 24),
                                b: b.tagName + ":" + (b.innerText || b.getAttribute("aria-label") || "").trim().slice(0, 24),
                                ox: Math.round(ox), oy: Math.round(oy)
                            });
                        }
                    }
                }
                return hits.slice(0, 10);
            })()`)
            assert.equal(overlaps.length, 0, `Detected overlapping controls at 1280x720: ${JSON.stringify(overlaps)}`)

            await screenshot(s3.page,"designer")
            await s3.page.eval(`Array.from(document.getElementsByTagName("button")).find(b=>b.getAttribute("aria-label")==="Maximize form" && b.offsetParent).click()`)
            await s3.page.waitFor("maximized",`Array.from(document.getElementsByTagName("button")).some(b=>b.getAttribute("aria-label")==="Restore form size")`)
            await screenshot(s3.page,"designer-expanded")
            await clickButton(s3.page,"Templates")
            await s3.page.waitFor("Template variant", `[...document.getElementsByTagName("select")].some(el=>{
                if(el.getAttribute("aria-label")!=="Template variant")return false
                el.value="CustomLayout"
                el.dispatchEvent(new Event("change",{bubbles:true}))
                return true
            })`)
            await screenshot(s3.page,"bindings")
            await clickButton(s3.page,"Query & Fields")
            // Test invalid SQL alias -> '$' hint
            await s3.page.waitFor("Query textarea", `Boolean([...document.querySelectorAll("textarea")].find(el => (el.value || "").toUpperCase().includes("SELECT")))`, 10000)
            await s3.page.eval(`(() => {
                const ta = [...document.querySelectorAll("textarea")].find(el => (el.value || "").toUpperCase().includes("SELECT"));
                ta.focus();
                const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
                setter.call(ta, "SELECT quantity$ * 2 AS review_qty FROM skd_operation");
                ta.dispatchEvent(new Event("input", {bubbles: true}));
                ta.dispatchEvent(new Event("change", {bubbles: true}));
                ta.blur();
            })()`)
            await clickButton(s3.page, "Describe")
            await s3.page.waitFor("Actionable '$' alias hint", `(document.body?.innerText || "").includes('ending with "$"')`, 15000)

            // Recover with valid SQL including review_qty$
            await s3.page.eval(`(() => {
                const ta = [...document.querySelectorAll("textarea")].find(el => (el.value || "").toUpperCase().includes("REVIEW_QTY") || el.tagName === "TEXTAREA");
                ta.focus();
                const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
                setter.call(ta, "SELECT op_no$, warehouse$, quantity$ * 2 AS review_qty$ FROM skd_operation");
                ta.dispatchEvent(new Event("input", {bubbles: true}));
                ta.dispatchEvent(new Event("change", {bubbles: true}));
                ta.blur();
            })()`)
            await clickButton(s3.page, "Describe")
            await s3.page.waitFor("OK status with review_qty$", `(() => {
                const txt = document.body.innerText;
                return txt.includes("OK (pg_version=") && txt.includes("review_qty$");
            })()`, 15000)

            // Check Variants & Structure tab shows Structure nodes: 1 (not 0)
            await s3.page.eval(`(() => {
                const tab = [...document.querySelectorAll("button, [role='tab']")].find(el => el.innerText.trim() === "Variants & Structure");
                if (tab) tab.click();
            })()`)
            await s3.page.waitFor("Variants & Structure interactive panel", `(document.body?.innerText || "").includes("Structure nodes: 1")`, 10000)

            await clickButton(s3.page, "Cancel")
            await s3.page.waitFor("Designer closed on Cancel", `![...document.querySelectorAll("button")].some(b => b.innerText.trim() === "Describe")`, 10000)
            const pgVerAfter = Number(runSkdSql("SELECT pg_version::bigint FROM a_runtime_publication LIMIT 1;", {schema: SCHEMA}))
            assert.equal(pgVerAfter, pgVerBefore, `pg_version changed on Cancel (${pgVerBefore} -> ${pgVerAfter})`)
            console.log("  PASS 11. SKDN-07a/b Configurator Designer: Summary clean (0 resource(undefined)), '$' alias hint, review_qty$ Describe OK, Structure nodes: 1, Cancel leaves pg_version unchanged")
        } finally {
            if (s3.errors.length > 0) console.error("  [dba-designer errors]:", s3.errors)
            allErrors.push(...s3.errors)
            await s3.close()
        }
    } finally {
        await browser.shutdown()
        await resetTestSettings(adminCookie)
    }

    if (allErrors.length > 0) {
        console.error("Browser console/page errors captured:")
        for (const e of allErrors) console.error("  ", e)
        throw new Error(`Captured ${allErrors.length} browser console/page errors`)
    }

    console.log("ALL HEADLESS CHROMIUM SKD BROWSER v2 CHECKS PASSED (0 console/page errors)!")
}

run().catch(err => {
    console.error("BROWSER E2E FAILED:", err)
    process.exit(1)
})
