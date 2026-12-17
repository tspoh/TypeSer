import assert from "node:assert/strict"
import {mkdtemp, readFile, readdir} from "node:fs/promises"
import path from "node:path"

export async function downloadWorkbook({send,until,profile},click) {
    // Chrome may keep a Windows download handle until it exits. The harness removes the profile after exit.
    const directory = await mkdtemp(path.join(profile,"warehouse-xlsx-"))
    await send("Browser.setDownloadBehavior",{behavior:"allow",downloadPath:directory})
    await click("Excel (.xlsx)")
    const {filename, bytes} = await until(async () => {
        const filename = (await readdir(directory)).find(name => name.endsWith(".xlsx"))
        if (!filename) return
        const bytes = await readFile(path.join(directory,filename)).catch(error => {
            if (error.code !== "ENOENT" && error.code !== "EBUSY") throw error
        })
        // TypeSer emits ZIP without a comment. Its 22-byte end record is written last.
        if (bytes?.length >= 22 && bytes.readUInt32LE(bytes.length - 22) === 0x06054b50) return {filename, bytes}
    })
    assert.ok(bytes.subarray(0,4).equals(Buffer.from([0x50,0x4b,3,4])))
    for (const part of ["[Content_Types].xml","xl/workbook.xml","xl/worksheets/sheet1.xml"]) {
        assert.ok(bytes.includes(Buffer.from(part)),part+" missing from "+filename)
    }
    console.log("PASS downloaded",filename,bytes.length,"bytes")
}

/** Follow an actual perspective link, then sign in through the target site's local development popup. */
export async function checkWarehouseSignIn({send,evaluate,until,errors},origin) {
    assert.ok(["localhost","127.0.0.1"].includes(new URL(origin).hostname))
    await send("Page.navigate",{url:new URL("/home?token=1",origin).href})
    const href = await until(()=>evaluate("document.querySelector('[aria-label=\"Warehouse perspectives\"] a[href*=\"by_user=warehouse.west\"]')?.href"))
    const target=new URL(href)
    assert.notEqual(target.origin,new URL(origin).origin)
    assert.ok(["localhost","127.0.0.1"].includes(target.hostname))
    await send("Page.navigate",{url:href})
    async function signIn() {
        const login="[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Log in')"
        await until(()=>evaluate("!!("+login+")"))
        await send("Runtime.evaluate",{expression:"("+login+").click()",userGesture:true})
        const popup=await until(async()=>(await send("Target.getTargets")).targetInfos.find(t=>t.type==="page" && t.openerId && /[?&]state=/.test(t.url)))
        assert.ok(["localhost","127.0.0.1"].includes(new URL(popup.url).hostname))
        const {sessionId}=await send("Target.attachToTarget",{targetId:popup.targetId,flatten:true})
        const popupEval=async expression=>{
            const result=await send("Runtime.evaluate",{expression,returnByValue:true,userGesture:true},sessionId)
            if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
            return result.result.value
        }
        await until(()=>popupEval("!!document.querySelector('input[name=debug]')"))
        await popupEval("(()=>{const input=document.querySelector('input[name=debug]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'1'); input.dispatchEvent(new Event('input',{bubbles:true})); return true})()")
        await popupEval("document.querySelector('input[name=debug]').form.requestSubmit()")
    }
    await signIn()
    await until(()=>evaluate("document.body?.innerText.includes('West cold storage')"),400)
    assert.equal(await evaluate("new URL(location.href).searchParams.get('by_user')"),"warehouse.west@demo.typeser.com")
    assert.equal(await evaluate("document.body.innerText.includes('East transit hub')"),false)
    target.searchParams.set("by_user","absent-user@example.test")
    target.searchParams.set("return_test","1")
    await send("Page.navigate",{url:target.href})
    await until(()=>evaluate("document.body?.innerText.includes('Requested account was not found.')"),400)
    await signIn()
    await until(()=>evaluate("document.body?.innerText.includes('North warehouse')"),400)
    assert.equal(await evaluate("new URL(location.href).searchParams.has('by_user')"),false)
    assert.equal(await evaluate("new URL(location.href).searchParams.get('return_test')"),"1")
    assert.equal(await evaluate("location.pathname"),target.pathname)
    assert.equal(await evaluate("document.body.innerText.includes('Viewing as ')"),false)
    assert.deepEqual(errors,[])
    console.log("PASS Sign-in recovered from a denied perspective and preserved the route")
    console.log("PASS Warehouse perspective survived a real cross-origin sign-in and returned to the West manager's stock")
}

