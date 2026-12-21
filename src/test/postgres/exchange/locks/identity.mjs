import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import * as k from './probe.mjs';
import {attempt,failed,gateTrigger,midOperation,pass,prepare} from './attempt.mjs';
import {routes} from './topology.mjs';

// Sort order of wire syntax need not agree with a transaction lock id.
// Take two not-yet-known keys for which the two orders are opposite.
// The export has real work on another key. The other recipient forces
// both missing groups. Neither operation gets to skip an absent key.
async function unused(o,tag){
    const result=await o.query(`WITH groups AS (
        SELECT ${k.lit(tag)}||lpad(i::text,3,'0') AS org FROM generate_series(1,64) i
    ), names AS (
        SELECT org, a_exchange_identity_key(pg_temp.tid('test_rates'),jsonb_build_object('1',org)) AS lock_id FROM groups
    )
    SELECT jsonb_build_array(a.org,b.org,a.lock_id::text,b.lock_id::text)
        FROM names a,names b WHERE to_jsonb(a.org)<to_jsonb(b.org) AND a.lock_id>b.lock_id ORDER BY 1 LIMIT 1;`);
    const [x,y,hx,hy]=JSON.parse(result);
    assert(x<y && BigInt(hx)>BigInt(hy));
    return {x,y,hx,hy};
}

export async function identity(t,out,{observe,quick}){
    await k.lab.pair(t,(a,b)=>k.lab.third(a,(r,c)=>k.withClients(a,3,async(u,v,o)=>{
        await prepare(u,v);
        await routes(u,v);
        await gateTrigger(o,'a_exchange_key','INSERT');
        let serial=0;
        for(const both of (quick?[false]:[false,true]))for(const first of [true,false])for(const commitA of [true,false]){
            const tag='Test'+(++serial);
            const id=k.ck.partner(a,tag);
            const {x,y,hx,hy}=await unused(o,tag);
            const check=()=>o.query(`SELECT count(*) FROM a_exchange_key WHERE target_type_id=pg_temp.tid('test_rates')
                AND val->>'1' IN (${k.lit(x)},${k.lit(y)});`);
            assert.equal(await check(),'0');
            const keys=[x,y].map(org$=>({filter:{org$}}));
            // References and record sets require separate SelectChanges
            // calls. Keep the two missing identities in one call, in
            // opposite syntax orders for the competing transactions.
            const filter=keys=>[k.ck.pick('test_partner',id),[{type:'test_rates',keys}]];
            const request={request:randomUUID(),filter:filter(keys)};
            const send=k.ck.exportSQL(a,request);
            const other={request:randomUUID(),filter:filter(keys.toReversed())};
            const record=both?k.ck.exportSQL(r,other):
                `pg_temp.route(${r.p},ARRAY[${r.remote}]::uuid[],'test_rates',${k.json(keys.toReversed())})`;
            const [left,right]=first?[send,record]:[record,send];
            const p=await midOperation([u,v,o],attempt(left),attempt(right),{commitA,commitB:true,rollbackB:failed});
            const actual=[p.A,p.B].map(v=>JSON.parse(v.value));
            out.add('identity',{name:tag,first,both,commitA,x,y,hx,hy,left,right,expected:'W',...p});
            console.log(tag,p.result,actual.map(x=>x.cycle??x.state??'OK'));
            if(!observe){
                assert.equal(p.result,'W');
                assert.deepEqual([p.A.commit,p.B.commit],[commitA,true]);
                actual.forEach(pass);
            }
            if(!p.A.commit){
                // Explicitly request the aborted operation only after both attempts.
                const fresh=await k.startTx(u);
                const call=await k.operation(u,attempt(left));
                const released=await k.release(u,!failed(call.value));
                out.add('identity-retry',{tag,fresh,...call,...released});
                actual[0]=pass(call.value);
            }
            pass(actual[1]);
            assert.equal(await check(),'2');
            const [main,branch]=first?actual:actual.toReversed();
            const base=main.replies[0];
            const bound=[{test_partner:[{ref:id}]},{test_rates:keys}];
            const verify=({request})=>a.check(`EXISTS(SELECT FROM a_exchange_packet
                WHERE outgoing AND export_id=${k.lit(request)} AND original_filter=${k.json(bound)})`);
            verify(request);
            if(both)verify(other);
            assert.equal(a.export(request),base);
            assert.deepEqual(JSON.parse(base).items.map(i=>i.ref),[id]);
            assert.equal(b.import(base).applied,1);
            assert.equal(a.import(b.export()).removed,1);
            const transfer=both?branch.replies[0]:r.export();
            if(both)assert.equal(r.export(other),transfer);
            const items=JSON.parse(transfer).items;
            assert.deepEqual(items.filter(x=>x.ref).map(x=>x.ref),[id]);
            const groups=items.filter(x=>x.filter);
            assert.deepEqual(groups.map(x=>x.filter.org$).sort(),both?[]:[x,y]);
            assert(groups.every(x=>x.rows.length===0));
            const push=c.import(transfer),ack=r.import(c.export());
            assert.deepEqual([push.applied,ack.removed],[items.length,items.length]);
            assert.deepEqual(k.ck.queue(a,'test_rates'),[]);
            assert.deepEqual(k.ck.queue(a,'test_partner'),[]);
            const contexts=await o.query('SELECT count(*) FROM a_exchange_context;');
            assert.equal(contexts,'0');
            out.add('settled',{tag,base,transfer,push,ack,contexts,states:[a.state(),r.state()]});
        }
    })));
}
