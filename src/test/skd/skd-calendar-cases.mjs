import assert from "node:assert/strict"
import {isDeepStrictEqual} from "node:util"
import {writeFileSync} from "node:fs"
import path from "node:path"
import {runSkdSql} from "./skd-stand.mjs"

function evidence(name, cases) {
    if(process.env.SKD_EVIDENCE_DIR)writeFileSync(path.join(process.env.SKD_EVIDENCE_DIR,name),
        cases.map(c=>JSON.stringify(c)).join("\n")+"\n")
}

function day(n) {
    return "2025-01-"+String(n).padStart(2,"0")
}

// Independent reference: replay actual signed postings, including the hidden
// dates for the opening and closing state. Do not sum day balances.
function postings() {
    return JSON.parse(runSkdSql(`select json_agg(json_build_object(
        'at',period$, 'warehouse',warehouse$, 'product',product$,
        'qty',case when is_debit$ then quantity$ else -quantity$ end)
        order by period$, warehouse$, product$, rn$)
        from skd_stock_reg where active$`, {schema:"skd_test"}))
}

export function stockCalendar() {
    const posted=postings().filter(r=>r.at<"2025-01-13")
    const sum=rows=>rows.reduce((s,r)=>s+r.qty,0)
    const date=r=>Number(r.at.slice(8,10))
    assert.deepEqual(posted.map(r=>r.qty),[100,-8,-20,20,-1])
    return (days,end=10,accept=()=>true)=>{
        const through=posted.filter(r=>date(r)<=end)
        const keys=[...new Set(through.map(r=>r.warehouse))].sort()
        const details=[], groups=[]
        const balance=(d,warehouses)=>{
            const rows=through.filter(r=>warehouses.includes(r.warehouse))
            const moves=rows.filter(r=>date(r)===d)
            return [sum(rows.filter(r=>date(r)<d)),moves.length?sum(moves):null,sum(rows.filter(r=>date(r)<=d))]
        }
        const entries=through.filter(r=>days.includes(date(r))&&accept(date(r),r.warehouse))
        for(const d of days){
            const visible=keys.filter(w=>accept(d,w))
            if(!visible.length)continue
            for(const w of visible)details.push([day(d),w,...balance(d,[w])])
            groups.push([day(d),...balance(d,visible)])
        }
        const byWarehouse=keys.flatMap(w=>{
            const selected=days.filter(d=>accept(d,w))
            const moves=entries.filter(r=>r.warehouse===w)
            return selected.length?[[w,balance(selected[0],[w])[0],moves.length?sum(moves):null,balance(selected.at(-1),[w])[2]]]:[]
        })
        return {groups,details,total:[byWarehouse.reduce((s,r)=>s+r[1],0),entries.length?sum(entries):null,
            byWarehouse.reduce((s,r)=>s+r[3],0)],entries,byWarehouse}
    }
}

function request(filters,scope="Records",end=10) {
    const group=scope==="Group"
    return {reportCode:"skd_stock_bt_report",variantName:"Daily",action:"execute",windowId:"gate_calendar",
        parameters:{begin:day(6)+"T00:00",end:day(end)+"T23:59"},
        userSettings:group?{groupFilters:filters.map(f=>({...f,groupField:"period$"}))}:{filter:filters}}
}

function condition(op,d) {
    const literal=n=>({kind:"date",raw:day(n)})
    return {kind:"cond",field:"period$",use:true,op,value:Array.isArray(d)?d.map(literal):literal(d)}
}

function cases() {
    const all=[6,7,8,9,10], tests=[]
    for(const scope of ["IN","Records","Group"]){
        for(let mask=1;mask<32;mask++){
            const days=all.filter((_,i)=>mask&(1<<i))
            const filters=scope==="IN"?[condition("in",days)]:all.filter(d=>!days.includes(d)).map(d=>condition("ne",d))
            tests.push({series:scope,days,input:request(filters,scope)})
        }
    }
    for(const scope of ["Records","Group"]){
        for(const d of [7,9,10]){
            for(const end of new Set([d,10,12])){
                tests.push({series:"End",days:[d],end,scope,input:request([condition("eq",d)],scope,end)})
            }
        }
    }
    return tests
}

