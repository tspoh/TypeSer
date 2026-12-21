import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import * as k from './probe.mjs';
import {attempt,gateTrigger,pair,pass,prepare,rejected,waitEdge} from './attempt.mjs';
import {ok,runOnce} from '../boundary.mjs';
import {exportRequest,runtime} from '../runtime.mjs';
import {docType,info,price,all,document,docFields,movement,prices,there,pickSets,allowFields} from '../sets.mjs';

export function deletionCases(){
    return [
        {name:'export.D',seed:'D',reverse:true},{name:'export.R',seed:'R',reverse:true},
        {name:'both',seed:'both'},
        {name:'rollback.D',seed:'D',rollback:true},{name:'rollback.R',seed:'R',rollback:true},
        {name:'document.1',seed:'D'},{name:'movement.1',seed:'R'},
        {name:'document.2',seed:'D'},{name:'movement.2',seed:'R'},
        {name:'keys.D',seed:'D',filter:'all'},{name:'keys.R',seed:'R',filter:'all'},
        {name:'types.R',seed:'R',filter:'types'},
        {name:'split.D',seed:'D',filter:'D'},{name:'split.R',seed:'R',filter:'R'},
        {name:'new.D',seed:'R',filter:'D'},{name:'new.R',seed:'D',filter:'R'},
        {name:'multiple.D',seed:'D',extra:true},{name:'multiple.R',seed:'R',extra:true},
        {name:'multiple.keys',seed:'R',extra:true,filter:'all'},
        {name:'multiple.split',seed:'R',extra:true,filter:'omit'},
        {name:'new.Y',seed:'R',extra:true,unrelated:true},
        {name:'old.D',seed:'D',previous:true},{name:'old.R',seed:'R',previous:true},
        {name:'rights',seed:'R',denied:true},
        {name:'fixed.D',seed:'D',isolation:'repeatable read'},
        {name:'fixed.R',seed:'R',isolation:'repeatable read',extra:true},
        {name:'fixed.rollback',seed:'D',isolation:'repeatable read',rollback:true},
        {name:'serial.R',seed:'R',isolation:'serializable'},
        {name:'entry.D',seed:'D',entry:true},{name:'entry.R',seed:'R',entry:true}
    ];
}

function selection(d,filter,sets){
    switch(filter){
        case 'all':return pickSets(d,...sets.toReversed(),docType);
        case 'types':return {filter:[...sets,docType].map(type=>({type}))};
        case 'D':return pickSets(d,docType);
        case 'R':return pickSets(d,info);
        case 'omit':return pickSets(d,docType,info);
        default:return {};
    }
}

function snapshot(e,d,request){
    const queue=[docType,...all,'test_partner'].map(type=>
        `SELECT '${type}' AS t,key_id$,change_id$,message_no$ FROM ${type}$chngr`).join(' UNION ALL ');
    return JSON.parse(e.sql(`SELECT jsonb_build_object(
        'state',a_exchange_node_status(${e.p},${e.remote}),
        'data',jsonb_build_array((SELECT note$ FROM test_document WHERE ref$=${k.lit(d)}),
            (SELECT value$ FROM test_movements WHERE recorder$=${k.lit(d)}),
            (SELECT count(*) FROM test_prices WHERE recorder$=${k.lit(d)})),
        'queue',(SELECT coalesce(jsonb_agg(jsonb_build_object('type',q.t,'id',q.change_id$,'number',q.message_no$,
            'key',q.key_id$,'generation',v.generation) ORDER BY q.t,q.key_id$),'[]')
            FROM (${queue}) q JOIN a_exchange_key v ON v.key_id=q.key_id$),
        'packets',(SELECT count(*) FROM a_exchange_packet WHERE outgoing),
        'packet',(SELECT jsonb_build_object('n',p.number,'id',p.export_id,'accepted',p.accepted,
            'sha',encode(sha256(convert_to(p.body,'UTF8')),'hex'),
            'intact',f.digest=a_exchange_digest(p.body::jsonb),'items',p.body::jsonb->'items',
            'scopes',(SELECT coalesce(jsonb_agg(jsonb_build_object('type',t.name,'key',d.key_id,
                'generation',d.generation) ORDER BY d.key_id),'[]') FROM a_exchange_disclosure d
                JOIN a_exchange_key k USING(key_id) JOIN a_exchange_type t ON t.id=k.target_type_id
                WHERE d.channel_id=p.channel_id AND d.number=p.number))
            FROM a_exchange_packet p JOIN a_exchange_fingerprint f USING(channel_id,outgoing,number)
            WHERE outgoing AND export_id=${k.lit(request)}),
        'work',(SELECT count(*) FROM a_exchange_work),
        'contexts',(SELECT count(*) FROM a_exchange_context)+(SELECT count(*) FROM a_exchange_scope)
            +(SELECT count(*) FROM a_exchange_selection));`));
}

