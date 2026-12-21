import assert from 'node:assert/strict';
import {pair} from './lab.mjs';
import {lit} from './stand.mjs';
import {evidence} from './checks.mjs';
import {docType,stock,document,there,balance} from './sets.mjs';

// The published variant contains just a document and one accumulation set.
// The step names and counters match calls.jsonl from the independent RIB run.
function observe(e,from) {
    const {events,seq,...state}=JSON.parse(e.sql(`
        WITH d AS (SELECT * FROM test_document), r AS (SELECT * FROM test_stock),
          qd AS (SELECT coalesce(jsonb_agg(coalesce(message_no$,-1)),'[]') AS nums FROM test_document$chngr),
          qr AS (SELECT coalesce(jsonb_agg(coalesce(message_no$,-1)),'[]') AS nums FROM test_stock$chngr)
        SELECT jsonb_strip_nulls(jsonb_build_object('sent',sent_no$,'received',received_no$,
            'exists',EXISTS(SELECT FROM d),'doc',(SELECT note$ FROM d),'posted',(SELECT posted$ FROM d),
            'rows',(SELECT count(*) FROM r),'qty',(SELECT value$ FROM r),'active',(SELECT active$ FROM r),
            'regD',qd.nums<>'[]','noD',qd.nums,'regR',qr.nums<>'[]','noR',qr.nums,
            'seq',coalesce((SELECT max(seq) FROM fixture_events),0),
            'events',(SELECT coalesce(jsonb_agg(jsonb_build_object('event',operation,
                'type',coalesce(details->'target',details->'table'),'kind',details->'kind',
                'direction',details->'direction','load',details->'load_mode','sender',details#>'{initial,sender}',
                'registration',details->'registration','choice',details->'choice',
            'key',details#>'{key,-1}','proposed',details#>'{data,0,ref$}','local',details#>'{local,0,ref$}',
            'ref',details->'ref','operation',details->'operation',
                'recipients',details#>'{current,recipients}') ORDER BY seq),'[]') FROM fixture_events WHERE seq>${from})))
            FROM exchange_nodes CROSS JOIN qd CROSS JOIN qr WHERE ref$=${lit(e.address)};`));
    return {state,events,seq};
}

function handler(id) {
    if ([5,11].includes(id)) return null;
    if (id===12) return {'*':{action:'auto',send_back:true}};
    return {[docType]:{action:'ignore'},[stock]:{action:'ignore',send_back:![3,10].includes(id)}};
}

