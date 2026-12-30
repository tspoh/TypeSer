import assert from "node:assert/strict"
import {isDeepStrictEqual} from "node:util"
import {writeFileSync} from "node:fs"
import path from "node:path"
import {boundaryReference,stockCalendar} from "./skd-calendar-cases.mjs"

export async function checkCalendarUI(page,{rows,click,closeActiveTab,childTabOpen,snap,book,action,wait,has,button,control,set,open,
    save,navigate,addFilter,startStock,regenerate,switchVariantAndGenerate,profile,amountRow,periodReady}) {
    const failures=[]
    const expect=(actual,expected,label)=>{
        if(!isDeepStrictEqual(actual,expected))failures.push({label,actual,expected})
    }
    const reference=stockCalendar()
    const input=label=>page.eval(`${control(label)}.value`)
    const blocked=label=>page.eval(`Boolean(${button(label)}?.disabled)`)
    const text=()=>page.eval("document.body.innerText")
    const fixedBadgeText=()=>page.eval(`document.querySelector('[data-form-content]:not([hidden]) [data-testid="skd-fixed-badge"]')?.innerText ?? ""`)
    const closeChild=async ready=>{await closeActiveTab(page);await wait("return",ready)}
    const stock="skd_stock_bt_report"
    const ledger="skd_ledger_report"
    const end="2025-01-07T23:59"
    const closed="2025-01-07T00:00"
    const totalCell='td=>td.dataset.col==="5" && td.parentElement.innerText.includes("Grand Total")'
    const cellMenus='Array.from(document.getElementsByTagName("div")).filter(el=>el.hasAttribute("data-cell-menu") && el.getClientRects().length)'
    const menuOpen=cellMenus+'.some(el=>el.dataset.testid==="skd-action-picker")'
    const value=x=>x===""?null:Number(x)
    const day=d=>"2025-01-"+String(d).padStart(2,"0")

    async function compareSheet(name,expected){
        const displayed=(await rows()).filter(r=>/^(2025-|Grand Total)/.test(r)).map(r=>{
            const [label,warehouse,,a,b,c]=r.split("|")
            return [label,warehouse,...[a,b,c].map(value)]
        })
        const wanted=expected.groups.flatMap(([date,...t])=>[[date,"",...t],
            ...expected.details.filter(row=>row[0]===date)])
        wanted.push(["Grand Total","",...expected.total])
        expect(displayed,wanted,name+" screen")
        const sheet=await book(name)
        const exported=sheet.slice(1).map(row=>{
            const cell=col=>row.find(c=>c.cell.startsWith(col))
            const a=cell("A")?.value
            return [typeof a==="number"?new Date((a-25569)*86400000).toISOString().slice(0,10):a,
                cell("B")?.value??"",...["D","E","F"].map(col=>{
                    const c=cell(col)
                    expect(c?.type,c?.value==null?"blank":"n",name+" "+c?.cell)
                    return c?.value??null
                })]
        })
        expect(exported,wanted,name+" XLSX")
    }


    async function menuContrast(){
        const toggle='document.getElementById("themetoggle")'
        const theme='getComputedStyle(document.documentElement).colorScheme'
        const cell=`Array.from(document.getElementsByTagName('td')).filter(td=>td.offsetParent!==null).find(${totalCell})`
        const buttons='Array.from(document.getElementsByTagName("button")).filter(b=>b.getClientRects().length && b.parentElement.dataset.testid==="skd-action-picker")'
        const active=`${buttons}.length===4`
        const gone=cellMenus+".length===0"
        const start=await page.eval(theme)
        const readings=[]
        const measure=async state=>{
            const sample=await page.eval(`${buttons}.map(b=>{
                const css=getComputedStyle(b),r=b.getBoundingClientRect()
                let bg=b
                while(bg && getComputedStyle(bg).backgroundColor==="rgba(0, 0, 0, 0)")bg=bg.parentElement
                return {label:b.innerText.trim(),fg:css.color,bg:getComputedStyle(bg).backgroundColor,enabled:!b.disabled,
                    focus:b.matches(":focus-visible"),outline:css.outline,hover:b.matches(":hover"),x:r.x+r.width/2,y:r.y+r.height/2}
            })`)
            const luminance=color=>{
                const rgb=color.match(/[0-9.]+/g).map(Number)
                assert.equal(rgb.length,3,color)
                return rgb.map(v=>v/255).reduce((s,v,i)=>s+[0.2126,0.7152,0.0722][i]*
                    (v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4),0)
            }
            const mode=await page.eval(theme)
            for(const b of sample){
                const x=luminance(b.fg),y=luminance(b.bg)
                const ratio=(Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)
                readings.push({mode,state,...b,ratio})
                expect(b.enabled && ratio>=4.5,true,mode+" "+state+" "+b.label+" "+ratio.toFixed(2))
            }
            return sample
        }
        const key=async name=>{
            const codes={Tab:9,Enter:13,Escape:27,End:35,ArrowRight:39,F10:121}
            for(const type of ["keyDown","keyUp"])await page.send("Input.dispatchKeyEvent",{type,key:name,code:name,
                modifiers:name==="F10"?8:0,text:name==="Enter"&&type==="keyDown"?"\r":"",windowsVirtualKeyCode:codes[name]})
        }
        const mouse=(x,y)=>page.send("Input.dispatchMouseEvent",{type:"mouseMoved",x,y})
        const pointer=async(expr,count=1,button="left")=>{
            const {x,y}=await page.eval(`(()=>{
                const el=${expr}
                el.scrollIntoView({block:"nearest",inline:"nearest"})
                const r=el.getBoundingClientRect()
                return {x:r.x+r.width/2,y:r.y+r.height/2}
            })()`)
            await mouse(x,y)
            for(let i=1;i<=count;i++)for(const type of ["mousePressed","mouseReleased"])
                await page.send("Input.dispatchMouseEvent",{type,x,y,button,clickCount:i})
        }
        const change=async()=>{
            const prev=await page.eval(theme)
            await pointer(toggle+".labels[0] || "+toggle+".parentElement")
            await wait("opposite theme",`${theme}!==${JSON.stringify(prev)}`)
        }
        const show=async(via="dblclick")=>{
            const position=cell+'.getBoundingClientRect().top'
            await page.eval(cell+'.scrollIntoView({block:"nearest",inline:"nearest"})')
            const top=await page.eval(position)
            if(via==="keyboard")await key("F10")
            else if(via==="right")await pointer(cell,1,"right")
            else await pointer(cell,2)
            await wait("four actions and first focus",active+" && "+buttons+"[0]===document.activeElement")
            assert.equal(await page.eval(position),top,"Cell menu moved the report")
        }
        const original=await rows()
        const dismissed=async()=>{
            await wait("menu gone, report focused",gone+" && document.activeElement.tabIndex===0 && document.activeElement.tagName==='DIV' && "+has("Grand Total"))
            assert.deepEqual(await rows(),original)
            assert.deepEqual([await input("Begin"),await input("End")],[day(6)+"T00:00",day(10)+"T23:59"])
        }
        try{
            for(const invert of [false,true]){
                if(invert)await change()
                const mode=await page.eval(theme)
                await show()
                await mouse(5,5)
                const normal=await measure("normal")
                assert.deepEqual(normal.map(b=>b.label),["Drill down by Warehouse","Show details","Open Movements","Drill down by field"])
                await snap("actions-"+mode)
                await mouse(normal[0].x,normal[0].y)
                await wait("hover",`${buttons}[0].matches(":hover")`)
                const over=await measure("hover")
                expect(over[0].bg!==normal[0].bg,true,mode+" hover")
                await key("Tab")
                await wait("keyboard focus",`${buttons}[1]===document.activeElement`)
                const focused=await measure("focus")
                expect(focused[1].focus && !focused[1].outline.includes("none"),true,mode+" focus")
                await snap("actions-"+mode+"-focus")
                await key("Escape")
                await dismissed()
                await show("keyboard")
                await key("End")
                await wait("field trigger focused",buttons+"[3]===document.activeElement")
                await key("ArrowRight")
                await wait("field menu focused",cellMenus+".length===2 && "+cellMenus+".some(el=>el.dataset.testid!=='skd-action-picker' && el.contains(document.activeElement))")
                await snap("fields-"+mode)
                await key("Escape")
                await wait("parent menu focused",cellMenus+".length===1 && "+buttons+"[3]===document.activeElement")
                await key("Escape")
                await dismissed()

                await show("right")
                await pointer(buttons+"[3]")
                await wait("field menu open",cellMenus+".length===2")
                await pointer(cell)
                await dismissed()
                await show()
                await change()
                await wait("outside click toggles theme and dismisses",gone+" && "+toggle+"===document.activeElement")
                await change()
                await show()
                await pointer(button("Settings"))
                await wait("settings replace menu",gone+" && Boolean("+button("Save")+")")
                await key("Escape")
                await wait("closing settings keeps menu closed",gone+" && !"+button("Save")+" && "+has("Grand Total"))
                assert.deepEqual(await rows(),original)
                await snap("escape-"+mode+"-dialog")
            }
        }finally{
            if(await page.eval(theme)!==start)await change()
            if(process.env.SKD_EVIDENCE_DIR)writeFileSync(path.join(process.env.SKD_EVIDENCE_DIR,"contrast.json"),
                JSON.stringify(readings,null,2))
        }
        assert.equal(await page.eval(theme),start)
        assert.equal(new Set(readings.map(s=>s.mode)).size,2)
    }

    async function boundarySheets(){
        const begin=day(6)+"T00:00",hi=day(10)+"T23:59"
        const expected=boundaryReference()
        const checkWarehouse=async(name,dates,end=hi,lo=begin)=>{
            const request={variantName:"Default",parameters:{begin:lo,end}}
            const {groups,total}=expected({input:request,days:dates.map(day)})
            const wanted=[...groups,["Grand Total",...total]]
            const displayed=(await rows()).filter(r=>/^(North warehouse|South warehouse|West cold storage|Grand Total)/.test(r))
                .map(r=>{const [key,a,b,c]=r.split("|");return [key,...[a,b,c].map(value)]})
            expect(displayed,wanted,name+" screen")
            expect([await input("Begin"),await input("End")],[lo,end],name+" bounds")
            await snap(name)
            const exported=(await book(name)).slice(1).map(r=>{
                expect(r.slice(1,4).map(c=>c.type),["n","n","n"],name+" B:D")
                return r.slice(0,4).map(c=>c.value)
            })
            expect(exported,wanted,name+" XLSX")
        }
        const changeCondition=async(op,d)=>{
            await open("Filter")
            await set("Comparison operator",op)
            await set("Filter value",day(d))
            await save()
        }
        const print=async name=>{
            await click("Print")
            await wait("preview",has("Download ▾"))
            await snap(name+"-print")
        }
        const postings=async(name,values)=>{
            await action('td=>td.dataset.col==="3" && td.parentElement.innerText.includes("Grand Total")',"Open Movements")
            const ready=`${childTabOpen} && ${has("09:00:00")}`
            await wait(name+" postings",ready)
            const before=await rows()
            expect(before.filter(r=>r.includes("Control SKU")).map(r=>Number(r.split("|").at(-1))).sort(),
                [...values].sort(),name+" signed")
            await regenerate(ready)
            assert.deepEqual(await rows(),before)
            await snap(name+"-movements")
            await closeChild(`!${childTabOpen} && ${has("Grand Total")}`)
        }
        try{
            await startStock(begin,hi)
            await addFilter("period$",day(9),"")
            await set("Comparison operator","eq")
            await save()
            await checkWarehouse("wh-eq9-end10",[9])
            await postings("wh-eq9",[-1])
            await set("End",day(9)+"T23:59")
            await regenerate(has("Grand Total"))
            await checkWarehouse("wh-eq9-end9",[9],day(9)+"T23:59")
            await set("End",hi)
            await changeCondition("ne",8)
            await checkWarehouse("wh-ne8",[6,7,9,10])
            await postings("wh-ne8",[100,-8,-1])
            await action('td=>td.dataset.col==="4" && td.parentElement.innerText.includes("North warehouse")')
            const ready=`${childTabOpen} && ${has("Control SKU")}`
            await wait("closing details",ready)
            for(const again of [false,true]){
                if(again)await regenerate(ready)
                const badge=await fixedBadgeText()
                expect(badge.includes("2025-01-06 – 2025-01-07, 2025-01-09 – 2025-01-10") && !badge.includes("Closing ="),true,"warehouse gap")
                expect((await rows()).some(r=>r.startsWith("Grand Total")&&r.includes("|0|91|71|")),true,"warehouse closing")
                await snap(again?"wh-closing-again":"wh-closing")
            }
            await closeChild(`!${childTabOpen} && ${has("Grand Total")}`)
            await print("wh-ne8")
            await navigate("/skd-stock-bt",periodReady)
            await changeCondition("eq",8)
            await checkWarehouse("wh-eq8",[8])
            await postings("wh-eq8",[-20,20])
            await set("End",day(12)+"T23:59")
            await changeCondition("eq",10)
            await checkWarehouse("wh-eq10-end12",[10],day(12)+"T23:59")
        }finally{await profile(stock,"Default")}
        await startStock(day(9)+"T00:00",day(9)+"T23:59")
        await checkWarehouse("wh-day9",[9],day(9)+"T23:59",day(9)+"T00:00")
        try{
            await startStock(begin,hi)
            await switchVariantAndGenerate(page,"Daily")
            await wait("Daily full",has(day(10)))
            await addFilter("period$",day(10),"")
            await set("Comparison operator","eq")
            await click("Parameters")
            await set("Begin",begin)
            await set("End","")
            await save()
            for(const group of [false,true]){
                const name="open-eq10-"+(group?"group":"records")
                if(group){
                    await open("Filter")
                    await set("Filter scope","period$")
                    await save()
                }
                expect([await input("Begin"),await input("End")],[begin,""],name+" open")
                await snap(name)
                await compareSheet(name,reference([10],12))
                await print(name)
                await navigate("/skd-stock-bt",periodReady)
                await switchVariantAndGenerate(page,"Daily")
                await wait("open profile restored",`!${button("Generate")}.disabled && !${has("Settings changed")}`)
                expect([await input("Begin"),await input("End")],[begin,""],name+" reopened")
            }
            await set("End",day(12)+"T23:59")
            await regenerate(has(day(10)))
            await compareSheet("open-eq10-closed",reference([10],12))
        }finally{await profile(stock,"Daily")}
        try{
            await startStock(begin,hi)
            await switchVariantAndGenerate(page,"Daily")
            await wait("Daily full",has(day(10)))
            await addFilter("period$",day(8),"")
            await set("Comparison operator","ne")
            await save()
            await menuContrast()
        }finally{await profile(stock,"Daily")}
    }

    async function checkFlowSheets(){
        const begin=day(6)+"T00:00",end=day(10)+"T23:59"
        const back=childTabOpen
        for(const [name,variant,cell,marker] of [
            ["account","AccountFlows",'td.innerText.trim()==="805" && td.parentElement.innerText.includes("41")',"720"],
            ["north","StockFlows",'td.innerText.trim()==="100" && td.parentElement.innerText.includes("Control SKU")',"72"],
            ["west","StockFlows",'td.innerText.trim()==="24" && td.parentElement.innerText.includes("Control SKU")',"24"],
            ["gap","DailyFlows",'td.innerText.trim()==="0" && td.parentElement.innerText.includes("South warehouse") && td.parentElement.innerText.includes("2025-01-07") && td.dataset.col==="8"',"South warehouse"],
        ]){
            const acc=name==="account",gap=name==="gap",may=name==="west"
            const lo=may?"2025-05-17T00:00":begin,hi=may?"2025-05-17T23:59":end
            const code=acc?ledger:stock
            try{
                await navigate(acc?"/skd-ledger":"/skd-stock-bt",periodReady)
                await switchVariantAndGenerate(page,variant)
                await wait(name+" variant",has(acc?"Debit":"Receipt"))
                if(gap){
                    await addFilter("period$",day(10),"")
                    await set("Comparison operator","le")
                    await click("Parameters")
                }else await open("Parameters")
                await set("Begin",lo)
                await set("End",gap?"":hi)
                await save()
                assert.deepEqual([await input("Begin"),await input("End")],[lo,gap?"":hi])
                const label="flows-"+name
                const parent=await rows()
                await snap(label)
                const grid=await book(label)
                if(name==="north")assert.deepEqual(grid[2].map(c=>c.value),
                    ["Control SKU",0,100,29,71,71,0,20,0,20,20,0,120,29,91,91])
                if(may){
                    const index=grid[0].findIndex(c=>c.value==="West cold storage")
                    assert.deepEqual(grid[2].slice(index,index+5).map(c=>c.value),[0,24,6,18,18])
                }
                if(name==="north"||may){
                    const selected=`Array.from(document.getElementsByTagName("td")).filter(td=>td.offsetParent!==null).find(td=>${cell})`
                    await page.eval(selected+'.scrollIntoView({inline:"center",block:"nearest"})')
                    const point=await page.eval(`(()=>{
                        const r=${selected}.getBoundingClientRect()
                        return {x:r.x+r.width/2,y:r.y+r.height/2}
                    })()`)
                    assert(point.x>0 && point.x<await page.eval("innerWidth"))
                    await snap(label+"-cell")
                    for(const clickCount of [1,2])for(const type of ["mousePressed","mouseReleased"])
                        await page.send("Input.dispatchMouseEvent",{type,...point,button:"left",clickCount})
                    await wait("receipt actions",menuOpen)
                    await snap(label+"-menu")
                    for(const type of ["keyDown","keyUp"])await page.send("Input.dispatchKeyEvent",
                        {type,key:"Escape",code:"Escape",windowsVirtualKeyCode:27})
                    await wait("receipt restored",cellMenus+".length===0 && "+has("Grand Total"))
                    assert.deepEqual(await rows(),parent)
                    const center=await page.eval(`(()=>{const r=${selected}.getBoundingClientRect();return r.x+r.width/2})()`)
                    assert(Math.abs(center-point.x)<1,"Escape moved the selected receipt")
                    await snap(label+"-selected")
                }
                await action("td=>"+cell)
                const ready=back+" && "+has(marker)+" && "+has(acc?"Credit":"Expense")
                await wait(name+" details",ready)
                const before=await rows()
                if(name==="north")assert(!before.some(r=>r.includes("South warehouse")))
                if(acc)assert(before.some(r=>r.includes("480|300|60|240|720")))
                await snap(label+"-child")
                await book(label+"-child")
                await regenerate(ready)
                assert.deepEqual(await rows(),before)
                await snap(label+"-again")
                await closeChild("!"+back+" && "+has("Grand Total"))
                assert.deepEqual(await rows(),parent)
                await click("Print")
                await wait("preview",has("Download ▾")+" && "+has(acc?"Credit":"Expense"))
                await snap(label+"-print")
            }finally{await profile(code,variant)}
        }
    }

    await checkFlowSheets()
    await boundarySheets()
    console.log("  SKAX browser checks:",failures.length,"differences")
    if(process.argv.includes("--boundaries")){
        assert.deepEqual(failures,[])
        return
    }

    async function verifyClosing(name,gap){
        const back=childTabOpen
        await action(totalCell,"Drill down by warehouse")
        const split=`${back} && ${has("North warehouse")} && !${has("Control SKU")}`
        await wait("warehouse split",split)
        const before=await rows()
        expect(before.some(r=>r.startsWith(gap?"North warehouse|0|91|71|":"North warehouse|0|92|92|")),true,name+" north")
        if(gap)expect(before.some(r=>r.startsWith("South warehouse|0||20|")),true,name+" south")
        await snap(name+"-split")
        await action('td=>td.dataset.col==="4" && td.parentElement.innerText.includes("North warehouse")')
        const ready=`${back} && ${has("Control SKU")}`
        await wait(name+" closing",ready)
        for(const repeat of [false,true]){
            if(repeat)await regenerate(ready)
            const badge=await fixedBadgeText()
            expect(!badge.includes("Closing ="),true,name+" no domain balance prose")
            if(gap){
                expect(badge.includes("2025-01-06 – 2025-01-07, 2025-01-09 – 2025-01-10"),true,name+" intervals")
            }
            expect((await rows()).some(r=>r.startsWith("Grand Total") && r.includes(gap?"|0|91|71|":"|0|92|92|")),true,name+" closing total")
            await snap(name+(repeat?"-closing-again":"-closing"))
        }
        await book(name+"-closing")
        await closeChild(split)
        assert.deepEqual(await rows(),before)
        await closeChild("!"+back)
    }

    async function pair(op,d,last,days){
        const hi=day(last)+"T23:59"
        await startStock(day(6)+"T00:00",hi)
        await switchVariantAndGenerate(page,"Daily")
        await wait("full calendar",has(day(last)))
        for(const group of [false,true]){
            const name="calendar-"+op+d+(group?"-group":"-records")
            if(group){
                await open("Filter")
                await set("Filter scope","period$")
            }else{
                await addFilter("period$",day(d),"")
                await set("Comparison operator",op)
            }
            for(const [label,v] of [["Filter scope",group?"period$":""],["Filter value",day(d)],["Comparison operator",op]]){
                assert.equal(await input(label),v)
            }
            await snap(name+"-form")
            await save()
            await snap(name)
            const before=await rows()
            const expected=reference(days,last)
            await compareSheet(name,expected)
            if(before.some(r=>r.startsWith("Grand Total"))&&expected.entries.length){
                await action(totalCell,"Open Movements")
                const ready=`${childTabOpen} && ${has("09:00:00")}`
                await wait(name+" movements",ready)
                const moves=await rows()
                const signed=moves.filter(r=>r.includes("Control SKU")).map(r=>Number(r.split("|").at(-1))).sort()
                expect(signed,expected.entries.map(e=>e.qty).sort(),name+" postings")
                await regenerate(ready)
                assert.deepEqual(await rows(),moves)
                await snap(name+"-movements")
                await book(name+"-movements")
                await closeChild(`!${childTabOpen} && ${has("Grand Total")}`)
                if(op!=="eq")await verifyClosing(name,op==="ne")
                assert.deepEqual(await rows(),before)
            }
            assert.equal(await input("Begin"),day(6)+"T00:00")
            assert.equal(await input("End"),hi)
            if(before.some(r=>r.startsWith("Grand Total"))){
                await click("Print")
                await wait(name+" print",has("Download ▾"))
                await snap(name+"-print")
            }
            if(!group){
                await navigate("/skd-stock-bt",periodReady)
                await switchVariantAndGenerate(page,"Daily")
                await wait(name+" reopened",`!${button("Generate")}.disabled && !${has("Settings changed")}`)
            }
        }
    }
    for(const args of [["ne",8,10,[6,7,9,10]],["eq",9,10,[9]],["eq",10,12,[10]],["le",7,10,[6,7]]]){
        try{await pair(...args)}
        finally{await profile(stock,"Daily")}
    }

    for(const key of ["Begin","End"]){
        const name="missing-"+key
        await navigate("/skd-require-"+key.toLowerCase(),amountRow([100,-8,92]))
        await set(key,"")
        expect((await text()).includes("Existing cell links remain active"),true,name+" valid document")
        await action(totalCell,"Open Movements")
        await wait("previous movement",`${childTabOpen} && ${has("09:00:00")}`)
        await closeChild(`!${childTabOpen} && ${amountRow([100,-8,92])}`)
        assert.equal(await input(key),"")
        await click("Generate")
        await wait("refused",has(key+" is required"))
        await snap(name)
        expect((await text()).includes("Existing cell links remain active"),false,name+" stale hint")
        assert(await blocked("Print") && await blocked("XLSX"))
        await set(key,key==="Begin"?closed:end)
        await regenerate(amountRow([100,-8,92]))
        assert(!await blocked("Print") && !await blocked("XLSX"))
        await snap(name+"-recovered")
    }
    for(const [code,route,amount] of [[ledger,"/skd-ledger",[480,240,720]],["skd_require_begin","/skd-require-begin",[100,-8,92]]]){
        const name=code===ledger?"bare-ledger":"bare-required"
        try {
            await profile(code,"Default",{begin:day(7),end})
            await navigate(route,amountRow(amount))
            expect(await input("Begin"),closed,name+" quick")
            await snap(name)
            await open("Parameters")
            expect(await input("Begin"),closed,name+" settings")
            await snap(name+"-settings")
            await save()
            await navigate(route,amountRow(amount))
            await action(code===ledger?'td=>td.dataset.col==="4" && td.parentElement.innerText.includes("Grand Total")':totalCell,"Open Movements")
            await wait("postings",`${childTabOpen} && ${has("09:00:00")}`)
            expect(await input("Begin"),closed.replace("T"," "),name+" inherited")
            await snap(name+"-movements")
            await closeChild(`!${childTabOpen} && ${amountRow(amount)}`)
            if(code===ledger){
                await open("Parameters")
                await set("Begin","")
                await save()
                await wait(name+" open",amountRow([0,720,720]))
                await snap(name+"-open")
            }
            await profile(code,"Default",{begin:{kind:"timestamp",raw:day(7)},end:day(8)})
            await navigate(route,amountRow(amount))
            expect(await input("Begin"),closed,name+" typed")
            expect(await input("End"),day(8)+"T00:00",name+" end")
            await snap(name+"-end")
        }finally{await profile(code,"Default")}
    }
    try {
        const begin=closed.slice(0,11)+"09:00:00.000001"
        await profile(ledger,"Default",{begin,end:"2025-01-07T09:00:00.000999"})
        await navigate("/skd-ledger",`!${button("Generate")}.disabled && (${has("Grand Total")} || ${has("Error")})`)
        await snap("ledger-between-ticks")
        expect(await page.eval(amountRow([780,"",780])),true,"ledger sub-tick")
        if((await text()).includes("Grand Total")){
            assert.equal(await input("Begin"),begin)
            await open("Parameters")
            await snap("ledger-between-ticks-settings")
            await save()
            await wait("same state",amountRow([780,"",780]))
        }
    }finally{await profile(ledger,"Default")}
    assert.deepEqual(failures,[])
    console.log("  PASS SKAW calendar + print + typed D/E/F, both scopes, closing, movements, two Back, date-only profiles, required bounds and sub-tick state")
}
