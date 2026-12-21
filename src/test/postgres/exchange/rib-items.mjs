import assert from 'node:assert/strict';
import {pair,json} from './lab.mjs';
import {lit} from './stand.mjs';
import {convert,evidence,fields} from './checks.mjs';
import {balance,docFields,docType,stock} from './sets.mjs';
import {entry,rates} from './groups.mjs';

// Replay each direction on a fresh pair of databases. The token identifies
// a fixture row only. Decisions come from the configured callback, never a file.
const objects=['cat','mark','doc','post','rows','full','empty'];
const policies=['auto','accept','ignore','autoBack','acceptBack','ignoreBack'];
const cases=['none','pending','held','acked','docPending','docHeld','rowsPending','rowsHeld'];
const tables={C:'test_partner',D:docType,S:stock,R:rates};
const categories={cat:'C',mark:'C',doc:'DS',post:'DS',rows:'S',full:'R',empty:'R'};
function makeCases(group) {
    const result=[];
    for(const [i,scenario] of objects.entries()){
        const independent=categories[scenario]==='R';
        if(group!=='without'&&independent!==(group==='independent'))continue;
        const rules=group==='without'?['noHandler']:policies.slice(0,independent?6:5);
        for(const [j,rule] of rules.entries())for(const [k,state] of cases.entries()){
            if(k>=4&&scenario!=='post')continue;
            result.push({token:`${j+1}${i+1}${k+1}`,scenario,state,rule});
        }
    }
    return result;
}

function write(e,items,stage){
    const seed=stage==='seed',send=stage==='make';
    const commands=[];
    for(const {scenario,token,state,ref} of items){
        if(!seed&&!send&&!state.toLowerCase().endsWith(stage))continue;
        const value=seed?10:send?30:20;
        const initial='I'+token,local='L'+token;
        const doc=scenario==='doc'||scenario==='post'||scenario==='rows';
        const table=doc?docType:tables.C;
        const save=data=>{
            const version=seed?'':`||jsonb_build_object('-16',(SELECT version$ FROM ${table} WHERE ref$=${lit(ref)}))`;
            commands.push(`pg_temp.write_obj(${lit(table)},${json(data)}${version})`);
        };
        if(scenario==='full'||scenario==='empty'){
            const erase=send&&scenario==='empty';
            const rows=['X','Y'].map((k,i)=>entry(token,k,erase?undefined:value+i+1));
            commands.push(`pg_temp.group_rows('test_rates',${json(rows)},'${erase?'delete':'write'}')`);
        }else if(send&&scenario==='mark'){
            save(fields(token,state==='acked'?local:initial,ref,{'-9':true}));
        }else if(send&&scenario!=='rows'){
            commands.push(`pg_temp.delete_obj(${lit(table)},${lit(ref)})`);
        }else if(!doc){
            save(fields(token,seed?initial:local,ref));
        }else{
            if(seed||scenario!=='rows'&&!state.startsWith('rows')){
                save(docFields(token,seed?initial:local,ref,scenario!=='doc'));
            }
            if(scenario!=='doc'&&(seed||!state.startsWith('doc'))){
                const id=seed?`(SELECT ref$ FROM test_document WHERE code$=${lit(token)})`:lit(ref);
                // Both the set filter and the ordinary row refer to the initial document.
                const rows=send?`'[]'::jsonb`:`jsonb_build_array(${json(balance(ref,value,'W'))}||jsonb_build_object('-14',${id}::uuid))`;
                commands.push(`pg_temp.movements('test_stock',${id},${rows})`);
            }
        }
    }
    e.run(`BEGIN;\n${commands.map(s=>'SELECT '+s+';').join('\n')}\nCOMMIT;`);
}

function observe(e){
    const queue=Object.entries(tables).map(([kind,table])=>{
        const id=kind==='R'?'org$':kind==='S'?'recorder$::text':'ref$::text';
        return `SELECT '${kind}:'||${id} k,coalesce(message_no$,-1) n,change_id$ id FROM ${table}$chngr WHERE node_ref$=${lit(e.address)}`;
    });
    return JSON.parse(e.sql(`WITH queue AS (${queue.join(' UNION ALL ')}),
        state AS (
            SELECT 'C:'||ref$ k,(CASE WHEN is_deleted$ THEN 'marked:' ELSE '' END)||description$ val FROM test_partner
            UNION ALL SELECT 'D:'||ref$,note$||(CASE WHEN posted$ THEN '+' ELSE '' END) FROM test_document
            UNION ALL SELECT 'S:'||recorder$,string_agg(article$||value$::int::text||CASE WHEN active$ THEN '' ELSE '!' END,',' ORDER BY rn$)
                FROM test_stock GROUP BY recorder$
            UNION ALL SELECT 'R:'||org$,string_agg(key_code$||value$::int::text,',' ORDER BY key_code$)
                FROM test_rates GROUP BY org$
        )
        SELECT jsonb_build_object('data',(SELECT jsonb_object_agg(k,val) FROM state),
            'queue',coalesce((SELECT jsonb_object_agg(k,jsonb_build_object('number',n,'id',id)) FROM queue),'{}'),
            'seq',coalesce((SELECT max(seq) FROM fixture_events),0));`));
}

