import assert from 'node:assert/strict';
import {docType,info,document,movement,pickSets,there,records} from './sets.mjs';
import {pair} from './lab.mjs';
import {accepted as readReply,Refusal} from './files.mjs';
import {lit} from './stand.mjs';
import {runtime,exportRequest,importRequest} from './runtime.mjs';
import {openDriver,childDelivery} from './driver.mjs';
import {contest} from './races.mjs';
import {accepted,ok,refusal,isolated,modify,runOnce} from './boundary.mjs';
import {convert,events,evidence,hash,partner,queue,pick,rowFor,unchanged} from './checks.mjs';

const modes=numbers=>({left:{numbers},right:{numbers}});
const head=body=>JSON.parse(body).header;
const items=body=>JSON.parse(body).items;
const number=body=>head(body).message_no;
const received=body=>head(body).received_no;
const withAck=(body,ack)=>modify(body,(_,h)=>h.received_no=ack);

export async function ordering(t) {
    for (const mode of ['next','greater','any']) await pair(t,async(a,b)=>{
        const req=exportRequest(a);
        const x=partner(a,'X','v1');
        const m1=ok(await runOnce(a,req));
        assert.equal(number(m1),1);
        partner(a,'X','v2',x);
        if (mode==='any') {
            assert.equal(accepted(await runOnce(a,importRequest(b.export()))).number,1);
            for (let n=2;n<5;n++) assert.equal(number(a.export()),n);
        }
        const later=ok(await runOnce(a,exportRequest(a)));
        assert.equal(number(later),mode==='any'?5:2);
        assert.equal(items(later)[0].data.description$,'v2');
        await isolated(a,'T10 lost file replay after local edit '+mode,async()=>{
            const old=ok(await runOnce(a,exportRequest(a,req.value[3],1)));
            assert.equal(old,m1);
            assert.equal(ok(await runOnce(a,req)),m1);
            assert.equal(items(old)[0].data.description$,'v1');
        });
        await runtime(b,async call=>{
            const send=(body,...args)=>call(importRequest(body,...args));
            if (mode==='next') {
                await isolated(b,'T07 T10 cannot bypass gap by omitting or overriding modes',async()=>{
                    assert.equal(refusal(await send(later),'exchange_number_gap').expected,1);
                    for (const override of ['any','greater',4,null]) refusal(await send(later,override),'exchange_mode_denied');
                    refusal(await call({trigger_id:2,value:{1:m1,2:'next',3:'ignore'}}),'exchange_invalid_parameters');
                });
                assert.equal(accepted(await send(m1)).number,1);
            }
            const last=accepted(await send(later));
            assert.equal(last.number,number(later));
            assert.equal(last.ack,mode==='any'?1:0);
            if(mode==='any') {
                assert.equal(accepted(await send(m1)).applied,1);
                b.check("EXISTS(SELECT FROM test_partner WHERE code$='X' AND description$='v1')");
                assert.equal(b.state().received,5);
                assert.equal(accepted(await send(later)).applied,1);
            }
            await isolated(b,'T10 T66 old number, accepted history and substitution '+mode,async()=>{
                if (mode!=='any') {
                    refusal(await send(m1),'exchange_old_number');
                    refusal(await send(later),'exchange_old_number');
                }
                refusal(await send(modify(later,(_m,_h,i)=>i.data.description$='forged')),
                    mode==='any'?'message_mismatch':'exchange_old_number');
            });
            b.check("EXISTS(SELECT FROM test_partner WHERE code$='X' AND description$='v2')");
            assert.equal(b.state().received,number(later));
        });
        const lost=b.export(),next=b.export();
        assert.equal(received(lost),number(later));
        assert.equal(queue(a,'test_partner').length,1);
        const reply=await runOnce(a,importRequest(next));
        if (mode==='next') {
            assert.equal(refusal(reply,'exchange_number_gap').expected,1);
            assert.equal(b.export({retry:1,request:null}),lost);
            assert.equal(accepted(await runOnce(a,importRequest(lost))).removed,1);
            assert.equal(accepted(await runOnce(a,importRequest(next))).removed,0);
        } else assert.equal(accepted(reply).removed,1);
        assert.deepEqual(queue(a,'test_partner'),[]);
        a.check(`NOT EXISTS(SELECT FROM a_exchange_packet WHERE outgoing AND
            (body IS NOT NULL OR NOT accepted)) AND
            (SELECT count(*) FROM a_exchange_packet WHERE outgoing)=${number(later)}`);
        refusal(await runOnce(a,req),'export_released');
        evidence(a,'T10 order, lost ACK and released archive '+mode,
            {first:hash(m1),last:hash(later),receipt:received(next),source:a.state(),receiver:b.state()});
    },modes(mode));
}

