import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {createElement, Fragment} from "react"
import {parse} from "@babel/parser"
import {transformWithOxc} from "vite"

async function checkMarkedDeletionUi() {
    const source = readFileSync("src/platform/ui/form/reference-panels.tsx","utf8")
    const tree = parse(source,{sourceType:"module",plugins:["jsx","typescript"]})
    const body = tree.program.body.filter(node=>node.type!=="ImportDeclaration")
        .map(node=>source.slice((node.declaration ?? node).start,node.end)).join("\n")
    const compiled = (await transformWithOxc(body,"reference-panels.tsx",{jsx:{runtime:"classic"}})).code
    let occurrence, index, effects
    const mounted = new Map()
    const hooks = {
        useState(initial) {
            const slots = occurrence, position = index++
            if (!(position in slots)) slots[position] = initial
            return [slots[position],next=>{slots[position] = typeof next === "function" ? next(slots[position]) : next}]
        },
        useId() { const pos=index++; return occurrence[pos] ??= "mode-"+pos },
        useRef(value) {
            const pos = index++
            return occurrence[pos] ??= {current:value}
        },
        useLayoutEffect(effect) {effects.push(effect)},
        useEffect(effect,deps) {
            const pos = index++, old = occurrence[pos]
            if (old && deps.every((v,i)=>Object.is(v,old.deps[i]))) return
            const slots = occurrence
            slots[pos] = {deps}
            effects.push(()=>{old?.cleanup?.();slots[pos].cleanup=effect()})
        },
    }
    const typeNames = new Map([["10001","item"],["10002","holder"]])
    const marked = {ref:"A",name:"Warehouse item",type:"item",type_id:"10001",version:"3"}
    const sourceHit = {target_ref:"A",source_type_id:"10002",source_type:"holder",source_ref:"B",source_key:null,
        source_presentation:"Holder",source_is_deleted:null,field_path:"lines$[3].sku$",storage_path:["lines$","2","sku$"],
        source_version:"5",recorder_ref:null,blocks_deletion:true}
    const form = {lifetime_signal_$:new AbortController().signal,close$(){log.push(["close"])}}
    const log = []
    let hit = {...sourceHit}, blocked = true, confirm = true
    const tools = {
        async referenceRequest$(_form,req) {
            log.push(["request",req])
            switch(req.action){
                case "types": assert.equal(req.include_ids,true); return [...typeNames].map(([id,name])=>({id,name}))
                case "candidates": return [marked]
                case "find": return req.target==="A" && blocked ? [hit] : []
                case "delete": case "check": return [{...marked,status:blocked ? "cycle" : req.action==="check" ? "ready" : "deleted"}]
                case "replace": blocked=false;return true
                default: throw Error("Unexpected request")
            }
        },
        referenceType$(_form,id){assert.ok(typeNames.has(id));return {description$:typeNames.get(id)}},
        ui_enum_folders_and_items:{folders_and_items$:"both"},
        chooseReference$:async(_form,id,options)=>{assert.ok(typeNames.has(id));assert.equal(options.choice_folders_and_items$,"both");return {ref_guid_$:"A",toString:()=>"Warehouse item"}},
        openReferenceObject$:async(_form,id)=>log.push(["open object",id]),
        openReferenceSource$:async(_form,source)=>log.push(["open source",source]),
        changeReferenceMark$:async(...args)=>log.push(["mark",...args.slice(1)]),
        notifyReferenceWrite$:async(_form,type)=>log.push(["notify",type]),
    }
    const inputs = {React:{createElement,Fragment}, ...hooks,...tools,styles:{},confirmObjectAction$:async()=>confirm}
    const panels = new Function(...Object.keys(inputs),compiled+"\nreturn {FindReferencesPanel,DeletionPanel}")(...Object.values(inputs))

    function children(value) {return value == null ? [] : Array.isArray(value) ? value.flatMap(children) : [value]}
    function label(node) {return typeof node==="string" || typeof node==="number" ? String(node) : children(node?.props?.children).map(label).join("")}
    function screen(Component,props) {
        const nodes=[]
        effects=[]
        function visit(element,path) {
            if (!element || typeof element!=="object") return
            if (typeof element.type==="function") {
                const identity=path+"/"+element.type.name
                if(!mounted.has(identity))mounted.set(identity,[])
                occurrence=mounted.get(identity);index=0
                visit(element.type(element.props),identity)
            } else {
                nodes.push(element)
                children(element.props.children).forEach((child,i)=>visit(child,path+"/"+(child?.key??i)))
            }
        }
        visit({type:Component,props},"root")
        for (const effect of effects) effect()
        return nodes
    }
    const wait = ()=>new Promise(resolve=>setImmediate(resolve))
    let toolbar
    let Component=panels.FindReferencesPanel, props={form$:form,target$:"A"}
    async function view(){screen(Component,props);await wait();return screen(Component,props)}
    async function button(title){
        const nodes=await view()
        if (toolbar && (title==="Check references" || title==="Delete" || title==="Retry deletion" || title==="Close")) {
            if (title==="Check references") {assert.ok(toolbar.canCheck);toolbar.check()}
            else if (title==="Close") {assert.ok(!toolbar.busy);form.close$()}
            else {assert.ok(toolbar.canDelete);assert.equal(toolbar.retry,title==="Retry deletion");toolbar.remove()}
            await wait()
            return
        }
        const item=nodes.find(n=>n.type==="button" && label(n)===title)
        assert.ok(item,"Missing button "+title);assert.ok(!item.props.disabled,"Disabled button "+title)
        item.props.onClick();await wait()
    }
    const requests = action=>log.filter(([name,req])=>name==="request" && req.action===action).map(([,req])=>req)
    assert.ok((await view()).some(n=>n.type==="code" && label(n)==="lines$[3].sku$"))
    assert.ok((await view()).some(n=>n.type==="td" && label(n)==="—"),"An unmarkable source has no Boolean status")
    await button("Holder")
    assert.equal(log.at(-1)[0],"open source")
    await button("Choose object")
    assert.ok((await view()).some(n=>n.type==="strong" && label(n)==="Warehouse item"))

    mounted.clear();Component=panels.DeletionPanel;props={form$:form,bindToolbar$:next=>{toolbar=next}}
    await view()
    const mode=(await view()).filter(n=>n.type==="input" && n.props.type==="radio")[1]
    mode.props.onChange()
    const groupCheck=async()=>children((await view()).find(n=>n.type==="label" && label(n)==="Select group").props.children)
        .find(n=>n.type==="input")
    ;(await groupCheck()).props.onChange({target:{checked:true}})
    assert.equal((await groupCheck()).props.checked,true)
    ;(await groupCheck()).props.onChange({target:{checked:false}})
    assert.equal((await groupCheck()).props.checked,false)
    assert.equal(toolbar.canCheck,false)
    const checkbox=(await view()).find(n=>n.type==="input" && n.props["aria-label"]==="Select Warehouse item")
    checkbox.props.onChange({target:{checked:true}})
    await button("Check references")
    assert.deepEqual(requests("check").at(-1).selected,["A"])
    assert.equal(requests("delete").length,0)
    assert.ok((await view()).some(n=>n.type==="small" && label(n)==="Cyclic reference"))
    await button("Holder")
    assert.ok(!(await view()).some(n=>n.type==="button" && label(n)==="Mark source for deletion"))
    await button("Open source")
    confirm=false;await button("Delete")
    assert.equal(requests("delete").length,0,"Cancel must preserve the database")
    confirm=true;await button("Delete")
    await view();assert.ok(toolbar.retry)
    hit={...sourceHit,source_is_deleted:false}
    await button("Check references");await button("Holder");await button("Mark source for deletion")
    assert.deepEqual(log.find(x=>x[0]==="mark"),["mark","B","5",true])
    await button("Holder");await button("Choose replacement");await button("Replace reference")
    assert.deepEqual(requests("replace").at(-1).hit.storage_path,["lines$","2","sku$"])
    assert.ok((await view()).some(n=>n.props?.role==="status" && label(n).includes("1 ready")))
    await button("Retry deletion")
    assert.ok((await view()).some(n=>n.props?.role==="status" && label(n).includes("1 deleted")))
    await button("Close")
    assert.equal(log.at(-1)[0],"close")
    console.log("PASS reference search, optional mark, record opening, selective control, cycle repair, cancellation and retry")
}

await checkMarkedDeletionUi()
