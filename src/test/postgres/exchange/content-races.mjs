import assert from 'node:assert/strict';
import {session,lit} from './stand.mjs';
import {pair,another,lab,json} from './lab.mjs';
import {facts} from './publication.mjs';
import {connected,blocked} from './races.mjs';
import {composition,publish} from './content.mjs';
import {fields,partner,manualSQL,exportSQL,queue,evidence} from './checks.mjs';

const T='test_partner',U='manual_item';
const pending=(e,type,id)=>queue(e,type).find(r=>r.node_ref$===e.address && r.ref$===id);
const write=(type,object)=>`SELECT pg_temp.write_obj(${lit(type)},${json(object)});`;
const objects=e=>e.sql("SELECT count(*) FROM test_partner WHERE code$ LIKE 'Added%';");

// Delay the actual transaction boundary. A separate observer must see
// the other backend waiting for this transaction's publication lock.
async function race(a,off,action,sql,first,end){
    const before=facts(a.t,a.s);
    const cancel=first==='publish' && end==='ROLLBACK';
    const rolledBack=new Error('Deliberate rollback');
    let value,edge;
    await connected(a,async(writer,wpid)=>connected(a,async(dba,dpid)=>{
        const observer=await session(a.t);
        const operate=async()=>{
            // Pin the publication before resolving any writer routines.
            await writer.query('BEGIN; CALL a_exchange_barrier();');
            await writer.query(lab);
            return writer.query(sql);
        };
        const wait=async(waiter,owner,leader,operation)=>{
            operation.catch(()=>{});
            try {
                edge=await blocked(observer,waiter,[owner]);
                assert.equal(edge.wait,'advisory');
            } finally {
                await leader.query(end+';');
            }
            return operation;
        };
        try {
            if(first==='writer')value=await operate();
            const result=a.publish(off.payload(a.s.name),{interleave:async script=>{
                if(first==='writer'){
                    const answer=await wait(dpid,wpid,writer,dba.query(script));
                    await dba.query('COMMIT;');
                    return answer;
                }
                const answer=await dba.query(script);
                const pending=wait(wpid,dpid,dba,operate());
                if(!cancel && action==='register')await assert.rejects(pending,/exchange_type_not_in_plan/);
                else {
                    value=await pending;
                    await writer.query('COMMIT;');
                }
                if(cancel)throw rolledBack;
                return answer;
            }});
            if(cancel)await assert.rejects(result,error=>error===rolledBack);
            else await result;
        } finally {await observer.close()}
    }));
    const after=facts(a.t,a.s);
    assert.equal(after.version,before.version+(cancel?0:1));
    a.check(`(SELECT count(*)=${cancel?1:0} FROM a_exchange_plan_content
        WHERE plan_type_id=pg_temp.tid(${a.p}) AND target_table_name='test_partner')`);
    evidence(a,'EXC publication vs '+action,{first,end,edge,pre:before.version,post:after.version});
    return value;
}

export async function contentRaces(t){
    const full=await composition(),off=await composition({omit:[T]});
    await pair(t,async(a,b)=>{
        const q=another(a,'REMOTE','other_nodes');
        let seq=0;
        for(const action of ['write','register','export','ack'])for(const first of ['writer','publish'])
        for(const end of ['COMMIT','ROLLBACK']){
            const n=++seq;
            const wrote=first==='publish'||end==='COMMIT',retained=first==='publish'&&end==='ROLLBACK';
            const x=partner(a,'C'+n),u=a.write(U,fields('U'+n));
            let sql;
            if(action==='write')sql=write(T,fields('Added'+n))+'\n'+write(U,fields('New'+n));
            if(action==='register'){
                const reg=erase=>`DO $r$ DECLARE ctx a_ctx:=pg_temp.lab_ctx(); BEGIN
                    ${manualSQL(a,{table:U,keys:[{ref:u}],erase})}
                    ${manualSQL(a,{table:T,keys:[{ref:x}],erase})}
                    END $r$;`;
                a.run(reg(true));
                sql=reg(false);
            }
            if(action==='export')sql='SELECT '+exportSQL(a)+';';
            if(action==='ack'){
                b.import(a.export());
                sql=`SELECT pg_temp.import_message(${a.p},${lit(b.export())});`;
            }
            const other=pending(q,T,x),prior=pending(a,U,u),count=Number(objects(a)),sent=a.state().sent;
            const value=await race(a,off,action,sql,first,end);
            assert.deepEqual(pending(q,T,x),other);
            assert(other?.change_id$);
            if(action==='write'){
                assert.equal(Number(objects(a)),count+Number(wrote));
                assert.deepEqual(pending(a,U,u),prior);
                const [added,otherId]=value.split('\n');
                assert.equal(!!pending(a,T,added),retained);
                assert.equal(!!pending(q,T,added),wrote);
                assert.equal(!!pending(a,U,otherId),wrote);
            } else if(action==='register'){
                assert.equal(!!pending(a,U,u),retained||first==='writer'&&wrote);
                assert.equal(!!pending(a,T,x),retained);
            } else if(action==='export'){
                const items=JSON.parse(value).items;
                assert.equal(items.some(i=>i.ref===x),first==='writer'||retained);
                assert(items.some(i=>i.ref===u));
                assert.equal(a.state().sent,sent+Number(wrote));
                assert.equal(pending(a,U,u).message_no$,wrote?sent+1:null);
                assert.equal(pending(a,U,u).change_id$,prior.change_id$);
                if(wrote) b.import(value);
            } else {
                assert.equal(!!pending(a,U,u),!wrote);
                if(!wrote)assert.deepEqual(pending(a,U,u),prior);
            }
            if(!retained) {
                assert(!pending(a,T,x));
                publish(a,full);
                assert(!pending(a,T,x));
            }
            b.import(a.export());
            a.import(b.export());
            assert(!pending(a,U,u));
        }
    },{left:{model:full},right:{model:await composition({side:'SUB'})}});
}
