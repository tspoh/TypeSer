import assert from "node:assert/strict"
import {checkCalendarUI} from "./skd-browser-calendar.mjs"

/** Real report form, settings dialog and spreadsheet commands on the isolated fixture. */
export async function checkSettings(page, dir, {APP_ORIGIN, rowTexts, clickButton, closeActiveTab, childTabOpen, clickCellAndChooseAction,
    setDateParamsAndGenerate, switchVariantAndGenerate, screenshot, workbook, seedObsoleteSettings, profile}, periodsOnly=false) {
    const rows = () => page.eval(rowTexts)
    const click = label => clickButton(page,label)
    const closeChildTab = () => closeActiveTab(page)
    const fixedBadgeText = () => page.eval(`document.querySelector('[data-form-content]:not([hidden]) [data-testid="skd-fixed-badge"]')?.innerText ?? ""`)
    const snap = name => screenshot(page,name)
    const book = name => workbook(page,dir,name)
    const action = (cell,label="Show details") => clickCellAndChooseAction(page,cell,label)
    const wait = (desc,test) => page.waitFor(desc,test,9000)
    const has = text => `document.body.innerText.includes(${JSON.stringify(text)})`
    const buttons = `Array.from(document.getElementsByTagName("button")).filter(b=>b.offsetParent)`
    const button = label => `${buttons}.find(b=>b.innerText.trim()===${JSON.stringify(label)})`
    const control = label => `Array.from(document.querySelectorAll('input,select')).filter(e=>e.offsetParent&&e.getAttribute('aria-label')===${JSON.stringify(label)}).at(-1)`
    async function set(label,value) {
        const el=control(label)
        await wait(label,`Boolean(${el})`)
        assert.equal(await page.eval(`(()=>{
            const el=${el}
            const val=${JSON.stringify(value)}
            if (el.type==="checkbox") { if(el.checked!==val) el.click(); return el.checked }
            Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,val)
            for (const type of ["input","change"]) el.dispatchEvent(new Event(type,{bubbles:true}))
            return el.value
        })()`),value,label)
    }
    async function check(legend,field,to) {
        const selector=`Array.from(document.getElementsByTagName("fieldset")).find(f=>f.offsetParent&&f.querySelector("legend")?.innerText===${JSON.stringify(legend)})`
        const label=`Array.from(${selector}?.getElementsByTagName("label")??[]).find(l=>l.innerText.trim()===${JSON.stringify(field)})?.querySelector("input")`
        await wait(legend+" "+field,`Boolean(${label})`)
        if (await page.eval(`${label}.checked`)!==to) await page.eval(`${label}.click()`)
        assert.equal(await page.eval(`${label}.checked`),to,field)
    }
    const tab = async name => {
        await wait("settings tab "+name,`Boolean(${button(name)})`)
        await click(name)
    }
    const open = async name => { await click("Settings"); await tab(name) }
    const save = async () => {
        await click("Save")
        await wait("saved",`!${button("Save")} && ${has("Settings changed")}`)
        await click("Generate")
        await wait("generated",`!${has("Settings changed")} && !${button("Generate")}?.disabled`)
    }
    const reset = async () => {
        await click("Reset")
        await wait("settings reset",has("Settings changed"))
    }
    const navigate = async (route, ready) => {
        const before=await page.eval("performance.timeOrigin")
        await page.send("Page.navigate",{url:APP_ORIGIN+route})
        await page.waitFor("reopen "+route,`performance.timeOrigin!==${before} && Boolean(${button("Generate")}) && (${ready})`,20000)
    }
    const feb = async () => {
        await navigate("/skd-summary",`${rowTexts}.some(r=>r.endsWith("155.00")||r.endsWith("105.00"))`)
        const reqExpr = `performance.getEntriesByType("resource").filter(r => r.name.includes("skd_report")).length`
        const beforeReqs = await page.eval(reqExpr)
        await setDateParamsAndGenerate(page,"Start Date","2026-02-01","End Date","2026-02-28")
        await wait("February",`${reqExpr} > ${beforeReqs} && !${button("Generate")}?.disabled && ${has("105.00")}`)
    }
    const addFilter = async (field,value,scope="warehouse$") => {
        await open("Filter")
        await page.eval(`${buttons}.find(b=>/Add condition/i.test(b.innerText)).click()`)
        await set("Filter scope",scope)
        await set("Filter field",field)
        await set("Comparison operator","gt")
        await set("Filter value",value)
    }
    const ops = async ids => assert.deepEqual((await rows()).filter(r=>/^\d+\|2026-/.test(r)).map(r=>Number(r.split("|")[0])).sort(),ids)
    const nodes = `${buttons}.filter(b=>b.hasAttribute("data-level"))`
    const level = async n => {
        await page.eval(`${buttons}.find(b=>b.getAttribute("aria-label")==="Show level ${n}").click()`)
        await wait("level "+n,`${nodes}.length===${n===1?2:5}`)
    }
    async function tree(name) {
        const custom=name==="custom"
        const count=`performance.getEntriesByType("resource").filter(r=>r.name.includes("skd_report")).length`
        const before=await page.eval(count)
        const node=depth=>`${nodes}.find(b=>b.dataset.level==="${depth}")`
        const fold=depth=>page.eval(`${node(depth)}.click()`)
        const geometry=await page.eval(`${nodes}.map(b=>{
            const r=b.closest("tr").getBoundingClientRect(), box=b.getBoundingClientRect()
            return [b.title,Number(b.dataset.level),box.left,Math.abs(r.top+r.height/2-box.top-box.height/2)]
        })`)
        assert.equal(geometry.length,5)
        assert(geometry.every(([title,,,delta])=>title && delta<1.1))
        assert(geometry.find(n=>n[1]===1)[2]<geometry.find(n=>n[1]===2)[2])
        console.log("  Tree",name,geometry.map(n=>n[0]).join(", "),"max px",Math.max(...geometry.map(n=>n[3])))
        await ops([1,2,3,4])
        await snap(name+"-open")
        await fold(2)
        await ops([3,4])
        await snap(name+"-child")
        await fold(1)
        assert.equal(await page.eval(nodes+".length"),3)
        await ops([4])
        await snap(name+"-parent")
        await fold(1)
        await ops([3,4])
        await snap(name+"-reopen")
        assert.equal(await page.eval(count),before)
        await action('td=>td.innerText.trim()==="35.00"')
        await wait("X details",`${childTabOpen} && ${has("20.00")} && !${has("40.00")}`)
        await ops([1,2])
        await closeChildTab()
        await wait("Back to 35",`!${childTabOpen} && ${has("105.00")}`)
        await ops([3,4])
        await fold(2)
        await ops([1,2,3,4])
        const calls=await page.eval(count)
        await level(1)
        await ops([])
        const collapsed=await rows()
        for(const [wh,value] of [["A","65.00"],["B","40.00"]]) {
            assert(collapsed.some(r=>r.split("|").includes(wh)&&r.endsWith(value)),JSON.stringify(collapsed))
        }
        await snap(name+"-level1")
        await level(2)
        await ops([])
        assert((await rows()).some(r=>r.endsWith("35.00")))
        await snap(name+"-level2")
        await level(3)
        await ops([1,2,3,4])
        assert.equal(await page.eval(count),calls)
        assert.equal(await page.eval(has("CUSTOM FOOT")),custom)
    }
    async function layout() {
        await feb()
        await tree("default")
        await switchVariantAndGenerate(page,"CustomLayout")
        await wait("custom",has("CUSTOM FOOT"))
        await tree("custom")
        await page.send("Emulation.setDeviceMetricsOverride",{width:1600,height:900,deviceScaleFactor:1,mobile:false})
        await snap("custom-wide")
        await page.send("Emulation.setDeviceMetricsOverride",{width:1280,height:720,deviceScaleFactor:1,mobile:false})
        for(const placement of ["begin","end","none"]) {
            if(placement==="begin") await feb()
            else await navigate("/skd-summary",has("105.00"))
            await open("Structure")
            await set("Totals placement",placement)
            await save()
            await wait("February "+placement,has("105.00"))
            await snap("totals-"+placement)
            const sheet=await book("totals-"+placement)
            const indices=n=>sheet.flatMap((r,i)=>r.some(c=>c.value===n)?[i+1]:[])
            assert.deepEqual(indices(65),placement==="none"?[]:placement==="end"?[10]:[2])
            assert.deepEqual(indices(105),[sheet.length])
            assert.deepEqual(indices(40),placement==="none"?[10]:placement==="end"?[13,14,15]:[8,9,10])
            if(placement!=="none") {
                await action('td=>td.innerText.trim()==="65.00"')
                await wait("A details",childTabOpen)
                await ops([1,2,3])
                await closeChildTab()
                await wait("return to 105",`!${childTabOpen} && ${has("105.00")}`)
            }
            await level(1)
            await snap("totals-"+placement+"-level1")
            await ops([])
            await level(3)
            await click("Print")
            await wait("print",has("Download ▾"))
            await snap("totals-"+placement+"-print")
        }
        await navigate("/skd-summary",has("105.00"))
        await reset()
        console.log("  PASS totals begin/end/none, print and Excel, two local trees, drill from 35 and Back")
    }
    async function legacySettings() {
        // Insert only a missing fixture row as it would have been persisted by an older server.
        // Clear any prior browser-persisted QuickAccess entry so the legacy server fallback is exercised.
        await page.eval(`Object.keys(localStorage).filter(k => k.startsWith("r1.skd-user-settings.v1:")).forEach(k => localStorage.removeItem(k))`)
        seedObsoleteSettings()
        await navigate("/skd-summary",has("op_no$"))
        assert(!await page.eval(has("Unknown DB Error")))
        assert(!await page.eval(has('{"v":')))
        assert(await page.eval(has("Select a published formula in Structure")))
        assert(!await page.eval(has("Grand Total")))
        await snap("legacy-error")
        await open("Structure")
        await tab("Remove unavailable op_no$")
        await check("Resources","Amount",true)
        await save()
        await wait("recovered",has("155.00"))
        await navigate("/skd-summary",has("155.00"))
        await snap("legacy-repaired")
        await reset()
        seedObsoleteSettings("selection")
        await navigate("/skd-summary",has("missing$"))
        await open("Selection & Order")
        await snap("stale-selection")
        await tab("Remove unavailable field missing$")
        await check("Selected columns","Amount",true)
        await save()
        await wait("selection fixed",has("155.00"))
        await navigate("/skd-summary",has("155.00"))
        await reset()
        for (const repair of [true,false]) {
            seedObsoleteSettings("flags")
            await navigate("/skd-summary",has("Invalid detailMode"))
            assert(!await page.eval(has("Unknown DB Error")))
            if (repair) {
                await open("Structure")
                await snap("legacy-flags")
                await check("Detail mode","Records",true)
                await set("Grand total",true)
                await set("Totals placement","end")
                await save()
            } else {
                await reset()
                await click("Generate")
            }
            await wait("legacy flags corrected",has("155.00"))
            await navigate("/skd-summary",has("155.00"))
            assert(!await page.eval(has("Invalid detailMode")))
            await snap(repair?"flags-repaired":"flags-reset")
            if (repair) await reset()
        }
        console.log("  PASS SKAT-05 old invalid flags repaired in Structure and cleared independently via Reset")
        console.log("  PASS invalid legacy resource reported, removed via Structure, saved and reopened")
    }
    async function summaryFilters() {
        await feb()
        await addFilter("amount$","50")
        await save()
        await ops([1,2,3])
        await snap("warehouse-65")
        await open("Structure")
        await check("Grouping levels","Warehouse",false)
        await tab("Filter")
        assert.match(await page.eval(`${control("Filter scope")}.selectedOptions[0].text`),/Unavailable.*Warehouse/)
        await click("Save")
        await wait("scope rejected",has("Unavailable group Warehouse"))
        await snap("missing-scope")
        await set("Filter scope","")
        await save()
        await ops([])
        assert(!await page.eval(has("105.00")))
        await snap("records-empty")
        await open("Filter")
        await set("Use filter condition",false)
        await save()
        await ops([1,2,3,4])
        assert(await page.eval(has("105.00")))
        await snap("disabled-105")
        await open("Structure")
        await check("Grouping levels","Product",false)
        await check("Grouping levels","Warehouse",true)
        await check("Grouping levels","Product",true)
        await tab("Filter")
        await set("Use filter condition",true)
        await set("Filter scope","warehouse$")
        await save()
        await ops([1,2,3])
        await navigate("/skd-summary",has("65.00"))
        await ops([1,2,3])
        await open("Structure")
        await set("Pivot row axis","product$")
        await set("Pivot column axis","operation_date$")
        await tab("Filter")
        assert.match(await page.eval(`${control("Filter scope")}.selectedOptions[0].text`),/Unavailable.*Warehouse/)
        await click("Save")
        await wait("missing on both axes",has("Unavailable group Warehouse"))
        await snap("missing-axis")
        await tab("Structure")
        await set("Pivot column axis","warehouse$")
        await save()
        await navigate("/skd-summary",has("65.00"))
        await snap("axis-restored")
        await open("Structure")
        await set("Pivot row axis","")
        await set("Pivot column axis","")
        await check("Resources","Amount",false)
        assert(!await page.eval(`Array.from(document.getElementsByTagName("fieldset")).some(f=>f.innerText.startsWith("Resources")&&f.innerText.includes("Op No"))`))
        await snap("catalog")
        await save()
        for(const name of ["hidden-resource","hidden-selection"]) {
            if(name==="hidden-selection"){
                await open("Structure")
                await check("Resources","Amount",true)
                await tab("Selection & Order")
                await check("Selected columns","Amount",false)
                await save()
            }
            await navigate("/skd-summary",`${rowTexts}.some(r=>r.startsWith("Grand Total|"))`)
            await ops([1,2,3])
            assert(!await page.eval(has("65.00")))
            assert((await rows()).some(r=>r.startsWith("Grand Total|")&&r.endsWith("|6")))
            await snap(name)
            const sheet=await book(name)
            assert(!sheet.flat().some(c=>c.value==="Amount"||c.value===65))
            for(const target of ["Show details","Open Operations"]) {
                await action('td=>td.innerText.trim()==="6" && td.parentElement.innerText.includes("Grand Total")',target)
                await wait("filtered details",childTabOpen)
                await ops([1,2,3])
                await closeChildTab()
                await wait("restore hidden",`!${childTabOpen}`)
            }
        }
        await reset()
        console.log("  PASS Group 65 -> missing -> Records [] -> disabled 105 -> restored 65, hidden resource & selection 6, same/cross [1,2,3]")
    }
    async function stock() {
        const route="/skd-stock-bt"
        const may=`${rowTexts}.includes("Grand Total|91|18|109|")`
        const start=async () => {
            await navigate(route,`Boolean(${control("Begin")}) && ${rowTexts}.some(r=>r.startsWith("Grand Total|")) && !${button("Generate")}.disabled`)
            await setDateParamsAndGenerate(page,"Begin","2025-05-16T00:00","End","2025-05-19T23:59")
            await wait("May",may)
        }
        const north=`${rowTexts}.includes("Grand Total|71|0|71|")`
        await start()
        await book("all-109")
        await action('td=>td.innerText.trim()==="91"')
        await wait("opening by warehouse",`${childTabOpen} && ${has("North warehouse")} && !${has("109")}`)
        await snap("opening-91")
        assert(!await page.eval(has("109")))
        await closeChildTab()
        await wait("May",`!${childTabOpen} && ${may}`)
        await addFilter("quantity_closing_balance$","50")
        await save()
        await wait("North alone",north)
        await navigate(route,north)
        await snap("closing-71")
        assert(!(await rows()).some(r=>/South|West/.test(r)))
        const only=await book("closing-71")
        assert.deepEqual(only.at(-1).filter(c=>c.type==="n").map(c=>c.value),[71,0,71])
        await action('td=>td.innerText.trim()==="71" && td.previousElementSibling?.innerText.trim()==="0"')
        await wait("carry state",`${childTabOpen} && ${has("North warehouse")} && ${has("Control SKU")}`)
        await snap("north-carry")
        assert(!(await rows()).some(r=>/South|West/.test(r)))
        await closeChildTab()
        await wait("May filtered",`!${childTabOpen} && ${north}`)
        await open("Filter")
        await set("Filter field","quantity_turnover$")
        await set("Filter value","999")
        await save()
        const empty=`!${has("Grand Total")} && !${has("North warehouse")}`
        await wait("zero warehouses",empty)
        await navigate(route,`${empty} && Boolean(${control("Begin")}) && !${button("Generate")}.disabled`)
        await snap("empty-999")
        assert(!(await book("empty-999")).flat().some(c=>c.type==="n"))
        await open("Filter")
        await set("Use filter condition",false)
        await save()
        await wait("May again",may)
        await navigate(route,may)
        await open("Structure")
        await check("Resources","Opening",false)
        await check("Resources","Closing",false)
        await save()
        await wait("single resource",`${rowTexts}.includes("Grand Total|18|")`)
        await snap("turnover-18")
        const one=await book("turnover-18")
        assert.deepEqual(one.at(-1).filter(c=>c.type==="n").map(c=>c.value),[18])
        await open("Structure")
        await check("Resources","Opening",true)
        await check("Resources","Closing",true)
        await set("Pivot row axis","warehouse$")
        await set("Pivot column axis","product$")
        await tab("Selection & Order")
        if(!await page.eval(`Boolean(${control("Order field")})`)) await click("Add sort field")
        await set("Order field","warehouse$")
        await set("Sort direction","desc")
        await save()
        await wait("balance grid",has("Control SKU"))
        await navigate(route,has("Control SKU"))
        await snap("balance-grid")
        const grid=await book("balance-grid")
        assert.deepEqual(grid.map(r=>r[0].value).filter(name=>/West|South|North/.test(name)),["West cold storage","South warehouse","North warehouse"])
        assert.deepEqual(grid.at(-1).filter(c=>c.type==="n").map(c=>c.value),[91,18,109,91,18,109])
        await action('td=>td.innerText.trim()==="18" && td.parentElement.innerText.includes("West")',"Open Movements")
        await wait("West intersection",`${childTabOpen} && ${has("12:45:00")}`)
        await snap("balance-grid-moves")
        assert.deepEqual((await rows()).filter(r=>r.startsWith("2025-")).map(r=>Number(r.split("|").at(-1))).sort((a,b)=>a-b),[-6,24])
        await closeChildTab()
        await wait("matrix restored",`!${childTabOpen} && ${has("Control SKU")}`)
        await reset()
        console.log("  PASS restored May, North 71/0/71 only, empty >999, turnover only 18, W x P desc, West [24,-6]")
        await start()
        await setDateParamsAndGenerate(page,"Begin","2025-05-17T12:00","End","2025-05-17T13:00")
        await wait("midday",has("-6"))
        await switchVariantAndGenerate(page,"Daily")
        const interval=`${rowTexts}.some(r=>r.includes("|West cold storage|Control SKU|24|-6|18"))`
        await wait("Daily West",interval)
        await snap("interval")
        for(const [value,name] of [["24","opening"],["-6","turnover"],["18","closing"]]){
            await action(`td=>td.innerText.trim()==="${value}" && td.parentElement.innerText.includes("West cold storage")`)
            const ready = `${childTabOpen} && ${has("West cold storage")}`
            await wait("role "+name,ready)
            const hours=()=>boundaries("2025-05-17 12:00:00","2025-05-17 13:00:00")
            await hours()
            await regenerate(ready)
            await hours()
            await snap("interval-"+name)
            const actual=await rows()
            assert(!actual.some(r=>r.includes("11:45")))
            if(name==="opening"){
                assert(!actual.some(r=>r.includes("-6")))
                const requests='performance.getEntriesByType("resource").filter(r=>r.name.includes("skd_report")).length'
                const count=await page.eval(requests)
                await page.eval(`Array.from(document.querySelectorAll("td")).find(td=>
                    td.offsetParent!==null && td.innerText.trim()==="24" && td.parentElement.innerText.includes("West cold storage"))
                    .dispatchEvent(new MouseEvent("dblclick",{bubbles:true,cancelable:true}))`)
                await page.eval("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))")
                assert(!await page.eval('!![...document.querySelectorAll(\'[data-testid="skd-action-picker"]\')].find(el=>el.getClientRects().length>0)'))
                assert.equal(await page.eval(requests),count)
                assert.deepEqual(await rows(),actual)
            }
            if(name==="closing") assert(actual.some(r=>r.includes("|24|-6|18")))
            if(name==="turnover") assert.equal(actual.filter(r=>r.includes("West")&&r.includes("-6")).length,1)
            await closeChildTab()
            await wait("West again",`!${childTabOpen} && ${interval}`)
            await boundaries("2025-05-17T12:00","2025-05-17T13:00",false)
        }
        await action('td=>td.innerText.trim()==="-6" && td.parentElement.innerText.includes("West")',"Open Movements")
        await wait("one movement",`${childTabOpen} && ${has("12:45:00")}`)
        assert.deepEqual((await rows()).filter(r=>r.startsWith("2025-")),["2025-05-17 12:45:00|West cold storage|Control SKU|0|6|-6"])
        await snap("interval-movement")
        await closeChildTab()
        await wait("Daily again",`!${childTabOpen} && ${interval}`)
        console.log("  PASS Daily 12–13 opening 24, movement 12:45 -6, closing 18, four child tabs closed")
    }
    async function summaryKeys(){
        await feb()
        for(const placement of ["begin","none","end"]){
            await open("Structure")
            if(placement==="begin"){
                await check("Grouping levels","Warehouse",false)
                await check("Grouping levels","Product",false)
                await check("Grouping levels","Amount",true)
                await check("Resources","Amount",false)
            }
            await set("Totals placement",placement)
            await save()
            await wait("four keys",nodes+".length===4")
            const name="keys-"+placement
            await snap(name)
            const sheet=await book(name)
            await showLevel(1)
            await snap(name+"-level1")
            const labels=(await rows()).filter(r=>r.split("|").some(x=>/^(15|20|30|40)(\.00)?$/.test(x)))
            assert.equal(labels.length,4,labels.join(";"))
            for(const [i,key] of [15,20,30,40].entries()){
                const row=labels[i].split("|")
                assert(row.some(x=>Number(x)===key))
                assert.equal(row.includes(String(i+1)),placement!=="none")
                assert(sheet.some(r=>r.some(c=>c.type==="n"&&c.value===key)))
            }
            await showLevel(2)
            await ops([1,2,3,4])
            await click("Print")
            await wait("print",has("Download ▾"))
            await snap(name+"-print")
            await navigate("/skd-summary",nodes+".length===4")
        }
        await reset()
        console.log("  PASS amount as key only 15,20,30,40, begin/none/end, Print, books")
    }
    async function customRatio(){
        const choose=async (place,grand=true,mixed=false)=>{
            await open("Structure")
            await check("Resources","Ratio",true)
            for(const f of ["Quantity","Amount"])await check("Resources",f,mixed)
            await set("Totals placement",place)
            await set("Grand total",grand)
            await save()
        }
        const verify=async (name,place,grand=true,mixed=false)=>{
            const sheet=await book(name)
            const numbers=sheet.flat().filter(c=>c.type==="n")
            const ratio=n=>numbers.filter(c=>Math.abs(c.value-n)<1e-10 && /0\.00$/.test(c.format))
            assert.equal(ratio(65/6).length,place==="none"?0:1)
            assert.equal(ratio(105/10).length,grand?1:0)
            if(mixed)for(const n of [65,105])assert.equal(ratio(n).length,1)
            if(name!=="ratio-default"){
                const footer=sheet.filter(row=>row[0]?.value==="CUSTOM FOOT")
                const total=sheet.filter(row=>row[0]?.value==="CUSTOM GRAND")
                const values=lines=>lines.map(row=>row.at(-1)).map(c=>{
                    assert.equal(c.type,"n")
                    assert.match(c.format,/0\.00$/)
                    return c.value.toFixed(2)
                })
                assert.deepEqual(values(footer),place==="end"?["10.83","10.00"]:[])
                assert.deepEqual(values(total),grand?["10.50"]:[])
            }
            await level(1)
            const visible=(await rows()).flatMap(r=>r.split("|"))
            for(const v of ["10.83","10.00"])assert.equal(visible.filter(t=>t===v).length,place==="none"?0:1,name+" "+v)
            assert.equal(visible.filter(t=>t==="10.50").length,grand?1:0)
            if(name!=="ratio-default"){
                assert.equal(visible.includes("CUSTOM FOOT"),place==="end")
                assert.equal(visible.includes("CUSTOM GRAND"),grand)
            }
            await snap(name)
        }
        await feb()
        await switchVariantAndGenerate(page,"CustomLayout")
        await wait("custom end",has("CUSTOM FOOT"))
        await choose("end")
        await verify("ratio-end","end")
        const collapsed=await rows()
        for(const [value,ids] of [["10.83",[1,2,3]],["10.00",[4]],["10.50",[1,2,3,4]]]){
            await action(`td=>td.innerText.trim()==="${value}"`,"Open Operations")
            await wait("ratio drill",childTabOpen)
            await ops(ids)
            await closeChildTab()
            await wait("ratio restored",`!${childTabOpen} && ${has("10.50")}`)
            assert.deepEqual(await rows(),collapsed)
        }
        await click("Print")
        await wait("ratio print",has("Download ▾"))
        await page.eval(`${buttons}.filter(b=>b.getAttribute("aria-label")==="Show level 1").at(-1).click()`)
        await wait("collapsed Print",`!${has("11.67")} && ${has("10.83")} && ${has("10.00")} && ${has("10.50")}`)
        await snap("ratio-print")
        await feb()
        await switchVariantAndGenerate(page,"CustomLayout")
        await wait("ratio persisted",has("10.50"))
        await choose("begin")
        await verify("ratio-begin","begin")
        await choose("none")
        await verify("ratio-none","none")
        await choose("end",false)
        await verify("ratio-no-grand","end",false)
        await choose("end",true,true)
        await verify("ratio-mixed","end",true,true)
        await reset()
        await feb()
        await choose("end")
        await verify("ratio-default","end")
        await reset()
        console.log("  PASS SKAT-01 Ratio 65/6, 40/4 and 105/10, level 1, operations, Back, Print, beginning/end, None, no grand, mixed and auto XLSX")
    }
    async function customHead(){
        await feb()
        await switchVariantAndGenerate(page,"CustomLayout")
        await wait("custom",has("CUSTOM FOOT"))
        await open("Structure")
        await set("Totals placement","begin")
        await save()
        await wait("custom beginning",`${has("NAMED HEAD")} && ${has("65.00")} && !${has("CUSTOM FOOT")}`)
        await snap("head")
        const sheet=await book("head")
        assert.equal(sheet.flat().filter(c=>c.value===65).length,1)
        await level(1)
        const heads=await rows()
        assert(heads.some(r=>r.includes("6|CUSTOM|65.00"))&&heads.some(r=>r.includes("4|CUSTOM|40.00")))
        await snap("head-level1")
        for(const [amount,ids] of [[65,[1,2,3]],[40,[4]]]){
            await action(`td=>td.innerText.trim()==="${amount}.00"`,"Open Operations")
            await wait("drill "+amount,childTabOpen)
            await ops(ids)
            await snap("head-drill-"+amount)
            await closeChildTab()
            await wait("restore upper subtotal",`!${childTabOpen} && ${has("105.00")}`)
            assert.deepEqual(await rows(),heads)
        }
        await level(3)
        await click("Print")
        await wait("print",has("Download ▾"))
        await snap("head-print")
        await feb()
        await switchVariantAndGenerate(page,"CustomLayout")
        await wait("custom persisted",has("65.00"))
        await open("Structure")
        await set("Totals placement","none")
        await save()
        assert(!await page.eval(has("65.00")))
        assert(await page.eval(has("105.00")))
        await snap("head-none")
        await open("Structure")
        await set("Totals placement","begin")
        await set("Grand total",false)
        await check("Resources","Amount",false)
        await save()
        assert(!await page.eval(has("105.00")))
        assert(!await page.eval(has("65.00")))
        assert(!await page.eval(has("CUSTOM GRAND")))
        await snap("head-hidden")
        await open("Structure")
        await set("Totals placement","end")
        await set("Grand total",true)
        await check("Resources","Amount",true)
        await save()
        await wait("custom end",has("CUSTOM FOOT"))
        const restored=await book("head-restored")
        assert.equal(restored.flat().find(c=>c.value===35).cell,"J6")
        await action('td=>td.innerText.trim()==="35.00"',"Open Operations")
        await wait("two operations",childTabOpen)
        await ops([1,2])
        await closeChildTab()
        await wait("return to foot",`!${childTabOpen} && ${has("CUSTOM FOOT")}`)
        await reset()
        await feb()
        await switchVariantAndGenerate(page,"ThreeLevel")
        await wait("third level",nodes+'.some(b=>b.dataset.level==="3")')
        await snap("three")
        await book("three")
        await showLevel(3)
        await ops([])
        await snap("three-level3")
        await showLevel(4)
        await ops([1,2,3,4])
        console.log("  PASS NamedHead + 6/65, 4/40, Back, Print, hidden, None, end J6, date tree")
    }
    const stockRoute="/skd-stock-bt"
    const startStock=async(begin,end)=>{
        await navigate(stockRoute,`Boolean(${control("Begin")}) && ${has("Grand Total")} && !${button("Generate")}.disabled`)
        await setDateParamsAndGenerate(page,"Begin",begin,"End",end)
        await wait("new period",`!${button("Generate")}.disabled && !${has("Settings changed")}`)
    }
    const showLevel=async n=>{
        await page.eval(`${buttons}.find(b=>b.getAttribute("aria-label")==="Show level ${n}").click()`)
        await page.eval("new Promise(done=>requestAnimationFrame(()=>done(true)))")
    }
    const regenerate=async ready=>{
        const count='performance.getEntriesByType("resource").filter(r=>r.name.includes("skd_report")).length'
        const n=await page.eval(count)
        await click("Generate")
        await wait("drill regenerated",`${count}>${n} && !${button("Generate")}.disabled && ${ready}`)
    }
    // The value attribute may be populated while the displayed property is empty.
    const boundaries=async (begin,end,inherited=true)=>{
        for(const [field,value] of [["Begin",begin],["End",end]]){
            const actual=await page.eval(`(e=>[e.value,e.readOnly,e.clientWidth>0&&e.scrollWidth<=e.clientWidth+1])(${control(field)})`)
            assert.equal(actual[0],value,field)
            assert.equal(actual[1],inherited)
            if(inherited)assert(actual[2],field+" clipped")
        }
    }
    const january=()=>boundaries("2025-01-06T00:00","2025-01-10T23:59",false)
    const dayBounds=day=>boundaries("2025-01-"+day+" 00:00:00","2025-01-"+day+" 23:59:59.999999")
    async function dailyPeriods(){
        await startStock("2025-01-06T00:00","2025-01-10T23:59")
        await wait("January",has("91"))
        await switchVariantAndGenerate(page,"Daily")
        const whole=`${rowTexts}.includes("2025-01-08|||92|0|92|") && ${has("2025-01-10")}`
        await wait("full January",whole)
        await snap("jan-all")
        await page.eval(nodes+"[2].click()")
        const before=await rows()
        for(const [column,role] of [[4,"opening"],[6,"closing"]]){
            await action(`td=>td.dataset.col==="${column}" && td.innerText.trim()==="0" && td.parentElement.innerText.includes("South") && td.parentElement.innerText.includes("2025-01-07")`)
            await wait("South carry",`${childTabOpen} && ${has("no movements")} && !${has("North warehouse")}`)
            assert.equal((await rows()).filter(r=>r.includes("South warehouse")).length,1)
            await dayBounds("07")
            await regenerate(has("no movements"))
            await dayBounds("07")
            await snap("south-"+role)
            await book("south-"+role)
            await closeChildTab()
            await wait("restore South",`!${childTabOpen} && ${whole}`)
            await january()
            assert.deepEqual(await rows(),before)
        }
        await addFilter("quantity_turnover$","0","period$")
        await set("Comparison operator","lt")
        await save()
        const negative=`${has("2025-01-07")} && ${has("2025-01-09")} && !${has("2025-01-08")} && ${has("-9")}`
        await wait("two negative days",negative)
        await switchVariantAndGenerate(page,"Default")
        await wait("other variant",`!${has("2025-01-09")} && ${has("Grand Total")}`)
        await switchVariantAndGenerate(page,"Daily")
        await wait("saved Daily",negative)
        await snap("negative")
        await book("negative")
        const filtered=await rows()
        for(const [amount,expected] of [[-8,["07"]],[-1,["09"]],[-9,["07","09"]]]){
            for(const cross of [false,true]){
                const name="days"+amount+(cross?"-movements":"-states")
                await action(`td=>td.dataset.col==="5" && td.innerText.trim()==="${amount}"`,cross?"Open Movements":"Show details")
                const ready=`${childTabOpen} && ${has("Grand Total")} && ${has(cross?"09:00:00":"North warehouse")}`
                await wait(name,ready)
                const checkDays=async()=>{
                    if (expected.length===1) {
                        await dayBounds(expected[0])
                        const badge=await fixedBadgeText()
                        assert.deepEqual(badge.match(/2025-01-\d\d/g),["2025-01-"+expected[0]])
                    }
                    const lines=(await rows()).filter(r=>r.includes("Control SKU"))
                    if(cross) assert.deepEqual(lines,expected.map(d=>"2025-01-"+d+" 09:00:00|North warehouse|Control SKU|0|"+(d==="07"?"8|-8":"1|-1")))
                    else {
                        assert.deepEqual(lines.filter(r=>r.includes("North")).map(r=>r.split("|")[0]),expected.map(d=>"2025-01-"+d))
                        assert(!lines.some(r=>r.includes("2025-01-08")))
                    }
                }
                await checkDays()
                await regenerate(ready)
                await checkDays()
                await snap(name)
                await book(name)
                await closeChildTab()
                await wait("Back "+name,`!${childTabOpen} && ${negative}`)
                await january()
                assert.deepEqual(await rows(),filtered)
            }
        }
        await action('td=>td.innerText.trim()==="-9"',"Drill down by warehouse")
        const byWarehouse=`${childTabOpen} && ${rowTexts}.includes("Warehouse|Opening|Turnover|Closing|Status") && ${has("71")} && ${has("20")}`
        await wait("warehouse split",byWarehouse)
        const split=await rows()
        assert(split.some(r=>r.includes("North warehouse|100|-9|71")))
        assert(split.some(r=>r.includes("South warehouse|0||20")))
        await book("skips-warehouses")
        for(const [wh,closing] of [["North",71],["South",20]]){
            await action(`td=>td.innerText.trim()==="${closing}" && td.parentElement.innerText.includes("${wh}")`)
            const gap=`${childTabOpen} && ${has("Control SKU")} && ${has("2025-01-09")}`
            await wait("closing "+wh,gap)
            const checkClosing=async()=>{
                const badge=await fixedBadgeText()
                assert.match(badge,/2025-01-07, 2025-01-09/)
                assert(!/Closing =|Grouped condition|2025-01-08/.test(badge))
                const detail=(await rows()).filter(r=>r.includes("Control SKU"))
                assert.deepEqual(detail.map(r=>r.split("|").slice(0,6)),(wh==="North"
                    ? [["07","100","-8","92"],["09","72","-1","71"]]
                    : [["07","0","","0"],["09","20","","20"]])
                    .map(([day,...rest])=>["2025-01-"+day,wh+" warehouse","Control SKU",...rest]))
            }
            await checkClosing()
            await regenerate(gap)
            await checkClosing()
            await book("skips-"+wh)
            await snap("skips-"+wh)
            await closeChildTab()
            await wait("warehouses restored",byWarehouse)
            assert.deepEqual(await rows(),split)
        }
        await closeChildTab()
        await wait("negative days restored",`!${childTabOpen} && ${negative}`)
        await january()
        assert.deepEqual(await rows(),filtered)
        await reset()
        console.log("  PASS SKAT-02/04 exact day bounds, 07 and 09 only, North 100/-9/71 and South 0/blank/20 before and after Generate, two Back")
        console.log("  PASS South opening/closing + restored tree, saved Daily, 07,09,total both routes, Generate and Back")
    }
    async function detailModes(){
        await startStock("2025-05-16T00:00","2025-05-19T23:59")
        const may=`${has("109")} && ${has("West cold storage")} && !${button("Generate")}.disabled`
        await wait("May 109",may)
        const mode=async name=>{
            await open("Structure")
            assert.equal(await page.eval(`Array.from(document.querySelectorAll("label")).find(l=>l.offsetParent&&l.querySelector('input[type="radio"]:checked'))?.innerText.trim()`),name)
        }
        const verify=async (name,details)=>{
            const lines=await rows()
            assert.equal(lines.filter(r=>r.includes("Control SKU")).length,details)
            assert(lines.some(r=>r.startsWith("Grand Total")&&r.includes("|91|18|109")))
            await snap(name)
            const sheet=await book(name)
            assert.equal(sheet.length,details+5)
            assert.deepEqual(sheet.at(-1).filter(c=>c.type==="n").map(c=>c.value),[91,18,109])
        }
        await verify("mode-default",0)
        await mode("Aggregated")
        await snap("mode-initial")
        await check("Detail mode","Records",true)
        await save()
        await verify("mode-direct",9)
        await navigate(stockRoute,may)
        await mode("Records")
        await check("Detail mode","Aggregated",true)
        await check("Detail mode","Records",true)
        await save()
        await verify("mode-toggled",9)
        await mode("Records")
        await check("Grouping levels","Warehouse",false)
        await check("Grouping levels","Product",true)
        await save()
        await navigate(stockRoute,may)
        await mode("Records")
        await click("Cancel")
        await snap("mode-product")
        const product=await book("mode-product")
        assert.equal(product.length,12)
        await reset()
        await setDateParamsAndGenerate(page,"Begin","2025-05-16T00:00","End","2025-05-19T23:59")
        await wait("aggregated again",`!${has("Settings changed")} && ${may}`)
        await mode("Aggregated")
        await click("Cancel")
        await verify("mode-reset",0)
        await reset()
        console.log("  PASS SKAT-03 Warehouse initial and reset 5 rows. Direct Records and toggled 14 rows, changed Product 12, reopen and XLSX")
    }
    async function orderedBalance(){
        await startStock("2025-05-16T00:00","2025-05-19T23:59")
        const may=`${has("109")} && ${has("West cold storage")} && !${button("Generate")}.disabled`
        await wait("May 109",may)
        for(const [axis,row,col] of [["group","",""],["rows","warehouse$","product$"],["columns","product$","warehouse$"]]){
            for(const [sort,expected] of [["closing",["West","South","North"]],["turnover",["West","North","South"]]]){
                await open("Structure")
                const choices=await page.eval(`Array.from(${control("Pivot row axis")}.options,o=>o.value).filter(Boolean)`)
                assert.deepEqual(choices.sort(),["period$","product$","warehouse$"])
                await set("Pivot row axis",row)
                await set("Pivot column axis",col)
                await tab("Selection & Order")
                while(await page.eval(`Boolean(${control("Order field")})`))await click("Remove")
                await click("Add sort field")
                await set("Order field",sort==="closing"?"quantity_closing_balance$":"quantity_turnover$")
                if(sort==="turnover"){
                    await set("Sort direction","desc")
                    await click("Add sort field")
                    await set("Order field","warehouse$")
                    await set("Sort direction","asc")
                }
                await save()
                await wait(axis+sort,may)
                await navigate(stockRoute,may)
                const names=values=>values.filter(v=>/^(West|South|North) /.test(v)).map(v=>v.split(" ")[0])
                assert.deepEqual(names((await rows()).flatMap(r=>r.split("|"))),expected)
                await snap("order-"+axis+"-"+sort)
                const sheet=await book("order-"+axis+"-"+sort)
                assert.deepEqual(names(sheet.flat().map(c=>c.value)),expected)
            }
        }
        await open("Structure")
        await set("Pivot row axis","")
        await set("Pivot column axis","")
        await check("Grouping levels","Warehouse",false)
        await page.eval(`Array.from(document.querySelectorAll("label")).find(l=>l.offsetParent&&l.innerText.trim()==="Records").querySelector("input").click()`)
        await save()
        await navigate(stockRoute,may)
        assert.equal(await page.eval(nodes+".length"),0)
        await snap("records")
        await book("records")
        await open("Structure")
        assert(!await page.eval(`${control("Pivot row axis")}.value`))
        await snap("records-form")
        await click("Cancel")
        await reset()
        await click("Generate")
        await wait("reset groups",nodes+".length>0 || "+has("North warehouse"))
        console.log("  PASS six balance orders, matrix transpose, persistence, Excel, records, Reset")
    }

    const periodReady=`Boolean(${control("Begin")}) && ${has("Grand Total")} && !${button("Generate")}.disabled`
    const amountRow=expected=>`${rowTexts}.some(r=>r.startsWith("Grand Total|") && r.includes("|${expected.join("|")}|"))`
    const bothRequired=async required=>{
        for(const label of ["Begin","End"]){
            await wait("input "+label,`Boolean(${control(label)})`)
            const [type,mandatory,star]=await page.eval(`(e=>[e.type,e.required,e.parentElement.innerText.includes("*")])(${control(label)})`)
            assert.deepEqual([type,mandatory,star],["datetime-local",label===required,label===required],label)
        }
    }
    const saveBook=async(name,expected)=>{
        const total=(await book(name)).find(row=>row.some(c=>c.value==="Grand Total"))
        assert(total,name)
        assert.deepEqual(total.filter(c=>c.type==="n").map(c=>c.value),expected,name)
    }
    const printTotals=async(name,expected)=>{
        await click("Print")
        await wait("print preview",has("Download ▾"))
        await wait(name,amountRow(expected))
        await snap(name+"-print")
    }
    async function reportPeriods(){
        const start="2025-01-07T00:00", end="2025-01-07T23:59"
        const daily=async()=>{
            await navigate(stockRoute,periodReady)
            await switchVariantAndGenerate(page,"Daily")
            await wait("saved daily",periodReady)
        }
        await daily()
        for(const [name,lo,hi,expected,entries,ledger] of [
            ["period-closed",start,end,[100,-8,92],[-8]],
            ["period-to","",end,[0,92,92],[-8,100]],
            ["period-from",start,"",[100,9,109],[-20,-8,-6,-1,20,24]],
            ["period-open","","",[0,109,109],[-20,-8,-6,-1,20,24,100]],
            ["ledger",start,end,[480,240,720],[-60,300],true],
        ]){
            if(ledger)await navigate("/skd-ledger",periodReady)
            const ready=amountRow(expected)
            await bothRequired()
            await set("Begin",lo)
            await set("End",hi)
            await regenerate(ready)
            await open("Parameters")
            await bothRequired()
            await boundaries(lo,hi,false)
            await snap(name+"-form")
            await save()
            if(ledger)await navigate("/skd-ledger",ready)
            else await daily()
            await wait(name,ready)
            await boundaries(lo,hi,false)
            const before=await rows()
            await snap(name)
            await saveBook(name,expected)
            await action(`td=>td.dataset.col==="${ledger?4:5}" && td.parentElement.innerText.includes("Grand Total")`,"Open Movements")
            const child=`${childTabOpen} && ${has("09:00:00")}`
            await wait(name+" movements",child)
            const checkEntries=async()=>{
                const signed=(await rows()).filter(r=>/^2025-.* \d\d:\d\d:\d\d/.test(r))
                    .map(r=>Number(r.split("|").filter(Boolean).at(-1))).sort((a,b)=>a-b)
                assert.deepEqual(signed,entries,name)
            }
            await checkEntries()
            await regenerate(child)
            await checkEntries()
            await snap(name+"-movements")
            await book(name+"-movements")
            await closeChildTab()
            await wait(name+" Back",`!${childTabOpen} && ${ready}`)
            await boundaries(lo,hi,false)
            assert.deepEqual(await rows(),before)
            if(name==="period-open")await reset()
            if(ledger){
                await reset()
                await navigate("/skd-ledger",periodReady)
                await setDateParamsAndGenerate(page,"Begin",start,"End",end)
                await wait(name,ready)
                await printTotals(name,expected)
            }
            console.log("  PASS SKAU-02",name,expected,entries,"Save, reopen, Movements, Generate, Back, Excel")
        }
        for(const key of ["Begin","End"]){
            const route="/skd-require-"+key.toLowerCase()
            const day=amountRow([100,-8,92])
            await navigate(route,day)
            await bothRequired(key)
            await open("Parameters")
            await bothRequired(key)
            await set("End",end)
            await save()
            await wait(key,day)
            await open("Parameters")
            await set(key,"")
            await click("Save")
            await wait(key+" rejected",has(key+" is required"))
            await snap("required-"+key+"-save")
            await click("Cancel")
            await set(key,"")
            await click("Generate")
            await wait(key+" refused on Generate",has(key+" is required"))
            await snap("required-"+key+"-generate")
            await navigate(route,day)
            await boundaries(start,end,false)
            await reset()
        }
        await daily()
        await open("Parameters")
        await set("Begin",start)
        await set("End",end)
        await save()
        await open("Parameters")
        await set("Begin","2025-01-08T00:00")
        await click("Save")
        await wait("reversed period",has("must not be later"))
        await snap("reversed-save")
        await click("Cancel")
        await daily()
        await wait("working day preserved",amountRow([100,-8,92]))
        await boundaries(start,end,false)
        await reset()
        console.log("  PASS SKAU-02 required sides rejected in Parameters and quick toolbar. Reversed range refused. Day persists")
    }
    async function recordPeriods(){
        await startStock("2025-01-06T00:00","2025-01-10T23:59")
        await switchVariantAndGenerate(page,"Daily")
        await wait("unfiltered days",amountRow([0,91,91]))
        const turnoverIs=value=>`${rowTexts}.some(r=>r.startsWith("Grand Total|") && r.split("|")[4]==="${value}")`
        for(const [op,day,posted] of [
            ["eq","07",[-8]],["ne","07",[-20,-1,20,100]],["lt","07",[100]],
            ["gt","07",[-20,-1,20]],["ge","07",[-20,-8,-1,20]],["ne","08",[-8,-1,100]],
            ["lt","08",[-8,100]],["le","07",[-8,100]],
        ]){
            const name="records-"+op+day
            const sum=posted.reduce((a,b)=>a+b,0)
            if(op==="eq")await addFilter("period$","2025-01-"+day,"")
            else await open("Filter")
            await set("Filter value","2025-01-"+day)
            await set("Comparison operator",op)
            await snap(name+"-form")
            await save()
            await wait(name,turnoverIs(sum))
            if(op==="le"||op==="eq"){
                await navigate(stockRoute,periodReady)
                await switchVariantAndGenerate(page,"Daily")
                await wait("reopened "+name,turnoverIs(sum))
            }
            await january()
            const before=await rows()
            if(op==="eq")assert(before.every(r=>!r.startsWith("2025-")||r.startsWith("2025-01-07")))
            if(op==="ne")assert(!before.some(r=>r.startsWith("2025-01-"+day)))
            const entries=before.filter(r=>r.includes("Control SKU")).map(r=>r.split("|")[4])
                .filter(Boolean).map(Number).sort((a,b)=>a-b)
            assert.deepEqual(entries,posted,name)
            await snap(name)
            const exported=await book(name)
            assert.equal(exported.find(r=>r[0]?.value==="Grand Total").find(c=>/^E\d+$/.test(c.cell)).value,sum)
            const movements=exported.filter(r=>r.some(c=>c.value==="Control SKU"))
                .map(r=>r.find(c=>/^E\d+$/.test(c.cell))).filter(c=>c?.type==="n").map(c=>c.value).sort((a,b)=>a-b)
            assert.deepEqual(movements,posted,name)
            for(const cross of [false,true]){
                const suffix=cross?"-movements":"-states"
                await action('td=>td.dataset.col==="5" && td.parentElement.innerText.includes("Grand Total")',
                    cross?"Open Movements":"Show details")
                const ready=`${childTabOpen} && ${has("Grand Total")} && ${has(cross?"09:00:00":"North warehouse")}`
                await wait(name+suffix,ready)
                const child=await rows()
                await regenerate(ready)
                assert.deepEqual(await rows(),child)
                if(cross)assert.deepEqual(child.filter(r=>r.includes("Control SKU"))
                    .map(r=>Number(r.split("|").at(-1))).sort((a,b)=>a-b),posted)
                await snap(name+suffix)
                const exportedChild=await book(name+suffix)
                const numbers=exportedChild.find(r=>r[0]?.value==="Grand Total").filter(c=>c.type==="n")
                assert.equal(numbers.at(cross?-1:1)?.value,sum)
                await closeChildTab()
                await wait(name+" restored",`!${childTabOpen} && ${turnoverIs(sum)}`)
                await january()
                assert.deepEqual(await rows(),before)
            }
            console.log("  PASS SKAU-01",name,sum,posted,"saved, details + Movements, Generate, Back, XLSX")
        }
        await printTotals("records-le07",[92])
        await navigate(stockRoute,periodReady)
        await switchVariantAndGenerate(page,"Daily")
        await wait("saved period",turnoverIs(92))
        await reset()
    }
    try {
        if(periodsOnly){
            await checkCalendarUI(page,{rows,click,closeActiveTab,childTabOpen,snap,book,action,wait,has,button,control,set,open,
                save,navigate,addFilter,startStock,regenerate,switchVariantAndGenerate,profile,amountRow,periodReady})
            if(process.argv.includes("--calendar"))return
            await reportPeriods()
            await recordPeriods()
            return
        }
        await customRatio()
        await dailyPeriods()
        await detailModes()
        await orderedBalance()
        await summaryKeys()
        await customHead()
        await legacySettings()
        await layout()
        await summaryFilters()
        await stock()
    } catch (error) {
        await snap("settings-diagnostic")
        console.error("Visible report rows",await rows())
        throw error
    }
}
