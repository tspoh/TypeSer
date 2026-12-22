import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {execFileSync, spawnSync} from 'node:child_process';
import {existsSync, lstatSync, readFileSync, realpathSync, readdirSync, writeFileSync, appendFileSync, renameSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readRegistry} from '../../../tooling/app-registry.ts';
import {connection} from '../psql-session.mjs';

function physical(file) {
    const resolved = path.resolve(file);
    assert(resolved.startsWith(process.cwd() + path.sep), 'Outside checkout');
    for (let p = resolved; p !== process.cwd(); p = path.dirname(p)) {
        if (existsSync(p)) assert(!lstatSync(p).isSymbolicLink() && realpathSync(p) === p, 'Indirect path');
    }
    return resolved;
}

function json(file) {
    return JSON.parse(readFileSync(physical(file), 'utf8'));
}

export function save(file, value) {
    const tmp = physical(file + '.' + randomUUID());
    writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', {flag:'wx', mode:0o600, flush:true});
    renameSync(tmp, physical(file));
}

function hash(data) {
    return createHash('sha256').update(data).digest('hex');
}

// Each offline clone has its own data, manifest, snapshots, credentials
// and prior OIDs. Only a physical subdirectory of this checkout is allowed.
function profile(file,secret=false) {
    const copy=process.env.EXCHANGE_TEST_COPY;
    if (copy!==undefined) assert(/^exchange-copy-[a-f0-9]{32}$/.test(copy));
    return physical(path.join(secret?'secrets':'.local',copy??'',file));
}

function verifySettings(t, reg, env, jdbc, user) {
    if (process.env.EXCHANGE_TEST_COPY) {
        assert.equal(process.env.EXCHANGE_TEST_COPY,'exchange-copy-'+t.run);
        assert.equal(t.cluster,'exch_'+t.run);
        assert(![5432,17432,18432].includes(t.pgport));
        assert(![17002,18002].includes(t.port));
    }
    assert.equal(t.profile, 'dev');
    assert.equal(t.host, '127.0.0.1');
    assert(Number.isInteger(t.pgport) && t.pgport > 1024 && t.pgport <= 65535 && t.pgport !== 5432);
    assert(/^[a-z][a-z0-9_]+$/.test(t.database) && !['postgres','template0','template1'].includes(t.database));
    assert(/^[a-z][a-z0-9_]+$/.test(t.user) && user === t.user && /^exch_[a-f0-9]{32}$/.test(t.cluster));
    assert.equal(t.root, realpathSync(process.cwd()));
    assert.equal(t.root, path.resolve(fileURLToPath(new URL('../../../../', import.meta.url))));
    assert.equal(t.pgdata, profile('pg18'));
    assert.equal(t.manifest, profile('exch-apps.json'));
    assert.equal(env.TYPESER_APPS_FILE, t.manifest);
    assert.equal(t.namespace, hash(t.manifest), 'Shared publication directory');
    assert.equal(env.PGHOST, t.host);
    assert.equal(env.PGPORT, String(t.pgport));
    assert.equal(env.PGDATABASE, t.database);
    assert.equal(env.PGUSER, t.user);
    assert.equal(env.PGPASSFILE, profile('pgpass.conf',true));
    assert(!Object.keys(env).some(k => /^(SPRING_|R1_|SERVER_|JAVA_TOOL_OPTIONS$|JDK_JAVA_OPTIONS$|_JAVA_OPTIONS$|TYPESER_(?!APPS_FILE$)|PG(SERVICE|OPTIONS|HOSTADDR|PASSWORD)|PSQL$)/i.test(k)), 'Environment override');
    assert(jdbc === 'jdbc:postgresql://' + t.host + ':' + t.pgport + '/' + t.database, 'JDBC target differs');
    assert.deepEqual(Object.keys(reg.environments), ['dev']);
    assert.deepEqual(reg.environments.dev, {database:t.database, authoringProfile:'dev', authoringPort:t.port,
        runtimePort:null, runtimeProfile:null, rootOrigin:null});
    assert.equal(t.schemas.length, 2);
    assert.deepEqual(Object.keys(reg.schemas).sort(), [...t.schemas].sort());
    assert(!existsSync('common-resources/typeser-apps.json'), 'Expected standalone checkout');
    for (const name of t.schemas) {
        const s = reg.schemas[name];
        const apps = Object.values(reg.applications).filter(a => a.schema === name);
        assert.deepEqual(Object.keys(s.targets), ['dev']);
        assert.equal(apps.filter(a => a.requestMode === 'dba').length, 1);
        assert(apps.some(a => ['www','corp'].includes(a.requestMode)));
        assert(apps.every(a => a.targets.dev && !a.targets.dev.origin && !a.authoring.publish));
        physical(s.sourcePath);
    }
}

