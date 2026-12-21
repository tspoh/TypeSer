import assert from 'node:assert/strict';
import {another,json,lab,pair} from './lab.mjs';
import {lit} from './stand.mjs';
import {events,evidence,manual,manualSQL,queue,unchanged} from './checks.mjs';
import {actor,edit,entry,rates,select} from './groups.mjs';
import {orderedSQL} from './races.mjs';
import {filterModel} from './generation.mjs';
import {indexes} from './storage.mjs';

const calendar='test_calendar',period='test_period';
const unit={filter:{}};
const byKey={table:rates,keys:[unit]};
const row=(org$,key_code$,value$)=>({org$,key_code$,value$});
const pending=(e,table=rates)=>queue(e,table,`node_ref$=${lit(e.address)}`);
const numbers=e=>pending(e).map(r=>r.message_no$);
const recorded=e=>e.value(`a_exchange_is_change_recorded(pg_temp.lab_ctx(),${e.p},${e.remote},'test_rates',${json(unit)})`);
const read=e=>JSON.parse(e.sql(`SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY org$,key_code$),'[]') FROM test_rates t;`));
function group(body,table,rows) {
    const {items}=JSON.parse(body);
    const matches=items.filter(i=>i.type===table);
    assert.equal(matches.length,1);
    const [{change_id,...value}]=matches;
    assert.match(change_id,/^[0-9a-f-]{36}$/);
    assert.deepEqual(value,{kind:'info_register_set',type:table,filter:{},rows});
    return change_id;
}

function storage(e) {
    const p=e.model.payload();
    const result={};
    for (const table of [rates,calendar,period]) {
        const k=p.exchange_plan_bindings[0].content.find(c=>c.chngr_table_name===table+'$chngr');
        assert.deepEqual(k.key_ids,[]);
        result[table]=indexes(e,table,k,table===rates?2:1);
    }
    return result;
}