function replay(a,b,id) {
    const name='lab'+String(id).padStart(2,'0');
    const cross=[7,8,13,14].includes(id),partial=[9,10].includes(id);
    const noHandler=id===11,automatic=[5,11,12].includes(id);
    const state=new Map(),messages=new Map(),trace=[];
    for (const e of [a,b]) {
        e.flag('source_role',e===a?'slave':'master');
        if (!noHandler) e.flag('observe_items');
        e.check(`(SELECT count(*)=2 FROM a_exchange_plan_content
            WHERE plan_type_id=(a_exchange_plan(${e.p})).plan_type_id)`);
        state.set(e,observe(e,0));
    }
    function step(e,label,action) {
        const before=state.get(e);
        const result=action();
        const {state:after,events,seq}=observe(e,before.seq);
        state.set(e,{state:after,seq});
        trace.push({side:e.side,step:label,before:before.state,after,events,result});
        return result;
    }
    const put=(e,d,value)=>step(e,'stock:'+value,()=>e.sets(stock,d,[balance(d,value)]));
    function send(e,tag) {
        const m=step(e,'send:'+tag,()=>{
            const wire=e.export();
            messages.set(tag,wire);
            return JSON.parse(wire);
        });
        const {before,after,events}=trace.at(-1);
        assert.equal(m.header.message_no,Number(tag[1])+1);
        assert.equal(m.header.received_no,before.received);
        assert.equal(m.header.message_no,after.sent);
        assert.deepEqual(m.items.map(x=>x.type),[...before.regD?[docType]:[],...before.regR?[stock]:[]]);
        assert.deepEqual(events.filter(x=>x.event==='item').map(x=>[x.type,x.kind]),
            noHandler?[]:m.items.map(x=>[x.type,x.kind]));
        for(const i of m.items) {
            if(i.type===docType) assert.equal(i.kind,before.exists?'object':'deletion');
            if(i.type===stock) assert.deepEqual(i.rows.map(x=>x.value$),before.rows?[before.qty]:[]);
        }
        if(tag.endsWith('3')) assert.deepEqual(m.items,[]);
        return m;
    }
    function read(e,tag) {
        const m=JSON.parse(messages.get(tag));
        const res=step(e,'read:'+tag,()=>e.import(messages.get(tag)));
        const {after,events}=trace.at(-1);
        assert.equal(res.status,'accepted');
        assert.equal(res.number,m.header.message_no);
        assert.equal(res.ack,m.header.received_no);
        assert.equal(after.received,res.number);
        assert.equal(res.applied+res.deleted+res.deleted_noop+res.ignore,m.items.length);
        assert.deepEqual(events.filter(x=>x.event==='item').map(x=>[x.type,x.kind]),
            noHandler?[]:m.items.map(x=>[x.type,x.kind]));
        const object=m.items.find(i=>i.kind==='object');
        if(object){
            const row=there(e,object.ref);
            const existed=trace.at(-1).before.exists;
            const doc=events.filter(ev=>ev.type===docType);
            const expected=[...(noHandler?[]:['item']),'before_write','on_write'];
            assert.deepEqual(doc.map(ev=>ev.event),expected);
            for(const ev of doc){
                if(ev.event==='item') assert.deepEqual([ev.key,ev.proposed,ev.local],[row,row,existed?row:undefined]);
                else assert.deepEqual([ev.ref,ev.operation,ev.load],[row,existed?'update':'insert',true]);
            }
        }
        if(tag!=='C1') assert.equal(res.ignore,0);
        return res;
    }

    const d=step(a,'doc:ORIGINAL',()=>document(a,'D','ORIGINAL')),q=there(b,d);
    put(a,d,10);
    send(a,'M0');read(b,'M0');send(b,'C0');read(a,'C0');
    step(a,'doc:MASTER',()=>document(a,'D','MASTER',d));
    if (!partial) put(a,d,10);
    const m1=send(a,'M1');
    assert.equal(m1.items.length,partial?1:2);
    step(b,'delete',()=>b.remove(docType,q));
    const c1=send(b,'C1');
    assert.equal(c1.items.find(x=>x.type===docType).kind,'deletion');
    assert.deepEqual(c1.items.find(x=>x.type===stock).rows,[]);
    read(b,'M1');
    assert.equal(state.get(b).state.rows,partial?0:1);
    put(b,q,30);
    if([6,7,8].includes(id)) send(b,'C2');
    const choice=handler(id);
    if (choice) a.flag('receive',choice);
    const late=read(a,'C1');
    if(choice) a.resetFlags('receive');
    assert.equal(late.ignore,automatic?1:2);
    assert.equal(late.send_back,id===12?2:choice?.[stock]?.send_back?1:0);
    const home=state.get(a).state;
    assert.equal(home.exists,!automatic);
    assert.deepEqual(home.noD,id===12?[-1]:automatic?[]:[2]);
    assert.deepEqual(home.noR,partial?id===9?[-1]:[]:[2]);
    assert.equal(home.qty,10);
    if ([13,14].includes(id)) send(b,'C2');
    if(id===6) read(a,'C2');
    const m2=send(a,'M2');
    assert.equal(m2.items.length,id===6?0:[5,10,11].includes(id)?1:2);
    if(id===9) {
        assert.deepEqual(state.get(a).state.noD,[2]);
        assert.deepEqual(state.get(a).state.noR,[3]);
    }
    if(id===12) {
        assert.equal(m2.items.find(x=>x.type===docType).kind,'deletion');
        assert.equal(m2.items.find(x=>x.type===stock).rows[0].value$,10);
    }
    const cFirst=[7,13].includes(id);
    if(cFirst) read(a,'C2');
    read(b,'M2');
    if(!cross && id!==6) {
        const c2=send(b,'C2');
        assert.equal(c2.items.length,id===10?1:0);
    }
    if(!cFirst && id!==6) read(a,'C2');
    const check=final=>{
        for(const e of [a,b]) {
            const s=state.get(e).state;
            assert.equal(s.qty,[6,10].includes(id)||cross&&e===a?30:10);
            assert.equal(s.rows,1);
            assert.equal(s.active,true);
            assert.equal(s.exists,e===a?!automatic:id!==12);
            if(s.exists) assert.equal(s.doc,'MASTER');
            assert.deepEqual([s.noD,s.noR],[[],id===10&&e===b&&!final?[3]:[]]);
        }
    };
    check(false);
    if(cFirst||id===6) {send(b,'C3');read(a,'C3');}
    if(id!==6) {send(a,'M3');read(b,'M3');}
    if(cross&&!cFirst) {send(b,'C3');read(a,'C3');}
    check(true);
    evidence(a,'RIB '+name,{id,choice,noHandler,trace,final:[state.get(a).state,state.get(b).state]});
}

async function series(t,ids) {
    const options={numbers:'next',rib:true};
    for(const id of ids) {
        console.log('RIB start',id);
        await pair(t,(a,b)=>replay(a,b,id),{left:options,right:options});
    }
}
export async function ribAuto(t) {await series(t,[5,11,12]);}
export async function ribReturn(t) {await series(t,[3,4,9,10]);}
export async function crossed(t) {await series(t,[6,7,8,13,14]);}
