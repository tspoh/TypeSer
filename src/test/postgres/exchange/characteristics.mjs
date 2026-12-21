import assert from 'node:assert/strict';
import {lit} from './stand.mjs';
import {pair,json,lab} from './lab.mjs';
import {queue,convert,events,partner,unchanged,evidence,hash,pick,manual} from './checks.mjs';
import {orderedSQL} from './races.mjs';
import {actor} from './groups.mjs';
import {party,property,tid,entry,payment,known,enumValue,node} from './wire.mjs';
import {body,element} from './sets.mjs';
import {modify,runOnce,accepted} from './boundary.mjs';
import {importRequest} from './runtime.mjs';

const values='assignments';
const numeric=(x,p)=>({1:x,2:p,3:[2,12.5]});
const linked=(x,p)=>({1:x,2:p,3:[0,x]});
const external={left:{externalValues:true},right:{externalValues:true}};
const change=(e,p)=>e.write(property,{'-1':p,'-2':'Link','-5':e.domains[party]},true);
const clear=(e,x,p)=>e.rows(values,[{1:x,2:p}],'delete');
const value=(e,p)=>JSON.parse(e.sql(`SELECT coalesce((SELECT to_jsonb(value$) FROM assignments
    WHERE property$=${lit(p)}),'null'::jsonb);`));
function seed(a,b,assigned=false) {
    const x=partner(a,'Owner'),y=convert(b,party,x);
    const p=a.write(property,{'-2':'Price','-5':tid(a,'amount')}),q=convert(b,property,p);
    if (assigned) a.rows(values,[numeric(x,p)]);
    const initial=a.export(),n=assigned?3:2;
    assert.equal(b.import(initial).applied,n);
    assert.equal(a.import(b.export()).removed,n);
    assert.equal(entry(b,property,q).type$,tid(b,'amount'));
    if (assigned) assert.equal(value(b,q).n,12.5);
    return {x,y,p,q};
}

export async function changeDefinition(t) {
    await pair(t,async(a,b)=>{
        const {x,y,p,q}=seed(a,b,true);
        partner(b,'Receipt');
        assert.equal(a.import(b.export()).applied,1);
        change(a,p);
        const definition=a.export();
        const result=b.import(definition);
        assert.equal(result.applied,1);
        assert.equal(result.removed,1);
        assert.equal(entry(b,property,q).type$,b.domains[party]);
        assert.equal(value(b,q).n,12.5);

        const text={1:x,2:p,3:[3,'text']};
        a.rows(values,[text],'write',true);
        const update=a.export();
        assert.equal(b.import(modify(update,m=>m.items.reverse())).applied,2);
        assert.equal(value(b,q).s,'text');
        const before=events(b,property,q);
        assert.equal(b.import(a.export()).applied,2);
        assert(events(b,property,q).length>before.length);
        assert.equal(a.import(b.export()).removed,2);

        // Write a value before changing the definition. Each arrival is a
        // separate write, even in reverse order within a single message.
        a.rows(values,[linked(x,p)]);
        a.write(property,{'-1':p,'-2':'Price','-5':tid(a,'amount')},true);
        const reversed=modify(a.export(),m=>m.items.sort((i,j)=>Number(i.type===property)-Number(j.type===property)));
        assert.equal(JSON.parse(reversed).items[0].type,values);
        assert.equal(b.import(reversed).applied,2);
        assert.equal(value(b,q).r,y);
        assert.equal(entry(b,property,q).type$,tid(b,'amount'));
        assert.equal(a.import(b.export()).removed,2);

        assert.equal(a.remove(property,p,true),'t');
        const deletion=a.export();
        assert.equal(b.import(deletion).deleted,1);
        b.check(`NOT EXISTS(SELECT FROM test_property WHERE ref$=${lit(q)})`);
        assert.equal(value(b,q).r,y);
        assert.equal(a.import(b.export()).removed,1);
        a.rows(values,[text],'write',true);
        assert.equal(b.import(a.export()).applied,1);
        assert.equal(value(b,q).s,'text');
        clear(a,x,p);
        const cleared=a.export();
        assert.deepEqual(element(cleared,values).rows,[]);
        assert.equal(b.import(cleared).applied,1);
        assert.equal(value(b,q),null);
        assert.equal(a.import(b.export()).removed,1);
        evidence(a,'T15 T29 T45 distinct definition, value and deletion, missing definition',
            {change:hash(definition),mismatched:hash(update),reversed:hash(reversed),deletion:hash(deletion)});
    });
    await pair(t,async(a,b)=>{
        const {x,y,p}=seed(a,b);
        const hidden=partner(b,'HiddenValue','Private',y,true,{1:'private'});
        assert.equal(hidden,y);
        a.rows(values,[numeric(x,p)]);
        const packet=a.export({filter:pick(values)});
        actor(b,'Partial');
        unchanged(b,'T45 Load still cannot use an RLS-hidden characteristic object',()=>{
            b.import(packet,{error:/exchange_write_refused|Characteristic reference is unavailable/});
        });
        actor(b,'Owner');
        assert.equal(b.import(packet).applied,1);
    });
}