export async function checkCalendar({api,drill,valRaw,keyRaw}) {
    const wanted=stockCalendar()
    const raw=(row,f)=>valRaw(row,f)
    const number=v=>v==null?null:Number(v)
    const triple=r=>["quantity_opening_balance$","quantity_turnover$","quantity_closing_balance$"].map(f=>number(raw(r,f)))
    const grand=r=>r.stream.find(v=>v.kind==="total")
    const details=r=>r.stream.filter(v=>v.kind==="detail")
    const groups=r=>r.stream.filter(v=>v.kind==="group_header")
    const snapshot=r=>({
        groups:groups(r).map(row=>[keyRaw(row.rowKey,"period$"),...triple(row)]),
        details:details(r).map(row=>[raw(row,"period$"),raw(row,"warehouse$"),...triple(row)]).sort(),
        total:grand(r)?triple(grand(r)):null,
    })
    const baseline=new Map()
    for(const end of [7,9,10,12]){
        const full=snapshot(await api(request([],"Records",end)))
        const {groups,details,total}=wanted(Array.from({length:end-5},(_,i)=>i+6),end)
        assert.deepEqual(full,{groups,details,total},"unfiltered calendar "+end)
        baseline.set(end,full)
    }
    const checks=cases()
    assert.equal(checks.length,109)
    const north={kind:"cond",field:"warehouse$",op:"eq",value:{kind:"string",raw:"North warehouse"}}
    const group=(logic,...items)=>({kind:"group",logic,items})
    const eq=condition("eq",7)
    const onlyNorth=(d,w)=>w==="North warehouse"
    const all=[6,7,8,9,10]
    for(const [label,filter,days,accept] of [
        ["flat",[eq,north],[7],onlyNorth],
        ["mixAnd",[group("and",eq,north)],[7],onlyNorth],
        ["mixAndDisabled",[group("and",eq,{...north,use:false})],[7]],
        ["orDays",[group("or",eq,condition("eq",9))],[7,9]],
        ["notDay",[group("not",eq)],[6,8,9,10]],
        ["mixedOr",[group("or",eq,north)],all,(d,w)=>d===7||onlyNorth(d,w)],
        ["mixedNot",[group("not",group("or",eq,north))],[6,8,9,10],(d,w)=>!onlyNorth(d,w)],
    ]) checks.push({series:"Logic",label,days,input:request(filter),accept})
    const results=[]
    for(const {series,days,end=10,scope,label,input,accept} of checks){
        const expected=wanted(days,end,accept)
        const {entries,byWarehouse,...parent}=expected
        const test={series,days,end,scope,label,input,expected,errors:[]}
        results.push(test)
        const compare=(key,a,b)=>{if(!isDeepStrictEqual(a,b))test.errors.push(key)}
        const report=await api(input)
        test.actual=snapshot(report)
        for(const key of ["groups","details","total"])compare(key,test.actual[key],parent[key])
        const full=baseline.get(end)
        for(const row of test.actual.details){
            compare("calendar "+row.slice(0,2).join("/"),row,full.details.find(x=>x[0]===row[0]&&x[1]===row[1]))
        }
        const params=report.meta.effectiveParameters
        compare("begin",params.begin.raw,input.parameters.begin)
        compare("end",params.end.raw,input.parameters.end)
        const hasMove = act => Boolean(act?.hasMovement && ["turnover", "closing"].includes(act?.balanceRole))
        const reloadChild = (winId, repCode, ch) => ch._fixedFilters
            ? api({action:"execute", windowId:ch.meta.windowId, reportCode:ch.targetReportCode ?? repCode, variantName:ch.variantName, fixedFilters:ch._fixedFilters, fixedParameters:ch._fixedParameters, parameters:ch._fixedParameters})
            : api({action:"execute", windowId:winId, reportCode:ch.targetReportCode ?? repCode, variantName:ch.variantName, drillResultId:ch.resultId})
        const row=grand(report), action=row?.actions?.quantity_turnover$
        if(!entries.length){
            test.movementTargets=hasMove(action)?1:0
            compare("unexpected movements",test.movementTargets,0)
        }
        if(!action){
            if(entries.length)test.errors.push("missing action")
            continue
        }
        for(const target of [undefined,"skd_register_balance_report"]){
            if(target&&!entries.length)continue
            const route=target?"movements":"same"
            const child=await drill(report,row,"quantity_turnover$",target)
            const again=await reloadChild(input.windowId, target??input.reportCode, child)
            const summarize=res=>target?{
                entries:details(res).map(r=>({at:raw(r,"period$"),warehouse:raw(r,"warehouse$"),
                    product:raw(r,"product$"),qty:number(raw(r,"signed_qty$"))}))
                    .sort((a,b)=>a.at.localeCompare(b.at)||a.warehouse.localeCompare(b.warehouse)),
                turnover:number(raw(grand(res),"signed_qty$")),
            }:{total:grand(res)?triple(grand(res)):null,byWarehouse:groups(res)
                .filter(r=>keyRaw(r.rowKey,"warehouse$")).map(r=>[keyRaw(r.rowKey,"warehouse$"),...triple(r)]).sort()}
            test[route]=[summarize(child),summarize(again)]
            for(const [index,check] of test[route].entries()){
                if(target) compare(route+index,check,{entries,turnover:parent.total[1]})
                else {
                    compare(route+index,check.total,parent.total)
                    if(check.byWarehouse.length)compare(route+" warehouses "+index,check.byWarehouse,byWarehouse)
                }
            }
        }
    }
    evidence("calendar.jsonl",results.slice(0,109))
    evidence("logic.jsonl",results.slice(109))
    for(const series of ["IN","Records","Group","End","Logic"]){
        const tests=results.filter(t=>t.series===series)
        console.log("  calendar",series,"all checks",tests.filter(t=>!t.errors.length).length+"/"+tests.length,
            "totals",tests.filter(t=>!t.errors.includes("total")).length,"both drills",tests.filter(t=>t.movements).length)
    }
    await api({action:"close_window",windowId:"gate_calendar"})
    const bad=results.filter(t=>t.errors.length)
    assert.equal(bad.length,0,JSON.stringify(bad.slice(0,2)))
}

