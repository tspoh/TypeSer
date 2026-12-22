import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {completeSourceIdentities$} from '../../../platform/configurator/source-authoring.ts';
import {original,change,md,modelFrom} from './generation.mjs';
import {pair,json,modelFiles,modelDirectory,lab} from './lab.mjs';
import {materialize} from './materialize.mjs';
import {lit} from './stand.mjs';
import {orderedSQL} from './races.mjs';
import {unchanged,createUser,evidence} from './checks.mjs';

const child=(owner,code,ref)=>({'-3':code,'-2':code,'-8':owner,'-7':false,...ref?{'-1':ref}:{}});
const store=data=>`pg_temp.write_obj('test_folder',${json(data)})`;
const erase=ref=>`pg_temp.delete_obj('exchange_nodes',${lit(ref)})`;
export function ownedModel(union=false) {
    const source=change(change(original,'owner$: Ref<test_partner>',
        union?'owner$: Ref<test_partner | exchange_nodes>':'owner$: Ref<exchange_nodes>'),
    'owner$: {role: attr_standard, type: test_partner}',`owner$: {role: attr_standard, type: ${union?'test_ref':'exchange_nodes'}}`);
    return modelFrom(source);
}

export async function nodeOwners(t) {
    for(const union of [false,true]) {
        const model=await ownedModel(union);
        await pair(t,async a=>{
            const e=a.node('OWNER'),next=a.node('NEXT');
            const first=a.write('test_folder',child(e,'A'));
            const owns=(id,ref)=>a.check(`EXISTS(SELECT FROM test_folder WHERE ref$=${lit(id)} AND owner$=${lit(ref)})`);
            owns(first,e);
            a.check(`EXISTS(SELECT FROM a_owner_membership WHERE owner=${lit(e)})
                AND EXISTS(SELECT FROM a_find_references(${lit(e)}::uuid) h WHERE to_jsonb(h)::text LIKE '%${first}%')`);
            a.write('test_folder',child(next,'A',first));
            a.remove(a.plan,e);
            owns(first,next);
            const missing=randomUUID().slice(0,-4)+e.slice(-4);
            unchanged(a,'absent node owner',()=>a.refuse(store(child(missing,'B')),/Owner object does not exist/));
            const detached=a.write('test_folder',child(missing,'B'),true);
            owns(detached,missing);
            a.run(`BEGIN;SELECT ${erase(next)};ROLLBACK;`);
            owns(first,next);
            a.remove(a.plan,next);
            a.check(`NOT EXISTS(SELECT FROM test_folder WHERE ref$=${lit(first)})`);
            const protectedChild=a.write('test_folder',child(a.self,'M'));
            unchanged(a,'self protects children',()=>a.refuse(erase(a.self),/exchange_|deletion refused/i));
            owns(protectedChild,a.self);
            if(union) {
                const ordinary=a.write('test_partner',{'-2':'Catalog'});
                const id=a.write('test_folder',child(ordinary,'P'));
                owns(id,ordinary);
                a.remove('test_partner',ordinary);
                a.check(`NOT EXISTS(SELECT FROM test_folder WHERE ref$=${lit(id)})`);
            }
            for(const write of [true,false])for(const end of ['COMMIT','ROLLBACK']){
                const code='race'+Number(write)+end;
                const owner=a.node(code);
                const save=`SELECT ${store(child(owner,code))};`,del=`SELECT ${erase(owner)};`;
                const error=!write&&end==='COMMIT'?/Owner object does not exist/:undefined;
                await orderedSQL(a,'node owner '+union+' '+code,lab+(write?save:del),lab+(write?del:save),{end,error});
                const survives=!write&&end==='ROLLBACK';
                a.check(`EXISTS(SELECT FROM test_folder WHERE owner$=${lit(owner)})=${survives}
                    AND EXISTS(SELECT FROM exchange_nodes WHERE ref$=${lit(owner)})=${survives}`);
            }
            owns(detached,missing);
        },{left:{model},active:false});
    }
}