export async function oldBody(t) {
    await pair(t,async(a,b)=>{
        const x=partner(a,'X01','1'),dest=convert(b,'test_partner',x);
        const hold=()=>a.export({filter:pick('manual_item')});
        for(let i=1;i<=3;i++) assert.equal(b.import(hold()).number,i);
        const old=a.export();
        assert.equal(b.import(old).number,4);
        assert.equal(a.import(b.export()).removed,1);
        for(let i=5;i<=11;i++) assert.equal(b.import(hold()).number,i);
        partner(b,'X01','3',dest);
        const prior=rowFor(b,dest),before=events(b,'test_partner',dest);
        for (const mode of ['greater','next']) {
            b.numbers(mode);
            await isolated(b,'T10 B1-08 old number 4 at 11 '+mode,async()=>{
                refusal(await runOnce(b,importRequest(old,mode)),'exchange_old_number');
            });
        }
        b.numbers('any');
        b.flag('receive',{test_partner:{action:'ignore'}});
        const ignored=accepted(await runOnce(b,importRequest(old,'any')));
        assert.equal(ignored.ignore,1);
        assert.equal(b.state().received,11);
        assert.deepEqual(rowFor(b,dest),prior);
        b.check(`(SELECT description$='3' FROM test_partner WHERE ref$=${lit(dest)})`);
        assert.deepEqual(events(b,'test_partner',dest),before);
        b.resetFlags();
        const written=accepted(await runOnce(b,importRequest(old,'any')));
        assert.equal(written.applied,1);
        const state=b.state();
        assert.equal(state.received,11);
        assert.equal(state.ack,1);
        b.check(`(SELECT description$='1' FROM test_partner WHERE ref$=${lit(dest)})`);
        assert.deepEqual(queue(b,'test_partner'),[]);
        assert.equal(events(b,'test_partner',dest).length,before.length+2);
        b.numbers('next');
        for(let i=12;i<=13;i++) assert.equal(b.import(hold()).number,i);
        const missing=hold(),later=hold();
        assert.equal(refusal(await runOnce(b,importRequest(later)),'exchange_number_gap').expected,14);
        assert.equal(b.import(missing).number,14);
        assert.equal(b.import(later).number,15);
        evidence(b,'T10 B1-08 at 11: 4 ignored or written, Next requires 14 before 15',
            {old:JSON.parse(old),prior,before,ignored,written,state,after:events(b,'test_partner',dest)});
    });
}