function exchange(a,b) {
    const ac=another(a,'C'),bc=another(b,'C'),deny=another(a,'C','other_nodes');
    const queueIndexes=storage(a);
    const key={...byKey,erase:true};
    // An explicit empty set can be registered even without a physical row.
    // Enumerating all data of a type or plan finds no such row.
    for (const e of [a,deny]) {
        e.run(`BEGIN;
            DO $plan$ DECLARE ctx a_ctx:=pg_temp.lab_ctx(); BEGIN
                ${manualSQL(e,{})}
                IF EXISTS(SELECT FROM test_rates$chngr WHERE node_ref$=${e.remote}) THEN
                    RAISE EXCEPTION 'Unexpected key of an empty table';
                END IF;
            END $plan$;
            ROLLBACK;`);
        manual(e,{table:rates});
        assert.equal(recorded(e),'f');
        manual(e,byKey);
        assert.equal(recorded(e),'t');
        assert.deepEqual(numbers(e),[null]);
        manual(e,key);
        assert.equal(recorded(e),'f');
    }
    const x=entry('A','X',10),y=entry('A','Y',20),z=entry('B','X',30);
    const expected=[row('A','X',10),row('A','Y',20),row('B','X',30)];
    for (const e of [a,b]) {
        e.rows(rates,[x,y]);
        e.rows(rates,[z]);
        assert.deepEqual(numbers(e),[null]);
        assert.deepEqual(read(e),expected);
    }
    assert.deepEqual(numbers(deny),[]);
    const extra={table:rates,keys:[{filter:{org$:'A'}}]};
    manual(deny,extra);
    assert.deepEqual(numbers(deny),[null]);
    manual(deny,{...extra,erase:true});
    assert.deepEqual(numbers(deny),[]);
    manual(deny,{table:rates});
    assert.deepEqual(numbers(deny),[null]);
    unchanged(a,'T12 SelectChanges cannot query excluded dimensions',
        ()=>a.export({...select(rates,{org$:'A'}),error:/exchange_extra_field/}));
    assert.deepEqual(numbers(ac),[null]);
    assert.equal(queue(a,rates).length,3);
    const [peer]=pending(a);
    assert.deepEqual(Object.keys(peer).sort(),['change_id$','channel_id$','key_id$','message_no$','node_ref$','plan_type_id$']);
    a.check(`(SELECT val='{}' FROM a_exchange_key WHERE key_id=${peer.key_id$})`);
    assert(queue(a,rates).every(q=>q.key_id$===peer.key_id$));
    actor(a,'Partial');
    unchanged(a,'T25 one hidden row in whole register',()=>{
        a.export({...select(rates,{}),error:/exchange_access_denied/});
        manual(a,{...key,error:/exchange_access_denied/});
    });
    actor(a,'Owner');
    // The first declared dimension is org$, even when its name sorts last.
    const all=expected;
    const one=a.export(select(rates,{}));
    assert.equal(group(one,rates,all),peer.change_id$);
    assert.deepEqual(numbers(a),[1]);
    const stored=queue(a,rates);
    a.publish();
    assert.deepEqual(storage(a),queueIndexes);
    assert.deepEqual(queue(a,rates),stored);
    assert.equal(a.export({request:null,retry:1}),one);
    const two=a.export({filter:[{type:rates}]});
    assert.equal(group(two,rates,all),peer.change_id$);
    assert.deepEqual(numbers(a),[1]);
    assert.deepEqual(numbers(ac),[null]);
    assert.deepEqual(numbers(deny),[null]);
    manual(a,byKey);
    const changed=pending(a);
    assert.deepEqual(numbers(a),[null]);
    assert.notEqual(changed[0].change_id$,peer.change_id$);
    manual(a,{erase:true,upTo:2});
    assert.deepEqual(pending(a),changed);

    group(b.export(),rates,all);
    b.rows(rates,[entry('C','Y',40)]);
    const local=read(b),sender=pending(b),other=pending(bc);
    assert.deepEqual(local,[...expected,row('C','Y',40)]);
    assert.deepEqual(numbers(b),[null]);
    const trace=[];
    for (const packet of [one,two]) {
        const before=events(b,rates).length;
        const result=b.import(packet,{numbers:'next'});
        assert.equal(result.applied,1);
        const calls=events(b,rates).slice(before);
        assert.deepEqual(calls.map(x=>x.event),['before_write','on_write']);
        assert.equal(calls[0].initial.sender,b.address);
        assert.deepEqual(calls[0].initial.replacement,true);
        assert.deepEqual(read(b),expected);
        assert.deepEqual(pending(b),sender);
        assert.deepEqual(numbers(bc),[null]);
        assert.notEqual(pending(bc)[0].change_id$,other[0].change_id$);
        manual(b,{erase:true,upTo:1});
        assert.deepEqual(pending(b),sender);
        trace.push({packet:JSON.parse(packet),result,rows:read(b),sender:numbers(b),third:numbers(bc)});
    }
    manual(b,key);
    a.rows(rates,[entry('A','X'),entry('A','Y'),entry('B','X')],'delete');
    const empty=a.export();
    group(empty,rates,[]);
    actor(b,'KeepX');
    unchanged(b,'T25 one protected row prevents whole group deletion',
        ()=>b.import(empty,{numbers:'next',error:/exchange_access_denied/}));
    actor(b,'Owner');
    assert.equal(b.import(empty,{numbers:'next'}).applied,1);
    assert.deepEqual(read(b),[]);
    assert.deepEqual(numbers(b),[]);
    assert.deepEqual(numbers(bc),[null]);
    assert.equal(a.import(b.export()).removed,1);
    assert.deepEqual(numbers(a),[]);
    assert.deepEqual(numbers(ac),[null]);
    assert.deepEqual(numbers(deny),[null]);
    evidence(a,'T02 T12 T25 T50 T60 empty main filter, sender, third node, Deny and old ACK',
        {queueIndexes,stored,changed,local,trace,empty:JSON.parse(empty),remaining:queue(a,rates)});
}

