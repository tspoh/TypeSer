// A single selection versus independent selections. Decisions are observed
// through the published callback. Each trial rolls its writer back so that
// the next one sees exactly the same unnumbered registrations.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {materialize} from './materialize.mjs';
import {pair,json,modelDirectory,modelFiles} from './lab.mjs';
import {lit} from './stand.mjs';
import {evidence,hash,partner} from './checks.mjs';
import {docType,stock,sales,info,document,balance,salesRow,movement,pickSets} from './sets.mjs';
import {property,tid} from './wire.mjs';
import {rates,entry,byOrg,select} from './groups.mjs';

const catalog='test_partner';
const kinds={B:'manual_item',P:property,C:catalog,D:docType,R:stock,T:sales,I:rates,M:info};
const names=code=>[...code].map(k=>kinds[k]);

// Keep every table and its stable id. Change only the composition of this plan.
function model(side,content) {
    const files=modelFiles({side,numbers:'next'});
    const file=modelDirectory+'/md.tsx';
    const src=files.get(file)??readFileSync(file,'utf8');
    const begin=src.indexOf('            {type$:',src.indexOf('export class exchange_nodes extends'));
    const end=src.indexOf('        ]}',begin);
    assert(begin>0&&end>begin);
    const entries=src.slice(begin,end).split('\n');
    const lines=content.map(type=>{
        const candidates=entries.filter(line=>line.includes('type$: '+type+','));
        assert.equal(candidates.length,1);
        return candidates[0].replace('sys_auto_change_record.deny$', 'sys_auto_change_record.allow$');
    });
    files.set(file,src.slice(0,begin)+lines.join('\n')+'\n'+src.slice(end));
    return materialize(modelDirectory,{files});
}

function groups(content){
    return content.filter(type=>type!==docType&&type!==catalog);
}

function seed(a,content,lateCatalog,ratesFirst) {
    let c;
    if(!lateCatalog)c=partner(a,'X');
    const d=document(a,'ONE');
    const write=new Map([
        [stock,()=>a.sets(stock,d,[balance(d,10)])],
        [sales,()=>a.sets(sales,d,[salesRow(d,11)])],
        [info,()=>a.sets(info,d,[movement(d,12)])],
        [rates,()=>a.rows(rates,[entry('A','X',10),entry('A','Y',20)])],
    ]);
    const list=[...write].filter(([type])=>content.includes(type));
    for(const [,run] of (ratesFirst?list.reverse():list)) run();
    if(lateCatalog)c=partner(a,'X');
    return {c,d};
}

function forms(content,d) {
    const wide=content.includes(sales);
    const types=names(wide?'CDIMRT':'CDIR').map(type=>({type}));
    const sets=[...select(rates,byOrg('A')).filter,...pickSets(d,...names(wide?'MRT':'R')).filter];
    return {all:null,types,reverse:types.toReversed(),ia:sets,ai:sets.toReversed()};
}

