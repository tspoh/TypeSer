import assert from "node:assert/strict"
import {readFile} from "node:fs/promises"
import {parse} from "@babel/parser"
import {transformWithOxc} from "vite"

async function compile(source) {
    return (await transformWithOxc(source,"fixture.ts")).code
}

// Load the wire ID and inherited-field helpers without initializing the full UI.
async function declaration(file, name) {
    const code = await readFile(new URL("../../../platform/"+file,import.meta.url),"utf8")
    const node = parse(code,{sourceType:"module",plugins:["typescript"]}).program.body
        .map(item => item.declaration).find(d => (d?.id ?? d?.declarations?.[0].id)?.name === name)
    assert.ok(node,name)
    return code.slice(node.start,node.end)
}
const source = [
    'class attr_standard {}',
    await declaration("core/helpers.ts","valuesIncludingInherited"),
    await declaration("core/constants.ts","standardAttributeIds"),
    await declaration("metadata/metadata.ts","metadataFieldId$"),
    (await readFile(new URL("../../../platform/runtime/live-capabilities.ts",import.meta.url),"utf8")).replace(/^import .*$/gm,""),
].join("\n")
const {LiveCapabilities$, TypeCapability, capabilitiesFor$, typeAllows$, SystemCapability, permittedCommands$, allowsAction$, requireAction$} =
    await import("data:text/javascript;base64," + Buffer.from(await compile(source)).toString("base64"))

let identity = "warehouse-user"
const pending = []
const snapshot = (epoch, mask) => ({epoch,types: {42: mask}, commands: {91: mask === 1 ? 0 : 1}, system: 4})
for (const [system, canRebuild, canDelete] of [[15,true,true],[13,true,false],[7,false,true],[5,false,false],[31,false,false]]) {
    const access = new LiveCapabilities$({...snapshot("admin",1),system},() => identity,async () => undefined)
    assert.equal(access.allows$({system$:SystemCapability.recalculateTotals}),canRebuild)
    assert.equal(access.allows$({system$:SystemCapability.deleteMarked}),canDelete)
    access.dispose$()
}
for (const [extra, valid, totals] of [[8,true,true],[16,true,false],[24,true,true],[7,false,false],[-8,false,false],[8.5,false,false],[2147483648,false,false]]) {
    const access = new LiveCapabilities$({...snapshot("extended",3),system:7,system_ext:extra},() => identity,async () => undefined)
    assert.equal(access.allows$({system$:SystemCapability.recalculateTotals}),totals)
    assert.equal(access.allows$({system$:SystemCapability.allFunctions,type$:42,command$:91}),valid)
    access.dispose$()
}
const store = new LiveCapabilities$(snapshot("initial",1),() => identity,
    epoch => new Promise(resolve => pending.push({epoch, resolve})))
const form = {layout_states_$: {manager$: {capabilities$: store}}}
const row = {object_capabilities_$: {mask:3, reason:"Closed period", epoch:"grant"}}
const makeCommands = () => Object.fromEntries(["add_document$","copy_object$","delete_object$","edit_document$","post_object$","view_object$","find_references$"]
    .map(key=>[key,{action$:()=>true}]))
const commands = () => permittedCommands$(form,makeCommands(),42,row)
const show = mask => ({layout_states_$:{manager$:{capabilities$:new LiveCapabilities$(
    {...snapshot("scope",mask),write_scopes:{42:{refs:["second"],field:6,values:["allowed"]}}},
    () => identity, async () => undefined,true)}}})
