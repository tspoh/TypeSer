// Pure predicates shared by live probes and the offline reader. watch() joins
// each waiting lock to *all* grants with the same locktype and full lock tag.
import {isDeepStrictEqual} from 'node:util';

export function conflicts(kind,want,held){
    if(['advisory','transactionid','virtualxid'].includes(kind)){
        const valid=m=>m==='ShareLock' || m==='ExclusiveLock';
        return valid(want) && valid(held) && (want==='ExclusiveLock'||held==='ExclusiveLock');
    }
    // PostgreSQL 18, LockConflicts (storage/lmgr/lock.c). Tuple lock
    // strengths are exposed by pg_locks as heavyweight lock modes too.
    if(!['relation','extend','page','tuple','object','frozenid'].includes(kind))return false;
    const modes=['AccessShareLock','RowShareLock','RowExclusiveLock','ShareUpdateExclusiveLock',
        'ShareLock','ShareRowExclusiveLock','ExclusiveLock','AccessExclusiveLock'];
    const w=modes.indexOf(want)+1,h=modes.indexOf(held)+1;
    if(!w||!h)return false;
    if(kind==='tuple' && ![w,h].every(m=>[1,2,7,8].includes(m)))return false;
    switch(w){
        case 1:return h===8;
        case 2:return h>=7;
        case 3:return h>=5;
        case 4:return h>=4;
        case 5:return h>=3 && h!==5;
        case 6:return h>=3;
        case 7:return h>=2;
        case 8:return true;
    }
}

function resource(kind,id){
    if(!id)return false;
    switch(kind){
        case 'advisory':return id.db!=null && id.hi!=null && id.lo!=null && [1,2].includes(id.part);
        case 'transactionid':return id.xid!=null;
        case 'virtualxid':return id.vxid!=null;
        case 'relation':case 'extend':return id.db!=null && id.rel!=null;
        case 'page':return id.db!=null && id.rel!=null && id.page!=null;
        case 'tuple':return id.db!=null && id.rel!=null && id.page!=null && id.tuple!=null;
        case 'object':return id.db!=null && id.hi!=null && id.lo!=null && id.part!=null;
        case 'frozenid':return id.db!=null;
        default:return false;
    }
}

function valid(sample,e){
    return e.pid!==e.blocker && Number.isSafeInteger(e.since) && e.since<=sample.at
        && resource(e.kind,e.id) && conflicts(e.kind,e.want,e.held)
        && sample.activity.some(w=>w.pid===e.pid && w.kind==='Lock' && w.event===e.kind && w.blockers.includes(e.blocker))
        && sample.activity.some(w=>w.pid===e.blocker);
}

export function edge(sample,pid,blocker){
    return sample.edges.find(e=>e.pid===pid && e.blocker===blocker && valid(sample,e));
}

// A different, conflicting grant in the same snapshot cannot justify a
// compatible grant recorded as the cause of the wait.
export function confirmed(sample,seen){
    return valid(sample,seen) && sample.edges.some(e=>isDeepStrictEqual(e,seen));
}
