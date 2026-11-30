import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {parse} from '../../../node_modules/@babel/parser/lib/index.js';

async function main() {
    const source=readFileSync(new URL('../../platform/configurator/save-to-pg.ts',import.meta.url),'utf8');
    const ast=parse(source,{sourceType:'module',plugins:['typescript']});
    const declarations=ast.program.body.filter(n=>n.type==='ExportNamedDeclaration'&&['ConfigurationSaveError$','saveConfigurationToPg'].includes(n.declaration?.id?.name));
    assert.equal(declarations.length,2);
    const code=stripTypeScriptTypes(declarations.map(n=>source.slice(n.declaration.start,n.declaration.end)).join('\n')+'\n({saveConfigurationToPg})');
    const payload=Object.freeze({schema_name:'fixture_b',configuration_saved:Object.freeze([])});
    const calls=[];let response={ok:1,publication_outcome:'committed'};let synchronizeFailure=false;
    const sourceResults=[];let reportFailure=false;
    const context={__IS_DEV__:true,console_log:()=>{},buildPostgresConfigurationPayload$:()=>({payload$:payload,dynamicQueryValueRoleByKey$:new Map()}),
        fetchPost:async (url,body)=>{calls.push({url,body});return response;},dynamicViewSourceUpdates$:()=>[{}],
        publicationSourceResult$:async(evidence,outcome)=>{sourceResults.push(outcome);if(reportFailure)throw new Error('source reply lost');},
        saveDynamicViewInitializersToTs$:async()=>{if(synchronizeFailure)throw new Error('TS fixture failure');}};
    const api=runInNewContext(code,context);
    await api.saveConfigurationToPg({}, payload.schema_name, {firstPublicationOnly$:true,firstStartRun$:'run-public-id'});
    assert.equal(calls[0].url,'dba/conf-save?first_publication_only=1&first_start_run=run-public-id');assert.equal(calls[0].body,payload);assert.equal(Object.hasOwn(payload,'first_publication_only'),false);
    response={ok:0,er:'Network error'};
    await assert.rejects(api.saveConfigurationToPg({}, payload.schema_name, {firstPublicationOnly$:true}),e=>e.publication_outcome$==='commit_unknown');
    response={ok:0,er:'initializer refused',publication_outcome:'rolled_back'};
    await assert.rejects(api.saveConfigurationToPg({}, payload.schema_name, {firstPublicationOnly$:true}),e=>e.publication_outcome$==='rolled_back');
    response={ok:1};await assert.rejects(api.saveConfigurationToPg({}, payload.schema_name, {firstPublicationOnly$:true}),e=>e.publication_outcome$==='commit_unknown');
    response={ok:1,publication_outcome:'committed_snapshot_failed'};assert.equal((await api.saveConfigurationToPg({}, payload.schema_name, {firstPublicationOnly$:true})).publication_outcome,'committed_snapshot_failed');
    response={ok:1,publication_outcome:'committed'};synchronizeFailure=true;
    await assert.rejects(api.saveConfigurationToPg({}, payload.schema_name, {firstPublicationOnly$:true}),e=>e.publication_outcome$==='committed_ts_sync_failed');
    assert.equal(calls.length,6,'Each action invokes the transport exactly once, including failures');
    response={ok:1,publication_outcome:'committed',publication_evidence_id:'evidence',publication_run_id:'run'};
    await assert.rejects(api.saveConfigurationToPg({}, payload.schema_name),e=>e.publication_outcome$==='committed_ts_sync_failed');assert.equal(sourceResults.at(-1),'committed_ts_sync_failed');
    synchronizeFailure=false;reportFailure=true;
    await assert.rejects(api.saveConfigurationToPg({}, payload.schema_name),e=>e.publication_outcome$==='committed_source_confirmation_unknown');
    reportFailure=false;await api.saveConfigurationToPg({}, payload.schema_name);assert.equal(sourceResults.at(-1),'synchronized');assert.equal(calls.length,9);
    const routeSource=readFileSync(new URL('../../platform/configurator/quick-start-publication.ts',import.meta.url),'utf8');
    const routeAst = parse(routeSource, {sourceType:'module',plugins:['typescript']});
    const functions = routeAst.program.body.map(node => node.declaration)
        .filter(node => ['firstStartNavigation$', 'firstStartPublication$'].includes(node?.id?.name));
    assert.equal(functions.length, 2);
    const routeCode = functions.map(node => routeSource.slice(node.start, node.end)).join('\n');
    const runId = '00000000-0000-0000-0000-000000000001';
    let phase = 'confirmed', saves = 0;
    let directive = {ok:1, action:'reuse'};
    const ErrorType=runInNewContext(stripTypeScriptTypes(source.slice(declarations[0].declaration.start,declarations[0].declaration.end))+'\n(ConfigurationSaveError$)');
    const first=runInNewContext(stripTypeScriptTypes(routeCode)+'\n(firstStartPublication$)',{
        URL,__IS_DEV__:true,__DEV_TOKEN__:'fixture-capability',ConfigurationSaveError$:ErrorType,buildPostgresConfigurationPayload$:()=>({payload$:payload}),
        fetch:async(url, options) => {
            assert.deepEqual(JSON.parse(options.body), {runId, payload});
            if (url === '/api/dba/first-start/status') return {ok:true, json:async() => ({
                ok:1, runId, schema:payload.schema_name,
                preparation:{phase, completedSourceStep:phase === 'confirmed' ? '' : 'sites', code:''},
                publication:{confirmed:phase !== 'sites_done', observedInRun:phase === 'complete'},
            })};
            assert.equal(url, '/api/dba/first-start');
            return {ok:true, json:async() => directive};
        },
        saveConfigurationToPg:async(_configuration, schema, options) => {
            assert.equal(schema, payload.schema_name);
            assert.equal(options.firstPublicationOnly$, true);
            assert.equal(options.firstStartRun$, runId);
            saves++; phase = 'complete'; return {publication_outcome:'committed'};
        }});
    assert.equal((await first({},payload.schema_name,runId,{})).code$, 'already_confirmed'); assert.equal(saves,0);
    directive={ok:0,code:'unproven',publication_outcome:'reconcile_required'};
    await assert.rejects(first({},payload.schema_name,runId,{}), error => error.publication_outcome$ === 'reconcile_required'); assert.equal(saves,0);
    phase='sites_done';
    assert.equal((await first({},payload.schema_name,runId,{},undefined,runId+'/'+payload.schema_name+'/sites')).code$, 'confirmed_current');
    assert.equal(saves,1);
    console.log(JSON.stringify({status:'PASS',checks:12,database:'not_connected',evidence:'actual exported save/registered first-start functions; transport/materializer/TS IO boundaries'}));
}
await main();
