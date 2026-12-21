import assert from 'node:assert/strict';
import {expanded} from './number-model.mjs';
import {localTypes} from './controls.mjs';
import {json,lit,pairProbe} from './probe.mjs';

const prepare=`CREATE FUNCTION pg_temp.number_op(n text, attrs jsonb, opt jsonb, remove boolean)
    RETURNS jsonb LANGUAGE plpgsql AS $test$
    DECLARE
        input jsonb;
        id uuid;
        saved jsonb;
        versions integer;
    BEGIN
        SELECT jsonb_object_agg(f.field_id,kv.value),count(*) INTO input,versions
        FROM jsonb_each(attrs) kv JOIN a_type_field_map f
          ON f.field_name=kv.key||'$' AND f.owner_id=pg_temp.tid(n);
        IF versions<>(SELECT count(*) FROM jsonb_object_keys(attrs)) THEN
            RAISE EXCEPTION 'Invalid object fields % %',n,attrs;
        END IF;
        PERFORM set_config('probe.number_options',opt::text,true);
        IF remove THEN
            id:=(attrs->>'ref')::uuid;
            IF NOT pg_temp.delete_obj(n,id) THEN RAISE EXCEPTION 'Expected deletion'; END IF;
        ELSE
            id:=pg_temp.write_obj(n,coalesce(input,'{}'));
        END IF;
        EXECUTE format('SELECT to_jsonb(m) FROM %I m WHERE ref$=$1',n) INTO saved USING id;
        IF (saved IS NULL)<>remove THEN RAISE EXCEPTION 'Wrong object state'; END IF;
        RETURN jsonb_build_object('ref',id,'saved',saved,
           'before',(SELECT count(*) FROM fixture_events WHERE writer=pg_current_xact_id() AND operation='before_write'),
           'index',(SELECT to_jsonb(i) FROM a_object_number i WHERE object_ref=id));
    EXCEPTION WHEN OTHERS THEN
        RETURN jsonb_build_object('state',SQLSTATE,'message',SQLERRM);
    END $test$;`;
const types=['manual_item','test_partner',...expanded];
const projections=types.map(n=>`SELECT ref$,to_jsonb(x) AS obj,'${n}'::text AS t FROM ${n} x`).join(' UNION ALL ');
const auditSQL=`WITH objects AS (${projections}), numbered AS (
        SELECT ref$ object_ref,id type_id,numbering_series_id series_id,a_number_scope(numbering_scope,obj) scope_key,
            CASE WHEN jsonb_typeof(obj->'code$')='number' THEN nullif((obj->>'code$')::numeric,0) END AS code_num,
            CASE WHEN jsonb_typeof(obj->'code$')='string' THEN nullif(rtrim(obj->>'code$'),'') END COLLATE "C" AS code_text
        FROM objects JOIN a_type_map ON type_name=t AND t_typ='t' WHERE auto_numbering OR check_unique
    ), wanted AS (SELECT * FROM numbered WHERE code_num IS NOT NULL OR code_text IS NOT NULL),
    actual AS (SELECT object_ref,type_id,series_id,scope_key,code_num,code_text COLLATE "C" FROM a_object_number
        WHERE type_id IN (SELECT id FROM a_type_map WHERE type_name IN (${types.map(lit).join(',')})))
    SELECT jsonb_build_object('rows',(SELECT jsonb_agg(obj ORDER BY ref$) FROM objects),
        'index',(SELECT jsonb_agg(to_jsonb(x) ORDER BY object_ref) FROM actual x),
        'missing',(SELECT count(*) FROM (TABLE wanted EXCEPT TABLE actual) d),
        'extra',(SELECT count(*) FROM (TABLE actual EXCEPT TABLE wanted) d),
        'events',(SELECT count(*) FROM fixture_events WHERE operation='before_write'),
        'context',(SELECT count(*) FROM a_exchange_context));`;