const disabled = permittedCommands$(show(1),makeCommands(),42)
assert.equal(disabled.view_object$.action$(),true)
assert.equal(disabled.edit_document$.action$,undefined)
assert.equal(disabled.copy_object$.action$,undefined)
assert.equal(disabled.add_document$.action$,undefined)
assert.equal(permittedCommands$(show(0),makeCommands(),42).edit_document$,undefined)
const mixed = show(127)
for (const ref of ["first","second","first"]) {
    const options=permittedCommands$(mixed,makeCommands(),42,undefined,4,false,ref)
    assert.equal(options.add_document$.action$(),true)
    assert.equal(!!options.edit_document$.action$,ref==="second")
    assert.equal(!!options.post_object$.action$,ref==="second")
    assert.equal(!!options.copy_object$.action$,ref==="second")
}
const candidate = {metadata_$:{fields_$:{unit$:{code$:6,name$:"unit$"}}},unit$:{ref_guid_$:"denied"}}
for (const ref_guid_$ of ["first", "second"]) {
    const saved = {...candidate, ref$:{ref_guid_$}, unit$:{ref_guid_$:"allowed"}, object_capabilities_$:{mask:127,epoch:"scope"}}
    const card = permittedCommands$(mixed,{save_object$:{action$:()=>true}},42,saved)
    assert.equal(!!card.save_object$.action$,ref_guid_$==="second")
    assert.equal(allowsAction$(mixed,{type$:42,mask$:TypeCapability.edit,object$:saved}),ref_guid_$==="second")
}
candidate.ref$ = candidate.metadata_$.empty_value_$ = {ref_guid_$:"empty"}
const draft = () => permittedCommands$(mixed,{save_object$:{action$:()=>true}},42,candidate,TypeCapability.create).save_object$
assert.equal(draft().action$,undefined)
candidate.unit$.ref_guid_$="allowed"
assert.equal(draft().action$(),true)
const inherited = Object.create({owner$:{code$:0,name$:"owner$"}, unit$:{code$:6,name$:"unit$"}})
for (const field of [-8,6,999]) {
    const access = new LiveCapabilities$({...snapshot("draft",127),write_scopes:{42:{field,refs:[],values:["allowed"]}}},()=>identity,async()=>undefined)
    const main = {metadata_$:{fields_$:inherited},owner$:{ref_guid_$:"allowed"},unit$:{ref_guid_$:"allowed"}}
    const save = () => access.scopeAllows$({type$:42,mask$:TypeCapability.create,object$:main})
    assert.equal(save(),field!==999)
    main.owner$.ref_guid_$="denied"
    assert.equal(save(),field===6)
    main.unit$.ref_guid_$="denied"
    assert.equal(save(),false)
    access.dispose$()
}
candidate.object_capabilities_$={mask:1,epoch:"scope"}
assert.equal(draft().action$,undefined)
const changes = []
store.subscribe$(() => changes.push(Object.keys(commands())))
assert.deepEqual(Object.keys(commands()),["view_object$","find_references$"])
assert.equal(store.allows$({command$:91}),false)
const grant = store.refresh$()
assert.equal(store.refresh$(),grant,"polls coalesce for this subject")
assert.equal(pending[0].epoch,"initial")
pending.shift().resolve(snapshot("grant",127))
await grant
assert.equal(commands().copy_object$.action$(),true)
assert.equal(commands().post_object$.action$,undefined)
assert.equal(commands().post_object$.tooltip$,"Closed period")
assert.equal(store.allows$({command$:91}),true)
assert.equal(changes.length,1)
const captured = commands().delete_object$.required_capability$
assert.equal(allowsAction$(form,captured),false)
assert.throws(() => requireAction$(form,captured), /Closed period/)
assert.throws(() => requireAction$(form,{...captured,object$: {object_capabilities_$: {mask:1, epoch:"past", reason:"Old reason"}}}), /Access rights have changed/)
assert.throws(() => requireAction$(form,{...captured,object$: {object_capabilities_$: {mask:1, epoch:"grant"}}}), /unavailable for this record/)
row.object_capabilities_$.mask = 127
assert.equal(allowsAction$(form,captured),true)
assert.doesNotThrow(() => requireAction$(form,captured))
const unchanged = store.refresh$()
pending.shift().resolve({epoch:"grant"})
await unchanged
assert.equal(changes.length,1)
for (const failure of [{ok:0,er:"Network error"}, {ok:0,status:503}]) {
    const refresh=store.refresh$(); pending.shift().resolve(failure); await refresh
    assert.equal(store.epoch$(),"grant")
}
const revoke = store.refresh$()
pending.shift().resolve(snapshot("revoke",1))
await revoke
assert.deepEqual(Object.keys(commands()),["view_object$","find_references$"])
assert.equal(allowsAction$(form,captured),false,"a command captured before revocation cannot run")
assert.throws(() => requireAction$(form,captured), /do not have permission/)

