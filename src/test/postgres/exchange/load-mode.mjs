import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {lit} from './stand.mjs';
import {json,lab,pair} from './lab.mjs';
import {directRecorder} from './set-write.mjs';
import {controlModel,standalone} from './locks/controls.mjs';
import {events,evidence,fields,convert,queue} from './checks.mjs';
import {balance,movement,salesRow,docFields,records,prices} from './sets.mjs';

function references(e) {
    const types=JSON.parse(e.sql(`SELECT jsonb_object_agg(type_name,right(id,4))
        FROM a_type_map WHERE t_typ='t' AND type_name IN ('test_document','test_folder','test_partner');`));
    const id=type=>randomUUID().slice(0,-4)+types[type];
    return {types,child:id('test_folder'),parent:id('test_folder'),doc:id('test_document'),
        owner:e.sql("SELECT ref$ FROM test_partner WHERE code$='BASE';")};
}

export function localWriters() {
    return lab+`CREATE OR REPLACE FUNCTION pg_temp.tid(n text) RETURNS text LANGUAGE sql STABLE AS $$
        SELECT id FROM a_type_map WHERE type_name=n AND t_typ='t'
    $$;\n`;
}

function writeSQL(ids,typed) {
    const {doc,child,parent,owner}=ids;
    const code=typed?'T':'J';
    if(!typed) return `
        PERFORM pg_temp.write_obj('test_folder',${json(fields(code,code,child,{'-6':parent,'-7':false,'-8':owner}))},true);
        PERFORM pg_temp.movements('test_movements',d,${json([movement(doc,21)])},'replace',true);
        PERFORM pg_temp.movements('test_stock',d,${json([balance(doc,22)])},'replace',true);
        PERFORM pg_temp.movements('test_sales',d,${json([salesRow(doc,23)])},'replace',true);`;
    return `
        item:=jsonb_populate_record(NULL::test_folder,${json({ref$:child,code$:code,description$:code,
            is_deleted$:false,is_group$:false,parent$:parent,owner$:owner,item_note$:'typed',item_lines$:[],
            other$:'00000000-0000-0000-0000-00000000'+ids.types.test_folder,item_partner$:owner})});
        CALL a_call_save_obj(ctx,res,item,NULL,true);
        IF res.failed OR item.ref$ IS DISTINCT FROM ${lit(child)}::uuid THEN RAISE EXCEPTION 'Typed object %',res.msg; END IF;
        info:=ARRAY[jsonb_populate_record(NULL::test_movements,${json({recorder$:doc,active$:true,rn$:1,key$:doc,value$:21})})];
        stock:=ARRAY[jsonb_populate_record(NULL::test_stock,${json({recorder$:doc,active$:true,rn$:1,period$:'2026-12-19',article$:'X',is_debit$:true,value$:22})})];
        sales:=ARRAY[jsonb_populate_record(NULL::test_sales,${json({recorder$:doc,active$:true,rn$:1,period$:'2026-12-19',article$:'X',value$:23})})];
        CALL a_call_save_register_set(ctx,res,d,info,'replace',NULL,true);
        CALL a_call_save_register_set(ctx,res,d,stock,'replace',NULL,true);
        CALL a_call_save_register_set(ctx,res,d,sales,'replace',NULL,true);
        IF res.failed OR info[1].value$<>21 OR stock[1].value$<>22 OR sales[1].value$<>23 THEN
            RAISE EXCEPTION 'Typed set %',res.msg;
        END IF;`;
}

function writeLoad(e,ids,typed) {
    const pid=e.sql(localWriters()+`BEGIN;
        DO $load$ DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result;
            d uuid:=${lit(ids.doc)}; item test_folder; info test_movements[]; stock test_stock[]; sales test_sales[];
        BEGIN
            ${writeSQL(ids,typed)}
        END $load$;
        SELECT pg_backend_pid();
        COMMIT;`);
    assert.match(pid,/^\d+$/);
    return Number(pid);
}

