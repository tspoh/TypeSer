import assert from 'node:assert/strict';
import {session} from './stand.mjs';
import {use} from './publication.mjs';
import {evidence} from './checks.mjs';
import {runtime} from './runtime.mjs';

export async function connected(e,run) {
    const c=await session(e.t);
    try {
        await c.query(use(e.s));
        await c.query("SET statement_timeout='45s';");
        const pid=Number(await c.query('SELECT pg_backend_pid();'));
        assert(Number.isSafeInteger(pid)&&pid>0);
        return await run(c,pid);
    } finally {
        await c.close();
    }
}

// Wait for an observed wait edge, not for an assumed scheduler delay. No
// query text, tokens or data from other connections are read or logged.
export async function blocked(observer,waiter,holders) {
    const deadline=Date.now()+15000;
    assert([waiter,...holders].every(n=>Number.isSafeInteger(n)&&n>0));
    while (Date.now()<deadline) {
        const row=await observer.query(`SELECT json_build_object('pid',pid,'blockers',pg_blocking_pids(pid),
            'wait',wait_event) FROM pg_stat_activity
            WHERE pid=${waiter} AND datname=current_database() AND usename=current_user
              AND wait_event_type='Lock' AND pg_blocking_pids(pid) && ARRAY[${holders.join(',')}];`);
        if (row) return JSON.parse(row);
    }
    assert.fail('No lock observed for '+waiter+' behind '+holders);
}

// Test-only gate for precisely this stream. The first real caller must
// also block the second, even before the observer drops the gate.
export const pairGate=e=>`BEGIN;
    CALL a_exchange_lock_node((a_exchange_plan(${e.p})).plan_type_id,${e.remote});`;

// Put both top-level calls in the server lock queue before releasing the
// gate. Each runtime invocation also checks its own session lock on exit.
export async function contest(e,name,first,second) {
    return connected(e,async(gate,owner)=>runtimePair(e,async(left,right)=>{
        const monitor=await session(e.t);
        const entered=[];
        const steps=[];
        async function submit({call,pid},query) {
            const work=call(query);
            work.catch(()=>{});
            entered.push(work);
            const edge=await blocked(monitor,pid,[owner]);
            if (pid!==left.pid) assert(edge.blockers.includes(left.pid),JSON.stringify(edge));
            steps.push(edge);
        }
        try {
            await gate.query(pairGate(e));
            try {
                await submit(left,first);
                await submit(right,second);
            } finally {
                await gate.query('COMMIT;');
            }
            const results=await Promise.all(entered);
            evidence(e,name,{owner,steps,results:results.map(r=>r.code??r.ok)});
            return results;
        } finally {
            await Promise.allSettled(entered);
            await monitor.close();
        }
    }));
}

async function runtimePair(e,action) {
    let result;
    await runtime(e,async(call,c)=>{
        const left={call,pid:Number(await c.query('SELECT pg_backend_pid();'))};
        await runtime(e,async(call2,c2)=>{
            const right={call:call2,pid:Number(await c2.query('SELECT pg_backend_pid();'))};
            assert.notEqual(left.pid,right.pid);
            result=await action(left,right);
        });
    });
    return result;
}

// Deliberately leave the first transaction open. A separate session verifies
// that the next caller has actually requested a conflicting lock.
export async function behind(e,name,writer,request,end='COMMIT') {
    assert(['COMMIT','ROLLBACK'].includes(end));
    return connected(e,async(lead,pid)=>{
        const monitor=await session(e.t);
        let result,work;
        try {
            await lead.query('BEGIN;');
            const saved=await writer(lead);
            await runtime(e,async(call,c)=>{
                const waiter=Number(await c.query('SELECT pg_backend_pid();'));
                work=call(request);
                work.catch(()=>{});
                let edge;
                try {
                    edge=await blocked(monitor,waiter,[pid]);
                } finally {
                    await lead.query(end+';');
                }
                const reply=await work;
                evidence(e,name,{pid,edge,end,version:reply.observed.pg,code:reply.code??reply.ok});
                result={saved,reply};
            });
            return result;
        } finally {
            await monitor.close();
        }
    });
}

// Hold A beyond the actual COMMIT of B. A timeout or a missing participant
// is a test failure. The server timestamps supplement the explicit ordering.
export async function parallelSQL(e,name,first,second) {
    return connected(e,async(one,leader)=>connected(e,async(two,follower)=>{
        assert.notEqual(leader,follower);
        const monitor=await session(e.t);
        const state=()=>monitor.query(`SELECT json_build_object('at',clock_timestamp(),
                'first',a.xact_start,'second',b.xact_start,'state',b.state)
            FROM pg_stat_activity a JOIN pg_stat_activity b ON b.pid=${follower}
            WHERE a.pid=${leader} AND a.state='idle in transaction';`).then(JSON.parse);
        try {
            await one.query('BEGIN;');
            const result=await one.query(first);
            await two.query('BEGIN;');
            const before=await state();
            assert(before.first && before.second);
            const value=await two.query(second);
            await two.query('COMMIT;');
            const after=await state();
            assert.equal(after.first,before.first);
            assert.equal(after.second,null);
            assert.equal(after.state,'idle');
            await one.query('COMMIT;');
            evidence(e,name,{leader,follower,before,after});
            return [result,value];
        } finally {await monitor.close();}
    }));
}

export async function orderedSQL(e,name,first,second,{end='COMMIT',error}={}) {
    assert(['COMMIT','ROLLBACK'].includes(end));
    return connected(e,async(one,leader)=>connected(e,async(two,follower)=>{
        const monitor=await session(e.t);
        try {
            await one.query('BEGIN;');
            const result=await one.query(first);
            const competing=two.query(second).then(value=>({value}),failure=>({failure}));
            let edge;
            try {
                edge=await blocked(monitor,follower,[leader]);
            } finally {
                await one.query(end+';');
            }
            const {value,failure}=await competing;
            if (error) {
                assert(failure && error.test(failure.message.split('ERROR:').at(-1)),failure?.message??name);
            } else if (failure) throw failure;
            evidence(e,name,{leader,edge,end,refusal:failure?.message.split('ERROR:').at(-1).trim().split('\n')[0]});
            return [result,value];
        } finally {await monitor.close();}
    }));
}
