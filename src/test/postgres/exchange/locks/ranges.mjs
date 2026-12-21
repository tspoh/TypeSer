import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {attempt,failed,pass,prepare} from './attempt.mjs';

const table='manual_item';
function deliver(a,b,counts){
    const raw=a.export(),items=JSON.parse(raw).items;
    const reply=b.import(raw);
    const ack=a.import(b.export());
    assert.deepEqual([items.length,reply.applied,reply.deleted,ack.removed],[counts,counts,0,counts]);
    for(const e of [a,b]){
        assert.deepEqual(k.ck.queue(e,table),[]);
        assert.deepEqual(k.ck.queue(e,'test_partner'),[]);
        e.check(`NOT EXISTS(SELECT FROM a_exchange_scope) AND NOT EXISTS(SELECT FROM a_exchange_context)
            AND NOT EXISTS(SELECT FROM a_exchange_work)`);
    }
    return {items,reply,ack};
}

// A manual registration without a key list reads the current set of
// business rows. A write can change that set without ever changing a
// registration. A full export only needs the queued keys.
export async function ranges(t,out,{observe,quick}){
    await k.lab.pair(t,(a,b)=>k.withClients(a,3,async(...clients)=>{
        const [u,v,o]=clients;
        // A later plan-wide RecordChanges includes all three initial items again.
        k.ck.manual(a);
        out.add('range-seed',deliver(a,b,3));
        await prepare(u,v);
        await v.query(`CREATE FUNCTION pg_temp.queue_all(target text) RETURNS jsonb LANGUAGE plpgsql AS $t$
            DECLARE ctx a_ctx:=pg_temp.lab_ctx();
            BEGIN
                CALL a_exchange_record_changes(ctx,${a.p},ARRAY[${a.remote}]::uuid[],target);
                RETURN coalesce((SELECT jsonb_agg(ref$::uuid ORDER BY ref$) FROM manual_item$chngr),'[]');
            END $t$;`);
        const all=`pg_temp.queue_all('manual_item')`;
        const read=()=>o.query(`SELECT jsonb_build_object(
            'business',coalesce((SELECT jsonb_agg(jsonb_build_array(ref$,code$,description$,version$) ORDER BY ref$)
                FROM manual_item),'[]'),
            'queue',coalesce((SELECT jsonb_agg(ref$::uuid ORDER BY ref$) FROM manual_item$chngr),'[]'),
            'audit',(SELECT count(*) FROM a_exchange_audit WHERE operation='record'));`).then(JSON.parse);
        const settle=async(isolation,action)=>{
            const entry=await k.startTx(v,isolation);
            const retry=await k.operation(v,attempt(action));
            pass(retry.value);
            return {entry,...retry,...await k.release(v,true)};
        };
        let i=0,addedPartners=0;
        for(const isolation of (quick?['repeatable read']:['read committed','repeatable read','serializable']))
        for(const kind of ['first','changed','gone','plan','other','export']){
            if(isolation==='serializable'&&['other','export'].includes(kind))continue;
            for(const commitA of (quick?[true]:[true,false])){
                const tag='RNG'+ ++i;
                const initial=['changed','gone','other'].includes(kind)?await u.query(`SELECT ${k.write(null,tag,'initial',table)};`):null;
                if(kind==='changed'){
                    k.ck.manual(a,{table,keys:[{ref:initial}]});
                    deliver(a,b,1);
                }
                const before=await read();
                assert.deepEqual(before.queue,[]);
                const left=kind==='gone'?`pg_temp.delete_obj('manual_item',${k.lit(initial)})`:
                    kind==='other'?k.write(null,tag,tag):k.write(initial,tag,'next',table);
                const right=kind==='plan'?'pg_temp.queue_all(NULL)':kind==='export'?k.send(a):all;
                const expected=['other','export'].includes(kind)?'P':'W';
                const stale=commitA&&expected==='W'&&isolation!=='read committed';
                const p=await k.pairProbe(clients,attempt(left),attempt(right),
                    {isolation,commitA,commitB:true,rollbackB:value=>stale||failed(value)});
                const l=pass(p.A.value),r=JSON.parse(p.B.value);
                out.add('range',{tag,kind,commitA,isolation,stale,left,right,expected,...p});
                console.log(tag,kind,isolation,commitA,p.result,r.state??r.replies[0]?.slice(0,58));
                if(!observe){
                    assert.equal(p.result,expected);
                    if(stale)assert.equal(r.state,'40001',JSON.stringify(r));
                    else pass(r);
                }
                const state=await read();
                assert.equal(state.audit,before.audit+Number(p.B.commit&&kind!=='export'));
                if(!p.B.commit)assert.deepEqual(state.queue,[]);
                if(!commitA)assert.deepEqual(state.business,before.business);
                const fresh=p.B.commit?null:await settle(isolation,right);
                const final=await read();
                assert.equal(final.audit,before.audit+Number(kind!=='export'));
                const reply=pass(fresh?.value??r).replies[0];
                const id=initial??l.replies[0];
                const eligible=initial?kind!=='gone'||!commitA:commitA;
                // The range includes previously delivered live rows even if
                // their data did not change. A full export only reads the queue.
                const requested=kind==='export'?[]:[
                    ...before.business.map(row=>row[0]).filter(ref=>ref!==id),...(eligible?[id]:[])
                ].sort();
                assert.deepEqual(final.queue,requested);
                if(kind==='export'){
                    assert.deepEqual(JSON.parse(reply).items,[]);
                    assert.equal(b.import(reply).applied,0);
                    assert.equal(a.import(b.export()).removed,0);
                    if(commitA)k.ck.manual(a,{table,keys:[{ref:id}]});
                }else assert.deepEqual(JSON.parse(reply),requested);
                const rows=final.business.filter(x=>x[1]===tag);
                const latest=commitA&&kind!=='other';
                assert.deepEqual(rows,eligible?[[id,tag,latest?'next':'initial',Number(kind==='changed'&&commitA)]]:[]);
                if(kind==='other'&&commitA)addedPartners++;
                const n=kind==='export'?Number(commitA):requested.length+
                    (kind==='plan'?3+addedPartners:Number(kind==='other'&&commitA));
                const sent=deliver(a,b,n);
                const current=kind==='export'&&commitA?[id]:requested;
                assert.deepEqual(sent.items.filter(x=>x.type===table).map(x=>x.ref).sort(),current);
                if(eligible){
                    const item=sent.items.find(x=>x.ref===id);
                    assert.equal(item.data.description$,rows[0][2]);
                }
                out.add('range-final',{tag,kind,commitA,before,state,fresh,final,rows,sent,requested});
            }
        }
    }));
}