// A lower receipt is independent of the message number. Preserve the
// technical watermark and execute both ordered transactions normally.
export async function regressions(t) {
    for (const mode of ['greater','next','any']) await pair(t,async(a,b)=>{
        for(let i=1;i<=3;i++) {
            assert.equal(a.import(b.export()).number,i);
            assert.equal(b.import(a.export()).ack,i);
        }
        partner(b,'Reverse');
        assert.equal(a.import(b.export()).number,4);
        partner(a,'Forward');
        const fourth=a.export(),fifth=a.export();
        const earlier=withAck(fourth,mode==='next'?0:2);
        const before=b.state();
        b.publish();
        assert.deepEqual(b.state(),before);
        const [one,two]=await contest(b,'T16 earlier receipt vs N+1 '+mode,importRequest(earlier),importRequest(fifth));
        assert.equal(one.observed.pg,two.observed.pg);
        const first=accepted(one),second=accepted(two);
        assert.equal(first.applied,1);
        assert.equal(first.removed,0);
        assert.equal(second.applied,1);
        assert.equal(second.removed,1);
        assert.equal(b.state().ack,4);
        assert.equal(b.state().received,5);
        assert.equal(b.state().state,'active');
        if(mode==='any') {
            assert.equal(accepted(await runOnce(b,importRequest(earlier))).applied,1);
            refusal(await runOnce(b,importRequest(fourth)),'message_mismatch');
        }
        assert.deepEqual(queue(b,'test_partner'),[]);
        evidence(b,'T09 T10 T16 two receipts '+mode,{first,second,before,after:b.state()});
    },modes(mode));
    await pair(t,async(a,b)=>{
        const d=document(a,'TWO'),q=there(b,d);
        document(b,'TWO','Original',q);
        assert.equal(a.remove(docType,d,true),'t');
        assert.equal(b.remove(docType,q,true),'t');
        const left=a.export(),right=b.export();
        for (const [e,file] of [[a,right],[b,left]]) {
            const saved=queue(e,docType);
            assert.equal(saved.length,1);
            assert.equal(saved[0].message_no$,1);
            const r=e.import(file);
            assert.deepEqual([r.deleted_noop,r.removed],[1,0]);
            assert.deepEqual(queue(e,docType),saved);
            evidence(e,'T13 deletion of an absent key retains its earlier registration',{saved,r});
        }
    },modes('next'));
    for (const remove of [true,false]) await pair(t,async(a,b)=>{
        const d=document(a,'ONE');
        const outgoing=a.export();
        const file=withAck(b.export(),42);
        const r=a.import(file,{remove});
        assert.deepEqual([r.number,r.ack,r.removed],[1,42,remove?1:0]);
        assert.equal(queue(a,docType).length,remove?0:1);
        if (!remove) assert.equal(rowFor(a,d,docType).message_no$,1);
        assert.deepEqual([a.state().received,a.state().sent,a.state().ack],[1,1,0]);
        assert.equal(a.export({request:null,retry:1}),outgoing);
        evidence(a,'T04 T10 explicit change removal with receipt beyond sent',{remove,r,state:a.state()});
    },modes('next'));
}

function unknownReplies(error) {
    const {code,msg}=error;
    const reply=(code,extra={})=>({ok:0,code,msg:['e:'+JSON.stringify({v:1,text:'typeser-exchange/2 '+code})],...extra});
    const invalid=[
        null,{},undefined,{ok:0,code},{ok:0,code,msg:[]},{ok:0,code,msg:[...msg,...msg]},
        ...[null,{},23,'','Unknown DB Error','e:broken','e:{"v":1}'].map(value=>({ok:0,code,msg:[value]})),
        {ok:0,code:'exchange_access_denied',msg},reply('unknown'),reply('exchange_number_gap',{expected:0}),
        reply('exchange_number_gap',{expected:1.2}),reply('exchange_number_gap',{expected:'1'})
    ];
    for (const value of invalid) assert.throws(()=>readReply(value),
        e=>e instanceof Refusal && e.action==='reconcile' && e.code==='unknown_result');
    assert.throws(()=>readReply(error),e=>e instanceof Refusal && e.action==='stop' && e.code===code);
    return invalid.length;
}