function periods(a,b) {
    const date=(m,d=1)=>'2026-'+m+'-'+String(d).padStart(2,'0')+'T00:00:00.000Z';
    const seen=(e,source)=>JSON.parse(e.sql(`SELECT coalesce(jsonb_agg(to_jsonb(t) ||
        jsonb_build_object('period$',to_char(period$,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
        ORDER BY period$,org$,key_code$),'[]')
        FROM ${source} t;`));
    const raw=[entry('A','X',10),entry('A','Y',20),entry('B','X',30)].map(v=>
        ({...v,'-13':date(12,v[1]==='B'?17:18)}));
    const expected=[['B','X',30,17],['A','X',10,18],['A','Y',20,18]].map(([org,code,value,d])=>
        ({...row(org,code,value),period$:date(12,d)}));
    const monthly=[{'-13':date(11),1:10},{'-13':date(12),1:20}];
    const months=monthly.map(v=>({period$:v[-13],value$:v[1]}));
    const states=[];
    for (const op of ['write','delete']) {
        a.rows(calendar,op==='write'?raw:raw.map(({3:value,...key})=>key),op);
        a.rows(period,op==='write'?monthly:monthly.map(v=>({'-13':v[-13]})),op);
        for (const table of [calendar,period]) assert.equal(pending(a,table).length,1);
        const packet=a.export();
        const rows=op==='write'?expected:[];
        assert.equal(JSON.parse(packet).items.length,2);
        group(packet,calendar,rows);
        group(packet,period,op==='write'?months:[]);
        b.rows(calendar,[{...entry('C','Y',40),'-13':date(12,18)}]);
        assert.equal(b.import(packet,{numbers:'next'}).applied,2);
        const live=seen(b,calendar);
        assert.deepEqual(live,rows);
        for (const edge of ['first','last']) assert.deepEqual(seen(b,calendar+'$slice_'+edge),live);
        assert.deepEqual(JSON.parse(b.sql(`SELECT coalesce(jsonb_agg(jsonb_build_object(
            'period$',to_char(period$,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'value$',value$) ORDER BY period$),'[]')
            FROM test_period;`)),op==='write'?months:[]);
        assert.equal(pending(b,calendar).length,1);
        manual(b,{table:calendar,erase:true});
        assert.equal(a.import(b.export()).removed,2);
        states.push({packet:JSON.parse(packet),live});
    }
    evidence(b,'T12 T50 empty main filter with and without physical dimensions', {states});
}

async function concurrent(a) {
    const write=(org,value)=>lab+`SELECT pg_temp.group_rows('test_rates',${json([entry(org,'X',value)])});`;
    for (const end of ['COMMIT','ROLLBACK']) {
        const reverse=end==='ROLLBACK';
        await orderedSQL(a,'T12 T16 empty main filter locks one group across dimensions',
            write(reverse?'B':'A',reverse?90:10),write(reverse?'A':'B',reverse?40:30),{end});
        const rows=[row('A','X',reverse?40:10),row('B','X',30)];
        assert.deepEqual(read(a),rows);
        assert.deepEqual(numbers(a),[null]);
        group(a.export(),rates,rows);
    }
    const moved=JSON.parse(edit(a,rates,entry('A','X'),{1:'D'}));
    assert.deepEqual(moved.key,entry('D','X'));
    assert.deepEqual(numbers(a),[null]);
    group(a.export(),rates,[row('B','X',30),row('D','X',40)]);
}

export async function wholeRegister(t) {
    const left={model:await filterModel()},right={model:await filterModel('SUB')};
    await pair(t,async(a,b)=>{
        b.numbers('next');
        exchange(a,b);
        periods(a,b);
        await concurrent(a);
    },{left,right});
}
