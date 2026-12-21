import assert from 'node:assert/strict';
import {completeSourceIdentities$} from '../../../platform/configurator/source-authoring.ts';
import {ident,lit,dropTestSchema} from './stand.mjs';
import {bootstrap} from './publication.mjs';
import {Endpoint,modelFiles,pair} from './lab.mjs';
import {evidence,hash,unchanged,queue} from './checks.mjs';
import {original,change,modelFrom,md} from './generation.mjs';
import {entry,full} from './groups.mjs';
import {keyModel} from './ddl.mjs';
import {modify} from './boundary.mjs';

const primary=p=>p.exchange_plan_bindings[0];
function binding(p,table=full) {
    const target=p.types.find(t=>t.new_name===table);
    const key=primary(p).content.find(c=>c.target_type_id===target.id);
    return {target,key};
}

function actualLimits(e) {
    const facts=JSON.parse(e.sql(`SELECT jsonb_build_array(current_setting('max_identifier_length')::int,
        current_setting('max_index_keys')::int,current_setting('block_size')::int,
        getdatabaseencoding(),pg_encoding_max_length(pg_char_to_encoding(getdatabaseencoding())));`));
    assert.deepEqual(facts,[63,32,8192,'UTF8',4]);
    evidence(e,'T49 T63 actual server and encoding',{facts});
}

export function indexes(e,table,key,plans=1) {
    const q=key.chngr_table_name;
    const all=JSON.parse(e.sql(`SELECT jsonb_agg(key_columns) FROM a_exchange_plan_content
        WHERE target_table_name=${lit(table)} AND chngr_table_name=${lit(q)}
            AND queue_oid=${lit(q)}::regclass AND target_type_id=${lit(key.target_type_id)};`));
    assert.equal(all.length,plans);
    const [columns]=all;
    for (const c of all) assert.deepEqual(c,columns);
    assert.deepEqual(columns.map(c=>c.column),key.key_names);
    assert.deepEqual(columns.map(c=>Number(c.id)),key.key_ids);
    assert.deepEqual(columns.map(c=>c.position),columns.map((_c,i)=>i+1));
    const details=JSON.parse(e.sql(`SELECT jsonb_object_agg(c.relname,
            (SELECT jsonb_agg(a.attname ORDER BY n) FROM unnest(i.indkey) WITH ORDINALITY f(num,n)
              JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=f.num))
        FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
        WHERE i.indrelid=${lit(q)}::regclass AND indisvalid AND indisready AND indisunique
            AND indpred IS NULL AND indexprs IS NULL AND indnkeyatts=indnatts;`));
    const endpoint=['plan_type_id$','node_ref$'];
    assert.deepEqual(details,{
        ['a_exchange_number_'+key.target_type_id]:[...endpoint,'message_no$',...key.key_names],
        ['a_exchange_identity_'+key.target_type_id]:[...key.key_names,...endpoint]
    });
    return details;
}

function rejected(e,payload,name,pattern) {
    const before=e.sql("SELECT 'test_full'::regclass::oid,'test_full$chngr'::regclass::oid;");
    const out=unchanged(e,name,()=>e.publish(payload,{error:pattern}));
    assert.equal(out.stopped,'conf-save');
    assert.equal(e.sql("SELECT 'test_full'::regclass::oid,'test_full$chngr'::regclass::oid;"),before);
}

// Exercise physical names beyond the normal authoring convention. Feed the
// actual generator and install the resulting payload using conf-save.
function physical(e,names) {
    const p=e.model.payload(e.s.name);
    const mapping={types:{},fields:{}},keys=[];
    for (const [table,name] of names) {
        const {target,key}=binding(p,table);
        mapping.types[name]=table;
        if (table===full) {
            mapping.fields[name]={node_ref$:'org$'};
            target.attributes.find(f=>f.id===1).new_name='node_ref$';
        }
        target.new_name=name;
        for (const policy of p.rls_policies) policy.sql=policy.sql.replaceAll(table,name);
        keys.push(key);
    }
    for (const key of keys) Object.assign(key,e.model.storage('exchange_nodes',key,p.types));
    const cmd=p.configuration_saved[0];
    cmd.sql=change(cmd.sql,"'{}'::jsonb",lit(JSON.stringify(mapping))+'::jsonb');
    return {p,keys};
}

