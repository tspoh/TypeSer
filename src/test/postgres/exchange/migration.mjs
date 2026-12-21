import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFileSync,realpathSync,unlinkSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {createTestSchema,dropTestSchema,lit} from './stand.mjs';
import {materialize} from './materialize.mjs';
import {at,bootstrap,facts,publication,scripts} from './publication.mjs';
import {activate,Endpoint} from './lab.mjs';
import {convert,manual,queue} from './checks.mjs';
import {PriorEndpoint,added,behavior,changes,edit,exact,fill,params,runUpgrade,snapshot,upgradeModel,usingSchema} from './migration-fixtures.mjs';

function jdbc(t,plain,shared,payload,upgraded) {
    const local=realpathSync('.local');
    assert.equal(local,path.resolve('.local'));
    const file=path.join(local,'exchange-upgrade-'+randomUUID()+'.json');
    const input=JSON.stringify({host:t.host,port:t.pgport,cluster:t.cluster,database:t.database,
        databaseOid:+params(t,plain).db_oid,user:t.user,run:t.run,upgraded,
        targets:[{...plain,shared:false,payload},{...shared,shared:true,payload:null}]});
    writeFileSync(file,input,{flag:'wx',mode:0o600});
    try {
        const args=['test','-Dtest=ExchangeUpgradeIT','-Dbuild.typeser.directory=.local/exchange-upgrade-build'];
        const settings={windowsHide:true,encoding:'utf8',maxBuffer:16*1024*1024,
            env:{...process.env,TYPESER_EXCHANGE_FIXTURE:file}};
        const res=process.platform==='win32'?
            spawnSync('cmd.exe',['/d','/c','mvn.cmd',...args],settings):spawnSync('mvn',args,settings);
        if(res.error)throw res.error;
        const log=res.stdout+res.stderr;
        for(const line of log.split(/\r?\n/))if(/^(JDBC |\[INFO] Tests run:)/.test(line))console.log(line);
        assert.equal(res.status,0,'ExchangeUpgradeIT failed. Inspect the isolated Surefire report.');
        assert.match(log,/Tests run: 1, Failures: 0, Errors: 0, Skipped: 0/);
        assert.equal(log.match(/^JDBC tested /gm)?.length,2);
    } finally {
        assert.equal(readFileSync(file,'utf8'),input);
        unlinkSync(file);
    }
}

function transition(t,s,shared=false) {
    const settings=params(t,s),before=snapshot(t,s,'before check');
    const action=shared?'insert_before_shared_scalar':'append_exchange_plan';
    const checked=runUpgrade(t,settings,action);
    assert.equal(checked.publication,before.version);
    exact(before,snapshot(t,s,'after check'));
    const apply={...settings,mode:'apply'};
    const result=runUpgrade(t,apply,'applied');
    assert.deepEqual(result.target_labels,checked.target_labels);
    const after=snapshot(t,s,'after commit');
    added(before,after);
    assert.deepEqual(after.labels.a_type_typ.map(([v])=>v),checked.target_labels);
    runUpgrade(t,settings,'already_updated');
    runUpgrade(t,apply,'already_updated');
    exact(after,snapshot(t,s,'after retry'));
    return after;
}

export async function migrationJdbc(t) {
    const empty=await materialize('solutions.demo/empty_template');
    await usingSchema(t,true,plain=>usingSchema(t,true,async shared=>{
        const payload=empty.payload(plain.name);
        assert.equal(payload.exchange_plan_bindings.length,0);
        publication(t,plain,payload,{old:true});
        const id=at(t,plain,`INSERT INTO app_user(ref$,version$,description$)
            VALUES(a_uuid_v7('0001'),1,'Old') RETURNING ref$;`);
        const change=name=>at(t,plain,`UPDATE app_user SET version$=version$+1,description$=${lit(name)}
            WHERE ref$=${lit(id)} RETURNING version$;`);
        const read=()=>at(t,plain,`SELECT description$,version$ FROM app_user WHERE ref$=${lit(id)};`);
        assert.equal(change('Retained'),'2');
        const a=snapshot(t,plain,'old minimal'),b=snapshot(t,shared,'old optional');
        jdbc(t,plain,shared,payload,false);
        exact(a,snapshot(t,plain,'after refused conf-save'));
        exact(b,snapshot(t,shared,'after refused install'));
        assert.equal(read(),'Retained|2');
        const upgraded=transition(t,plain),optional=transition(t,shared,true);
        jdbc(t,plain,shared,payload,true);
        assert.equal(read(),'Retained|2');
        assert.equal(facts(t,plain).dba,true);
        assert.deepEqual(snapshot(t,shared,'after special installer').labels.a_type_typ,optional.labels.a_type_typ);
        assert.deepEqual(snapshot(t,plain,'after conf-save').labels.a_type_typ,upgraded.labels.a_type_typ);
        assert.equal(change('New'),'3');
        publication(t,plain,payload);
        assert.equal(read(),'New|3');
    },true));
}