// Read only the committed recipients of the write. A generated parent or
// recorder UUID is never used to fetch or wait for a corresponding object.
function stored(e,refs,writer,scenario,sender=null) {
    const {child,parent,doc}=refs;
    const tables=['test_folder','test_movements','test_stock','test_sales'];
    const {pid,...rows}=JSON.parse(e.sql(`SELECT jsonb_build_object('pid',pg_backend_pid(),
        'child',(SELECT jsonb_build_array(ref$,parent$) FROM test_folder WHERE ref$=${lit(child)}),
        ${tables.slice(1).map(n=>`'${n}',(SELECT jsonb_build_array(recorder$,value$,active$,rn$) FROM ${n} WHERE recorder$=${lit(doc)})`).join(',')});`));
    assert.notEqual(pid,writer);
    assert.deepEqual(rows,{child:[child,parent],test_movements:[doc,21,true,1],
        test_stock:[doc,22,true,1],test_sales:[doc,23,true,1]});
    const history={};
    for(const n of tables) {
        const steps=events(e,n,n==='test_folder'?child:doc);
        history[n]=steps.map(s=>[s.event,s.load_mode,s.initial?.sender??null]);
        assert.deepEqual(history[n],[['before_write',true,sender],['on_write',true,sender]]);
    }
    evidence(e,scenario,{writer,reader:pid,rows,history});
}

// With real recorders, isolate the test of a matching dimension key from
// the independent test of a missing recorder. Use no exchange adapter.
function recorderKeys(e,planned) {
    const submit=(expr,error)=>e.sql(localWriters()+'SELECT '+expr+';',error?{error}:undefined);
    const [x,y]=['X','Y'].map(code=>submit(`pg_temp.write_obj('test_document',${json(docFields(code))})`));
    const put=(type,owner,rows,loading,mode='replace',error)=>submit(
        `pg_temp.movements(${lit(type)},${lit(owner)},${json(rows)},${lit(mode)},${loading})`,error);
    const collision=/Record with these key fields exists/;
    const noAppend=/This action cannot be performed during data loading/;
    const mov=number=>movement(x,number,x,number);
    for (const [name,rows] of [
        ['test_movements',[mov(1)]],['test_stock',[balance(x,22)]],['test_sales',[salesRow(x,23)]]
    ]) {
        e.flag('before_write',{table:name,deny:true});
        put(name,x,rows,true,'append',/Fixture refused change/);
        e.resetFlags();
        put(name,x,rows,true,'append',noAppend);
        put(name,x,[],true,'append',noAppend);
        assert.deepEqual(records(e,name,x),[]);
        assert.deepEqual(events(e,name,x),[]);
    }
    const result={};
    for(const [name,make] of [
        ['test_movements',(d,v,n=1)=>movement(d,v,x,n)],
        ['test_prices',(d,v,n=1)=>prices(d,v,22,n,'Z')]
    ]) {
        put(name,y,[make(y,10)],false);
        put(name,x,[make(x,11)],false,'replace',collision);
        for(const mode of [true,false])put(name,x,[make(x,11),make(x,13,2)],mode,'replace',collision);
        assert.deepEqual(records(e,name,x),[]);
        put(name,x,[make(x,11)],true);
        const saved=owner=>records(e,name,owner).map(r=>[r.recorder$,r.rn$,r.value$]);
        assert.deepEqual([saved(x),saved(y)],[[[x,1,11]],[[y,1,10]]]);
        const history=events(e,name,x).map(r=>[r.event,r.load_mode]);
        assert.deepEqual(history,[['before_write',true],['on_write',true]]);
        result[name]={x:saved(x),y:saved(y),history};
        put(name,x,[make(x,12)],false,'replace',collision);
        put(name,y,[],true);
        put(name,x,[make(x,13)],false);
        assert.deepEqual([saved(x),saved(y)],[[[x,1,13]],[]]);
    }
    put('test_movements',y,[movement(y,17,y)],false,'append');
    assert.deepEqual(records(e,'test_movements',y).map(r=>r.value$),[17]);
    evidence(e,`recorder keys ${planned?'with plans':'without plans'}`,{x,y,result});
}

