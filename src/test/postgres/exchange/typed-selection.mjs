import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {selectLocal} from './registration.mjs';
import {pair,json} from './lab.mjs';
import {modelFrom,change,original,init,initSource} from './generation.mjs';
import {releasedSource} from './released.mjs';
import {evidence,queue,unchanged,noRight,grantRight,pick} from './checks.mjs';
import {lit} from './stand.mjs';
import {select} from './groups.mjs';

export async function integers(t) {
    const at=original.indexOf('export class test_full ');
    const source=original.slice(0,at)+change(change(original.slice(at),
        'declare org$: string','declare org$: number'),'org$: {role: attr_scalar, type: sys_string100,',
        'org$: {role: attr_scalar, type: sys_integer,');
    const model=await modelFrom(source);
    const right=await modelFrom(source,[[init,change(initSource,"'MAIN', 'SUB'","'SUB', 'MAIN'")]]);
    const old=releasedSource('src/sql/runtime/4300-exchange-plan.sql')
        .match(/CREATE FUNCTION a_exchange_queue_predicate\([\s\S]+?END\s*FROM pivots\s*\$\$;/)[0]
        .replace('FUNCTION a_exchange_queue_predicate','FUNCTION pg_temp.previous');
    await pair(t,a=>{
        a.run(`SELECT pg_temp.group_rows('test_full',(SELECT jsonb_agg(jsonb_build_object('1',i/2,
            '2',CASE WHEN i%2=0 THEN 'X' ELSE 'Y' END,'3',i)) FROM generate_series(0,511) i));
            ANALYZE test_full$chngr; ANALYZE a_exchange_key;`);
        const pc="(SELECT c FROM a_exchange_plan_content c WHERE c.plan_type_id=pg_temp.tid('exchange_nodes') AND c.target_type_id=pg_temp.tid('test_full'))";
        const part=json([{1:137}]),names="ARRAY['1','2']";
        const predicate=(parts,prior=false)=>a.run(`${old}
            SELECT ${prior?'pg_temp.previous':'a_exchange_queue_predicate'}(${pc},${parts},${names});`);
        const plan=clause=>JSON.parse(a.run(`PREPARE q(text,uuid,uuid,jsonb,text[]) AS
            WITH requested AS MATERIALIZED (SELECT v FROM jsonb_array_elements($4) v), matches AS (
                SELECT k.val FROM test_full$chngr q JOIN a_exchange_key k ON k.key_id=q.key_id$
                WHERE q.plan_type_id$=$1 AND q.node_ref$=$2 AND q.channel_id$ IS NOT DISTINCT FROM $3
                    AND (${clause}) AND EXISTS(SELECT FROM requested r WHERE k.val @> r.v)
                UNION SELECT v FROM requested WHERE v ?& $5)
            SELECT coalesce(jsonb_agg(val ORDER BY val),'[]') FROM matches;
            EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) EXECUTE q(pg_temp.tid('exchange_nodes'),${lit(a.address)},${lit(a.cycle)},${part},${names});`));
        // In the released function the aggregate evaluates format('%I',NULL)
        // before CASE can choose the unfiltered scan. No old plan exists.
        assert.throws(()=>predicate(part,true),/null values cannot be formatted as an SQL identifier/);
        const after=predicate(part);
        const observation={before:'22004',after,scanControl:plan('true'),current:plan(after)};
        evidence(a,'partial integer',observation);
        assert.match(after,/^q\."org\$"=\(\$4->0->>'1'\)::integer$/);
        assert.equal(predicate(json([{1:137,2:'X'}])),'true');
        assert.match(predicate(json([{2:"X' OR true --"}])),/^q\."key_code\$"=\(\$4->0->>'2'\)::/);
        const filters=(...parts)=>JSON.parse(a.export(select('test_full',...parts))).items.map(x=>x.filter);
        assert.deepEqual(filters({org$:137}).sort((x,y)=>x.key_code$.localeCompare(y.key_code$)),
            [{org$:137,key_code$:'X'},{org$:137,key_code$:'Y'}]);
        assert.deepEqual(filters({org$:137,key_code$:'X'}),[{org$:137,key_code$:'X'}]);
        assert.deepEqual(filters({key_code$:"X' OR true --"}),[]);
        assert.equal(filters({org$:137},{org$:159}).length,4);
    },{left:{model},right:{model:right}});
}

export async function dictionaries(t) {
    await pair(t,a=>{
        const one=a.write('test_partner',{'-2':'One'}),two=a.write('test_partner',{'-2':'Two'});
        const local=a.node('UNLINKED');
        a.grant('UNLINKED');
        a.write('test_partner',{'-1':one,'-2':'Local'});
        for(const filter of [null,[],pick('test_partner',one)]) {
            const rows=selectLocal(a,1,filter,local);
            assert.deepEqual(rows.map(r=>r.ref),[one]);
        }
        const both=pick('test_partner',one,two),parts=[pick('test_partner',one),pick('test_partner',two)];
        const stale=randomUUID(),current=a.dictionary();
        const same=()=>queue(a,'test_partner');
        for(const filter of [null,[],both,parts]) {
            const request=randomUUID(),cfg={filter,request};
            if(filter!==null)for(const dictionary of [null,stale]) {
                unchanged(a,'first filter needs dictionary',()=>a.export({...cfg,dictionary,error:/exchange_dictionary_changed/}));
            }
            const packet=a.export({...cfg,dictionary:filter===null?null:current});
            const {items,header}=JSON.parse(packet);
            assert.deepEqual(items.map(i=>i.ref).sort(),[one,two].sort());
            const retry=header.message_no;
            assert.equal(a.export(cfg),packet);
            assert.equal(a.export({request:null,retry}),packet);
            assert.equal(a.export({request,retry}),packet);
            if(filter===null)assert.equal(a.export({...cfg,dictionary:stale}),packet);
            else for(const dictionary of [null,stale])unchanged(a,'repeat filter needs exact dictionary',
                ()=>a.export({...cfg,dictionary,error:/exchange_export_mismatch/}));
            if(filter===both)assert.equal(a.export({...cfg,filter:pick('test_partner',two,one)}),packet);
            if(filter===parts)unchanged(a,'sequence of selections matters',()=>
                a.export({...cfg,filter:parts.toReversed(),error:/exchange_export_mismatch/}));
            noRight(a,'read');
            unchanged(a,'repeat checks current rights',()=>{
                a.export({...cfg,error:/exchange_access_denied/});
                a.export({request:null,retry,error:/exchange_access_denied/});
            });
            grantRight(a,'read');
            assert.equal(a.state().sent,retry);
            assert.equal(same().filter(r=>r.node_ref$===a.address).length,2);
        }
        evidence(a,'selection requests',{sent:a.state().sent,rows:same().length});
    });
}