function checkArchive(s,wire,request,number,queue){
    const {packet,state}=s;
    const {items,header}=JSON.parse(wire);
    assert.deepEqual([s.packets,state.sent,packet.n,header.message_no],[number,number,number,number]);
    assert.deepEqual([packet.sha,packet.id,packet.accepted,packet.intact],[k.ck.hash(wire),request,false,true]);
    assert.deepEqual(packet.items,items);
    assert.equal(packet.scopes.length,items.length);
    assert.deepEqual(items.map(i=>i.change_id).sort(),queue.map(q=>q.id).sort());
    for(const item of items){
        const q=queue.find(row=>row.id===item.change_id);
        const scope=packet.scopes.find(s=>s.key===q.key);
        assert.equal(item.type,q.type);
        assert.deepEqual(scope,{type:q.type,key:q.key,generation:q.generation});
    }
}

// Inspect the exporting backend in the same transaction, before commit.
// The archived access scopes identify the actual resources.
function protection(a,request){
    return `(SELECT coalesce(jsonb_agg(jsonb_build_array(d.key_id,w.kind,w.id::text,l.mode) ORDER BY d.key_id,w.kind),'[]')
        FROM a_exchange_packet p JOIN a_exchange_disclosure d USING(channel_id,number)
        JOIN a_exchange_channel pn USING(channel_id) JOIN a_exchange_key k ON k.key_id=d.key_id
        CROSS JOIN LATERAL (VALUES ('data',a_exchange_data_key(k.target_type_id,k.val)),
            ('queue',a_exchange_queue_key(pn.plan_type_id,pn.peer,k.target_type_id,k.val))) w(kind,id)
        LEFT JOIN pg_locks l ON l.pid=pg_backend_pid() AND l.granted AND l.locktype='advisory' AND l.objsubid=1
            AND ((l.classid::bigint<<32)|l.objid::bigint)=w.id
        WHERE p.outgoing AND p.channel_id=${k.lit(a.cycle)} AND p.export_id=${k.lit(request)})`;
}

function checkItems(items,d,types){
    assert.deepEqual(items.map(x=>x.type).sort(),types.toSorted());
    for(const x of items){
        if(x.type===docType)assert.deepEqual([x.kind,x.ref],['deletion',d]);
        else if(x.type==='test_partner')assert.equal(x.data.code$,'NewY');
        else assert.deepEqual([x.kind,x.recorder,x.rows],['recorder_register_set',d,[]]);
    }
}