function metadata(e) {
    return e.sql(`SELECT md5(jsonb_agg(to_jsonb(m)-'type_oid'-'class_oid'-'presentation_function_oid' ORDER BY id)::text),
        (SELECT md5(jsonb_agg(to_jsonb(f)-'type_oid'-'class_oid' ORDER BY owner_id,field_id)::text) FROM a_type_field_map f)
        FROM a_type_map m;`);
}

function published(a,before) {
    const {e}=a;
    const logical=metadata(e);
    e.publish();
    const after=snapshot(e.t,e.s,'published');
    const delta=changes(before,after);
    console.log('Publication delta',JSON.stringify(delta));
    assert.equal(after.version,before.version+1);
    assert.equal(facts(e.t,e.s).dba,true);
    assert.equal(metadata(e),logical);
    assert.deepEqual(after.schema,before.schema);
    assert.deepEqual(after.labels.a_type_typ,before.labels.a_type_typ);
    assert.deepEqual(after.types.a_type_typ,before.types.a_type_typ);
    assert.deepEqual(after.policies,before.policies);
    // Runtime installation rebuilds generated maps. Compare logical metadata
    // above and verify ownership, RLS, grants and every retained application OID.
    const rebuilt=['a_type_map','a_type_field_map','a_dynamic_view_map','a_register_policy_projection',
        'a_dynamic_query_value_role_map','a_generated_register_domain_map','a_generated_register_function_map'];
    const revisions=['a_capability_epoch','a_capability_change','a_change_witness','a_runtime_publication'];
    for(const [name,object] of Object.entries(before.objects)){
        const now=after.objects[name];
        assert(now,name);
        assert.deepEqual(rebuilt.includes(name)?{...now,oid:object.oid}:now,object,name);
        if(!revisions.includes(name) && !rebuilt.includes(name))assert.deepEqual(after.data[name],before.data[name],name);
        if(rebuilt.includes(name))assert.equal(after.data[name][0],before.data[name][0],name);
    }
    for(const name of Object.keys(after.objects).filter(k=>!before.objects[k]))
        assert(name.startsWith('a_exchange_') || name==='a_change_witness',name);
    return after;
}

function failedSave(a,before) {
    const {e}=a;
    const bad=structuredClone(e.model.payload(e.s.name));
    bad.configuration_saved[0].sql+="\nDO $$ BEGIN RAISE EXCEPTION 'test_injected_failure'; END $$;";
    const failure=e.publish(bad,{error:/test_injected_failure/});
    assert.equal(failure.stopped,'finalize');
    const after=snapshot(e.t,e.s,'refused finalize');
    // nextval() in a failed Save to PG may consume capability revisions.
    // No business sequence, metadata, row or routine is exempt.
    const delta=changes(before,after);
    console.log('Finalize rolled back',JSON.stringify(delta));
    if(delta.data)assert.deepEqual(delta,{data:['a_capability_epoch']});
    else exact(before,after);
    return after;
}

async function sendExisting(t,s,ref,name) {
    const plan='other_nodes';
    const a=new Endpoint(t,s,await upgradeModel(true),{plan}).init();
    await usingSchema(t,false,async r=>{
        const b=new Endpoint(t,r,await upgradeModel(true,true),{side:'SUB',plan}).init();
        activate(a,b);
        assert.equal(queue(a,'test_partner').length,0);
        manual(a,{table:'test_partner',keys:[{ref}]});
        const request=randomUUID(),file=a.export({request});
        const saved=queue(a,'test_partner');
        assert.equal(saved.length,1);
        assert.equal(saved[0].ref$,ref);
        assert.equal(saved[0].message_no$,1);
        const pending=()=>a.check(`EXISTS(SELECT FROM a_exchange_packet WHERE channel_id=${lit(a.cycle)}
            AND outgoing AND NOT accepted AND number=1 AND body=${lit(file)})`);
        pending();
        a.publish();
        pending();
        assert.deepEqual(queue(a,'test_partner'),saved);
        assert.equal(a.export({request}),file);
        const result=b.import(file);
        assert.equal(result.applied,1);
        b.check(`EXISTS(SELECT FROM test_partner WHERE ref$=${lit(convert(b,'test_partner',ref))} AND description$=${lit(name)} AND code$='KEEP')`);
        assert.equal(a.import(b.export()).ack,1);
        assert.equal(a.state().ack,1);
        assert.equal(queue(a,'test_partner').length,0);
        a.check(`EXISTS(SELECT FROM a_exchange_packet WHERE channel_id=${lit(a.cycle)}
            AND outgoing AND accepted AND number=1 AND body IS NULL)`);
        console.log('Existing row to clean peer, replay identical, applied 1, ACK 1, queue 0, archive released',
            s.oid,r.oid,createHash('sha256').update(file).digest('hex'));
    });
}

