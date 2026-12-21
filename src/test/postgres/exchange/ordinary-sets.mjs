import assert from 'node:assert/strict';
import {lit} from './stand.mjs';
import {json,pair} from './lab.mjs';
import {evidence} from './checks.mjs';
import {connected,orderedSQL} from './races.mjs';
import {localWriters} from './load-mode.mjs';
import {controlModel,standalone} from './locks/controls.mjs';
import {docFields,docType,price,stock,sales,prices,balance,salesRow,records,pending,element} from './sets.mjs';

const factories={
    [stock]:balance,
    [sales]:salesRow,
    [price]:(ref,v,code,n)=>prices(ref,v,19,n,code),
};
function rows(table,refs,v,prefix) {
    return refs.map((ref,i)=>factories[table](ref,v+2*i,prefix+(i+1),i+1));
}
const submit=(e,expr,error)=>e.sql(localWriters()+'SELECT '+expr+';',error?{error}:undefined);
const create=(e,code,posted=true)=>submit(e,`pg_temp.write_obj('test_document',${json(docFields(code,code,undefined,posted))})`);
const replace=(table,d,set,op='replace')=>`pg_temp.movements(${lit(table)},${lit(d)},${json(set)},${lit(op)},false)`;

async function runModels(t,handlers,task) {
    const options=handlers?{}:{transform(source) {
        const pattern=/, test_prices, test_stock, test_sales\], sites\$:/g;
        assert.equal(source.match(pattern)?.length,2);
        return source.replace(pattern,'], sites$:');
    }};
    await standalone(t,await controlModel(false,false,false,options),false,e=>task(e,false));
    await pair(t,e=>task(e,true),{
        left:{model:await controlModel(true,false,false,options)},
        right:{model:await controlModel(true,false,true,options)},
    });
}

// Physical deletion in normal mode writes an empty set even when none
// existed. A loaded deletion must leave the separate sets to the sender.
export async function ordinaryDelete(t) {
    await runModels(t,true,(e,planned)=>{
        const types=Object.keys(factories);
        for(const posted of [false,true])for(const prior of [0,2]) {
            const token='D'+Number(posted)+prior;
            const d=create(e,token,posted);
            if(prior)for(const table of types)submit(e,replace(table,d,rows(table,[d,d],10,token)));
            const offset=Number(e.sql('SELECT max(seq) FROM fixture_events;'));
            const old=planned?e.export():null;
            const remove=`pg_temp.delete_obj('test_document',${lit(d)})`;
            if(!posted&&!prior){
                e.flag('before_write',{table:stock,deny:true,depth:planned?2:1});
                submit(e,remove,/Fixture refused change/);
                e.resetFlags();
                assert.equal(e.sql(`SELECT count(*) FROM test_document WHERE ref$=${lit(d)};`),'1');
                if(planned)assert.equal(pending(e,docType,d).change_id$,element(old,docType,d).change_id);
            }
            assert.equal(submit(e,remove),'t');
            assert.equal(e.sql(`SELECT count(*) FROM test_document WHERE ref$=${lit(d)};`),'0');
            const journal=JSON.parse(e.sql(`SELECT jsonb_agg(jsonb_build_array(details->>'table',operation,
                details->>'recorder',details->'load_mode',details->'snapshots') ORDER BY seq)
                FROM fixture_events WHERE seq>${offset} AND details->>'table' IN (${types.map(lit)});`));
            const out=planned?e.export():null;
            for(const table of types) {
                assert.deepEqual(records(e,table,d),[]);
                const log=journal.filter(r=>r[0]===table);
                assert.deepEqual(log.map(r=>r.slice(1,4)),[['before_write',d,false],['on_write',d,false]]);
                assert.equal((log[0][4].old_data_rel??[]).length,prior);
                assert.deepEqual(log[0][4].candidate_data_rel,[]);
                assert.deepEqual(log[1][4].stored_data_rel,[]);
                if(planned) {
                    const sent=element(out,table,d);
                    assert.deepEqual(sent.rows,[]);
                    assert.notEqual(sent.change_id,element(old,table,d)?.change_id);
                    assert.equal(pending(e,table,d).message_no$,JSON.parse(out).header.message_no);
                }
            }
            if(planned)assert.equal(element(out,docType,d).kind,'deletion');
            evidence(e,'Ordinary document deletion',{planned,d,posted,prior,journal,items:out&&JSON.parse(out).items.filter(x=>(x.ref??x.recorder)===d)});
        }
    });
}

