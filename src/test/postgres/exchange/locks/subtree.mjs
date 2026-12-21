import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {attempt,failed,gateTrigger,midOperation,pass,prepare} from './attempt.mjs';
import {route,routes} from './topology.mjs';
import {house} from '../wire.mjs';

const table='test_folder';
function folder(owner,code,label,parent,id){
    return `pg_temp.write_obj('test_folder',${k.json({
        '-3':code,'-2':label,'-7':true,'-8':owner,...parent?{'-6':parent}:{},...id?{'-1':id,'-16':0}:{}
    })})`;
}
async function prepareTree(a,b,u,kind,tag){
    const owner=house(a),label='local'+tag;
    const seed=(code,parent,id)=>u.query(`SELECT ${folder(owner,code,label,parent,id)};`);
    const shape=[];
    for(const code of [tag+'A',tag+'B']){
        const id=await seed(code);
        const locks=JSON.parse(await u.query(`SELECT json_build_object(
            'queue',a_exchange_queue_key(pg_temp.tid(${a.p}),${k.lit(a.address)},n.type_id,jsonb_build_object('-1',n.object_ref))::text,
            'explicit',hashtext(n.object_ref::text)::text,'code',a_number_code(n)::text,'scope',n.scope_key)
            FROM a_object_number n WHERE n.object_ref=${k.lit(id)};`));
        shape.push({id,code,locks});
    }
    shape.sort((x,y)=>Number(BigInt(y.locks[kind])-BigInt(x.locks[kind])));
    const [root,child]=shape;
    assert(BigInt(root.locks[kind])>BigInt(child.locks[kind]));
    assert.equal(await seed(child.code,root.id,child.id),child.id);
    const current=await u.query(`SELECT a_number_code(n) FROM a_object_number n WHERE object_ref=${k.lit(child.id)};`);
    assert.equal(current,child.locks.code);
    let other;
    if(kind==='code'){
        // Two ordinary deletions after import of a legitimate code collision.
        // The parent on one side has the same code as the child on the other.
        const o=house(b);
        const id=b.value(folder(o,child.code,'peer'+tag));
        b.value(folder(o,root.code,'peer'+tag,id));
        other=k.ck.convert(a,table,id);
    }
    const expected=kind==='code'?2:0;
    const wire=a.export();
    assert.equal(JSON.parse(wire).items.length,2);
    assert.equal(b.import(wire).applied,2);
    const reply=a.import(b.export());
    assert.deepEqual([reply.applied,reply.removed],[expected,2]);
    if(expected)assert.equal(b.import(a.export()).removed,2);
    assert.deepEqual(k.ck.queue(a,table),[]);
    assert.deepEqual(k.ck.queue(b,table),[]);
    return {shape,other};
}
export async function subtree(t,out,{observe,quick}){
    await k.lab.pair(t,(a,b)=>k.withClients(a,3,async(...clients)=>{
        const [u,v,o]=clients;
        await prepare(u,v);
        await routes(u,v);
        for(const c of [u,v])await c.query(`CREATE FUNCTION pg_temp.reserve_tree(refs uuid[]) RETURNS boolean LANGUAGE plpgsql AS $test$
            DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; items jsonb;
            BEGIN
                SELECT jsonb_build_array(jsonb_build_object('type_id',pg_temp.tid('test_folder'),
                    'mode','exclusive','rows',jsonb_agg(jsonb_build_object('-1',id)))) INTO items FROM unnest(refs) id;
                CALL a_call_data_lock(ctx,res,items);
                IF res.failed THEN RAISE EXCEPTION 'Data lock refused: %',res.msg; END IF;
                RETURN true;
            END $test$;`);
        await gateTrigger(o,'a_exchange_scope','INSERT','BEFORE','NEW.depth=1');
        const erase=id=>`pg_temp.delete_obj('test_folder',${k.lit(id)})`;
        let i=0;
        for(const kind of ['queue','explicit','code'])for(const inverse of (quick?[false]:[false,true]))for(const commitA of (quick?[true]:[false,true])){
            const tag='TREE'+ ++i;
            const {shape,other}=await prepareTree(a,b,u,kind,tag);
            const [first,second]=shape.map(r=>r.id);
            const op=kind==='code'?erase(other):kind==='queue'?route(a,[a.address],[second,first],table):
                `pg_temp.reserve_tree(ARRAY[${k.lit(second)},${k.lit(first)}]::uuid[])`;
            const pause=!inverse || kind==='code';
            const left=attempt(inverse?op:erase(first)),right=attempt(inverse?erase(first):op);
            const p=await (pause?midOperation:k.pairProbe)(clients,left,right,{commitA,commitB:true,rollbackB:failed});
            const l=JSON.parse(p.A.value),r=JSON.parse(p.B.value);
            out.add('subtree',{name:tag,kind,shape,other,inverse,commitA,expected:'W',inside:pause,...p});
            console.log(tag,kind,inverse,commitA,p.result,l.state||'OK',r.state||'OK',l.cycle??'',r.cycle??'');
            const localRemoved=inverse?p.B.commit:p.A.commit;
            const peerRemoved=kind==='code'&&(inverse?p.A.commit:p.B.commit);
            const recorded=kind==='queue'&&(inverse?p.A.commit:p.B.commit);
            const deleted=2*Number(localRemoved)+2*Number(peerRemoved);
            const count=deleted+2*Number(recorded&&!localRemoved);
            const q=k.ck.queue(a,table);
            assert.equal(q.length,count);
            assert(q.every(row=>row.message_no$===null&&row.node_ref$===a.address));
            assert.equal(new Set(q.map(row=>row.change_id$)).size,count);
            if(!observe){
                pass(l);pass(r);
                assert.equal(p.result,'W');
                assert.equal(localRemoved,inverse||commitA);
                assert.equal(peerRemoved,kind==='code'&&(!inverse||commitA));
                assert.equal(p.A.commit,commitA);
                assert.equal(p.B.commit,true);
            }
            const raw=a.export();
            const items=JSON.parse(raw).items;
            assert.equal(items.length,count);
            assert.equal(items.filter(m=>m.kind==='deletion').length,deleted);
            const reply=b.import(raw);
            assert.deepEqual([reply.applied,reply.deleted,reply.deleted_noop],[count-deleted,deleted,0]);
            const ack=a.import(b.export());
            assert.equal(ack.removed,count);
            const inspect=e=>JSON.parse(e.sql(`SELECT coalesce(jsonb_agg(jsonb_build_array(f.code$,f.description$,p.code$,n.code_text)
                ORDER BY f.code$,f.description$),'[]') FROM test_folder f LEFT JOIN test_folder p ON p.ref$=f.parent$
                LEFT JOIN a_object_number n ON n.object_ref=f.ref$ WHERE f.description$ IN (${k.lit('local'+tag)},${k.lit('peer'+tag)});`));
            const rows=inspect(a);
            assert.deepEqual(rows,inspect(b));
            assert.equal(rows.length,(kind==='code'?4:2)-deleted);
            assert(rows.every(row=>row[0]===row[3]));
            for(const e of [a,b])e.check(`NOT EXISTS(SELECT FROM a_exchange_context) AND NOT EXISTS(SELECT FROM a_exchange_scope)
                AND NOT EXISTS(SELECT FROM a_exchange_work) AND NOT EXISTS(SELECT FROM test_folder$chngr)
                AND NOT EXISTS(SELECT FROM a_object_number n LEFT JOIN test_folder f ON f.ref$=n.object_ref
                    WHERE n.type_id=pg_temp.tid('test_folder') AND f.ref$ IS NULL)`);
            out.add('subtree-state',{tag,kind,inverse,commitA,localRemoved,peerRemoved,recorded,rows,q,items,reply,ack});
        }
    }));
}