export async function migrationData(t) {
    const model=await upgradeModel();
    await usingSchema(t,true,async s=>{
        const a=fill(t,s,model);
        behavior(a,'Before');
        edit(a,'Prior');
        behavior(a,'Prior');
        const old=snapshot(t,s,'working old version');
        const failure=a.e.publish(undefined,{error:/Runtime enum a_type_typ requires configuration schema recreation/});
        assert.equal(failure.stopped,'0400');
        exact(old,snapshot(t,s,'refused without upgrade'));
        behavior(a,'Prior');
        const ddl=transition(t,s);
        const failed=failedSave(a,ddl);
        runUpgrade(t,params(t,s),'already_updated');
        exact(failed,snapshot(t,s,'resume check'));
        published(a,failed);
        behavior(a,'Prior');
        edit(a,'Updated');
        behavior(a,'Updated');
        published(a,snapshot(t,s,'before republish'));
        behavior(a,'Updated');
        runUpgrade(t,params(t,s),'already_updated');
        await sendExisting(t,s,a.ref,'Updated');
        behavior(a,'Updated');
    });
}

export async function migrationFresh(t) {
    for(const shared of [false,true])await usingSchema(t,false,async s=>{
        const before=snapshot(t,s,'clean install');
        const settings=params(t,s);
        runUpgrade(t,settings,'already_updated');
        exact(before,snapshot(t,s,'clean check'));
        runUpgrade(t,{...settings,mode:'apply'},'already_updated');
        exact(before,snapshot(t,s,'clean apply'));
        if(shared){
            at(t,s,'BEGIN;\n'+scripts(t).sql+'\nCOMMIT;');
            assert.deepEqual(snapshot(t,s,'reinstalled').labels.a_type_typ,before.labels.a_type_typ);
        }else{
            const e=new PriorEndpoint(t,s,await upgradeModel());
            e.publish();
            const ref=e.write('test_partner',{'-2':'Fresh','-3':'KEEP'});
            await sendExisting(t,s,ref,'Fresh');
        }
    },shared);
}

