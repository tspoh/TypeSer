import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {loadSkdStand,runSkdSql} from "./skd-stand.mjs"
import {readLocalDevSettings} from "../../tooling/local-settings.ts"

// Explicit opt-in only. Runs the actual source writer on the disposable SKD fixture.
export async function exerciseDesigner(mode, api) {
    const {browser,clickButton,screenshot,DBA_VITE_ORIGIN,APP_ORIGIN,rowTexts}=api
    const target=loadSkdStand(), settings=readLocalDevSettings()
    assert(settings.TYPESER_DATABASE_URL==="jdbc:postgresql://"+target.host+":"+target.port+"/"+target.database,"Wrong profile")
    assert(settings.TYPESER_DATABASE_USER===target.user,"Wrong owner")
    const version = () => Number(runSkdSql("select pg_version from a_runtime_publication where current_schema()='skd_test' and current_database()='typeser_skd' and inet_server_port()=19432 and exists (select 1 from a_auth_user where email='1@localhost' and dba)", {schema:"skd_test"}))
    const start = version()
    assert(start>0)
    const session = await browser.newPage("authoring")
    const page = session.page
    const button = text=>clickButton(page,text)
    const ready = text=>page.waitFor(text, `Array.from(document.getElementsByTagName("button")).some(b=>b.innerText.trim()===${JSON.stringify(text)} && b.offsetParent && !b.disabled)`)
    const update = async (label,value,index=0) => {
        const expr=`Array.from(document.getElementsByTagName('*')).filter(e=>e.getAttribute('aria-label')===${JSON.stringify(label)} && e.offsetParent)[${index}]`
        await page.waitFor(label, `!!(${expr})`)
        await page.eval(`(()=>{
            const el=${expr};
            Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,${JSON.stringify(value)});
            el.dispatchEvent(new Event("input",{bubbles:true}));
            el.dispatchEvent(new Event("change",{bubbles:true}));
            if(el.getAttribute("aria-label")==="Add grouping"){
                const fields=Array.from(document.getElementsByTagName("input")).find(i=>i.getAttribute("aria-label")==="Variant group fields")
                if(!fields.value.split(", ").includes(${JSON.stringify(value)}))throw Error("Missing group")
            }else if(el.value!==${JSON.stringify(value)})throw Error("Input rejected "+el.value)
        })()`)
    }
    const toolbar = async title => {
        const hit=await page.eval(`(()=>{
            const btns=Array.from(document.getElementsByTagName('button')).filter(b=>b.offsetParent)
            const found=btns.find(b=>[b.title,b.getAttribute("aria-label"),b.innerText.trim()].includes(${JSON.stringify(title)}))
            if(!found || found.disabled)return btns.slice(0,20).map(b=>[b.title,b.getAttribute("aria-label"),b.innerText.trim()])
            found.click()
            return true
        })()`)
        assert.equal(hit,true,"Missing toolbar command "+title+" "+JSON.stringify(hit))
    }
    const sourceForReview = ()=>JSON.parse(readFileSync(new URL("./fixture-app/reports/skd_review_report.skd.json",import.meta.url),"utf8"))
    const open = async code => {
        await page.send("Page.navigate",{url:DBA_VITE_ORIGIN+"/?token=1&mode=md&md="+encodeURIComponent("configuration>md_report>"+code)})
        await ready("Edit SKD Schema")
        await button("Edit SKD Schema")
        await ready("Describe")
        if(code==="skd_review_report" && !sourceForReview().queryText)return
        await page.waitFor("fields loaded", `document.body.innerText.includes("OK (pg_version=")`)
    }
    const save = async () => {
        await button("OK")
        await page.waitFor("accept designer",`!Array.from(document.getElementsByTagName("button")).some(b=>b.innerText==="Describe" && b.offsetParent)`,4000)
        await saveSources()
    }
    const saveSources = async () => {
        await toolbar("Save to TS")
        const ok=await page.waitFor("Save to TS",`document.body.innerText.match(/Save to TS (completed|failed)/)?.[1]`)
        if(ok!=="completed")throw Error(await page.eval("document.body.innerText.slice(-650)"))
        await button("OK")
        await page.waitFor("reload",`!document.body.innerText.includes('Save to TS completed')`)
        assert.equal(version(),start)
    }
    try {
        const code = ["design","cancel","reopen","review"].includes(mode)?"skd_review_report":mode.includes("balance") ? "skd_stock_bt_report" : "skd_summary_report"
        const source=()=>JSON.parse(readFileSync(new URL("./fixture-app/reports/"+code+".skd.json",import.meta.url),"utf8"))
        const original=source()
        await open(code)
        if(mode.startsWith("balance-")) {
            const close="quantity_closing_balance$"
            await button("Resources")
            if (mode.startsWith("balance-view")) {
                assert(await page.eval(`Array.from(document.querySelectorAll('input[aria-label="Resource expression"]'))
                    .some(input=>input.value.includes("quantity_closing_balance$") && input.clientWidth>0 && input.scrollWidth<=input.clientWidth+1)`),
                    "The complete Closing formula must be visible")
                await screenshot(page,mode+"-editor")
                await button("Cancel")
                await page.send("Page.navigate",{url:APP_ORIGIN+"/skd-stock-bt?token=1"})
                await ready("Generate")
                await page.waitFor("first document",`${rowTexts}.some(r=>r.startsWith("Grand Total"))`)
                await api.setDateParamsAndGenerate(page,"Begin","2025-05-16T00:00","End","2025-05-19T23:59")
                const expected=mode.endsWith("sum")?"109":"71"
                await page.waitFor("closing",`${rowTexts}.includes("Grand Total|91|18|${expected}|")`,7000)
                const rows=await page.eval(rowTexts)
                for(const [wh,n] of [["North",71],["South",20],["West",18]])
                    assert(rows.some(r=>r.startsWith(wh)&&r.split("|")[3]===String(n)))
                await screenshot(page,mode)
                await api.workbook(page,browser.downloadDir,mode)
                console.log("PASS",mode,start,rows.filter(r=>r.includes("|")))
            } else {
                const i=original.totalFields.findIndex(f=>f.dataPath===close && f.scopeKind==="universal")
                if(mode==="balance-overall"){
                    await button("Add resource")
                    await update("Resource path",close,3)
                    await update("Resource expression","Max("+close+")",3)
                    await update("Resource scope","Overall",3)
                } else if(mode==="balance-swap"){
                    await page.eval(`Array.from(document.getElementsByTagName("button")).filter(b=>b.getAttribute("aria-label")==="Move resource up").at(-1).click()`)
                } else {
                    const expression=(mode==="balance-sum"?"Sum(":"Max(")+close+(mode==="balance-invalid"?"":")")
                    await update("Resource expression",expression,i)
                }
                await save()
                console.log(mode,start,source().totalFields.map(f=>[f.scope,f.expression]))
            }
        } else if(mode.startsWith("title")) {
            const title=mode.endsWith("-restore")?"Warehouse":"Storage location"
            await update("Title for warehouse$",title)
            await save()
            original.fields.find(f=>f.field==="warehouse$").title=title
            assert.deepEqual(source(),original)
            console.log("PASS",code,"full schema identical except warehouse caption",title,"pg_version",start)
        } else if(mode==="verify" || mode==="verify-balance" || mode==="verify-change" || mode==="verify-alias") {
            const bt=mode.endsWith("balance")
            await page.waitFor("persisted caption",`Array.from(document.getElementsByTagName("input")).some(el=>el.value==="Storage location")`)
            await button("Cancel")
            await page.send("Page.navigate",{url:APP_ORIGIN+(bt?"/skd-stock-bt":"/skd-summary")+"?token=1"})
            await ready("Generate")
            await page.waitFor("initial result",`${rowTexts}.some(r=>r.includes("Storage location"))`)
            if(bt) await api.setDateParamsAndGenerate(page,"Begin","2025-05-16T00:00","End","2025-05-19T23:59")
            else await api.setDateParamsAndGenerate(page,"Start Date","2026-02-01","End Date","2026-02-28")
            await page.waitFor("period result",`${rowTexts}.some(r=>r.includes("${bt?"91|18|109":"6|65.00"}"))`)
            if(mode==="verify-change")assert((await page.eval(rowTexts)).includes("Grand Total||||10|40.00"))
            console.log(await page.eval(rowTexts))
            await screenshot(page,mode)
            if(mode==="verify-change" || mode==="verify-alias") {
                await api.workbook(page,browser.downloadDir,mode)
                for (const route of ["Show details","Open Operations"]) {
                    await api.clickCellAndChooseAction(page,'td=>td.innerText.trim()==="35.00"',route)
                    await page.waitFor("operations 1,2", `${rowTexts}.some(r=>r.includes("1|2026-02-01")) && ${rowTexts}.some(r=>r.includes("2|2026-02-02")) && !${rowTexts}.some(r=>r.includes("3|2026-02-02"))`)
                    console.log(route,await page.eval(rowTexts))
                    await api.closeActiveTab(page)
                    await page.waitFor("A 65 restored",`!${api.childTabOpen} && ${rowTexts}.some(r=>r.includes("6|65.00"))`)
                }
                await api.switchVariantAndGenerate(page,"CustomLayout")
                await page.waitFor("CUSTOM",`${rowTexts}.some(r=>r.includes("CUSTOM|3"))`)
                console.log(await page.eval(rowTexts))
                await screenshot(page,"binding-change")
                await api.clickCellAndChooseAction(page,'td=>td.innerText.trim().startsWith("3") && td.previousElementSibling?.innerText.trim()==="CUSTOM"',"Open Operations")
                await page.waitFor("operations 1,2",`${rowTexts}.some(r=>r.includes("2|2026-02-02|X|A|15.00|1")) && !${rowTexts}.some(r=>r.includes("CUSTOM"))`)
                console.log(await page.eval(rowTexts))
            }
        } else if(mode==="change") {
            await update("Data path for warehouse$","store$")
            await button("Variants & Structure")
            await update("Variant group fields","store$, product$")
            await button("Templates")
            await update("Template variant","CustomLayout")
            await update("Map SumValue","quantity$")
            await button("Resources")
            await button("Add resource")
            await update("Resource path","amount$",3)
            await update("Resource expression","Max(amount$)",3)
            await update("Resource scope","Overall",3)
            await save()
            assert.equal(source().fields[2].dataPath,"store$")
            assert.equal(source().totalFields[3].expression,"Max(amount$)")
            assert.equal(source().variants[0].settings.groupFields[0],"store$")
        } else if(mode==="bad" || mode==="correct") {
            await button("Resources")
            await update("Resource expression",mode==="bad"?"Max(amount$":"Max(amount$)",3)
            await save()
        } else if(mode==="alias-balance") {
            await update("Data path for warehouse$","storage$")
            await update("Data path for period$","day$")
            await update("Data path for quantity_turnover$","flow$")
            await save()
        } else if(mode==="new") {
            await button("Cancel")
            await ready("Edit SKD Schema")
            await toolbar("Add")
            await page.waitFor("new node", `Array.from(document.getElementsByTagName("tr")).some(t=>t.hasAttribute("data-is-new"))`,3000)
            assert(!readFileSync(new URL("./fixture-app/md.tsx",import.meta.url),"utf8").includes("skd_review_report"))
            const prop = async (caption,value) => {
                const found = await page.eval(`(()=>{
                    const label=Array.from(document.getElementsByTagName('*')).find(el=>el.offsetParent && el.innerText===${JSON.stringify(caption)} && el.children.length===0)
                    let area=label
                    while(area&&!area.getElementsByTagName("input").length) area=area.parentElement
                    const input=area?.getElementsByTagName('input')[0]
                    if(!input)return false
                    input.focus()
                    input.select()
                    return true
                })()`)
                assert(found,caption)
                await page.send("Input.insertText",{text:value})
                await page.send("Input.dispatchKeyEvent",{type:"keyDown",key:"Tab",code:"Tab",windowsVirtualKeyCode:9})
                await page.send("Input.dispatchKeyEvent",{type:"keyUp",key:"Tab",code:"Tab",windowsVirtualKeyCode:9})
            }
            await prop("Code","971")
            await prop("Name","skd_review_report")
            await prop("Description","Review doubled quantity")
            await prop("Route Path","skd-review")
            await page.eval(`(()=>{
                let area=Array.from(document.getElementsByTagName('*')).find(el=>el.offsetParent && el.innerText==="Sites" && !el.children.length && el.getBoundingClientRect().x>380)
                while(!area.getElementsByTagName("button").length)area=area.parentElement
                Array.from(area.getElementsByTagName("button")).find(b=>b.offsetParent).click()
            })()`)
            await page.waitFor("Application site",`Array.from(document.getElementsByTagName("tr")).some(r=>{
                if(r.innerText.trim()!=="SKD Application")return false
                const box=r.getElementsByTagName("input")[0]
                if(!box)return false
                if(!box.checked)box.click()
                return true
            })`,3000)
            await button("OK")
            await page.waitFor("site assigned",`Array.from(document.getElementsByTagName("input")).some(i=>i.value==="SKD Application")`,3000)
            await saveSources()
        } else if(mode==="design" || mode==="cancel") {
            assert(!original.queryText)
            const setQuery = async sql=>{
                await page.eval(`(()=>{
                    const t=Array.from(document.getElementsByTagName("textarea")).find(el=>el.offsetParent)
                    t.focus()
                    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(t,${JSON.stringify(sql)})
                    t.dispatchEvent(new Event("input",{bubbles:true}))
                    t.dispatchEvent(new Event("change",{bubbles:true}))
                    t.blur()
                })()`)
                await button("Describe")
            }
            const where = " FROM skd_operation WHERE date$ >= ($1::jsonb->>'StartDate')::date AND date$ <= ($1::jsonb->>'EndDate')::date"
            await setQuery("SELECT quantity$ * 2 AS review_qty FROM skd_operation")
            await page.waitFor("alias hint",`document.body.innerText.includes('ending with "$"')`,5000)
            await setQuery("SELECT quantity$ * 2 AS review_qty$, warehouse$, op_no$, date$ AS operation_date$"+where)
            await page.waitFor("new field",`document.body.innerText.includes('review_qty$') && document.body.innerText.includes("OK (pg_version=")`,5000)
            await setQuery("SELECT op_no$, date$ AS operation_date$, warehouse$, quantity$ * 2 AS review_qty$"+where)
            await page.waitFor("new order",`Array.from(document.getElementsByTagName("code")).filter(e=>e.offsetParent)[0]?.innerText==="op_no$"`,5000)
            await page.eval(`(()=>{
                let area=Array.from(document.getElementsByTagName('*')).find(el=>el.offsetParent && el.innerText==="Record key fields" && !el.children.length)
                while(!area.getElementsByTagName("input").length)area=area.parentElement
                const input=area.getElementsByTagName("input")[0]
                input.focus()
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,"op_no$")
                input.dispatchEvent(new Event("input",{bubbles:true}))
                input.dispatchEvent(new Event("change",{bubbles:true}))
                input.blur()
            })()`)
            await update("Role for warehouse$","dimension")
            await screenshot(page,"review-describe")
            await button("Parameters")
            for(const [i,name] of ["StartDate","EndDate"].entries()){
                await button("Add parameter")
                await update("Parameter name",name,i)
                await update("Parameter title",i===0?"From":"Through",i)
                await update("Parameter default",i===0?"2026-02-01":"2026-02-28",i)
            }
            await button("Resources")
            await button("Add resource")
            await update("Resource path","review_qty$")
            await update("Resource expression","Sum(review_qty$)")
            await button("Variants & Structure")
            for(const i of [1,2]){
                await button("+ Add variant")
                await update("Add grouping","warehouse$")
                assert(await page.eval(`Array.from(document.getElementsByTagName("label")).some(l=>{
                    if(!l.offsetParent || l.innerText.trim()!=="review_qty$")return false
                    l.getElementsByTagName("input")[0].click()
                    return true
                })`))
            }
            await screenshot(page,"review-variants")
            await button("Templates")
            await button("Add binding")
            await update("Section","CustomAmount")
            await update("Bound field","review_qty$")
            await update("Map SumValue","review_qty$")
            if(mode==="cancel") {
                await button("Cancel")
                await ready("Edit SKD Schema")
                assert.deepEqual(source(),original)
                assert.equal(version(),start)
            } else {
                await save()
                assert.equal(source().variants.length,2)
            }
        } else if(mode==="review") {
            assert.deepEqual(original.fields.map(f=>[f.field,f.logicalId,f.scalarKind]),[
                ["op_no$",3,"decimal"],["operation_date$",4,"timestamp"],["warehouse$",2,"string"],["review_qty$",1,"decimal"]])
            assert.deepEqual(original.recordKeyFields,["op_no$"])
            assert.equal(original.totalFields[0].expression,"Sum(review_qty$)")
            assert.deepEqual(original.variants.map(v=>v.settings.groupFields),[["warehouse$"],["warehouse$"]])
            assert.equal(original.variants[1].settings.templateBindings[0].parameters[0].detailsField,"review_qty$")
            await button("Variants & Structure")
            await button("Variant2")
            await button("Templates")
            await page.waitFor("binding",`document.body.innerText.includes("CustomAmount")`,4000)
            await screenshot(page,"review-reopen")
            await button("Cancel")
            await page.send("Page.navigate",{url:APP_ORIGIN+"/skd-review?token=1"})
            await ready("Generate")
            await page.waitFor("doubled quantity",`${rowTexts}.some(r=>r.includes("Grand Total") && r.endsWith("|20"))`,5000)
            for(const v of ["Variant1","Variant2"]) {
                if(v==="Variant2") {
                    await api.switchVariantAndGenerate(page,v)
                    await page.waitFor("custom",`${rowTexts}.some(r=>r.includes("CUSTOM|12"))`,5000)
                }
                const rows=await page.eval(rowTexts)
                console.log(v,rows.slice(-10))
                for(const [w,n] of [["A",12],["B",8]])assert(rows.some(r=>r.startsWith("||"+w+"|") && r.split("|").some(x=>Number(x)===n)))
                assert(rows.some(r=>r.includes("Grand Total")&&r.split("|").some(x=>Number(x)===20)))
                await screenshot(page,"review-"+v)
            }
            await api.clickCellAndChooseAction(page,'td=>Number(td.innerText.trim())===2 && td.previousElementSibling?.innerText.trim()==="CUSTOM"',"Operations")
            await page.waitFor("operation 2",`${rowTexts}.some(r=>r.includes("2|2026-02-02|X|A|15.00|1")) && !${rowTexts}.some(r=>r.includes("1|2026-02-01"))`,5000)
            console.log("Shifted 2",await page.eval(rowTexts))
            await screenshot(page,"review-op2")
        } else throw Error("unknown scenario")
        assert.deepEqual(session.errors,[])
    } catch(err) {
        await screenshot(page,"authoring-diagnostic")
        throw err
    } finally { await session.close() }
}