export async function queueNames(t) {
    await pair(t,async(a,b)=>{
        actualLimits(a);
        const prefix='test_'+'a'.repeat(52),names=[prefix,prefix+'x',prefix+'y'];
        const other='test_sort';
        const p=a.model.payload(a.s.name);
        const {target,key}=binding(p);
        const generate=()=>a.model.storage('exchange_nodes',key,p.types);
        p.types.push({new_name:'test_full$chngr'});
        assert.equal(generate().chngr_table_name,'a_exchange_q_'+target.id);
        p.types.push({new_name:'a_exchange_q_'+target.id});
        assert.throws(generate,/queue name collision/);
        p.types.splice(-2);
        target.new_name='t'.repeat(64);
        assert.throws(generate,/target name exceeds/);
        const bad=a.model.payload(a.s.name);
        binding(bad).target.attributes[0].new_name='n'.repeat(63)+'$';
        rejected(a,bad,'T49 oversized key field',/exchange_column_collision/);
        a.rows(full,[entry('First','X',1)]);
        const [originalChange]=queue(a,full);
        for (const [i,name] of names.slice(0,2).entries()) {
            const {p,keys:[one,two]}=physical(a,[[full,name],[other,names[2]]]);
            assert.equal(Buffer.byteLength(name),57+i);
            assert.equal(one.chngr_table_name,i?'a_exchange_q_'+one.target_type_id:name+'$chngr');
            assert.equal(two.chngr_table_name,'a_exchange_q_'+two.target_type_id);
            assert.notEqual(one.chngr_table_name,two.chngr_table_name);
            assert.deepEqual(one.key_names,['a_key_1','key_code$']);
            a.publish(p);
            const details=indexes(a,name,one);
            indexes(a,names[2],two);
            a.check(`EXISTS(SELECT FROM ${ident(one.chngr_table_name)} WHERE node_ref$=${lit(a.address)}
                AND a_key_1='First' AND change_id$=${lit(originalChange.change_id$)} AND key_code$='X')`);
            if (i) a.check(`to_regclass(${lit(prefix+'$chngr')}) IS NULL`);
            evidence(a,'T49 physical rename, common prefix and reserved field',{name,queue:one.chngr_table_name,details});
        }
        a.rows(names[1],[entry('Next','Y',2)]);
        const body=a.export();
        assert.deepEqual(JSON.parse(body).items.map(i=>[i.type,i.filter]),[
            [full,{org$:'First',key_code$:'X'}],[full,{org$:'Next',key_code$:'Y'}]]);
        assert.equal(b.import(body).applied,2);
        b.check(`(SELECT count(*)=2 AND sum(value$)=3 FROM test_full)`);
    });
}

function manyDimensions(count) {
    const start=original.indexOf('export class test_full ');
    const end=original.indexOf('export type Test_calendar =',start);
    const additional=Array.from({length:count-2},(_,i)=>'component_'+(i+3)+'$');
    const block=original.slice(start,end).replaceAll('type: sys_string100','type: sys_integer')
        .replaceAll(': string;',': number;')
        .replace('    declare value$:',()=>additional.map(n=>'    declare '+n+': number;\n').join('')+'    declare value$:')
        .replace('            value$: {',()=>additional.map(n=>`            ${n}: {role: attr_scalar, type: sys_integer, code$: 0, info_register_kind$: sys_info_register_field_kind.dimension$},\n`).join('')+'            value$: {');
    const draft=original.slice(0,start)+block+original.slice(end);
    return completeSourceIdentities$(new Map([[md,draft]])).get(md);
}

async function solo(t,model,task) {
    const s=bootstrap(t);
    try {await task(new Endpoint(t,s,model).init());} finally {dropTestSchema(t,s);}
}

const noQueue=source=>change(source,'{type$: test_full, auto_record$: sys_auto_change_record.allow$},','');