const old = store.refresh$()
identity = "different-user"
assert.equal(store.allows$({system$:4}),false)
const switched = store.refresh$()
assert.equal(pending.at(-1).epoch,undefined)
pending.pop().resolve(snapshot("new-identity",1))
await switched
pending.shift().resolve(snapshot("late-admin",127))
await old
assert.equal(store.epoch$(),"new-identity")
assert.equal(store.allows$({type$:42,mask$:TypeCapability.delete}),false)
assert.equal(store.allows$({type$:999}),false)
const invalid = store.refresh$()
pending.shift().resolve({epoch:"broken",types:{42:255},commands:{},system:7})
await invalid
assert.equal(store.allows$({system$:4}),false)
store.dispose$()
assert.equal(pending.length,0)

// Exercise the actual manager subscriptions and builder against a frozen form and a bound tree.
{
    const manager = await readFile(new URL("../../../platform/runtime/app-manager.tsx", import.meta.url), "utf8")
    const part = (first, last) => {
        const from = manager.indexOf(first), to = manager.indexOf(last, from)
        assert.ok(from >= 0 && to > from, first)
        return manager.slice(from,to)
    }
    const setup = part("function navigationCommands$(", "function NavigationToggle$(") +
        part("const commands$ = configurationCommands$(configuration$)", "const refreshAccess$ =")
    class Persistent {}
    class Catalog extends Persistent {}
    class Example extends Catalog {static code$ = 42; static navigation_text$ = "Details"}
    const rights = (epoch, mask, command) => ({epoch, types:{42:mask}, commands:{91:command}, system:0})
    let next = rights("1",3,1), visible = true, fail = false, builds = 0, calls = 0
    const access = new LiveCapabilities$(next, () => "user", async () => next)
    const tree = []
    tree.addLast = fields => {
        const row = {...fields, children:{iterate:()=>[]}, delete:()=>tree.splice(tree.indexOf(row),1)}
        tree.push(row)
        return row
    }
    const labels = () => tree.map(row => row.presentation$)
    const observer = () => ({
        invalidated:0, refreshed:0,
        invalidate_form_items_$(){this.invalidated++},
        refresh_object_capabilities_$(){this.refreshed++},
    })
    const open = observer(), owner = observer()
    const managerForm = {
        layout_states_$:{manager$:{capabilities$:access}}, nav_tree$:tree, items$:{NavigationTree_$:{}},
        invalidate_form_items_$:()=>owner.invalidate_form_items_$(), refresh_object_capabilities_$:()=>owner.refresh_object_capabilities_$(),
    }
    const deps = {
        form:managerForm, access$:access, configuration$:{children:{Example}}, configurationClasses$:[Example],
        configurationCommands$:()=>{builds++;return [{code$:91,visible_for$:()=>visible}]},
        homeForm$:{description$:"Home",icon$:1}, typeAllows$, TypeCapability, managedForms:()=>[open],
        commandCategory$:()=>1, sys_command_group_category:{navigation$:1}, commandGroup$:()=>undefined,
        serviceCommand$:()=>false, commandTitle$:()=>"Command", commandRequirement$:cmd=>({command$:cmd.code$}),
        formCommandContext$:form$=>({form$}), md_command:class {}, md_subsystem:class {}, md_form:class {},
        md_catalog:Catalog, md_report:class {}, md_document:class {}, md_exchange_plan:class {}, md_chart_of_accounts:class {}, md_characteristic_type_plan:class {}, md_persistent:Persistent,
        isSubtype$:(type,base)=>type.prototype instanceof base, isRegisterClass$:()=>false, isEmptySubsystem$:sub=>!sub,
        includeInNavigation$:()=>true, compareNavigationOrder$:()=>0, listPresentation$:type=>type.name,
        routeForClass$:type=>{
            if (fail && type === Example) throw new Error("Failed after Home and Command")
            return type === Example ? "/example" : "/home"
        },
    }
    new Function(...Object.keys(deps), '"use strict";'+await compile(setup))(...Object.values(deps))
    Object.freeze(managerForm)
    const stable = managerForm.configuration_commands_$
    assert.equal(stable[0].code$,91)
    access.subscribe$(()=>calls++)
    const apply = async (update,expected) => {
        next = update
        await access.refresh$()
        assert.deepEqual(labels(),expected)
        assert.equal(managerForm.configuration_commands_$,stable)
        assert.equal(builds,1)
    }
    const all = ["Home","Command","Example"]
    const original = tree[0]
    await apply(rights("2",1,1),all)
    assert.equal(tree[0],original,"edit-only changes do not rebuild the menu")
    await apply(rights("3",0,1),["Home","Command"])
    assert.equal(managerForm.items$.NavigationTree_$.fixed_row_height$,28)
    await apply(rights("4",0,0),["Home"])
    await apply(rights("5",1,0),["Home","Example"])
    assert.equal(managerForm.items$.NavigationTree_$.fixed_row_height$,42)
    await apply(rights("6",1,1),all)
    visible = false
    await apply(rights("7",1,1),["Home","Example"])
    visible = true
    await apply(rights("8",0,1),["Home","Command"])
    const old = [...tree], errors = [], report = console.error
    try {
        console.error = (message,error)=>errors.push(error)
        fail = true
        await apply(rights("9",1,1),["Home","Command"])
    } finally {
        fail = false
        console.error = report
    }
    assert.equal(errors.length,1)
    assert.match(errors[0].message,/Failed after Home/)
    assert.ok(old.every((row,index)=>row === tree[index]),"rollback retains the user's original rows")
    assert.equal(access.allows$({type$:42}),true)
    await apply({epoch:"9"},all)
    const recovered = tree[0]
    await apply({epoch:"9"},all)
    assert.equal(tree[0],recovered)
    assert.equal(calls,8)
    for (const target of [owner,open]) assert.deepEqual([target.invalidated,target.refreshed],[8,8])
    access.dispose$()
}
console.log("PASS frozen manager, live type and command rights, menu rollback and isolated retry")