export async function checkWarehousePortal({send,evaluate,until,viewport,errors,profile},origin) {
    assert.ok(["localhost","127.0.0.1"].includes(new URL(origin).hostname))
    const body = () => evaluate("document.body.innerText")
    const click = async text => {
        const code = `[...document.querySelectorAll("button,[role=menuitem]")].find(b=>b.offsetWidth && b.innerText.includes(${JSON.stringify(text)}))`
        await until(()=>evaluate("!!("+code+")"))
        await evaluate(code+".click()")
    }
    for (const [width,height] of [[1440,900],[390,844]]) {
        await viewport(width,height)
        for (const side of ["guest","west","east"]) {
            const url = new URL("/home",origin)
            await send("Network.clearBrowserCookies")
            if (side!=="guest") {
                url.searchParams.set("token","1")
                url.searchParams.set("by_user","warehouse."+side+"@demo.typeser.com")
            }
            const opened = performance.now()
            await send("Page.navigate",{url:url.href})
            await until(async()=>{const t=await body(); if(t.includes("Render error")||t.includes("Could not read warehouse overview")) throw Error(t.slice(0,1400)); return t.includes("North warehouse") && !t.includes("Loading warehouse data")})
            const readyMs = Math.round(performance.now()-opened)
            const text = await body()
            assert.ok(text.includes("South warehouse"))
            assert.equal(text.includes("Viewing as "), side !== "guest")
            if (side !== "guest") assert.ok(text.includes("Viewing as warehouse."+side+"@demo.typeser.com"))
            const overflow = await evaluate(`[...document.querySelectorAll('button[aria-pressed]')].flatMap(card => {
                const bounds = card.getBoundingClientRect()
                return [...card.children].filter(label => {
                    const range = document.createRange()
                    range.selectNodeContents(label)
                    return [...range.getClientRects()].some(r => r.left < bounds.left - 1 || r.right > bounds.right + 1)
                }).map(label => label.textContent)
            })`)
            assert.deepEqual(overflow, [], "warehouse card labels fit at " + width)
            for (const [owner,label] of [["west","West cold storage"],["east","East transit hub"]]) assert.equal(text.includes(label),side===owner,label+" for "+side)
            assert.equal(await evaluate("document.querySelectorAll('a[href*=\"by_user=\"]').length"),side==="guest"?0:4)
            assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"))
            if (side==="guest") assert.ok(text.includes("Sign in"))
            else {
                const label=side==="west"?"West cold storage":"East transit hub"
                await click(label)
                await until(()=>evaluate("document.querySelector('h2')?.textContent === "+JSON.stringify(label)))
                await click("Documents")
                await until(()=>evaluate("document.querySelector('table th:nth-child(2)')?.textContent === 'Document' && !!document.querySelector('tbody td')"))
                const journal = await evaluate("[...document.querySelectorAll('tbody tr')].map(r=>[...r.cells].map(c=>c.textContent))")
                assert.ok(journal.every(row=>row[3]===label || row[4]===label), "recent documents belong to the selected warehouse")
                if (journal.length < 100) assert.ok(journal.some(row=>row[1].toLowerCase().includes(side==="west"?"transfer":"audit")))
                else assert.ok(journal.some(row=>row[1].toLowerCase().includes("minimum")))
                await click("Movements"); await until(()=>evaluate("!!document.querySelector('tbody td')"))
                await click("Overview & Stock")
            }
            const theme = () => evaluate("document.querySelector('[data-theme]').getAttribute('data-theme')")
            const previous = await theme()
            await click("theme")
            await until(async()=>(await theme()) !== previous)
            await click("Print stock")
            await until(()=>evaluate("[...document.querySelectorAll('button')].some(b=>b.innerText.includes('Download'))"),750)
                .catch(async()=>{throw Error("Stock preview for "+side+" · "+await evaluate("JSON.stringify({alert:document.querySelector('[role=alert]')?.innerText,buttons:[...document.querySelectorAll('button')].slice(-18).map(b=>b.innerText),status:document.querySelector('[role=status]')?.textContent})")+" · "+errors.join(", "))})
            if (side==="guest") {
                assert.ok(!(await body()).includes("Template…"))
                assert.ok(!await evaluate("performance.getEntriesByType('resource').some(e=>new URL(e.name).pathname.endsWith('/print_template'))"))
            }
            await click("Download")
            await until(async()=>(await body()).includes("Excel (.xlsx)"))
            if (width===1440 && side!=="guest") await downloadWorkbook({send,until,profile},click)
            console.log("PASS Warehouse Portal",width+"×"+height,side,readyMs+" ms to visible stock")
        }
    }
    await send("Page.navigate",{url:new URL("/home?token=1&by_user=1%40localhost",origin).href})
    await until(async()=>(await body()).includes("North warehouse"))
    assert.equal((await body()).includes("Viewing as "),false,"Requesting the signed-in account is not impersonation")
    assert.deepEqual(errors,[])
}

