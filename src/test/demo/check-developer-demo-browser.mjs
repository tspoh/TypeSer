import assert from "node:assert/strict"
import {execFileSync} from "node:child_process"
import {readLocalDevSettings} from "../../tooling/local-settings.ts"

// Business document numbers stay stable across installations. BLOB owners receive installation-specific UUIDs.
function attachmentSamples() {
    const settings = readLocalDevSettings()
    const db = new URL(settings.TYPESER_DATABASE_URL.replace(/^jdbc:/, ""))
    assert.ok(["localhost","127.0.0.1","[::1]"].includes(db.hostname), "Use a local dev database")
    const sql = `SELECT jsonb_build_object(
        'receipt',(SELECT ref$ FROM demo_purchase_receipt WHERE code$='NTH000001'),
        'audit',(SELECT ref$ FROM demo_warehouse_audit WHERE code$='AU-NTH000001'),
        'expense',(SELECT ref$ FROM demo_sales_invoice ORDER BY date$,ref$ LIMIT 1),
        'transfer',(SELECT ref$ FROM demo_stock_transfer WHERE code$='TBW000001'),
        'minimum',(SELECT ref$ FROM demo_minimum_stock ORDER BY date$,ref$ LIMIT 1),
        'editable',(SELECT d.ref$ FROM demo_warehouse_audit d
            JOIN demo_warehouse w ON w.ref$=d.warehouse$
            WHERE w.predefined_name$='north$' AND d.posted$
            ORDER BY d.date$ DESC,d.ref$ DESC LIMIT 1),
        'pdf',(SELECT object_ref FROM demo_stock_pack_object WHERE source_key='attachment/receipt'),
        'manifest',(SELECT object_ref FROM demo_stock_pack_object WHERE source_key='attachment/transfer'))`
    const samples = JSON.parse(execFileSync(process.env.PSQL ?? "psql", ["-XwqAt","-v","ON_ERROR_STOP=1","-c",sql], {
        encoding:"utf8",windowsHide:true,env:{...process.env,PGHOST:db.hostname.replace(/^\[|\]$/g,""),
            PGPORT:db.port || "5432",PGDATABASE:decodeURIComponent(db.pathname.slice(1)),
            PGUSER:settings.TYPESER_DATABASE_USER,PGPASSWORD:settings.TYPESER_DATABASE_PASSWORD,
            PGOPTIONS:"-c default_transaction_read_only=on -c search_path=demo_typeser,app,pg_temp"},
    }))
    for (const [name, ref] of Object.entries(samples)) assert.match(ref ?? "", /^[0-9a-f-]{36}$/i, "Missing local sample "+name)
    return samples
}

