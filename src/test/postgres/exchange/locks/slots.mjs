import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {driver,op,update} from './number-driver.mjs';
import {numberingModel} from './number-model.mjs';
import {controlModel,standalone} from './controls.mjs';
import {group} from './periodic.mjs';
import {pair,pass,prepare,attempt} from './attempt.mjs';

const projected=(column,table,id)=>`SELECT coalesce(json_agg(slot ORDER BY slot),'[]') FROM ${table} WHERE ${column}=${k.lit(id)};`;
const seats=clients=>Promise.all(clients.slice(0,2).map(async c=>Number(await c.query(
    'SELECT id FROM pg_stat_get_backend_idset() id WHERE pg_stat_get_backend_pid(id)=pg_backend_pid();'))));
async function collision(o,query){
    const rows=JSON.parse(await o.query(`SELECT json_agg(json_build_array(id,bucket) ORDER BY id) FROM (${query}) x;`));
    assert(rows.length>=9);
    for(const [left,h] of rows)for(const [right,s] of rows)if(left!==right && h===s)return {left,right,bucket:h};
    assert.fail('Nine candidates must share at least one of eight hash buckets');
}

async function siblings(clients,out,observe,d,name,commitA){
    const [,,o]=clients;
    const parent=name==='parent',table='probe_'+name;
    const guard=parent?'a_hierarchy_membership':'a_owner_membership';
    const prefix=(parent?'P':'O')+Number(commitA);
    const leader=key=>d.one(op(parent?table:'test_partner',{code:key,...parent?{is_group:true}:{}}),key);
    const from=await leader(prefix+'src'),to=await leader(prefix+'dst');
    const ids=new Map();
    for(let i=0;i<9;i++){
        const code=prefix+'c'+i;
        const row=await d.one(op(table,{[name]:from.ref,code}),code);
        ids.set(row.ref,row);
    }
    const old=await collision(o,`SELECT ref$ AS id,(hashtext(ref$::text)&7) AS bucket FROM ${table} WHERE ${name}$=${k.lit(from.ref)}`);
    const move=id=>op(table,update(ids.get(id),{[name]:to.ref,code:ids.get(id).saved.code$}));
    const [l,r,after,p]=await d.duel('siblings.'+prefix,move(old.left),move(old.right),commitA,'P');
    const holders=await seats(clients);
    assert.notEqual(holders[0],holders[1]);
    const actual=JSON.parse(await o.query(projected(name,guard,to.ref)));
    out.add('siblings',{name,old,commitA,holders,actual,result:p.result});
    if(!observe)assert.deepEqual(actual,holders.slice(commitA?0:1).sort((a,b)=>a-b));
    assert.equal(after.index.filter(n=>n.scope_key===to.ref).length,Number(commitA)+1);
    for(const item of [l,r])assert.equal(item.index.scope_key,to.ref);
    await d.one(op(table,{[name]:to.ref},{prefix:'Q-',width:3}),'Q-001');
}

async function master(clients,out,observe,d,commitA){
    const [a,,o]=clients;
    const code='M'+Number(commitA);
    const obj=await d.one(op('test_partner',{code}),code);
    const row=i=>({1:i,2:obj.ref,3:'K',4:17});
    const seed=Array.from({length:9},(_,i)=>row(code+'g'+i));
    await a.query(`SELECT ${group('test_sort',...seed)};`);
    const old=await collision(o,`SELECT org$ AS id,(hashtext(to_jsonb(r)::text)&7) AS bucket FROM test_sort r WHERE partner$=${k.lit(obj.ref)}`);
    const [l,r,p]=await pair(clients,out,'siblings.'+code,group('test_sort',row(old.left)),group('test_sort',row(old.right)),
        'P',{commitA,observe,category:'master'});
    pass(l);pass(r);
    const holders=await seats(clients);
    const actual=JSON.parse(await o.query(projected('master_ref','a_register_master_guard',obj.ref)));
    out.add('siblings',{name:'master',old,commitA,holders,actual,result:p.result});
    if(!observe)assert.deepEqual(actual,holders.toSorted((a,b)=>a-b));
    assert.equal(await o.query(`SELECT count(*),sum(value$)::int FROM test_sort WHERE partner$=${k.lit(obj.ref)};`),'9|153');
}

async function stale(clients,out,d,kind){
    const [a,b,o]=clients;
    const parent=kind==='parent',master=kind==='master';
    const lead=parent?'probe_parent':'test_partner';
    const code='T'+kind;
    const main=await d.one(op(lead,{code,...parent?{is_group:true}:{}}),code);
    const table=master?'test_sort':'probe_'+kind;
    const column=master?'partner':kind;
    const save=master?group(table,{1:code,2:main.ref,3:'X',4:3}):op(table,{[kind]:main.ref,code});
    const remove=`pg_temp.delete_obj(${k.lit(lead)},${k.lit(main.ref)})`;
    const count=`SELECT count(*) FROM ${table} WHERE ${column}$=${k.lit(main.ref)};`;
    const entry=await k.startTx(b,'repeatable read');
    assert.equal(await b.query(count),'0');
    const saved=await a.query(`SELECT ${save};`);
    assert.equal(await o.query(count),'1',saved);
    const before=await k.fingerprint(o);
    const attempt1=await k.operation(b,attempt(remove));
    const failure=JSON.parse(attempt1.value);
    await k.release(b);
    assert.equal(await k.fingerprint(o),before);
    assert.equal(failure.state,'40001',JSON.stringify(failure));
    const fresh=await k.startTx(b,'repeatable read');
    const retry=await k.operation(b,attempt(remove));
    const result=JSON.parse(retry.value);
    const success=!result.state;
    await k.release(b,success);
    const left=Number(await o.query(count));
    out.add('delete-master',{kind,entry,saved,before,attempt1,fresh,retry,left});
    console.log('stale',kind,failure.state,result.state??result.replies[0],left);
    assert(success,JSON.stringify(result));
    assert.equal(result.replies[0],'true');
    assert.equal(left,0);
}

export async function siblingTrials(e,out,observe){
    await k.withClients(e,3,async(...clients)=>{
        const d=await driver(clients,out,'siblings',observe);
        await prepare(...clients.slice(0,2));
        for(const commitA of [false,true]){
            for(const kind of ['owner','parent'])await siblings(clients,out,observe,d,kind,commitA);
            await master(clients,out,observe,d,commitA);
        }
        for(const kind of ['owner','parent','master'])await stale(clients,out,d,kind);
        await d.audit();
    });
}

export async function slots(t,out,{observe}){
    const model=await controlModel(false,false,false,{transform:numberingModel});
    await standalone(t,model,false,e=>siblingTrials(e,out,observe));
}