export async function blobModel(side='MAIN') {
    const files=modelFiles({side,alternate:false});
    const attachment=`export class local_file extends md_blob {
        static spec_$={staticFieldValues$:()=>({code$: 0,description$: "Local file",max_length$: 4096,sites$: [app_site.app$]})};
    }
    `;
    let source='import {md_blob} from "typeser";\n'+change(change(original,'app_user, amount,',
        'app_user, local_file, amount,'),'export class amount extends',attachment+'export class amount extends');
    const note='note$: {role: attr_scalar, type: sys_string100, code$: 1},';
    const start=source.indexOf('export class exchange_nodes extends');
    source=source.slice(0,start)+change(source.slice(start),note,note+'\n            binary$: {role: attr_scalar, type: local_file, code$: 0},');
    files.set(md,completeSourceIdentities$(new Map([[md,source]])).get(md));
    return materialize(modelDirectory,{files});
}

export async function nodeBlobs(t) {
    const left={model:await blobModel()},right={model:await blobModel('SUB')};
    await pair(t,(a,b)=>{
        createUser(a,'2@localhost','Hidden');
        const field=+a.value("(SELECT field_id FROM a_type_field_map WHERE owner_id=pg_temp.tid('exchange_nodes') AND field_name='binary$')");
        assert(field>0);
        const upload=(node,code,data)=>`CREATE TEMP TABLE a_blob_upload(field_id integer PRIMARY KEY, mime uuid, clear boolean NOT NULL,
            data bytea,candidate_rel regclass) ON COMMIT DROP;
            INSERT INTO a_blob_upload VALUES (${field},NULL,false,decode(${lit(data)},'hex'),NULL);
            SELECT pg_temp.write_obj('exchange_nodes',${json({'-1':node,'-3':code,'-16':+a.value(`(SELECT version$ FROM exchange_nodes WHERE ref$=${lit(node)})`)})});`;
        const read=(node,version,user='1@localhost',site=2)=>a.run(`BEGIN;
            DO $$ BEGIN PERFORM pg_temp.lab_ctx(${lit(user)}); END $$;
            SELECT encode(data,'hex') FROM a_blob_read(${lit(node)},${field},${version},${site}::smallint,0,4096);
            COMMIT;`);
        const original=a.node('FILE'),copy=a.node('COPY'),v1='ab0012ee',v2='f1aa0022';
        a.run(`BEGIN;${upload(original,'FILE',v1)} COMMIT;`);
        a.check(`EXISTS(SELECT FROM a_blob WHERE owner=${lit(original)} AND version=1 AND encode(data,'hex')=${lit(v1)})`);
        assert.equal(read(original,1),v1);
        assert.equal(read(original,1,'2@localhost'),'');
        assert.equal(read(original,1,'1@localhost',3),'');
        assert.equal(read(copy,1),'');
        a.run(`BEGIN;${upload(copy,'COPY',read(original,1))} COMMIT;`);
        a.run(`BEGIN;${upload(original,'FILE',v2)} ROLLBACK;`);
        assert.equal(read(original,1),v1);
        a.run(`BEGIN;${upload(original,'FILE',v2)} COMMIT;`);
        assert.equal(read(original,1),'');
        assert.equal(read(original,2),v2);
        assert.equal(read(copy,1),v1);
        a.remove(a.plan,copy);
        assert.equal(read(copy,1),'');
        a.check(`NOT EXISTS(SELECT FROM a_blob WHERE owner=${lit(copy)})`);
        assert.equal(read(original,2),v2);
        a.write('test_partner',{'-2':'Unrelated'});
        const packet=a.export();
        assert.equal(b.import(packet).applied,1);
        for(const text of [packet,a.value('(a_exchange_plan('+a.p+')).descriptor')])
            for(const fragment of ['binary$','local_file',v1,v2])assert(!text.includes(fragment));
        evidence(a,'node file',{field,versions:[1,2],copyRemoved:true});
    },{left,right});
}