function trial(a,content,{c,d},op,filter,remove,loading,[lateFile,ratesFirst]) {
    const selected=op==='ia'||op==='ai'?groups(content):[catalog,docType,...groups(content)];
    const numbers=`jsonb_build_object(${content.map(type=>lit(type)+
        `,(SELECT message_no$ FROM ${type}$chngr WHERE node_ref$=${a.remote})`).join(',')})`;
    const snap=JSON.parse(a.run(`BEGIN;
        CREATE FUNCTION pg_temp.ordered() RETURNS jsonb LANGUAGE plpgsql AS $test$
        DECLARE before_send jsonb; packet text;
        BEGIN
            ${remove?`IF NOT pg_temp.delete_obj('test_document',${lit(d)},${loading}) THEN RAISE EXCEPTION 'Document'; END IF;
            IF NOT pg_temp.delete_obj('test_partner',${lit(c)},${loading}) THEN RAISE EXCEPTION 'Catalog'; END IF;`:''}
            before_send:=${numbers};
            packet:=pg_temp.export_message(${a.p},${a.remote},${lit(a.cycle)},gen_random_uuid(),
                ${filter?json(filter):'NULL'},0,(a_exchange_plan(${a.p})).dictionary);
            RETURN jsonb_build_object('before',before_send,'after',${numbers},'packet',packet::jsonb,
                'callbacks',(SELECT jsonb_agg(details->>'target' ORDER BY seq) FROM fixture_events WHERE operation='item'));
        END $test$;
        SELECT pg_temp.ordered();
        ROLLBACK;`));
    evidence(a,'T04 T26 T61 content order',{content,op,remove,loading,lateFile,ratesFirst,...snap});
    const {items,header}=snap.packet;
    assert.deepEqual([header.message_no,header.received_no],[1,0]);
    assert.deepEqual(items.map(i=>i.type),selected);
    assert.deepEqual(snap.callbacks,selected);
    assert.deepEqual(snap.before,Object.fromEntries(content.map(t=>[t,null])));
    assert.deepEqual(snap.after,Object.fromEntries(content.map(t=>[t,selected.includes(t)?1:null])));
    for(const item of items) {
        if(item.type===docType||item.type===catalog) {
            assert.equal(item.ref,item.type===docType?d:c);
            assert.equal(item.kind,remove?'deletion':'object');
        } else if(item.type===rates) {
            assert.deepEqual(item.rows.map(r=>r.value$),[10,20]);
        } else {
            assert.equal(item.recorder,d);
            const qty={[stock]:10,[sales]:11,[info]:12}[item.type];
            assert.deepEqual(item.rows.map(r=>r.value$),remove&&!loading?[]:[qty]);
        }
    }
}

export async function contentOrder(t){
    for(const code of ['DRCI','ICRD','DRCITM','MTICRD']){
        const content=names(code),reverse=content.toReversed();
        const left={model:await model('MAIN',content)};
        const right={model:await model('SUB',reverse)};
        const base=[false,code==='ICRD'||code==='MTICRD'];
        const controls=[[false,false],[false,true],[true,false],[true,true]]
            .filter(([c,i])=>content.length===4&&(c!==base[0]||i!==base[1]));
        for(const flags of [base,...controls]) await pair(t,async(a,b)=>{
            a.flag('observe_items');
            const ids=seed(a,content,...flags);
            for(const [remove,loading] of [[false,false],[true,false],[true,true]]) {
                for(const [op,filter] of Object.entries(forms(content,ids.d))){
                    if(flags!==base&&op!=='all'&&(remove||op!=='reverse')) continue;
                    trial(a,content,ids,op,filter,remove,loading,flags);
                }
            }
            if(flags!==base) return;
            // The metadata order can change between a lost response and a
            // retry. Preserve issued bytes. Only a new file uses the new order.
            const request=randomUUID();
            const original=a.export({request});
            const changed=await model('MAIN',reverse);
            a.publish(changed.payload(a.s.name));
            assert.equal(a.export({request}),original);
            assert.equal(a.export({request,retry:1}),original);
            const next=a.export();
            const types=wire=>JSON.parse(wire).items.map(i=>i.type);
            assert.deepEqual(types(original),[catalog,docType,...groups(content)]);
            assert.deepEqual(types(next),[catalog,docType,...groups(reverse)]);
            assert.equal(b.import(original).applied,content.length);
            assert.equal(b.import(next).applied,content.length);
            assert.equal(a.import(b.export()).removed,content.length);
            evidence(a,'T02 T35 T61 reorder and retry',{content,original:hash(original),next:hash(next),
                prior:types(original),now:types(next)});
        },{left,right});
    }
}

