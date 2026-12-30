import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync,appendFileSync} from 'node:fs';
import {db, createTestSchema, dropTestSchema, ident, lit} from './stand.mjs';
import {preAccounting,releasedSource} from './released.mjs';
import {materialize} from './materialize.mjs';

const read = file => readFileSync(file, 'utf8').replaceAll('\r\n','\n');
const before = new Map();

// The last runtime before exchange plans. The test checkout may advance independently.
function legacyRevision() {return '18aba7ae3b3496ccca287efe6a50219f7378feca';}

export function legacySource(file) {
    if (!before.has(file)) before.set(file,execFileSync('git',
        ['--no-optional-locks','show',legacyRevision()+':'+file],
        {encoding:'utf8',maxBuffer:8*1024*1024,windowsHide:true}));
    return before.get(file);
}

export function runtimeSource(old) {
    if (typeof old==='string') return name=>releasedSource(name,old);
    return old ? legacySource : read;
}

export function scripts(t, old=false) {
    const directory = 'src/sql/runtime';
    const source = runtimeSource(old);
    const files = old ? execFileSync('git',['--no-optional-locks','ls-tree','--name-only',
        (typeof old==='string'?old:legacyRevision())+':'+directory],{encoding:'utf8',windowsHide:true}).trim().split(/\r?\n/) : readdirSync(directory);
    const names = files.filter(f=>f.endsWith('.sql')).sort();
    assert(names.every((n,i)=>n.startsWith(String(100*(i+1)).padStart(4,'0')+'-')));
    // Full reinstall uses removeRoutines(statement, false) with an empty retained clause.
    const reset = source('src/java/p/root/PgRuntimeInstaller.java').match(/DO \$routines\$[\s\S]*?\$routines\$;/)?.[0]
        .replace('""" + retained + """', '');
    assert(reset);
    const sql = `DO $lock$ BEGIN
        PERFORM pg_advisory_xact_lock(hashtext(current_database()), hashtext(current_schema()));
        IF EXISTS(SELECT FROM pg_proc WHERE pronamespace=current_schema()::regnamespace AND proname='a_runtime_contract'
            AND (pronargs<>0 OR prosrc<>'SELECT ''typeser-v2/0.1/storage-1/runtime-1''::text')) THEN
            RAISE EXCEPTION 'runtime_contract_transition_refused';
        END IF;
    END $lock$;
    ${reset}
    ` + names.map(name=>source(directory+'/'+name)).join('\n');
    return {names, sql};
}

export function use(s) {
    assert(/^exchange_test_[0-9a-f]{32}$/.test(s.name) && Number.isSafeInteger(s.oid) && s.oid>0);
    return `SET search_path TO ${ident(s.name)},pg_temp;
    SET typeser.environment='dev';
    DO $verify$ BEGIN
        IF current_schema() IS DISTINCT FROM ${lit(s.name)} OR NOT EXISTS (
            SELECT FROM pg_namespace WHERE oid=${s.oid} AND nspname=current_schema()
            AND nspowner=current_user::regrole AND obj_description(oid,'pg_namespace')=${lit(s.label)})
        THEN RAISE EXCEPTION 'Wrong test schema'; END IF;
    END $verify$;`;
}

export function bootstrap(t, old=false) {
    const runtime=scripts(t,old);
    const source=runtimeSource(old);
    const prepare=[source('src/sql/bootstrap/0300-configuration.sql'),runtime.sql,
        source('src/sql/bootstrap/0400-configuration-admin.sql'),`
        INSERT INTO a_auth_session (id, owner, site_id, token_hash, expire, version)
        SELECT a_uuid_v7('0002'), id, site::smallint, sha256(uuid_send(gen_random_uuid())),
               now()+interval '1 day', version FROM a_auth_user CROSS JOIN generate_series(1,2) site
        WHERE dba AND email='1@localhost';`].join('\n');
    return createTestSchema(t,{bootstrap:true,prepare});
}

export function at(t,s,sql,opts) {return db(t,use(s)+'\n'+sql,opts);}

export function facts(t,s) {
    return JSON.parse(at(t,s,`SELECT json_build_object('oid',current_schema()::regnamespace::oid::bigint,
      'version',coalesce((SELECT pg_version FROM a_runtime_publication),0),
      'labels',(SELECT count(*) FROM pg_enum WHERE enumtypid='a_type_typ'::regtype),
      'catalog',(SELECT count(*) FROM a_type_map WHERE t_typ='t'),
      'dba',a_auth_session_user((SELECT encode(token_hash,'hex') FROM a_auth_session
         WHERE site_id=1 LIMIT 1),1::smallint,'dba') IS NOT NULL);`));
}

