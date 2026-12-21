// Offline cross-check of the full raw results. Never connects to a database.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {edge,confirmed} from './evidence.mjs';
import {checkModes} from './modes.mjs';
import {deletionCases,checkDeletion} from './deletion.mjs';
import {cases} from './matrix.mjs';
import {all,docType,info,checkRemovalItems} from '../sets.mjs';

const [stage,...folders]=process.argv.slice(2);
assert(['before','after'].includes(stage));
const strict=stage==='after';
const sources=new Map();
const target=new Map();
for(const name of folders){
    assert(/^[a-z0-9][a-z0-9_-]{0,60}$/.test(name));
    const read=k=>readFileSync(join('.local','exchange-locks',name,k),'utf8').trim();
    const one=k=>JSON.parse(read(k+'.json'));
    const many=k=>read(k+'.jsonl').split(/\r?\n/).map(v=>JSON.parse(v));
    const setup=one('setup'),last=one('end');
    assert.equal(setup.name,name);
    assert.deepEqual(setup.args,strict?[]:['--observe']);
    assert.equal(last.sql,setup.sql);
    assert.deepEqual(last.oids,setup.oids);
    for(const {info} of [setup,last]){
        const {db,role,version,iso,wal,sync,fsync,fullPages}=info;
        assert.deepEqual([db,role,iso,sync,fsync,fullPages,wal],['typeser_exch','exch_owner','read committed','on','on','on','replica']);
        assert.equal(Math.floor(version/10000),18);
        for(const [key,val] of Object.entries({sql:setup.sql,version,oids:setup.oids})){
            if(target.has(key))assert.deepEqual(target.get(key),val);else target.set(key,val);
        }
    }
    assert(!sources.has(setup.suite));
    sources.set(setup.suite,{one,many});
}
const total=(rows,key)=>rows.filter(r=>r.result===key).length;
const sort=(values)=>values.toSorted((x,y)=>x-y);
const ordered=(...ts)=>ts.every((v,i)=>Number.isSafeInteger(v)&&(!i||ts[i-1]<=v));
function evidence(row,seen){
    assert(seen && row.samples.some(s=>confirmed(s,seen)),JSON.stringify(seen));
}
function pair(row){
    const {A,B,pids,result,hold,seen,opened,atGate}=row;
    for(const r of [A,B])assert(ordered(r.entry,r.start,r.end,r.release,r.done));
    assert.equal(new Set(pids).size,3);
    const release=opened??A.release;
    if(opened){
        evidence(row,atGate);
        assert.deepEqual([atGate.pid,atGate.blocker],[pids[0],pids[2]]);
        assert(ordered(A.start,atGate.since,B.entry,B.start,opened,A.end));
        assert(!row.samples.some(s=>s.edges.some(e=>e.pid===pids[1]&&e.blocker===pids[2])));
    }else assert(ordered(A.end,B.entry,B.start,A.release));
    if(hold){
        assert(A.release-A.end>=hold*1000-3000);
        assert.equal(A.commit,false);assert.equal(B.commit,false);
        assert.match(row.before,/^[a-f0-9]{64}$/);
        assert.equal(row.after,row.before);
    }
    assert(B.start<release);
    if(result==='W'){
        evidence(row,seen);
        assert.deepEqual([seen.pid,seen.blocker],[pids[1],pids[0]]);
        assert(ordered(B.start,seen.since,release,B.end));
    }else{
        assert.equal(result,'P');
        assert(!seen && B.done<release);
    }
    if(strict && row.expected)assert.equal(result,row.expected,row.id??row.name);
}

const measures={
    matrix:{pairs:186},load:{controls:18,rounds:84},independent:{independent:36},traffic:{traffic:12},
    durable:{durable:24},numbering:{number:44,'number-policy':3},replacement:{replacement:20,'group-results':20},
    moves:{moves:9,'group-results':9,'move-refusal':1},periodic:{period:60,slice:60},
    multi:{multi:16,contended:192,outcomes:2},turns:{turns:1},selection:{selection:18,'ack-checks':8,'select-checks':10},
    topology:{topology:12},cascaded:{cascades:17,'nested-result':5,'cascade-result':12},queries:{scans:strict?18:13},
    fixed:{fixed:90,rights:4},overlapping:{busy:20,'busy-fresh':10}
};
if(strict)Object.assign(measures,{
    masters:{'master-race':16,'master-end':16},
    occupied:{cascades:8,'cascade-result':8},
    explicit:{request:16,'request-state':16},
    slices:{days:4,'day-state':4},snapshot:{audit:12,'audit-state':12},
    paths:{tree:30,'tree-state':6,chosen:4,'chosen-check':4},
    identity:{identity:8,'identity-retry':4,settled:8},decision:{decisions:2,'decision-retry':1},packets:{archive:8,replayed:8,crossing:4,transit:4},
    dynamic:{dynamic:12,'handler-checks':6},slots:{master:2,number:4,siblings:6,'delete-master':3},
    isolation:{isolation:4,'range-seed':1,range:32,'range-final':32},boundaries:{publication:4,published:4,references:6},revoked:{fixed:12},
    parents:{relatives:16,'family-state':16,'family-packets':4,'family-delivered':4,
        subtree:12,'subtree-state':12,'leading-order':8,'leading-state':8,'recorder-order':4,'recorder-final':4}
});
assert.deepEqual([...sources.keys()].sort(),Object.keys(measures).sort());
for(const [suite,shape] of Object.entries(measures)){
    for(const [tag,count] of Object.entries(shape)){
        const rows=sources.get(suite).many(tag);
        assert.equal(rows.length,count,tag);
        if(rows[0].A && rows[0].B && rows[0].pids){
            rows.forEach(pair);
            console.log(suite,tag,rows.length,'P',total(rows,'P'),'W',total(rows,'W'));
        }
    }
}