// A single SelectChanges visits a document before its recorder set, even
// when the document has been deleted. Separate selections follow the caller.
// Roll back each writer to reuse the very same input and first message number.
export async function deliveryOrder(t) {
    const options={numbers:'next',rib:true};
    await pair(t,a=>{
        const d=document(a,'ONE');
        a.sets(stock,d,[balance(d,10)]);
        a.flag('observe_items');
        const db=lit(a.dictionary());
        const D={type:docType},R={type:stock};
        const forms={all:[null],types:[[D,R]],reverse:[[R,D]],dr:[[D],[R]],rd:[[R],[D]]};
        const numbers=`jsonb_build_array((SELECT sent_no$ FROM exchange_nodes WHERE ref$=${a.remote}),
            (SELECT message_no$ FROM test_document$chngr),(SELECT message_no$ FROM test_stock$chngr))`;
        const unchanged=[0,null,null];
        const partSQL=filter=>`CALL a_exchange_select_changes(${a.p},${a.remote},1,part,
            ${filter?json(filter):'NULL'},${db},fixture_callback('send'));`;
        for(const [remove,loading] of [[false,false],[true,false],[true,true]]) {
            for(const [op,methods] of Object.entries(forms)) {
                const record=JSON.parse(a.run(`BEGIN;
                    CREATE FUNCTION pg_temp.by_part() RETURNS jsonb LANGUAGE plpgsql AS $order$
                    DECLARE ctx a_ctx:=pg_temp.lab_ctx(); head jsonb; part jsonb; first_part jsonb;
                        trace jsonb; packet text;
                    BEGIN
                        ${remove?`IF NOT pg_temp.delete_obj('test_document',${lit(d)},${loading}) THEN
                            RAISE EXCEPTION 'Expected removal'; END IF;`:''}
                        trace:=jsonb_build_object('prior',${numbers});
                        CALL a_exchange_begin_write(ctx,${a.p},${a.remote},${lit(a.cycle)},gen_random_uuid(),head);
                        trace:=trace||jsonb_build_object('begun',${numbers});
                        ${partSQL(methods[0])}
                        trace:=trace||jsonb_build_object('selected',${numbers});
                        first_part:=part;
                        ${methods.length===2?partSQL(methods[1]):"part:='[]';"}
                        packet:=a_exchange_wire(head,first_part||part);
                        CALL a_exchange_end_write(${a.p},${a.remote},1,packet);
                        trace:=trace||jsonb_build_object('outcome',${numbers},'file',packet::jsonb,
                            'callbacks',(SELECT jsonb_agg(details->>'kind' ORDER BY seq)
                                FROM fixture_events WHERE operation='item'));
                        RETURN trace;
                    END $order$;
                    SELECT pg_temp.by_part();
                    ROLLBACK;`));
                const {prior,begun,selected,outcome,file:{items,header},callbacks}=record;
                const order=op==='rd'?['recorder_register_set',remove?'deletion':'object']:
                    [remove?'deletion':'object','recorder_register_set'];
                evidence(a,'T04 T26 D and R selection order',{op,remove,loading,...record});
                assert.deepEqual([prior,begun,outcome],[unchanged,unchanged,[1,1,1]]);
                assert.deepEqual(selected,op==='rd'?[0,null,1]:op==='dr'?[0,1,null]:[0,1,1]);
                assert.deepEqual([header.message_no,header.received_no],[1,0]);
                assert.deepEqual(items.map(x=>x.kind),order);
                assert.deepEqual(callbacks,order);
                const doc=items.find(x=>x.type===docType),set=items.find(x=>x.type===stock);
                assert.equal(doc.ref,d);
                if(!remove) assert.equal(doc.data.note$,'ONE');
                assert.equal(set.recorder,d);
                assert.deepEqual(set.rows.map(x=>[x.value$,x.active$]),remove&&!loading?[]:[[10,true]]);
            }
        }
        assert.deepEqual(JSON.parse(a.sql(`SELECT ${numbers};`)),unchanged);
    },{left:options,right:options});
}