export async function externalAssignments(t) {
    for (const remove of [false,true]) for (const user of ['Owner','NoValues']) await pair(t,async(a,b)=>{
        const {y,p,q}=seed(a,b);
        b.check(`NOT EXISTS(SELECT FROM a_exchange_plan_content WHERE target_type_id=pg_temp.tid('assignments'))`);
        b.rows(values,[numeric(y,q)]);
        partner(b,'Receipt');
        assert.equal(a.import(b.export()).applied,1);
        if (remove) assert.equal(a.remove(property,p,true),'t');
        else change(a,p);
        const file=a.export();
        assert(JSON.parse(file).header.received_no>b.state().ack);
        actor(b,user);
        assert.equal(b.run(`BEGIN; DO $ctx$ BEGIN PERFORM pg_temp.lab_ctx(); END $ctx$;
            SELECT row_count FROM a_execute_rls_list_query(
                'SELECT count(*)::integer,NULL::jsonb FROM assignments',NULL,current_schema()); COMMIT;`),user==='Owner'?'1':'0');
        const result=user==='Owner'?b.import(file):accepted(await runOnce(b,importRequest(file)));
        assert.equal(result[remove?'deleted':'applied'],1);
        assert.equal(result.removed,1);
        if (remove) b.check(`NOT EXISTS(SELECT FROM test_property WHERE ref$=${lit(q)})`);
        else assert.equal(entry(b,property,q).type$,b.domains[party]);
        assert.equal(value(b,q).n,12.5);
        actor(b,'Owner');
        assert.equal(a.import(b.export()).removed,1);
        evidence(a,'T45 out-of-plan assignments stay unchanged',{user,remove,file:hash(file)});
    },external);
}

export async function competingAssignment(t) {
    for (const first of ['assignment','definition']) for (const end of ['COMMIT','ROLLBACK']) await pair(t,async(a,b)=>{
        const {y,p,q}=seed(a,b);
        change(a,p);
        const file=a.export();
        const assign=lab+`SELECT pg_temp.group_rows('assignments',${json([numeric(y,q)])});`;
        const accept=lab+`SELECT pg_temp.import_message(${b.p},${lit(file)});`;
        const before=b.state();
        if (first==='assignment') {
            await orderedSQL(b,'T45 assignment before competing change',assign,accept,{end});
            assert.equal(value(b,q)?.n,end==='COMMIT'?12.5:undefined);
        } else {
            await orderedSQL(b,'T45 type change before ordinary assignment',accept,assign,
                {end,error:end==='COMMIT'?/Value does not match the characteristic type/:undefined});
            if (end==='ROLLBACK') {
                assert.deepEqual(b.state(),before);
                assert.equal(value(b,q).n,12.5);
                assert.equal(entry(b,property,q).type$,tid(b,'amount'));
                assert.equal(b.import(file).applied,1);
            } else assert.equal(value(b,q),null);
        }
        assert.equal(entry(b,property,q).type$,b.domains[party]);
        b.rows(values,[linked(y,q)]);
        assert.equal(value(b,q).r,y);
        assert.equal(a.import(b.export()).removed,1);
        assert.deepEqual(queue(a,property),[]);
    },external);
}