function observePublishedChunks(onNetwork, origin) {
    const files = new Map()
    onNetwork((method, params) => {
        if (method !== "Network.responseReceived" || !["Script", "Stylesheet"].includes(params.type)) return
        const {url, status, headers} = params.response
        const target = new URL(url)
        const match = /^\/(list-options-form|reference-panels|preview|xlsx)-[\w-]+\.(m?js|css)$/.exec(target.pathname)
        if (target.origin !== origin || !match) return
        const cacheControl = Object.entries(headers).find(([name]) => name.toLowerCase() === "cache-control")?.[1]
        files.set(target.pathname, {module: match[1], script: match[2] !== "css", status, cacheControl, search: target.search})
    })
    return {
        expectModules(...names) {
            const scripts = [...files.values()].filter(file => file.script)
            assert.deepEqual([...new Set(scripts.map(file => file.module))].sort(), names.sort())
        },
        async checkAccess(evaluate) {
            for (const [pathname, file] of files) {
                assert.equal(file.status, 200, pathname)
                assert.equal(file.search, "", pathname + " should load without an entry-point query")
                const directives = file.cacheControl?.toLowerCase().split(/,\s*/) ?? []
                assert.ok(directives.includes("private") && directives.includes("no-cache"), pathname)
                const guest = await evaluate(`(async () => {
                    const response = await fetch(${JSON.stringify(pathname)}, {credentials: "omit", cache: "no-store"})
                    return {status: response.status, cacheControl: response.headers.get("cache-control")}
                })()`)
                assert.equal(guest.status, 401, pathname + " without a session")
                assert.equal(guest.cacheControl, "no-store", pathname + " denial")
                console.log("PASS protected chunk", pathname, "session 200 private, no-cache / guest 401 no-store")
            }
        },
    }
}