// Rendering the row menu needs only type rights. Read the current object on invocation.
const viewSource = await readFile(new URL("../../../platform/query/dynamic-view-ui.tsx",import.meta.url),"utf8")
const declarations = parse(viewSource,{sourceType:"module",plugins:["typescript","jsx"]}).program.body
const rowCommands = declarations.find(node => node.id?.name === "persistentObjectCommands$")
assert.ok(rowCommands)
const commandSource = await compile(viewSource.slice(rowCommands.start,rowCommands.end))
class Document {}
class StandardField {}
class Receipt extends Document {}
Receipt.code$ = 42
Receipt.fields_$ = {is_deleted$:new StandardField()}
let reads = 0, deletions = 0, postings = 0
const errors = [], confirmations = []
const object = {object_capabilities_$:{mask:3,reason:"A later inventory closed the warehouse.",epoch:"current"},
    delete_$: async () => {deletions++}, write_$: async () => {postings++}}
const ref = {metadata_$:Receipt,get_object_$: async () => {reads++; return object}}
const session = new LiveCapabilities$(snapshot("current",127),() => "tester",async () => ({epoch:"current"}))
const list = {form$:{parameters$:{},layout_states_$:{manager$:{capabilities$:session}},lifetime_signal_$:new AbortController().signal},current_data$:{ref$:ref}}
const modes = {post$: {}, undo$: {}, save$: {}}
const statusSource = await compile((await Promise.all(["changeObjectStatus$", "documentWriteMode$", "writeObjectStatus$"]
    .map(name => declaration("runtime/persistent-standard-commands.ts",name)))).join("\n"))
const writeStatus = Function("sys_document_write_mode","postingField$","attr_standard","md_persistent",
    statusSource+";return writeObjectStatus$")(modes, () => ({name$: "posted"}), StandardField, {writePending_$: row=>!!row.saving})