function payload(item) {
    if(item.kind==='deletion')return 'deleted';
    if(item.type===tables.C)return (item.data.is_deleted$?'marked:':'')+item.data.description$;
    if(item.type===docType)return item.data.note$+(item.data.posted$?'+':'');
    if(!item.rows.length)return 'empty';
    if(item.type===stock)return item.rows.map(r=>r.article$+r.value$+(r.active$?'':'!')).join(',');
    return item.rows.map(r=>r.key_code$+r.value$).sort().join(',');
}

function key(kind,ref,token){return kind+':'+(kind==='R'?token:ref);}
function fileKey(item){
    const kind=Object.keys(tables).find(k=>tables[k]===item.type);
    assert(kind,item.type);
    return key(kind,item.ref??item.recorder,item.filter?.org$);
}
const num=v=>v==null?null:(v.number??-1);
const choice=rule=>({action:rule.replace('Back',''),send_back:rule.endsWith('Back')});
const stateValue=(state,id)=>state.data?.[id]??('CD'.includes(id[0])?'deleted':'empty');
function outgoing(e,prior){
    const body=e.export();
    const packet=JSON.parse(body);
    const map=new Map(packet.items.map(x=>[fileKey(x),x]));
    assert.equal(map.size,packet.items.length);
    assert.deepEqual([...map.keys()].sort(),Object.keys(prior.queue).sort());
    for(const [k,v] of map){
        assert.equal(payload(v),stateValue(prior,k),k);
        assert.equal(v.change_id,prior.queue[k].id);
    }
    return {body,header:packet.header,map};
}

function inspect(receiver,first){
    const log=JSON.parse(receiver.sql(`SELECT coalesce(jsonb_agg(jsonb_build_object(
        'op',operation,'type',coalesce(details->'table',details->'target'),
        'id',details#>'{item,change_id}','registration',details->'registration','choice',details->'choice',
        'source_role',details->'source_role','load',details->'load_mode','initial',details->'initial',
        'value',details->'receipt') ORDER BY seq),'[]') FROM fixture_events WHERE seq>${first};`));
    return {log,events:new Map(log.filter(r=>r.op==='item').map(r=>[r.id,r]))};
}