export async function checkDemoLanding({send,evaluate,until,viewport},origin) {
    assert.ok(["localhost","127.0.0.1"].includes(new URL(origin).hostname))
    await send("Page.navigate",{url:new URL("/landing.html",origin).href})
    await until(()=>evaluate("document.readyState === 'complete' && document.getElementById('demos')?.getElementsByTagName('article').length === 2"))
    for (const width of [320,390,800,1024,1440]) {
        await viewport(width,900)
        await evaluate("document.getElementsByClassName('hero-actions')[0].getElementsByTagName('a')[0].click()")
        await until(()=>evaluate("location.hash === '#demos' && document.getElementById('demos-title').getBoundingClientRect().top < innerHeight / 2"))
        const result = await evaluate(`(() => {
            const demos = document.getElementById('demos')
            const [first,second] = Array.from(demos.getElementsByTagName('article'), a => a.getBoundingClientRect())
            return {
                columns:first.top === second.top ? 2 : 1,
                fits:document.documentElement.scrollWidth <= innerWidth,
                visible:document.getElementById('demos-title').getBoundingClientRect().top >= document.getElementsByTagName('header')[0].getBoundingClientRect().bottom,
                loaded:Array.from(demos.getElementsByTagName('img')).every(image => image.naturalWidth > 0)
            }
        })()`)
        assert.deepEqual(result,{columns:width < 1024 ? 1 : 2,fits:true,visible:true,loaded:true},"live demos at "+width)
    }
    await evaluate("Array.from(document.getElementById('demos').getElementsByTagName('a')).find(a => a.hash === '#return').click()")
    await until(()=>evaluate("location.hash === '#return' && document.readyState === 'complete' && !!document.getElementById('return')"))
    const article = await evaluate(`(() => ({
        packageVisible:document.body.innerText.includes('@typeser/restaurant'),
        setupOpen:document.getElementById('setup').open,
        transfer:Array.from(document.links).find(a => a.pathname === '/inventory-movements')?.search,
        recorded:document.body.innerText.includes('$26.11'),
        hypothetical:document.body.innerText.includes('$25.51')
    }))()`)
    assert.deepEqual(article,{packageVisible:true,setupOpen:false,transfer:"?sku=oats&period=2025-01&tab=1",recorded:true,hypothetical:true})
    for (const width of [320,390,1440]) {
        await viewport(width,900)
        assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"), "owner guide fits at "+width)
    }
    await send("Page.navigate",{url:new URL("/under-the-hood.html",origin).href})
    await until(()=>evaluate("document.readyState === 'complete' && ['sites-table','stock-ledger'].every(name => document.getElementsByClassName(name)[0]?.tBodies[0].rows.length)"))
    for (const [width, tableDisplay] of [[390,"block"],[1440,"table"]]) {
        await viewport(width,900)
        const display = await evaluate("getComputedStyle(document.getElementsByClassName('type-map sites-table')[0]).display")
        assert.equal(display,tableDisplay,"sites table layout at "+width)
        assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"), "guide fits at "+width)
    }
    await evaluate("document.getElementsByClassName('nav-links')[0].getElementsByTagName('a')[0].click()")
    await until(()=>evaluate("location.pathname === '/' && location.hash === '#demos' && document.getElementById('demos-title')?.getBoundingClientRect().top < innerHeight / 2"))
    console.log("PASS live demos, responsive cards, screenshots, owner guide, transfer link and technical tables")
}

export async function checkStandardWorkspace({send,evaluate,until,errors,onNetwork,profile,viewport},origin,devLogin) {
    assert.ok(["localhost","127.0.0.1"].includes(new URL(origin).hostname))
    const published = devLogin ? undefined : observePublishedChunks(onNetwork, origin)
    if (published) await send("Network.setCacheDisabled", {cacheDisabled:true})
    const path = name => new URL(name + (devLogin ? "?token=1" : ""),origin).href
    const visible = label => "[...document.querySelectorAll('button,[role=menuitem]')].findLast(b=>b.offsetWidth && b.checkVisibility({visibilityProperty:true}) && !b.closest('[inert],[aria-hidden=true]') && [b.getAttribute('aria-label'),b.innerText.replace(/[▾▼]/g,'').trim()].includes(" + JSON.stringify(label) + "))"
    const click = async label => {
        const expression = visible(label)
        await until(()=>evaluate("!!("+expression+") && !("+expression+").disabled"))
            .catch(async()=>{throw Error("Missing enabled "+label+" · "+(await evaluate("document.body.innerText")).slice(-1200))})
        await evaluate("("+expression+").click()")
    }
    const waitForScreen = (label, condition) => until(() => evaluate(condition)).catch(async error => {
        const state = await evaluate("({path:location.pathname, screen:document.body.innerText.slice(-1600), requests:performance.getEntriesByType('resource').filter(e=>e.responseStatus>=400).map(e=>[new URL(e.name).pathname,e.responseStatus])})")
        throw new Error(label + " did not finish opening: " + JSON.stringify(state) + " " + errors.join(", "), {cause:error})
    })
    if (devLogin) await checkDemoLanding({send,evaluate,until,viewport},origin)
    await send("Page.navigate",{url:path("/home")})
    await until(()=>evaluate("document.body.innerText.includes('One model, three sites')"))
    if (devLogin) {
        const accountButton = "[...document.querySelectorAll('button')].find(b=>b.title.includes('1@localhost'))"
        await until(()=>evaluate("!!("+accountButton+")"))
        await evaluate("("+accountButton+").dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))")
        await waitForScreen("Development login", "document.body.innerText.includes('Development login') && [...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='OK')")
    }
    published?.expectModules()
    await send("Page.navigate",{url:path("/sku-stock")})
    await waitForScreen("SKU stock","!!("+visible("Print SKU stock")+") && !!document.querySelector('tbody td')")
    await click("All actions")
    published?.expectModules()
    await click("Configure list…")
    await click("Finish editing")
    published?.expectModules("list-options-form")
    await click("System menu")
    await click("Service")
    await click("Find references…")
    await waitForScreen("Find references","[...document.querySelectorAll('section[aria-label=\"Find references\"] select option')].some(option=>/^1[0-9a-f]{4}$/.test(option.value) && option.textContent.trim())")
    published?.expectModules("list-options-form", "reference-panels")
    await send("Page.navigate",{url:path("/goods-receipts")})
    await waitForScreen("Goods receipts","[...document.querySelectorAll('td')].some(td=>/^[A-Z]+[0-9]{5,}$/.test(td.innerText.trim()))")
    await click("Print")
    await click("Purchase receipt")
    await click("Download")
    published?.expectModules("list-options-form", "reference-panels", "preview")
    await downloadWorkbook({send,until,profile},click)
    if (published) {
        published.expectModules("list-options-form", "reference-panels", "preview", "xlsx")
        await send("Page.navigate",{url:path("/sku-stock")})
        await click("Print SKU stock")
        await click("Download")
        await downloadWorkbook({send,until,profile},click)
        await published.checkAccess(evaluate)
        const {cookies} = await send("Network.getCookies", {urls: [origin]})
        const sessions = cookies.filter(cookie => /^(?:__Host-)?R1_SESSION_/.test(cookie.name))
        assert.ok(sessions.length > 0, "A signed-in browser session is required")
        assert.ok(sessions.every(cookie => cookie.httpOnly && cookie.sameSite === "Lax"), "Session cookie attributes")
        console.log("PASS browser session cookie is HttpOnly and SameSite=Lax")
    }
    assert.deepEqual(errors,[])
    console.log("PASS standard Home, list settings, reference search and receipt workbook")
}