export async function fileRetry(t) {
    await pair(t,async(a,b)=>{
        const d=document(a,'Split'),q=there(b,d);
        a.sets(info,d,[movement(d,1)]);
        assert.equal(b.import(a.export()).applied,2);
        assert.equal(a.import(b.export()).removed,2);
        assert.equal(a.remove(docType,d),'t');
        const channel=openDriver(a,b);
        const {driver}=channel;
        const issue=(type,label)=>driver.issue(label,a.side,{...pickSets(d,type),dictionary:a.dictionary()});
        const one=await issue(docType,'document');
        assert.deepEqual(items(driver.read(one,'shared')).map(i=>i.kind),['deletion']);
        const two=await issue(info,'empty');
        assert.deepEqual(items(driver.read(two,'shared')).map(i=>[i.kind,i.rows]),[['recorder_register_set',[]]]);
        assert.equal(queue(a,docType)[0].message_no$,2);
        assert.equal(queue(a,info)[0].message_no$,3);
        const gap=childDelivery(channel,'empty');
        assert.equal(gap.code,'exchange_number_gap');
        assert.equal(gap.action,'restore');
        const applied=childDelivery(channel,'document');
        assert.equal(applied.stats.deleted,1);
        assert.deepEqual(records(b,info,q).map(r=>r.value$),[1]);
        const restart=childDelivery(channel,'document');
        assert.deepEqual(restart.stats,applied.stats);
        assert.deepEqual(restart.calls,{export:0,import:0});
        const cleared=childDelivery(channel,'empty');
        assert.equal(cleared.stats.applied,1);
        assert.deepEqual(records(b,info,q),[]);
        assert.equal(a.import(b.export()).removed,2);
        const resumed=channel.resume();
        await resumed.driver.sweep();
        assert(Object.values(resumed.record.transfers).every(p=>p.released));
        const invalidReplies=unknownReplies(refusal(await runOnce(a,exportRequest(a,undefined,99)),'exchange_no_archive'));
        const rejected=['exchange_invalid_phase','exchange_incomplete_operation','exchange_revision_changed'];
        // Exercise the installed response encoder. Each quoted public reason
        // must round-trip, including failures outside the regular import path.
        const replies=JSON.parse(a.value(`(SELECT jsonb_object_agg(code,a_exchange_error(
            CASE WHEN code='exchange_number_gap' THEN code||':1' ELSE code END))
            FROM (SELECT DISTINCT (regexp_matches(prosrc,
                $codes$'((?:exchange|export|message)_[a-z_]+)'$codes$,'g'))[1] AS code
                FROM pg_proc WHERE oid='a_exchange_error(text)'::regprocedure) q)`));
        for(const code of [...rejected,'exchange_number_gap','exchange_refused','message_mismatch','export_released'])
            assert(Object.hasOwn(replies,code),code);
        for (const [code,reply] of Object.entries(replies)) {
            assert.equal(reply.code,code);
            assert.throws(()=>readReply(reply),e=>e instanceof Refusal && e.code===code &&
                (!rejected.includes(code)||e.action==='reject'));
            assert.throws(()=>readReply({...reply,msg:['e:broken']}),
                e=>e instanceof Refusal && e.code==='unknown_result' && e.action==='reconcile');
        }
        evidence(a,'T10 T16 T26 split deletion, Next gap and durable technical retry',
            {gap,applied,restart,cleared,invalidReplies,rejected,publicCodes:Object.keys(replies),run:channel.run});
    },modes('next'));
}

export async function sameChange(t) {
    await pair(t,async(b,a)=>{
        const table='test_partner';
        partner(b,'Receipt');
        assert.equal(a.import(b.export()).applied,1);
        assert.equal(number(b.export()),2);
        const x=partner(a,'Value','WireFirst'),dest=convert(b,table,x);
        const first=a.export(),next=a.export();
        assert.deepEqual([number(first),number(next),received(first),received(next)],[1,2,1,1]);
        const id=items(first)[0].change_id;
        assert(id);
        assert.deepEqual(items(first),items(next));
        assert.equal(rowFor(a,x).message_no$,1);
        const reads=[];
        const local=()=>b.sql(`SELECT description$ FROM test_partner WHERE ref$=${lit(dest)};`);
        const apply=(file,n,removed)=>{
            const before=events(b,table,dest).length;
            const response=b.import(file,{numbers:'any'});
            assert.equal(response.applied,1);
            assert.equal(response.removed,removed);
            assert.equal(events(b,table,dest).length,before+2);
            const state=b.state();
            assert.deepEqual([state.sent,state.received,state.ack,local()],[2,n,1,'WireFirst']);
            assert.deepEqual(queue(b,table),[]);
            reads.push({digest:hash(file),response,state,saved:local()});
        };
        partner(b,'Value','Local',dest);
        assert.equal(queue(b,table).length,2);
        apply(first,1,1);
        partner(b,'Value','Edited',dest);
        apply(first,1,0);
        const changed=modify(first,(_m,_h,item)=>item.data.description$='ChangedWire');
        assert.equal(items(changed)[0].change_id,id);
        unchanged(b,'T10 T66 Any checks the fingerprint independently of application decisions',()=>{
            b.import(changed,{numbers:'any',error:/message_mismatch/});
        });
        partner(b,'Value','SecondEdit',dest);
        apply(next,2,0);
        assert.equal(a.import(b.export()).removed,1);
        assert.deepEqual(queue(a,table),[]);
        evidence(b,'T10 T66 exact replay, changed body, same change in a new message',
            {id,reads,refused:hash(changed)});
    },modes('any'));
}