const blank=ref=>'00000000-0000-0000-0000-00000000'+ref.slice(-4);
function typedInput(table,d,set) {
    const expr=set.map(r=>`jsonb_populate_record(NULL::${table},${json({
        recorder$:r['-14'],rn$:r['-12'],active$:r['-19'],period$:r['-13'],article$:r[1],value$:r[2],
        ...table===stock?{is_debit$:r['-11']}:{},
    })})`);
    return `pg_temp.typed_set(${lit(d)},ARRAY[${expr}])`;
}

function observe(table,planned,x,y) {
    const sums=table===stock?`SELECT article$,value$ FROM ${stock}$balance WHERE period$='3999-11-01'`:
        table===sales?`SELECT article$,value$ FROM ${sales}$turnover WHERE period$='2026-12-01'`:
            `SELECT article$,value$ FROM ${price}$slice_last`;
    return `SELECT jsonb_build_object(
        'rows',(SELECT jsonb_agg(jsonb_build_array(recorder$,rn$,article$,value$) ORDER BY recorder$<>${lit(x)},rn$) FROM ${table}),
        'aux',(SELECT jsonb_object_agg(article$,value$) FROM (${sums}) totals),
        'queue',${planned?`(SELECT jsonb_object_agg(recorder$,to_jsonb(q)) FROM ${table}$chngr q)`:"'{}'::jsonb"},
        'events',(SELECT coalesce(jsonb_agg(details||jsonb_build_object('event',operation) ORDER BY seq),'[]')
                  FROM fixture_events WHERE details->>'table'=${lit(table)} AND details->>'recorder' IN (${lit(x)},${lit(y)}))
        );`;
}