function registrations(reg) {
    const schemas = Object.entries(reg.schemas).map(([id,s]) => [id,s.localNumber,s.targets.dev.authOrigin])
        .sort((a,b) => a[0] < b[0] ? -1 : 1);
    const entries = [[0,1,null,null,null,false], ...Object.values(reg.applications).map(a =>
        [a.targets.dev.entryPointId, a.siteId, a.schema, a.requestMode, a.targets.dev.origin,false])].sort((a,b) => a[0]-b[0]);
    return {schemas, entries};
}

function checkCatalog(target, expected, actual, prior) {
    assert.equal(prior.run, target.run);
    assert.equal(prior.app, actual.app, 'Unknown app');
    const empty = !actual.entries.length && !actual.schemas.length;
    if (empty) {
        assert(!prior.registered && !Object.keys(prior.oids).length, 'Registrations disappeared');
        assert.deepEqual(actual.oids, {});
    } else {
        assert.deepEqual(actual.entries, expected.entries, 'Entry point drift');
        assert.deepEqual(actual.schemas, expected.schemas, 'Schema registration drift');
    }
    for (const [name, oid] of Object.entries(prior.oids)) assert.equal(actual.oids[name],oid,'Previously created schema absent or replaced');
    for (const [name,oid] of Object.entries(actual.oids)) {
        assert(target.schemas.includes(name) && Number.isSafeInteger(oid) && oid > 0, 'Unrecognised schema');
        assert(prior.launch || prior.oids[name] === oid, 'Unknown origin');
    }
    return {...prior, registered:!empty, oids:actual.oids};
}

function checks(t, registry, jdbc, user) {
    const verify = (r,e,j) => verifySettings(t,r,e,j,user);
    verify(registry,process.env,jdbc);
    for (const k of ['PGPORT','PGHOST','PGDATABASE','TYPESER_APPS_FILE','SPRING_DATASOURCE_URL','SPRING_PROFILES_ACTIVE','JAVA_TOOL_OPTIONS'])
        assert.throws(() => verify(registry,{...process.env,[k]:'unexpected'},jdbc));
    assert.throws(() => verify(registry,process.env,jdbc + '_other'));
    assert.throws(() => verifySettings({...t,namespace:'shared'},registry,process.env,jdbc,user));
    for (const mutate of [r=>r.schemas.extra={}, r=>r.environments.dev.authoringProfile='other', r=>r.environments.dev.authoringPort++]) {
        const r = structuredClone(registry);
        mutate(r);
        assert.throws(() => verify(r,process.env,jdbc));
    }
    const expected = registrations(registry);
    const [first,second] = t.schemas;
    const start = {run:t.run,app:2,oids:{},registered:false,launch:true};
    const empty = {app:2,oids:{},entries:[],schemas:[]};
    const partial = {...expected,app:2,oids:{[first]:10}};
    const full = {...expected,app:2,oids:{[first]:10,[second]:11}};
    const init = checkCatalog(t,expected,empty,start);
    const registered = checkCatalog(t,expected,{...empty,...expected},init);
    const resume = checkCatalog(t,expected,partial,registered);
    const ready = checkCatalog(t,expected,full,resume);
    assert.deepEqual(checkCatalog(t,expected,full,ready),ready);
    for (const bad of [empty, partial, {...full,oids:{...full.oids,other:12}}, {...full,app:3}])
        assert.throws(() => checkCatalog(t,expected,bad,ready));
    assert.throws(() => checkCatalog(t,expected,partial,{...init,launch:false}));
    assert.throws(() => checkCatalog(t,expected,empty,registered));
    for (const list of ['entries','schemas']) for (const [i,row] of full[list].entries()) {
        const missing=structuredClone(full);
        missing[list].splice(i,1);
        assert.throws(() => checkCatalog(t,expected,missing,ready));
        for (const j of row.keys()) {
            const bad=structuredClone(full);
            bad[list][i][j]='wrong';
            assert.throws(() => checkCatalog(t,expected,bad,ready));
        }
    }
    console.log('T01 T34 T46 T51 offline OK. Wrong profile, PG, JDBC, shared store, extra target, bootstrap, lost or changed registration, OID, partial and completed startup');
    return expected;
}