// A load handler may write through the ordinary register API even
// without a plan or an exchange context. Refusing the outer write must
// roll back the inner change and its projections as well.
function directNested(e,planned) {
    const submit=(expr,error)=>e.sql(localWriters()+'SELECT '+expr+';',error?{error}:undefined);
    const log=[];
    for(const stage of ['before_write','on_write']) {
        const code=stage==='before_write'?'BE':'ON';
        const d=submit(`pg_temp.write_obj('test_document',${json(docFields(code))})`);
        for(const [table,make] of [['test_rates',(_d,v,c)=>({1:c,2:'R',3:v})],
            ['test_prices',salesRow],['test_stock',balance],['test_sales',salesRow]]) {
            const independent=table==='test_rates';
            const condition=independent?`org$=${lit(code)}`:`recorder$=${lit(d)}`;
            const saved=()=>e.sql(`SELECT value$ FROM ${table} WHERE ${condition};`);
            const group=v=>[make(d,v,code)];
            const outer=independent?`pg_temp.group_rows('test_rates',${json(group(11))},'write',true)`:
                `pg_temp.movements(${lit(table)},${lit(d)},${json(group(11))},'replace',true)`;
            const flags={table,load:true,nested:[{action:independent?'group':'set',table,rows:group(30)}]};
            const history=()=>events(e,table,independent?null:d).map(r=>[r.event,r.load_mode]);
            const prior=history();
            e.flag(stage,{...flags,deny:true});
            submit(outer,/Fixture refused change/);
            assert.equal(saved(),'');
            assert.deepEqual(history(),prior);
            e.flag(stage,flags);
            submit(outer);
            e.resetFlags();
            const expected=stage==='before_write'?11:30;
            assert.equal(Number(saved()),expected);
            const calls=history().slice(prior.length);
            assert.deepEqual(calls,stage==='before_write'?[
                ['before_write',false],['on_write',false],['before_write',true],['on_write',true]
            ]:[
                ['before_write',true],['before_write',false],['on_write',false],['on_write',true]
            ]);
            if(!independent) {
                const part=table==='test_prices'?'slice_last':table==='test_stock'?'balance':'turnover';
                const end=part==='balance'?" AND period$='3999-11-01'":'';
                const sum=e.sql(`SELECT sum(value$) FROM ${table}$${part} WHERE article$=${lit(code)}${end};`);
                assert.equal(Number(sum),expected);
            }
            log.push({table,stage,d,flags,calls,stored:saved()});
        }
    }
    evidence(e,`Direct load, nested writes ${planned?'with plans':'without plans'}`,log);
}

async function direct(t,planned) {
    await standalone(t,await controlModel(planned),planned,e=>{
        e.check(`(SELECT count(*)=${planned?2:0} FROM a_type_map WHERE typ='md_exchange_plan' AND t_typ='t')
            AND NOT EXISTS(SELECT FROM a_exchange_peer) AND NOT EXISTS(SELECT FROM a_exchange_packet)
            AND NOT EXISTS(SELECT FROM test_document) AND NOT EXISTS(SELECT FROM test_folder)`);
        const ids=references(e);
        const negative=(expr,error)=>e.sql(localWriters()+'SELECT '+expr+';',{error});
        negative(`pg_temp.write_obj('test_folder',${json(fields('N','N',undefined,{'-6':ids.parent,'-8':ids.owner}))})`,/parent must be an existing/);
        negative(`pg_temp.movements('test_stock',${lit(ids.doc)},${json([balance(ids.doc,7)])})`,/recorder was deleted or does not exist/);
        for(const [doc,reason] of [['00000000-0000-0000-0000-00000000'+ids.types.test_document,/nonempty document/],
            [ids.owner,/published document type/]]) {
            negative(`pg_temp.movements('test_sales',${lit(doc)},${json([salesRow(doc,7)])},'replace',true)`,reason);
        }
        // The typed catalog attributes exist on just one kind of object.
        // This must fail on a direct load even without a file or plan.
        for(const [group,key] of [[true,1],[false,2]]) {
            const invalid=fields('NA','NA',ids.child,{'-7':group,'-8':ids.owner,[key]:'wrong'});
            negative(`pg_temp.write_obj('test_folder',${json(invalid)},true)`,/is unavailable for this kind/);
        }
        e.sql(localWriters()+`DO $kind$ DECLARE item test_folder; res a_result:=(false,'{}',false)::a_result;
            BEGIN
                item:=jsonb_populate_record(NULL::test_folder,${json({ref$:ids.child,code$:'NA',description$:'NA',
                    is_deleted$:false,is_group$:false,owner$:ids.owner,item_note$:'I',item_lines$:[],
                    parent$:'00000000-0000-0000-0000-00000000'+ids.types.test_folder,
                    other$:'00000000-0000-0000-0000-00000000'+ids.types.test_folder,
                    item_partner$:ids.owner,folder_note$:'wrong'})});
                CALL a_call_save_obj(pg_temp.lab_ctx(),res,item,NULL,true);
                ASSERT res.failed AND res.msg::text LIKE '%folder_note$ is unavailable%',res.msg::text;
            END $kind$;`);
        e.check('NOT EXISTS(SELECT FROM test_folder)');
        for(const table of ['test_folder','test_stock']) {
            e.sql("INSERT INTO fixture_flags VALUES('before_write',"+json({table,deny:true})+");");
            negative(table==='test_folder'?`pg_temp.write_obj('test_folder',${json(fields('V','V',ids.child,{'-6':ids.parent,'-8':ids.owner}))},true)`:
                `pg_temp.movements('test_stock',${lit(ids.doc)},${json([balance(ids.doc,8)])},'replace',true)`,/Fixture refused change/);
            e.sql("DELETE FROM fixture_flags WHERE key='before_write';");
        }
        for (const typed of [false,true]) {
            const input=references(e);
            const pid=writeLoad(e,input,typed);
            stored(e,input,pid,`trusted load ${planned?'with plans':'no plans'} ${typed?'typed':'JSON'}`);
        }
        recorderKeys(e,planned);
        directNested(e,planned);
        directRecorder(e,planned,localWriters());
    });
}