export async function checkDeveloperDemo({send,evaluate,until,viewport,errors,key}, origin){
    const base = new URL(origin)
    assert.ok(["localhost","127.0.0.1"].includes(base.hostname))
    const go = async (pathname,port=base.port) => {
        const url=new URL(pathname,base); url.port=port
        await send("Page.navigate",{url:url.href})
        await until(()=>evaluate("location.port==="+JSON.stringify(String(port))+"&&location.pathname==="+JSON.stringify(url.pathname)+"&&document.readyState==='complete'&&document.body.innerText.length>80"))
    }
    const click = async (selector, text, first=false) => {
        const target = `[...document.querySelectorAll(${JSON.stringify(selector)})].${first?"find":"findLast"}(el=>
            el.checkVisibility({visibilityProperty:true}) && !el.closest('[inert]') &&
            (el.getAttribute('aria-label')===${JSON.stringify(text)} || el.textContent.trim()===${JSON.stringify(text)}))`
        await until(()=>evaluate(`!!(${target}) && !(${target}).disabled`))
        await evaluate(`(${target}).click()`)
    }
    const includes = async text => {
        try { await until(()=>evaluate("document.body.innerText.includes("+JSON.stringify(text)+")")) }
        catch { throw Error("Missing "+text+" on "+await evaluate("location.pathname+' '+document.body.innerText.split('\\nHome\\n').at(-1).slice(-800)")) }
    }
    if (process.argv.includes("--feature-presentation")) {
        await checkFeaturePresentation({go, click, includes, until, evaluate, viewport, key, send})
        assert.deepEqual(errors, [])
        return
    }
    const nav = "document.querySelector('input[placeholder=\"Search navigation\"]')"
    const search = async value => {
        await evaluate(`(()=>{const el=${nav};Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}))})()`)
    }
    await viewport(1440,900)
    await go("/home?token=1")
    await until(()=>evaluate("!!"+nav))
    await evaluate("document.querySelector('button[aria-label=\"Toggle navigation\"][aria-expanded=false]')?.click()")
    for (const [query, route] of [["excel print","/feature-print"],["rls folder","/feature-grant-paths"],["markdown mask","/feature-text"],["mcp widget","/feature-mcp"]]) {
        await search(query)
        await until(()=>evaluate(`[...document.querySelectorAll('[data-search-match]')].some(row=>row.querySelector('a[href^="${route}"]'))`))
        assert.equal(await evaluate(`Math.round(document.querySelector('[data-search-match]').getBoundingClientRect().height)`),42)
    }
    await search("")
    await go("/demo-features?token=1")
    const expected = [
        "/feature-print", "/features-work-turnovers", "/feature-turnovers", "/feature-dashboard", "/feature-grouping", "/feature-text-view",
        "/feature-sites", "/feature-mcp", "/feature-notifications", "/feature-grant-paths", "/feature-characteristics",
        "/feature-indexing", "/feature-lists", "/feature-text", "/feature-reactive", "/feature-erp-controls", "/feature-map",
    ]
    const links=await until(()=>evaluate(`(()=>{const routes=${JSON.stringify(expected)}, links=[...document.querySelectorAll('a')].filter(a=>a.offsetWidth && !a.closest('[role=treegrid]')).map(a=>a.pathname).filter(p=>routes.includes(p));return links.length>=routes.length&&links})()`))
    assert.deepEqual(links,expected)
    const navigation = `document.querySelector('table[aria-label="Application navigation"]')`
    await evaluate("document.querySelector('button[aria-label=\"Toggle navigation\"][aria-expanded=false]')?.click()")
    const ordered = await evaluate(`(async()=>{
        const grid=${navigation}, pane=grid.parentElement, rows=new Map(), routes=${JSON.stringify(expected)}
        for (let y=0; y<pane.scrollHeight+pane.clientHeight; y+=Math.max(1,pane.clientHeight)) {
            pane.scrollTop=y
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
            for (const a of grid.querySelectorAll('a[href]')) if (routes.includes(a.pathname) && a.querySelector('small[title]'))
                rows.set(a.pathname,Number(a.closest('tr').getAttribute('aria-rowindex')))
        }
        return [...rows].sort((a,b)=>a[1]-b[1]).map(([route])=>route)
    })()`)
    assert.deepEqual(ordered,expected,"Each working example is also in the navigation, in gallery order")
    for (const [width,height] of [[1440,900],[390,844]]) {
        await viewport(width,height)
        for (const route of expected) {
            await go(route+"?token=1")
            await click("button","Guide & source",true)
            await includes("Source file in the demo template").catch(async failure => {
                throw Error(route+" at "+width+"px: "+failure.message+" "+await evaluate("document.body.innerText.slice(-600)"))
            })
            await until(()=>evaluate("[...document.querySelectorAll('pre code, pre')].some(e=>e.offsetWidth && e.textContent.split('\\n').length>=6)"))
            assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),route+" guide fits "+width)
            await click("button","Guide & source",true)
        }
    }
    await viewport(1440,900)
    await go("/feature-print?token=1")
    await until(()=>evaluate("!!document.querySelector('table tbody tr[aria-rowindex]') && document.body.innerText.includes('NTH000001')"))
    await click("button","Preview document")
    await until(()=>evaluate("[...document.images].some(i=>i.alt.startsWith('document-qr') && i.naturalWidth>0)"))
    const item = await evaluate(`(()=>{const cell=document.querySelector('td[data-detail=true]');
        const caption=cell.innerText.trim();cell.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));return caption})()`)
    await includes(item+" (SKU)")
    const {receipt,audit,expense,transfer,minimum,editable,pdf,manifest} = attachmentSamples()
    const openDoc=async(route,id,guest=false)=>{
        if (guest) await go("/"+route+"?open&row="+id,"15351")
        else await go("/"+route+"?token=1&open&row="+id)
        await includes("Attachments");await until(()=>evaluate("[...document.querySelectorAll('[role=tab]')].some(e=>e.getAttribute('aria-selected')==='true' && e.textContent.trim()==='Lines')"))
        await click("[role=tab]","Attachments")
    }
    const checkEmbeddedFiles=async(guest,receiptFile=false)=>{
        // Read the rendered grid only. The underlying list and the column chooser have separate labels.
        const text=await until(()=>evaluate(`[...document.querySelectorAll('section table')].find(t=>
            t.offsetWidth && t.innerText.includes('File name') && t.innerText.includes('Added at')
            && (!${receiptFile} || t.innerText.includes('North receiving note.pdf')))?.innerText`))
        assert.match(text,/Last changed at/)
        if (receiptFile) {
            assert.match(text,/North receiving note\.pdf/)
            assert.equal(text.match(/\b\d{2}\/\d{2}\/\d{4}\b/g)?.length,2)
        }
        if (guest) assert.doesNotMatch(text,/Added by|Last changed by|1@localhost/i)
        else {
            assert.match(text,/Added by/)
            assert.match(text,/Last changed by/)
            if (receiptFile) assert.equal(text.match(/1@localhost/g)?.length,2)
        }
    }
    await go("/goods-receipts?token=1&new")
    await includes("Purchase receipt (Creation)")
    assert.deepEqual(await evaluate("[...document.querySelectorAll('section [role=tab]')].map(t=>t.innerText.trim())"),["Lines"])
    for (const [route,id] of [["goods-expenses",expense],["warehouse-transfers",transfer],["minimum-stock-levels",minimum]]) {
        await openDoc(route,id);await includes("Attach file")
        if (route==="warehouse-transfers") await checkEmbeddedFiles(false)
    }
    await openDoc("goods-receipts",receipt);await checkEmbeddedFiles(false,true)
    for(const title of ["Attach file","Delete"]){
        const state=await evaluate(`[...document.querySelectorAll('button')].filter(b=>b.offsetWidth&&b.getAttribute('aria-label')===${JSON.stringify(title)}).at(-1)?.outerHTML`)
        assert.match(state,/disabled/);assert.match(state,/later posted inventory/i)
    }
    const checkCard = async (title, guest) => {
        const card = await until(()=>evaluate(`[...document.querySelectorAll('section')].findLast(s=>
            s.innerText.includes(${JSON.stringify(title)}) && s.innerText.includes('Last changed at'))?.innerText`))
        assert.match(card,/Added at/)
        if (guest) assert.doesNotMatch(card,/Added by|Last changed by|1@localhost/i)
        else {
            assert.match(card,/Added by/)
            assert.match(card,/Last changed by/)
        }
        return card
    }
    await click("button","Open attachment")
    assert.match(await checkCard("North receiving note.pdf (Attachment)",false),/later posted inventory/i)
    await key("Escape",27)
    await click("button","Go to")
    await click("[role=menuitem]","Attachments")
    await includes("North receiving note.pdf")
    await openDoc("warehouse-audits",audit);await includes("North stock count.png");await click("button","Open attachment")
    await checkCard("North stock count.png (Attachment)",false)
    await until(()=>evaluate("[...document.images].some(img=>img.naturalWidth>1&&img.closest('section'))"))
    await openDoc("warehouse-audits",editable);await click("button","Attach file");await includes("Choose file")
    const fileName="Developer demo "+Date.now()+".txt"
    await evaluate(`(()=>{const e=document.querySelector('input[type=file]'),dt=new DataTransfer();dt.items.add(new File(['TypeSer attachment check'],${JSON.stringify(fileName)},{type:'text/plain'}));e.files=dt.files;e.dispatchEvent(new Event('change',{bubbles:true}));})()`)
    await click("button","Save and close");await includes(fileName)
    await click("td",fileName);await click("button","Delete");await includes("Delete attachment")
    const answer=await until(()=>evaluate(`[...document.querySelectorAll('section')].findLast(s=>s.textContent.includes('Delete “')&&!s.querySelector('section section'))?.innerText`))
    await click("button",answer.includes("Yes")?"Yes":"Delete")
    await until(()=>evaluate("!document.body.innerText.includes("+JSON.stringify(fileName)+")"))
    assert.ok(await evaluate("![...document.querySelectorAll('section > header strong')].some(x=>x.innerText.startsWith('*'))"))
    for(const side of ["guest","east","west"]){
        await send("Network.clearBrowserCookies")
        const query=side==="guest"?"":"?token=1&by_user=warehouse."+side+"%40demo.typeser.com"
        await go("/home"+query,"15351");await includes(side==="guest"?"Log in":"warehouse."+side+"@demo.typeser.com")
        if (side==="guest") {
            assert.deepEqual(await evaluate(`(() => {const b=document.querySelector('button[aria-label="System menu"]');
                return [b?.innerText.trim(), b?.querySelectorAll('svg').length]})()`),["",2])
            await click("button","System menu")
            assert.ok(await evaluate(`[...document.querySelectorAll('[role="menu"] > button')].every(b=>getComputedStyle(b).borderTopWidth==='0px')`))
            await click("[role=menuitem]","All functions…")
            await until(()=>evaluate(`!!document.querySelector('table[aria-label="Functions"] tbody tr')`))
            for (const [route,id] of [["goods-receipts",receipt],["warehouse-transfers",transfer]]) {
                await openDoc(route,id,true)
                await includes("Public demo · Run locally to edit")
                await checkEmbeddedFiles(true,route==="goods-receipts")
            }
            await go("/attachments","15351")
            await includes("North receiving note.pdf")
            const attachmentList = await evaluate(`[...document.querySelectorAll('table')].find(t=>t.innerText.includes('North receiving note.pdf')).innerText`)
            assert.match(attachmentList,/Added at/)
            assert.match(attachmentList,/Last changed at/)
            assert.doesNotMatch(attachmentList,/Added by|Last changed by|1@localhost/i)
            await go("/attachments?open&row="+pdf,"15351")
            await includes("Public demo · Run locally to edit")
            // The underlying list still offers these columns in its search selector.
            await checkCard("North receiving note.pdf (Attachment)",true)
        }
        for(const [ref,allowed] of [[pdf,true],[manifest,side==="west"]]){
            const response=await evaluate(`(async()=>{const u=new URL('/api/blob/${ref}/1/1',location.href);const user=new URL(location.href).searchParams.get('by_user');if(user)u.searchParams.set('by_user',user);const r=await fetch(u);return [r.status,r.headers.get('content-type'),new TextDecoder().decode((await r.arrayBuffer()).slice(0,4))]})()`)
            if(allowed) assert.deepEqual(response,[200,"application/pdf","%PDF"]);else assert.equal(response[0],404)
        }
    }
    await go("/home?token=1")
    await click("button","System menu"); await click("[role=menuitem]","All functions…")
    await includes("All functions")
    assert.ok(!await evaluate("document.body.innerText.split(/\\s*\\n\\s*/).some(label=>['Tasks','Epics','Issues','Projects'].includes(label))"))
    await go("/home","15341");await includes("Overview & Stock")
    await go("/?token=1","15301")
    await until(()=>evaluate(`!!document.querySelector('input[placeholder="Search metadata"]')`))
    assert.ok(!await evaluate("document.body.innerText.includes('demo_issue')"))
    assert.deepEqual(errors,[])
    console.log("Developer navigation, 17 routes, mobile guides, file preview, upload and deletion, guest/East/West BLOB visibility, portal and configurator passed")
}

