import assert from 'node:assert/strict';
import path from 'node:path';
import {offline} from './stand.mjs';
import {readState,Refusal} from './files.mjs';
import {Endpoint} from './lab.mjs';
import {openDriver} from './driver.mjs';

const [run,owner,cycle,key,action]=process.argv.slice(2);
assert([run,owner,cycle].every(x=>/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x)));
assert(['deliver','issue'].includes(action));
const {t}=offline();
const recordFile=path.resolve('secrets','exchange',run,cycle+'.json');
const record=readState(recordFile);
assert(record.owner===owner && record.cycle===cycle && record.run===run);
assert(Object.hasOwn(record.transfers,key));
const points=record.targets.map(({s,side,peer})=>{
    assert(s.label.startsWith('exchange/'+t.run+'/'));
    const e=new Endpoint(t,s,null,{side,peer});
    e.cycle=cycle;
    return e;
});
const {driver,log,offline:disconnected}=openDriver(...points,{run,owner,cycle,existing:true,recordFile});
const result={pid:process.pid};
try {
    const pack=driver.record.transfers[key];
    if (action==='issue') {
        const {from,to,filter,dictionary,omitNumber}=pack.params;
        disconnected.add(to);
        const issued=await driver.issue(key,from,{filter,dictionary,omitNumber,sourceOnly:true});
        result.issued={n:issued.n,digest:issued.digest,id:issued.id};
        result.log=log;
    } else result.stats=await driver.deliver(pack);
} catch (e) {
    if (!(e instanceof Refusal)) throw e;
    result.code=e.code;
    result.action=e.action;
}
console.log(JSON.stringify({...result,calls:driver.calls}));
