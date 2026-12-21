import assert from 'node:assert/strict';
import {pair} from './lab.mjs';
import {lit} from './stand.mjs';
import {fields,partner,convert,rowFor,manual,pick,evidence,events,queue} from './checks.mjs';
import {entry,party} from './wire.mjs';
import {runtime,exportRequest,importRequest} from './runtime.mjs';
import {ok,accepted,refusal,isolated} from './boundary.mjs';
import {rates,entry as rate,select,byOrg} from './groups.mjs';
import {balance,document,there,pickSets,docType,records,salesRow} from './sets.mjs';

const save=(id,code,value='Last',version=null)=>({action:'save',table:party,
    fields:fields(code,value,id,version===null?{}:{'-16':version}),load:version===null});
const deleteItem=(ref,version)=>({action:'delete',table:party,ref,version});
const removeThrough=(e,upTo)=>manual(e,{erase:true,upTo});

function intervention(b,mode,y,code,version) {
    return {
        during:[save(y,code,'Last',version)],same:[save(y,code,'First',version)],load:[save(y,code)],
        delete:[deleteItem(y,version)],recreate:[deleteItem(y,version),save(y,code)],create:[save(y,code)],
        register:[{action:'record',plan:b.plan,node:b.address,table:party,keys:[{ref:y}]}],
        ignore:[save(y,code,'Last',version)],other:[save(undefined,'Other')],fresh:[]
    }[mode];
}

function seed(a,b,code,existing=true,deletion=false) {
    const x=partner(a,code,'First');
    const y=convert(b,party,x);
    let sent;
    if(existing) {
        b.write(party,fields(code,'First',y),true);
        const out=JSON.parse(b.export({filter:pick(party,y)}));
        sent=out.header.message_no;
        assert.equal(rowFor(b,y).message_no$,sent);
    }
    if(deletion)assert.equal(a.remove(party,x,true),'t');
    const packet=a.export({filter:pick(party,x)});
    const version=existing?entry(b,party,y).version$:null;
    return {x,y,packet,sent,version};
}

// A wrapper can run its own ordinary writes before materializing an
// item, after applying it, and after EndRead. They have no Sender.
export async function wrapRead(t) {
    await pair(t,(a,b)=>runtime(b,async call=>{
        const observations=[];
        for (const [i,stage] of ['before_read','before_items','after_items','after_read'].entries()) {
            const code='Step'+i;
            const {y,packet,sent,version}=seed(a,b,code);
            const last=i>=2;
            b.flag(stage,[save(y,code,'Last',version+Number(last))]);
            const request=importRequest(packet);
            b.flag('after_import','deny');
            await isolated(b,'Late refusal rolls back '+stage,async()=>{
                refusal(await call(request),'exchange_refused');
            });
            b.resetFlags('after_import');
            const stats=accepted(await call(request));
            b.resetFlags(stage);
            assert.equal(stats.applied,1);
            const writes=events(b,party,y).filter(x=>x.event==='on_write').slice(-2);
            assert.deepEqual(writes.map(x=>x.initial.sender),last?[b.address,null]:[null,b.address]);
            assert.deepEqual(writes.map(x=>x.load_mode),last?[true,false]:[false,true]);
            const row=entry(b,party,y);
            assert.equal(row.version$,version+2);
            assert.equal(row.description$,last?'Last':'First');
            const pending=rowFor(b,y);
            if(last)assert.equal(pending.message_no$,null);
            else assert.equal(pending,undefined);
            removeThrough(b,sent);
            assert.deepEqual(rowFor(b,y),pending);
            observations.push({stage,packet,sent,stats,pending,row,writes});
        }
        evidence(b,'Ordinary writes around read phases and old receipts',{observations});
    }));
}

// Cancel releases the local reader or writer. Within a linked file
// operation the wrapper still owes its caller the authorized response.
export async function restartPhases(t) {
    await pair(t,async(a,b)=>{
        const x=partner(a,'Try','First');
        const version=entry(a,party,x).version$;
        a.flag('restart_write');
        a.flag('after_cancel',[save(x,'Try','Last',version)]);
        let packet;
        const req=exportRequest(a);
        await runtime(a,async call=>{
            packet=ok(await call(req));
            a.resetFlags('restart_write','after_cancel');
            assert.equal(ok(await call(req)),packet);
        });
        const data=JSON.parse(packet);
        assert.equal(data.header.message_no,1);
        assert.deepEqual(data.items.map(i=>i.data.description$),['Last']);
        assert.equal(rowFor(a,x).message_no$,1);
        b.flag('restart_read');
        await runtime(b,async call=>{
            assert.equal(accepted(await call(importRequest(packet))).applied,1);
        });
        assert.equal(b.state().received,1);
        assert.equal(entry(b,party,convert(b,party,x)).description$,'Last');
        assert.equal(a.import(b.export()).removed,1);
        evidence(a,'Cancel and start again in a linked configuration call',{packet});
    });
}