export async function checkPrecision({api,drill,valRaw,pgVer}) {
    const results=[]
    const at=time=>day(7)+"T"+time
    const low=at("09:00:00.000001"), high=at("09:00:00.000999")
    const exact=at("09:00"), next=at("09:00:00.001")
    const windowId="gate_precision"
    for(const ledger of [false,true]){
        const reportCode=ledger?"skd_ledger_report":"skd_stock_bt_report"
        const base={windowId,reportCode,variantName:"Default"}
        const fields=["opening_balance$","turnover$","closing_balance$"].map(f=>(ledger?"amount_":"quantity_")+f)
        const grand=r=>r.stream.find(row=>row.kind==="total")
        const totals=r=>fields.map(f=>{
            const v=valRaw(grand(r),f)
            return v==null?null:Number(v)
        })
        const state=ledger?[780,null,780]:[92,null,92]
        const noMovement=ledger?state:[92,0,92]
        try{
            let saved={}
            for(const [name,parameters,expected,entries] of [
                ["working",{begin:at("00:00"),end:at("23:59")},ledger?[480,240,720]:[100,-8,92],ledger?[300,-60]:[-8]],
                ["between",{begin:low,end:high},state,[]],
                ["point",{begin:low,end:low},state,[]],
                ["exact",{begin:exact,end:exact},ledger?[480,300,780]:[100,-8,92],ledger?[300]:[-8]],
                ["next",{begin:next,end:next},noMovement,[]],
                ["long",{begin:low,end:at("23:59")},ledger?[780,-60,720]:noMovement,ledger?[-60]:[]],
                ["partial",{end:high},state,[]],
            ]){
                await api({...base,action:"settings_save",schemaVersion:pgVer,settings:{parameters}})
                saved={...saved,...parameters}
                const read=(await api({...base,action:"settings_read"})).settings.parameters
                assert.deepEqual(read,saved)
                const checkParams=r=>{
                    const applied=r.appliedParameters??r.meta.effectiveParameters
                    for(const key of ["begin","end"])assert.deepEqual(applied[key],{kind:"timestamp",raw:saved[key]})
                }
                const result={name,reportCode,parameters,read,expected,entries}
                results.push(result)
                const direct=await api({...base,action:"execute",parameters:saved})
                result.direct=totals(direct)
                checkParams(direct)
                assert.deepEqual(result.direct,expected)
                const report=await api({...base,action:"execute"})
                result.actual=totals(report)
                checkParams(report)
                assert.deepEqual(result.actual,expected)
                const row=grand(report)
                const hasMove = act => Boolean(act?.hasMovement && ["turnover", "closing"].includes(act?.balanceRole))
                if(!entries.length){
                    for(const line of report.stream){
                        for(const f of fields)assert.equal(hasMove(line.actions?.[f]),false)
                    }
                }
                const reload=child=>child._fixedFilters
                    ? api({action:"execute",windowId:child.meta.windowId,reportCode:child.targetReportCode,variantName:child.variantName,fixedFilters:child._fixedFilters,fixedParameters:child._fixedParameters,parameters:child._fixedParameters})
                    : api({action:"execute",windowId,reportCode:child.targetReportCode,variantName:child.variantName,drillResultId:child.resultId})
                const local=await drill(report,row,fields[2])
                result.same=[]
                for(const child of [local,await reload(local)]){
                    checkParams(child)
                    assert.deepEqual(totals(child),expected)
                    result.same.push(totals(child))
                }
                result.movements=[]
                if(entries.length){
                    const target=ledger?"skd_ledger_entries":"skd_register_balance_report"
                    const cross=await drill(report,row,fields[1],target)
                    for(const child of [cross,await reload(cross)]){
                        checkParams(child)
                        const values=child.stream.filter(r=>r.kind==="detail").map(r=>Number(valRaw(r,ledger?"signed_amount$":"signed_qty$")))
                        assert.deepEqual(values,entries)
                        result.movements.push(values)
                    }
                }
            }
        }finally{
            await api({...base,action:"settings_reset"})
            await api({action:"close_window",windowId})
        }
    }
    evidence("precision-drills.jsonl",results)
    console.log("  PASS 14 register periods: save, partial update, reopen, direct and inherited bounds, closing state, movements and reload")
}

