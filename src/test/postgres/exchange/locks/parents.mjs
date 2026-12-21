import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {attempt,gateTrigger,midOperation,pass,prepare} from './attempt.mjs';
import {tools} from './boundaries.mjs';
import {house,known} from '../wire.mjs';
import {subtree} from './subtree.mjs';
import {leading} from './leading.mjs';
import {recorderOrder} from './recorder-order.mjs';

// Reach the parent after its row and the initial set of descendants
// were reserved, before the first recursive call. An edit of a child
// examines the entire path, including ancestors two levels up.
export async function parents(t,out,{observe,quick}){
    await k.lab.pair(t,(a,b)=>k.withClients(a,3,async(...clients)=>{
        const [u,v,o]=clients;
        await prepare(u,v);
        for(const c of [u,v])await c.query(tools);
        await gateTrigger(o,'a_exchange_scope','INSERT','BEFORE','NEW.depth=1');
        const owner=house(a),from=known(a,'test_partner','remote$');
        const rows=(conn,pattern)=>conn.query(`SELECT coalesce(jsonb_agg(jsonb_build_array(
            code$,description$,version$,parent$::uuid) ORDER BY code$),'[]') FROM test_folder WHERE code$ LIKE ${k.lit(pattern)};`).then(JSON.parse);
        for(const viaTool of [false,true])for(const deep of [false,true])for(const cut of [true,false])for(const commitA of [false,true]){
            const tag='H'+Number(viaTool)+Number(deep)+Number(cut)+Number(commitA);
            const put=(id,code,parent)=>`pg_temp.write_obj('test_folder',${k.json({'-2':id?'edited':'initial',
                '-3':tag+code,'-7':true,'-8':owner,...(viaTool&&code==='C'?{5:from}:{}),...id?{'-1':id,'-16':0}:{},...parent?{'-6':parent}:{}})})`;
            const seed=(code,parent)=>u.query(`SELECT ${put(null,code,parent)};`);
            const root=await seed('A'),branch=deep?await seed('B',root):root,leaf=await seed('C',branch);
            const ids=deep?[root,branch,leaf]:[root,leaf];
            const raw=a.export();
            assert.equal(JSON.parse(raw).items.length,ids.length);
            assert.equal(b.import(raw).applied,ids.length);
            assert.equal(a.import(b.export()).removed,ids.length);
            const del=attempt(`pg_temp.delete_obj('test_folder',${k.lit(root)})`),edit=attempt(viaTool?
                `pg_temp.replace_link(${k.lit(from)},${k.lit(owner)},${k.lit(leaf)})`:put(leaf,'C',branch));
            const p=await midOperation(clients,...(cut?[del,edit]:[edit,del]),{
                commitA,commitB:true,rollbackB:s=>!!JSON.parse(s).state});
            const l=JSON.parse(p.A.value),r=JSON.parse(p.B.value);
            out.add('relatives',{name:tag,viaTool,deep,cut,commitA,expected:'W',...p});
            console.log(tag,commitA?'COMMIT':'ROLLBACK',p.result,l.state||'OK',r.state||'OK',l.cycle,r.cycle,l.message?.slice(0,85),r.message?.slice(0,85));
            if(!observe)pass(l);
            const removed=cut?p.A.commit:p.B.commit;
            const next=await rows(o,tag+'%');
            const count=removed?ids.length:1;
            assert.equal(k.ck.queue(a,'test_folder').length,count);
            if(!observe){
                assert.equal(p.result,'W');
                assert.equal(removed,!cut||commitA);
                if(cut&&commitA){
                    assert.equal(r.state,'P0001');
                    assert.match(r.message,/version|changed|exist|found|available|refused/i);
                    assert(!p.B.commit);
                }else{
                    pass(r);
                    assert(p.B.commit);
                }
            }
            if(removed)assert.deepEqual(next,[]);
            else{
                assert.equal(next.length,ids.length);
                assert.deepEqual(next.at(-1),[tag+'C',viaTool?'initial':'edited',1,branch]);
                if(viaTool)a.check(`(SELECT folder_partner$=${k.lit(owner)} FROM test_folder WHERE ref$=${k.lit(leaf)})`);
            }
            const wire=a.export();
            assert.equal(JSON.parse(wire).items.length,count);
            const reply=b.import(wire);
            assert.deepEqual([reply.status,reply.applied,reply.deleted,reply.deleted_noop],
                ['accepted',removed?0:1,removed?count:0,0]);
            const ack=a.import(b.export());
            assert.equal(ack.removed,count);
            const compare=e=>e.sql(`SELECT coalesce(jsonb_agg(jsonb_build_array(
                t.code$,t.description$,p.code$,v.code$) ORDER BY t.code$),'[]') FROM test_folder t
                LEFT JOIN test_folder p ON p.ref$=t.parent$ LEFT JOIN test_partner v ON v.ref$=t.folder_partner$
                WHERE t.code$ LIKE ${k.lit(tag+'%')};`);
            assert.deepEqual(JSON.parse(compare(a)),JSON.parse(compare(b)));
            for (const e of [a,b]){
                e.check(`NOT EXISTS(SELECT FROM a_exchange_context) AND NOT EXISTS(SELECT FROM a_exchange_scope)
                    AND NOT EXISTS(SELECT FROM a_exchange_work)
                    AND NOT EXISTS(SELECT FROM test_folder$chngr)
                    AND NOT EXISTS(SELECT FROM test_folder t LEFT JOIN a_object_number n ON n.object_ref=t.ref$
                        WHERE t.code$ LIKE ${k.lit(tag+'%')} AND n.code_text IS DISTINCT FROM t.code$)`);
            }
            out.add('family-state',{tag,cut,deep,commitA,removed,next,reply,ack});
        }
        await familyPackets(a,b,clients,out,observe);
    }));
    for(const run of [subtree,leading,recorderOrder])await run(t,out,{observe,quick});
}