/** The mobile choice button and search actions must fit their own controls. */
export async function checkStockMobile({send, evaluate, until, frames, errors}, origin) {
    const target = new URL("/sku-stock", origin)
    assert.ok(["localhost", "127.0.0.1"].includes(target.hostname))
    await send("Emulation.setTouchEmulationEnabled", {enabled: true})
    await send("Emulation.setDeviceMetricsOverride", {width: 360, height: 760, deviceScaleFactor: 1.5, mobile: true})
    await send("Page.navigate", {url: target.href})
    const warehouseButton = `[...document.querySelectorAll('button[aria-haspopup="dialog"][aria-labelledby]')].find(button =>
        document.getElementById(button.getAttribute('aria-labelledby'))?.textContent.trim() === 'Warehouse')`
    const searchInput = `document.querySelector('input[aria-label="Search list"]')`
    await until(() => evaluate(`!!(${warehouseButton}) && !!(${searchInput}) && !!document.querySelector('table[role="treegrid"] tbody td')`))
    assert.ok(await evaluate(`[...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Log in')`))
    for (const width of [360, 320, 390]) {
        await send("Emulation.setDeviceMetricsOverride", {width, height: 760, deviceScaleFactor: 1.5, mobile: true})
        await frames()
        const measured = await evaluate(`(() => {
            const warehouse = ${warehouseButton}
            const field = warehouse.parentElement.getBoundingClientRect()
            const choice = warehouse.getBoundingClientRect()
            const search = ${searchInput}
            const commands = document.querySelector('button[aria-label="Search commands"]')
            const command = commands.getBoundingClientRect()
            return {width: innerWidth, choiceHeight: choice.height, choiceBottom: choice.bottom, fieldBottom: field.bottom,
                searchWidth: search.getBoundingClientRect().width, commandsRight: command.right,
                commandsReachable: commands.contains(document.elementFromPoint(command.x + command.width / 2, command.y + command.height / 2))}
        })()`)
        assert.equal(measured.width, width)
        assert.ok(measured.choiceHeight >= 44 && measured.choiceBottom <= measured.fieldBottom, JSON.stringify(measured))
        assert.ok(measured.searchWidth >= 64 && measured.commandsRight <= width && measured.commandsReachable, JSON.stringify(measured))
        console.log("PASS SKU stock mobile", JSON.stringify(measured))
    }
    await evaluate(`(${warehouseButton}).click()`)
    await until(() => evaluate(`!!document.querySelector('dialog[open] input[placeholder="Search options"]')`))
    await evaluate(`[...document.querySelectorAll('dialog[open] button')].find(button => button.textContent === 'Cancel').click()`)
    await send("Emulation.setDeviceMetricsOverride", {width: 1280, height: 820, deviceScaleFactor: 1, mobile: false})
    await send("Emulation.setTouchEmulationEnabled", {enabled: false})
    await until(() => evaluate(`!(${warehouseButton}) && [...document.querySelectorAll('input[role="combobox"]')].some(input =>
        document.getElementById(input.getAttribute('aria-labelledby'))?.textContent.trim() === 'Warehouse')`))
    assert.deepEqual(errors, [])
}

