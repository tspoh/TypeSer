import assert from 'node:assert/strict';
import {transition} from './migration.mjs';
import {randomUUID} from 'node:crypto';
import {completeSourceIdentities$} from '../../../platform/configurator/source-authoring.ts';
import {md,original,change,read} from './generation.mjs';
import {activate,ids,pair,modelFiles,modelDirectory} from './lab.mjs';
import {materialize} from './materialize.mjs';
import {released,releasedSource} from './released.mjs';
import {queue,evidence,hash,unchanged} from './checks.mjs';
import {lit} from './stand.mjs';

const plan='other_nodes';
const member='            {type$: manual_item, auto_record$: sys_auto_change_record.deny$},\n';

export async function graphModel(side='MAIN',{release=false,include=false,neighbor=true,extra=false,ref='manual_item'}={}) {
    const files=modelFiles({side,alternate:false});
    const policy=modelDirectory+'/triggers/test_partner$read-rls_select_permissive.sql';
    files.set(policy,change(read(policy),"vat$ <> 'private'", "description$ <> 'private'"));
    let source=release?releasedSource(md):original;
    source=change(change(source,'declare vat$: string;',`declare vat$: Ref<${ref}>;`),
        'vat$: {role: attr_scalar, type: sys_string100,',`vat$: {role: attr_ref, type: ${ref},`);
    source=change(source,'export class manual_item extends md_catalog {',
        'export class manual_item extends md_catalog {\n    declare selector$: Md_root;\n    declare back$: Ref<test_partner>;');
    const start=source.indexOf('export class manual_item ');
    const field='is_deleted$: {role: attr_standard, type: sys_bool},';
    source=source.slice(0,start)+change(source.slice(start),field,field+`
            selector$: {role: attr_type, type: md_root, code$: 0},
            back$: {role: attr_ref, type: test_partner, code$: 0},`+(extra?`
            local$: {role: attr_ref, type: test_document, code$: 0},`:''));
    if(!neighbor)source=change(source,member,'');
    if(include)source=change(source,'            {type$: test_rates, auto_record$: sys_auto_change_record.deny$},',
        member+'            {type$: test_rates, auto_record$: sys_auto_change_record.deny$},');
    files.set(md,completeSourceIdentities$(new Map([[md,source]])).get(md));
    const actual=await materialize(modelDirectory,{files,release});
    const types=actual.payload().types;
    const choices=types.find(t=>t.new_name==='manual_item').attributes.find(f=>f.new_name==='selector$').exchange.choices;
    for(const name of ['test_document','test_wire'])assert(choices.includes(types.find(t=>t.new_name===name).id));
    return actual;
}

function shape(e,expanded,member=false) {
    const b=JSON.parse(e.value(`(SELECT jsonb_build_object('offer',b.descriptor,'domains',b.domains,
        'dictionary',b.dictionary,'history',h.descriptor,'id',b.contract_id) FROM a_exchange_plan_binding b
        JOIN a_exchange_contract h USING(plan_type_id,contract_id) WHERE plan_table_name=${e.p})`));
    const types=b.offer.types;
    assert.equal(b.id,'optional/1');
    assert(types.test_partner.fields.vat$);
    assert(types.manual_item);
    assert.equal(Object.hasOwn(types.manual_item,'fields'),member);
    for(const type of ['test_document','test_wire'])assert.equal(Object.hasOwn(types,type),expanded,type);
    evidence(e,'contract graph',{types:Object.keys(types).sort(),history:hash(b.history),domains:b.domains,dictionary:b.dictionary});
    return b;
}

function references(a,b) {
    const other=a.write('manual_item',{'-2':'Outside'});
    const key=a.write('test_partner',{'-2':'Inside',1:other});
    const request=randomUUID(),packet=a.export({request});
    const items=JSON.parse(packet).items;
    assert.deepEqual(items.map(r=>r.type),['test_partner']);
    assert.equal(b.import(packet).applied,1);
    b.check(`EXISTS(SELECT FROM test_partner WHERE ref$=${lit(key)} AND vat$=${lit(other)})
        AND NOT EXISTS(SELECT FROM manual_item WHERE ref$=${lit(other)})`);
    return {key,other,request,packet};
}