// Compare values within one type. Make the write, UUID text and filter
// orders deliberately different, including a deletion in the same type.
const shortRefs={
    X:'20000000-1111-4111-8003-100000001111',
    Y:'10000000-1111-4111-8004-100000001111',
    Z:'40000000-1111-4111-8001-100000001111',
    V:'30000000-1111-4111-8002-100000001111'
};
const variedRefs={
    X:'20000000-3333-4555-8888-999999991111',
    A:'20000001-3333-4555-8888-999999991111',
    B:'20000000-3334-4555-8888-999999991111',
    C:'20000000-3333-4556-8888-999999991111',
    D:'20000000-3333-4555-8889-999999991111',
    E:'20000000-3333-4555-8888-9999999a1111',
    F:'30000000-3333-4555-8888-999999991111',
    G:'20000000-4333-4555-8888-999999991111',
    H:'20000000-3333-5555-8888-999999991111',
    I:'20000000-3333-4555-9888-999999991111',
    J:'20000000-3333-4555-8888-a99999991111',
    K:'10000000-3333-4555-8888-999999991111',
    L:'20000000-3333-4555-8888-899999991111',
    M:'20000000-3333-4555-8887-999999991111'
};
const typed=(a,type,ref)=>ref.slice(0,-4)+a.domains[type];
const different='XBIJCDAKFMHELG';

function keyTrial(a,tables,params,filter,removeSQL,prior=[]) {
    const emit=f=>`pg_temp.export_message(${a.p},${a.remote},${lit(a.cycle)},gen_random_uuid(),
        ${f?json(f):'NULL'},0,(a_exchange_plan(${a.p})).dictionary)::jsonb`;
    const queues=`jsonb_build_object(${tables.map(t=>lit(t)+
        `,(SELECT jsonb_agg(to_jsonb(q)-ARRAY['plan_type_id$','node_ref$','channel_id$','key_id$','change_id$'] ORDER BY key_id$)
          FROM ${t}$chngr q WHERE node_ref$=${a.remote})`).join(',')})`;
    const snap=JSON.parse(a.run(`BEGIN;
        CREATE FUNCTION pg_temp.key_order() RETURNS jsonb LANGUAGE plpgsql AS $test$
        DECLARE before_send jsonb; packet jsonb; seen jsonb:='[]'; last_event bigint;
        BEGIN
            ${removeSQL}
            ${prior.map(f=>`seen:=seen||jsonb_build_array(${emit(f)});`).join('\n')}
            before_send:=${queues};
            SELECT coalesce(max(seq),0) INTO last_event FROM fixture_events;
            packet:=${emit(filter)};
            RETURN jsonb_build_object('before',before_send,'after',${queues},'packet',packet,'prior',seen,
                'callbacks',(SELECT jsonb_agg(details->'item' ORDER BY seq)
                    FROM fixture_events WHERE operation='item' AND seq>last_event));
        END $test$;
        SELECT pg_temp.key_order();
        ROLLBACK;`));
    const {callbacks,...state}=snap;
    const {items,header}=state.packet;
    evidence(a,'T04 T61 order within types',{...params,...state,events:callbacks?.map(i=>i.ref??i.recorder??i.filter)});
    assert.deepEqual(items,callbacks);
    assert.deepEqual([header.message_no,header.received_no],[1+prior.length,0]);
    return snap;
}

const objectCases=[[false,false,false,false],[false,false,true,true],[true,false,false,true],[true,true,true,false]];
const deleteObject=(type,ref,load)=>`IF NOT pg_temp.delete_obj(${lit(type)},${lit(ref)},${load}) THEN
        RAISE EXCEPTION 'Deletion expected'; END IF;`;

function refTrials(wide,withChart) {
    // Filter, delete X, load on delete, create the second catalog last,
    // reverse the order of writing the four objects, issue two files first.
    if(withChart)return [
        ['all',false,false,false,false],['all',true,true,true,true],
        ['types',false,false,false,true],['refs',false,false,true,false],['refsrev',true,false,true,false],
    ];
    return ['all','types','refs','refsrev'].flatMap(op=>[
        ...objectCases.map(flags=>[op,...flags]),
        ...wide?(op==='refsrev'?[3]:[3,0,1,2]).map(n=>[op,false,false,false,true,n]):[],
    ]);
}