export async function loadWithoutPlans(t) {
    await direct(t,false);
    const withoutHandlers=await controlModel(false,false,false,{transform:src=>{
        const pattern=/, test_prices, test_stock, test_sales\], sites\$:/g;
        assert.equal(src.match(pattern)?.length,2);
        return src.replace(pattern,'], sites$:');
    }});
    await standalone(t,withoutHandlers,false,e=>directRecorder(e,false,localWriters(),false));
}

export async function loadWithPlans(t) {
    await direct(t,true);
}

export async function loadMessages(t) {
    for(const movementsOnly of [true,false]) {
        const options=side=>({numbers:'next',side,movementsOnly});
        await pair(t,(a,b)=>{
            for(const e of [a,b]) {
                e.check(`(SELECT count(*)=${movementsOnly?0:1} FROM a_exchange_plan_content
                    WHERE target_table_name='test_document')`);
            }
            const ids=references(a);
            const other={child:convert(b,'test_folder',ids.child),parent:convert(b,'test_folder',ids.parent),
                doc:convert(b,'test_document',ids.doc)};
            for(const key of ['child','parent','doc']) {
                assert.notEqual(ids[key],other[key]);
                assert.equal(other[key].slice(0,-4),ids[key].slice(0,-4));
            }
            const label='next load '+(movementsOnly?'without recorder in plan':'with recorder in plan');
            stored(a,ids,writeLoad(a,ids,false),label+' source');
            const body=a.export(),m=JSON.parse(body);
            assert.equal(m.header.message_no,1);
            assert.deepEqual(m.items.map(x=>x.type).sort(),['test_folder','test_movements','test_sales','test_stock']);
            assert.equal(m.items.find(x=>x.type==='test_folder').data.parent$,ids.parent);
            for(const i of m.items.filter(x=>x.kind==='recorder_register_set')) assert.equal(i.recorder,ids.doc);
            const {pid,result}=JSON.parse(b.value(`jsonb_build_object('pid',pg_backend_pid(),
                'result',pg_temp.import_message(${b.p},${lit(body)},'next'))`));
            assert.equal(result.applied,4);
            assert.equal(b.state().received,1);
            const ack=b.export();
            assert.deepEqual(JSON.parse(ack).items,[]);
            assert.equal(a.import(ack).removed,4);
            for(const target of m.items.map(i=>i.type)) assert.deepEqual(queue(a,target),[]);
            evidence(b,label+' message',{m,result,ack:JSON.parse(ack).header});
            stored(b,other,pid,label+' stored',b.address);
        },{left:options('MAIN'),right:options('SUB')});
    }
}