// The union belongs to the chart. A particular characteristic chooses one
// member, and a particular assignment stores one value of that member.
export async function propertyChoices(t) {
    await pair(t,async(a,b)=>{
        const role=a.plan,x=partner(a,'Subject');
        const instant='2026-12-19T02:03:04.005Z';
        const options=[
            [party,0,'r',e=>convert(e,party,x),e=>({$type:party,$ref:convert(e,party,x)})],
            [payment,0,'r',e=>known(e,payment,'cash$'),()=>({$type:payment,$ref:enumValue('cash$')})],
            [role,0,'r',e=>e===a?a.address:b.self,()=>({$type:role,$ref:node('SUB')})],
            ['amount',2,'n',()=>12.5,()=>({$type:'number',$value:12.5})],
            ['sys_string100',3,'s',()=>'0123',()=>({$type:'string',$value:'0123'})],
            ['sys_bool',1,'b',()=>false,()=>({$type:'boolean',$value:false})],
            ['sys_timestamp',4,'t',()=>instant,()=>({$type:'temporal',$value:instant})]
        ];
        const types=e=>Object.fromEntries(options.map(([name,index])=>[name,index===0?tid(e,name).slice(-4):tid(e,name)]));
        const ids=new Map([a,b].map(e=>[e,types(e)]));
        for(const e of [a,b]){
            const published=JSON.parse(e.value(`a_characteristic_binding('value_types',pg_temp.tid('test_property'))`));
            assert.equal(published.length,options.length);
            assert.deepEqual(published.sort(),Object.values(ids.get(e)).sort());
        }
        const properties=options.map(([name])=>a.write(property,{'-2':name,'-5':ids.get(a)[name]}));
        a.rows(values,options.map(([,index,,read],i)=>({1:x,2:properties[i],3:[index,read(a)]})));
        const price=properties[3];
        unchanged(a,'T45 ordinary assignment and definition changes keep their checks',()=>{
            a.refuse(`pg_temp.group_rows('assignments',${json([linked(x,price)])})`,
                /Value does not match the characteristic type/);
            a.refuse(`pg_temp.write_obj('test_property',${json({'-1':price,'-2':'amount','-5':a.domains[party]})})`,
                /Cannot change a characteristic type while assignments exist/);
            a.refuse(`pg_temp.write_obj('test_property',${json({'-2':'Invalid','-5':a.domains.test_wire})},true)`,
                /Characteristic value type is not a member of the plan/);
        });
        function verify(e,file){
            const items=body(file);
            assert.equal(items.length,15);
            for(const [i,[name,,branch,read,wireValue]] of options.entries()){
                const ref=convert(e,property,properties[i]);
                assert.equal(entry(e,property,ref).type$,ids.get(e)[name]);
                const local=value(e,ref);
                assert.deepEqual(Object.keys(local).filter(k=>local[k]!==null),[branch]);
                assert.equal(local[branch],branch==='t'?instant.slice(0,-1):read(e));
                const definition=items.find(it=>it.type===property&&it.ref===ref);
                assert.deepEqual(definition.data.type$,{$typeName:name});
                const record=items.find(it=>it.type===values&&it.filter.property$===ref);
                assert.deepEqual(record.rows,[{entity$:convert(e,party,x),property$:ref,value$:wireValue(e)}]);
            }
        }
        const forward=a.export();
        verify(a,forward);
        assert.equal(b.import(forward).applied,15);
        for(const table of [party,property,values]) {
            const keys=body(forward).filter(it=>it.type===table).map(it=>it.ref?{ref:convert(b,table,it.ref)}:
                {filter:{entity$:convert(b,party,x),property$:convert(b,property,it.filter.property$)}});
            manual(b,{table,keys});
        }
        const back=b.export();
        verify(b,back);
        const result=a.import(back);
        assert.equal(result.removed,15);
        assert.equal(result.applied,15);
        verify(a,forward);
        assert.equal(b.import(a.export()).removed,15);
        evidence(a,'T31 T45 allowed union members, one choice per row and assignment round trip',
            {members:[...ids.values()],forward:hash(forward),back:hash(back)});
    },{right:{differentNodes:true}});
}
