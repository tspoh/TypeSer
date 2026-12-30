import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dropTestSchema,createTestSchema,lit} from './stand.mjs';
import {controlModel} from './locks/controls.mjs';
import {Endpoint,lab} from './lab.mjs';
import {createUser} from './checks.mjs';
import {balance,docFields} from './sets.mjs';
import {at,bootstrap,runtimeSource,scripts} from './publication.mjs';

export function digest(value) {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function params(t,s) {
    const facts=JSON.parse(at(t,s,`SELECT json_build_object('system_id',system_identifier::text,
        'server_ip',inet_server_addr()::text,'server_port',inet_server_port(),
        'db_name',current_database(),'db_oid',(SELECT oid FROM pg_database WHERE datname=current_database()),
        'db_owner',current_user,'schema_name',current_schema(),'schema_oid',current_schema()::regnamespace::oid,
        'type_oid','a_type_typ'::regtype::oid) FROM pg_control_system();`));
    assert.equal(facts.schema_name,s.name);
    assert.equal(+facts.schema_oid,s.oid);
    return facts;
}

export function migrationFile(settings) {
    return settings.profile===undefined?'src/sql/migrations/add-exchange-plan.sql':'src/sql/migrations/add-accounting-register.sql';
}

export function command(t,settings,extra=[]) {
    return ['-X','-w','-qAt','-h',t.host,'-p',String(t.pgport),'-U',t.user,'-d',t.database,
        '-v','ON_ERROR_STOP=1',...Object.entries(settings).flatMap(([k,v])=>['-v',k+'='+v]),
        ...(settings.profile===undefined?[]:['-c',"SET typeser.environment='dev'"]),...extra,'-f',migrationFile(settings)];
}

export function runUpgrade(t,settings,expected,extra=[]) {
    const res=spawnSync('psql',command(t,settings,extra),{encoding:'utf8',windowsHide:true,timeout:60000});
    if(res.error)throw res.error;
    if(expected instanceof RegExp) {
        assert.equal(res.status,3,res.stderr);
        assert.match(res.stderr,expected);
        assert(!res.stdout.includes('"action":'));
        console.log('Upgrade refused',settings.schema_oid,res.status,res.stderr.split('ERROR:').at(-1).trim().split('\n')[0]);
        return;
    }
    assert.equal(res.status,0,res.stderr);
    const result=JSON.parse(res.stdout);
    assert.equal(result.action,expected);
    assert.equal(result.mode,settings.mode??'check');
    assert.equal(result.read_only,result.mode==='check'?'on':'off');
    assert.equal(result.type_oid,String(settings.type_oid));
    assert.equal(result.schema,settings.schema_name);
    assert.equal(result.profile,settings.profile);
    console.log('Upgrade result',res.status,JSON.stringify(result));
    return result;
}

export async function usingSchema(t,old,task,shared=false) {
    let s;
    if (!shared) s=bootstrap(t,old);
    else {
        const read=runtimeSource(old);
        const runtime=scripts(t,old),prefix=read('src/sql/runtime/0100-solution-storage.sql');
        const declare=`INSERT INTO a_solution_scalar(type_id,domain_name,empty_value,wire_pattern)
            VALUES('1fffe','test_optional_scalar','','.*');`;
        assert.equal(runtime.sql.split(prefix).length,2);
        s=createTestSchema(t,{bootstrap:true,prepare:[read('src/sql/bootstrap/0300-configuration.sql'),
            runtime.sql.replace(prefix,()=>prefix+'\n'+declare),read('src/sql/bootstrap/0400-configuration-admin.sql')].join('\n')});
    }
    try {await task(s);}
    finally {dropTestSchema(t,s);}
}

// Keep exchange_nodes as the same plain catalog on both sides of this
// publication. Add only the previously absent other_nodes plan.
export function upgradeModel(withPlan=false,remote=false,release=false) {
    return controlModel(withPlan,false,remote,{release,transform(source,files){
        if(!withPlan)return source
            .replace(/export type Other_nodes =[\s\S]*?(?=export type Exch_export_in =)/,'')
            .replace(/^.*other_nodes\$read.*\n/gm,'')
            .replaceAll(', other_nodes,',',');
        const init=[...files.keys()].find(k=>k.endsWith('init_exchange-on_configuration_saved.sql'))??
            'src/test/postgres/exchange/model/triggers/init_exchange-on_configuration_saved.sql';
        files.set(init,(files.get(init)??readFileSync(init,'utf8')).replace(/^CALL a_exchange_configure\('exchange_nodes'.*\n/m,''));
        const end=source.indexOf('export type Other_nodes =');
        assert(end>0);
        return source.slice(0,end)
            .replace('extends md_exchange_plan {','extends md_catalog {')
            .replace(/^    static exchange_plan_binding_\$\(\)[\s\S]*?(?=^    static spec_\$: MdModelClassSpec<)/gm,'')
            .replace(/^ +(?:declare )?(?:sent_no|received_no|exchange_date)\$:.*\n/gm,'')+source.slice(end);
    }});
}

export class PriorEndpoint extends Endpoint {
    run(sql,options) {
        const helpers=lab.slice(0,lab.indexOf('CREATE FUNCTION pg_temp.export_message'))
            .replace('SELECT id FROM a_exchange_type WHERE name=n;',`SELECT id FROM a_type_map WHERE type_name=n AND t_typ='t';`);
        return this.sql(helpers+'\n'+sql,options);
    }
}

export function fill(t,s,model) {
    const e=new PriorEndpoint(t,s,model);
    const payload=model.payload(s.name);
    assert.equal(payload.exchange_plan_bindings.length,0);
    e.publish(payload,{old:true});
    createUser(e,'2@localhost','Hidden');
    // Non-default site history. The ordinary fixture checks site 1.
    e.sql(`INSERT INTO a_runtime_site_publication VALUES(2,3,1,gen_random_uuid(),now(),repeat('a',40));`);
    const ref=e.write('test_partner',{'-2':'Before','-3':'KEEP'});
    e.write('test_folder',{'-2':'Child','-3':'CHILD','-8':ref,4:ref});
    const d=e.write('test_document',docFields('ORIGINAL'));
    e.sets('test_stock',d,[balance(d,37,'A'),balance(d,12,'A',2,false)]);
    e.rows('test_rates',[{1:'A',2:'K',3:35}]);
    e.sql("SELECT nextval('fixture_witness');");
    return {e,ref,d};
}

export function behavior({e,ref,d},description) {
    e.check(`EXISTS(SELECT FROM test_partner WHERE ref$=${lit(ref)} AND description$=${lit(description)})
        AND EXISTS(SELECT FROM test_folder WHERE owner$=${lit(ref)} AND item_partner$=${lit(ref)})
        AND (SELECT count(*)=2 FROM test_stock WHERE recorder$=${lit(d)})
        AND EXISTS(SELECT FROM test_document WHERE ref$=${lit(d)} AND code$='ORIGINAL')
        AND (SELECT sum(value$)=25 FROM test_stock$balance WHERE period$='3999-11-01' AND article$='A')
        AND EXISTS(SELECT FROM test_rates WHERE org$='A' AND key_code$='K' AND value$=35)
        AND EXISTS(SELECT FROM a_runtime_site_publication WHERE entry_point_id=2 AND deploy_version=3 AND deployed_pg_version=1)
        AND EXISTS(SELECT FROM a_object_number WHERE object_ref=${lit(ref)})`);
    for(const who of [1,2]){
        const count=e.run(`BEGIN; DO $ctx$ BEGIN PERFORM pg_temp.lab_ctx('${who}@localhost'); END $ctx$;
            SELECT row_count FROM a_execute_rls_list_query('SELECT count(*)::int,jsonb_agg(ref$) FROM test_partner WHERE ref$=$1',
                ${lit(ref)},current_schema()); COMMIT;`);
        assert.equal(count,String(2-who));
    }
    e.refuse(`pg_temp.write_obj('test_partner','{"-2":"Denied","-3":"KEEP"}')`,/Object code is already in use/);
    console.log('References, register, totals 25, number protected, site retained, RLS 1/0',e.s.oid,description);
}

export function edit({e,ref},description) {
    const version=Number(e.sql(`SELECT version$ FROM test_partner WHERE ref$=${lit(ref)};`));
    assert.equal(e.write('test_partner',{'-1':ref,'-2':description,'-3':'KEEP','-16':version}),ref);
    e.check(`EXISTS(SELECT FROM test_partner WHERE ref$=${lit(ref)} AND version$=${version+1})`);
}

// Keep credentials and application values on the server. Compare even empty
// tables, all sequence positions and effective policies in the same snapshot.
export function snapshot(t,s,step) {
    const state=JSON.parse(at(t,s,`
        BEGIN ISOLATION LEVEL REPEATABLE READ;
        CREATE FUNCTION pg_temp.entries() RETURNS jsonb LANGUAGE plpgsql AS $$
        DECLARE item record; entries jsonb:='{}'; stats jsonb;
        BEGIN
            FOR item IN SELECT relname,relkind FROM pg_class WHERE relnamespace=current_schema()::regnamespace
                AND relkind IN ('r','S') LOOP
                EXECUTE format('SELECT jsonb_build_array(count(*),encode(sha256(convert_to(coalesce(
                    string_agg(to_jsonb(r)::text,chr(10) ORDER BY to_jsonb(r)::text COLLATE "C"),''''),''UTF8'')),''hex''))
                    FROM (SELECT %s FROM ONLY %I.%I) r',
                    CASE WHEN item.relkind='S' THEN 'last_value,is_called' ELSE '*' END,
                    current_schema(),item.relname) INTO stats;
                entries:=entries||jsonb_build_object(item.relname,stats);
            END LOOP;
            RETURN entries;
        END $$;
        WITH ns AS (SELECT oid,nspowner,nspacl FROM pg_namespace WHERE oid=${s.oid}),
        types AS (SELECT oid,typname,typowner,typacl,typtype FROM pg_type WHERE typnamespace=${s.oid}),
        tables AS (SELECT oid,relname,relowner,relacl,relrowsecurity,relforcerowsecurity,relkind
                   FROM pg_class WHERE relnamespace=${s.oid} AND relkind IN ('r','S'))
        SELECT jsonb_build_object(
            'schema',(SELECT to_jsonb(ns) FROM ns),
            'data',pg_temp.entries(),
            'objects',(SELECT jsonb_object_agg(relname,to_jsonb(r)-'relname') FROM tables r),
            'grants',(SELECT jsonb_object_agg(relname,privileges) FROM tables r CROSS JOIN LATERAL (
                SELECT jsonb_agg(to_jsonb(a) ORDER BY a.grantee,a.privilege_type) privileges
                FROM aclexplode(coalesce(r.relacl,acldefault(CASE WHEN r.relkind='S'
                    THEN 's'::"char" ELSE 'r'::"char" END,r.relowner))) a) g),
            'types',(SELECT jsonb_object_agg(typname,to_jsonb(t)-'typname') FROM types t),
            'labels',(SELECT jsonb_object_agg(t.typname,a.labels) FROM types t CROSS JOIN LATERAL (
                 SELECT jsonb_agg(jsonb_build_array(enumlabel,oid) ORDER BY enumsortorder) labels
                 FROM pg_enum WHERE enumtypid=t.oid) a WHERE t.typtype='e'),
            'uses',(SELECT jsonb_agg(to_jsonb(d) ORDER BY to_jsonb(d)::text) FROM pg_depend d
                 WHERE refclassid='pg_type'::regclass AND refobjid=(SELECT oid FROM types WHERE typname='a_type_typ')),
            'routines',(SELECT md5(string_agg(to_jsonb(p)::text,'' ORDER BY oid)) FROM pg_proc p WHERE pronamespace=${s.oid}),
            'policies',(SELECT jsonb_object_agg(r.relname||'.'||p.polname,jsonb_build_array(
                 polcmd,polpermissive,polroles,pg_get_expr(polqual,polrelid),pg_get_expr(polwithcheck,polrelid)))
                 FROM pg_policy p JOIN tables r ON p.polrelid=r.oid),
            'constraints',(SELECT jsonb_object_agg(conrelid::regclass::text||':'||contypid::regtype::text||':'||conname,pg_get_constraintdef(oid))
                 FROM pg_constraint WHERE connamespace=${s.oid}),
            'columns',(SELECT md5(string_agg(format('%s.%s:%s:%s',relname,attname,format_type(atttypid,atttypmod),attnotnull),
                 ',' ORDER BY relname,attnum)) FROM pg_attribute JOIN tables ON attrelid=tables.oid
                 WHERE attnum>0 AND NOT attisdropped),
            'version',(SELECT coalesce(max(pg_version),0) FROM a_runtime_publication));
        ROLLBACK;`));
    console.log('Snapshot',s.oid,step,'pg',state.version,'tables/sequences',Object.keys(state.data).length,
        'rows',Object.values(state.data).reduce((a,[b])=>a+b,0),'SHA256',digest(state));
    return state;
}

export function exact(pre,post) {
    assert.equal(digest(post),digest(pre),'Unexpected snapshot delta '+JSON.stringify(changes(pre,post)));
}

export function changes(pre,post) {
    const delta={};
    for(const key of Object.keys(pre)){
        if(digest(pre[key])===digest(post[key]))continue;
        delta[key]=pre[key] && typeof pre[key]==='object' && !Array.isArray(pre[key])?
            [...new Set([...Object.keys(pre[key]),...Object.keys(post[key]??{})])]
                .filter(k=>JSON.stringify(pre[key][k])!==JSON.stringify(post[key]?.[k])):true;
    }
    return delta;
}

export function added(pre,post) {
    const labels=post.labels.a_type_typ;
    if(pre.labels.a_type_typ[18]?.[0]==='md_exchange_plan'){
        const without=structuredClone(post);
        assert.deepEqual(without.labels.a_type_typ.splice(19,2).map(([name])=>name),['md_chart_of_accounts','md_accounting_register']);
        exact(pre,without);
        return;
    }
    assert.equal(labels[18][0],'md_exchange_plan');
    assert.equal(labels.length,pre.labels.a_type_typ.length+1);
    const without=structuredClone(post);
    without.labels.a_type_typ.splice(18,1);
    exact(pre,without);
    console.log('Only enum label added',labels[18], 'old label OIDs',pre.labels.a_type_typ.map(l=>l[1]));
}
