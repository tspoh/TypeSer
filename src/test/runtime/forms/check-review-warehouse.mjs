import assert from "node:assert/strict"

export async function checkReviewWarehouse({send, evaluate, frames, key, until, viewport, errors}, origin) {
    assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname))
    await send("Page.enable")
    const go = route => send("Page.navigate", {url:new URL(route, origin).href})
    const fixtureRef = async (name,route,number) => {
        const provided = process.argv.find(arg => arg.startsWith("--"+name+"="))?.split("=")[1]
        if (provided) {assert.match(provided,/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);return provided}
        await go("/"+route+"?token=1")
        const column = "document.querySelector('select[aria-label=\"Search column\"]')"
        await until(()=>evaluate("!!("+column+")"))
        const chosen = await evaluate("(()=>{const x="+column+";const o=[...x.options].find(o=>/^(Document number|Number)$/i.test(o.text));"+
            "if(!o)return [...x.options].map(o=>o.text);x.value=o.value;x.dispatchEvent(new Event('change',{bubbles:true}));return true})()")
        assert.equal(chosen,true,"Document number search: "+JSON.stringify(chosen))
        await frames()
        await evaluate("document.querySelector('input[placeholder=\"Search (Ctrl+F)\"]').focus()")
        await send("Input.insertText",{text:number})
        await key("Enter",13)
        const cell = "[...document.querySelectorAll('td')].find(c=>c.innerText.trim()==="+JSON.stringify(number)+")"
        await until(()=>evaluate("!!("+cell+")"))
        await evaluate("("+cell+").click()")
        await until(()=>evaluate("!!new URL(location.href).searchParams.get('row')"))
        return evaluate("new URL(location.href).searchParams.get('row')")
    }
    // Document numbers depend on whether the large pack was loaded directly or after the small one.
    const numberArg = (name, fallback) => process.argv.find(arg => arg.startsWith("--"+name+"="))?.split("=")[1] ?? fallback
    const receiptNumber = numberArg("receipt-number","RIV000200")
    const expenseNumber = numberArg("expense-number","SI-WST000001")
    const receiptRef=await fixtureRef("receipt-ref","goods-receipts",receiptNumber)
    const expenseRef=await fixtureRef("expense-ref","goods-expenses",expenseNumber)
    const visible = label => "Array.from(document.querySelectorAll('button,[role=menuitem],[role=tab]')).findLast(el => el.offsetWidth && el.innerText.trim() === " + JSON.stringify(label) + ")"
    const press = async label => {
        await until(() => evaluate("!!(" + visible(label) + ")"))
        await evaluate("(" + visible(label) + ").click()")
        await frames()
    }
    // Capture displayed frames, including the time before an initially expanded branch resolves.
    await send("Page.addScriptToEvaluateOnNewDocument", {source:`
        if(location.pathname==='/sku-stock') {
            window.stockFrames=[];
            function sample(){
                const grid=[...document.querySelectorAll("table")].find(t=>t.tHead?.innerText.includes("Minimum stock"));
                const rows=grid?[...grid.querySelectorAll("tbody tr[aria-level]")]:[];
                if(rows.length) {
                    const state=[rows.length,rows.some(r=>Number(r.getAttribute("aria-level"))>1)];
                    if(JSON.stringify(state)!==JSON.stringify(window.stockFrames.at(-1))) window.stockFrames.push(state);
                }
                if(!window.stockFrames.some(s=>s[1])) requestAnimationFrame(sample)
            }
            requestAnimationFrame(sample);
        }`})
    for (const [width,height] of [[1440,900],[390,844]]) {
        await viewport(width,height)
        await go("/goods-receipts?token=1&open&row="+receiptRef)
        await until(() => evaluate("document.body?.innerText.includes("+JSON.stringify(receiptNumber)+")"))
        const result = () => evaluate("Array.from(document.querySelectorAll('tr')).map(r=>Array.from(r.cells,c=>c.innerText.trim())).find(c=>c.includes('Piece') && c.some(text=>/^\\d+$/.test(text.replace(/[,\\s]/g,'')) && Number(text.replace(/[,\\s]/g,''))>=100))")
        try { await until(async () => !!(await result())) }
        catch {throw Error("SKU details at "+width+"px: "+(await evaluate("document.body.innerText")).slice(-1400)+" "+errors.join(" "))}
        if(width===1440) {
            for (const headerText of ["Unit", "Price (USD)"]) {
                const column=await evaluate(`(()=>{
                    const th=[...document.querySelectorAll("th")].find(el=>el.offsetWidth>0 && el.innerText.trim()===${JSON.stringify(headerText)})
                    if(!th) return null
                    const range=document.createRange();range.selectNodeContents(th)
                    return [Math.round(range.getBoundingClientRect().width),th.clientWidth]
                })()`)
                assert.ok(column&&column[1]>=column[0]-1, headerText+" header is clipped: "+JSON.stringify(column))
            }
        }
        console.log(width+"x"+height, JSON.stringify(await result()))
        await go("/goods-receipts?token=1")
        await until(() => evaluate("document.querySelector('table:has(input[data-row-selection]) tbody tr[aria-rowindex]') !== null"))
        const navigation="document.querySelector('[class*=navigationPanel]:not([hidden])')"
        const opened=()=>evaluate("Boolean("+navigation+"?.getBoundingClientRect().width)")
        if(!await opened()) await evaluate("document.querySelector('[aria-label=\"Toggle navigation\"]').click()")
        await until(opened)
        const navWidth=await evaluate(navigation+".getBoundingClientRect().width")
        if(width===390) assert.ok(navWidth>=width-2, "The navigation should cover the full phone width: "+navWidth)
        const desktopWidths=await evaluate(`(()=>{
            const texts=innerWidth<500?["Stock transfers"]:["Stock transfers","Warehouse","North warehouse"];
            return Object.fromEntries(texts.map(text=>{
                const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
                let n; while(n=walker.nextNode()) if(n.textContent.trim()===text && n.parentElement.offsetWidth){
                    const r=new Range();r.selectNodeContents(n);const glyph=r.getBoundingClientRect();
                    let room=glyph.width; for(let el=n.parentElement;el;el=el.parentElement){
                        if(["hidden","clip","auto","scroll"].includes(getComputedStyle(el).overflowX)){
                            room=Math.min(room,el.getBoundingClientRect().right-glyph.left)
                        }
                    }
                    return [text, [Math.round(glyph.width),Math.round(room)]]
                }
                return [text,null]
            }))
        })()`)
        console.log("Goods receipts navigation", width, Math.round(navWidth), JSON.stringify(desktopWidths))
        if(width===1440) for (const [label,metrics] of Object.entries(desktopWidths)) {
            if(metrics) assert.ok(metrics[1]>=metrics[0]-1, label+" is clipped: "+metrics)
        }
        if(width===390) {
            await evaluate("document.querySelector('[aria-label=\"Toggle navigation\"]').click()")
            await until(async()=>!await opened())
            const fits=await evaluate("document.documentElement.scrollWidth<=innerWidth+1")
            assert.ok(fits, "Closed navigation must fit the mobile viewport")
            const tabLines=await evaluate(`(()=>{
                const button=[...document.querySelectorAll("button")].findLast(b=>b.offsetWidth&&/^All \\d+ tabs$/.test(b.innerText.trim()))
                if(!button) {
                    const strip=[...document.querySelectorAll('[role=tablist]')].find(s=>s.offsetWidth && s.querySelector('[role=tab]'))
                    if(!strip) return null
                    const bounds=strip.getBoundingClientRect()
                    return {fit:[...strip.querySelectorAll('[role=tab]')].every(t=>{const r=t.getBoundingClientRect();return r.right<=bounds.right+1 && r.bottom<=bounds.bottom+1})}
                }
                const text=[...button.childNodes,...button.querySelectorAll("*")].flatMap(n=>[...n.childNodes]).find(n=>n.nodeType===3&&/All/.test(n.textContent))
                if(!text)return null
                const range=document.createRange();range.selectNodeContents(text)
                const strip=button.closest('[class*=tabList]')?.querySelector('[role=tablist]')
                if(!strip)return null
                const tabs=strip.getBoundingClientRect(), more=button.getBoundingClientRect()
                return {lines:range.getClientRects().length,sameRow:more.top<tabs.bottom && more.bottom>tabs.top}
            })()`)
            assert.ok(tabLines?.fit || tabLines?.lines === 1 && tabLines.sameRow, "Every tab fits or an overflow menu shares the strip at 390px: "+JSON.stringify(tabLines))
        }
    }
    await viewport(1440,900)
    await go("/goods-expenses?token=1&open&row="+expenseRef)
    await until(()=>evaluate("document.body?.innerText.includes('Read only') && document.body.innerText.includes("+JSON.stringify(expenseNumber)+")"))
    const objectWindow=title=>"[...document.querySelectorAll('section')].findLast(s=>s.querySelector(':scope > header strong')?.innerText.includes("+JSON.stringify(title)+"))"
    const expense=objectWindow(expenseNumber)
    const status = await evaluate(`["Save","Post"].map(name=>{const b=(${expense}).querySelector('button[aria-label="'+name+'"]');return [b?.disabled,b?.title]})`)
    for (const [disabled,reason] of status) {assert.equal(disabled,true);assert.match(reason,/inventory|warehouse|closed/i)}
    await evaluate("("+expense+").focus()")
    await key("Delete",46)
    assert.ok(await evaluate("!document.querySelector('[role=alertdialog]') && !document.body.innerText.includes('Permanently delete “')"),"Delete must leave the document open")
    const warehouseInput="Array.from(("+expense+").querySelectorAll('input')).find(i=>i.labels?.[0]?.innerText.trim()==='Warehouse')"
    const openReference="("+warehouseInput+").labels[0].querySelector('button[aria-keyshortcuts=\x22Shift+F4\x22]')"
    await evaluate(openReference+".click()")
    const warehouseCard=objectWindow("West cross-dock (Warehouses)")
    await until(()=>evaluate("!!("+warehouseCard+")"))
    assert.ok(await evaluate("!"+ "("+warehouseCard+").querySelector('[aria-label=Save]').disabled"),"A referenced warehouse keeps its own write permission")
    console.log("Read-only expense opens editable West cross-dock")
    await go("/sku-stock?token=1")
    await until(() => evaluate("document.body?.innerText.includes('Minimum stock')"))
    await until(() => evaluate("window.stockFrames?.some(s=>s[1])"))
    const framesShown = await evaluate("window.stockFrames")
    assert.ok(framesShown[0][1], "First nonempty stock viewport already includes children: "+JSON.stringify(framesShown))
    console.log("First stock viewport", JSON.stringify(framesShown[0]))
    const stockGrid = "[...document.querySelectorAll('table')].find(t=>t.tHead?.innerText.includes('Minimum stock'))"
    assert.equal(await evaluate(`!!(${stockGrid}).querySelector('input[data-row-selection]')`),false)
    await press("All actions")
    await press("Configure list…")
    await press("Grouping")
    const groupControls = await evaluate(`(() => {
        const tab = [...document.querySelectorAll('[role=tab][aria-selected=true]')].find(t => t.innerText.trim() === "Grouping")
        const pane = tab && document.getElementById(tab.getAttribute("aria-controls"))
        const hierarchy = [...pane.querySelectorAll("label")].find(l => l.textContent.trim() === "Use source hierarchy").control
        return [hierarchy.checked, hierarchy.disabled, ...[...pane.querySelectorAll("table")].map(t => t.ariaDisabled)]
    })()`)
    assert.deepEqual(groupControls,[true,false,"true","true"],"The hierarchy switch stays available above both disabled grouping tables")
    await press("Conditional appearance")
    assert.ok(await evaluate("document.body.innerText.includes('Conditional appearance')"))
    await go("/sku-stock?token=1")
    await press("Print SKU stock")
    try {await until(() => evaluate("document.querySelector('section[class*=preview]')?.innerText.includes('Minimum stock')"))}
    catch {throw Error("Stock print: "+(await evaluate("document.body.innerText")).slice(-900)+" "+errors.join(" "))}
    await until(()=>evaluate("!!document.querySelector('section[class*=preview] td[data-hyperlink=true][data-detail=true]')"))
    assert.equal(await evaluate("document.querySelector('section[class*=preview]').innerText.includes('Edit before print')"),false)
    await go("/warehouse-setup?token=1")
    await until(() => evaluate("document.body.innerText.includes('Loaded from packs')"))
    await checkWarehousePackButtons({evaluate, until, press, visible})
    assert.deepEqual(errors,[])
    console.log("SKU stock settings and print preview show the warehouse minimum")
}