export async function migrationRestore(t) {
    const model=await upgradeModel();
    let s=bootstrap(t,true);
    try {
        const a=fill(t,s,model);
        behavior(a,'Before');
        const original=snapshot(t,s,'backup source');
        const logical=metadata(a.e);
        const dump=spawnSync('pg_dump',['-w','-h',t.host,'-p',String(t.pgport),'-U',t.user,'-d',t.database,
            '--schema='+s.name,'--strict-names','--no-owner','--format=plain','--encoding=UTF8'],
            {encoding:'utf8',maxBuffer:64*1024*1024,windowsHide:true,timeout:60000});
        if(dump.error)throw dump.error;
        assert.equal(dump.status,0,'pg_dump failed');
        // Do not log, persist or pass any session data as command arguments.
        const sql=dump.stdout.replaceAll('\r\n','\n');
        assert(sql.includes('Dumped by pg_dump version 18.'));
        assert(sql.includes('PostgreSQL database dump complete'));
        assert(sql.includes('CREATE SCHEMA '+s.name+';'));
        assert(sql.includes('COPY '+s.name+'.test_partner '));
        assert.equal(sql.match(/^CREATE SCHEMA /gm)?.length,1);
        console.log('Verified logical dump',s.oid,Buffer.byteLength(sql),createHash('sha256').update(sql).digest('hex'));
        exact(original,snapshot(t,s,'after dump'));
        const upgraded=transition(t,s);
        failedSave(a,upgraded);
        runUpgrade(t,params(t,s),'already_updated');
        assert.equal(facts(t,s).version,original.version);
        const previous=s;
        dropTestSchema(t,previous);
        s=null;
        // Rebinding reinstates the original runtime function owners. Discard
        // pg_dump's setval output, keeping the stand's own identity check.
        const sink=process.platform==='win32'?'NUL':'/dev/null';
        s=createTestSchema(t,{name:previous.name,bootstrap:true,prepare:`\\o ${sink}\n${sql}\n\\o`});
        assert.notEqual(previous.oid,s.oid);
        const restored=snapshot(t,s,'restored before rebinding');
        assert.deepEqual(restored.data,original.data);
        // pg_dump deparses a varchar[] cast to text[] as casts of its
        // elements on restore. Keep every predicate and literal in the comparison.
        const normalized=JSON.stringify(original.policies).replace(
            /\(ARRAY\[((?:'[A-Za-z]+'::character varying, )*'[A-Za-z]+'::character varying)\]\)::text\[\]/g,
            (_,items)=>'ARRAY['+items.split(', ').map(item=>'('+item+')::text').join(', ')+']');
        assert.deepEqual(restored.policies,JSON.parse(normalized));
        assert.equal(restored.columns,original.columns);
        // BETWEEN in the auth_subject check is deparsed as two AND terms.
        const range='(length((auth_subject)::text) >= 1) AND (length((auth_subject)::text) <= 255)';
        const key='a_auth_user:-:a_auth_user_check';
        assert.deepEqual(restored.constraints,{...original.constraints,
            [key]:original.constraints[key].replace('('+range+') AND',range+' AND')});
        assert.deepEqual(restored.labels.a_type_typ.map(l=>l[0]),original.labels.a_type_typ.map(l=>l[0]));
        // A NULL ACL may stand for the same explicit owner-only grant.
        assert.deepEqual(restored.grants,original.grants);
        for(const [key,object] of Object.entries(original.objects)){
            assert.deepEqual({...restored.objects[key],oid:object.oid,relacl:object.relacl},object,key);
        }
        at(t,s,'BEGIN; CALL a_refresh_restored_type_map(); COMMIT;');
        a.e.s=s;
        const rebound=snapshot(t,s,'rebound');
        assert.equal(metadata(a.e),logical);
        const delta=changes(restored,rebound);
        console.log('Logical restore',previous.oid,s.oid,'rebinding',JSON.stringify(delta));
        for(const name of delta.data??[])assert(['a_type_map','a_type_field_map','a_dynamic_view_map',
            'a_generated_register_function_map','a_register_policy_projection'].includes(name),name);
        assert.equal(facts(t,s).dba,true);
        behavior(a,'Before');
        edit(a,'Recovered');
        behavior(a,'Recovered');
        const result=a.e.publish(undefined,{old:true});
        assert.equal(result.post.labels,18);
        assert.equal(result.post.version,original.version+1);
        behavior(a,'Recovered');
        runUpgrade(t,params(t,s),'append_exchange_plan');
    } finally {if(s)dropTestSchema(t,s);}
}