if(strict){
    const modes=sources.get('selection').many('lock-modes');
    assert.equal(modes.length,1);
    pair(modes[0]);
    checkModes(modes[0]);
    const read=sources.get('selection').many;
    const cases=deletionCases(),checks=read('deletion-checks'),trials=read('deletion'),calls=read('deletion-entry');
    assert.deepEqual([checks.length,trials.length,calls.length],[30,28,2]);
    assert.deepEqual(checks.map(x=>x.spec),cases);
    assert.deepEqual(trials.map(x=>x.name),cases.filter(c=>!c.entry).map(c=>c.name));
    assert.deepEqual(calls.map(x=>x.name),cases.filter(c=>c.entry).map(c=>c.name));
    checks.forEach(checkDeletion);
    for(const r of trials){
        pair(r);
        const {spec,result}=checks.find(x=>x.spec.name===r.name);
        assert.equal(r.result,'W');
        assert.equal(r.A.commit,!spec.rollback);
        assert.equal(r.B.commit,!result.state);
        assert.deepEqual(result,JSON.parse((spec.reverse?r.A:r.B).value));
        assert.deepEqual([r.seen.kind,r.seen.held,r.seen.want],
            ['advisory',spec.reverse?'ShareLock':'ExclusiveLock',spec.reverse?'ExclusiveLock':'ShareLock']);
    }
    for(const r of calls){
        evidence(r,r.seen);
        assert.equal(new Set(r.pids).size,3);
        assert.deepEqual([r.seen.pid,r.seen.blocker,r.seen.want,r.seen.held],
            [r.pids[1],r.pids[0],'ShareLock','ExclusiveLock']);
        assert(r.locked && ordered(r.entry,r.first.start,r.first.end,r.start,r.seen.since,r.release,r.done));
        assert(r.end>=r.release);
        const issued=checks.find(x=>x.spec.name===r.name).issued.packet;
        assert.deepEqual([r.request,r.hash],[issued.id,issued.sha]);
    }
    const scope=read('deletion-scope'),peers=read('deletion-peer');
    assert.deepEqual(scope.map(r=>r.name),['independent.commit','independent.rollback','numbered.commit','numbered.rollback']);
    assert.deepEqual(peers.map(r=>r.name),scope.map(r=>r.name));
    for(const [i,r] of scope.entries()){
        pair(r);
        const {numbered,commitA,old,changed,before,after,ack,wire,later,finalAck}=peers[i];
        assert.deepEqual([r.result,r.A.commit,r.B.commit],['P',i%2===0,true]);
        assert.equal(numbered,i>=2);
        assert.equal(commitA,r.A.commit);
        assert.equal(JSON.parse(r.A.value).replies[0],wire);
        assert.equal(old.message_no$,numbered?before.state.sent:null);
        assert.equal(changed.key,old.key_id$);
        assert.notEqual(changed.id,old.change_id$);
        assert(changed.number===null && JSON.parse(later).items.some(x=>x.change_id===changed.id));
        const {d,y}=peers[i];
        checkRemovalItems(JSON.parse(wire).items,d,[docType,info]);
        const rest=commitA?all.filter(type=>type!==info):[docType,...all];
        const last=JSON.parse(later).items;
        checkRemovalItems(last.filter(x=>x.ref!==y),d,rest);
        assert.equal(last.length,rest.length+1);
        assert.deepEqual([after.state.sent,ack?.removed,finalAck.removed],
            [before.state.sent+Number(commitA),commitA?2:undefined,rest.length+1]);
    }
    console.log('Deletion selection',checks.length,'including',calls.length,'runtime exports, other document',scope.length);
}
const rows=sources.get('matrix').many('pairs');
for(const prefix of ['L','Q']){
    const defs=cases().filter(x=>x.id.startsWith(prefix));
    for(const hold of [400,900,1400]){
        const recorded=rows.filter(r=>r.hold===hold && r.id.startsWith(prefix));
        assert.deepEqual(recorded.map(({id,a,b,key,expected})=>({id,a,b,key,expected})),hold===900?defs.toReversed():defs);
    }
    const check=sources.get('matrix').one('fingerprint-'+prefix.toLowerCase());
    assert.deepEqual(check.before,check.after);
}
assert.equal(rows.filter(r=>r.expected==='W').length,72);
const mismatch=rows.filter(r=>r.expected!==r.result).length;
console.log('Differences from reference',mismatch);
if(strict)assert.equal(mismatch,0);
for(const r of sources.get('durable').many('durable')){
    assert.equal(r.B.commit,!(r.A.commit&&['L02','L16'].includes(r.id)));
    for(const s of r.settled)assert.deepEqual([s.queues,s.contexts,strict?s.work:s.duty],[[0,0],0,0]);
}
const controls=sources.get('load').many('controls');
assert.equal(new Set(controls.map(r=>[r.label,r.hold,r.policy[1]].join())).size,18);
for(const r of controls){
    assert.equal(r.policy[0],false);
    if(strict)assert.equal(r.result,'P');
}
for(const r of sources.get('independent').many('independent')){
    assert.equal(r.before,r.after);
    if(strict)assert.equal(r.result,'P');
}