// A fresh registration can be outside the initial scan. A new version
// of a selected key, however, must be read under the locks after the wait.
function checkCandidates(spec,before,issued,wire,d){
    const {filter,reverse,rollback}=spec;
    const requested=filter==='D'?[docType]:filter==='R'?[info]:
        filter==='omit'?[docType,info]:filter?[docType,info,...spec.extra?[price]:[]]:[docType,...all];
    const allowed=type=>requested.includes(type);
    const types=JSON.parse(wire).items.map(i=>i.type);
    for(const q of before.queue)if(allowed(q.type))assert(types.includes(q.type));
    assert(types.every(allowed));
    const selected=(reverse?before:issued).queue.filter(q=>types.includes(q.type));
    if(reverse||rollback)assert.deepEqual(types,before.queue.map(q=>q.type));
    else checkItems(JSON.parse(wire).items,d,selected.map(q=>q.type));
    if(!reverse)for(const q of issued.queue)
        assert.equal(q.number,types.includes(q.type)?issued.state.sent:null);
    return selected;
}

// CustomTrigger owns its transaction. Hold a real deletion through the call,
// and release only after the separate observer sees the actual blocking edge.
async function trigger([a,,o],remove,request,out,name){
    let wire;
    await runtime(a.e,async(call,c)=>{
        await c.query("SET statement_timeout='35s'; SET lock_timeout='24s';");
        const pid=Number(await c.query('SELECT pg_backend_pid();'));
        const pids=[a.pid,pid,o.pid],samples=[];
        const entry=await k.startTx(a);
        let done=false,pending,held=true;
        try{
            const first=await k.operation(a,attempt(remove));
            assert.deepEqual(pass(first.value).replies,['true']);
            pending=call(exportRequest(a.e,request)).finally(()=>{done=true});
            pending.catch(()=>{});
            const seen=await waitEdge(o,pids,pid,a.pid,()=>done,samples);
            assert(seen);
            const release=await k.release(a,true);
            held=false;
            const answer=await pending;
            const end=Number(await o.query(`SELECT ${k.stamp};`));
            wire=ok(answer);
            const start=samples.at(-1).activity.find(v=>v.pid===pid).started;
            assert.equal(answer.observed.pid,pid);
            assert(first.end<=start && start<=seen.since && samples.at(-1).at<=release.release && release.release<=end);
            out.add('deletion-entry',{name,pids,samples,seen,entry,first,start,...release,end,request,
                locked:answer.observed.locked,hash:k.ck.hash(wire)});
        }finally{
            if(held)await a.query('ROLLBACK;');
            await Promise.allSettled([pending]);
        }
    });
    assert.equal(ok(await runOnce(a.e,exportRequest(a.e,request))),wire);
    return {replies:[wire]};
}

