import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {parse} from '../../../node_modules/@babel/parser/lib/index.js';
import {LauncherPaths} from '../../tooling/launcher-paths.ts';
import {selectedBuildIntent} from '../../tooling/startup-selection.ts';
import {runtimeSelectionRequests,runtimeRunScope,runtimeActionRequest,assertRuntimeActionRequest,runtimeActivationPlan,assertScopeObservation} from '../../tooling/runtime-scope.ts';

function main(){
    assert.equal(process.argv.length,2,'No live target or execution arguments accepted');
    const source=new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));assert.equal(source.root,fs.realpathSync(process.cwd()));source.dependencyPaths();
    const directoryPresence=()=>Object.fromEntries(['secrets','.local/launcher'].map(relative=>[relative,fs.existsSync(source.file(relative))]));
    const presenceBefore=directoryPresence();
    const before=source.inputs(),base='.local/verification/runtime-scope-'+randomUUID();source.mkdir(base);
    const runId='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222';
    const database={host:'localhost',port:5432,name:'typeser_dev'},checks=[],vectors=[];
    function fixture(name,change=()=>{}){
        const root=source.mkdir(base+'/'+name);
        fs.mkdirSync(path.join(root, 'common-resources'));
        for(const file of ['pom.xml','common-resources/typeser-demo-apps.json'])fs.writeFileSync(path.join(root,file),fs.readFileSync(source.file(file)),{flag:'wx'});
        const paths=new LauncherPaths(root),registry=paths.read('common-resources/typeser-demo-apps.json');change(registry);fs.writeFileSync(paths.file('common-resources/typeser-demo-apps.json'),JSON.stringify(registry));return paths;
    }
    function request(paths,configurations,actions=['start'],target=database){return runtimeActionRequest(paths,runtimeRunScope(paths,{runId,configurations,database:target}),requestId,actions);}
    function project(plan){return Object.fromEntries(['scopeId','runScopeId','actionId','runId','configurations','applications','fullExpectedSchemas','fullExpectedEntryIds','activeEntryIds','permittedInsertSchemaIds','permittedInsertEntryIds','destinations'].map(key=>[key,plan[key]]));}
    function vector(id,paths,wire,ok=true,code=null,expectedRunId=runId){
        let summary;
        if(ok)summary=project(runtimeActivationPlan(paths,assertRuntimeActionRequest(paths,JSON.parse(wire),expectedRunId)));
        else assert.throws(()=>runtimeActivationPlan(paths,assertRuntimeActionRequest(paths,JSON.parse(wire),expectedRunId)),error=>!error.message.includes('SYNTHETIC-SECRET'));
        vectors.push({id,root:paths.root,expectedRunId,wire,ok,code,summary});
    }
    const bundled = fixture('bundled');
    for(const [configurations,count,buildCount] of [[['empty_template'],3,2],[['demo_typeser'],4,3],[['empty_template','demo_typeser'],7,5]]){
        const input=request(bundled,configurations,['check','bootstrap','start','first-publication']),plan=runtimeActivationPlan(bundled,input);
        assert.equal(plan.applications.length,count);assert.equal(plan.browserBuilds.length,buildCount);assert.equal(plan.fullExpectedSchemas.length,2);assert.equal(plan.fullExpectedEntryIds.length,8);
        assert.deepEqual(plan.permittedInsertSchemaIds,[...configurations].sort());assert.equal(plan.activeEntryIds.length,count+1);
        const build=selectedBuildIntent(bundled,{actions:['build'],configurations,tools:{node:'C:/explicit/node.exe',java:'C:/explicit/jdk/bin/java.exe',maven:'C:/explicit/maven/bin/mvn.cmd'},database:null});
        assert.deepEqual(input.run.scope,build.scope);assert.equal(plan.startupSchemaMode,'require-existing');assert.equal(plan.refreshSchemaMode,'require-existing');
        vector('selected-'+configurations.join('-'),bundled,JSON.stringify(input));checks.push({case:'exact selected dev scope and complete expected registry',configurations,applications:count,browserBuilds:buildCount,rootIncludedSeparately:true});
    }
    for (const shared of [true, false]) {
        const paths = fixture(shared ? 'shared-database' : 'separate-database');
        const model = paths.read('common-resources/typeser-demo-apps.json');
        function deployment(schema) {
            return {...model, schemas: {[schema]:model.schemas[schema]},
                applications:Object.fromEntries(Object.entries(model.applications).filter(([,app])=>app.schema===schema))};
        }
        const local = deployment('demo_typeser');
        local.environments = {dev:{...model.environments.dev, database:shared ? model.environments.dev.database : 'other'}};
        fs.writeFileSync(paths.file('common-resources/typeser-demo-apps.json'),JSON.stringify(deployment('empty_template')));
        paths.writeNew('common-resources/typeser-apps.json',local);
        if (!shared) {
            assert.throws(() => request(paths,['demo_typeser'],['bootstrap']), /Conflicting environment dev/);
            checks.push({case:'different databases for one environment are refused',pass:true});
            continue;
        }
        for (const schema of ['empty_template', 'demo_typeser']) {
            const input = request(paths,[schema],['bootstrap'],{...database,name:'customer_database'});
            const plan = runtimeActivationPlan(paths,input);
            assert.deepEqual(plan.fullExpectedSchemas,['demo_typeser','empty_template']);
            assert.deepEqual(plan.permittedInsertSchemaIds,[schema]);
            assert.deepEqual(plan.permittedInsertEntryIds,plan.activeEntryIds);
            assert.equal(plan.fullExpectedEntryIds.length,8);
            vector(`databases-${shared}-${schema}`,paths,JSON.stringify(input));
        }
        checks.push({case:'shared registration catalog, selected writes only',pass:true});
    }
    const startup=request(source,['demo_typeser']),later=runtimeActionRequest(source,startup.run,'33333333-3333-4333-8333-333333333333',['first-publication']);
    assert.deepEqual(later.run,startup.run);assert.notEqual(later.actionId,startup.actionId);assert.equal(runtimeActivationPlan(source,startup).permittedInsertSchemaIds.length,0);
    const otherRun=runtimeRunScope(source,{runId:'44444444-4444-4444-8444-444444444444',configurations:['demo_typeser'],database});assert.equal(otherRun.scope.scopeId,startup.run.scope.scopeId);assert.notEqual(otherRun.runScopeId,startup.run.runScopeId);
    vector('later-first-publication-same-run',source,JSON.stringify(later));checks.push({case:'stable run separate from action request and build-run identity',pass:true});
    const observation={runId,runScopeId:startup.run.runScopeId,scopeId:startup.run.scope.scopeId,registrySha256:startup.run.scope.registrySha256,configurations:startup.run.scope.configurations};assertScopeObservation(startup.run,observation);assertScopeObservation(later.run,observation);
    for(const key of ['runId','runScopeId','scopeId','registrySha256','configurations'])assert.throws(()=>assertScopeObservation(startup.run,{...observation,[key]:key==='configurations'?['empty_template']:'changed'}),/runtime_observation_mismatch/);
    checks.push({case:'stable observation identity; later action does not replace startup identity',refusals:5});
    for(const actions of [['check'],['settings'],['build'],['start']]){
        const plan=runtimeActivationPlan(source,request(source,['empty_template'],actions,null));assert.equal(plan.permittedInsertSchemaIds.length,0);assert.equal(plan.permittedInsertEntryIds.length,0);assert.equal(plan.destinations.length,0);assert.equal(plan.execution,'not_implemented');assert.equal(plan.quickStartReady,false);
    }checks.push({case:'independent actions imply no bootstrap, destination stage or execution',pass:true});
    const prerequisiteMatrix=[
        [['check'],true,true],[['settings'],true,false],[['build'],false,false],[['bootstrap'],true,true],[['start'],true,true],[['first-publication'],true,true],
        [['settings','build'],true,false],[['build','start'],true,true],[['settings','start'],true,true],
        [['settings','bootstrap'],true,true],[['build','first-publication'],true,true],[['check','settings','build'],true,true]
    ];
    for(const [actions,selection,connection]of prerequisiteMatrix){
        const plan=runtimeActivationPlan(source,request(source,['empty_template'],actions,null));
        assert.equal(plan.requiresDatabaseSelection,selection,actions.join(','));assert.equal(plan.requiresDatabaseConnection,connection,actions.join(','));
        assert.equal(plan.databaseSelected,false);assert.equal(Object.hasOwn(plan,'requiresExistingDatabase'),false);assert.equal(plan.execution,'not_implemented');
    }
    checks.push({case:'B1-R1 separate database selection and connection prerequisites',cases:prerequisiteMatrix.length,singleActions:6,mixedActions:6,settingsOnlyConnects:false});
    {
        const pairs=[
            {action:'check',requestId:'22222222-2222-4222-8222-222222222222'},
            {action:'settings',requestId:'33333333-3333-4333-8333-333333333333'},
            {action:'build',requestId:'44444444-4444-4444-8444-444444444444'},
            {action:'bootstrap',requestId:'55555555-5555-4555-8555-555555555555'},
            {action:'start',requestId:'66666666-6666-4666-8666-666666666666'},
            {action:'first-publication',requestId:'77777777-7777-4777-8777-777777777777'}
        ];
        const selection=(configurations,actions,target=database)=>({configurations,actions,tools:{node:null,java:null,maven:null},database:target});
        const accesses=[];
        const registryOnly=new Proxy(source,{get(target,key){
            if(key==='root')return target.root;
            if(['read','file','digest'].includes(key))return relative=>{
                assert.ok(['common-resources/typeser-demo-apps.json','common-resources/typeser-apps.json'].includes(relative)||/^solutions\/[a-z0-9_-]+\/typeser-apps\.json$/.test(relative));
                accesses.push(key);return target[key](relative);
            };
            throw new Error('Unexpected effect or private-path access during request preparation');
        }});
        for(const configurations of [['empty_template'],['demo_typeser'],['empty_template','demo_typeser']]){
            const selected=selection(configurations,pairs.map(pair=>pair.action).reverse());
            const prepared=runtimeSelectionRequests(registryOnly,selected,runId,[...pairs].reverse());
            assert.deepEqual(prepared.map(value=>value.actions),pairs.map(pair=>[pair.action]));
            for(const [index,value]of prepared.entries()){
                assert.deepEqual(value.run,prepared[0].run);assert.equal(value.requestId,pairs[index].requestId);
                assert.deepEqual(value,runtimeActionRequest(source,prepared[0].run,pairs[index].requestId,[pairs[index].action]));
                const plan=runtimeActivationPlan(source,value);assert.deepEqual(plan.configurations,[...configurations].sort());
                assert.deepEqual(plan.permittedInsertSchemaIds,pairs[index].action==='bootstrap'?[...configurations].sort():[]);
                assert.equal(plan.execution,'not_implemented');assert.equal(plan.quickStartReady,false);
            }
        }
        assert.ok(accesses.length>0);assert.deepEqual(new Set(accesses),new Set(['file','read','digest']));
        checks.push({case:'C1 canonical single-action requests for empty/demo/both through actual B1 owners; equal validated run values, explicit registry reads only',selections:3,requests:18});
        const startOnly=runtimeSelectionRequests(registryOnly,selection(['empty_template'],['start']),runId,[pairs[4]]);
        assert.equal(startOnly.length,1);assert.deepEqual(startOnly[0].actions,['start']);assert.deepEqual(runtimeActivationPlan(source,startOnly[0]).permittedInsertSchemaIds,[]);
        const notConnected=runtimeSelectionRequests(registryOnly,selection(['empty_template'],['build','settings'],null),runId,[pairs[2],pairs[1]]);
        assert.deepEqual(notConnected.map(value=>value.actions),[['settings'],['build']]);
        assert.ok(notConnected.every(value=>runtimeActivationPlan(source,value).requiresDatabaseConnection===false));
        const declaredMissing=runtimeSelectionRequests(registryOnly,selection(['empty_template'],['bootstrap'],null),runId,[pairs[3]])[0];
        assert.equal(runtimeActivationPlan(source,declaredMissing).requiresDatabaseSelection,true);assert.equal(runtimeActivationPlan(source,declaredMissing).databaseSelected,false);
        assert.deepEqual(runtimeSelectionRequests(registryOnly,null,'unused-on-cancel',[]),[]);
        const all=selection(['empty_template'],pairs.map(pair=>pair.action));
        const invalid=[pairs.slice(1),[...pairs,pairs[0]],[...pairs.slice(0,-1),{...pairs[5],requestId:pairs[0].requestId}],
            [...pairs,{action:'absent',requestId:requestId}],[...pairs.slice(0,-1),{action:'first-publication'}],
            [...pairs.slice(0,-1),{...pairs[5],password:'SYNTHETIC-SECRET'}],
            [...pairs.slice(0,-1),{...pairs[5],requestId:'SYNTHETIC-SECRET'}],null,['SYNTHETIC-SECRET']];
        for(const bad of invalid)assert.throws(()=>runtimeSelectionRequests(registryOnly,all,runId,bad),error=>error.message==='runtime_request_pairs_invalid');
        assert.throws(()=>runtimeSelectionRequests(registryOnly,selection(['empty_template'],['start']),runId,pairs),/runtime_request_pairs_invalid/);
        assert.throws(()=>runtimeSelectionRequests(registryOnly,null,runId,[pairs[0]]),/runtime_request_pairs_invalid/);
        assert.throws(()=>runtimeSelectionRequests(registryOnly,all,'invalid-run',pairs),/runtime_run_invalid/);
        const drifted=fixture('c1-closed-run'),closed=runtimeSelectionRequests(drifted,selection(['empty_template'],['start']),runId,[pairs[4]])[0];
        const otherRoot=fixture('c1-other-root');assert.throws(()=>assertRuntimeActionRequest(otherRoot,closed,runId),/runtime_scope_mismatch/);
        fs.appendFileSync(drifted.file('common-resources/typeser-demo-apps.json'),'\n');assert.throws(()=>assertRuntimeActionRequest(drifted,closed,runId),/runtime_scope_mismatch/);
        checks.push({case:'C1 exact pairs, no implicit bootstrap, cancellation and settings/build without connections; closed run/root/registry guards retained',pairRefusals:11});
        const renamed=fixture('c1-late-destinations',registry=>{registry.applications['empty.portal']=registry.applications['empty_template.app'];delete registry.applications['empty_template.app'];});
        for(const action of ['build','start']){
            const prepared=runtimeSelectionRequests(renamed,selection(['empty_template'],[action]),runId,pairs.filter(pair=>pair.action===action));
            assert.equal(runtimeActivationPlan(renamed,prepared[0]).destinations.length,0);
        }
        const publication=runtimeSelectionRequests(renamed,selection(['empty_template'],['first-publication']),runId,[pairs[5]])[0];
        assert.throws(()=>runtimeActivationPlan(renamed,publication),/first_start_destination_contract_mismatch/);
        const late=runtimeActionRequest(source,startOnly[0].run,pairs[5].requestId,['first-publication']);assert.deepEqual(late.run,startOnly[0].run);
        checks.push({case:'C1 destinations stay late and owning; preparation never widens startup or executes publication',pass:true});
    }
    const original=request(source,['empty_template']);
    const reordered=structuredClone(original);reordered.run.scope=Object.fromEntries(Object.entries(reordered.run.scope).reverse());reordered.run=Object.fromEntries(Object.entries(reordered.run).reverse());
    vector('reordered-object-keys',source,JSON.stringify(reordered));vector('numeric-one-point-zero',source,JSON.stringify(original).replaceAll('"format":1','"format":1.0'));
    const changes=[['format-string',value=>value.format='1'],['run-format-string',value=>value.run.format='1'],['scope-format-string',value=>value.run.scope.format='1'],
        ['format-fraction',value=>value.format=1.5],['scope-format-fraction',value=>value.run.scope.format=1.5],['port-string',value=>value.run.database.port='5432'],['port-fraction',value=>value.run.database.port=5432.5],['extra-credential',value=>value.password='SYNTHETIC-SECRET']];
    for(const [name,change]of changes){const bad=structuredClone(original);change(bad);vector(name,source,JSON.stringify(bad),false,'runtime_intent_invalid');}
    const badScope=structuredClone(original);badScope.run.scope.applications=['empty_template.app'];vector('caller-selected-incomplete-applications',source,JSON.stringify(badScope),false,'runtime_scope_mismatch');
    vector('wrong-runtime-run',source,JSON.stringify(original),false,'runtime_run_mismatch','55555555-5555-4555-8555-555555555555');
    checks.push({case:'same canonical JSON regardless of key order; scalar coercion/fraction/credential/identity refusals',negativeVectors:10,numericOnePointZeroAccepted:true});
    const unicode=fixture('Unicode Ж_日本語');vector('unicode-and-spaces-root',unicode,JSON.stringify(request(unicode,['demo_typeser'],['start'])));checks.push({case:'physical Unicode and spaces root with Windows backslashes',root:unicode.root});
    const missing=fixture('missing-primary',registry=>{registry.applications['empty.portal']=registry.applications['empty_template.app'];delete registry.applications['empty_template.app'];});
    for(const actions of [['build'],['check'],['settings'],['start']])assert.equal(runtimeActivationPlan(missing,request(missing,['empty_template'],actions)).destinations.length,0);
    vector('missing-primary-is-irrelevant-to-check',missing,JSON.stringify(request(missing,['empty_template'],['check'])));
    vector('missing-primary-refuses-publication',missing,JSON.stringify(request(missing,['empty_template'],['first-publication'])),false,'first_start_destination_contract_mismatch');
    const ambiguous=fixture('ambiguous-dba',registry=>{const entry=structuredClone(registry.applications['empty_template.dba']);entry.targets.dev.entryPointId=15230;registry.applications['empty.other_dba']=entry;});
    vector('ambiguous-dba-refuses-publication',ambiguous,JSON.stringify(request(ambiguous,['empty_template'],['first-publication'])),false,'first_start_destination_contract_mismatch');
    checks.push({case:'first-publication naming and unique DBA stage; no naming fallback or extra prerequisite on other actions',pass:true});
    const drift=fixture('registry-drift'),driftRequest=request(drift,['empty_template']);fs.appendFileSync(drift.file('common-resources/typeser-demo-apps.json'),'\n');assert.throws(()=>runtimeActivationPlan(drift,driftRequest),/runtime_scope_mismatch/);checks.push({case:'full registry byte drift refused',pass:true});
    for(const [id,mutate] of [['duplicate-action',value=>value.actions.push('start')],['unknown-action',value=>value.actions=['install']],['duplicate-config',value=>value.configurations.push('empty_template')],['unknown-config',value=>value.configurations=['absent']]]){
        const value={runId,configurations:['empty_template'],actions:['start'],database};mutate(value);
        assert.throws(()=>runtimeActionRequest(source,runtimeRunScope(source,{runId:value.runId,configurations:value.configurations,database:value.database}),requestId,value.actions));checks.push({case:'closed request '+id,pass:true});
    }
    for(const file of ['src/tooling/startup-selection.ts','src/tooling/runtime-scope.ts']){
        const ast=parse(fs.readFileSync(source.file(file),'utf8'),{sourceType:'module',plugins:['typescript']});assert.equal(ast.program.body.some(node=>node.type==='VariableDeclaration'||node.type==='ExportNamedDeclaration'&&node.declaration?.type==='VariableDeclaration'),false);
    }checks.push({case:'no new module/global variables including const',pass:true});
    assert.deepEqual(source.inputs(),before);const presenceAfter=directoryPresence();assert.deepEqual(presenceAfter,presenceBefore);
    checks.push({case:'B1-R2 protected-directory presence unchanged without reading private contents',before:presenceBefore,after:presenceAfter,privateContentsRead:false});
    source.writeNew(base+'/vectors.json',vectors);source.writeNew(base+'/result.json',{status:'PASS',checks,sourceInputsUnchanged:true,protectedDirectoryPresence:{before:presenceBefore,after:presenceAfter},vectorCount:vectors.length,javaCrossLanguage:'NOT_RUN_BY_THIS_NODE_SCRIPT',execution:'staged_unwired_source_only',springOrJdbcOrSql:false,liveAcceptance:false});
    console.log(JSON.stringify({status:'PASS',checks:checks.length,vectors:vectors.length,result:source.file(base+'/result.json'),vectorFile:source.file(base+'/vectors.json'),liveAcceptance:false}));
}
main();