// These selections are explicit, so the expected dates do not depend on the
// server's filter implementation. The open, unrestricted calendar uses only
// observed dates (including the end boundary when supplied).
function boundaryCases() {
    const out=[]
    const begin=day(6)+"T00:00", until=d=>day(d)+"T23:59"
    const withBounds=(lo,hi)=>({begin:lo,end:hi})
    function add(series,label,variantName,parameters,filters,dates,scope="Records",extra={}){
        const input={...request(filters,scope),variantName,parameters,windowId:"gate_boundaries"}
        out.push({series,label,input,days:dates.map(d=>typeof d==="string"?d:day(d)),...extra})
    }
    for(const variant of ["Default","Daily","MovementsOnly"]){
        for(const hi of [9,10,12]){
            const all=Array.from({length:hi-5},(_,i)=>i+6)
            for(const [op,d,dates] of [
                ["ne",8,all.filter(n=>n!==8)],["eq",9,[9]],["eq",10,hi>=10?[10]:[]],
                ["le",7,[6,7]],["ge",9,all.slice(3)],["eq",7,[7]],
            ])add("variants",variant+" "+op+String(d).padStart(2,"0")+" End"+String(hi).padStart(2,"0"),
                variant,withBounds(begin,until(hi)),[condition(op,d)],dates)
        }
    }
    const observed=[6,7,8,9,"2025-05-17"]
    const closed=[6,7,8,9,10]
    for(const [name,lo,hi,all] of [
        ["closed",begin,until(10),closed],["startOnly",begin,null,observed],
        ["endOnly",null,until(10),closed],["neither",null,null,observed],
        ["explicit12",begin,until(12),[...closed,11,12]],
    ]){
        for(const n of [0,-8,9,10]){
            for(const scope of n?["Records","Group"]:["Records"]){
                add("open",name+" "+n+" "+scope,"Daily",withBounds(lo,hi),
                    n?[condition(n<0?"ne":"eq",Math.abs(n))]:[],n>0?[n]:all.filter(d=>d!==-n),scope)
            }
        }
    }
    const extra=(label,variant,lo,hi,filters,dates,options={},scope="Records")=>
        add("extra",label,variant,withBounds(lo,hi),filters,dates,scope,options)
    const north="North warehouse",south="South warehouse"
    const wh={kind:"cond",field:"warehouse$",op:"eq",value:{kind:"string",raw:north}}
    const and=(...items)=>({kind:"group",logic:"and",items})
    const eq9=condition("eq",9),eq10=condition("eq",10)
    extra("parameters day 9","Default",day(9)+"T00:00",until(9),[],[9])
    extra("north alone","Default",begin,until(10),[wh],closed,{warehouse:north})
    extra("north AND 9","Default",begin,until(10),[and(eq9,wh)],[9],{warehouse:north})
    extra("disabled warehouse","Default",begin,until(10),[and(eq9,{...wh,use:false})],[9])
    extra("south day 9","Default",begin,until(10),[eq9,{...wh,value:{kind:"string",raw:south}}],[9],{warehouse:south})
    extra("warehouse records","Default",begin,until(10),[eq9],[9],{records:true})
    extra("no available keys","Default",begin,until(10),[eq9,{...wh,value:{kind:"string",raw:"Unknown"}}],[],{warehouse:"Unknown"})
    extra("before begin","Default",day(8)+"T00:00",until(10),[condition("eq",7)],[])
    for(const variant of ["Default","Daily"]){
        extra(variant+" zero with both postings",variant,begin,until(10),[condition("eq",8)],[8])
        extra(variant+" partial first day",variant,day(9)+"T09:00:00.000001",until(10),[eq9],[9])
        extra(variant+" partial last day",variant,begin,day(9)+"T08:59:59.999999",[eq9],[9])
        extra(variant+" midnight",variant,begin,day(10)+"T00:00",[eq10],[10])
        extra(variant+" open IN",variant,begin,null,[condition("in",[7,10])],[7,10],{persist:true})
        extra(variant+" closed IN",variant,begin,until(12),[condition("in",[7,10])],[7,10])
        extra(variant+" open OR",variant,begin,null,[{kind:"group",logic:"or",items:[condition("eq",7),eq10]}],[7,10])
        extra(variant+" finite range",variant,null,null,[and(condition("ge",9),condition("le",10))],[9,10])
    }
    for(const scope of ["Records","Group"]){
        for(const [tag,lo,hi,dates] of [["open start",null,until(12),[10]],["after end",begin,until(9),[]],
                ["before begin",day(11)+"T00:00",null,[]]]){
            extra(tag+" "+scope,"Daily",lo,hi,[eq10],dates,{},scope)
        }
        extra("gap and postings "+scope,"Daily",begin,null,[condition("in",[8,10])],[8,10],{},scope)
    }
    return out
}