async function checkFeaturePresentation({go, click, includes, until, evaluate, viewport, key, send}) {
    const open = route => go("/"+route+"?token=1")
    const press = title => click("button",title)
    const tab = title => click("[role=tab]",title)
    const has = async text => {
        try { await includes(text) }
        catch { throw new Error("Missing "+text+" in "+await evaluate("location.pathname+' '+document.body.innerText.split('\\nHome\\n').at(-1).slice(0,1700)")) }
    }
    await viewport(1440,900)
    await open("landing.html")
    assert.equal(await evaluate("document.querySelectorAll('#capabilities article:has(a[href])').length"),8)
    const showroomTour = await evaluate(`document.querySelector('#capabilities a[href="/feature-text-view"]')
        .closest('article').querySelector('a[href^="https://okhin.typeser.com/"]')?.href`)
    assert.equal(showroomTour,"https://okhin.typeser.com/show-ai-workspace?reading_pause_ms=0&tour=ai&play=playing")
    await open("home")
    await has("Interactive platform examples")
    await open("feature-sites")
    await has("Sites registered for this configuration")
    const destinations = await evaluate("[...document.querySelector('caption').closest('table').querySelectorAll('tbody tr')].map(r=>[r.querySelector('code').textContent,r.querySelector('a').href])")
    assert.deepEqual(destinations.map(([token])=>token),["app$","warehouse$","integration$"])
    assert.equal(new Set(destinations.map(([,url])=>new URL(url).origin)).size,3)
    for (const [,url] of destinations) assert.equal((await fetch(url)).status,200,"Registered destination "+new URL(url).port)
    assert.equal(await evaluate("[...document.querySelectorAll('[aria-label=\"Warehouse perspectives\"] a[href*=\"by_user\"]')].filter(a=>a.checkVisibility()).length"),4)
    console.log("PASS capability map, site destinations and manager perspectives")
    await open("feature-map")
    await press("Show map")
    for (const [panel, city] of [["Mapped results", "Paris"], ["Regional coordinate grid", "Berlin"]]) {
        await click(`[aria-label="${panel}"] button`, city)
        for (const name of ["Mapped results", "Regional coordinate grid"]) {
            const selected = `[aria-label="${name}"] button[aria-pressed="true"]`
            await until(() => evaluate(`[...document.querySelectorAll(${JSON.stringify(selected)})].map(el => el.textContent).join(',') === ${JSON.stringify(city)}`))
        }
    }
    console.log("PASS map selection follows the list and the marker")
    await open("feature-characteristics")
    await press("Inspect Rolled oats"); await has("Shelf life (days) (Integer) = 180")
    await press("Inspect Black tea"); await has("Country of origin (String) = India"); await has("Certified organic (Boolean) = true")
    await press("Inspect Pantry folder"); await has("Its item-only kind and unit are SQL NULL")
    console.log("PASS typed item properties and folder applicability")
    await open("feature-text-view")
    await press("Ingredients sorted by code"); await has("filters 1 · groups 0 · sort fields 1")
    await press("Group by item kind"); await has("filters 1 · groups 1 · sort fields 1")
    await press("Reset view"); await has("filters 0 · groups 0 · sort fields 0 · appearance rules 0")
    await press("Highlight boxes in yellow"); await has("appearance rules 1")
    await until(()=>evaluate("[...document.querySelectorAll('th')].some(h=>h.innerText.trim().startsWith('Unit'))"))
    await evaluate("[...document.querySelectorAll('th')].findLast(h=>h.innerText.trim().startsWith('Unit')).click()")
    await until(()=>evaluate("[...document.querySelectorAll('tr')].some(r=>r.offsetWidth && [...r.cells].some(c=>c.innerText.trim()==='Box') && [...r.querySelectorAll('td,td *')].some(el=>getComputedStyle(el).backgroundColor==='rgb(255, 223, 117)'))"))
    await press("Order item names"); await has("Should item names be ascending or descending?")
    await evaluate(`(()=>{const input=[...document.querySelectorAll('input[aria-labelledby]')].find(e=>document.getElementById(e.getAttribute('aria-labelledby'))?.textContent.includes('Your reply'));input.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'descending');input.dispatchEvent(new Event('input',{bubbles:true}));input.blur()})()`)
    await press("Apply instruction"); await has("Item names now run from Z to A.")
    const state = await evaluate("document.body.innerText.match(/Current settings[^\\n]*/)[0]")
    await press("Test a blocked command"); await has("Blocked. List instructions cannot delete records.")
    assert.equal(await evaluate("document.body.innerText.match(/Current settings[^\\n]*/)[0]"),state)
    console.log("PASS local filter, sort, grouping, visible Box highlighting, clarification and safe refusal")
    await open("features-work-turnovers"); await tab("Independent periodic"); await press("Read first and last rates")
    await has("Last on or before: 2025-01-01 · 10"); await has("First on or after: 2025-02-01 · 12.5")
    if(process.argv.includes("--write-feature-samples")){
        const date="2084-07-13"
        await evaluate(`(()=>{const input=[...document.querySelectorAll('input[type=date]')].find(e=>e.checkVisibility());Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(date)});input.dispatchEvent(new Event('change',{bubbles:true}))})()`)
        await press("Read first and last rates")
        await has("Last on or before:")
        const original=await evaluate("document.body.innerText")
        if (!original.includes("Last on or before: "+date)) {
            await press("Add daily rate"); await has("Last on or before: "+date+" · 12.5")
        }
        await has("First on or after: "+date+" · 12.5")
        await press("Add daily rate")
        await until(()=>evaluate("/register record key is already in use/i.test(document.body.innerText)"))
    }
    console.log("PASS independent daily effective and future rates")
    await open("feature-indexing")
    await press("Inspect PostgreSQL"); await has("demo_sku_kind$_ref"); await has("Lookup plan for Rolled oats"); await has("Work day")
    const practice = await evaluate(String.raw`document.body.innerText.match(/Work day\s+([\d.]+) h\s+Planning horizon\s+([\d.]+) days/)?.slice(1)`)
    assert.equal(practice?.length, 2)
    await press("Open practice settings")
    await has(`Work day: ${practice[0]} hours. Planning horizon: ${practice[1]} days.`)
    if(process.argv.includes("--write-feature-samples")){
        await open("feature-indexing"); await press("Test version conflict"); await has("PostgreSQL rejected the stale draft. Stored summary:")
    }
    console.log("PASS SQL domains, lookup plan, settings and object-version exercise")
    await open("feature-reactive"); await tab("Menus"); await has("0 of 2 checks complete")
    await press("Release actions"); await click("[role=menuitem]","Review checks"); await until(()=>evaluate("document.body.innerText.includes('Mark both complete')"))
    await key("F8",119); await has("2 of 2 checks complete")
    await tab("Windows & commands"); await has("NTH000001"); await key("F8",119,2)
    await until(()=>evaluate("!!document.querySelector('button[aria-label=\"Maximize form\"],button[title=\"Maximize\"]')"))
    await evaluate("document.querySelector('button[aria-label=\"Maximize form\"],button[title=\"Maximize\"]').click()")
    await until(()=>evaluate("!!document.querySelector('button[aria-label*=Restore],button[title*=Restore]')"))
    await evaluate("document.querySelector('button[aria-label*=Restore],button[title*=Restore]').click()")
    await press("Go to"); await click("[role=menuitem]","Attachments"); await has("North receiving note.pdf")
    console.log("PASS F8, Ctrl+F8, maximize, restore and the document command menu")
    await open("feature-print"); await has("NTH000001")
    await evaluate(`(()=>{const original=URL.createObjectURL.bind(URL);URL.createObjectURL=b=>{if(b.type.includes('spreadsheetml'))window.downloadedWorkbook=b;return original(b)}})()`)
    await press("Print SKU stock report")
    await until(()=>evaluate("!!document.querySelector('td[data-detail=true]')"))
    await press("Download ▾"); await press("Excel (.xlsx)")
    assert.deepEqual(await until(()=>evaluate("window.downloadedWorkbook?.slice(0,4).arrayBuffer().then(b=>Array.from(new Uint8Array(b)))")),[80,75,3,4])
    const requiredParts = ["[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"]
    const workbookParts = await evaluate(`window.downloadedWorkbook.arrayBuffer().then(buffer => {
        const zip = new TextDecoder("latin1").decode(buffer)
        return ${JSON.stringify(requiredParts)}.filter(part => zip.includes(part))
    })`)
    assert.deepEqual(workbookParts,requiredParts)
    const name=await evaluate("(()=>{const c=document.querySelector('td[data-detail=true]');c.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));return c.innerText.trim()})()")
    await has(name+" (SKU)")
    await open("feature-print"); await has("NTH000001"); await press("Preview document")
    await until(()=>evaluate("[...document.images].some(i=>i.alt.startsWith('document-qr') && i.naturalWidth>0)"))
    console.log("PASS document QR, stock workbook download and SKU drill-down")
}