// Read the current local version only when handing the item to the
// application. A second change to *that* instance before Write conflicts.
// Recording a change and writing another identity both keep it writable.
export async function readVersions(t) {
    await pair(t,(a,b)=>runtime(b,async call=>{
        const observations=[];
        const trace=()=>Number(b.sql('SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM fixture_witness;'));
        const cases=['during','same','load','delete','recreate','create','register','ignore','other'];
        for (const [i,mode] of cases.entries()) {
            const code='V'+i;
            const {x,y,packet,sent,version}=seed(a,b,code,mode!=='create');
            const commands=intervention(b,mode,y,code,version);
            b.flag('observe_items');
            b.flag('during_receive',commands);
            const req=importRequest(packet);
            if (['during','same','load','delete','recreate','create'].includes(mode)) {
                b.flag('before_write',{table:party,load:true,ref:y,trace_load:true});
                const before=trace();
                await isolated(b,'An already read object changed before Write '+mode,async()=>{
                    refusal(await call(req),'exchange_refused');
                });
                const count=trace()-before;
                assert.equal(count,['load','recreate','create'].includes(mode)?2:1,mode);
                b.resetFlags('before_write','during_receive');
                assert.equal(accepted(await call(req)).applied,1);
                observations.push({mode,count,packet,commands});
            } else {
                if(mode==='ignore')b.flag('receive',{[party]:{action:'ignore'}});
                const result=accepted(await call(req));
                assert.equal(result.ignore,Number(mode==='ignore'));
                assert.equal(result.applied,Number(mode!=='ignore'));
                observations.push({mode,packet,commands,result});
            }
            b.resetFlags();
            if(sent!==undefined)removeThrough(b,sent);
            const actual=entry(b,party,y);
            assert.equal(actual.description$,mode==='ignore'?'Last':'First');
            if(mode==='ignore')assert.equal(rowFor(b,y).message_no$,null);
            else assert.equal(rowFor(b,y),undefined);
            if(mode==='other')b.check("EXISTS(SELECT FROM test_partner WHERE code$='Other')");
            assert.equal(y,convert(b,party,x));
        }
        evidence(b,'Read version, actual Write, explicit skip and unchanged version',{observations});
    }));
}

// A received deletion contains a reference. The
// deletion looks up that reference at Write, after the item callback.
export async function readDeletions(t) {
    await pair(t,(a,b)=>runtime(b,async call=>{
        const observations=[];
        const cases=['during','same','load','delete','recreate','create','fresh','register','ignore','other'];
        for(const [i,mode] of cases.entries()) {
            const code='RD'+i;
            const {y,packet,sent,version}=seed(a,b,code,true,true);
            if(mode==='create'||mode==='fresh')assert.equal(b.remove(party,y),'t');
            const commands=intervention(b,mode,y,code,version);
            b.flag('observe_items');
            b.flag('during_receive',commands);
            const ignored=mode==='ignore';
            const absent=mode==='fresh'||mode==='delete';
            const removed=!(ignored||absent);
            if(ignored)b.flag('receive',{[party]:{action:'ignore'}});
            const req=importRequest(packet);
            if(removed) {
                b.flag('before_delete',{table:party,load:true,ref:y,deny:true});
                await isolated(b,'Current version still requires BeforeDelete '+mode,async()=>{
                    refusal(await call(req),'exchange_refused');
                });
                b.resetFlags('before_delete');
            }
            const stats=accepted(await call(req));
            b.resetFlags();
            assert.deepEqual([stats.deleted,stats.deleted_noop,stats.ignore],[+removed,+absent,+ignored]);
            if(ignored)assert.equal(entry(b,party,y).description$,'Last');
            else b.check(`NOT EXISTS(SELECT FROM test_partner WHERE ref$=${lit(y)})`);
            const calls=events(b,party,y,'before_delete').filter(event=>event.load_mode);
            assert.equal(calls.length,+removed);
            if(removed)assert.equal(calls[0].initial.sender,b.address);
            const pending=rowFor(b,y);
            if(removed)assert.equal(pending,undefined);
            else assert.equal(pending.message_no$,null);
            removeThrough(b,sent);
            assert.deepEqual(rowFor(b,y),pending);
            observations.push({mode,packet,commands,stats,calls,pending});
        }
        evidence(b,'Applying an object deletion to the current local row',{observations});
    }));
}