export function boundaryReference() {
    const posted=postings()
    const date=r=>r.at.slice(0,10)
    const instant=t=>Date.parse(t+"Z")*1000+Number((t.split(".")[1]??"").padEnd(6,"0").slice(3))
    const sum=rows=>rows.reduce((v,r)=>v+r.qty,0)
    return ({input,days,warehouse,records,horizon=days.at(-1)})=>{
        const {begin,end}=input.parameters
        const daily=input.variantName==="Daily", only=input.variantName==="MovementsOnly"
        const first=begin?instant(begin):-Infinity, last=end?instant(end):Infinity
        const history=posted.filter(r=>instant(r.at)<=last&&(!warehouse||warehouse===r.warehouse))
        const entries=history.filter(r=>instant(r.at)>=first&&days.includes(date(r)))
        const keys=[...new Set((only?entries:history).filter(r=>end||date(r)<=horizon).map(r=>r.warehouse))].sort()
        const groups=[],details=[],warehouses=[]
        const balance=(w,dates)=>{
            const moves=entries.filter(r=>(!w||w===r.warehouse)&&dates.includes(date(r)))
            if(only)dates=moves.map(date)
            const lo=Math.max(first,instant(dates[0]+"T00:00"))
            const hi=Math.min(last,instant(dates.at(-1)+"T23:59:59.999999"))
            const rows=history.filter(r=>!w||r.warehouse===w)
            return [sum(rows.filter(r=>instant(r.at)<lo)),daily&&!moves.length?null:sum(moves),
                sum(rows.filter(r=>instant(r.at)<=hi))]
        }
        if(!days.length||!keys.length)return {groups,details,total:null,entries,warehouses}
        for(const key of keys)warehouses.push([key,...balance(key,days)])
        if(daily||records){
            for(const d of days){
                if(daily)groups.push([d,...balance(null,[d])])
                for(const key of keys)details.push([d,key,...balance(key,[d])])
            }
        }
        if(!daily)groups.push(...warehouses)
        const total=[0,1,2].map(i=>i===1&&daily&&!entries.length?null:warehouses.reduce((s,w)=>s+w[i+1],0))
        return {groups,details,total,entries,warehouses}
    }
}