// An explicit D or R filter is legal. A stale snapshot or denied
// disclosure must still roll back the full request before an explicit retry.
async function exercise(clients,b,out,spec,index){
    const {name,seed,reverse,rollback,extra,filter,unrelated,previous,denied,isolation,entry}=spec;
    const a=clients[0].e;
    const code='DM'+index,request=randomUUID();
    const d=document(a,code,'original'),remote=there(b,d);
    const sets=extra?[info,price]:[info],count=sets.length+1;
    a.sets(info,d,[movement(d,1)]);
    if(extra)a.sets(price,d,[prices(d,3,10,1,code)]);
    assert.equal(b.import(a.export()).applied,count);
    assert.equal(a.import(b.export()).removed,count);
    if(seed!=='R')document(a,code,'edit',d);
    if(seed!=='D')a.sets(info,d,[movement(d,2)]);
    let receipt;
    if(previous){
        assert.equal(b.import(a.export()).applied,1);
        receipt=b.export();
    }
    const read=()=>snapshot(a,d,request);
    const before=read(),number=before.state.sent+1;
    const initial=seed==='D'?[docType]:seed==='R'?[info]:[docType,info];
    assert.deepEqual(before.queue.map(q=>q.type),initial);
    assert(before.queue.every(q=>q.number===(previous?number-1:null)));
    const args={request,...selection(d,filter,sets)};
    const remove=`pg_temp.delete_obj('test_document',${k.lit(d)})`;
    let result;
    if(entry)result=await trigger(clients,remove,request,out,name);
    else{
        const send=[k.ck.exportSQL(a,args),protection(a,request)];
        const erase=unrelated?[remove,k.write(null,'NewY','independent')]:remove;
        const afterLeft=denied?c=>c.query(`INSERT INTO a_exchange_field_denial
            SELECT pg_temp.tid(${a.p}),${a.remote},current_user_ref,site,pg_temp.tid('test_movements'),'2','read'
            FROM pg_temp.lab_ctx();`):undefined;
        const [l,r,p]=await pair(clients,out,name,...(reverse?[send,erase]:[erase,send]),'W',
            {commitA:!rollback,isolation,afterLeft,category:'deletion'});
        assert.equal(pass(reverse?r:l).replies[0],'true');
        result=reverse?l:r;
        assert.equal(p.B.commit,!result.state);
    }
    const first=read();
    const stale=isolation&&!rollback;
    let wire,issued;
    if(stale||denied){
        if(stale){
            rejected(result,/could not serialize access/,['40001']);
            assert.match(result.trace,/a_tx_check|read.write dependencies/);
        }else rejected(result,/^exchange_access_denied$/);
        assert.deepEqual(result.replies,[]);
        assert.deepEqual([first.packet,first.packets,first.state,first.contexts],[null,before.packets,before.state,0]);
        assert(first.queue.every(q=>q.number===null));
        if(denied)allowFields(a);
        // Restore access or take a fresh snapshot. Retry the same intent.
        wire=a.export(args);
        issued=snapshot(a,d,args.request);
    }else{
        wire=pass(result).replies[0];
        issued=first;
    }
    const selected=checkCandidates(spec,before,issued,wire,d);
    checkArchive(issued,wire,args.request,number,selected);
    assert.equal(a.export(args),wire);
    assert.equal(a.export({request:null,retry:number}),wire);
    assert.deepEqual(snapshot(a,d,args.request),issued);
    if(!rollback){
        assert.deepEqual(first.queue.filter(q=>q.type!=='test_partner').map(q=>q.type),[docType,...all].sort());
        for(const old of before.queue){
            const now=first.queue.find(q=>q.key===old.key);
            assert.notEqual(old.id,now.id);
            assert(now.generation>old.generation);
        }
    }
    let oldAck,later;
    if(receipt){
        oldAck=a.import(receipt);
        assert.equal(oldAck.removed,0);
        assert.deepEqual(read().queue,first.queue);
    }
    const delivered=b.import(wire);
    const ack=a.import(b.export());
    if(reverse)oldAck=ack;
    const remaining=issued.queue.filter(q=>q.number===null);
    const interim={sender:read(),recipient:snapshot(b,remote,request)};
    assert.deepEqual(interim.sender.queue,remaining);
    if(remaining.length){
        // Only outstanding registrations participate, with their own ids.
        const next=randomUUID();
        const body=a.export({request:next});
        const state=snapshot(a,d,next);
        checkArchive(state,body,next,number+1,remaining);
        assert(state.queue.every(q=>q.number===number+1));
        assert.equal(a.export({request:next}),body);
        const reply=b.import(body);
        later={body,state,reply,ack:a.import(b.export())};
    }
    if(unrelated)b.check("EXISTS(SELECT FROM test_partner WHERE code$='NewY' AND description$='independent')");
    const end=snapshot(a,d,args.request),peer=snapshot(b,remote,request);
    const row={spec,request,d,before,result,first,issued,wire,oldAck,delivered,ack,interim,later,end,peer};
    out.add('deletion-checks',row);
    checkDeletion(row);
}