export async function components(t) {
    const model=await modelFrom(manyDimensions(29));
    const tooMany=manyDimensions(30);
    await assert.rejects(async()=>(await modelFrom(tooMany)).payload(),
        /exchange_nodes\.test_full: queue index allows at most 29 key fields/);
    const plain=await modelFrom(noQueue(tooMany));
    await solo(t,model,async e=>{
        actualLimits(e);
        const {key}=binding(e.model.payload());
        assert.equal(key.key_ids.length,29);
        const details=indexes(e,full,key);
        assert.deepEqual(Object.values(details).map(k=>k.length).sort(),[31,32]);
        const a=Object.fromEntries(key.key_ids.map((id,n)=>[id,n+1]));
        const b={...a,[key.key_ids.at(-1)]:-1};
        e.rows(full,[{...a,3:1},{...b,3:2}]);
        e.rows(full,[{...b,3:3}]);
        assert.equal(queue(e,full).length,2);
        e.sql('REINDEX TABLE test_full$chngr;');
        indexes(e,full,key);
        e.check(`(SELECT count(*)=2 AND sum(value$)=4 FROM test_full)`);
        const bad=plain.payload(e.s.name);
        const target=binding(bad).target;
        const ids=target.attributes.filter(f=>f.typ==='d').map(f=>f.id);
        assert.equal(ids.length,30);
        primary(bad).content.push({...key,key_ids:ids});
        rejected(e,bad,'T49 direct publication 30 fields with stale 29-column physical hint',/exchange_invalid_key: .*test_full.*limit 29/);
        indexes(e,full,key);
        evidence(e,'T49 exactly 29 components including last-column distinction',{details});
    });
}

// Deterministic distinct supplementary-plane characters with no repeating
// prefix. Every character takes four bytes in the UTF-8 cluster.
function wide(seed,n) {
    const words=Array.from({length:Math.ceil(n/16)},(_,i)=>hash(seed+'/'+i)).join('').match(/..../g);
    const text=String.fromCodePoint(...words.slice(0,n).map(s=>0x20000+Number.parseInt(s,16)));
    assert.equal(Buffer.byteLength(text),4*n);
    return text;
}

function reindex(e,key) {
    const q=ident(key.chngr_table_name);
    e.sql(`REINDEX TABLE ${q};`);
    indexes(e,full,key);
    const lengths=JSON.parse(e.sql(`SELECT jsonb_build_array(max(octet_length(org$)+octet_length(key_code$)),
        max(pg_column_size(org$)+pg_column_size(key_code$)),count(*),
        count(*) FILTER (WHERE pg_column_compression(org$) IS NULL),
        min(pg_column_size(org$::text||'')+pg_column_size(key_code$::text||'')),
        count(*) FILTER (WHERE pg_column_toast_chunk_id(org$) IS NOT NULL)) FROM ${q};`));
    // TOAST stores the longest field out-of-line without its varlena
    // header. Index tuples use the full, materialized values.
    assert.deepEqual(lengths,[2324,2328,12,12,2332,12]);
    return lengths;
}

export async function tupleWidth(t) {
    const allowed=keyModel(original,481),over=keyModel(original,482);
    await assert.rejects(async()=>(await modelFrom(over)).payload(),
        /exchange_nodes.test_full: queue index width 2408 exceeds 2400 bytes/);
    const control=await modelFrom(noQueue(over));
    const rows=n=>Array.from({length:12},(_,i)=>entry(wide(i+'org',n),wide(i+'code',100),i));
    await solo(t,control,async e=>{
        actualLimits(e);
        const data=rows(482);
        e.rows(full,data);
        e.rows(full,[{...data[0],3:99}]);
        e.sql('REINDEX TABLE test_full;');
        e.check(`(SELECT count(*)=12 AND sum(value$)=165 AND min(octet_length(org$)+octet_length(key_code$))=2328
            FROM test_full) AND EXISTS(SELECT FROM pg_index WHERE indrelid='test_full'::regclass
            AND indisvalid AND indisprimary AND indnkeyatts=2) AND to_regclass('test_full$chngr') IS NULL`);
        evidence(e,'T63 independent primary key alone accepts 2328 payload bytes',{rows:data.length});
    });
    const model=await modelFrom(allowed);
    const sub=await modelFrom(allowed,modelFiles({side:'SUB',alternate:false}));
    await pair(t,async(a,b)=>{
        const p=model.payload(a.s.name);
        const {key}=binding(p);
        assert.deepEqual(key.index_bytes,[2400,2392]);
        const estimated=JSON.parse(a.value(`(WITH types AS (
            SELECT jsonb_object_agg(t->>'id',t) AS all_types FROM jsonb_array_elements(
                ${lit(JSON.stringify(p.types))}::jsonb) t), total AS (
            SELECT sum(a_exchange_width(all_types,f->>'new_type')) AS bytes FROM types
              CROSS JOIN LATERAL jsonb_array_elements(all_types->${lit(key.target_type_id)}->'attributes') f
              WHERE f->>'typ'='d')
            SELECT jsonb_build_array(bytes+64,bytes+56) FROM total)`));
        assert.deepEqual(estimated,key.index_bytes);
        const data=rows(481);
        a.rows(full,data);
        const unnumbered=reindex(a,key);
        const packet=a.export();
        const numbered=reindex(a,key);
        assert.equal(JSON.parse(packet).items.length,12);
        unchanged(b,'T63 filter and payload exceed the field domain by one character',()=>{
            const bad=modify(packet,(_m,_h,i)=>i.rows[0].org$=i.filter.org$+=wide('extra',1));
            b.import(bad,{error:/exchange_string_length/});
        });
        assert.equal(b.import(packet).applied,12);
        assert.equal(a.import(b.export()).removed,12);
        a.rows(full,data.map(r=>({...r,3:r[3]+2})));
        reindex(a,key);
        const update=a.export();
        reindex(a,key);
        assert.equal(b.import(update).applied,12);
        for (const e of [a,b]) {
            e.check(`(SELECT count(*)=12 AND sum(value$)=90 AND
                min(octet_length(org$)+octet_length(key_code$))=2324 FROM test_full)`);
            const result=JSON.parse(e.sql(`SELECT jsonb_agg(jsonb_build_array(org$,key_code$,value$)
                ORDER BY value$) FROM test_full;`));
            assert.deepEqual(result,data.map(r=>[r[1],r[2],r[3]+2]));
        }
        const bad=control.payload(a.s.name);
        primary(bad).content.push(key);
        rejected(a,bad,'T63 direct publication rejects understated size before shadow DDL',
            /exchange_index_width: plan .* type test_full, bytes 2408\/2400 limit 2400/);
        assert.equal(a.export({request:null,retry:2}),update);
        reindex(a,key);
        evidence(a,'T63 both bounds, physical key lengths, rows and uncompressed counts',
            {estimated,unnumbered,numbered,packetBytes:Buffer.byteLength(packet),updated:hash(update)});
    },{left:{model},right:{model:sub}});
}

