import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {prepare,pair,pass,rejected,localFlags} from './attempt.mjs';
import {modes,localTypes} from './controls.mjs';
import {change} from './replacement.mjs';

const periodModel=source=>{
    const key='periodicity$: sys_info_register_periodicity.month$}';
    assert.equal(source.split(key).length,2);
    return source.replace(key,key.slice(0,-1)+', enable_totals_slice_first$: true, enable_totals_slice_last$: true}');
};
const stamp=(day,month=2,t='13:03:01.234')=>`2027-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}T${t}Z`;
const rec=(day,value,org='A',time)=>({'-13':stamp(day,2,time),1:org,2:'K',3:value});
export const group=(n,...rows)=>`pg_temp.group_rows(${k.lit(n)},${k.json(rows)})`;
export const dayCall=(...args)=>group('test_calendar',rec(...args));
const monthCall=(n,v,day=3)=>group('test_period',{'-13':stamp(day,n),1:v});
const dim=(...keys)=>`pg_temp.dim_lock('test_rates',${k.json(keys.length===2?{1:keys[0],2:keys[1]}:{1:keys[0]})})`;
const choice=(s,v)=>`pg_temp.group_rows('test_union','[{"1":${s},"2":${v}}]'::jsonb)`;
const zeros='00000000-0000-0000-0000-00000000';
export async function slices(c,period=true){
    const data={};
    for(const table of period?['test_calendar','test_period']:['test_calendar']){
        const keys=table==='test_calendar'?'org$,key_code$,':'';
        const proj=`${keys}to_char(period$,'YYYY-MM-DD') AS d,value$::int AS v`;
        const ordered=(name,tail='')=>`(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY ${keys}d),'[]')
            FROM (SELECT ${proj} FROM ${name} ${tail}) r)`;
        const snapshot=JSON.parse(await c.query(`SELECT jsonb_build_object('rows',${ordered(table)},
            'first',${ordered(table+'$slice_first')},'last',${ordered(table+'$slice_last')},
            'normalized',(SELECT bool_and(period$=date_trunc('${keys?'day':'month'}',period$)) FROM ${table}));`));
        const unique=new Map();
        for(const r of snapshot.rows){
            const key=JSON.stringify([r.org$,r.key_code$]);
            if(!unique.has(key))unique.set(key,[]);
            unique.get(key).push(r);
        }
        assert.deepEqual(snapshot.first,[...unique.values()].map(rows=>rows[0]));
        assert.deepEqual(snapshot.last,[...unique.values()].map(rows=>rows.at(-1)));
        if(snapshot.rows.length)assert(snapshot.normalized);
        data[table]=snapshot;
    }
    return data;
}

export async function periodic(t,out,{observe}){
    await modes(t,false,false,async(e,peer,label)=>{
        localFlags(e);
        await k.withClients(e,3,async(...clients)=>{
            const [a,b,o]=clients;
            await localTypes(...clients);
            await prepare(a,b);
            const clash=async(name,x,y,expected='W',opts={})=>{
                const tag='I04.'+label+'.'+name;
                const [l,r,p]=await pair(clients,out,tag,x,y,expected,{observe,category:'period',...opts});
                pass(l);
                if(!opts.denied)pass(r);
                const now=await slices(o);
                out.add('slice',{tag,now});
                return {l,r,p,calendar:now.test_calendar,month:now.test_period};
            };
            for(const commitA of [true,false]){
                const org=commitA?'A':'B';
                const opts={commitA};
                const d=await clash('slices'+org,dayCall(11,30,org),dayCall(3,20,org),'W',opts);
                assert.deepEqual(d.calendar.rows.filter(x=>x.org$===org).map(x=>x.v),commitA?[20,30]:[20]);
                const u=await clash('day'+org,dayCall(5,90,org),dayCall(5,51,org,'23:59:59.999'),'W',opts);
                assert.deepEqual(u.calendar.rows.filter(x=>x.org$===org && x.d==='2027-02-05').map(x=>x.v),[51]);
                const month=commitA?3:7;
                const m=await clash('month'+org,monthCall(month,5),monthCall(month,6,25),'W',opts);
                assert.equal(m.month.last[0].v,6);
                const g=await clash('singleton'+org,monthCall(month+2,7),monthCall(month+1,8),'W',opts);
                assert.equal(g.month.last[0].v,commitA?7:8);
            }
            const move=`pg_temp.edit_info('test_calendar',${k.json(rec(11,undefined))},${k.json({'-13':stamp(9),3:53})})`;
            const edited=await clash('handler-period',move,dayCall(11,60,'Z'),'P',
                {flagsA:{before_write:{table:'test_calendar',rewrite:'period',date:stamp(1)}}});
            assert.equal(edited.calendar.first[0].d,'2027-02-01');
            assert.equal(edited.calendar.last[0].v,51);
            assert.equal(edited.calendar.last.at(-1).v,60);
            const same=await clash('numeric',choice('[2,1.00]',21),choice('[2,1.0]',22));
            assert.equal(same.r.events.filter(x=>x==='before_write').length,1);
            assert.equal(await o.query('SELECT count(*),max(value$)::int FROM test_union;'),'1|22');
            const empty=async n=>zeros+await o.query(`SELECT right(id,4) FROM a_type_map WHERE type_name='${n}';`);
            const one=JSON.stringify([0,await empty('payment_kind')]);
            const two=JSON.stringify([0,await empty('exchange_nodes')]);
            await clash('typed-empty',choice(one,7),choice(two,8),'P');
            await clash('same-empty',choice(one,17),choice(one,18));
            assert.equal(await o.query('SELECT array_agg(value$::int ORDER BY value$) FROM test_union;'),'{8,18,22}');
            await clash('explicit',dim('Org','X'),change('Org','X',1));
            await clash('partial',dim('Org'),change('Org','Y',2));
            await clash('explicit.reverse',change('Org','X',3),dim('Org','X'));
            await clash('unrelated',dim('Third'),change('Elsewhere','Z',4),'P');
            assert.equal(await o.query('SELECT count(*),sum(value$)::int FROM test_rates;'),'3|9');
            let id=0;
            for(const commitA of [true,false])for(const first of ['write','delete']){
                const name='leader'+(++id);
                const ref=await a.query(`SELECT ${k.write(null,name,name)};`);
                const save=group('test_sort',{1:name,2:ref,3:'row',4:17});
                const drop=`pg_temp.delete_obj('test_partner',${k.lit(ref)})`;
                const denied=first==='delete'&&commitA;
                const trial=await clash('master.'+name,...(first==='write'?[save,drop]:[drop,save]),'W',{commitA,denied});
                if(denied)rejected(trial.r,/Master object does not exist|Independent register refused/);
                const count=Number(first==='delete'&&!commitA);
                const live=await o.query(`SELECT (SELECT count(*) FROM test_partner WHERE ref$=${k.lit(ref)}),
                    (SELECT count(*) FROM test_sort WHERE partner$=${k.lit(ref)});`);
                assert.equal(live,`${count}|${count}`);
            }
            if(peer){
                const message=e.export();
                const items=JSON.parse(message).items;
                const result=peer.import(message);
                const ack=e.import(peer.export());
                assert.equal(ack.removed,items.length);
                await k.withClients(peer,1,async remote=>{
                    assert.deepEqual(await slices(remote),await slices(o));
                    assert.equal(await remote.query('SELECT count(*) FROM test_sort;'),'1');
                    assert.equal(await remote.query('SELECT count(*) FROM test_union;'),'3');
                });
                out.put('period-exchange',{items,result,ack});
            }
        });
    },{transform:periodModel});
}
