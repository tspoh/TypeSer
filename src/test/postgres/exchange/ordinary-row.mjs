import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {json,modelDirectory,pair} from './lab.mjs';
import {materialize} from './materialize.mjs';
import {convert,events,evidence,fields,hash,manual,partner,queue,unchanged} from './checks.mjs';
import {entry,party,sample,wire} from './wire.mjs';
import {lit} from './stand.mjs';

const simple='manual_item';

async function withoutSubscribers(){
    const path=modelDirectory+'/md.tsx';
    const initial=readFileSync(path,'utf8').replaceAll('\r\n','\n');
    const source=initial.replace(/(sys_trigger_type\.(?:before_write|on_write)\$, event_source\$: \[)test_partner, manual_item, test_document, test_folder, test_wire, /g,
        '$1test_partner, test_document, test_folder, ');
    assert.notEqual(initial,source);
    return materialize(modelDirectory,{files:new Map([[path,source]])});
}

// Exercise two physical row types, then the normal subscriber pipeline
// and another save of both types in the same PostgreSQL session.
export async function ordinaryRow(t){
    await pair(t,async(a,b)=>{
        const x=partner(a,'Subject');
        const value=sample(a,x);
        const create=fields('Own','First');
        const saved=JSON.parse(a.run(`
            CREATE FUNCTION pg_temp.save_returning(tab text, fields jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
            DECLARE res a_result:=(false,'{}',false)::a_result; reply jsonb;
            BEGIN
                CALL a_call_json_save_obj(pg_temp.lab_ctx(),res,pg_temp.tid(tab),fields,reply);
                IF res.failed OR reply->>'-1' IS NULL THEN RAISE EXCEPTION 'save % failed %',tab,res.msg; END IF;
                RETURN reply;
            END $$;
            DO $$
            BEGIN
                ASSERT (SELECT count(*)=2 FROM a_type_map WHERE type_name IN ('test_wire','manual_item')
                    AND cardinality(before_write)=0 AND cardinality(on_write)=0);
                ASSERT (SELECT count(*)=2 FROM a_type_map WHERE type_name IN ('test_partner','exchange_nodes')
                    AND cardinality(before_write)+cardinality(on_write)>0);
                ASSERT to_regclass('pg_temp.a_write_slots') IS NULL;
                ASSERT (SELECT count(*)=9 AND bool_and(NOT has_function_privilege('r1_runtime',oid,'execute'))
                    FROM pg_proc WHERE pronamespace=current_schema()::regnamespace
                    AND (proname IN ('a_save_object_row','a_call_json_save_obj','a_write_object_candidate',
                        'a_json_object_version_error','a_exchange_find_by_code','a_exchange_next_version',
                        'a_exchange_check_read_mode','a_exchange_queue_predicate')
                      OR proname='a_number_candidate' AND pronargs=4));
            END $$;
            BEGIN;
            SELECT pg_temp.save_returning('manual_item',${json(create)})::text AS item,
                   pg_temp.save_returning('test_wire',${json(value)})::text AS original \\gset
            SELECT pg_temp.save_returning('test_partner','{"-3":"Hooked","-2":"Hooked"}')::text AS normal \\gset
            SELECT jsonb_build_array(:'item'::jsonb,:'original'::jsonb,:'normal'::jsonb,
                pg_temp.save_returning('test_wire',:'original'::jsonb || '{"-2":"New"}'),
                pg_temp.save_returning('manual_item',:'item'::jsonb || '{"-2":"Edited","-3":"Changed"}'));
            DO $$ BEGIN
                ASSERT NOT EXISTS(SELECT FROM pg_class WHERE relnamespace=pg_my_temp_schema()
                    AND (relname='a_write_slots' OR relname LIKE 'a_write_data_%'));
            END $$;
            COMMIT;`));
        const [one,two,normal,edit,change]=saved;
        const y=one[-1],z=two[-1];
        assert.deepEqual(edit,{...two,'-2':'New','-16':two[-16]+1});
        assert.deepEqual(change,{...one,'-2':'Edited','-3':'Changed','-16':one[-16]+1});
        const stored=entry(a,wire,z);
        assert.equal(stored.description$,'New');
        assert.equal(stored.version$,edit[-16]);
        assert.equal(stored.partner$,x);
        assert.equal(stored.lines$.length,2);
        assert.equal(stored.lines$[0].price$,23.4);
        assert.equal(events(a,party,normal[-1]).length,2);
        assert.deepEqual(events(a,wire,z),[]);
        assert.deepEqual(events(a,simple,y),[]);
        assert.deepEqual(queue(a,simple),[]);
        assert.equal(queue(a,wire).length,1);
        a.check(`EXISTS(SELECT FROM a_object_number WHERE object_ref=${lit(y)} AND code_text='Changed')`);
        unchanged(a,'ordinary row versions, type checks and unique codes',()=>{
            const refuse=(v,reason)=>a.refuse(`pg_temp.write_obj('manual_item',${json(v)})`,reason);
            refuse(one,/changed by another session/);
            refuse(fields('Changed'),/Object code is already in use/);
            refuse({...create,'-16':1},/New object version must be 0/);
            refuse({...create,'-16':-1},/non-negative|violates check constraint/);
            refuse({...change,'-1':z},/type does not match/);
            // Preserve this adapter's existing explicit domain cast.
            const length=a.run(`BEGIN; SELECT pg_temp.write_obj('manual_item',${json({...change,'-3':'T'.repeat(101)})}) AS ref \\gset
                SELECT length(code$) FROM manual_item WHERE ref$=:'ref'; ROLLBACK;`);
            assert.equal(length,'100');
        });
        a.flag('on_write',{table:party,nested:[
            {action:'save',table:simple,fields:fields('Own','Nested')},
            {action:'save',table:wire,fields:{...edit,'-2':'Nested'}}
        ]});
        partner(a,'Container');
        assert.equal(entry(a,wire,z).description$,'Nested');
        a.check("EXISTS(SELECT FROM manual_item WHERE code$='Own' AND description$='Nested')");
        a.resetFlags();
        manual(a,{table:simple,keys:[{ref:y}]});
        const file=a.export();
        assert.equal(b.import(file).applied,5);
        const remote=entry(b,wire,convert(b,wire,z));
        assert.equal(remote.description$,'Nested');
        assert.equal(remote.lines$[0].price$,23.4);
        assert.equal(entry(b,simple,convert(b,simple,y)).code$,'Changed');
        assert.equal(a.import(b.export()).removed,5);
        assert.deepEqual(queue(a,wire),[]);
        evidence(a,'ordinary row and subscribed row in one session',{versions:saved.map(r=>r[-16]),stored,sha:hash(file)});
    },{left:{model:await withoutSubscribers()}});
}
