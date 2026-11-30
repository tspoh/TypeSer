import assert from "node:assert/strict"
import {readFile} from "node:fs/promises"
import {stripTypeScriptTypes} from "node:module"
import {parse} from "@babel/parser"

const source = await readFile(new URL("../../../platform/runtime/live-capabilities.ts",import.meta.url),"utf8")
const {LiveCapabilities$, TypeCapability, permittedCommands$, allowsAction$, requireAction$} =
    await import("data:text/javascript;base64," + Buffer.from(stripTypeScriptTypes(source,{mode: "transform"})).toString("base64"))

let identity = "warehouse-user"
const pending = []
const snapshot = (epoch, mask) => ({epoch,types: {42: mask}, commands: {91: mask === 1 ? 0 : 1}, system: 4})
const store = new LiveCapabilities$(snapshot("initial",1),() => identity,
    epoch => new Promise(resolve => pending.push({epoch, resolve})))
const form = {layout_states_$: {manager$: {capabilities$: store}}}
const row = {object_capabilities_$: {mask:3, reason:"Closed period", epoch:"grant"}}
const makeCommands = () => Object.fromEntries(["add_document$","copy_object$","delete_object$","edit_document$","post_object$","view_object$","find_references$"]
    .map(key=>[key,{action$:()=>true}]))
const commands = () => permittedCommands$(form,makeCommands(),42,row)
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

// Rendering the row menu needs only type rights. Read the current object on invocation.
const viewSource = await readFile(new URL("../../../platform/query/dynamic-view-ui.tsx",import.meta.url),"utf8")
const declarations = parse(viewSource,{sourceType:"module",plugins:["typescript","jsx"]}).program.body
const rowCommands = declarations.find(node => node.id?.name === "persistentObjectCommands$")
assert.ok(rowCommands)
const commandSource = stripTypeScriptTypes(viewSource.slice(rowCommands.start,rowCommands.end))
class Document {}
class StandardField {}
class Receipt extends Document {}
Receipt.code$ = 42
Receipt.fields_$ = {is_deleted$:new StandardField()}
let reads = 0, deletions = 0, postings = 0
const errors = [], confirmations = []
const object = {object_capabilities_$:{mask:3,reason:"A later inventory closed the warehouse.",epoch:"current"},
    delete_$: async () => {deletions++}, write_$: async () => {postings++}}
const ref = {get_object_$: async () => {reads++; return object}}
const session = new LiveCapabilities$(snapshot("current",127),() => "tester",async () => ({epoch:"current"}))
const list = {form$:{parameters$:{},layout_states_$:{manager$:{capabilities$:session}},lifetime_signal_$:new AbortController().signal},current_data$:{ref$:ref}}
const inputs = {
    standardObjectCommand$: (title$, action$) => ({title$,action$}),
    persistentObjectForm$: () => ({manager$:{run_long_operation_$: load => load()}}),
    withObjectCommandErrors$: async (_, run, title) => {try {await run()} catch (e) {errors.push([title,e.message])}},
    confirmObjectAction$: async (_, prompt) => {confirmations.push(prompt); return false},
    requireAction$, TypeCapability, typeAllows$: (_, requirement) => session.allows$(requirement),
    sys_ui_picture:{adjust_value$: picture => picture}, addIcon:{}, editIcon:{}, markForDeletionIcon:{body:"mark"}, restoreMarkedIcon:{body:"restore"}, md_document:Document,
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
    persistentEditorParameters$: main$ => ({main$}),
    persistentObjectForm$: () => ({manager$:{run_long_operation_$: load => load()},form$:{open_$: async params => {opened.push(params)}}}),
}
const openRow = Function(...Object.keys(openInputs),stripTypeScriptTypes(openFunctions) + "\nreturn openCurrentDynamicViewRow$")(...Object.values(openInputs))
list.current_data$ = {ref$:ref}
list.data_path$ = {main_table$:Receipt}
for (const readOnly of [true,false]) {
    list.object_forms_read_only_$ = readOnly
    object.object_capabilities_$.mask = TypeCapability.view
    assert.equal(await openRow(list),true,"view rights suffice to open a restricted record")
    assert.equal(opened.at(-1).read_only$,readOnly,"the source list's mode is passed to the card")
    assert.equal(opened.at(-1).main$,object,"the form retains the server's record-level rights")
}
session.dispose$()
console.log("PASS row commands load rights on click, explain refusals and preserve confirmation for allowed deletion")

// Exercise the bulk executor against staged records. None of these operations reach a database.
const bulkSource = await readFile(new URL("../../../platform/query/dynamic-view-bulk-commands.ts",import.meta.url),"utf8")
const bulkBody = stripTypeScriptTypes(bulkSource.replace(/^import .*$/gm,"").replace("export function","function"), {mode:"transform"})
const batchForm = {Form$:{}, parameters$:{}, lifetime_signal_$:new AbortController().signal}
let granted = true, answer = false, failedRow, revokeAfter, processed, failure
const prompts = [], writes = []
const batch = Function("typeAllows$","requireAction$","TypeCapability","attr_standard","postingField$","standardObjectCommand$",
    "confirmObjectAction$","withObjectCommandErrors$","objectMarked$","objectPosted$","changeObjectStatus$","keyNames$",
    bulkBody+";return bulkObjectCommands$")(
    () => granted, requireAction$, TypeCapability, class Standard {}, () => true,
    (title$,action$) => ({title$,action$}), (_,prompt) => {prompts.push(prompt);return answer},
    async (_,run) => {try {await run()} catch(err){failure = err.message}}, obj => obj.marked, obj => obj.posted,
    (obj,op) => {const was=obj.posted;obj.posted=op==="post";return () => {obj.posted=was}}, {predefined_name$:"predefined"})
const records = ["one","two","three"].map(id => ({id, posted:false, async write_$() {
    if (id === failedRow) throw Error("write failed")
    writes.push(id)
    if (id === revokeAfter) granted=false
}}))
const references = records.map(record => ({get_object_$:async () => record, id:record.id}))
let listWritable = true
const options = () => batch(batchForm,{code$:42,fields_$:{}},references, () => listWritable, run => run(), done => {processed=done.map(r=>r.id)})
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
assert.deepEqual(processed,["one"])
assert.equal(records[1].posted,false,"failed write restores the row draft")
assert.match(failure,/1 of 3 processed.*write failed/)
failedRow=undefined
revokeAfter="two"
await post()
assert.deepEqual(processed,["one","two"])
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
batchForm.Form$.read_only$=true
assert.deepEqual(options(),[],"read-only forms offer no mutating bulk commands")
console.log("PASS bulk confirmation, optional marking, partial failure, retry and permission revocation")
console.log("PASS live command visibility, row reasons, revocation, subject changes, malformed and late responses")

for (const status of [401,403]) {
    const denied = new LiveCapabilities$(snapshot("authorized",127),()=>"same",async()=>({ok:0,status}))
    await denied.refresh$()
    assert.equal(denied.epoch$(),"")
}