// Compare the real stream and both routes, including the live child after
// Generate. No private fixtures or captured server answers are used.
export async function checkBoundaries({api,drill,valRaw,keyRaw,pgVer}){
    const wanted=boundaryReference(), results=[]
    const number=v=>v==null?null:Number(v)
    const grand=r=>r.stream.find(v=>v.kind==="total")
    const lines=r=>r.stream.filter(v=>v.kind==="detail")
    const turn="quantity_turnover$", closing="quantity_closing_balance$"
    const triple=r=>["quantity_opening_balance$",turn,closing].map(f=>number(valRaw(r,f)))
    const snapshot=r=>({
        groups:r.stream.filter(v=>v.kind==="group_header")
            .map(v=>[keyRaw(v.rowKey,"warehouse$")??keyRaw(v.rowKey,"period$"),...triple(v)]),
        details:lines(r).map(v=>[valRaw(v,"period$"),valRaw(v,"warehouse$"),...triple(v)]).sort(),
        total:grand(r)?triple(grand(r)):null,
    })
    const params=r=>r.appliedParameters??r.meta.effectiveParameters
    const entries=r=>lines(r).map(v=>({at:valRaw(v,"period$"),warehouse:valRaw(v,"warehouse$"),
        product:valRaw(v,"product$"),qty:number(valRaw(v,"signed_qty$"))}))
        .sort((a,b)=>a.at.localeCompare(b.at)||a.warehouse.localeCompare(b.warehouse))
    const zeros=[]
    for(const scope of ["Records","Group"])for(const end of [null,day(12)+"T23:59"]){
        for(const filter of [condition("le",10),condition("in",[7,10])]){
            const input=request([filter],scope)
            input.parameters.end=end
            const days=(filter.op==="le"?[6,7,8,9,10]:[7,10]).map(day)
            const expected=wanted({input,days})
            const report=await api(input)
            assert.deepEqual(snapshot(report),{groups:expected.groups,details:expected.details,total:expected.total})
            const seventh=expected.details.filter(v=>v[0]===day(7))
            const south=lines(report).find(r=>valRaw(r,"period$")===day(7)&&valRaw(r,"warehouse$")==="South warehouse")
            const header=report.stream.find(r=>r.kind==="group_header"&&keyRaw(r.rowKey,"period$")===day(7))
            const hasMove = act => Boolean(act?.hasMovement && ["turnover", "closing"].includes(act?.balanceRole))
            for(const [row,field] of [[south,closing],[south,"quantity_opening_balance$"],[header,closing]]){
                const detail=row===south
                if(detail)assert.equal(hasMove(row.actions[field]),false)
                const child=await drill(report,row,field)
                for(const result of [child,await api({action:"execute",windowId:input.windowId,
                    reportCode:input.reportCode,variantName:input.variantName,drillResultId:child.resultId})]){
                    const data=snapshot(result)
                    const totals=detail?[0,null,0]:[100,-8,92]
                    assert.deepEqual(data,{groups:[[day(7),...totals]],details:detail?seventh.slice(1):seventh,total:totals})
                    for(const line of lines(result)){
                        assert.equal(valRaw(line,"product$"),"Control SKU")
                        assert.equal(line.values[closing].kind,"decimal")
                        assert.equal(line.values[turn].kind,valRaw(line,turn)==null?"null":"decimal")
                    }
                    assert.deepEqual(["begin","end"].map(k=>params(result)[k].raw),
                        [day(7)+"T00:00:00",day(7)+"T23:59:59.999999"])
                    zeros.push({input,detail,field,data})
                }
            }
        }
    }
    // A condition on the aggregate can hide the last date that established
    // a warehouse. Keep the original observation horizon for visible details.
    for(const scope of ["Records","Group"]){
        for(const negative of [false,true]){
            const may="2025-05-17"
            const dates=condition("in",[7,10])
            if(!negative)dates.value.push({kind:"date",raw:may})
            const input=request([dates],scope)
            input.parameters.end=null
            const group={kind:"cond",groupField:"period$",op:"lt",use:true,field:negative?turn:closing,
                value:{kind:"decimal",raw:negative?"-1":"100"}}
            input.userSettings.groupFilters=[...(input.userSettings.groupFilters??[]),group]
            const days=negative?[day(7)]:[day(7),day(10)]
            const {groups,details,total}=wanted({input,days,horizon:negative?day(10):may})
            const report=await api(input)
            const expected={groups,details,total}
            assert.deepEqual(snapshot(report),expected)
            for(const target of [undefined,"skd_register_balance_report"]){
                const child=await drill(report,grand(report),turn,target)
                const again=child._fixedFilters
                    ? await api({action:"execute",windowId:child.meta.windowId,reportCode:child.targetReportCode,variantName:child.variantName,fixedFilters:child._fixedFilters,fixedParameters:child._fixedParameters,parameters:child._fixedParameters})
                    : await api({action:"execute",windowId:input.windowId,reportCode:child.targetReportCode,variantName:child.variantName,drillResultId:child.resultId})
                for(const result of [child,again]){
                    if(target)assert.deepEqual(entries(result),[{at:day(7)+"T09:00:00",warehouse:"North warehouse",product:"Control SKU",qty:-8}])
                    else assert.deepEqual(snapshot(result),expected)
                    zeros.push({input,field:turn,target,data:target?entries(result):snapshot(result)})
                }
            }
        }
    }
    evidence("key-details.jsonl",zeros)
    await api({action:"close_window",windowId:"gate_calendar"})
    const tests=boundaryCases()
    for(const spec of tests){
        const {input,series,label,days,persist,records}=spec
        if(records)input.userSettings.detailMode="records"
        const expected=wanted(spec)
        const log={series,label,days,input,expected,errors:[]}
        results.push(log)
        const check=(name,actual,want)=>{if(!isDeepStrictEqual(actual,want))log.errors.push(name)}
        const {windowId,variantName,reportCode,parameters}=input
        const bounds=Object.fromEntries(Object.entries(parameters).map(([k,v])=>[k,v==null?{kind:"null",raw:null}:{kind:"timestamp",raw:v}]))
        const base={windowId,reportCode,variantName}
        const both=async(row,field,target)=>{
            const child=await drill(report,row,field,target)
            const again=child._fixedFilters
                ? await api({action:"execute",windowId:child.meta.windowId,reportCode:child.targetReportCode,variantName:child.variantName,fixedFilters:child._fixedFilters,fixedParameters:child._fixedParameters,parameters:child._fixedParameters})
                : await api({action:"execute",windowId,reportCode:child.targetReportCode,variantName:child.variantName,drillResultId:child.resultId})
            return [child,again]
        }
        let report
        try{
            if(persist){
                const settings={parameters,...input.userSettings}
                await api({...base,action:"settings_save",schemaVersion:pgVer,settings})
                log.saved=(await api({...base,action:"settings_read"})).settings
                check("reopened profile",log.saved,settings)
                report=await api({...base,action:"execute"})
            }else report=await api(input)
            log.parameters=params(report)
            check("bounds",log.parameters,bounds)
            log.actual=snapshot(report)
            for(const key of ["groups","details","total"])check(key,log.actual[key],expected[key])
            const row=grand(report)
            if(!row)continue
            const moves=expected.entries
            const hasMove = act => Boolean(act?.hasMovement && ["turnover", "closing"].includes(act?.balanceRole))
            log.targets=hasMove(row.actions?.[turn])?1:0
            check("movement command",log.targets>0,moves.length>0)
            if(!moves.length){
                for(const line of report.stream){
                    for(const f of [turn,closing])check("spurious target "+f,hasMove(line.actions?.[f])?1:0,0)
                }
            }
            log.local=[]
            for(const child of await both(row,turn)){
                const data=snapshot(child)
                log.local.push({...data,parameters:params(child)})
                check("local bounds",params(child),bounds)
                check("local total",data.total,expected.total)
                if(variantName==="Daily"&&input.userSettings.groupFilters){
                    check("local days",data.groups,expected.groups)
                    check("local details",data.details,expected.details)
                }else check("local keys",data.groups,expected.warehouses)
            }
            if(log.targets){
                log.movements=[]
                for(const child of await both(row,turn,"skd_register_balance_report")){
                    const data={entries:entries(child),total:number(valRaw(grand(child),"signed_qty$")),parameters:params(child)}
                    log.movements.push(data)
                    check("postings",data.entries,moves)
                    check("movement amount",data.total,expected.total[1])
                    check("movement bounds",data.parameters,bounds)
                }
            }
            if(variantName==="Default"&&input.userSettings.filter[0]?.op==="ne"){
                const north=report.stream.find(r=>r.kind==="group_header"&&keyRaw(r.rowKey,"warehouse$")==="North warehouse")
                log.closing=[]
                for(const child of await both(north,closing)){
                    const data=snapshot(child)
                    const intervals=(child.appliedFilters??child.meta.effectiveFilters).filter(f=>f.periodGrain==="day")
                        .flatMap(f=>f.items.map(item=>item.items[0].value.raw.slice(0,10)))
                    log.closing.push({...data,intervals})
                    check("closing",data.total,expected.warehouses[0].slice(1))
                    check("closing days",intervals,days)
                    check("closing details",data.details.map(v=>v[0]),days)
                }
            }
            if(persist&&variantName==="Daily"){
                const gap=report.stream.find(r=>r.kind==="group_header"&&keyRaw(r.rowKey,"period$")===day(10))
                if(gap){
                    log.day=[]
                    for(const child of await both(gap,closing)){
                        const data=snapshot(child)
                        log.day.push({...data,parameters:params(child)})
                        check("gap closing",data.total,[91,null,91])
                        check("gap keys",data.details,expected.details.filter(v=>v[0]===day(10)))
                    }
                }else log.errors.push("missing day 10")
            }
        }finally{
            if(persist)await api({...base,action:"settings_reset"})
        }
    }
    await api({action:"close_window",windowId:"gate_boundaries"})
    for(const series of ["variants","open","extra"]){
        const cases=results.filter(t=>t.series===series)
        evidence(series+".jsonl",cases)
        console.log("  "+series,cases.filter(t=>!t.errors.length).length+"/"+cases.length,"including both drills and Generate")
    }
    const bad=results.filter(t=>t.errors.length)
    assert.equal(bad.length,0,JSON.stringify(bad.map(t=>[t.label,t.errors]).slice(0,8)))
}