export function publication(t,s,payload,{old=false,error=null,interleave}={}) {
    assert.equal(payload.schema_name,s.name);
    const runtime=scripts(t,old);
    const pre=facts(t,s);
    const admission = `SELECT encode(s.token_hash,'hex') INTO STRICT cookie FROM a_auth_session s
        JOIN a_auth_user u ON s.owner=u.id WHERE s.site_id=1 AND u.email='1@localhost' AND u.dba;`;
    // The actual DBA resolver authenticates the test session before installing and inside conf-save.
    const attempt=`${use(s)}
    DO $admit$ DECLARE cookie text; res jsonb; BEGIN
        ${admission}
        CALL a_call_dba(1::smallint, 1, 'http://localhost', cookie, '', '', 'init','{}',res);
        IF (res->>'ok')::int IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'init: %',res->'msg'; END IF;
    END $admit$;
    BEGIN;
    SET LOCAL lock_timeout='10s';
    ${runtime.sql}
    DO $publish$ DECLARE cookie text; res jsonb; payload jsonb := ${lit(JSON.stringify(payload))}::jsonb; BEGIN
        ${admission}
        CALL a_call_dba(1::smallint, 1, 'http://localhost', cookie, '', '', 'conf-save',payload::text,res);
        IF (res->>'ok')::int IS DISTINCT FROM 1 THEN
           RAISE EXCEPTION 'conf-save: %',right((res->'msg')::text,1300); END IF;
        CALL a_call_dba_conf_save_finalize(1::smallint,
            jsonb_build_object('configuration_saved',payload->'configuration_saved')::text,res);
        IF (res->>'ok')::int IS DISTINCT FROM 1 THEN
           RAISE EXCEPTION 'conf-save-finalize: %',right((res->'msg')::text,1300); END IF;
    END $publish$;
    INSERT INTO a_runtime_publication(singleton,pg_version) VALUES(true,1)
        ON CONFLICT(singleton) DO UPDATE SET pg_version=a_runtime_publication.pg_version+1;
    SELECT p.pg_version::text,coalesce(s.deploy_version,0)::text,coalesce(s.deployed_pg_version,0)::text,s.bundle_id
        FROM a_runtime_publication p LEFT JOIN a_runtime_site_publication s ON s.entry_point_id=1 WHERE p.singleton;
    COMMIT;`;
    if (interleave) {
        assert(old!==true && !error);
        return interleave(attempt.slice(0,-'COMMIT;'.length)).then(value=>
            verifyPublication(t,s,runtime,old,pre,value,null));
    }
    return verifyPublication(t,s,runtime,old,pre,db(t,attempt,{error}),error);
}

function verifyPublication(t,s,runtime,old,pre,result,error) {
    const post=facts(t,s);
    if (error) assert.deepEqual(post,pre);
    else {
        assert.equal(result,(pre.version+1)+'|0|0|');
        assert.equal(post.version,pre.version+1);
    }
    const detail=error?result.match(/^ERROR:\s*(.*)$/m)?.[1]:result;
    assert(detail,'Missing publication result');
    const stopped=!error?null:detail.startsWith('conf-save-finalize:')?'finalize':
        detail.startsWith('conf-save:')?'conf-save':detail.includes('enum a_type_typ')?'0400':'install';
    const actions=['admit','lock','install','conf-save','finalize','increment','read','commit'];
    const evidence={run:t.run,schema:s.name,generation:old?'baseline':'current',runtime:runtime.names.slice(-2),
        completed:stopped?actions.slice(0,actions.indexOf(stopped==='0400'?'install':stopped)):actions,
        stopped,pre,post,result:detail.slice(-600)};
    appendFileSync('.local/exchange-publications.jsonl',JSON.stringify(evidence)+'\n');
    return evidence;
}