const busy = {metadata_$:Receipt,posted:false,saving:true,async write_$(options){
    assert.equal(this.posted,false)
    assert.equal(options.document_write_mode$,modes.post$)
    throw Error("Another write command is in progress.")
}}
await assert.rejects(writeStatus(busy,"post"),/in progress/)
assert.equal(busy.posted,false)
const inputs = {
    writeObjectStatus$: writeStatus, requireFilledForPosting$: () => {},
    standardObjectCommand$: (title$, action$) => ({title$,action$}),
    persistentObjectForm$: () => ({manager$:{run_long_operation_$: load => load()}}),
    withObjectCommandErrors$: async (_, run, title) => {try {await run()} catch (e) {errors.push([title,e.message])}},
    confirmObjectAction$: async (_, prompt) => {confirmations.push(prompt); return false},
    requireAction$, TypeCapability, allowsAction$, capabilitiesFor$, typeAllows$: (_, requirement) => session.allows$(requirement),
    sys_ui_picture:{adjust_value$: picture => picture}, addIcon:{}, editIcon:{body:"pencil"}, viewIcon:{body:"eye"}, markForDeletionIcon:{body:"mark"}, restoreMarkedIcon:{body:"restore"}, md_document:Document,
    md_characteristic_type_plan:class {}, attr_standard:StandardField, isRef$: value => value === ref,
    createGroupSupported$: () => false, postingField$: () => ({name$:"posted$"}),
    ui_enum_current_row_use:{use$:1}, keyNames$:new Proxy({},{get:(_, key) => key}),
}
const makeRowCommands = Function(...Object.keys(inputs),commandSource + "\nreturn persistentObjectCommands$")(...Object.values(inputs))
const rowMenu = () => makeRowCommands(list,Receipt,false)
rowMenu()
const offered = rowMenu()
assert.equal(offered.toggle_deletion_mark$.picture$.icon$.body,"mark")
list.current_data$.is_deleted$=true
assert.equal(rowMenu().toggle_deletion_mark$.picture$.icon$.body,"restore")
list.current_data$.is_deleted$=false
assert.equal(reads,0,"building or reopening the menu must not fetch a row")
for (const key of ["delete_object$","toggle_deletion_mark$","post_object$"]) await offered[key].action$()
assert.deepEqual(errors,["Delete permanently","Mark for deletion","Post"].map(title => [title,object.object_capabilities_$.reason]))
assert.equal(reads,3)
assert.equal(confirmations.length,0,"a denied row never asks for confirmation")
assert.equal(deletions + postings,0)
object.object_capabilities_$.mask=127
await offered.delete_object$.action$()
assert.equal(reads,4,"the next click reads current rights even for the same row")
assert.equal(confirmations.length,1)
assert.equal(deletions,0,"cancelling the permitted deletion leaves the object intact")
list.current_data$ = undefined
await offered.delete_object$.action$()
assert.equal(reads,4,"a captured command cannot run against a different selection")

const openFunctions = ["openCurrentDynamicViewRow$", "openPersistentObjectForm$"].map(name => {
    const fn = declarations.find(node => node.id?.name === name)
    return viewSource.slice(fn.start,fn.end)
}).join("\n")
const opened = []
const openInputs = {...inputs, md_persistent:Document, hasReferenceObjectForm$: type => type.prototype instanceof Document, md_independent_info_register:class {},
    isRecorderRegister$: type => {assert.equal(type,Receipt); return false},
    persistentEditorParameters$: main$ => ({main$}),
    persistentObjectForm$: () => ({manager$:{run_long_operation_$: load => load()},form$:{open_$: async params => {opened.push(params)}}}),
}
const openRow = Function(...Object.keys(openInputs),await compile(openFunctions) + "\nreturn openCurrentDynamicViewRow$")(...Object.values(openInputs))
list.current_data$ = {ref$:ref}
list.data_path$ = {main_table$:Receipt}
for (const readOnly of [true,false]) {
    list.object_forms_read_only_$ = readOnly
    object.object_capabilities_$.mask = TypeCapability.view
    assert.equal(await openRow(list),true,"view rights suffice to open a restricted record")
    assert.equal(opened.at(-1).read_only$,readOnly,"the source list's mode is passed to the card")
    assert.equal(opened.at(-1).main$,object,"the form retains the server's record-level rights")
}
ref.ref_guid_$ = "second"
object.object_capabilities_$ = {mask:127,epoch:"scope"}
const scope = refs => new LiveCapabilities$(
    {...snapshot("scope",127),write_scopes:{42:{refs}}},()=> "tester",async()=>undefined)
