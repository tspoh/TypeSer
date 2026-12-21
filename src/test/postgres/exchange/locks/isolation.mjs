import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {attempt,prepare,pass} from './attempt.mjs';
import {ranges} from './ranges.mjs';

export async function predicates(observer,pid){
    assert(Number.isSafeInteger(pid));
    return JSON.parse(await observer.query(`SELECT coalesce(json_agg(json_build_array(relname,locktype,page,tuple)
        ORDER BY relname,locktype,page,tuple),'[]') FROM pg_locks l JOIN pg_class c ON c.oid=l.relation
        WHERE l.pid=${pid} AND l.mode='SIReadLock' AND c.relnamespace=current_schema()::regnamespace;`));
}

// Separate the server's SERIALIZABLE predicate conflicts from runtime
// serialization failures. This relation is test instrumentation only. It
// has no business rows, triggers, exchange calls, witnesses or advisory locks.
export async function isolation(t,out,options){
    await k.lab.pair(t,a=>k.withClients(a,3,async(u,v,o)=>{
        await prepare(u,v);
        await o.query(`CREATE TABLE probe_ssi(id integer PRIMARY KEY);
            INSERT INTO probe_ssi VALUES (0),(1);
            ANALYZE probe_ssi;`);
        for(const c of [u,v])await c.query(`CREATE FUNCTION pg_temp.insert_unused(n integer) RETURNS integer
            LANGUAGE plpgsql AS $t$ BEGIN
                IF EXISTS(SELECT FROM probe_ssi WHERE id=n) THEN RAISE EXCEPTION 'occupied'; END IF;
                INSERT INTO probe_ssi VALUES(n);
                RETURN n;
            END $t$;`);
        let id=10;
        for(const [writer,reader] of [['repeatable read','repeatable read'],['serializable','serializable'],
            ['read committed','serializable'],['serializable','read committed']]){
            const x=id++,y=id++;
            const expr=i=>attempt(`pg_temp.insert_unused(${i})`);
            const entry=await k.startTx(v,reader);
            const snapshot=await v.query('SELECT pg_current_snapshot()::text;');
            const began=await k.startTx(u,writer);
            const first=await k.operation(u,expr(x));
            assert.deepEqual(pass(first.value).replies,[String(x)]);
            const locks=await predicates(o,u.pid);
            const A={entry:began,...first,...await k.release(u,true)};
            const second=await k.operation(v,expr(y));
            const result=JSON.parse(second.value);
            const B={entry,snapshot,...second,...await k.release(v,!result.state),result};
            const count=()=>o.query(`SELECT count(*) FROM probe_ssi WHERE id IN (${x},${y});`);
            const initial=await count();
            let fresh;
            if(result.state){
                const entry=await k.startTx(v,reader);
                const op=await k.operation(v,expr(y));
                assert.deepEqual(pass(op.value).replies,[String(y)]);
                fresh={entry,...op,...await k.release(v,true)};
            }
            const final=await count();
            out.add('isolation',{x,y,writer,reader,locks,A,B,initial,final,fresh});
            console.log(writer,reader,result.state??'OK',locks);
            assert(A.entry>=B.entry && A.done<B.start);
            if(reader===writer && reader==='serializable'){
                assert.equal(result.state,'40001');
                assert.match(result.message,/read.write dependencies among transactions/);
                assert(locks.some(x=>x[0]==='probe_ssi'));
                assert.equal(initial,'1');
            }else{
                pass(result);
                assert.equal(initial,'2');
            }
            assert.equal(final,'2');
        }
    }));
    await ranges(t,out,options);
}