/** Compare fresh visits to the same warehouse tree and bookmark, including server timings. */
export async function checkStockOpening({send,evaluate,until,errors,onNetwork},origin,row,loadedPack) {
    const target = new URL("/sku-stock",origin)
    assert.ok(["localhost","127.0.0.1"].includes(target.hostname))
    await send("Page.enable"); await send("Network.enable")
    await send("Page.navigate",{url:new URL("/home?token=1",origin).href})
    await until(()=>evaluate("location.pathname === '/home' && document.body.innerText.includes('Compare warehouse access')"),500)
    target.searchParams.set("token","1")
    if (row) target.searchParams.set("row",row)
    const calls=new Map(), endpoints=new Set()
    let last=0
    onNetwork((method,p)=>{
        if (method==="Network.requestWillBeSent" && p.request.method==="POST") {
            const path=new URL(p.request.url).pathname
            endpoints.add(path)
            if (path.endsWith("/view")) calls.set(p.requestId,{start:p.timestamp})
        }
        const call=calls.get(p.requestId)
        if (!call) return
        if (method==="Network.responseReceived") {
            const timing=Object.entries(p.response.headers).find(([k])=>k.toLowerCase()==="server-timing")?.[1]??""
            const db=timing.match(/db_call;\s*dur=([.\d]+)/)
            if (db) call.database=Number(db[1])
        }
        if (method==="Network.loadingFinished" || method==="Network.loadingFailed") {
            call.end=p.timestamp; last=performance.now()
        }
    })
    const started=performance.now()
    await send("Page.navigate",{url:target.href})
    await until(async()=>calls.size && [...calls.values()].every(c=>c.end) && performance.now()-last>750 &&
        await evaluate("location.pathname==='/sku-stock' && [...document.querySelectorAll('table')].some(t=>t.tHead?.innerText.includes('Minimum stock') && t.querySelector('tbody tr[aria-level]'))"),1600)
        .catch(error=>{throw Error(error.message+" endpoints "+[...endpoints].join(", ")+" calls "+calls.size+" "+errors.join(", "))})
    const values=[...calls.values()]
    assert.deepEqual(errors,[])
    console.log("SKU stock opening",JSON.stringify({calls:values.length, untilLastViewMs:Math.round(last-started),
        viewMs:values.map(c=>Math.round((c.end-c.start)*1000)), dbMs:values.map(c=>c.database??null)}))
    const journalStart = performance.now()
    await send("Page.navigate",{url:new URL("/minimum-stock-levels?token=1", origin).href})
    await until(()=>evaluate("location.pathname==='/minimum-stock-levels' && [...document.querySelectorAll('table')].some(t=>t.tHead?.innerText.includes('Warehouse') && [...t.tBodies[0].rows].some(r=>/[A-Z]{3,4}[0-9]{6}/.test(r.innerText)))"))
    console.log("Minimum stock levels opening",Math.round(performance.now()-journalStart)+" ms to visible documents")
    if (loadedPack) {
        await send("Page.navigate",{url:new URL("/warehouse-setup?token=1",origin).href})
        await until(()=>evaluate("/3,600 SKUs · 66 counterparties · 10,000 trading & stock documents · [\\d,]+ payments · 6,300 minimum stock documents/.test(document.body.innerText)"))
        const buttons=await evaluate(`Object.fromEntries([...document.querySelectorAll('button')].map(b=>[b.innerText.trim(), b.disabled]))`)
        assert.equal(buttons["Load small pack"],true)
        assert.equal(buttons["Load large pack"],true)
        assert.equal(buttons["Rebuild pack minimums"],false)
        console.log("PASS Initial setup shows the completed large pack and offers to rebuild its minimums")
    }
    assert.deepEqual(errors,[])
}