function timing(r,n,width){
    assert.equal(r.events.length,n);
    assert.equal(new Set(r.pids).size,width);
    const ms=[];
    for(let i=0;i<width;i++){
        let last=0,count=0;
        for(const [worker,entry,start,end,done] of r.events)if(worker===i){
            assert(ordered(last,entry,start,end,done));
            ms.push((done-entry)/1000);
            last=done;
            count++;
        }
        assert.equal(count,n/width);
    }
    const values=sort(ms);
    assert.equal(values[Math.ceil(n*.95)-1],r.p95);
    assert.equal(n*1e6/(Math.max(...r.events.map(v=>v[4]))-Math.min(...r.events.map(v=>v[1]))),r.tps);
}
const rounds=sources.get('load').many('rounds');
const combinations=new Map();
let saves=0,inbound=0,overlap=0,waiting=0,done=0;
for(const r of rounds){
    timing(r,r.width*32,r.width);
    assert.equal(r.policy[0],false);assert.equal(r.policy[1],r.unique);
    const key=[r.label,r.width,r.unique,r.order].join();
    combinations.set(key,1+(combinations.get(key)??0));
    saves+=r.events.length;
    if(r.imported){
        const x=r.imported;
        assert(ordered(x.entry,x.start,x.overlap,x.end,x.done));
        assert.equal(r.width,4);
        assert.deepEqual([x.applied,x.acknowledged,x.first.length],[128,128,4]);
        inbound+=x.applied;
        for(const [i,f] of x.first.entries()){
            assert.equal(f.pid,r.pids[i]);
            assert.deepEqual(r.events.find(v=>v[0]===i),[i,f.entry,f.start,f.end,f.done]);
            assert(ordered(x.start,x.overlap,f.start,x.end));
            assert.equal(f.ms,(f.done-f.entry)/1000);
            const hit=r.blockers.some(s=>edge(s,f.pid,x.pid));
            assert.equal(hit,f.wait);
            overlap++;waiting+=Number(f.wait);done+=Number(f.done<x.end);
        }
    }
}
assert.equal(combinations.size,28);
assert([...combinations.values()].every(n=>n===3));
assert.deepEqual([saves,inbound,overlap],[7296,1536,48]);
console.log({saves,inbound,overlap,waiting,done});
if(strict)assert.deepEqual([waiting,done],[0,48]);
for(const r of sources.get('traffic').many('traffic')){
    timing(r,128,4);
    assert.equal(new Set(r.ids).size,4);
    assert.equal(r.writes,4*(5+Number(r.table==='test_partner')+(r.round+1)*32));
    if(strict)assert.deepEqual(r.blockers,[]);
}
for(const r of sources.get('multi').many('outcomes')){
    const attempts=sources.get('multi').many('contended').filter(x=>x.dynamic===r.dynamic);
    assert.equal(attempts.length,r.attempts);
    assert.equal(r.retries,0);
    assert.equal(attempts.filter(x=>x.commit).length,r.committed);
    assert.equal(r.rolled+r.committed,96);
    assert.equal(r.audit,r.committed*(r.dynamic?8:2));
    if(strict)for(const x of attempts)if(!x.commit){
        const v=JSON.parse(x.value);
        assert(r.dynamic && v.state==='40001');
    }
}
const fixed=sources.get('fixed').many('fixed');
if(strict)fixed.push(...sources.get('revoked').many('fixed'));
for(const x of fixed){
    assert(x.B.entry<=x.A.entry && x.A.done<x.B.start);
    if(!x.B.commit){
        assert.equal(x.before,x.after);
        assert.equal(x.observed,x.eventsAfterA);
        assert(x.fresh.entry>=x.B.done);
        assert.equal(!!x.fresh.result.state,!!x.denied);
    }
    if(x.ssi)assert(x.level==='serializable' && /read.write dependencies among transactions/.test(x.B.result.message));
    if(strict){
        if(x.independent&&!x.ssi)assert(x.B.commit);
        else assert.equal(x.B.result.state,'40001');
    }
}
const refused=fixed.filter(x=>x.independent&&x.B.result.state);
console.log('Stale-snapshot controls',fixed.length,'independent failures',refused.length,'of which SSI',refused.filter(x=>x.ssi).length);
const [turn]=sources.get('turns').many('turns');
for(const event of [turn.gate,turn.blocked,turn.elsewhere])if(event)evidence(turn,event);
if(strict){
    assert.deepEqual(turn.replies.slice(0,2),['exchange_invalid_item','accepted']);
    assert(turn.early && turn.result==='P' && !turn.elsewhere);
}else assert.deepEqual(turn.replies.slice(0,2),['ack_regression','exchange_stopped']);
const plans=sources.get('queries').one('explain');
if(strict){
    for(const [tag,count] of Object.entries({archive:48,receipt:144,visible:1,group:32,cover:144,identity:1,twoKeys:2}))
        assert.equal(plans[tag].Plan['Actual Rows'],count,tag);
    for(const [tag,count] of Object.entries({candidates:768,filter:2,incoming:2,numbered:144,select:768,protectedFilter:2})){
        assert.equal(plans[tag].Plan.Plans[0]['Actual Rows'],count);
        assert(JSON.stringify(plans[tag]).includes('a_exchange_number_'));
    }
}else{
    assert.equal(plans.recheck.Plan['Actual Rows'],578);
    assert.equal(plans.ackKeys.Plan['Actual Rows'],144);
    assert.equal(plans.group.Plan['Actual Rows'],32);
}