function replay(main,sub,group,source) {
    const handler=group!=='without';
    const sender=source==='SUB'?sub:main;
    const receiver=sender===sub?main:sub;
    const role=source==='SUB'?'slave':'master';
    main.flag('source_role','slave');sub.flag('source_role','master');
    const samples=makeCases(group);
    write(main,samples,'seed');
    const refs=JSON.parse(main.sql(`SELECT coalesce(jsonb_object_agg(code$,ref$),'{}') FROM (
        SELECT code$,ref$ FROM test_partner WHERE code$ ~ '^[1-6][1-7][1-8]$'
        UNION ALL SELECT code$,ref$ FROM test_document) q;`));
    function here(e){
        return samples.map(v=>({...v,ref:refs[v.token]&&convert(e,categories[v.scenario]==='C'?tables.C:docType,refs[v.token])}));
    }
    function read(e,m){
        const summary=e.import(m.body);
        assert.equal(summary.status,'accepted');
        assert.equal(summary.number,m.header.message_no);
        assert.equal(summary.ack,m.header.received_no);
        assert.equal(summary.applied+summary.deleted+summary.deleted_noop+summary.ignore,m.map.size);
        return summary;
    }
    const m0=outgoing(main,observe(main));
    assert.equal(read(sub,m0).applied,m0.map.size);
    const c0=outgoing(sub,observe(sub));
    assert.equal(c0.map.size,0);
    assert.equal(read(main,c0).removed,m0.map.size);
    const local=here(receiver);
    const distant=here(sender);
    write(receiver,local,'acked');
    const a1=outgoing(receiver,observe(receiver));
    assert.equal(a1.header.message_no,2);
    assert.equal(read(sender,a1).applied,a1.map.size);
    write(receiver,local,'held');
    const a2=outgoing(receiver,observe(receiver));
    assert.equal(a2.header.message_no,3);
    write(receiver,local,'pending');
    write(sender,distant,'make');
    const d1=outgoing(sender,observe(sender));
    assert.deepEqual([d1.header.message_no,d1.header.received_no],[2,2]);
    const inputs=[];
    const missing=[];
    const by_change={};
    for(const [i,x]of local.entries())for(const kind of categories[x.scenario]){
        const message=d1.map.get(key(kind,distant[i].ref,x.token));
        if(!message){
            missing.push({...x,kind,absent:true});
            continue;
        }
        if(handler)by_change[message.change_id]=choice(x.rule);
        inputs.push({...x,kind,id:key(kind,x.ref,x.token),message});
    }
    assert.equal(inputs.length,d1.map.size);
    if(handler){
        receiver.flag('observe_items');
        receiver.flag('receive',{by_change});
        for(const stage of ['before_write','on_write'])receiver.flag(stage,{table:rates,observe_receipt:true});
    }
    const before=observe(receiver);
    const summary=read(receiver,d1);
    const after=observe(receiver);
    const {log,events}=inspect(receiver,before.seq);
    assert.equal(events.size,handler?inputs.length:0);
    const n1=outgoing(receiver,after);
    assert.deepEqual([n1.header.message_no,n1.header.received_no],[4,2]);
    const sent=observe(receiver);
    const result=[...missing];
    let ignored=0;
    for(const {id,token,scenario,state,rule,kind,message} of inputs){
        const was=stateValue(before,id),incoming=payload(message);
        const prior=num(before.queue[id]);
        const pending=prior===2?null:prior;
        const ignoredByRule=rule.startsWith('ignore')||
            ((rule==='noHandler'||rule.startsWith('auto'))&&source==='SUB'&&pending!==null&&message.kind!=='deletion');
        if(ignoredByRule)ignored++;
        const event=events.get(message.change_id);
        if(handler){
            assert.equal(event.source_role,role);
            assert.deepEqual(event.choice,choice(rule));
            assert.equal(num(event.registration),pending);
        }
        const writes=log.filter(x=>x.value?.key['1']===token&&x.type===rates);
        if(kind==='R'&&handler){
            assert.deepEqual(writes.map(x=>x.op),ignoredByRule?[]:['before_write','on_write']);
            for(const w of writes){
                assert.equal(w.initial.load_mode,true);
                assert.equal(num(w.value.registration),pending);
            }
        }
        result.push({token,scenario,state,kind,rule,old:was,incoming,before:prior,afterAck:pending,
            decision:handler?num(event.registration):'n/a',writes:writes.map(w=>num(w.value.registration)),
            result:stateValue(after,id),after:num(after.queue[id]),next:n1.map.has(id)?payload(n1.map.get(id)):null,
            first:num(sent.queue[id]),changed:before.queue[id]?.id!==after.queue[id]?.id,
            ignored:ignoredByRule,renew:rule.endsWith('Back')&&!ignoredByRule});
    }
    // Keep evidence of every item, including the next actual export, before
    // asserting final outcomes. Replays compare operations, not UUID spelling.
    evidence(receiver,'RIB receipt matrix',{group,source,summary,ack:[a1.map.size,a2.map.size],result});
    assert.equal(summary.ignore,ignored);
    assert.equal(summary.removed,a1.map.size);
    assert.equal(result.length,{objects:180,independent:48,without:44}[group]);
if(group==='independent'){
// Delivery of the old #3 crosses the new #4. Its ACK may only take
// registrations still belonging to #3. Repeat with the actual #4.
const ignore={[rates]:{free:{action:'ignore'},pending:{action:'ignore'}}};
receiver.flag('receive',ignore);
sender.flag('receive',ignore);
for(const [file,n] of [[a2,3],[n1,4]]){
read(sender,file);
const receipt=outgoing(sender,observe(sender));
assert.equal(receipt.header.received_no,n);
const before=observe(receiver);
const ack=read(receiver,receipt);
const expected=Object.fromEntries(Object.entries(before.queue).filter(([,v])=>v.number>n));
const kept=observe(receiver);
assert.deepEqual(kept.queue,expected);
assert.deepEqual(kept.data,before.data);
assert.equal(ack.removed,Object.keys(before.queue).length-Object.keys(expected).length);
assert.equal(Object.keys(expected).length>0,n===3);
evidence(receiver,'RIB group ACK',{source,n,ack,kept:expected});
}
}
    return result.filter(r=>{
        if(r.absent)return true;
        // An independent group keeps its old registration on an ordinary
        // acceptance. Sending the accepted version back starts a new one.
        let expected=r.ignored||r.kind==='R'?r.afterAck:null;
        if(r.renew||r.rule.endsWith('Back')&&expected===null)expected=-1;
        return r.result!==(r.ignored?r.old:r.incoming)||r.after!==expected||
            r.next!==(expected===null?null:r.result)||r.first!==(expected===-1?4:expected)||
            r.renew&&r.afterAck!==null&&!r.changed;
    });
}

async function compare(t,group){
    const mismatches=[];
    const options={numbers:'next',rib:'elements'};
    for(const role of ['SUB','MAIN']){
        await pair(t,(a,b)=>{
            for(const row of replay(a,b,group,role))mismatches.push({role,...row});
        },{left:options,right:options});
    }
    assert.deepEqual(mismatches,[]);
}

export async function ribGroups(t){await compare(t,'independent');}
export async function ribObjects(t){await compare(t,'objects');}
export async function ribNoHandler(t){await compare(t,'without');}