async function checkWarehousePackButtons({evaluate, until, press, visible}) {
    // Vary only the progress returned by Refresh status in this browser. Never send a load request.
    await evaluate(`(() => {
        const fetchStatus = window.fetch.bind(window)
        window.fetch = async (input, options) => {
            const response = await fetchStatus(input, options)
            if (!new URL(input.url ?? input, location.href).pathname.endsWith("/runtime/custom_trigger") ||
                JSON.parse(options.body).trigger_id !== 120 || !window.packProgress) return response
            const body = await response.json()
            if (body.ok !== 1) throw Error("The real warehouse status request failed")
            body.data = window.packProgress
            return Response.json(body, {headers:response.headers, status:response.status})
        }
    })()`)
    const commands = ["Load small pack", "Load large pack", "Rebuild pack minimums"]
    const disabled = "["+commands.map(label => "("+visible(label)+").disabled").join(",")+"]"
    for (const [smallKinds, largeKinds, documents, minimums, canLoad, expected] of [
        [0, 0, 0, 0, true, [false,false,true]],
        [20, 0, 40, 105, true, [true,false,false]],
        [20, 20, 10000, 0, true, [true,false,true]],
        [20, 20, 10000, 8, true, [true,false,true]],
        [20, 20, 10000, 6300, true, [true,true,false]],
        [20, 20, 10000, 6300, false, [true,true,true]],
    ]) {
        const progress = {1:smallKinds, 2:largeKinds, 3:documents, 4:canLoad, 5:minimums, 6:(smallKinds || largeKinds) ? 66 : 0, 7:documents ? 10 : 0}
        await evaluate("window.packProgress="+JSON.stringify(progress))
        await press("Refresh status")
        await until(() => evaluate("!("+visible("Refresh status")+").disabled"))
        assert.deepEqual(await evaluate(disabled), expected, JSON.stringify(progress))
    }
    console.log("PASS initial, paused, complete and read-only warehouse pack commands")
}