export function checkDeletion(row){
    const {spec,request,d,before,result,first,issued,wire,oldAck,delivered,ack,interim,later,end,peer}=row;
    const {seed,reverse,rollback,extra,previous,denied,isolation}=spec;
    const stale=isolation&&!rollback;
    const n=before.state.sent+1;
    if(stale||denied){
        assert.equal(result.state,stale?'40001':'P0001');
        if(!stale)assert.equal(result.message,'exchange_access_denied');
        assert.deepEqual([result.replies,first.packet,first.state,first.packets],[[],null,before.state,before.packets]);
        assert(first.queue.every(q=>q.number===null));
    }else{
        const replies=pass(result).replies;
        assert.equal(replies[0],wire);
        assert.equal(replies.length,spec.entry?1:2);
        if(!spec.entry){
            const locks=JSON.parse(replies[1]);
            assert.equal(locks.length,issued.packet.scopes.length*2);
            for(const r of issued.packet.scopes){
                const modes=locks.filter(l=>l[0]===r.key).map(([,kind,id,mode])=>[kind,Number(BigInt(id)>>52n)-1024,mode]);
                assert.deepEqual(modes,[['data',r.type===docType?30:31,'ShareLock'],['queue',50,'ExclusiveLock']]);
            }
        }
        assert.deepEqual(first,issued);
    }
    const selected=checkCandidates(spec,before,issued,wire,d);
    checkArchive(issued,wire,request,n,selected);
    if(reverse||previous)assert.equal(oldAck.removed,0);
    const gone=selected.some(q=>q.type===docType)&&!reverse&&!rollback;
    assert.deepEqual([delivered.applied,delivered.deleted,ack.removed],
        [selected.length-Number(gone),Number(gone),reverse?0:selected.length]);
    const remainder=issued.queue.filter(q=>q.number===null);
    assert.deepEqual(interim.sender.queue,remainder);
    const removed=type=>selected.some(q=>q.type===type)&&!reverse&&!rollback;
    assert.deepEqual(interim.recipient.data,[
        gone?null:(previous||reverse||rollback)&&seed==='D'?'edit':'original',
        removed(info)?null:(previous||reverse||rollback)&&seed==='R'?2:1,
        Number(!!extra&&!removed(price)),
    ]);
    assert.equal(!!later,remainder.length>0);
    if(later){
        const {body,state,reply,ack}=later;
        checkArchive(state,body,state.packet.id,n+1,remainder);
        checkItems(JSON.parse(body).items,d,remainder.map(q=>q.type));
        const deletion=Number(remainder.some(q=>q.type===docType));
        assert.deepEqual([reply.deleted,reply.applied,ack.removed],[deletion,remainder.length-deletion,remainder.length]);
    }
    if(!rollback)assert.deepEqual(issued.queue.map(q=>q.type).sort(),
        [docType,...all,...spec.unrelated?['test_partner']:[]].sort());
    assert.deepEqual([end.packet.accepted,end.packet.sha,end.packet.items],[true,null,null]);
    assert.deepEqual(end.packet.scopes,issued.packet.scopes);
    for(const side of [end,peer]){
        assert.deepEqual([side.queue,side.work,side.contexts],[[],0,0]);
        assert.deepEqual(side.data,rollback?[seed==='D'?'edit':'original',seed==='R'?2:1,0]:[null,null,0]);
    }
    assert.deepEqual([end.state.sent,end.state.ack],[peer.state.received,peer.state.received]);
    assert.equal(end.state.received,peer.state.sent);
    assert.equal(end.state.sent,n+Number(!!later));
}

export async function deletions(t,out){
    await k.lab.pair(t,(a,b)=>k.withClients(a,3,async(...clients)=>{
        await prepare(clients[0],clients[1]);
        for(const [index,spec] of deletionCases().entries())await exercise(clients,b,out,spec,index);
        await gateTrigger(clients[2],docType+'$chngr','UPDATE','BEFORE','NEW.message_no$ IS NOT NULL');
        let index=0;
        for(const numbered of [false,true])for(const commit of [true,false])
            await otherDocument(clients,b,out,numbered,commit,++index);
    }));
}

