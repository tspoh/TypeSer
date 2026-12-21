import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as k from './probe.mjs';
import {materialize} from '../materialize.mjs';
import {pass,prepare,gateTrigger,pair} from './attempt.mjs';
import {slices} from './periodic.mjs';

// Exchange by day only. The physical key includes both dimensions. A and B
// have different days but use the same two slices in the opposite order.
const table='test_calendar';
async function byDay(side){
    const root=k.lab.modelDirectory, file=root+'/md.tsx';
    const files=k.lab.modelFiles({side});
    const source=files.get(file)??readFileSync(file,'utf8');
    const start=source.indexOf('export class test_calendar '),end=source.indexOf('export class test_period ');
    assert(start>0 && end>start);
    const org='org$: {role: attr_scalar, type: sys_string100, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$}';
    const section=source.slice(start,end);
    assert(section.includes(org) && section.includes('main_filter_on_period$: false'));
    const changed=section.replace('main_filter_on_period$: false','main_filter_on_period$: true')
        .replace(org,org.slice(0,-1)+', main_filter$: false}');
    files.set(file,source.replace(section,changed));
    return materialize(root,{files});
}

const toDate=n=>'2027-03-'+String(n).padStart(2,'0');
function batch(e,n,orgs){
    const expected=orgs.map((org,i)=>[toDate(n+i),org]);
    e.rows(table,expected.map(([d,org],i)=>({'-13':d+'T16:09:58.000Z',1:org,2:'K',3:n+i})));
    const file=e.export();
    const {items}=JSON.parse(file);
    assert.equal(items.length,2);
    const actual=items.map(m=>{
        assert.equal(m.type,table);
        assert.deepEqual(Object.keys(m.filter),['period$']);
        assert.equal(m.rows.length,1);
        assert.equal(m.rows[0].period$,m.filter.period$);
        return [m.filter.period$.slice(0,10),m.rows[0].org$];
    }).sort();
    assert.deepEqual(actual,expected);
    return file;
}
export async function slicePackets(t,out,{observe}){
    const left={model:await byDay('MAIN')}, right={model:await byDay('SUB')}, model=await byDay('BRANCH');
    await k.lab.pair(t,(a,b)=>k.lab.third(a,(route,c)=>k.withClients(a,3,async(...clients)=>{
        const [u,v,o]=clients;
        await prepare(u,v);
        await gateTrigger(o,table,'INSERT');
        let n=1;
        for(const reverse of [false,true])for(const commitA of [true,false]){
            const name='slices.'+n;
            const orgs=['X'+n,'Y'+n];
            const main=batch(b,n,orgs),branch=batch(c,n+2,orgs.toReversed());
            const l=k.receive(a,main),r=k.receive(route,branch);
            const [one,two]=await pair(clients,out,name,...(reverse?[r,l]:[l,r]),'W',
                {observe,commitA,inside:true,category:'days'});
            for(const x of [one,two])assert.equal(JSON.parse(pass(x).replies[0]).applied,2);
            const before=await slices(o,false);
            const visible=before[table].rows.filter(r=>orgs.includes(r.org$));
            const sent=[n,n+1,n+2,n+3];
            assert.deepEqual(visible.map(r=>r.v).sort((a,b)=>a-b),commitA?sent:reverse?sent.slice(0,2):sent.slice(2));
            if(!commitA)assert.equal((reverse?route:a).import(reverse?branch:main).applied,2);
            const transits=[];
            for(const [here,peer] of [[a,b],[route,c]]){
                const wire=here.export(), changes=JSON.parse(wire).items;
                assert.equal(changes.length,2);
                const receipt=peer.import(wire);
                assert.deepEqual([receipt.applied,receipt.removed],[2,2]);
                assert.equal(here.import(peer.export()).removed,2);
                transits.push({changes,receipt});
            }
            const actual=(await slices(o,false))[table];
            const byOrg=items=>orgs.map(org=>items.filter(r=>r.org$===org).map(r=>r.v));
            assert.deepEqual(byOrg(actual.rows),[[n,n+3],[n+1,n+2]]);
            assert.deepEqual(byOrg(actual.first),[[n],[n+1]]);
            assert.deepEqual(byOrg(actual.last),[[n+3],[n+2]]);
            for(const e of [a,b,c]){
                e.check('NOT EXISTS(SELECT FROM test_calendar$chngr) AND NOT EXISTS(SELECT FROM a_exchange_context) AND NOT EXISTS(SELECT FROM a_exchange_work)');
                if(e!==a)await k.withClients(e,1,async db=>assert.deepEqual((await slices(db,false))[table],actual));
            }
            out.add('day-state',{name,n,commitA,reverse,orgs,before,actual,transits,states:[a,b,c,route].map(e=>e.state())});
            n+=4;
        }
    }),{model}),{left,right});
}