// Record sets are not versioned objects. An edit to one physical row
// does not turn a subsequent Write(True) of its group into a conflict.
function groupChange(a,b,stage,mode) {
    const org=stage.slice(0,2)+mode;
    const initial=[rate(org,'X',10),rate(org,'Y',20)];
    for(const e of [a,b])e.rows(rates,initial);
    const options=select(rates,byOrg(org));
    const prior=JSON.parse(b.export(options)).header.message_no;
    const pending=()=>queue(b,rates,`org$=${lit(org)} AND node_ref$=${lit(b.address)}`);
    assert.equal(pending()[0].message_no$,prior);
    const packet=a.export(options);
    const row=rate(org,mode==='new'?'Z':'X',mode==='clear'?undefined:30);
    const commands=[{action:'group',table:rates,op:mode==='clear'?'delete':'write',rows:[row]}];
    const during=stage==='during_receive';
    if(during) {
        b.flag('observe_items');
        b.flag(stage,commands);
    } else {
        b.flag(stage,{table:rates,nested:commands});
    }
    const skipped=mode==='ignore';
    if(skipped)b.flag('receive',{[rates]:{action:'ignore'}});
    const stat=b.import(packet);
    assert.equal(stat[skipped?'ignore':'applied'],1);
    b.resetFlags();
    const current=JSON.parse(b.sql(`SELECT jsonb_agg(jsonb_build_array(key_code$,value$) ORDER BY key_code$)
        FROM test_rates WHERE org$=${lit(org)};`));
    const expected=[['X',10],['Y',20]];
    if(stage==='on_write'||skipped) {
        if(mode==='new')expected.push(['Z',30]);
        else if(mode==='clear')expected.shift();
        else expected[0][1]=30;
    }
    assert.deepEqual(current,expected);
    const numbered=pending();
    assert.equal(numbered.length,1);
    assert.equal(numbered[0].message_no$,null);
    removeThrough(b,prior);
    assert.deepEqual(pending(),numbered);
    evidence(b,'Record set written before or during replacement',{stage,commands,packet,stat,current,numbered});
}

export async function sameGroup(t) {
    await pair(t,(a,b)=>{
        for(const mode of ['edit','clear','new','ignore'])groupChange(a,b,'during_receive',mode);
    });
}

export async function nestedGroup(t) {
    await pair(t,(a,b)=>{
        for(const phase of ['before_write','on_write']) {
            for(const mode of ['edit','clear','new'])groupChange(a,b,phase,mode);
        }
    });
}

// BeforeWrite can replace even the same recorder's rows. The outer
// write has to refresh slices, balances and turnovers using the latest
// rows, including dimensions and dates introduced by that handler.
export async function nestedRecorder(t) {
    await pair(t,(a,b)=>{
        for(const stage of ['before_write','on_write'])for(const clear of [false,true]) {
            const code=stage.slice(0,2)+(clear?'0':'1');
            const d=document(a,code);
            const y=there(b,d);
            const list=[['test_prices',salesRow],['test_stock',balance],['test_sales',salesRow]];
            for(const [table,make] of list)a.sets(table,d,[make(d,11,code)]);
            assert.equal(b.import(a.export(pickSets(d,docType))).applied,1);
            for(const [table,make] of list) {
                const nested=clear?[]:[{...make(y,30,code),'-13':'2026-11-18T00:00:00.000Z'}];
                b.flag(stage,{table,nested:[{action:'set',table,rows:nested}]});
                const packet=a.export(pickSets(d,table));
                const result=b.import(packet);
                assert.equal(result.applied,1);
                b.resetFlags();
                const stored=records(b,table,y);
                const later=stage==='on_write';
                const last=later?clear?0:30:11;
                assert.deepEqual(stored.map(r=>r.value$),last?[last]:[]);
                if(last)assert.match(stored[0].period$,later?/^2026-11-18/:/^2026-12-19/);
                const projections=table==='test_prices'?['slice_first','slice_last']:
                    table==='test_stock'?['balance']:['turnover'];
                for(const part of projections){
                    const select=`FROM ${table}$${part} WHERE article$=${lit(code)}`;
                    const end=part==='balance'?" AND period$='3999-11-01'":'';
                    assert.equal(Number(b.sql(`SELECT coalesce(sum(value$),0) ${select}${end};`)),last);
                    if(!later)b.check(`NOT EXISTS(SELECT ${select} AND period$<'2026-12-01' AND value$<>0)`);
                }
                const history=events(b,table,y).map(v=>[v.event,v.load_mode]);
                assert.deepEqual(history,later?[
                    ['before_write',true],['before_write',false],['on_write',false],['on_write',true]
                ]:[
                    ['before_write',false],['on_write',false],['before_write',true],['on_write',true]
                ]);
                assert.deepEqual(queue(b,table),[]);
                evidence(b,'Nested replacement of one recorder',{stage,clear,nested,packet,stored,result,history});
            }
            assert.equal(a.import(b.export()).removed,4);
        }
    });
}
