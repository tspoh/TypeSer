import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import vm from 'node:vm'
import {parse} from '@babel/parser'

function source(path) {
    const text = readFileSync(path,'utf8')
    const declarations = parse(text,{sourceType:'module',plugins:['typescript','jsx']}).program.body.map(n=>n.declaration ?? n)
    return {declarations, extract: node => text.slice(node.start,node.end)}
}
const api = source('src/platform/runtime/persistent-runtime-api.ts')
const form = source('src/platform/ui/form/runtime-form.tsx')
const apiNames = ['strictResponseData$','editLockRequest$','lockDataForEdit_$','unlockDataForEdit_$','renewEditLocks_$']
const methods = ['form_instance_id_$','lock_data_for_edit_$','unlock_data_for_edit_$','on_dispose_$']
const apiCode = apiNames.map(name=>api.extract(api.declarations.find(n=>n.id?.name === name))).join('\n')
const production = form.declarations.find(n=>n.type === 'ClassDeclaration' && n.id?.name === 'RuntimeForm').body.body
const formCode = methods.map(name=>form.extract(production.find(n=>n.key?.name === name))).join('\n')
const requests = [], timers = new Map()
let pending, reply = {ok:1,locked:true}
class Persistent {}
const host = {Persistent, md_persistent:Persistent, savedObject$: obj=>!!obj.ref$?.ref_guid_$, crypto:{randomUUID},
    configurationRequestContext$:type=>({root:type}),
    operationResponseError$:r=>Object.assign(new Error(r.msg), {operation_messages_$:[{text$:r.msg}]}), Error,
    fetchPost:async (url,body,context)=>{
        assert.equal(url,'runtime/edit_lock')
        assert.equal(context.root.code$,2539)
        requests.push({...body})
        return pending ? await pending : reply
    },
    setInterval:(fn,ms)=>{assert.equal(ms,300000); const id=Symbol(); timers.set(id,fn); return id},
    clearInterval:id=>assert(timers.delete(id)),
}
vm.runInNewContext(stripTypeScriptTypes(`${apiCode}
    class TestForm { ${formCode} }
    globalThis.TestForm=TestForm`),host)
const tick = () => new Promise(resolve=>setImmediate(resolve))
function open() {
    const f = new host.TestForm()
    const main = Object.assign(new Persistent(), {metadata_$:{code$:2539},ref$:{ref_guid_$:randomUUID()},version$:7})
    const life = new AbortController()
    Object.assign(f,{parameters$:{main$:main},lifetime_signal_$:life.signal,lifetime_$:{disposers$:new Set()},messages:[],
        show_operation_messages_$(messages) {this.messages.push(...messages)}})
    return {f, close:()=>{life.abort(); for (const dispose of f.lifetime_$.disposers$) dispose(); f.lifetime_$.disposers$.clear()}}
}
const a=open(), b=open()
assert.notEqual(a.f.form_instance_id_$,b.f.form_instance_id_$)
let finish
pending = new Promise(resolve=>{finish=resolve})
const first = a.f.lock_data_for_edit_$()
assert.equal(a.f.lock_data_for_edit_$(),first)
assert.equal(requests.length,1)
finish(reply); pending=undefined
assert.equal(await first,true)
assert.deepEqual(requests[0],{operation:'lock',type_id:'109eb',form_id:a.f.form_instance_id_$,
    key:a.f.parameters$.main$.ref$.ref_guid_$,version:7})
assert.equal(timers.size,1)
Array.from(timers.values())[0](); await tick()
assert.deepEqual(requests.at(-1),{operation:'renew',form_id:a.f.form_instance_id_$})
reply={ok:0,msg:'Locked by Alex since 10:15'}
assert.equal(await b.f.lock_data_for_edit_$(),false)
assert.match(b.f.messages[0].text$,/Alex since 10:15/)
assert.equal(b.f.lifetime_$.disposers$.size,0)
reply={ok:0,msg:'Edit lock expired; acquire it again'}
Array.from(timers.values())[0](); await tick()
assert.equal(timers.size,0)
assert.match(a.f.messages.at(-1).text$,/Edit lock expired/)
reply={ok:1,locked:true}
assert.equal(await a.f.lock_data_for_edit_$(),true)
assert.equal(timers.size,1)
assert.equal(a.f.lifetime_$.disposers$.size,1)
await a.f.unlock_data_for_edit_$()
assert.equal(a.f.lifetime_$.disposers$.size,0)
assert.equal(timers.size,0)
await a.f.lock_data_for_edit_$()
a.close(); await tick()
assert.deepEqual(requests.at(-1),{operation:'unlock',form_id:a.f.form_instance_id_$})
assert.equal(timers.size,0)
const c=open()
pending=new Promise(resolve=>{finish=resolve})
const late=c.f.lock_data_for_edit_$()
c.close(); finish(reply); pending=undefined
assert.equal(await late,false)
assert.deepEqual(requests.at(-1),{operation:'unlock',form_id:c.f.form_instance_id_$})
const count=requests.length
const unsaved=open(); unsaved.f.parameters$.main$.ref$=null
assert.equal(await unsaved.f.lock_data_for_edit_$(),false)
assert.equal(requests.length,count)
console.log('PASS real form methods and runtime/edit_lock wire, owner conflict, heartbeat, manual release, close, in-flight close and unsaved document')