export async function planGraph(t) {
    const left={plan,model:await graphModel('MAIN',{neighbor:false})};
    const right={plan,model:await graphModel('SUB')};
    const extra=await graphModel('MAIN',{neighbor:false,extra:true});
    const promoted=await graphModel('MAIN',{neighbor:false,include:true,extra:true});
    await pair(t,(a,b)=>{
        const old=shape(a,false);
        shape(b,false);
        const {key}=references(a,b);
        a.publish(extra.payload(a.s.name));
        assert.deepEqual(shape(a,false).offer,old.offer);
        a.publish(promoted.payload(a.s.name));
        const grown=shape(a,true,true);
        assert(grown.offer.types.manual_item.fields.selector$.choices.includes('test_document'));
        a.publish(extra.payload(a.s.name));
        assert.deepEqual(shape(a,false).offer,old.offer);
        unchanged(a,'former member fields retain protection',()=>a.publish(left.model.payload(a.s.name),
            {error:/exchange_contract_changed/}));
        assert.equal(a.import(b.export()).removed,1);
        evidence(a,'reference round trip',{key});
    },{left,right});
}

function bindings(e) {
    return JSON.parse(e.value(`(SELECT jsonb_build_object('contract',c.contract_id,'channel',c.channel_id,
        'local',c.local_domains,'remote',c.remote_domains,'peer',c.remote_node,
        'map',(SELECT jsonb_agg(to_jsonb(m) ORDER BY m.plan_type_id,m.address) FROM a_exchange_node_map m
            WHERE m.channel_id=c.channel_id)) FROM a_exchange_channel c WHERE channel_id=${lit(e.cycle)})`));
}

function offers(a,b,action,compatible) {
    const extend=(e,remote,error)=>e.value(`a_exchange_extend(pg_temp.lab_ctx(),${e.p},${e.remote},${lit(e.cycle)},
        ${remote?lit(remote)+'::jsonb':'NULL'})`,error?{error}:undefined);
    const setup=action==='agree';
    const offer=e=>setup?e.setup('offer'):extend(e);
    const left=offer(a),right=offer(b);
    const normalized=(e,text)=>JSON.parse(e.value(`a_exchange_wire_descriptor(${lit(text)}::jsonb->'descriptor')`));
    const one=normalized(a,left),two=normalized(b,right);
    assert.deepEqual(one,shape(a,false).offer);
    assert.deepEqual(two,shape(b,!compatible).offer);
    const state=e=>({bindings:bindings(e),status:e.state()});
    const old=[state(a),state(b)];
    if(compatible){
        assert.deepEqual(one,two);
        assert.deepEqual(JSON.parse(extend(a,right)),JSON.parse(left));
        assert.deepEqual(JSON.parse(extend(b,left)),JSON.parse(right));
    }else{
        assert.notDeepEqual(one,two);
        for(const [e,remote] of [[a,right],[b,left]]) {
            const error=/exchange_contract_mismatch/;
            unchanged(e,'mismatched '+action+' on '+e.side,()=>setup?
                e.setup(action,remote,{error}):extend(e,remote,error));
        }
    }
    const current=[state(a),state(b)];
    assert.deepEqual(current,old);
    for(const {bindings, status} of current){
        assert.equal(status.state,setup?'preparing':'active');
        assert.equal(status.channel,a.cycle);
        assert.equal(bindings.contract,'optional/1');
        if(setup)assert.deepEqual([bindings.map,bindings.peer,bindings.remote],[null,null,null]);
        else assert(bindings.map.length>0 && bindings.peer);
    }
    evidence(a,'crossed offers',{action,compatible,left:Object.keys(one.types).sort(),right:Object.keys(two.types).sort(),
        descriptor:[hash(one),hash(two)],current});
}