// Pick a tree such that *every* lower object sorts before its parent in
// the packet. A root-first traversal must still agree with that order.
async function familyPackets(a,b,clients,out,observe){
    const [u,,o]=clients;
    await gateTrigger(o,'test_folder$chngr','UPDATE','BEFORE','NEW.message_no$ IS NOT NULL');
    for(const cut of [true,false])for(const commitA of [false,true]){
        const tag='G'+Number(cut)+Number(commitA);
        const owner=house(a);
        const put=(code,id,version,parent)=>u.query(`SELECT pg_temp.write_obj('test_folder',${k.json({
            '-3':code,'-2':version===null?'fresh':'seed','-7':true,'-8':owner,
            ...id?{'-1':id,'-16':version??Number(!!parent)}:{},...parent?{'-6':parent}:{}
        })});`);
        const shape=[];
        for(const x of ['A','B','C']){
            const code=tag+x,id=await put(code);
            const d=await u.query(`SELECT a_exchange_data_key(pg_temp.tid('test_folder'),jsonb_build_object('-1',${k.lit(id)}));`);
            shape.push({code,id,d});
        }
        shape.sort((x,y)=>Number(BigInt(y.d)-BigInt(x.d)));
        assert.equal(new Set(shape.map(x=>x.d)).size,3);
        const ids=shape.map(x=>x.id);
        for(const [i,{id,code}] of shape.entries())if(i)assert.equal(await put(code,id,0,ids[i-1]),id);
        assert.equal(b.import(a.export()).applied,3);
        assert.equal(a.import(b.export()).removed,3);
        for(const [i,{id,code}] of shape.entries())assert.equal(await put(code,id,null,ids[i-1]),id);
        const del=attempt(`pg_temp.delete_obj('test_folder',${k.lit(ids[0])})`),send=attempt(k.send(a));
        const p=await midOperation(clients,...(cut?[del,send]:[send,del]),{
            commitA,commitB:true,rollbackB:s=>!!JSON.parse(s).state});
        const l=JSON.parse(p.A.value),r=JSON.parse(p.B.value);
        out.add('family-packets',{name:tag,cut,commitA,shape,expected:'W',...p});
        console.log(tag,commitA?'COMMIT':'ROLLBACK',p.result,l.state||'OK',r.state||'OK',l.cycle,r.cycle);
        if(!observe){
            pass(l);pass(r);
            assert.equal(p.result,'W');
        }
        const removed=cut?p.A.commit:p.B.commit;
        const delivered=cut?p.B.commit:p.A.commit;
        const wire=(cut?r:l).replies[0];
        const check=(raw,erase)=>{
            const items=JSON.parse(raw).items;
            assert.deepEqual(items.map(x=>x.ref).sort(),[...ids].sort());
            for(const item of items)if(erase)assert.equal(item.kind,'deletion');
            else assert.equal(item.data.description$,'fresh');
        };
        if(wire)check(wire,cut&&removed);
        const acks=[];
        const consume=(raw,n)=>{
            const result=b.import(raw);
            const erase=JSON.parse(raw).items[0].kind==='deletion';
            assert.deepEqual([result.status,result.applied,result.deleted,result.deleted_noop],
                ['accepted',erase?0:3,erase?3:0,0]);
            const ack=a.import(b.export());
            assert.equal(ack.removed,n);
            acks.push({result,ack});
        };
        if(delivered)consume(wire,!cut&&removed?0:3);
        if(!delivered||!cut&&removed){
            const more=a.export();
            check(more,removed);
            consume(more,3);
        }
        for(const e of [a,b]){
            assert.equal(k.ck.queue(e,'test_folder').length,0);
            e.check(`NOT EXISTS(SELECT FROM a_exchange_work) AND
                NOT EXISTS(SELECT FROM a_exchange_context) AND NOT EXISTS(SELECT FROM a_exchange_scope) AND
                (SELECT count(*) FROM test_folder WHERE code$ LIKE ${k.lit(tag+'%')})=${removed?0:3} AND
                NOT EXISTS(SELECT FROM test_folder WHERE code$ LIKE ${k.lit(tag+'%')} AND description$<>'fresh')`);
        }
        out.add('family-delivered',{tag,cut,commitA,removed,delivered,acks});
    }
}
