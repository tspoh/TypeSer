import fs from 'node:fs/promises';
import {checkWarehousePublication} from '../runtime/demo-feature-publication-oracle.mjs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {devClassSourcePlugin} from '../../tooling/vite-dev-class-source.ts';
import {checkRequestWidgetSession} from './request-widget-session.mjs';

async function main() {
    assert.equal(process.argv.length, 2, 'This autonomous source check accepts no live target');
    const root = await fs.realpath(process.cwd());
    assert.equal(root, await fs.realpath(fileURLToPath(new URL('../../../', import.meta.url))));
    const base = path.join(root, '.local/verification'); await fs.mkdir(base, {recursive: true});
    assert.equal(await fs.realpath(base), base);
    const fixture = await fs.mkdtemp(path.join(base, 'demo-mcp spaces-'));
    const report = {status: 'RUNNING', fixtureRoot: fixture, nodeVersion: process.version, liveOperations: false};
    function hash(source) {return createHash('sha256').update(source).digest('hex');}
    async function source(relative) {
        assert.ok(!relative.split(/[\\/]/).some(part => part.startsWith('.')));
        const file = path.resolve(root, relative); assert.ok(file.startsWith(root + path.sep));
        assert.equal(await fs.realpath(file), file); return fs.readFile(file, 'utf8');
    }
    async function writeNew(relative, value) {
        const file = path.resolve(fixture, relative); assert.ok(file.startsWith(fixture + path.sep));
        assert.equal(await fs.realpath(path.dirname(file)), path.dirname(file));
        await fs.writeFile(file, value, {flag: 'wx'});
    }

    function context() {
        const document = {nodeType: 9, addEventListener() {}, removeEventListener() {}};
        function element(tag = 'div') {return {nodeType: 1, tagName: tag.toUpperCase(), nodeName: tag.toUpperCase(), ownerDocument: document,
            style: {}, setAttribute() {}, removeAttribute() {}, addEventListener() {}, removeEventListener() {}, appendChild() {}, removeChild() {},
            classList: {add() {}, remove() {}, contains() {return false;}, toggle() {}}};}
        const rootElement = element(); document.body = element('body'); document.documentElement = element('html'); document.createElement = element;
        document.getElementById = id => {assert.equal(id, 'root'); return rootElement;};
        const window = {document, location: new URL('http://fixture.invalid/'), addEventListener() {}, removeEventListener() {}, open() {}, close() {},
            getComputedStyle() {return {};}, navigator: {userAgent: 'source-only'}, matchMedia() {return {matches: false, addEventListener() {}, removeEventListener() {}};}};
        document.defaultView = window; const storage = {getItem() {return null;}, setItem() {}, removeItem() {}};
        return vm.createContext({window, self: window, document, navigator: window.navigator, sessionStorage: storage, localStorage: storage,
            console, URL, URLSearchParams, TextEncoder, TextDecoder, AbortController, Blob, performance, structuredClone, crypto: globalThis.crypto,
            setTimeout, clearTimeout, queueMicrotask, fetch() {throw new Error('Network forbidden');}});
    }
    try {
        const entry = path.join(fixture, 'metadata.tsx');
        await writeNew('metadata.tsx', `
import {initMetadata} from 'src/platform/metadata/metadata-init';
import {md_catalog, md_memory_object, attr_ref, attr_standard, sys_string, sys_string100, sys_integer, sys_sql_library} from 'src/platform/metadata/metadata';
import {md_api_service, md_api_operation} from 'src/platform/metadata/api-service';
import * as md$ from 'solutions.demo/demo_typeser/md';
import {forms} from 'solutions.demo/demo_typeser/md-forms';
import {buildPostgresConfigurationPayload$} from 'src/platform/configurator/save-to-pg';
export function run$() {
    initMetadata(md$.configuration, true, forms);
    const checks$ = [];
    function expect$(value$, message$) {if (!value$) throw new Error(message$);checks$.push(message$);}
    const sites$ = value$ => [...value$.sites$].map(row$ => row$.value$);
    expect$(md$.app_user.code$ === 1 && Object.getPrototypeOf(md$.app_user) === md_catalog && Object.hasOwn(md$.app_user.fields_$,'description$') && md$.app_user.fields_$.description$.metadata_$ === attr_standard, 'Full reserved user class');
    expect$(md$.demo_request_permission.code$ === 2086 && sites$(md$.demo_request_permission).length === 0 && md$.demo_request_permission.adjust_value$().can_edit_requests$ === false && !('can_edit_requests$' in md$.app_user.fields_$), 'Private permission remains separate and false by default');
    const dtos$ = [md$.mcp_get_request_input,md$.mcp_create_request_input,md$.mcp_request_result];
    expect$(dtos$.every(type$ => Object.getPrototypeOf(type$) === md_memory_object && type$.parent_$ === md$.configuration && sites$(type$).length === 1 && sites$(type$)[0] === md$.app_site.integration$), 'Direct business DTOs belong to integration');
    expect$([md$.mcp_get_request_input,md$.mcp_create_request_input,md$.mcp_request_result,md$.site_http_request,md$.site_http_response,md$.api_service,md$.api_operation].map(type$ => type$.code$).join(',') === '2088,2089,2090,2091,2092,2093,2094', 'Completed new class identities');
    expect$(md$.mcp_get_request_input.fields_$.request$.metadata_$ === attr_ref && md$.mcp_get_request_input.fields_$.request$.value_type$ === md$.demo_request && md$.mcp_request_result.fields_$.request$.value_type$ === md$.demo_request && md$.mcp_request_result.fields_$.status$.value_type$ === md$.demo_request_state && md$.mcp_request_result.fields_$.requester$.value_type$ === md$.app_user, 'Business DTOs retain actual reference class tokens');
    expect$(Object.keys(md$.mcp_create_request_input.fields_$).join(',') === 'title$' && md$.mcp_create_request_input.fields_$.title$.value_type$ === sys_string100 && md$.mcp_request_result.fields_$.title$.value_type$ === sys_string100, 'Create input contains only the bounded title');
    expect$(Object.getPrototypeOf(md$.api_service) === md_api_service && Object.getPrototypeOf(md$.api_operation) === md_api_operation && md$.api_operation.parent_$ === md$.configuration, 'Operations use owning API containers');
    const operations$ = Object.values(md$.api_operation.values_$).sort((left$, right$) => left$.code$ - right$.code$);
    expect$(operations$.map(value$ => value$.code$).join(',') === '12,13,87,88' && operations$.every((value$, index$) => value$ === [md$.api_operation.get_request$, md$.api_operation.create_request$, md$.api_operation.open_request_widget$, md$.api_operation.authorize_request_widget$][index$]), 'Request tools and widget operations have unique stable identities');
    expect$(operations$.every(value$ => value$.service$ === md$.api_service.requests$) && sites$(md$.api_service.requests$).length === 1 && sites$(md$.api_service.requests$)[0] === md$.app_site.integration$, 'Service admission remains integration-only');
    expect$(operations$.slice(0,2).every(value$ => value$.out_type$ === md$.mcp_request_result) && operations$.slice(2).every(value$ => value$.in_type$ === md$.demo_widget_input && value$.out_type$ === md$.demo_widget_result), 'Request and widget operations bind their own typed contracts');
    expect$(operations$[2].ui_resource$ === md$.demo_api_resource.requests$ && !operations$[2].app_only$ && operations$[3].app_only$ && operations$[3].ui_resource$ !== md$.demo_api_resource.requests$, 'Only the opening tool owns the UI resource and only the app may approve the session');
    expect$(md$.api_operation.get_request$.in_type$ === md$.mcp_get_request_input && md$.api_operation.create_request$.in_type$ === md$.mcp_create_request_input, 'Input class identities are exact');
    expect$(Object.values(md$.site_http_request.fields_$).map(field$ => field$.name$).join(',') === 'method$,path$,query$,origin$,headers$,body$' && Object.values(md$.site_http_request.fields_$).every(field$ => field$.value_type$ === sys_string), 'HTTP request uses the exact unrestricted string envelope');
    expect$(Object.values(md$.site_http_response.fields_$).map(field$ => field$.name$).join(',') === 'status$,headers$,body$,cookies$' && md$.site_http_response.fields_$.status$.value_type$ === sys_integer && ['headers$','body$','cookies$'].every(name$ => md$.site_http_response.fields_$[name$].value_type$ === sys_string), 'HTTP response uses the exact owning envelope');
    expect$([md$.site_http_request,md$.site_http_response,md$.trigger.mcp$].every(value$ => sites$(value$).length === 2 && sites$(value$)[0] === md$.app_site.admin$ && sites$(value$)[1] === md$.app_site.integration$), 'HTTP handler admits admin/auth and integration only');
    expect$(md$.trigger.mcp_install$.code$ === 9 && md$.trigger.mcp_install$.sql_library$ === sys_sql_library.mcp$ && md$.trigger.mcp_finalize$.code$ === 10 && md$.trigger.mcp_finalize$.sql_library$ === sys_sql_library.mcp_finalize$ && md$.trigger.mcp$.code$ === 11, 'Owning install and finalize library phases');
    expect$(md$.trigger.mcp$.in_type$ === md$.site_http_request && md$.trigger.mcp$.out_type$ === md$.site_http_response, 'HTTP handler uses the typed envelope');
    return {checks:checks$,sites:{admin:md$.app_site.admin$.ref_guid_$,app:md$.app_site.app$.ref_guid_$,integration:md$.app_site.integration$.ref_guid_$},payload:buildPostgresConfigurationPayload$(md$.configuration,'demo_typeser',[]).payload$};
}
`);
        const built = await build({root, plugins:[devClassSourcePlugin({sourceRoot:root,ideaProject:'mcp-fixture'}).plugin], configFile: false, envFile: false, logLevel: 'error',
            resolve: {alias: [{find: 'solutions.demo', replacement: path.join(root,'solutions.demo')}, {find: 'src', replacement: path.join(root, 'src')}]},
            define: {__IS_DEV__: '1', __DEV_TOKEN__: '""', 'import.meta.env.TYPESER_ENVIRONMENT': '"dev"', 'process.env.NODE_ENV': '"production"'},
            build: {write: false, minify: false, target: 'esnext', rolldownOptions: {output: {keepNames: true}}, lib: {entry, name: 'DemoMcpCheck', formats: ['iife']}}});
        const code = [built].flat().flatMap(item => item.output).find(item => item.type === 'chunk' && item.isEntry).code;
        const sandbox = context(); vm.runInContext(code, sandbox, {timeout: 20000});
        const metadata = JSON.parse(JSON.stringify(sandbox.DemoMcpCheck.run$())), payload = metadata.payload, sql = payload.trigger_dispatch_sql;
        const matches = [...sql.matchAll(/FROM jsonb_array_elements\('((?:''|[^'])*)'::jsonb\) WITH ORDINALITY AS published\(tool, ordinal\)/g)];
        assert.equal(matches.length, 1);
        const tools = JSON.parse(matches[0][1].replaceAll("''", "'")).sort((left, right) => left.code - right.code);
        assert.deepEqual(tools.map(tool => tool.name), ['get_request', 'create_request', 'open_request_widget', 'authorize_request_widget']);
        assert.deepEqual(tools.map(tool => tool.code), [12, 13, 87, 88]);
        assert.deepEqual(tools.filter(tool => tool.appOnly).map(tool => tool.name), ['authorize_request_widget']);
        assert.ok(tools.every(tool => tool.sites.length === 1 && tool.sites[0] === metadata.sites.integration));
        function closed(contract, fields) {
            assert.equal(contract.schema.type, 'object'); assert.equal(contract.schema.additionalProperties, false);
            assert.deepEqual(Object.keys(contract.schema.properties), Object.keys(fields)); assert.deepEqual(contract.schema.required, Object.keys(fields));
            assert.deepEqual(contract.fields, fields);
        }
        closed(tools[0].input, {request: '1'}); closed(tools[1].input, {title: '1'});
        for (const tool of tools.slice(0, 2)) {
            closed(tool.output, {request: '1', title: '2', status: '3', requester: '4'});
            assert.deepEqual(tool.sites, [metadata.sites.integration]); assert.equal(tool.output_type, '1082a');
            assert.ok(!('ui' in tool) && !('resource' in tool));
        }
        assert.equal(tools[0].input_type, '10828'); assert.equal(tools[1].input_type, '10829');
        assert.equal(tools[1].input.schema.properties.title.maxLength, 100);
        assert.deepEqual(tools[0].annotations, {readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false});
        assert.deepEqual(tools[1].annotations, {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false});
        const [open, approve] = tools.slice(2);
        for (const tool of [open, approve]) {
            closed(tool.input, {action: '1'});
            closed(tool.output, {actor: '1', action: '2'});
            assert.equal(tool.input.schema.properties.action.maxLength, 100);
            assert.equal(tool.input_type, payload.types.find(type => type.new_name === 'demo_widget_input').id);
            assert.equal(tool.output_type, payload.types.find(type => type.new_name === 'demo_widget_result').id);
        }
        assert.deepEqual(open.ui, {uri:'ui://tasks/requests.html',description:'Requests list and editor',frameSite:metadata.sites.integration,framePath:'/requests',frameView:'00000000-0000-0000-0000-000000ceffec'});
        assert.ok(!('ui' in approve));
        const pre = payload.configuration_pre_policies, saved = payload.configuration_saved;
        const install = pre.filter(item => item.file_name === 'mcp_install-on_configuration_pre_policies.sql');
        const finalize = saved.filter(item => item.file_name === 'mcp_finalize-on_configuration_saved.sql');
        assert.equal(install.length, 1); assert.equal(finalize.length, 1);
        assert.ok(pre.some(item => item.file_name === 'feature_view_ai-on_configuration_pre_policies.sql'));
        const initializeAt = saved.findIndex(item => item.file_name === 'initialize-on_configuration_saved.sql');
        assert.ok(initializeAt >= 0 && initializeAt < saved.indexOf(finalize[0]));
        for (const [item, library] of [[install[0],'mcp.sql'],[finalize[0],'mcp-embedded-finalize.sql']]) {
            const owned = await source('src/platform/integrations/mcp/' + library);
            assert.ok(item.sql.replaceAll('\r\n','\n').includes(owned.replaceAll('\r\n','\n')), 'Payload contains the actual owning library: ' + library);
        }
        const ordinaryLookup = sql.match(/CREATE FUNCTION a_get_custom_trigger_name_by_id\([\s\S]*?\$body\$ LANGUAGE sql IMMUTABLE;/)?.[0];
        const ordinaryOutput = sql.match(/CREATE FUNCTION a_get_custom_trigger_output_type_id\([\s\S]*?\$body\$ LANGUAGE sql IMMUTABLE;/)?.[0];
        assert.ok(ordinaryLookup && ordinaryOutput);
        for (const [code, name, resultType] of [
            [80, 'feature_socket', 'demo_link_result'], [81, 'feature_journal', 'demo_link_result'],
            [82, 'feature_import', 'demo_link_result'], [83, 'feature_contracts', 'demo_link_result'],
        ]) {
            const handler = 'event_' + name, output = payload.types.find(type => type.new_name === resultType).id;
            assert.ok(ordinaryLookup.includes(`WHEN ${code} THEN CASE WHEN in_site = ANY(ARRAY['${metadata.sites.app}'::a_site_ref]) THEN '${handler}' END`), name + ' admits only the team site');
            assert.ok(ordinaryOutput.includes(`WHEN '${handler}' THEN '${output}'`), name + ' keeps its declared result');
        }
        assert.doesNotMatch(ordinaryLookup, /WHEN (?:11|12|13|87|88) THEN/);
        for (const handler of ['event_mcp', ...tools.map(tool => 'event_' + tool.name)]) {
            assert.ok(!ordinaryLookup.includes("'" + handler + "'") && !ordinaryOutput.includes("'" + handler + "'"), handler + ' stays off ordinary custom-trigger dispatch');
        }
        const siteLookup = sql.match(/CREATE OR REPLACE FUNCTION a_site_api_trigger_name\([\s\S]*?\$lookup\$;/)?.[0];
        assert.ok(siteLookup); assert.match(siteLookup,/target = 'mcp'/); assert.match(siteLookup,/RETURN 'event_mcp'/);
        assert.ok(siteLookup.includes(metadata.sites.admin) && siteLookup.includes(metadata.sites.integration) && !siteLookup.includes(metadata.sites.app));
        assert.match(siteLookup,/id='1082b' AND ctx.site=ANY\(sites\)/); assert.match(siteLookup,/id='1082c' AND ctx.site=ANY\(sites\)/);
        const siteDispatch = sql.match(/CREATE OR REPLACE PROCEDURE a_site_api_dispatch\([\s\S]*?\$dispatch\$;/)?.[0];
        assert.ok(siteDispatch); assert.ok(siteDispatch.includes("encoded := jsonb_build_object('1', request -> 'method','2', request -> 'path','3', request -> 'query','4', request -> 'origin','5', request -> 'headers','6', request -> 'body')"));
        assert.ok(siteDispatch.includes("'status', data -> '1','headers', (data ->> '2')::jsonb,'body', data -> '3','cookies', (data ->> '4')::jsonb"));
        assert.match(siteDispatch,/IF result.failed OR a_hook_pending\(ctx\) IS NOT NULL THEN RETURN;/);
        assert.match(sql,/REVOKE ALL ON PROCEDURE demo_typeser\.event_mcp\([\s\S]*?FROM PUBLIC,r1_runtime;/);
        assert.match(sql,/a_type_map t WHERE t.id = tool ->> 'input_type' AND in_site = ANY\(t.sites\)/);
        assert.match(sql,/a_type_map t WHERE t.id = tool ->> 'output_type' AND in_site = ANY\(t.sites\)/);
        assert.match(sql,/tool -> 'sites' @> jsonb_build_array\(in_site::text\)/);
        assert.match(sql,/IF NOT result.failed THEN[\s\S]*?a_api_map_json\(encoded, definition -> 'output', false\)/);
        const get = payload.triggers.find(item => item.file_name === 'get_request-api.sql')?.sql;
        const create = payload.triggers.find(item => item.file_name === 'create_request-api.sql')?.sql;
        assert.ok(get && create);
        assert.match(get,/a_execute_rls_list_query\(/); assert.match(get,/WHERE ref\$::uuid = \$1/);
        assert.match(get,/input_value\.request\$::uuid,\s*current_schema\(\)\s*\)/); assert.match(get,/IF found_count = 0 THEN[\s\S]*?'Request is unavailable.'/);
        assert.match(get,/jsonb_populate_record\(NULL::demo_request, found_rows -> 0\)/);
        assert.ok(!/current_user_ref|requested_by\$\s*=|\bEXECUTE\b|\bformat\s*\(/i.test(get), 'Read relies on the existing low-privilege RLS helper, without a second owner predicate or client SQL');
        assert.match(create,/CALL a_call_save_obj\(ctx, result, saved_request\);/);
        assert.ok(create.includes("saved_request.state$ := UUID '00000000-0000-0000-0000-0000000100cd'::demo_request_state$_ref;"), 'The owning resolver compiles the stable New predefined reference');
        assert.ok(!/INSERT\s+INTO|uuid_generate|gen_random_uuid|saved_request\.(?:ref|version)\$\s*:=|RETRY|LOOP|EXCEPTION\s+WHEN/i.test(create));
        for (const [field, stored] of [['request','ref'],['title','description'],['status','state'],['requester','requested_by']]) assert.ok(create.includes(`output_value.${field}$ := saved_request.${stored}$;`));
        assert.ok(create.indexOf('CALL a_call_save_obj') < create.indexOf('output_value.request$'));
        assert.match(create,/CALL a_call_save_obj\(ctx, result, saved_request\);\s*IF result.failed THEN RETURN; END IF;/);
        const opening = payload.triggers.find(item => item.file_name === 'open_request_widget-api.sql').sql;
        const approval = payload.triggers.find(item => item.file_name === 'authorize_request_widget-api.sql').sql;
        assert.match(opening, /ctx.real_user_ref IS DISTINCT FROM ctx.current_user_ref/);
        assert.match(opening, /input_value.action\$ NOT IN \('list','new'\)/);
        assert.doesNotMatch(opening, /a_call_save_obj|a_approve_embedded_auth|\bINSERT INTO\b/);
        assert.match(approval, /ctx.real_user_ref IS DISTINCT FROM ctx.current_user_ref/);
        assert.match(approval, /CALL a_approve_embedded_auth\(ctx, input_value.action\$::uuid, result\);/);
        const route = install[0].sql;
        assert.ok(route.includes("mode='auth'") && route.includes("target='open-ai' AND path='/api/runtime-mcp/open-ai'"));
        assert.ok(route.includes("'mcp:call'") && route.includes('ctx.real_user_ref IS DISTINCT FROM ctx.current_user_ref'));
        const sourceTrace = {};
        for (const relative of ['src/sql/runtime/1100-auth.sql','src/sql/runtime/1600-mode-dba.sql','src/sql/runtime/2000-core-f.sql','src/sql/runtime/3000-mode-site-api.sql','src/sql/runtime/3500-mode-www.sql','src/java/p/root/CServicePgDba.java']) sourceTrace[relative] = hash(await source(relative));
        const executor = await source('src/sql/runtime/1600-mode-dba.sql');
        const order = ["FROM jsonb_array_elements(in_json -> 'triggers') WITH ORDINALITY", "FROM jsonb_array_elements(in_json -> 'configuration_pre_policies') WITH ORDINALITY", "FROM jsonb_array_elements(in_json -> 'rls_policies') WITH ORDINALITY", "EXECUTE in_json ->> 'trigger_dispatch_sql'", "FROM jsonb_array_elements(in_json -> 'configuration_saved') WITH ORDINALITY"];
        const positions = order.map(item => executor.indexOf(item)); assert.ok(positions.every(position => position >= 0));
        assert.deepEqual([...positions].sort((a,b)=>a-b),positions);
        const finalizeStart = executor.indexOf('CREATE PROCEDURE a_call_conf_finalize(');
        assert.ok(finalizeStart > positions[3] && finalizeStart < positions[4]);
        const java = await source('src/java/p/root/CServicePgDba.java');
        const javaOrder = ['String responseJson = invokeDbaCall(connection, entryPoint, input, inputJson);','String finalizeResponse = invokeConfigurationSaveFinalize(','INSERT INTO a_runtime_publication(singleton, pg_version)','connection.commit();'];
        const javaPositions = []; let next = 0;
        for (const statement of javaOrder) {const position = java.indexOf(statement,next);assert.ok(position >= next);javaPositions.push(position);next=position+statement.length;}
        assert.ok(java.lastIndexOf('connection.setAutoCommit(false);',javaPositions[0]) >= 0);
        const readRuntime = await source('src/sql/runtime/3500-mode-www.sql');
        assert.match(readRuntime,/ALTER FUNCTION a_execute_rls_list_query\(text, uuid, text\) OWNER TO r1_runtime;/);
        assert.match(readRuntime,/EXECUTE in_sql INTO row_count, rows USING in_target_ref;[\s\S]*?SECURITY DEFINER/);
        const authRuntime = await source('src/sql/runtime/1100-auth.sql');
        assert.ok(authRuntime.includes("current_setting('r1.current_user_ref', true)") && authRuntime.includes("set_config('r1.current_user_ref', coalesce(ctx.current_user_ref::text, ''), true)"));
        const admissionRuntime = await source('src/sql/runtime/3000-mode-site-api.sql');
        assert.ok(admissionRuntime.includes('CALL a_set_user_context(ctx);'));
        const writeRuntime = await source('src/sql/runtime/2000-core-f.sql');
        assert.ok(writeRuntime.includes('INTO STRICT data USING actual_ref;'));
        assert.ok(writeRuntime.includes('in_data_row := handler.in_object_row;'));
        assert.doesNotMatch(writeRuntime,/a_write_(?:data_|slots|acquire)/);
        await checkRequestWidgetSession();
        checkWarehousePublication(payload);
        report.status = 'PASS'; report.metadataChecks = metadata.checks; report.apiContracts = tools;
        report.phases = {prePolicies:payload.configuration_pre_policies.map(item=>item.file_name),saved:payload.configuration_saved.map(item=>item.file_name)};
        report.httpLookup = {ordinaryCustomTrigger:false,ordinaryOutputType:false,siteApi:true,sites:[metadata.sites.admin,metadata.sites.integration],inputType:'1082b',outputType:'1082c'};
        report.sourceTrace = sourceTrace; report.payloadSha256=hash(JSON.stringify(payload)); report.bundleSha256=hash(code);
        report.publicationSourceOrder = {sqlStatements:order,sqlPositions:positions,finalizeProcedureStart:finalizeStart,javaStatements:javaOrder,javaPositions};
        report.boundary = 'Actual canonical metadata and PostgreSQL payload generator with ambient module-load adapters. Source assertions on DTOs, phases, admission, RLS helper and ordinary-save calls; no SQL execution, database, Java app, services, HTTP, publication or client connection.';
        await writeNew('publication-payload.json',JSON.stringify(payload,null,2)+'\n');
        await writeNew('result.json',JSON.stringify(report,null,2)+'\n');
        console.log(JSON.stringify({status:report.status,metadataChecks:metadata.checks.length,tools:tools.map(tool=>tool.name),report:path.join(fixture,'result.json')}));
    } catch (error) {
        report.status='FAIL';report.error={name:error.name,message:error.message,stack:error.stack};
        await writeNew('checker-at-failure.mjs',await fs.readFile(fileURLToPath(import.meta.url)));
        await writeNew('failed-result.json',JSON.stringify(report,null,2)+'\n');throw error;
    }
}
await main();
