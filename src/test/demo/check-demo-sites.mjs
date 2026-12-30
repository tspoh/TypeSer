import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {build} from 'vite';
import {minify} from 'terser';
import {parse} from '@babel/parser';
import {devClassSourcePlugin} from '../../tooling/vite-dev-class-source.ts';
import {replaceSourceBlocks$, sourceModulePaths$} from '../../platform/configurator/source-authoring.ts';
import {readRegistry, resolveApplication} from '../../tooling/app-registry.ts';
import {demoWorkspaceForms} from './demo-feature-form-inventory.mjs';

async function main() {
    assert.equal(process.argv.length, 2, 'Source checks accept no live target');
    const root = await fs.realpath(process.cwd());
    assert.equal(root, await fs.realpath(fileURLToPath(new URL('../../../', import.meta.url))));
    const registry = readRegistry(path.join(root, 'common-resources/typeser-demo-apps.json'));
    const siteEntry = site => registry.applications['demo_typeser.' + site].sourcePath + '/main.tsx';
    const base = path.join(root, '.local/verification'); await fs.mkdir(base, {recursive: true}); assert.equal(await fs.realpath(base), base);
    const fixture = await fs.mkdtemp(path.join(base, 'demo-sites spaces-'));
    const report = {status: 'RUNNING', fixtureRoot: fixture, nodeVersion: process.version, liveOperations: false};
    function hash(source) {return createHash('sha256').update(source).digest('hex');}
    function inside(directory, relative) {
        assert.ok(!relative.split(/[\\/]/).some(part => part.startsWith('.')));
        const file = path.resolve(directory, relative); assert.ok(file.startsWith(directory + path.sep)); return file;
    }
    async function physical(directory, relative, exists = true) {
        const file = inside(directory, relative), checked = exists ? file : path.dirname(file);
        assert.equal(await fs.realpath(checked), checked); return file;
    }
    async function writeNew(relative, value) {
        const file = inside(fixture, relative); await fs.mkdir(path.dirname(file), {recursive: true});
        await physical(fixture, relative, false); await fs.writeFile(file, value, {flag: 'wx'});
    }
    async function bundle(entry, sourceRoot = root, development = false, format = 'iife') {
        const locations = devClassSourcePlugin({sourceRoot, ideaProject: 'demo-sites-fixture'});
        const platform = devClassSourcePlugin({sourceRoot: root, ideaProject: 'demo-sites-platform'});
        const result = await build({root, configFile: false, envFile: false, logLevel: 'error',
            // Keep JSX aligned with the production React define when NODE_ENV is inherited.
            oxc: {jsx: {development: false}},
            plugins: [locations.plugin, {...platform.plugin, name: 'demo-sites-platform-source', transform(code, id) {
                if (sourceRoot !== root && path.resolve(id.split('?', 1)[0]).startsWith(path.join(root, 'src/platform') + path.sep))
                    return platform.plugin.transform.call(this, code, id);
            }}], resolve: {alias: [{find: /^solutions\.demo\/demo_typeser(?=\/|$)/, replacement: path.join(sourceRoot, 'solutions.demo/demo_typeser')},
                {find: 'src', replacement: path.join(root, 'src')}]},
            define: {__IS_DEV__: development ? '1' : '0', __DEV_TOKEN__: '"application-user-sites-fixture"',
                'import.meta.env.TYPESER_ENVIRONMENT': '"dev"', 'process.env.NODE_ENV': '"production"'},
            build: {write: false, minify: false, target: 'esnext', lib: {entry, name: 'DemoSitesCheck', formats: [format]}}});
        const chunks = [result].flat().flatMap(item => item.output).filter(item => item.type === 'chunk');
        const output = chunks.find(item => item.isEntry); assert.ok(output);
        return {code: output.code, allCode: chunks.map(item => item.code).join('\n'), modules: [...new Set(chunks.flatMap(item => item.moduleIds))].sort()};
    }
    function context(fetchAdapter = () => {throw new Error('HTTP forbidden');}, options = {}) {
        const opened=[],errors=[],document={nodeType:9,addEventListener(){},removeEventListener(){}};
        function element(tag='div'){return {nodeType:1,tagName:tag.toUpperCase(),nodeName:tag.toUpperCase(),ownerDocument:document,
            style:{setProperty(){},removeProperty(){}},setAttribute(){},removeAttribute(){},addEventListener(){},removeEventListener(){},appendChild(){},removeChild(){},
            classList:{add(){},remove(){},contains(){return false;},toggle(){}}};}
        const rootElement=element();document.body=element('body');document.documentElement=element('html');document.createElement=element;
        document.getElementById=id=>{assert.equal(id,'root');return rootElement;};
        const popupFailure=new Error('Fixture popup failure'),dialogFailure=new Error('Fixture dialog layout failure');
        const window={document,setInterval:()=>0,clearInterval(){},location:new URL('http://fixture.invalid/?token=must-not-copy&by_user=must-not-copy#private'),
            __opened$:opened,__errors$:errors,__dialogFailure$:dialogFailure,
            addEventListener(){},removeEventListener(){},open(...args){opened.push(args);if(options.openThrows)throw popupFailure;return options.popupResult;},close(){},getComputedStyle(){return {};},
            get innerWidth(){if(options.dialogThrows)throw dialogFailure;return 1024;},innerHeight:768,scrollY:0,scrollTo(){},
            navigator:{userAgent:'source-only'},matchMedia(){return {matches:false,addEventListener(){},removeEventListener(){}};}};
        window.history={state:null,pushState(state,_,url){this.state=state;if(url!=null)window.location=new URL(url,window.location.href);},
            replaceState(state,_,url){this.state=state;if(url!=null)window.location=new URL(url,window.location.href);},go(){throw new Error('History traversal not exercised');}};
        const requestFrame=callback=>{queueMicrotask(()=>callback(performance.now()));return 1;};window.requestAnimationFrame=requestFrame;
        document.defaultView=window;const storage={getItem(){return null;},setItem(){},removeItem(){}};
        const fixtureConsole=options.captureErrors?{...console,error(...args){errors.push(args);}}:console;
        return {opened,errors,sandbox:vm.createContext({window,self:window,document,navigator:window.navigator,sessionStorage:storage,localStorage:storage,
            console:fixtureConsole,URL,URLSearchParams,TextEncoder,TextDecoder,AbortController,Blob,performance,structuredClone,crypto:globalThis.crypto,
            setTimeout,clearTimeout,queueMicrotask,requestAnimationFrame:requestFrame,Response,fetch:fetchAdapter})};
    }

    async function browserGraph(site, sourceRoot = root) {
        const prefix = `solutions.demo/demo_typeser/sites/${site}$`;
        const entry = await physical(sourceRoot, siteEntry(site)), source = await fs.readFile(entry, 'utf8');
        const imports = sourceModulePaths$(source).map(specifier => specifier.startsWith(".") ? path.posix.join(path.posix.dirname(path.relative(sourceRoot, entry).replaceAll(path.sep, "/")), specifier) : specifier);
        assert.ok(imports.includes(prefix + '/md') && imports.includes(prefix + '/md-forms'));
        assert.ok(!imports.includes('solutions.demo/demo_typeser/md') && !imports.includes('solutions.demo/demo_typeser/md-forms'));
        const built = await bundle(entry, sourceRoot, false, 'es'), normalized = built.modules.map(file => file.replaceAll('\\', '/').split('?', 1)[0]);
        assert.ok(normalized.length > 0 && normalized.some(file => file.endsWith('/' + prefix + '/md.tsx')));
        for (const file of normalized) {
            assert.ok(!/\/solutions\.demo\/demo_typeser\/md(?:-forms)?\.tsx$/.test(file), 'Actual browser graph must not import canonical metadata');
            assert.ok(!file.includes('/solutions.demo/demo_typeser/forms/'), 'Actual browser graph must use generated forms');
            assert.ok(!file.endsWith('/typeser-demo-apps.json'), 'Browser does not load the deployment registry');
            assert.ok(!file.includes('/solutions.demo/demo_typeser/triggers/'), 'No private configuration SQL in browser graph');
        }
        assert.ok(!built.allCode.includes('demo_request_permission') && !built.allCode.includes('can_edit_requests$'), 'No private permission metadata in actual browser bundle');
        const taskForms = ['demo_attachment$form_object.tsx', 'demo_owned_attachments.tsx', ...await demoWorkspaceForms(root)];
        if (site === 'warehouse') {
            assert.ok(normalized.some(file => file.endsWith('/warehouse-dashboard.tsx')))
            assert.doesNotMatch(built.allCode, /\bclass demo_(?:project|epic|issue|request|feat_|attachment)/)
        } else if (site === 'integration') {
            assert.ok(!normalized.some(file => file.includes('/solutions.demo/demo_typeser/shared-ui/playback/')));
            assert.ok(!built.allCode.includes('demo_request$form_object'), 'Authored editor stays app-only');
            assert.ok(!taskForms.some(form => normalized.some(file => file.endsWith('/' + form))));
            assert.doesNotMatch(built.allCode, /\bdemo_(?:issue(?:_type|_property|_field|_value)?|epic|project|field_(?:notes|short_text|code|value))\b/, 'Task metadata is application-only');
            assert.ok(built.allCode.includes('demo_request_state') && built.allCode.includes('mcp_request_result'), 'Integration retains typed business DTO dependencies');
        } else {
            assert.ok(normalized.some(file => file.endsWith('/demo_request$form_object.tsx')) && normalized.some(file => file.endsWith('/request-draft-playback.ts')));
            assert.ok(taskForms.every(form => normalized.some(file => file.endsWith('/' + prefix + '/forms/' + form))));
        }
        return {site, entry, modules: normalized, bundleSha256: hash(built.allCode), canonicalMetadata: false, privatePermissionMetadata: false, code: built.allCode};
    }
    async function predefinedPresentations(projected) {
        const entry = 'predefined-' + (projected ? 'site' : 'canonical') + '.tsx';
        const prefix = path.join(root,'solutions.demo/demo_typeser',projected ? 'sites/app$' : '').replaceAll('\\','/');
        await writeNew(entry, `
import * as md from '${prefix}/md';
import {forms} from '${prefix}/md-forms';
import {initMetadata,initSiteMetadata$} from 'src/platform/metadata/metadata-init';
import {sys_accounting_register_record_set} from 'src/platform/runtime/accounting-register-runtime';
import {md_catalog,md_chart_of_accounts,md_characteristic_type_plan,md_settings,sys_mime_type} from 'src/platform/metadata/metadata';
import {LiveCapabilities$} from 'src/platform/runtime/live-capabilities';
import {connectPredefinedPresentations$} from 'src/platform/runtime/reference-choice-runtime';
import {hydrateVersionedRefPresentation$, refKnownVersion$} from 'src/platform/runtime/impl-ref';
import {q_comparison} from 'src/platform/query/query-metadata';
import {ui_enum_form_field_type} from 'src/platform/ui/model/ui-enums';
export function checkTemplates() {
    return md.configuration.templates_$.sku_stock_template$ === md.sku_stock_template &&
        md.demo_purchase_receipt.templates_$.receipt$ === md.demo_purchase_receipt$receipt;
}
export function checkMinifiedSite() {
    initSiteMetadata$(md.configuration, forms);
    const set = new sys_accounting_register_record_set(md.demo_ledger);
    const row = set.add_$({amount$: 17});
    let rejected = false;
    try { row.rn$ = 9; } catch (error) { rejected = /read-only/.test(error.message); }
    const snapshot = set.unload_$();
    if (!rejected || !snapshot.rows$[0].point_in_time$) throw Error('Broken accounting row or position');
    set.load_$(snapshot);
    return checkTemplates() && set.get_$(0).amount$ === 17;
}
export function run$() {
    if (!${projected}) {
        const fields = md.demo_sku_property.spec_$.instanceFields$;
        md.demo_sku_property.spec_$.instanceFields$ = () => {
            const descriptors = fields();
            const {included_in_representation$, ...description$} = descriptors.description$;
            return {...descriptors,description$};
        };
    }
    ${projected ? 'initSiteMetadata$(md.configuration,forms)' : 'initMetadata(md.configuration,false,forms)'};
    if (!checkTemplates()) throw Error('Production template lookup must preserve root and document identities');
    const {demo_sku:project,demo_sku_property:property,demo_request_state:kind,demo_practice_settings:settings} = md;
    let identityRows = 0;
    if (${projected}) for (const type of Object.values(md.configuration.children)) {
        if (![md_catalog,md_chart_of_accounts,md_characteristic_type_plan,md_settings].some(base=>type.prototype instanceof base)) continue;
        for (const spec of Object.values(type.spec_$.values$?.() ?? {})) {
            if (Object.keys(spec).join() !== 'ref$') throw Error(type.name+' exposes predefined fields: '+Object.keys(spec));
            identityRows++;
        }
    }
    if (${projected} && identityRows < 10) throw Error('Expected projected catalog, characteristic and settings values');
    if (project.oats$.description$ || project.oats$.code$ || property.shelf_life$.description$ ||
        property.shelf_life$.type$ || settings.value$.work_hours$ === 8 || settings.value$.description$)
        throw Error('Production initialized authored business data');
    if (Object.values(kind.values_$).map(String).join() !== 'New,In progress,Resolved' ||
        q_comparison.equal$.description$ !== 'Equal' || sys_mime_type.jpeg$.content_type$ !== 'image/jpeg' ||
        ui_enum_form_field_type.sys_ui_f_field_geographical_schema$.description$ !== 'Geographical schema field') throw Error('Production enum payload');
    let epoch = 0, repaints = 0, principal = 'fixture';
    const snapshot = () => ({epoch:String(epoch),types:{[project.code$]:1,[property.code$]:1},commands:{},system:0});
    const access = new LiveCapabilities$(snapshot(),()=>'fixture',async()=>snapshot());
    const errors = [];
    const dispose = connectPredefinedPresentations$(md.configuration,access,()=>principal,()=>repaints++,e=>errors.push(String(e)));
    return {catalog:project.code$,ctp:property.code$,atlas:project.oats$.ref_guid_$,beacon:project.tea$.ref_guid_$,
        life:property.shelf_life$.ref_guid_$,render:()=>[project.oats$,project.tea$,property.shelf_life$].map(String),
        injectLife:()=>hydrateVersionedRefPresentation$(property.shelf_life$,2,
            [{name$:property.fields_$.description$.name$,value$:'Already loaded'}]),
        inject:(version,caption)=>hydrateVersionedRefPresentation$(md.demo_warehouse.north$,version,
            [{name$:md.demo_warehouse.fields_$.description$.name$,value$:caption}]),
        injected:()=>[md.demo_warehouse.north$.description$,refKnownVersion$(md.demo_warehouse.north$)],
        switchPrincipal:()=>{principal='next'},refresh:()=>{epoch++;return access.refresh$()},repaints:()=>repaints,errors,dispose};
}`);
        const built = await bundle(inside(fixture,entry));
        const mangled = await minify(built.code + (projected ? '\nDemoSitesCheck.checkMinifiedSite()' : '\nDemoSitesCheck.checkTemplates()'), {
            compress: false, mangle: {properties: {regex: /\$$/}},
        });
        assert.equal(vm.runInContext(mangled.code, context().sandbox, {timeout:20000}), true,
            'Property mangling preserves template identity in ' + entry);
        const requests = [];
        const {sandbox} = context((route,options) => new Promise(resolve => {
            assert.equal(new URL(route,'http://fixture.invalid').pathname,'/api/runtime/choice');
            const request = JSON.parse(options.body);
            requests.push({request,reply:rows=>resolve(Response.json({ok:1,rows,more:false}))});
        }));
        sandbox.Headers = Headers;
        vm.runInContext(built.code,sandbox,{timeout:20000});
        const probe = sandbox.DemoSitesCheck.run$();
        const render = () => Array.from(probe.render());
        const settle = () => new Promise(done => setImmediate(done));
        const row = (guid,caption,version=0) => ({'-1':guid,'-2':caption,'-16':version});
        if (!projected) {
            assert.ok(probe.injectLife());
            const first = render();
            assert.deepEqual(first,['','','Already loaded']);
            assert.deepEqual(render(),first,'Two snapshots of the same hydrated characteristic must agree');
        } else {
            assert.deepEqual(render(),['','','']);
            render();
        }
        await settle();
        assert.equal(requests.length,2);
        const checkBatch = (index,code,guids) => assert.deepEqual(requests[index].request.parameters,
            [{name:'Filter.ref$',type:code,target:code,path:[-1],list:true,values:guids.map(guid=>[0,guid])}]);
        checkBatch(0,probe.catalog,[probe.atlas,probe.beacon]);
        checkBatch(1,probe.ctp,[probe.life]);
        assert.equal(requests[1].request.predefined_description, projected ? undefined : true);
        requests[0].reply([row(probe.atlas,'Renamed SKU')]);
        requests[1].reply([row(probe.life,'Renamed property',4)]);
        await settle();
        assert.deepEqual(render(),['Renamed SKU','','Renamed property']);
        assert.equal(probe.repaints(),2);
        await settle();
        assert.equal(requests.length,2,'Neither a displayed version-zero value nor an RLS-hidden row is requested again');
        assert.equal(probe.inject(15,'Warehouse caption supplied by another form'),true);
        assert.equal(probe.injected()[1],15);
        await probe.refresh();
        assert.equal(probe.injected()[1],0);
        assert.ok(!probe.injected()[0],'Refresh clears even a predefined ref never rendered by the choice loader');
        assert.equal(probe.inject(1,'Current caption'),true,'A lower version can load in the new access epoch');
        assert.deepEqual(render(),['','','']);
        await settle();
        assert.equal(requests.length,4);
        await probe.refresh();
        requests[2].reply([row(probe.atlas,'Obsolete response',9)]);
        requests[3].reply([]);
        await settle();
        assert.deepEqual(render(),['','',''],'An in-flight response cannot cross an access change');
        await settle();
        requests[4].reply([]);
        requests[5].reply([]);
        await settle();
        assert.deepEqual(Array.from(probe.errors),[]);
        const beforeSwitch = probe.repaints();
        probe.switchPrincipal();
        render();
        assert.equal(probe.repaints(),beforeSwitch,'Reading the React snapshot does not send synchronous updates');
        await settle();
        assert.ok(probe.repaints()>beforeSwitch);
        probe.dispose();
        return {projected,initialBatches:2,versionZero:true,deniedRow:true,staleResponseIgnored:true};
    }

    async function siteInterface(site) {
        const team = site === 'app';
        const prefix = 'solutions.demo/demo_typeser/sites/' + site + '$';
        const managerSource = await fs.readFile(await physical(root,'src/platform/runtime/app-manager.tsx'),'utf8');
        const dynamicSource = await fs.readFile(await physical(root,'src/platform/query/dynamic-view-ui.tsx'),'utf8');
        function declarations(source,names) {
            const ast=parse(source,{sourceType:'module',plugins:['typescript','jsx']});
            return names.map(name=>{const nodes=ast.program.body.filter(node=>node.type==='FunctionDeclaration' && node.id?.name===name);assert.equal(nodes.length,1);return source.slice(nodes[0].start,nodes[0].end);}).join('\n');
        }
        const routeNodes=[];
        function visit(node) {if(!node || typeof node!=='object')return;if(node.type==='VariableDeclarator' && node.id?.name==='resolveRoute$')routeNodes.push(node);for(const value of Object.values(node)){if(Array.isArray(value))value.forEach(visit);else if(value && typeof value==='object')visit(value);}}
        visit(parse(managerSource,{sourceType:'module',plugins:['typescript','jsx']}));assert.equal(routeNodes.length,1);
        const returned=routeNodes[0].init.body.body.filter(node=>node.type==='ReturnStatement');assert.equal(returned.length,1);
        const formProperty=returned[0].argument.properties.filter(node=>node.type==='ObjectProperty' && node.key.name==='form$');assert.equal(formProperty.length,1);
        const selection = formProperty[0].value;
        assert.equal(selection.type, 'Identifier');
        const bindings = routeNodes[0].init.body.body.filter(node => node.type === 'VariableDeclaration')
            .flatMap(node => node.declarations).filter(node => node.id.name === selection.name);
        assert.equal(bindings.length, 1);
        const {start, end} = bindings[0].init;
        const listExpression = managerSource.slice(start, end);
        const entry=site+'-interface.tsx';
        await writeNew(entry,`
import {initSiteMetadata$} from 'src/platform/metadata/metadata-init';
import * as md$ from '${prefix}/md';
import {forms} from '${prefix}/md-forms';
import {commandCategory$, commandGroup$, commandTitle$, configurationCommands$, serviceCommand$} from 'src/platform/metadata/configuration-commands';
import {md_command,md_command_group,sys_command_group_category,md_form,md_catalog,md_exchange_plan,md_characteristic_type_plan,md_chart_of_accounts,md_document,md_persistent,md_subsystem,sys_include_in_interface} from 'src/platform/metadata/metadata';
import {isRegisterClass$,isSubtype$} from 'typeser/utils';
import {md_report} from 'src/platform/query/report-metadata';
import {commandRequirement$,formCommandContext$} from 'src/platform/runtime/configuration-commands';
import {typeAllows$,TypeCapability} from 'src/platform/runtime/live-capabilities';
import {metadataPresentation$,listPresentation$} from 'src/platform/metadata/metadata-representations';
import {materializedRoutePath$} from 'src/platform/metadata/metadata-routes';
import {Tree} from 'src/platform/metadata/impl-tree';
import {sys_ui_default_list,sys_ui_memory_object_properties} from 'src/platform/ui/form/system-forms';
import {resolvePersistentObjectForm$} from 'src/platform/metadata/hierarchy';
import {subsystemPicture$} from 'src/platform/metadata/subsystem-pictures';
import {compareNavigationOrder$, isEmptySubsystem$, includeInNavigation$} from 'src/platform/runtime/navigation-visibility';
${declarations(managerSource,['navigationCommands$','fillNavigation$'])}
${declarations(dynamicSource,['persistentObjectForm$'])}
function actualListSelection$(isForm$,resolvedClass$,mainListForm$,app_manager,reportForm$) {return ${listExpression};}
export async function ledgerDetail$(source, field, keys) {
    const form = md$.configuration.default_report_form$;
    if (form !== forms.find(f => f.name === 'demo_report_form')) throw Error('Missing projected report form');
    const action$ = {skd_action$: 'cell'};
    const plan$ = {reportTypeCode:md$[source].code$,reportCode:source};
    const choice$ = form.additional_detail_actions$({reportCode$: source,plan$,action$}).find(c => c.id === 'demo_open_ledger');
    if (!choice$) throw Error('Missing ledger drill-down for ' + source);
    const date = raw => ({kind:'date',raw});
    let result;
    const ctx = {
        action$, choice$, plan$, standard_processing$: true, resultId$: 'report-result',
        client$: {detailsRead: async ({actionToken,sourceResultId}) => {
            if (actionToken !== 'cell' || sourceResultId !== 'report-result') throw Error('Wrong report result');
            return {sourceReportCode:source, resourceField:field, activeFilters:[],
                groupKeys:Object.entries(keys).map(([field,raw]) => ({field, value:{kind:'string',raw}})),
                activeParameters:{begin:date('2025-01-01'),end:date('2025-01-31')}};
        }},
        openReportTab$: async (target,options) => {result={name:target.name,...options}},
    };
    await form.on_detail_processing$(ctx);
    if (ctx.standard_processing$ || !result?.autoExecute$ || result.name !== 'demo_general_ledger')
        throw Error('Expected a single ledger tab');
    return result;
}
export function run$() {
    initSiteMetadata$(md$.configuration,forms);
    const homes$=Object.values(md$.configuration.children).filter(type$=>type$.prototype instanceof md_form && type$.main_home_form$);
    if(homes$.length!==1)throw new Error('Each site must supply its own Home');
    const tree$=new Tree();
    const form$={nav_tree$:tree$};
    fillNavigation$(form$,md$.configuration,homes$[0],class$=>'/'+materializedRoutePath$(class$),navigationCommands$(form$,configurationCommands$(md$.configuration)));
    const navigation=[...tree$.iterate(true)].map(row$=>({
        presentation:row$.presentation$, path:row$.link$, parent:row$.parentRow?.presentation$ ?? null,
    }));
    const menu={homeCode:homes$[0].code$, navigation, authoredForms:forms.map(form$=>form$.name)};
    if(${team})return menu;
    const manager$={form_class_$:{standard_forms_$:{sys_ui_memory_object_properties}}};
    const selected$=persistentObjectForm$({form$:{layout_states_$:{manager$}}},md$.demo_request);
    if(md$.demo_request.main_object_form$ || selected$.form$!==sys_ui_memory_object_properties || selected$.manager$!==manager$)throw new Error('Actual generic object-form selection changed');
    const standard$={standard_forms_$:{sys_ui_default_list}};
    if(md$.demo_request.main_list_form$ || actualListSelection$(false,md$.demo_request,md$.demo_request.main_list_form$,standard$)!==sys_ui_default_list)throw new Error('Actual generic list selection changed');
    return {...menu,genericList:sys_ui_default_list.name,genericEditor:sys_ui_memory_object_properties.name};
}
`);
        const built=await bundle(inside(fixture,entry)),{sandbox}=context();vm.runInContext(built.code,sandbox,{timeout:20000});
        const result=JSON.parse(JSON.stringify(sandbox.DemoSitesCheck.run$()));
        assert.equal(result.homeCode, team ? 204 : 2087);
        const roots = result.navigation.filter(row => row.parent === null).map(row => [row.presentation, row.path]);
        assert.deepEqual(roots, team
            ? [['Home','/home'],['Warehouse',''],['Finance',''],['Platform features',''],['Integrations','']]
            : [['Integration','/home'],['Integrations','']]);
        if (team) {
            assert.equal(result.navigation.find(row => row.parent === 'Catalogs').path, '/items', 'SKU navigation precedes warehouses');
            const routes = parent => result.navigation.filter(row => row.parent === parent).map(row => row.path).sort();
            assert.deepEqual(routes('Documents'), ['/goods-expenses', '/goods-receipts', '/minimum-stock-levels', '/payments', '/stock-write-offs', '/warehouse-audits', '/warehouse-transfers']);
            assert.deepEqual(routes('Catalogs'), ['/attachments','/customers','/expense-categories','/item-kind-properties','/item-kinds','/item-properties','/items','/suppliers','/units-of-measure','/warehouse-access','/warehouses'].sort());
            assert.ok(routes('Warehouse').includes('/sku-stock') && routes('Warehouse').includes('/stock-movements'));
            assert.ok(routes('Warehouse').includes('/inventory-valuation') && routes('Warehouse').includes('/inventory-movements'));
            assert.ok(routes('Warehouse').includes('/warehouse-setup'));
            assert.ok(routes('Warehouse').includes('/inventory-activity'));
            assert.deepEqual(routes('Finance'), [
                '/customer-balances', '/expenses-by-category', '/profit-and-loss', '/sales-profit', '/supplier-balances',
                '/chart-of-accounts', '/balance-sheet', '/income-statement', '/trial-balance', '/general-journal',
                '/general-ledger', '/account-reconciliation', '/ar-ap-activity', '/sales-margin', '/inventory-expenses',
            ].sort());
            const detail = sandbox.DemoSitesCheck.ledgerDetail$;
            const sheet = await detail('demo_balance_sheet', 'assets$', {line$: '1200  Merchandise inventory'});
            assert.equal(sheet.fixedParameters$.begin.raw, '0001-01-01');
            assert.equal(sheet.fixedParameters$.end.raw, '2025-01-31');
            assert.equal(sheet.fixedFilters$.find(f => f.field === 'line$')?.value.raw, '1200  Merchandise inventory');
            assert.equal(sheet.fixedFilters$.find(f => f.field === 'section$')?.value.raw, 'Current assets');
            const income = await detail('demo_income_statement', 'income$', {account$: '4000  Sales revenue'});
            assert.equal(income.fixedParameters$.begin.raw, '2025-01-01');
            assert.equal(income.fixedFilters$.find(f => f.field === 'account$')?.value.raw, '4000  Sales revenue');
            const opening = await detail('demo_trial_balance', 'opening_dr$', {});
            assert.equal(opening.fixedParameters$.end.raw, '2024-12-31');
            const turnover = await detail('demo_trial_balance', 'credit$', {});
            assert.equal(turnover.fixedFilters$.find(f => f.field === 'credit$')?.op, 'gt');
        }
        assert.deepEqual(result.navigation.filter(row => row.parent === 'Integrations').map(row => row.path), ['/requests']);
        assert.ok(!result.navigation.some(row => ['/issues','/projects','/epics'].includes(row.path)));
        if (!team) {
            assert.deepEqual(result.authoredForms, ['demo_integration_home']);
            assert.equal(result.navigation.length, 3);
        }
        const sourceFunctions = team ? ['fillNavigation$'] : ['fillNavigation$', 'persistentObjectForm$', 'resolveRoute$.form$'];
        return {...result, sourceFunctions, uiMounted: false, sqlExecuted: false};
    }
    async function homeInteraction(site) {
        const prefix = 'solutions.demo/demo_typeser/sites/' + site + '$';
        const home = site === 'app' ? 'demo_home' : 'demo_integration_home';
        const target = site === 'app' ? {site_id: 3, request_mode: 'www'} : {site_id: 2, request_mode: 'corp'};
        const entry = 'home-manager-' + site + '.tsx';
        await writeNew(entry, `
import {initSiteMetadata$} from 'src/platform/metadata/metadata-init';
import {configuration, app_user} from '__PREFIX__/md';
import {forms} from '__PREFIX__/md-forms';
import {__HOME__} from '__PREFIX__/forms/__HOME__';
import {app_manager,rowRoute$} from 'src/platform/runtime/app-manager';
import {RuntimeForm} from 'src/platform/ui/form/runtime-form';
import {RuntimeRenderError} from 'src/platform/ui/form/RuntimeRenderError';
import {gAllOpenForms} from 'src/platform/runtime/globals';
import {sys_ui_f_button} from 'src/platform/ui/model/ui-items';
import {sys_ui_do_query_box} from 'src/platform/ui/form/system-forms';
import {ui_enum_form_view_mode,ui_enum_form_window_open_lock_mode,ui_enum_question_dialog_mode} from 'src/platform/ui/model/ui-enums';
import {md_form,attr_standard,sys_string100} from 'src/platform/metadata/metadata';
export async function run$(mode$) {
    initSiteMetadata$(configuration,forms);
    const homes$=Object.values(configuration.children).filter(type$=>type$.prototype instanceof md_form&&type$.main_home_form$);
    if(homes$.length!==1||homes$[0]!==__HOME__||homes$[0].code$!==__CODE__)throw new Error('Each site requires exactly its own Home');
    if(app_user.code$!==1||!Object.hasOwn(app_user.fields_$,'description$')||app_user.fields_$.description$.metadata_$!==attr_standard||app_user.fields_$.description$.value_type$!==sys_string100)throw new Error('Full user type required');
    const target$=__TARGET__, destination$={...target$,url:'https://destination.example/'};
    let sites$=[destination$],reads$=0;
    if(mode$==='available-public')sites$=[{...destination$,request_mode:'www'}];
    if(mode$==='missing')sites$=[{site_id:7,request_mode:'corp',url:'https://other.example/'}];
    if(mode$==='empty_template'||mode$==='dialog-failure')sites$=[];
    if(mode$==='duplicate-same')sites$=[destination$,{...destination$}];
    if(mode$==='duplicate-different')sites$=[destination$,{...destination$,url:'https://other.example/'}];
    if(mode$==='malformed-collection')sites$=undefined;
    if(mode$==='malformed-row')sites$=[{...destination$,token:'must-not-copy'}];
    if(mode$==='unsafe-url')sites$=[{...destination$,url:'https://destination.example/?token=must-not-copy'}];
    const beforeSites$=JSON.stringify(sites$);
    function freeze$(value$){if(value$&&typeof value$==='object'&&!Object.isFrozen(value$)){for(const child$ of Object.values(value$))freeze$(child$);Object.freeze(value$);}return value$;}
    freeze$(sites$);
    const context$={init$:{configuration_schema:'demo_typeser',site_ref:'fixture-site',real_user_ref:'fixture-user',requested_user$:'must-not-copy',
        configuration_version:{pg_version:'1',deploy_version:'1',ready:true,enforced:true},email:'fixture@localhost',name:'Fixture',picture:'',real_email:'fixture@localhost',real_name:'Fixture',
        impersonated:false,debug_auth_allowed:false,source_authoring_allowed:false,get application_sites(){reads$++;return sites$;}},
        authenticate_$(){throw new Error('Authentication forbidden');},request_$(){throw new Error('HTTP forbidden');}};
    const parameters$={application_context$:context$,classes$:[configuration,...forms]};
    const manager$=new RuntimeForm(app_manager,parameters$);
    function healthy$(form$){
        if(form$.lifetime_$.initialization_failed$||form$.render_state_$.failed$||form$.lifetime_signal_$.aborted||form$.jsx_$?.props?.content$?.type===RuntimeRenderError)
            throw new Error('Real form failed: '+String(form$.lifetime_$.error$?.message||form$.render_state_$.error$?.message));
    }
    function collect$(form$){
        healthy$(form$);const content$=form$.jsx_$.props.content$;
        if(content$.type!==form$.Form$)throw new Error('Actual materialized root required');
        const component$=Reflect.construct(content$.type,[content$.props]),rendered$=component$.render();
        if(rendered$?.type===RuntimeRenderError)throw new Error('Actual item collection failed: '+rendered$.props.error$?.message);
        return [...form$.Form$.child_items_$];
    }
    function buttons$(form$){
        const result$=[];function visit$(item$){if(item$.metadata_$===sys_ui_f_button)result$.push(item$);for(const child$ of item$.child_items_$||[])visit$(child$);}
        for(const child$ of form$.Form$.child_items_$)visit$(child$);return result$;
    }
    function command$(form$){
        collect$(form$);const items$=buttons$(form$).filter(item$=>item$.command$?.title$==='__NAVIGATION_TITLE__');
        if(items$.length!==1||typeof items$[0].command$?.action$!=='function'||form$.items$[items$[0].name$]!==items$[0])throw new Error('One actual registered navigation command required');
        return items$[0];
    }
    function execute$(form$,item$){return form$.execute_command_$(item$.command$,{item$:item$,command_source$:item$.command_source$,current_source$:item$.current_source$});}
    try {
        await manager$.when_initialized_$();healthy$(manager$);
        if('__SITE__'==='app' && mode$==='available-null'){
            const shared$=configuration.default_report_form$;
            if(!shared$)throw new Error('Missing shared Warehouse report form');
            for(const [name$,path$] of [['demo_balance_sheet','/balance-sheet'],['demo_general_ledger','/general-ledger']]){
                const reportClass$=Object.values(configuration.children).find(c$=>c$.name===name$);
                const tab$={form_class_$:shared$,parameters$:{reportClass$}};
                if(!reportClass$||rowRoute$(manager$,tab$)!==path$)throw new Error('Wrong route for '+name$);
            }
        }
        await Promise.resolve();await Promise.resolve();
        const children$=[...gAllOpenForms].filter(form$=>form$.layout_states_$.manager$===manager$&&form$.form_class_$===__HOME__);
        if(children$.length!==1)throw new Error('Real retained manager must own exactly one eager Home');
        const form$=children$[0];await form$.when_initialized_$();healthy$(form$);
        if(form$.owner_form_$!==manager$||form$.parent_form_$!==manager$||form$.parameters$.application_context$!==undefined||parameters$.route_parameters_$!==undefined)throw new Error('Ordinary manager attachment/entry changed');
        const item$=command$(form$);
        if(reads$!==0||window.__opened$.length!==0)throw new Error('Home composition performed topology lookup or navigation');
        if(item$.resolve_activation_$()?.disabled!==false)throw new Error('The ordinary command must remain available');
        let chosenForm$=form$,chosenItem$=item$;
        window.location.search='?token=must-not-copy&by_user=must-not-copy&filter=pending';window.location.hash='#private';
        if(mode$==='detached'){chosenForm$=new RuntimeForm(__HOME__,{});await chosenForm$.when_initialized_$();chosenItem$=command$(chosenForm$);if(chosenForm$.layout_states_$.manager$!==undefined)throw new Error('Detached fixture was preattached');}
        if(mode$==='missing-context')delete parameters$.application_context$;
        if(mode$==='invalid-context')parameters$.application_context$={};
        let completed$=false,rejection$;
        const task$=Promise.resolve(execute$(chosenForm$,chosenItem$)).then(()=>{completed$=true;},error$=>{rejection$=error$;});
        const synchronousOpens$=window.__opened$.length;
        await Promise.resolve();await Promise.resolve();
        const queries$=[...gAllOpenForms].filter(candidate$=>candidate$.form_class_$===sys_ui_do_query_box);
        let dialog$=null;
        if(mode$==='dialog-failure'){
            await task$;if(rejection$!==window.__dialogFailure$)throw new Error('Dialog failure must propagate unchanged');
        }else if(mode$==='detached'){
            await task$;if(rejection$?.message!=='Site navigation requires an application manager'||queries$.length)throw new Error('Detached command adopted another environment or lacked its diagnostic');
        }else if(queries$.length){
            if(queries$.length!==1||completed$||rejection$)throw new Error('Exactly one pending normal query required');
            const query$=queries$[0];await query$.when_initialized_$();collect$(query$);healthy$(query$);
            const queryParameters$=query$.parameters$;
            if(query$.layout_states_$.manager$!==manager$||query$.owner_form_$!==form$||queryParameters$.owner$!==form$||
                queryParameters$.window_opening_mode$!==ui_enum_form_window_open_lock_mode.lock_owner$||queryParameters$.view_mode$!==ui_enum_form_view_mode.floating$||
                queryParameters$.buttons$!==ui_enum_question_dialog_mode.ok$||queryParameters$.timeout$!==0)throw new Error('Query lost its ordinary owned message contract');
            const ok$=buttons$(query$);if(ok$.length!==1||ok$[0].form$!==query$)throw new Error('One real registered OK command required');
            dialog$={text:queryParameters$.query_text$,title:queryParameters$.title$,owned:true,lockOwner:true,floating:true,registeredOk:true};
            await execute$(query$,ok$[0]);await task$;
            if(gAllOpenForms.has(query$)||!completed$||rejection$)throw new Error('Normal query completion failed');
        }else {await task$;if(rejection$)throw rejection$;}
        healthy$(form$);
        if(form$.layout_states_$.manager$!==manager$||!gAllOpenForms.has(form$)||form$.owner_form_$!==manager$)throw new Error('Command displaced or closed Home');
        if(JSON.stringify(sites$)!==beforeSites$)throw new Error('Topology mutated');
        return {site:'__SITE__',mode:mode$,homeCode:__CODE__,forms:forms.map(form$=>form$.name),realManager:true,realEagerHome:true,managerAssociated:true,
            ordinaryEntry:true,realRegisteredCommand:true,realMaterializedCollection:true,constructorTopologyReads:0,topologyReads:reads$,
            synchronousOpenCalls:synchronousOpens$,dialog:dialog$,rejection:rejection$?.message??null,homePreserved:true,topologyUnchanged:true,
            queryCount:queries$.length,opened:window.__opened$,loggedErrors:window.__errors$.map(args$=>args$.map(value$=>value$ instanceof Error?value$.message:String(value$)))};
    } finally {
        for(const form$ of [...gAllOpenForms].reverse())if(gAllOpenForms.has(form$))form$.close$(undefined,{skip_before_close$:true});
        if(gAllOpenForms.size)throw new Error('Fixture forms not released');
    }
}
`.replaceAll('__PREFIX__',prefix).replaceAll('__HOME__',home).replaceAll('__TARGET__',JSON.stringify(target)).replaceAll('__CODE__',String(site==='app'?204:2087)).replaceAll('__NAVIGATION_TITLE__',site==='app'?'Open integration site':'Open application site').replaceAll('__SITE__',site));
        const built=await bundle(inside(fixture,entry));
        assert.ok(built.modules.some(file=>file.replaceAll(path.sep,'/').endsWith('/src/platform/runtime/app-manager.tsx')));
        const cases=[];
        for(const mode of ['available-null','available-proxy',...(site==='integration'?['available-public']:[]),'missing','empty_template','duplicate-same','duplicate-different','malformed-collection','malformed-row','unsafe-url','missing-context','invalid-context','open-throws','dialog-failure','detached']){
            const host=context(undefined,{captureErrors:true,popupResult:mode==='available-proxy'?{}:null,openThrows:mode==='open-throws',dialogThrows:mode==='dialog-failure'});
            try{
                vm.runInContext(built.code,host.sandbox,{timeout:20000});
                const result=JSON.parse(JSON.stringify(await host.sandbox.DemoSitesCheck.run$(mode)));
                await writeNew('manager-'+site+'-'+mode+'.json',JSON.stringify(result,null,2)+'\n');
                const available=mode.startsWith('available');
                assert.equal(result.synchronousOpenCalls,available||mode==='open-throws'?1:0);
                assert.equal(host.opened.length,available||mode==='open-throws'?1:0);
                if(host.opened.length)assert.deepEqual(host.opened,[['https://destination.example/','_blank','noopener']]);
                if(available){assert.equal(result.dialog,null);assert.equal(result.loggedErrors.length,0);assert.equal(result.queryCount,0);}
                else if(mode==='dialog-failure'){assert.equal(result.rejection,'Fixture dialog layout failure');assert.equal(result.loggedErrors.length,0);assert.equal(result.queryCount,1);}
                else if(mode==='detached'){assert.equal(result.rejection,'Site navigation requires an application manager');assert.equal(result.queryCount,0);assert.equal(result.loggedErrors.length,0);assert.equal(result.topologyReads,0);}
                else {
                    assert.ok(result.dialog?.owned&&result.dialog.registeredOk);assert.equal(result.rejection,null);
                    if(mode==='missing'||mode==='empty_template'){assert.equal(result.dialog.title,'Site unavailable');assert.match(result.dialog.text,/not registered/);assert.equal(result.loggedErrors.length,0);}
                    else {
                        const expected=mode.startsWith('duplicate')?/Ambiguous application site destination/:
                            mode==='missing-context'?/Application manager has no bootstrap context/:
                            mode==='invalid-context'||mode==='malformed-collection'?/Application bootstrap has no valid application_sites list/:
                            mode==='open-throws'?/Fixture popup failure/:/Invalid application site destination|absolute HTTP root/;
                        assert.equal(result.dialog.title,'Cannot open site');assert.match(result.dialog.text,expected);
                        assert.equal(result.loggedErrors.length,1);assert.deepEqual(result.loggedErrors,[[result.dialog.text]]);
                    }
                }
                assert.equal(result.topologyReads,['detached','missing-context','invalid-context'].includes(mode)?0:1);
                assert.equal(result.homePreserved,true);assert.equal(result.topologyUnchanged,true);cases.push(result);
            }catch(error){
                await writeNew('manager-'+site+'-'+mode+'-failure.json',JSON.stringify({site,mode,error:{name:error.name,message:error.message,stack:error.stack},opened:host.opened,errors:host.errors.map(args=>args.map(value=>value instanceof Error?value.message:String(value)))},null,2)+'\n');throw error;
            }
        }
        return {site,target,cases,actualRuntimeForm:true,actualRetainedManager:true,actualRegisteredCommands:true,actualOwnedQueryForms:true,
            sourceModules:built.modules.map(file=>file.replaceAll(path.sep,'/')),uiMounted:false,realPopups:false,http:false,sql:false};
    }

    async function homeConstruction(site, canonical = false) {
        const home=site==='app'?'demo_home':'demo_integration_home';
        const prefix=canonical?'solutions.demo/demo_typeser':'solutions.demo/demo_typeser/sites/'+site+'$';
        const managerSource=await fs.readFile(await physical(root,'src/platform/runtime/app-manager.tsx'),'utf8');
        const entrySource=await fs.readFile(await physical(root,siteEntry(site)),'utf8');
        function nodes(source,predicate){const result=[];function visit(node){if(!node||typeof node!=='object')return;if(predicate(node))result.push(node);for(const value of Object.values(node)){if(Array.isArray(value))value.forEach(visit);else if(value&&typeof value==='object')visit(value);}}visit(parse(source,{sourceType:'module',plugins:['typescript','jsx']}));return result;}
        function one(source,predicate){const found=nodes(source,predicate);assert.equal(found.length,1);return found[0];}
        assert.equal(nodes(entrySource,node=>node.type==='JSXAttribute'&&node.name.name==='route_parameters_$').length,0,'No Home-specific callback at the entry');
        assert.ok(!sourceModulePaths$(entrySource).some(value=>value.endsWith('/forms/'+home)),'Entry uses its normal forms registry');
        const resolveRoute=one(managerSource,node=>node.type==='VariableDeclaration'&&node.declarations.some(item=>item.id.name==='resolveRoute$'));
        const selectRoute=one(managerSource,node=>node.type==='VariableDeclaration'&&node.declarations.some(item=>item.id.name==='selectRoute$'));
        const routeStart=one(managerSource,node=>node.type==='VariableDeclaration'&&node.declarations.some(item=>item.id.name==='configurationClasses$'));
        const routeEnd=one(managerSource,node=>node.type==='VariableDeclaration'&&node.declarations.some(item=>item.id.name==='routeForClass$'));
        const navigation=one(managerSource,node=>node.type==='FunctionDeclaration'&&node.id.name==='withFormNavigationContext$');
        const entry='constructor-'+(canonical?'canonical':'generated')+'-'+site+'.tsx';
        const routeChecks=canonical?'return {plain:plain$,contextReadForbidden:forbidden$};':`
    const form={parameters$:{}},configuration$=md$.configuration,homeForm$=__HOME__;
    const app_manager={standard_forms_$:{sys_ui_default_list}};
    __ROUTE_START__
    __RESOLVE_ROUTE__
    const routes$=['/','/home','/'+homeForm$.code$,'/home?open=1&new=1&row=fixture&tab=2#top'].map(route$=>{
        const target$=resolveRoute$(route$);
        if(target$.form$!==homeForm$||'application_context$'in target$.parameters$||target$.parameters$.owner$!==form||target$.parameters$.close_on_owner_close$!==form||target$.parameters$.view_mode$!==ui_enum_form_view_mode.workspace$)throw new Error('Ordinary Home opening or owner semantics changed');
        if(route$.includes('row=')&&(!target$.parameters$.open_row_$||!target$.parameters$.new_row_$||target$.parameters$.row_url_$!=='fixture'||!target$.top$))throw new Error('Existing route parameters changed');
        if(target$.parameters$.tab_index_$!==(route$.includes('tab=2')?2:0))throw new Error('Route tab index changed');
        return {requested:route$,resolved:target$.route$,contextParameterAbsent:true,ownerPreserved:true,home:target$.home$,fallback:target$.fallback$};
    });
    const unrelated$=[...forms.filter(class$=>class$!==homeForm$),sys_ui_default_list,sys_ui_memory_object_properties];
    const request$=resolveRoute$('/'+md$.demo_request.code$);
    if('application_context$'in request$.parameters$||request$.parameters$.list_class$!==md$.demo_request)throw new Error('Requests route received Home context');
    return {plain:plain$,contextReadForbidden:forbidden$,routes:routes$,unrelatedForms:unrelated$.length,requestsContextAbsent:true};
`;
        await writeNew(entry,`
import {initMetadata,initSiteMetadata$} from 'src/platform/metadata/metadata-init';
import * as md$ from '__PREFIX__/md';
import {forms} from '__PREFIX__/md-forms';
import {__HOME__} from '__PREFIX__/forms/__HOME__';
import {RuntimeForm} from 'src/platform/ui/form/runtime-form';
import {RuntimeRenderError} from 'src/platform/ui/form/RuntimeRenderError';
import {gAllOpenForms} from 'src/platform/runtime/globals';
import {md_form,md_persistent,md_template} from 'src/platform/metadata/metadata';
import {md_report} from 'src/platform/query/report-metadata';
import {collectReportTemplates$,skdReportCode$,sys_ui_skd_report} from 'src/platform/skd/report-form';
import {isRegisterClass$,isSubtype$} from 'typeser/utils';
import {materializedRoutePath$} from 'src/platform/metadata/metadata-routes';
import {formTabIndex$,withNavigationContext$} from 'src/platform/auth/requested-user';
import {formOpenUrl$,formRowUrl$} from 'src/platform/ui/form/form-row-runtime';
import {ui_enum_form_view_mode} from 'src/platform/ui/model/ui-enums';
import {sys_ui_default_list,sys_ui_memory_object_properties} from 'src/platform/ui/form/system-forms';
__NAVIGATION__
export async function run$(){
    ${canonical ? 'initMetadata(md$.configuration,false,forms)' : 'initSiteMetadata$(md$.configuration,forms)'};
    async function construct$(parameters$){
        const previous$=gAllOpenForms.size,form$=new RuntimeForm(__HOME__,parameters$);
        try{
            let failure$;try{await form$.when_initialized_$();}catch(error$){failure$=String(error$.message);}
            const content$=form$.jsx_$?.props?.content$;
            let collectionError$=null;
            if(content$?.type===form$.Form$){const rendered$=Reflect.construct(content$.type,[content$.props]).render();if(rendered$?.type===RuntimeRenderError)collectionError$=String(rendered$.props.error$?.message);}
            return {failure:failure$??null,managerAbsent:form$.layout_states_$.manager$===undefined,emptyOpeningParameters:Object.keys(parameters$).length===0,
                rootIsMaterializedForm:content$?.type===form$.Form$,errorView:content$?.type===RuntimeRenderError,errorMessage:content$?.props?.error$?.message??null,
                reactiveRenderFailed:form$.render_state_$.failed$,collectionError:collectionError$};
        }finally{form$.close$(undefined,{skip_before_close$:true});if(gAllOpenForms.size!==previous$)throw new Error('Fixture form not released');}
    }
    const plain$=await construct$({});
    const forbidden$=await construct$(new Proxy({},{get(target$,key$){if(key$==='application_context$')throw new Error('Home must not read a context opening parameter');return Reflect.get(target$,key$);}}));
    __ROUTE_CHECKS__
}
`.replaceAll('__PREFIX__',()=>prefix).replaceAll('__NAVIGATION__',()=>managerSource.slice(navigation.start,navigation.end)).replaceAll('__ROUTE_CHECKS__',()=>routeChecks)
            .replaceAll('__ROUTE_START__',()=>managerSource.slice(routeStart.start,routeEnd.end)).replaceAll('__RESOLVE_ROUTE__',()=>managerSource.slice(selectRoute.start,selectRoute.end)+'\n'+managerSource.slice(resolveRoute.start,resolveRoute.end)).replaceAll('__HOME__',()=>home));
        const built=await bundle(inside(fixture,entry)),host=context(undefined,{captureErrors:true});
        vm.runInContext(built.code,host.sandbox,{timeout:20000});
        const result=JSON.parse(JSON.stringify(await host.sandbox.DemoSitesCheck.run$()));
        const expected={failure:null,managerAbsent:true,emptyOpeningParameters:true,rootIsMaterializedForm:true,errorView:false,errorMessage:null,reactiveRenderFailed:false,collectionError:null};
        assert.deepEqual(result.plain,expected);assert.deepEqual(result.contextReadForbidden,expected);assert.equal(host.opened.length,0);assert.equal(host.errors.length,0);
        return {site,canonical,...result,actualRuntimeFormConstructor:true,actualMaterializedCollection:true,constructorErrorsCheckedThroughInitializationAndJsx:true,
            entryNoHomeCallbackSha256:hash(entrySource),resolveRouteSha256:hash(managerSource.slice(resolveRoute.start,resolveRoute.end)),
            actualRouteSourceWithControlledManagerBindings:!canonical,noManagerPreattachment:true,uiMounted:false};
    }
    async function homeSourceRoundTrip(generationRoot) {
        const results=[];
        for(const [home,site] of [['demo_home','app'],['demo_integration_home','integration']]){
            const canonical='solutions.demo/demo_typeser/forms/'+home+'.tsx',projected='solutions.demo/demo_typeser/sites/'+site+'$/forms/'+home+'.tsx';
            const authored=await fs.readFile(await physical(root,canonical),'utf8'),saved=await fs.readFile(await physical(generationRoot,canonical),'utf8'),generated=await fs.readFile(await physical(generationRoot,projected),'utf8');
            function customCommand(source){
                const program=parse(source,{sourceType:'module',plugins:['typescript','jsx']}).program.body;
                assert.equal(program.filter(node=>node.type==='ExportNamedDeclaration'&&node.declaration?.type==='TSInterfaceDeclaration'&&node.declaration.id.name===home).length,0,'Home has no custom opening-parameter interface');
                const functions=program.filter(node=>node.type==='FunctionDeclaration'&&node.id.name==='FormJSX');assert.equal(functions.length,1);
                const declaration=functions[0];assert.ok(declaration.start>source.lastIndexOf('/*MD>>*/'),'Command remains in custom source');
                const body=source.slice(declaration.body.start,declaration.body.end),imports=sourceModulePaths$(source);
                assert.ok(imports.includes('src/platform/ui/form/application-site-command'));
                assert.ok(!imports.includes('src/platform/runtime/application-context')&&!imports.includes('src/platform/ui/model/ui-forms'));
                assert.ok(body.includes('openApplicationSite$(form, '+(site==='app'?'3, "www"':'2, "prefer-www"')+')'));
                assert.ok(!/application_context\$|parameters\$|layout_states_\$|applicationSiteUrl\$/.test(body),'Constructor composes UI without environment lookup');
                return body;
            }
            const expected=customCommand(authored);assert.equal(customCommand(saved),expected,'Actual Save to TS preserves the command body/import');
            assert.equal(customCommand(generated),expected,'Actual Save Sites preserves the command body/import');
            results.push({canonical,projected,actualSaveToTs:true,actualSaveSites:true,customCommandSha256:hash(expected),customImportsPreserved:true,noCustomOpeningParameters:true});
        }
        return results;
    }

    async function captionExercise(generationRoot, expectedOutputs) {
        const exercise = inside(fixture, 'caption exercise spaces'); await fs.mkdir(exercise); assert.equal(await fs.realpath(exercise), exercise);
        async function copyTree(relative) {
            const directory = await physical(root, relative);
            for (const entry of await fs.readdir(directory, {withFileTypes: true})) {
                if (entry.name.startsWith('.')) continue; assert.ok(!entry.isSymbolicLink());
                const file = relative + '/' + entry.name;
                if (entry.isDirectory()) {await copyTree(file); continue;}
                const target = inside(exercise, file); await fs.mkdir(path.dirname(target), {recursive: true});
                await physical(exercise, file, false); await fs.copyFile(await physical(root, file), target, fs.constants.COPYFILE_EXCL);
            }
        }
        await copyTree('solutions.demo/demo_typeser');
        for (const file of ['actual-tree.tsx', 'demo_typeser-authoring.tsx']) await fs.copyFile(await physical(generationRoot, file), inside(exercise, file), fs.constants.COPYFILE_EXCL);
        const canonical = 'solutions.demo/demo_typeser/forms/demo_home.tsx', source = await fs.readFile(await physical(exercise, canonical), 'utf8');
        const captions = [];
        function findCaption(node) {
            if (!node || typeof node !== 'object') return;
            if (node.type === 'JSXOpeningElement' && node.name.type === 'JSXIdentifier' && node.name.name === 'Welcome$')
                captions.push(...node.attributes.filter(attribute => attribute.type === 'JSXAttribute' && attribute.name.name === 'title$' && attribute.value?.type === 'StringLiteral').map(attribute => attribute.value));
            for (const value of Object.values(node)) {if (Array.isArray(value)) value.forEach(findCaption); else if (value && typeof value === 'object') findCaption(value);}
        }
        findCaption(parse(source, {sourceType: 'module', plugins: ['typescript', 'jsx']})); assert.equal(captions.length, 1);
        const previousCaption = captions[0].value, caption = previousCaption === 'Fixture caption from canonical source' ? 'Fixture caption from canonical source changed' : 'Fixture caption from canonical source';
        await fs.writeFile(await physical(exercise, canonical), source.slice(0, captions[0].start) + JSON.stringify(caption) + source.slice(captions[0].end));
        const operations = [], allowed = new Set(Object.keys(expectedOutputs));
        async function io(url, options) {
            assert.equal(options.method, 'POST'); assert.equal(options.headers['X-Deploy-Token'], 'application-user-sites-fixture');
            assert.ok(String(url).startsWith('/api/dev/')); const endpoint = String(url).slice('/api/dev/'.length), request = JSON.parse(options.body); operations.push(endpoint);
            if (endpoint === 'get-md') {
                assert.ok(request.filePath.startsWith('solutions.demo/demo_typeser/') && !request.filePath.includes('/sites/'));
                return Response.json({ok: 1, source_protocol: 2, content: await fs.readFile(await physical(exercise, request.filePath), 'utf8')});
            }
            if (endpoint === 'clear-site-forms') {
                assert.equal(request.sourceFilePath, 'solutions.demo/demo_typeser/md.tsx'); assert.deepEqual(request.siteNames, ['app$', 'integration$', 'warehouse$']);
                let removed = 0;
                for (const file of allowed) if (file.includes('/forms/')) {await fs.unlink(await physical(exercise, file)); removed++;}
                return Response.json({ok: 1, removed_files: removed});
            }
            assert.equal(endpoint, 'recreate-from-md'); assert.ok(allowed.has(request.targetFilePath));
            const source = await fs.readFile(await physical(exercise, request.sourceFilePath), 'utf8');
            if (request.expectedContent !== undefined) assert.equal(request.expectedContent, source);
            const replacement = request.replacementContent ?? replaceSourceBlocks$(source, request.replacements);
            const file = inside(exercise, request.targetFilePath); await fs.mkdir(path.dirname(file), {recursive: true}); await physical(exercise, request.targetFilePath, false);
            await fs.writeFile(file, replacement); return Response.json({ok: 1});
        }
        const built = await bundle(inside(exercise, 'demo_typeser-authoring.tsx'), exercise, true), {sandbox} = context(io);
        vm.runInContext(built.code, sandbox, {timeout: 20000});
        // This is the unchanged driver emitted by check-application-user-sites, whose library export name differs.
        const result = await sandbox.DemoSitesCheck.run$('sites'); assert.equal(result.result.saved_sites, 3); assert.equal(result.clean, true);
        const projected = 'solutions.demo/demo_typeser/sites/app$/forms/demo_home.tsx';
        assert.ok((await fs.readFile(await physical(exercise, projected), 'utf8')).includes(caption));
        const graph = await browserGraph('app', exercise); assert.ok(graph.code.includes(caption));
        const changed = [];
        for (const [file, previous] of Object.entries(expectedOutputs)) if (hash(await fs.readFile(await physical(exercise, file))) !== previous) changed.push(file);
        assert.deepEqual(changed, [projected]);
        return {root: exercise, previousCaption, caption, canonicalCaptionChanged: true, saveSites: result.result.saved_sites, changedGeneratedFiles: changed,
            cleanTree: result.clean, actualEntryBundleSha256: graph.bundleSha256, bundleContainsChangedCaption: true, operations, publicSourcesChanged: false, sqlExecuted: false};
    }
    try {
        report.registry = ['demo_typeser.app', 'demo_typeser.integration','demo_typeser.warehouse'].map(key => {
            const selected = resolveApplication(registry, 'dev', key);
            assert.equal(selected.app.schema, 'demo_typeser'); assert.equal(selected.app.siteId, key === 'demo_typeser.app' ? 2 : key.endsWith('.warehouse') ? 4 : 3);
            assert.equal(selected.app.requestMode, key === 'demo_typeser.app' ? 'corp' : 'www');
            return {key, siteId: selected.app.siteId, mode: selected.app.requestMode, sourcePath: selected.app.sourcePath};
        });
        const args = [path.join(root, 'src/test/authoring/check-application-user-sites.mjs')];
        const generation = spawnSync(process.execPath, args, {cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 4 * 1024 * 1024});
        await writeNew('generation.log', (generation.stdout ?? '') + (generation.stderr ?? ''));
        if (generation.error) throw generation.error;
        assert.equal(generation.status, 0, 'Site generator exited with '+(generation.signal ?? generation.status)+'\n'+generation.stdout+generation.stderr);
        const summary = JSON.parse(generation.stdout.trim()), generated = JSON.parse(await fs.readFile(summary.report, 'utf8'));
        assert.equal(generated.status, 'PASS');
        const demoCases = generated.cases.filter(item => item.configuration === 'solutions.demo/demo_typeser');
        assert.equal(demoCases.length, 1, 'Exactly one supplied demo generation result is required');
        const [demo] = demoCases; assert.equal(demo.status, 'PASS');
        assert.deepEqual(demo.sites.map(item => item.site), ['app', 'integration', 'warehouse']);
        const expectedOutputs = [
            ...(await demoWorkspaceForms(root)).map(file => 'app$/forms/' + file),
            ...['md.tsx', 'md-forms.tsx', 'md-styles.module.css', 'forms/demo_home.tsx', 'forms/demo_request$form_object.tsx',
                'forms/demo_attachment$form_object.tsx', 'forms/demo_owned_attachments.tsx',
                ].map(file => 'app$/' + file),
            ...['md.tsx','md-forms.tsx','md-styles.module.css','forms/demo_warehouse_home.tsx'].map(file => 'warehouse$/' + file),
            ...['md.tsx', 'md-forms.tsx', 'forms/demo_integration_home.tsx'].map(file => 'integration$/' + file),
        ].map(file => 'solutions.demo/demo_typeser/sites/' + file).sort();
        assert.deepEqual(Object.keys(demo.repeatHashes).sort(), expectedOutputs);
        for (const [file, expected] of Object.entries(demo.repeatHashes)) assert.equal(hash(await fs.readFile(await physical(root, file))), expected, 'Supplied files match the real repeated generator output: ' + file);
        report.generation = {command: [process.execPath, ...args], exitCode: generation.status, report: summary.report, reportSha256: hash(await fs.readFile(summary.report)),
            cases: generated.cases.length, outputs: demo.repeatHashes, suppliedOutputsMatch: true, canonicalReload: true, repeatedSaveSitesStable: true};
        const guide = await fs.readFile(path.join(root,'solutions.demo/demo_typeser/app/public/under-the-hood.html'),'utf8');
        for (const site of ['app$','integration$','warehouse$']) {
            const prefix='solutions.demo/demo_typeser/sites/'+site+'/';
            const md=await fs.readFile(path.join(root,prefix+'md.tsx'),'utf8');
            assert.equal(md.includes('sku_stock_template$: sku_stock_template'), site !== 'integration$',
                site + ' exposes the common stock template only where it is available');
            for (const [kind, tpl] of [
                ['receipt', 'demo_purchase_receipt$receipt'],
                ['expense', 'demo_sales_invoice$expense'],
                ['transfer', 'demo_stock_transfer$transfer'],
                ['audit', 'demo_warehouse_audit$audit'],
                ['minimum', 'demo_minimum_stock$minimum'],
                ['write_off', 'demo_stock_write_off$write_off'],
            ]) {
                assert.equal(md.includes(kind + '$: ' + tpl), site === 'app$',
                    site + ' projects the owned print template ' + kind);
            }
            const types=[...md.matchAll(/^export class (\w+)/gm)].filter(m=>m[1]!=='configuration').length;
            const forms=expectedOutputs.filter(file=>file.startsWith(prefix+'forms/')).length;
            assert.ok(guide.includes(types+' types · '+forms+' form'+(forms===1?'':'s')+'</td>'),site+' site guide counters');
        }
        report.browserGraphs = [];
        for (const site of ['app', 'integration','warehouse']) {const graph = await browserGraph(site); const {code, ...evidence} = graph; report.browserGraphs.push(evidence);}
        report.homeInteractions = [];
        for (const site of ['app', 'integration']) report.homeInteractions.push(await homeInteraction(site));
        report.homeConstruction = [];
        for (const canonical of [true, false]) for (const site of ['app', 'integration']) report.homeConstruction.push(await homeConstruction(site, canonical));
        report.homeSourceRoundTrip = await homeSourceRoundTrip(summary.fixtureRoot);
        report.predefinedPresentations = [];
        for (const projected of [true,false]) report.predefinedPresentations.push(await predefinedPresentations(projected));
        report.teamInterface = await siteInterface('app');
        report.integrationInterface = await siteInterface('integration');
        report.captionExercise = await captionExercise(summary.fixtureRoot, demo.repeatHashes);
        report.status = 'PASS'; report.boundary = 'Actual generators, supplied output bytes, entry bundles, parameter-free RuntimeForm constructors, real retained AppManager attachment, registered commands and owned query forms; controlled DOM/history/layout/source-IO adapters only. No child manager preattachment, mounted browser UI, real popup, HTTP, Java, SQL, services, database, readiness or MCP connection.';
        await writeNew('result.json', JSON.stringify(report, null, 2) + '\n');
        console.log(JSON.stringify({status: report.status, fixtureRoot: fixture, sites: demo.sites.length, generatorCases: generated.cases.length, browserGraphs: report.browserGraphs.length, report: path.join(fixture, 'result.json')}));
    } catch (error) {
        report.status = 'FAIL'; report.error = {name: error.name, message: error.message, stack: error.stack};
        await writeNew('checker-at-failure.mjs', await fs.readFile(fileURLToPath(import.meta.url)));
        await writeNew('failed-result.json', JSON.stringify(report, null, 2) + '\n');
        console.error(JSON.stringify({status: report.status, fixtureRoot: fixture, report: path.join(fixture, 'failed-result.json')})); throw error;
    }
}
await main();