async function matrix(e,planned,handlers,table,x,y) {
    const view=observe(table,planned,x,y);
    const action=(input,typed)=>typed?typedInput(table,x,input):replace(table,x,input);
    const run=async c=>{
        const helpers=localWriters()+`
            CREATE FUNCTION pg_temp.typed_set(d uuid,v ${table}[]) RETURNS jsonb LANGUAGE plpgsql AS $typed$
            DECLARE res a_result:=(false,'{}',false)::a_result;
            BEGIN
                CALL a_call_save_register_set(pg_temp.lab_ctx(),res,d,v,'replace',NULL,false);
                IF res.failed THEN RAISE EXCEPTION 'typed refusal %',res.msg; END IF;
                RETURN to_jsonb(v);
            END $typed$;`;
        await c.query(helpers);
        const read=async()=>JSON.parse(await c.query(view));
        await c.query(`SELECT ${replace(table,y,rows(table,[y,y],20,'B'))};`);
        await c.query(`SELECT ${replace(table,x,rows(table,[x,x],10,'A'))};`);
        if(planned)e.export();
        let prior=await read();
        const inputs={own:[x,x],other:[y,y],blank:[blank(y),blank(y)],mixed:[x,y,blank(y)]};
        if(handlers)Object.assign(inputs,{setother:[x,x],setempty:[x,x]});
        const series=[];
        for(const typed of [false,true])for(const [kind,refs] of Object.entries(inputs)){
            const change=kind==='setother'?y:kind==='setempty'?blank(x):null;
            if(change)e.flag('before_write',{table,rewrite:'row_recorder',recorder:change});
            const set=rows(table,refs,80,'A');
            const result=JSON.parse(await c.query(`SELECT ${action(set,typed)};`));
            const next=await read();
            const journal=next.events.slice(prior.events.length);
            if(change)e.resetFlags();
            assert.deepEqual(result.map(r=>typed?[r.recorder$,r.rn$,r.value$]:[r['-14'],r['-12'],r['2']]),
                set.map(r=>[x,r['-12'],r['2']]));
            assert.deepEqual(next.rows,[...set.map(r=>[x,r['-12'],r['1'],r['2']]),[y,1,'B1',20],[y,2,'B2',22]]);
            for(const [, ,code,v] of next.rows)assert.equal(next.aux[code],v);
            assert.equal(next.aux.A3??0,set.length===3?84:0);
            assert.deepEqual(journal.map(r=>[r.event,r.recorder,r.load_mode]),handlers?
                [['before_write',x,false],['on_write',x,false]]:[]);
            if(handlers) {
                const [first,last]=journal;
                assert.deepEqual(first.original_keys.map(r=>r['-14']),refs);
                const before=first.snapshots.candidate_data_rel.toSorted((a,b)=>a.rn$-b.rn$);
                assert.deepEqual(before.map(r=>r.recorder$),change?[x,change]:refs);
                assert.deepEqual(last.snapshots.stored_data_rel.map(r=>r.recorder$),refs.map(()=>x));
            }
            assert.deepEqual(next.queue[y],prior.queue[y]);
            if(planned){
                assert.equal(Object.keys(next.queue).length,2);
                assert.equal(next.queue[x].message_no$,null);
                assert.notEqual(next.queue[x].change_id$,prior.queue[x].change_id$);
                assert(Number.isInteger(next.queue[y].message_no$));
            }
            series.push({typed,kind,refs,result,rows:next.rows,totals:next.aux,queue:next.queue,journal});
            prior=next;
        }
        const expectError=async (expr,reason) => {
            // psql exits on an expected error. Keep the observer alive.
            e.sql(helpers+`SELECT ${expr};`,{error:reason});
            assert.deepEqual(await read(),prior);
        };
        const collision=rows(table,[x,y],40,'A');
        collision[1]['-12']=1;
        const deny=rows(table,[y,y],55,'Q');
        // A duplicate appears only after both rows have been mapped to D1.
        for(const typed of [false,true]){
            await expectError(action(collision,typed),/Duplicate recorder and row number/);
            if(handlers){
                e.flag('before_write',{table,deny:true});
                await expectError(action(deny,typed),/Fixture refused change/);
                e.resetFlags();
            }
        }
        await expectError(replace(table,x,rows(table,[null],45,'Q')),/outside the requested scope/);
        const foreign=e.sql("SELECT ref$ FROM test_partner WHERE code$='BASE';");
        assert(foreign);
        await expectError(replace(table,x,rows(table,[foreign],45,'Q')),/domain|check constraint|type/i);
        await expectError(replace(table,x,deny,'append'),/outside the requested scope/);
        await expectError(replace(table,x,[{'-14':y,'-12':1}],'delete'),/outside the requested scope/);
        const actual=JSON.parse(await c.query(`SELECT ${replace(table,x,[],'read')};`));
        assert.deepEqual(actual.map(v=>[v['-14'],v['-12'],v['2']]),
            handlers?[[x,1,80],[x,2,82]]:[[x,1,80],[x,2,82],[x,3,84]]);
        assert.deepEqual(await read(),prior);
        evidence(e,'Ordinary replace by recorder',{planned,handlers,table,x,y,series});
    };
    await connected(e,run);
}

// D2 in the original row is a candidate value, never a second write scope.
async function checkLocks(e,x,y) {
    const write=(d,ref,v,tag)=>localWriters()+`SELECT ${replace(stock,d,rows(stock,[ref,ref],v,tag))};`;
    for(const end of ['COMMIT','ROLLBACK']){
        const before=records(e,stock,y);
        await connected(e,async(lead,pid)=>{
            await lead.query('BEGIN;');
            try {
                await lead.query(write(y,y,22,'B'));
                await connected(e,async(other,writer)=>{
                    const saved=JSON.parse(await other.query(write(x,y,60,'A')));
                    assert.deepEqual(saved.map(r=>r['-14']),[x,x]);
                    evidence(e,'Ordinary replace D1 while D2 held',{end,pid,writer,saved});
                });
            }finally{await lead.query(end+';');}
        });
        if(end==='ROLLBACK')assert.deepEqual(records(e,stock,y),before);
        await orderedSQL(e,'Ordinary replace D1 waits on D1',write(x,x,77,'A'),write(x,y,81,'A'),{end});
        assert.deepEqual(records(e,stock,x).map(r=>r.value$),[81,83]);
    }
}

export async function ordinaryReplace(t) {
    for(const handlers of [true,false])await runModels(t,handlers,async(e,planned)=>{
        const x=create(e,'D1'),y=create(e,'D2');
        for(const table of Object.keys(factories))await matrix(e,planned,handlers,table,x,y);
        if(handlers)await checkLocks(e,x,y);
    });
}