export async function migrationRefusals(t) {
    await usingSchema(t,true,async neighbor=>{
        const other=params(t,neighbor);
        const isolated=snapshot(t,neighbor,'independent schema');
        function refuse(s,settings,reason,extra=[]) {
            const before=snapshot(t,s,'invalid target');
            runUpgrade(t,{mode:'apply',...settings},reason,extra);
            exact(before,snapshot(t,s,'after refusal'));
            exact(isolated,snapshot(t,neighbor,'neighbor after refusal'));
        }
        await usingSchema(t,true,async s=>{
            const options=params(t,s);
            for(const field of ['system_id','server_ip','server_port','db_name','db_oid','db_owner']){
                console.log('Substitute expected',field);
                refuse(s,{...options,[field]:'wrong'},/upgrade_wrong_server_database_or_owner/);
            }
            for(const [name,value] of [['schema_name',neighbor.name],['schema_oid',neighbor.oid],
                ['type_oid',other.type_oid],['schema_name','app'],['schema_name','public'],
                ['schema_name','pg_catalog'],['schema_name',s.name+"' OR true --"]]){
                console.log('Mismatched target',name);
                refuse(s,{...options,[name]:value},/upgrade_wrong_schema_or_type/);
            }
            refuse(s,{...options,mode:'Apply'},/upgrade_invalid_mode/);
            refuse(s,options,/upgrade_wrong_server_database_or_owner|permission denied for function pg_control_system/,
                ['-c','SET ROLE r1_runtime']);
            refuse(s,options,/upgrade_requires_writable_pg18_primary/,['-c','SET default_transaction_read_only=on']);
            for(const extra of [['-1'],['-c','BEGIN'],['-v','AUTOCOMMIT=off']])
                refuse(s,options,/upgrade_requires_dedicated_autocommit_session/,extra);
            const before=snapshot(t,s,'non-target search path');
            runUpgrade(t,{...options,mode:'apply'},'applied',['-c',`SET search_path TO ${neighbor.name},pg_catalog`]);
            added(before,snapshot(t,s,'qualified target'));
            exact(isolated,snapshot(t,neighbor,'search path neighbor'));
        });
        const bad=/upgrade_incompatible_a_type_typ/,relation=/upgrade_invalid_relation/;
        for(const [issue,sql,reason] of [
            ['extra',"ALTER TYPE a_type_typ ADD VALUE 'unexpected';",bad],
            ['order',`ALTER TYPE a_type_typ RENAME VALUE 'md_boolean' TO 'spare';
                ALTER TYPE a_type_typ RENAME VALUE 'md_number' TO 'md_boolean';
                ALTER TYPE a_type_typ RENAME VALUE 'spare' TO 'md_number';`,bad],
            ['misplaced new label',"ALTER TYPE a_type_typ ADD VALUE 'md_exchange_plan' BEFORE 'md_blob';",bad],
            ['undeclared scalar',"ALTER TYPE a_type_typ ADD VALUE 'md_shared_scalar';",bad],
            ['missing scalar',`INSERT INTO a_solution_scalar(type_id,domain_name,empty_value,wire_pattern)
                VALUES('1fffe','test_optional_scalar','','.*');`,bad],
            ['missing common label',`DO $$ DECLARE labels text; BEGIN
                SELECT string_agg(quote_literal(enumlabel),',' ORDER BY enumsortorder) INTO labels
                    FROM pg_enum WHERE enumtypid='a_type_typ'::regtype AND enumlabel<>'md_number';
                ALTER TYPE a_type_typ RENAME TO original;
                EXECUTE 'CREATE TYPE a_type_typ AS ENUM ('||labels||')';
                ALTER TABLE a_type_map ALTER COLUMN typ TYPE a_type_typ USING typ::text::a_type_typ;
                ALTER TABLE a_type_field_map ALTER COLUMN owner_typ TYPE a_type_typ USING owner_typ::text::a_type_typ,
                    ALTER COLUMN field_type_typ TYPE a_type_typ USING field_type_typ::text::a_type_typ;
            END $$;`,bad],
            ['missing type','ALTER TYPE a_type_typ RENAME TO original;',/upgrade_wrong_schema_or_type/],
            ['domain instead of enum','ALTER TYPE a_type_typ RENAME TO original; CREATE DOMAIN a_type_typ AS text;',
                /upgrade_wrong_schema_or_type/],
            ['incompatible marker',`CREATE OR REPLACE FUNCTION a_runtime_contract() RETURNS text
                LANGUAGE sql IMMUTABLE AS $$SELECT 'other'::text$$;`,/upgrade_incompatible_runtime_marker/],
            ['overload',`CREATE FUNCTION a_runtime_contract(int) RETURNS text
                LANGUAGE sql IMMUTABLE AS $$SELECT 'other'::text$$;`,/upgrade_incompatible_runtime_marker/],
            ['wrong domain','ALTER DOMAIN a_auth_version SET DEFAULT 2;',/upgrade_invalid_domain/],
            ['other enum',"ALTER TYPE a_t_typ ADD VALUE 'z';",/upgrade_invalid_enum/],
            ['missing storage','ALTER TABLE a_solution_scalar RENAME TO disabled;',relation],
            ['missing key','ALTER TABLE a_solution_scalar DROP CONSTRAINT a_solution_scalar_pkey;',relation],
            ['incomplete map','ALTER TABLE a_type_map RENAME COLUMN type_name TO damaged;',relation],
            ['incomplete runtime','ALTER FUNCTION a_configuration_is_published() RENAME TO disabled;',/upgrade_incomplete_runtime/],
            ['incomplete DBA',"UPDATE a_auth_user SET dba=false WHERE email='1@localhost';",/upgrade_incomplete_bootstrap/]
        ])await usingSchema(t,true,async s=>{
            console.log('Malformed fixture',issue,s.oid);
            const original=params(t,s);
            at(t,s,sql);
            const settings=issue==='missing type'?original:params(t,s);
            refuse(s,settings,reason);
        });
    });
}
