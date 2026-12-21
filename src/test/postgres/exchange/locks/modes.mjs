import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import * as k from './probe.mjs';
import {conflicts,confirmed} from './evidence.mjs';

// Keep both grants on the very same lock. pg_locks can return them in either order.
export async function modes(clients,out){
    const key="hashtext(current_schema()||':two-modes'),0";
    const share=`pg_advisory_xact_lock_shared(${key})`;
    const row=await k.pairProbe(clients,`pg_advisory_xact_lock(${key})`,share,{
        prepare:c=>c.query(`SELECT ${share};`)
    });
    out.add('lock-modes',row);
    checkModes(row);
}

export function checkModes({pids:[a,b],samples,result,seen}){
    assert.equal(result,'W');
    const sample=samples.find(s=>s.edges.some(e=>isDeepStrictEqual(e,seen)));
    const grants=sample.edges.filter(e=>e.pid===b && e.blocker===a && e.kind==='advisory' && e.want==='ShareLock');
    const shared=grants.find(e=>e.held==='ShareLock'),exclusive=grants.find(e=>e.held==='ExclusiveLock');
    assert.equal(grants.length,2);
    assert.deepEqual(shared.id,exclusive.id);
    assert.equal(shared.since,exclusive.since);
    for(const edges of [[shared,exclusive],[exclusive,shared]])
        assert.deepEqual(k.edge({...sample,edges},b,a),exclusive);
    assert.equal(k.edge({...sample,edges:[shared]},b,a),undefined);
    const activity=sample.activity.map(x=>({...x,blockers:[]}));
    assert.equal(k.edge({...sample,activity},b,a),undefined);
    assert.deepEqual(seen,exclusive);
    assert(confirmed(sample,exclusive));
    assert(!confirmed(sample,shared));
    assert(!confirmed({...sample,activity},exclusive));
    assert(!confirmed(sample,{...exclusive,id:{...exclusive.id,part:1}}));
    assert(!confirmed({...sample,at:seen.since-1},exclusive));
    checkConflicts();
}

// Table 13.2 in the PostgreSQL manual: each string lists the conflicting
// columns for that request. In particular, AccessShare is compatible with
// ShareRowExclusive, whereas RowExclusive conflicts with it.
function checkConflicts(){
    const modes=['AccessShare','RowShare','RowExclusive','ShareUpdateExclusive',
        'Share','ShareRowExclusive','Exclusive','AccessExclusive'].map(m=>m+'Lock');
    const matrix=['8','78','5678','45678','34678','345678','2345678','12345678'];
    for(const [i,w] of modes.entries())for(const [j,h] of modes.entries()){
        const clash=matrix[i].includes(String(j+1));
        for(const kind of ['relation','page','object'])assert.equal(conflicts(kind,w,h),clash);
        if([i,j].every(x=>[0,1,6,7].includes(x)))assert.equal(conflicts('tuple',w,h),clash);
    }
    for(const kind of ['advisory','transactionid','virtualxid']){
        for(const w of ['ExclusiveLock','ShareLock'])for(const h of ['ExclusiveLock','ShareLock'])
            assert.equal(conflicts(kind,w,h),w==='ExclusiveLock'||h==='ExclusiveLock');
        assert(!conflicts(kind,'ShareLock','bad'));
    }
}