function refOrders(a,code,wide,lateFile,reverse) {
    const pvt=code.includes('P');
    const keys=wide?variedRefs:shortRefs;
    const refs={};
    const label='manual_item';
    const other=()=>a.write(label,{'-1':typed(a,label,'50000000-1111-4111-8000-100000001112'),
        '-2':wide?'Other':'B','-3':wide?'Other':'B'},true);
    if(!lateFile)refs.other=other();
    refs.doc=document(a,'ONE');
    const input=Object.entries(keys);
    for(const [name,key] of (reverse?input.toReversed():input))
        refs[name]=partner(a,name,name,typed(a,catalog,key));
    if(lateFile)refs.other=other();
    if(pvt)refs.chart=a.write(property,{'-2':'Value','-5':tid(a,'amount')});
    const type=name=>({doc:docType,other:label,chart:property})[name]??catalog;
    const pick=list=>list.map(n=>({type:type(n),keys:[{ref:refs[n]}]}));
    const calls=wide?[...different,'other','doc']:['X','V','doc','other','Z','Y'];
    if(pvt)calls.unshift('chart');
    const forms={all:null,types:[label,docType,catalog,...pvt?[property]:[]].map(type=>({type})),
        refs:pick(calls),refsrev:pick(wide?[...[...different].reverse(),'other','doc']:calls.toReversed())};
    const tables=[catalog,label,docType,...pvt?[property]:[]];
    for(const [op,remove,loading,late,back,number] of refTrials(wide,pvt)){
        if(late!==lateFile||back!==reverse)continue;
        const filter=forms[op];
        const aged=number!==undefined;
        const prior=aged?[pick(['A','X']),pick(['K','H'])]:[];
        const args={code,wide,op,reverse,remove,loading,lateFile,aged,number,refs};
        const spec=number<3?[{source:a.address,number,filter}]:filter;
        const r=keyTrial(a,tables,args,spec,remove?deleteObject(catalog,refs.X,loading):'',prior);
        const current=r.packet.items;
        const array=op.startsWith('refs');
        const fullOrder=['MLFBGCEJDIXAKH','MLXAFBGCEJDIKH','XAMLKFBGCHEJDI','XAKHMLFBGCEJDI'];
        const ordered=!wide?'ZVXY':aged?fullOrder[number]:'MLKXAFBGCHEJDI';
        const expected=array?filter.filter(f=>f.type===catalog).map(f=>f.keys[0].ref)
            :[...ordered].map(k=>refs[k]);
        if(code.indexOf('C')<code.indexOf('B'))expected.push(refs.other);
        else expected.unshift(refs.other);
        expected.push(refs.doc);
        if(pvt)expected.unshift(refs.chart);
        assert.deepEqual(current.map(i=>i.ref),expected);
        assert.deepEqual(current.filter(i=>i.kind==='deletion').map(i=>i.ref),remove?[refs.X]:[]);
        if(aged)assert.deepEqual(r.prior.map(m=>m.items.map(i=>i.ref)),[['A','X'],['K','H']].map(
            tags=>tags.map(n=>refs[n])));
        for(const [phase,after] of [['before',false],['after',true]]) {
            const rows=Object.values(r[phase]).flat();
            assert.equal(rows.length,expected.length);
            for(const ref of expected) {
                const original=aged&&[refs.A,refs.X].includes(ref)?1:aged&&[refs.K,refs.H].includes(ref)?2:null;
                assert.equal(rows.find(q=>q.ref$===ref).message_no$,original??(after?number??1:null));
            }
        }
    }
    if(!wide&&!pvt&&!lateFile&&!reverse){
        const request=randomUUID();
        const one=a.export({request,filter:forms.refs});
        assert.equal(a.export({request,filter:forms.refsrev}),one);
        assert.equal(a.export({request,retry:1}),one);
        const two=a.export({filter:forms.refsrev});
        const local=raw=>JSON.parse(raw).items.filter(i=>i.type===catalog).map(i=>i.ref);
        assert.deepEqual(local(one),[...'XVZY'].map(v=>refs[v]));
        assert.deepEqual(local(two),local(one).toReversed());
        evidence(a,'T35 same filter scope replays, new request visits the reversed list',{one:hash(one),two:hash(two)});
    }
}