export const op=(n,attrs,opt={},remove=false)=>`pg_temp.number_op(${lit(n)},${json(attrs)},${json(opt)},${remove})`;
export const update=(row,attrs)=>({ref:row.ref,version:row.saved.version$,...attrs});
export function ok(row,code) {
    assert(!row.state,JSON.stringify(row));
    if(row.saved){
        assert.equal(row.ref,row.saved.ref$);
        const value=row.saved.code$;
        const normalized=typeof value==='number'?value:value.trimEnd();
        if(code!==undefined)assert.equal(normalized,code);
        if(!normalized)assert.equal(row.index,null);
        else {
            assert.equal(row.index.object_ref,row.ref);
            assert.equal(row.index.code_num??row.index.code_text,normalized);
        }
    }else assert.equal(row.index,null);
    return row;
}
export function failure(row,why){
    assert.equal(row.state,'P0001',JSON.stringify(row));
    assert.match(row.message,why);
}
export async function driver(clients,out,label,observe){
    const [a,b,o]=clients;
    await localTypes(a,b,o);
    for(const c of [a,b])await c.query(prepare);
    const policy=JSON.parse(await o.query(`SELECT json_object_agg(type_name,json_build_array(
        auto_numbering,check_unique,numbering_scope,numbering_series_id,cardinality(before_write)))
        FROM a_type_map WHERE type_name IN (${types.map(lit).join(',')});`));
    out.add('number-policy',{label,policy});
    console.log(label,policy);
    assert.deepEqual(policy.test_partner.slice(0,3),[true,true,'whole_catalog']);
    assert.deepEqual(policy.manual_item.slice(0,3),[false,true,'whole_catalog']);
    for(const name of expanded){
        assert.deepEqual(policy[name].slice(0,2),[true,true]);
        assert.equal(policy[name][4],1);
    }
    assert.equal(policy.probe_left[3],policy.probe_right[3]);
    assert.equal(policy.probe_left[2],'month');
    assert.equal(policy.probe_parent[2],'within_parent');
    assert.equal(policy.probe_owner[2],'within_owner');
    async function audit(){
        const d=JSON.parse(await o.query(auditSQL));
        assert.deepEqual([d.missing,d.extra,d.context],[0,0,0],JSON.stringify(d));
        if(a.plans){
            d.queue=JSON.parse(await o.query(`SELECT coalesce(json_agg(ref$ ORDER BY ref$),'[]') FROM test_partner$chngr;`));
            assert.equal(await o.query('SELECT count(*) FROM manual_item$chngr;'),'0');
        }
        return d;
    }
    const one=async(expr,code)=>{
        const r=JSON.parse(await a.query('SELECT '+expr+';'));
        out.add('number-save',{label,expr,r});
        if(code instanceof RegExp)failure(r,code);else ok(r,code);
        return r;
    };
    async function duel(id,left,right,commitA,expected,opts={}){
        const before=await audit();
        const p=await pairProbe(clients,left,right,{commitA,commitB:true,
            rollbackB:text=>!!JSON.parse(text).state,...opts});
        const l=JSON.parse(p.A.value),r=JSON.parse(p.B.value);
        const after=await audit();
        out.add('number',{id,label,left,right,expected,before,after,...p});
        console.log(id,label,commitA,p.result,l.state||l.saved?.code$,r.state||r.saved?.code$,p.seen?.id);
        if(!observe && expected)assert.equal(p.result,expected);
        ok(l);
        const persisted=(row,commit)=>{
            const old=before.rows.find(x=>x.ref$===row.ref);
            const actual=after.rows.find(x=>x.ref$===row.ref);
            assert.deepEqual(actual,commit?row.saved??undefined:old);
        };
        persisted(l,commitA);
        if(!r.state)persisted(ok(r),p.B.commit);
        assert.equal(after.events,before.events+(commitA?l.before:0)+(p.B.commit?r.before:0));
        return [l,r,after,p];
    }
    return {one,duel,audit};
}