function checkExtra(){
    const rows=(suite,kind)=>sources.get(suite).many(kind);
    for(const [i,r] of rows('masters','master-end').entries()){
        const p=rows('masters','master-race')[i];
        assert.equal(p.name,r.tag);
        assert.equal(p.result,'W');
        assert.equal(p.A.commit,r.commitA);
        assert(p.B.commit && !JSON.parse(p.A.value).state && !JSON.parse(p.B.value).state);
        const updates=!r.reverse||r.commitA;
        const absent=r.erase&&updates;
        assert.equal(r.keep,i<8);
        const receivedLast=r.reverse?r.commitA:!r.commitA;
        const values=!r.keep&&receivedLast?[2]:absent?null:[updates?3:2];
        const expected=[absent?null:r.erase?r.tag:'new',values,0,0,0];
        assert.deepEqual(r.final,[expected,expected]);
        assert.deepEqual(r.interim.slice(2),[Number(updates),0,0]);
        assert.equal((r.retry??r.reply).ignore,Number(receivedLast&&r.keep));
        assert.equal(!!r.retry,!r.reverse&&!r.commitA);
        assert.equal(r.done.removed,1+Number(!r.erase));
        assert.equal(r.ack.removed,updates?1+Number(r.erase):0);
        assert.equal(r.reply.applied,1+Number(!r.erase)-Number(r.keep&&r.reverse&&r.commitA));
    }
    for(const suite of ['occupied','cascaded'])for(const [i,r] of rows(suite,'cascade-result').entries()){
        const p=rows(suite,'cascades')[i];
        assert.equal(p.name,r.name);
        if(suite==='cascaded'&&r.name.startsWith('logical.')){
            assert.deepEqual([r.reply.applied,r.reply.deleted,r.ack.removed],[1,0,1]);
            assert.deepEqual(r.items.map(x=>[x.type,x.recorder]),[[info,r.winner]]);
            continue;
        }
        assert.equal(r.occupied,suite==='occupied');
        assert.equal(p.result,'W');
        const deleted=Number(r.name.includes('.true.')||r.commitA);
        if(deleted)checkRemovalItems(r.items,r.d);
        const sent=deleted?all.length:Number(!r.name.includes('private'));
        assert.deepEqual([r.expected,r.reply.deleted,r.reply.applied,r.items.length,r.ack.removed],
            [1-deleted,deleted,sent,deleted+sent,deleted+sent]);
        assert.equal((Number(p.seen.id.hi)>>>20)-1024,30);
        assert.equal(p.A.commit,r.commitA);
        assert.equal(p.B.commit,!!(1-deleted||r.name.includes('.true.')));
    }
    const requests=rows('explicit','request');
    assert.equal(total(requests,'P'),4);
    for(const [i,r] of rows('explicit','request-state').entries()){
        const trial=requests[i];
        assert.equal(trial.name,'locks.'+r.tag);
        assert.equal(trial.result,r.filter==='different'?'P':'W');
        assert.equal(trial.A.commit,r.commitA);
        assert.equal(trial.inside,!r.inverse);
        assert(trial.B.commit);
        if(r.filter==='wide')assert.equal(trial.seen.kind,'relation');
        if(r.filter==='batch')assert.equal(r.requests.length,2);
        assert.equal(r.intermediate,!r.inverse&&!r.commitA?'0|1':'1|'+Number(!r.clear));
        assert.equal(r.final,'1|'+Number(!r.clear));
        assert.equal(r.ack.removed,2);
    }
    const groups=rows('slices','day-state');
    assert.equal(new Set(groups.map(g=>String(g.commitA)+g.reverse)).size,4);
    for(const [i,trial] of rows('slices','days').entries()){
        const {name,n,orgs,actual,before,transits,commitA}=groups[i];
        assert.equal(trial.name,name);
        assert.equal(trial.result,'W');
        assert.equal((Number(trial.seen.id.hi)>>>20)-1024,35);
        assert.equal(trial.A.commit,commitA);
        assert(trial.B.commit);
        assert.equal(before.test_calendar.rows.length,i*4+(commitA?4:2));
        assert.equal(actual.rows.length,4*(i+1));
        const byOrg=items=>orgs.map(org=>items.filter(r=>r.org$===org).map(r=>r.v));
        assert.deepEqual(byOrg(actual.rows),[[n,n+3],[n+1,n+2]]);
        assert.deepEqual(byOrg(actual.first),[[n],[n+1]]);
        assert.deepEqual(byOrg(actual.last),[[n+3],[n+2]]);
        assert.equal(transits.length,2);
        for(const r of transits)assert.deepEqual([r.changes.length,r.receipt.applied,r.receipt.removed],[2,2,2]);
    }
    const reports=rows('snapshot','audit-state');
    assert.equal(new Set(reports.map(r=>r.name)).size,12);
    for(const [i,r] of reports.entries()){
        const trial=rows('snapshot','audit')[i];
        const {initial,next,fresh,commitA}=r;
        assert.equal(trial.name,r.name);
        assert.equal(trial.A.commit,commitA);
        assert.equal(trial.B.commit,!commitA);
        assert.equal(r.result,'W');
        assert.deepEqual([initial.old,initial.new,next.old,next.new,fresh.old,fresh.new],
            [null,'seed','seed',commitA?'left':'right',next.new,'final']);
        assert.equal(initial.id,next.id);
        assert.equal(next.id,fresh.id);
        assert.equal(r.before,r.after);
        assert(ordered(r.entry,r.failure.start,r.failure.end,r.end.release,r.end.done));
        assert.match(JSON.parse(r.failure.value).message,/changed by another session/);
    }
    const trees=rows('paths','tree');
    assert.equal(total(trees,'P'),18);
    for(const x of rows('paths','tree-state')){
        const n=Number(x.commitA);
        assert.deepEqual(x.siblings.map(s=>s[2]),[n,1]);
        assert.deepEqual(x.moves.map(s=>s[2]),[n,1]);
        assert.deepEqual(x.crossed.map(s=>s[2]),[n,1-n]);
        assert.equal(Number(x.count),1-n);
    }
    for(const x of rows('paths','chosen-check')){
        assert.equal(x.answer,String(x.first&&x.commitA));
        assert.equal(x.q.length,Number(!x.first||x.commitA));
        assert(x.q.every(q=>q.ref$===x.id));
    }
    const delivery=sources.get('paths').one('path-ack');
    assert.equal(delivery.ack.removed,delivery.rows.length);
    const idRetries=rows('identity','identity-retry');
    const settled=rows('identity','settled');
    for(const [i,r] of rows('identity','identity').entries()){
        assert(r.x<r.y && BigInt(r.hx)>BigInt(r.hy));
        assert.equal((Number(r.seen.id.hi)>>>20)-1024,55);
        assert.equal(r.A.commit,r.commitA);
        assert(r.B.commit && !JSON.parse(r.A.value).state && !JSON.parse(r.B.value).state);
        if(!r.commitA){
            const retry=idRetries.find(v=>v.tag===r.name);
            assert(ordered(r.B.done,retry.fresh,retry.start,retry.end,retry.release,retry.done));
            assert(!JSON.parse(retry.value).state);
        }
        const s=settled.find(v=>v.tag===r.name);
        const n=r.both?1:3;
        assert.deepEqual([s.push.applied,s.ack.removed,s.contexts],[n,n,'0']);
        assert.equal(JSON.parse(s.base).items.length,1);
        assert.equal(JSON.parse(s.transfer).items.length,n);
        assert(s.states.every(x=>x.ack===i+1 && x.sent===i+1 && x.received===i+1));
    }
    const intents=rows('decision','decisions');
    assert.deepEqual(intents.map(x=>x.B.commit).sort(),[false,true]);
    const [retry]=rows('decision','decision-retry');
    for(const {A,B,result,original,after,id,lost} of intents){
        assert(!lost && result==='P' && B.commit!==A.commit);
        if(B.commit){
            assert.equal(JSON.parse(A.value).state,'40001');
            assert.deepEqual({...after,queue:[]},original);
            assert.equal(after.queue.length,1);
            assert.deepEqual([after.queue[0].change_id$,after.queue[0].message_no$],[id,null]);
            assert.equal(retry.id,id);
            assert.equal(retry.repeat.applied,1);
        }else assert.equal(JSON.parse(JSON.parse(A.value).replies[0]).applied,1);
    }
    assert.equal(total(rows('packets','archive'),'P'),4);
    for(const r of rows('packets','crossing')){
        assert.equal(r.result,'W');
        assert.equal((Number(r.seen.id.hi)>>>20)-1024,71);
    }
    for(const [i,r] of rows('packets','transit').entries()){
        const n=i+1;
        assert.equal(r.origin.length,2);
        assert.equal(r.transits.length,2);
        for(const x of r.transits)assert.equal(x.items.length,2);
        assert(r.states.every(x=>x.state==='active'));
        assert.deepEqual(r.states.map(x=>[x.sent,x.ack]),[[n,n],[n,n],[2*n,2*n-1],[2*n,2*n-1]]);
    }
    for(const r of rows('slots','siblings')){
        assert.equal(r.result,'P');
        assert.notEqual(r.holders[0],r.holders[1]);
        assert.deepEqual(r.actual,sort(r.holders.slice(r.commitA||r.name==='master'?0:1)));
    }
    for(const r of rows('slots','delete-master')){
        assert(ordered(r.entry,r.attempt1.start,r.attempt1.end,r.fresh,r.retry.start,r.retry.end));
        assert.equal(JSON.parse(r.attempt1.value).state,'40001');
        assert.deepEqual(JSON.parse(r.retry.value).replies,['true']);
        assert.equal(r.left,0);
    }
    for(const [i,r] of rows('parents','relatives').entries()){
        const end=rows('parents','family-state')[i];
        assert.equal(r.name,end.tag);
        assert.equal(r.name,'H'+[r.viaTool,r.deep,r.cut,r.commitA].map(Number).join(''));
        assert.equal(r.A.commit,r.commitA);
        assert(!JSON.parse(r.A.value).state);
        const lost=r.cut&&r.commitA;
        assert.equal(JSON.parse(r.B.value).state,lost?'P0001':undefined);
        assert.equal(r.B.commit,!lost);
        const erased=!r.cut||r.commitA;
        assert.equal(end.removed,erased);
        const n=r.deep?3:2;
        assert.equal(end.next.length,erased?0:n);
        if(!erased)assert.deepEqual(end.next.at(-1).slice(0,3),[r.name+'C',r.viaTool?'initial':'edited',1]);
        assert.equal(end.ack.removed,erased?n:1);
    }
    for(const [i,r] of rows('parents','family-packets').entries()){
        const end=rows('parents','family-delivered')[i];
        assert.equal(r.name,end.tag);
        assert.equal(r.name,'G'+Number(r.cut)+Number(r.commitA));
        assert.equal(r.A.commit,r.commitA);
        assert(r.B.commit&&!JSON.parse(r.A.value).state&&!JSON.parse(r.B.value).state);
        assert.equal(r.shape.length,3);
        assert(r.shape.slice(1).every((x,j)=>BigInt(r.shape[j].d)>BigInt(x.d)));
        assert.equal(end.removed,!r.cut||r.commitA);
        assert.equal(end.delivered,r.cut||r.commitA);
        assert.deepEqual(end.acks.map(x=>x.ack.removed),!r.cut&&r.commitA?[0,3]:[3]);
    }
    for(const [tag,tail,names] of [
        ['subtree','subtree-state',['queue','explicit','code']],
        ['leading-order','leading-state',['send','receive']],
        ['recorder-order','recorder-final',[undefined]]
    ])for(const [i,r] of rows('parents',tag).entries()){
        const fin=rows('parents',tail)[i];
        assert.equal(r.name,fin.tag);
        assert.deepEqual([r.kind,r.inverse,r.commitA],[names[i>>2],!!(i&2),!!(i&1)]);
        assert.deepEqual([fin.kind,fin.inverse,fin.commitA],[r.kind,r.inverse,r.commitA]);
        assert.deepEqual([r.A.commit,r.B.commit],[r.commitA,true]);
        assert(!JSON.parse(r.A.value).state&&!JSON.parse(r.B.value).state);
        assert.equal(r.seen.kind,'advisory');
        const lock=r.seen.id;
        const erased=r.inverse||r.commitA,other=!r.inverse||r.commitA;
        if(tag==='subtree'){
            assert(BigInt(r.shape[0].locks[r.kind])>BigInt(r.shape[1].locks[r.kind]));
            if(r.kind==='explicit')assert.equal(lock.part,2);
            else assert.equal((Number(lock.hi)>>>20)-1024,r.kind==='queue'?50:71);
            assert.equal(fin.localRemoved,erased);
            assert.equal(fin.peerRemoved,r.kind==='code'&&other);
            assert.equal(fin.recorded,r.kind==='queue'&&other);
            const deleted=2*(Number(erased)+Number(fin.peerRemoved));
            const count=deleted+2*Number(fin.recorded&&!erased);
            assert.equal(fin.rows.length,(r.kind==='code'?4:2)-deleted);
            assert(fin.rows.every(row=>row[0]===row[3]));
            assert.equal(fin.q.length,count);
            assert.equal(new Set(fin.q.map(x=>x.change_id$)).size,count);
            assert(fin.q.every(x=>x.message_no$===null));
            assert.deepEqual([fin.items.length,fin.reply.applied,fin.reply.deleted,fin.ack.removed],
                [count,count-deleted,deleted,count]);
        }else if(tag==='leading-order'){
            assert(BigInt(r.values.master)>BigInt(r.values.group));
            assert.equal((Number(lock.hi)>>>20)-1024,30);
            assert.deepEqual([fin.deleted,fin.transferred],[erased,other]);
            const entries=erased?[]:[[r.name+'new','changed']];
            if(r.kind==='receive'){
                assert.equal(fin.returns[0].initial.status,'accepted');
                entries.unshift([r.name+'new',r.name+'next']);
                const [{initial},{reply,ack}]=fin.returns;
                const affected=Number(r.inverse!==r.commitA);
                assert.deepEqual([initial.applied,initial.ignore,reply.removed,reply.deleted,ack.removed],
                    [2,0,2,Number(erased),1+affected]);
            }else assert.deepEqual(fin.returns.map(x=>x.ack.removed),r.inverse&&other?[0,2]:[2]);
            assert.deepEqual(fin.rows,[entries,!erased&&r.kind==='send'?[2]:[]]);
        }else{
            assert.equal(lock.part,2);
            assert.deepEqual([fin.removed,fin.accepted],[erased,other]);
            assert.deepEqual([fin.incoming.applied,fin.reply.applied,fin.reply.deleted,fin.reply.removed,fin.ack.removed],
                [2,erased?all.length:1,Number(erased),2,erased?1+all.length:1]);
            if(erased)checkRemovalItems(fin.items,r.d1);
            assert.deepEqual(fin.actual,{rows:erased?[['right',29]]:[['left',11],['right',29]],total:erased?29:40});
        }
    }
    for(const r of rows('boundaries','published')){
        assert(ordered(r.entry,r.old.start,r.old.end,r.release.release,r.release.done,r.fresh,r.next.start,r.next.end,r.end.release,r.end.done));
        assert.equal(JSON.parse(r.old.value).state,'40001');
        assert.equal(r.before,r.after);
        assert(!JSON.parse(r.next.value).state);
    }
    assert.equal(rows('isolation','range-seed')[0].ack.removed,3);
    const kinds=['first','changed','gone','plan','other','export'];
    let registeredPartners=0;
    for(const [i,r] of rows('isolation','range').entries()){
        const end=rows('isolation','range-final')[i];
        const isolation=['read committed','repeatable read','serializable'][Math.floor(i/12)];
        const kind=kinds[(i%12)>>1],commitA=i%2===0;
        const needsTable=kind!=='export'&&kind!=='other';
        const stale=needsTable&&commitA&&isolation!=='read committed';
        assert.deepEqual([r.tag,r.kind,r.isolation,r.commitA,r.stale],['RNG'+(i+1),kind,isolation,commitA,stale]);
        assert.deepEqual([end.tag,end.kind,end.commitA],[r.tag,kind,commitA]);
        assert.deepEqual([r.result,r.A.commit,r.B.commit],[needsTable?'W':'P',commitA,!stale]);
        if(needsTable)assert.equal((Number(r.seen.id.hi)>>>20)-1024,20);
        const initial=JSON.parse(r.B.value);
        assert(!JSON.parse(r.A.value).state);
        assert.equal(initial.state,stale?'40001':undefined);
        assert.deepEqual(end.before.queue,[]);
        assert.equal(end.state.audit,end.before.audit+Number(!stale&&kind!=='export'));
        assert.equal(end.final.audit,end.before.audit+Number(kind!=='export'));
        if(stale){
            assert.deepEqual(end.state.queue,[]);
            assert(ordered(r.B.done,end.fresh.entry,end.fresh.start,end.fresh.end,end.fresh.release,end.fresh.done));
            assert(!JSON.parse(end.fresh.value).state);
            assert.match(initial.trace,/a_tx_check/);
        }else assert.equal(end.fresh,null);
        if(!commitA)assert.deepEqual(end.state.business,end.before.business);
        const eligible=kind==='other'||kind==='changed'||(kind==='gone'?!commitA:commitA);
        if(kind==='other'&&commitA)registeredPartners++;
        const all=end.final.business.map(x=>x[0]);
        const requested=kind==='export'?[]:all;
        const count=kind==='export'?Number(commitA):all.length+
            (kind==='plan'?3+registeredPartners:Number(kind==='other'&&commitA));
        assert.deepEqual(end.requested,requested);
        assert.deepEqual(end.final.queue,requested);
        assert.deepEqual(end.sent.items.filter(x=>x.type==='manual_item').map(x=>x.ref).sort(),
            kind==='export'&&commitA?[end.rows[0][0]]:requested);
        assert.deepEqual([end.sent.items.length,end.sent.reply.applied,end.sent.ack.removed],[count,count,count]);
        const val=JSON.parse((stale?JSON.parse(end.fresh.value):initial).replies[0]);
        if(kind==='export')assert.deepEqual(val.items,[]);
        else assert.deepEqual(val,requested);
        if(eligible)assert.equal(end.sent.items.find(x=>x.ref===end.rows[0][0]).data.description$,end.rows[0][2]);
    }
    for(const r of rows('isolation','isolation')){
        assert(ordered(r.B.entry,r.A.entry,r.A.done,r.B.start));
        const serial=r.reader==='serializable'&&r.writer===r.reader;
        if(serial){
            assert.equal(r.B.result.state,'40001');
            assert.match(r.B.result.message,/read.write dependencies among transactions/);
            assert(r.locks.some(x=>x[0]==='probe_ssi'));
            assert(r.fresh.entry>=r.B.done);
        }else assert(!r.B.result.state);
        assert.deepEqual([r.initial,r.final],[serial?'1':'2','2']);
    }
    const moves=rows('dynamic','handler-checks'), retries=rows('dynamic','explicit-retry');
    let explicit=0;
    for(const r of rows('dynamic','dynamic')){
        assert.equal(new Set(r.pids).size,3);
        assert.deepEqual(r.replies.map(x=>x.pid),r.pids.slice(0,2));
        const refused=r.replies.filter(x=>!x.commit);
        assert(refused.length);
        const [op,tag]=r.name.split('.');
        for(const x of r.replies){
            assert(ordered(x.entry,x.start,r.barrier.at,x.end,x.release,x.done));
            assert.equal(edge(r.barrier,x.pid,r.pids[2])?.want,'ShareLock');
            assert.deepEqual(x.result,JSON.parse(x.value));
            if(!x.commit){
                assert.equal(x.result.state,'40001');
                assert.match(x.result.cycle,/Lock cycle, class /);
            }
        }
        if(op==='handlers'){
            const m=moves.find(x=>x.tag===tag);
            assert.equal(m.interim.witness-m.before.witness,2);
            assert.equal(m.interim.calls-m.before.calls,2-refused.length);
            assert.equal(m.retries.length,refused.length);
            assert.equal(m.settled.witness-m.before.witness,2+refused.length);
            assert.deepEqual(m.settled.rows,m.peer);
            assert.deepEqual([m.settled.calls-m.before.calls,m.delivered.applied,m.ack.removed],[2,2,2]);
        }else{
            assert.equal(op,'explicit');
            explicit+=refused.length;
            for(const x of refused){
                const retry=retries.find(v=>v.tag===tag && v.i===r.pids.indexOf(x.pid));
                assert(retry.entry>=x.done);
                assert.deepEqual(JSON.parse(retry.value).replies,['true','true']);
            }
        }
    }
    assert.equal(retries.length,explicit);
}
if(strict)checkExtra();
console.log(stage,sources.size,'full suites verified',Object.fromEntries(target));