list.form$.layout_states_$.manager$.capabilities$ = scope(["second"])
let confirmedDeletion = false
const changing = {...inputs, confirmObjectAction$: async () => {
    confirmedDeletion = true
    list.form$.layout_states_$.manager$.capabilities$ = scope([])
    return true
}}
const confirmed = Function(...Object.keys(changing),commandSource + "\nreturn persistentObjectCommands$")(...Object.values(changing))
await confirmed(list,Receipt,false).delete_object$.action$()
assert.equal(deletions,0)
assert.equal(errors.length,4)
assert.equal(confirmedDeletion,true)
assert.match(errors.at(-1)[1],/unavailable for this record/)
object.ref$ = ref
for (const showUnavailable of [false,true]) {
    const access = new LiveCapabilities$(snapshot("current",127),()=>"tester",async()=>undefined,showUnavailable)
    list.form$.layout_states_$.manager$.capabilities$ = access
    for (const current of [undefined, {}]) {
        list.current_data$ = current
        assert.deepEqual(Object.keys(makeRowCommands(list,Receipt,false)), ["add_document$"])
        assert.equal(makeRowCommands(list,Receipt,true).view_object$, undefined)
    }
    list.current_data$ = {ref$:ref}
    const inspection = makeRowCommands(list,Receipt,true)
    assert.equal(inspection.view_object$.picture$.icon$,inputs.viewIcon)
    assert.equal(typeof inspection.view_object$.action$,"function")
    assert.equal(inspection.edit_document$?.picture$.icon$,showUnavailable ? inputs.editIcon : undefined)
    assert.equal(inspection.edit_document$?.action$,undefined)
    assert.equal(rowMenu().edit_document$.picture$.icon$,inputs.editIcon)
    for (const mode of ["denied","allowed","revoked","selection"]) {
        list.current_data$ = {ref$:ref}
        object.object_capabilities_$ = {mask:mode==="denied"?1:3,epoch:"current"}
        let copies=0, opens=0
        const deps = {...inputs, copyPersistentDraft$: async source => {
            copies++
            if(mode==="revoked") source.object_capabilities_$.mask=1
            if(mode==="selection") list.current_data$=undefined
            return {}
        }, openPersistentObjectForm$:()=>{opens++}}
        const menu = Function(...Object.keys(deps),commandSource+"\nreturn persistentObjectCommands$")(...Object.values(deps))
        const start=reads
        const command = permittedCommands$(list.form$,menu(list,Receipt,false),42,undefined,4,false,ref.ref_guid_$).copy_object$
        assert.equal(reads,start)
        const card = permittedCommands$(list.form$,makeCommands(),42,object)
        assert.equal(!!card.copy_object$.action$,mode!=="denied")
        await command.action$()
        assert.equal(reads,start+1)
        assert.equal(copies,mode==="denied"?0:1)
        assert.equal(opens,mode==="allowed"?1:0)
    }
    access.dispose$()
}
list.current_data$ = {ref$:ref}
list.form$.layout_states_$.manager$.capabilities$ = session
object.posted = true
object.metadata_$ = Receipt
object.object_capabilities_$.mask = 127
let singleMode
object.write_$ = async options => {singleMode = options.document_write_mode$}
await rowMenu().post_object$.action$()
assert.equal(singleMode, modes.post$)
session.dispose$()
console.log("PASS row commands load rights on click, explain refusals and preserve confirmation for allowed deletion")

// Exercise the bulk executor against staged records. None of these operations reach a database.
const bulkSource = await readFile(new URL("../../../platform/query/dynamic-view-bulk-commands.ts",import.meta.url),"utf8")
const bulkBody = await compile(bulkSource.replace(/^import .*$/gm,"").replace("export function","function"))
const skipped = []
const batchForm = {show_operation_messages_$: messages => skipped.push(...messages), Form$:{}, parameters$:{}, lifetime_signal_$:new AbortController().signal}
let granted = true, answer = false, failedRow, revokeAfter, processed, failure
const prompts = [], writes = []
const filled = []
const batch = Function("requireFilledForPosting$","allowsAction$","showStandardCommand$","requireAction$","TypeCapability","attr_standard","postingField$","standardObjectCommand$",
    "confirmObjectAction$","withObjectCommandErrors$","objectMarked$","objectPosted$","writeObjectStatus$","keyNames$",
    bulkBody+";return bulkObjectCommands$")(
    obj => filled.push(obj.id), () => granted, () => false, requireAction$, TypeCapability, class Standard {}, () => true,
    (title$,action$) => ({title$,action$}), (_,prompt) => {prompts.push(prompt);return answer},
    async (_,run) => {try {await run()} catch(err){failure = err.message}}, obj => obj.marked, obj => obj.posted,
    writeStatus, {predefined_name$:"predefined"})