// A declaration in the installer's slot after 0100 changes the SQL enum.
// This is a storage test. No real scalar domain, app registration or Java
// compatibility for a schema with an additional label is implied.
function conditionalStorage(t) {
    const runtime=scripts(t);
    assert.equal(runtime.names[0],'0100-solution-storage.sql');
    const prefix=read('src/sql/runtime/'+runtime.names[0]);
    assert.equal(runtime.sql.split(prefix).length,2);
    const declare=`INSERT INTO a_solution_scalar(type_id,domain_name,empty_value,wire_pattern)
        VALUES('1fffe','test_optional_scalar','','.*');`;
    const remove=`DELETE FROM a_solution_scalar WHERE type_id='1fffe';`;
    const inspect=`SELECT jsonb_build_object(
        'declarations',(SELECT count(*) FROM a_solution_scalar),
        'labels',(SELECT jsonb_agg(enumlabel ORDER BY enumsortorder) FROM pg_enum WHERE enumtypid='a_type_typ'::regtype),
        'total',(SELECT count(*) FROM pg_enum WHERE enumtypid IN ('a_request_mode_enum'::regtype,
            'a_auth_vendor_enum'::regtype,'a_type_typ'::regtype,'a_t_typ'::regtype,'a_attr_typ'::regtype)));`;
    for (const shared of [false,true]) {
        const sql=shared?runtime.sql.replace(prefix,()=>prefix+'\n'+declare):runtime.sql;
        const prepare=[read('src/sql/bootstrap/0300-configuration.sql'),sql,
            read('src/sql/bootstrap/0400-configuration-admin.sql')].join('\n');
        const s=createTestSchema(t,{bootstrap:true,prepare});
        try {
            const state=()=>JSON.parse(at(t,s,inspect));
            const first=state();
            assert.equal(first.declarations,Number(shared));
            assert.equal(first.total,45+Number(shared));
            assert.equal(first.labels.length,21+Number(shared));
            assert.deepEqual(first.labels.slice(18),['md_exchange_plan','md_chart_of_accounts','md_accounting_register',...(shared?['md_shared_scalar']:[])]);
            at(t,s,'BEGIN;\n'+runtime.sql+'\nCOMMIT;');
            assert.deepEqual(state(),first);
            at(t,s,'BEGIN;\n'+(shared?remove:declare)+'\n'+runtime.sql+'\nCOMMIT;',
                {error:/Runtime enum a_type_typ is incompatible/});
            assert.deepEqual(state(),first);
            console.log('T01 conditional storage reinstall and incompatible switch rollback',JSON.stringify({oid:s.oid,...first}));
        } finally {dropTestSchema(t,s);}
    }
}

export async function compatibility(t) {
    for (const old of [false,true]) {
        const empty=await materialize('solutions.demo/empty_template',{release:old && preAccounting()});
        const s=bootstrap(t,old);
        try {
            const payload=empty.payload(s.name);
            assert.equal(payload.exchange_plan_bindings.length,0);
            const first=publication(t,s,payload,{old});
            assert.equal(first.post.labels,old?18:21);
            const ref=at(t,s,`INSERT INTO app_user(ref$,version$,description$)
                VALUES(a_uuid_v7('0001'),1,'Retained') RETURNING ref$;`);
            const state=()=>at(t,s,`SELECT to_jsonb(t), (SELECT string_agg(e.enumlabel,',' ORDER BY e.enumsortorder)
                  FROM pg_enum e WHERE e.enumtypid='a_type_typ'::regtype),
                  (SELECT string_agg(attname||':'||format_type(atttypid,atttypmod),',' ORDER BY attnum) FROM pg_attribute
                  WHERE attrelid='app_user'::regclass AND attnum>0 AND NOT attisdropped)
                FROM app_user t WHERE ref$=${lit(ref)};`);
            const saved=state();
            assert.match(saved,/Retained/);
            if (old) {
                const err=/Runtime enum a_type_typ is incompatible/;
                at(t,s,'BEGIN;\n'+scripts(t).sql+'\nCOMMIT;', {error:err});
                assert.equal(state(),saved);
                assert.deepEqual(facts(t,s),first.post);
                const second=publication(t,s,payload,{error:err});
                assert.equal(state(),saved);
                assert.match(at(t,s,"SELECT a_runtime_contract(),a_configuration_is_published();"),/runtime-1\|t/);
                console.log('T01 old enum refused in 0400 twice, no DBA phase or version change, retained row, structure and admission',second);
            } else {
                const second=publication(t,s,payload);
                assert.equal(state(),saved);
                assert.equal(second.post.version,2);
                console.log('T02 no plans, two real publications preserved application row',second);
            }
        } finally { dropTestSchema(t,s); }
    }
    conditionalStorage(t);
}