function snapshots(t, reg) {
    const state=physical(path.join('.local','deployments',t.namespace));
    const ports=Object.fromEntries(Object.values(reg.applications).filter(a=>a.requestMode==='dba')
        .map(a=>[reg.schemas[a.schema].localNumber,a.targets.dev.entryPointId+1]));
    const index=physical(path.join(state,'pg-publications.json'));
    assert(!existsSync(path.join(state,'r1-pg.json')));
    const build=physical(path.join(state,'build'));
    if (existsSync(build)) for (const name of readdirSync(build)) {
        assert(Object.values(ports).some(p => name === p+'-pg'));
        physical(path.join(build,name));
    }
    if (!existsSync(index)) return {state,ports,index:false};
    const data=json(index);
    assert.equal(data.format,1);
    assert(Object.keys(data.publications).every(e=>e==='dev'));
    assert(data.invalidatedDev.every(k=>Object.hasOwn(ports,k)));
    const published=[];
    for (const [id,p] of Object.entries(data.publications.dev ?? {})) {
        assert.equal(p.port,ports[id]);
        assert(/^save-[a-zA-Z0-9-]+$/.test(p.directory));
        const dir=path.join(build,p.port+'-pg',p.directory);
        for (const [file,digest] of [['configuration.txt',p.configurationHash],['platform.sql',p.platformHash]])
            assert.equal(hash(readFileSync(physical(path.join(dir,file)))),digest);
        published.push({id, port:p.port, savedAt:p.savedAt});
    }
    return {state,ports,index:true,published,invalidated:data.invalidatedDev};
}

export function offline() {
    const t=json(profile('exchange-test.json'));
    assert.equal(hash(readFileSync(physical(t.manifest))),t.digest,'Manifest changed');
    const registry=readRegistry(t.manifest);
    const settings=json(profile('dev-secrets.json',true));
    const expected=checks(t,registry,settings.TYPESER_DATABASE_URL,settings.TYPESER_DATABASE_USER);
    for (const [i,dir] of ['.','solutions'].entries()) {
        const git=(...args)=>execFileSync('git',['--no-optional-locks','-C',dir,...args],{encoding:'utf8',windowsHide:true}).trim();
        assert.equal(git('branch','--show-current'),'feat/exchange-plan');
        assert.equal(git('rev-parse','HEAD'),t.sourceHeads[i]);
        assert.equal(path.resolve(git('rev-parse','--show-toplevel')),path.resolve(dir));
    }
    const store=snapshots(t,registry);
    console.log('Isolated dev targets', t.schemas, 'ROOT',t.port, 'snapshot',store);
    return {t,registry,expected,store};
}

export function lit(s) {
    return "'" + String(s).replaceAll("'","''") + "'";
}