const records = ["one","two","three"].map(id => ({id, metadata_$:Receipt, posted:false, async write_$(options) {
    assert.equal(options.document_write_mode$,modes.post$)
    if (id === failedRow) throw Error("write failed")
    writes.push(id)
    if (id === revokeAfter) granted=false
}}))
const references = records.map(record => ({get_object_$:async () => record, id:record.id, ref_guid_$:record.id}))
let listWritable = true
let progress
const options = () => batch(batchForm,{code$:42,fields_$:{}},references, () => listWritable, run => run(), result => {
    progress=result
    processed=references.filter(ref=>result.written$.includes(ref)||result.skipped$.includes(ref)).map(ref=>ref.id)
})
const post = () => options().find(o=>o.key$==="post").command$.action$()
assert.ok(!options().some(o=>o.key$==="mark"),"deletion marking remains optional")
await post()
assert.deepEqual(writes,[],"cancelled group confirmation performs no writes")
answer=true
records[0].object_capabilities_$={mask:1,reason:"Closed period"}
await post()
assert.match(failure,/0 of 3 processed\. Closed period/)
assert.deepEqual(writes,[])
delete records[0].object_capabilities_$
failedRow="two"
await post()
assert.deepEqual(filled,["one","two"])
assert.deepEqual(processed,["one"])
assert.equal(records[1].posted,false,"failed write restores the row draft")
assert.match(failure,/1 of 3 processed.*write failed/)
failedRow=undefined
revokeAfter="two"
await post()
assert.deepEqual(processed,["one","two"])
assert.deepEqual(progress,{written$:[references[1]],skipped$:[references[0]],remaining$:[references[2]]})
assert.deepEqual(writes,["one","two"],"retry skips a record already posted")
assert.match(failure,/2 of 3 processed.*no longer available/)
assert.deepEqual(options(),[],"revoked type commands disappear")
granted=true
const previouslyOffered = options().find(option=>option.key$==="unpost").command$
listWritable=false
assert.deepEqual(options(),[],"a read-only dynamic list offers no mutating bulk commands")
await previouslyOffered.action$()
assert.deepEqual(writes,["one","two"],"switching the list to read-only also guards a command captured before the switch")
listWritable=true
assert(skipped.some(m=>m.text$.includes("Skipped one")))
const beforeRepost = writes.length
revokeAfter = undefined
for (const record of records) record.posted = true
let remaining = [...references, references[0]]
const repost = () => batch(batchForm,{code$:42,fields_$:{}},remaining,() => true,run => run(), result => {
    remaining = result.remaining$
}).find(o=>o.key$==="repost").command$.action$()
failedRow="two"
await repost()
assert.deepEqual(remaining.map(r=>r.id),["two","three"])
assert.match(failure,/1 written, 0 skipped, 2 remaining/)
failedRow=undefined
await repost()
assert.deepEqual(writes.slice(beforeRepost),["one","two","three"])
remaining = references
records[1].posted=false
await repost()
assert.deepEqual(writes.slice(beforeRepost+3),["one","three"])
const refusals=[]
for (const record of records) {
    record.posted=false
    record.write_$=async () => {refusals.push(record.id);throw Error("Write refused")}
}
processed=undefined
await post()
assert.deepEqual(refusals,["one"])
assert.deepEqual(processed,[])
assert.match(failure,/^0 of 3 processed\. Write refused 0 written, 0 skipped, 3 remaining\./)
assert(records.every(r=>!r.posted))
batchForm.Form$.read_only$=true
assert.deepEqual(options(),[],"read-only forms offer no mutating bulk commands")
console.log("PASS bulk confirmation, optional marking, partial failure, retry and permission revocation")
console.log("PASS live command visibility, row reasons, revocation, subject changes, malformed and late responses")

for (const status of [401,403]) {
    const denied = new LiveCapabilities$(snapshot("authorized",127),()=>"same",async()=>({ok:0,status}))
    await denied.refresh$()
    assert.equal(denied.epoch$(),"")
}