// The journal is installed by the bootstrap, deliberately absent from the
// authoring DDL. Also try a forged application flag and an innocuous alias.
export async function restrictedContent(t) {
    const model=await modelFrom(original);
    await solo(t,model,async e=>{
        const base=model.payload(e.s.name);
        const current=binding(base,'test_partner');
        e.write('test_partner',{'-2':'Pending','-3':'Keep'});
        for (const name of ['md_dynamic_view','a_event_log','renamed_journal','test_calendar$slice_first',
            'test_sales$turnover','app_site','payment_kind','other_nodes','test_line','absent_manifest']) {
            const p=structuredClone(base);
            let id=p.types.find(t=>t.new_name===name)?.id;
            if (name==='a_event_log'||name==='renamed_journal') {
                id='1f830';
                assert(!p.types.some(t=>t.id===id));
                p.types.push({id,new_name:name,t_typ:'t',typ:'md_catalog',attributes:[],
                    sites:current.target.sites,predefined_values:[],new_checks:[],
                    before_write:[],on_write:[],before_delete:[],on_delete:[]});
            }
            if (name==='absent_manifest') {
                id=current.target.id;
                p.exchange_application_types=p.exchange_application_types.filter(k=>k!==id);
            } else {
                assert(id);
                if (!p.exchange_application_types.includes(id)) p.exchange_application_types.push(id);
                primary(p).content.push({...current.key,target_type_id:id});
            }
            rejected(e,p,'T02 T33 direct content '+name,/exchange_invalid_content/);
        }
        for (const name of ['sent_no$','received_no$','exchange_date$','version$','code$','ref$']) {
            const p=structuredClone(base);
            const plan=p.types.find(t=>t.new_name==='exchange_nodes');
            plan.attributes=plan.attributes.filter(f=>f.new_name!==name);
            rejected(e,p,'T02 missing node field '+name,/exchange_invalid_node_fields/);
        }
        for (const alias of ['a_event_log','md_dynamic_view','sys_event_log_entry']) {
            const p=structuredClone(base);
            const cmd=p.configuration_saved[0];
            cmd.sql=change(cmd.sql,"'{}'::jsonb",lit(JSON.stringify({types:{test_partner:alias}}))+'::jsonb');
            const out=unchanged(e,'T33 rejected reserved wire name '+alias,
                ()=>e.publish(p,{error:/exchange_invalid_type_map/}));
            assert.equal(out.stopped,'finalize');
        }
        assert.equal(queue(e,'test_partner').length,1);
    });
}