export async function releaseUpgrade(t) {
    const left={plan,model:await graphModel('MAIN',{release:true})};
    const right={plan,model:await graphModel('SUB',{release:true})};
    const main=await graphModel(),sub=await graphModel('SUB');
    await pair(t,(a,b)=>{
        const prior=shape(a,true);
        const mapping=[bindings(a),bindings(b)];
        const {key,other,packet,request}=references(a,b);
        const delayed=b.export();
        a.write('test_partner',{'-1':key,'-2':'New',1:other});
        const inFlight=a.export();
        const newer=()=>queue(a,'test_partner',`node_ref$=${lit(a.address)}`);
        const after=newer();
        assert.equal(after[0].message_no$,2);
        const field=()=>a.value("(SELECT id FROM a_exchange_field WHERE owner_id=pg_temp.tid('test_partner') AND name='vat$')");
        const id=field();
        const upgrade=(e,model)=>{
            const names=()=>JSON.parse(e.value(`(a_exchange_plan(${e.p})).local_names`));
            const before=names();
            const old=shape(e,true);
            transition(t,e.s,false,true);
            e.publish(model.payload(e.s.name));
            const now=shape(e,false);
            assert.deepEqual(now.history,old.history);
            assert.deepEqual(now.domains,old.domains);
            const after=names();
            const added=Object.keys(after).filter(k=>!(k in before));
            // New system fields invalidate the local filter dictionary. Existing names,
            // wire mappings, contracts and pending packet bytes must survive.
            assert(added.some(k=>after[k]==='sys_accounting_boundary'));
            assert(added.some(k=>after[k]==='q_chart'));
            for(const [key,value] of Object.entries(before))assert.equal(after[key],value,key);
            assert.notEqual(now.dictionary,old.dictionary);
            e.publish(model.payload(e.s.name));
            assert.deepEqual(shape(e,false),now);
        };
        upgrade(a,main);
        assert.deepEqual([bindings(a),bindings(b)],mapping);
        offers(a,b,'extend',false);
        assert.equal(a.export({request}),packet);
        assert.equal(a.export({request:null,retry:2}),inFlight);
        unchanged(b,'strict replay',()=>b.import(packet,{error:/exchange_old_number/}));
        b.numbers('any');
        assert.equal(b.import(packet,{numbers:'any'}).applied,1);
        b.numbers('greater');
        assert.equal(a.import(delayed).removed,0);
        assert.deepEqual(newer(),after);
        const mixed=references(b,a);
        assert.deepEqual(newer(),after);
        assert.deepEqual([bindings(a),bindings(b)],mapping);
        upgrade(b,sub);
        offers(a,b,'extend',true);
        assert.deepEqual([bindings(a),bindings(b)],mapping);
        assert.equal(b.import(inFlight).applied,1);
        b.numbers('any');
        assert.equal(b.import(inFlight,{numbers:'any'}).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        assert.equal(newer().length,0);
        assert.equal(field(),id);
        b.check(`EXISTS(SELECT FROM test_partner WHERE ref$=${lit(key)} AND description$='New' AND vat$=${lit(other)})`);
        const next=references(a,b);
        assert.equal(a.import(b.export()).removed,1);
        evidence(a,'2.0.17 in-place upgrade',{released,id,history:hash(prior.history),old:hash(packet),
            carried:hash(inFlight),mixed:hash(mixed.packet),next:hash(next.packet)});
    },{left,right,old:released});
    // A fresh channel must check the opposite proposal at agree. Do not
    // disturb the active channel or treat a local offer as an agreement.
    await pair(t,(a,b)=>{
        transition(t,a.s,false,true);
        a.publish(main.payload(a.s.name));
        ids(a,b);
        offers(a,b,'agree',false);
    },{left,right,old:released,active:false});
    await pair(t,(a,b)=>{
        activate(a,b);
        const opened=references(a,b);
        assert.equal(a.import(b.export()).removed,1);
        evidence(a,'clean agreement',{left:a.state(),right:b.state(),message:hash(opened.packet)});
    },{left:{plan,model:main},right:{plan,model:sub},active:false});
}