export function ident(s) {
    assert(/^[a-z][a-z_0-9$]{0,62}$/.test(s));
    return '"'+s+'"';
}

function guard(t) {
    return `DO $guard$ BEGIN
      IF current_database() <> ${lit(t.database)} OR current_user <> ${lit(t.user)}
         OR inet_server_addr() IS DISTINCT FROM ${lit(t.host)}::inet OR inet_server_port() IS DISTINCT FROM ${t.pgport}
         OR current_setting('server_version_num')::int / 10000 <> 18 OR current_setting('cluster_name') <> ${lit(t.cluster)}
         OR pg_is_in_recovery() OR current_setting('transaction_read_only') <> 'off'
         OR NOT EXISTS (SELECT FROM pg_database WHERE datname=current_database() AND datdba=current_user::regrole)
      THEN RAISE EXCEPTION 'Wrong PG target'; END IF;
    END $guard$;`;
}

export function db(t, statement, options={}) {
    const r=spawnSync('psql',['-XwqAt','-v','ON_ERROR_STOP=1','-h',t.host,'-p',String(t.pgport),'-d',t.database,'-U',t.user],
        {input:"SET client_min_messages=warning;\n"+guard(t)+'\n'+statement+'\n',encoding:'utf8',windowsHide:true,maxBuffer:128*1024*1024,
            env:{...process.env,PGCLIENTENCODING:'UTF8'}});
    // With ON_ERROR_STOP, psql can exit while Windows is still writing the
    // remaining scripts to stdin. Only PostgreSQL's diagnostic proves refusal.
    if (r.error && !(r.error.code === 'EOF' && r.stderr && r.status !== 0)) throw r.error;
    if (options.error) {
        assert((r.status>0 || r.error?.code==='EOF') && options.error.test(r.stderr.split('ERROR:').at(-1)),
            'Unexpected SQL result: '+(r.status===0?'statement succeeded':
                r.stderr.replace(/^NOTICE:.*$/gm,'').split('ERROR:').at(-1).slice(0,1800)));
        return r.stderr;
    }
    if (r.status!==0) throw Error(r.stderr.replace(/^NOTICE:.*$/gm,'').trim().slice(0,3200));
    return r.stdout.trim();
}

export async function session(t) {
    const c=connection(['-h',t.host,'-p',String(t.pgport),'-d',t.database,'-U',t.user]);
    try {
        await c.query("SET client_min_messages=warning; SET client_encoding='UTF8'; "+guard(t));
        return c;
    } catch(e) { await c.close(); throw e; }
}

function note(t,record) {
    appendFileSync(physical('.local/exchange-schemas.jsonl'),JSON.stringify({run:t.run,...record})+'\n',{flush:true});
}

export function testName() {
    return 'exchange_test_'+randomUUID().replaceAll('-','');
}

export function createTestSchema(t, {name=testName(), prepare='', bootstrap=false}={}) {
    assert(/^exchange_test_[0-9a-f]{32}$/.test(name));
    const label='exchange/'+t.run+'/'+randomUUID();
    note(t,{stage:'intend',name,label});
    const created=Number(db(t,`BEGIN;
        SET LOCAL search_path TO ${ident(name)};
        ${bootstrap ? '' : 'CREATE SCHEMA '+ident(name)+';'}
        ${prepare}
        COMMENT ON SCHEMA ${ident(name)} IS ${lit(label)};
        SELECT oid FROM pg_namespace WHERE nspname=${lit(name)} AND nspowner=current_user::regrole;
        COMMIT;`));
    assert(Number.isSafeInteger(created) && created>0,'Creation not confirmed');
    const owner={name,oid:created,label};
    note(t,{stage:'created',...owner});
    return owner;
}