export async function keyOrder(t) {
    for(const [code,wide] of [['DRCB',false],['BCRD',false],['DRCB',true],
            ['DRCBIP',false],['PIBCRD',false]]) {
        const left={model:await model('MAIN',names(code))};
        const right={model:await model('SUB',names(code))};
        for(const [,,late,reverse] of objectCases) await pair(t,a=>{
            a.flag('observe_items');
            refOrders(a,code,wide,late,reverse);
        },{left,right});
    }
}

// One selection may group several main filters and several recorders.
// Verify their own registrations separately, including empty groups.
function setOrders(a,code,reverse) {
    const refs={},list=Object.entries(shortRefs);
    for(const [key,ref] of reverse?list.toReversed():list){
        const d=document(a,key,key,typed(a,docType,ref));
        const i='XYZV'.indexOf(key);
        refs[key]=d;
        a.sets(stock,d,[balance(d,10+i)]);
        a.rows(rates,[entry(key,'A',20+i)]);
    }
    const filters=letters=>[...letters].flatMap(k=>[
        ...select(rates,byOrg(k)).filter,...pickSets(refs[k],stock).filter,
    ]);
    const tables=[docType,rates,stock];
    const forms={all:null,types:names('IRD').map(type=>({type})),sets:filters('XVZY'),setsrev:filters('YZVX')};
    const member=ref=>Object.keys(refs).find(k=>refs[k]===ref);
    for(const [remove,loading,,back] of objectCases){
        if(back!==reverse)continue;
        const removeSQL=remove?deleteObject(docType,refs.X,loading)+`
            PERFORM pg_temp.group_rows('test_rates',${json([entry('Y','A')])},'delete',${loading});`:'';
        for(const [op,filter] of Object.entries(forms)){
            const sets=op.startsWith('sets');
            const args={code,op,reverse,remove,loading,refs};
            const r=keyTrial(a,tables,args,filter,removeSQL);
            const items=r.packet.items;
            const chosen=code.indexOf('I')<code.indexOf('R')?[rates,stock]:[stock,rates];
            if(!sets)chosen.unshift(docType);
            assert.deepEqual(items.map(i=>i.type),chosen.flatMap(t=>Array(4).fill(t)));
            const seq=op==='sets'?'XVZY':'YZVX';
            for(const type of tables) {
                const expected=sets&&type===docType?'':sets?seq:type===rates?'VXYZ':'ZVXY';
                const changes=items.filter(i=>i.type===type);
                assert.deepEqual(changes.map(i=>i.filter?.org$??member(i.recorder??i.ref)),[...expected]);
                for(const i of changes){
                    const n=i.filter?.org$??member(i.recorder??i.ref);
                    if(i.type===docType){
                        assert.equal(i.kind,remove&&n==='X'?'deletion':'object');
                        continue;
                    }
                    const gone=remove&&(type===rates?n==='Y':n==='X'&&!loading);
                    const value=(type===rates?20:10)+'XYZV'.indexOf(n);
                    assert.deepEqual(i.rows.map(row=>row.value$),gone?[]:[value]);
                }
                assert.deepEqual(r.before[type].map(q=>q.message_no$),Array(4).fill(null));
                assert.deepEqual(r.after[type].map(q=>q.message_no$),Array(4).fill(chosen.includes(type)?1:null));
            }
        }
    }
}

export async function groupOrder(t) {
    for(const code of ['DRCI','ICRD']){
        const left={model:await model('MAIN',names(code))};
        const right={model:await model('SUB',names(code))};
        for(const reverse of [false,true])await pair(t,a=>{
            a.flag('observe_items');
            setOrders(a,code,reverse);
        },{left,right});
    }
}