// An explicit filter names only X. A prior first number on Y neither
// adds Y to the packet nor blocks a concurrent replacement on Y.
async function otherDocument(clients,b,out,numbered,commitA,index){
    const a=clients[0].e;
    const d=document(a,'DX'+index);
    a.sets(info,d,[movement(d,1)]);
    assert.equal(b.import(a.export()).applied,2);
    assert.equal(a.import(b.export()).removed,2);
    const code='DY'+index,y=document(a,code,'before');
    const prior=numbered?a.export(pickSets(y,docType)):null;
    assert.equal(a.remove(docType,d),'t');
    const request=randomUUID(),args={request,...pickSets(d,docType,info)};
    const read=()=>snapshot(a,d,request);
    const before=read(),n=before.state.sent+1;
    const old=k.ck.rowFor(a,y,docType);
    assert.equal(old.message_no$,numbered?n-1:null);
    assert.deepEqual(before.queue.map(q=>q.type),[docType,docType,...all].sort());
    assert(before.queue.filter(q=>q.id!==old.change_id$).every(q=>q.number===null));
    const edit=`pg_temp.write_obj('test_document',${k.json(docFields(code,'after',y))},true)`;
    const name=(numbered?'numbered.':'independent.')+(commitA?'commit':'rollback');
    const [l,r]=await pair(clients,out,name,k.ck.exportSQL(a,args),edit,'P',
        {inside:true,commitA,category:'deletion-scope'});
    assert.equal(pass(r).replies[0],y);
    const wire=pass(l).replies[0],first=JSON.parse(wire);
    assert.equal(first.header.message_no,n);
    const original=first.items.filter(i=>i.ref===y);
    assert.deepEqual(original,[]);
    checkItems(first.items,d,[docType,info]);
    const after=read(),changed=after.queue.find(q=>q.key===old.key_id$);
    assert.notEqual(changed.id,old.change_id$);
    assert.equal(changed.number,null);
    assert.equal(after.state.sent,n-Number(!commitA));
    const x=before.queue.filter(q=>q.id!==old.change_id$);
    const selected=x.filter(q=>q.type===docType||q.type===info);
    assert.deepEqual(first.items.map(i=>i.change_id).sort(),selected.map(q=>q.id).sort());
    const unsent=commitA?x.filter(q=>!selected.includes(q)):x;
    let ack;
    if(commitA){
        assert.equal(a.export(args),wire);
        assert.equal(after.packet.sha,k.ck.hash(wire));
        const applied=b.import(wire);
        assert.deepEqual([applied.deleted,applied.applied],[1,1]);
        ack=a.import(b.export());
        assert.equal(ack.removed,2);
        assert.deepEqual(read().queue,[changed,...unsent]);
    }else{
        assert.equal(after.packet,null);
        assert(after.queue.every(q=>q.number===null));
    }
    const later=a.export(),last=JSON.parse(later);
    assert.equal(last.header.message_no,n+Number(commitA));
    const updated=last.items.find(i=>i.ref===y);
    assert.deepEqual([updated.change_id,updated.data.note$],[changed.id,'after']);
    checkItems(last.items.filter(i=>i.ref!==y),d,unsent.map(q=>q.type));
    assert.deepEqual(last.items.map(i=>i.change_id).sort(),[changed,...unsent].map(q=>q.id).sort());
    const applied=b.import(later);
    assert.deepEqual([applied.deleted,applied.applied],commitA?[0,all.length]:[1,all.length+1]);
    const finalAck=a.import(b.export());
    assert.equal(finalAck.removed,last.items.length);
    for(const [e,x,z] of [[a,d,y],[b,there(b,d),there(b,y)]]){
        const end=snapshot(e,x,request);
        assert.deepEqual([end.queue,end.data,end.work,end.contexts],[[],[null,null,0],0,0]);
        e.check(`EXISTS(SELECT FROM test_document WHERE ref$=${k.lit(z)} AND note$='after')`);
    }
    out.add('deletion-peer',{name,d,y,numbered,commitA,before,old,changed,after,ack,prior,wire,later,finalAck});
}