export function dropTestSchema(t, owner) {
    assert(/^exchange_test_[0-9a-f]{32}$/.test(owner.name) && owner.label.startsWith('exchange/'+t.run+'/'));
    assert(Number.isSafeInteger(owner.oid) && owner.oid>0);
    db(t,`BEGIN;
        SELECT pg_advisory_xact_lock(hashtext(current_database()),hashtext(${lit(owner.name)}));
        DO $drop$ BEGIN
          IF NOT EXISTS(SELECT FROM pg_namespace WHERE nspname=${lit(owner.name)} AND oid=${owner.oid}
            AND nspowner=current_user::regrole AND obj_description(oid,'pg_namespace')=${lit(owner.label)})
            THEN RAISE EXCEPTION 'Schema ownership changed'; END IF;
          DROP SCHEMA ${ident(owner.name)} CASCADE;
        END $drop$;
        COMMIT;`);
    note(t,{stage:'dropped',...owner});
}

function ownershipTest(t) {
    const a=createTestSchema(t);
    try {
        assert.throws(()=>createTestSchema(t,{name:a.name}),/already exists|42P06/);
        const next=testName();
        note(t,{stage:'rename',name:a.name,next,oid:a.oid});
        db(t,`ALTER SCHEMA ${ident(a.name)} RENAME TO ${ident(next)};`);
        const stale={...a};
        a.name=next;
        const b=createTestSchema(t,{name:stale.name});
        try {
            assert.notEqual(stale.oid,b.oid);
            assert.throws(()=>dropTestSchema(t,stale),/Schema ownership changed/);
            assert.equal(Number(db(t,`SELECT oid FROM pg_namespace WHERE nspname=${lit(b.name)};`)),b.oid);
            console.log('T34 collision, replacement and cleanup guards OK',stale.oid,b.oid);
        } finally { dropTestSchema(t,b); }
    } finally { dropTestSchema(t,a); }
}

export function preflight(test=true) {
    const {t,registry,expected,store}=offline();
    const file=profile('exchange-state.json');
    const prior=json(file);
    const pid=readFileSync(physical(path.join(t.pgdata,'postmaster.pid')),'utf8').split(/\r?\n/);
    assert.equal(path.resolve(pid[1]).toLowerCase(),t.pgdata.toLowerCase());
    assert.equal(Number(pid[3]),t.pgport);
    assert.equal(pid[5],t.host);
    const catalog=JSON.parse(db(t,`SELECT json_build_object(
      'app',(SELECT oid::bigint FROM pg_namespace WHERE nspname='app' AND nspowner=current_user::regrole),
      'oids',(SELECT coalesce(json_object_agg(nspname,CASE WHEN nspowner=current_user::regrole THEN oid::bigint END),'{}')
        FROM pg_namespace WHERE nspname NOT IN ('information_schema','app','public') AND left(nspname,3)<>'pg_'),
      'schemas',coalesce((SELECT json_agg(json_build_array(id,local_number,auth_origin) ORDER BY id COLLATE "C") FROM app.entity_schema),'[]'),
      'entries',coalesce((SELECT json_agg(json_build_array(id,site_id,schema,request_mode,origin,deleted) ORDER BY id) FROM app.entity_root_entry_point),'[]'));`));
    assert(catalog.app && prior.app);
    const next=checkCatalog(t,expected,catalog,prior);
    for (const name of Object.keys(catalog.oids)) {
        const dba=db(t,`SELECT count(*) FROM ${ident(name)}.a_auth_user WHERE email='1@localhost' AND dba IS TRUE;`);
        assert.equal(dba,'1');
    }
    save(file,next);
    const record={time:new Date().toISOString(),catalog,store,registered:next.registered};
    appendFileSync(physical('.local/exchange-preflight.jsonl'),JSON.stringify(record)+'\n',{flush:true});
    console.log('PG18 checked, app',catalog.app,'registrations',catalog.entries.length, 'physical',catalog.oids);
    if (test) ownershipTest(t);
    return {...t,registry,store,oids:catalog.oids};
}
