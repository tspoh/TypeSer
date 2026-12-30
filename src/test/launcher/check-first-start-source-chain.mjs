import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {parse} from '@babel/parser';
import {devClassSourcePlugin} from '../../tooling/vite-dev-class-source.ts';
import {replaceSourceBlocks$,sourceReferences$,sourceModulePaths$} from '../../platform/configurator/source-authoring.ts';

async function main(){
    assert.equal(process.argv.length,2,'Source-chain check has no live target');
    const root=await fs.realpath(process.cwd());assert.equal(root,await fs.realpath(fileURLToPath(new URL('../../../',import.meta.url))));
    const base=path.join(root,'.local/verification');await fs.mkdir(base,{recursive:true});assert.equal(await fs.realpath(base),base);
    const fixture=await fs.mkdtemp(path.join(base,'first-start-source-chain spaces-'));
    const report={status:'RUNNING',fixtureRoot:fixture,node:process.version,cases:[],liveOperations:false};
    function hash(value){return createHash('sha256').update(value).digest('hex');}
    function inside(directory,relative){assert.ok(!relative.split(/[\\/]/).some(part=>part.startsWith('.')));const file=path.resolve(directory,relative);assert.ok(file.startsWith(directory+path.sep));return file;}
    async function physical(directory,relative,exists=true){const file=inside(directory,relative),target=exists?file:path.dirname(file);assert.equal(await fs.realpath(target),target);return file;}
    async function writeNew(relative,value){const file=inside(fixture,relative);await fs.mkdir(path.dirname(file),{recursive:true});await physical(fixture,relative,false);await fs.writeFile(file,value,{flag:'wx'});}
    // Reused row/source IO helpers from check-application-user-sites; no metadata generator copy.
async function actualTree() {
        const source = await fs.readFile(await physical(root, 'src/platform/configurator/root-layout.tsx'), 'utf8');
        const ast = parse(source, {sourceType: 'module', plugins: ['typescript', 'jsx']});
        const names = ['isMetadataClassToken', 'configuratorClassStore', 'configuratorClassOwner', 'setConfiguratorClassOwner',
            'standardAttributesFor', 'fillMetadataTree', 'fillMetadataGroup', 'metadataFolderRows', 'addMetadataRow', 'addMetadataElement',
            'standardAttributeValueType', 'metadataDescription', 'addStandardAttributes', 'findMetadataGroup', 'standardAttributeRules',
            'markChangedUpward', 'formFieldRoles', 'memoryObjectFieldRoles', 'persistentFieldRoles', 'registerFieldRoles',
            'standard', 'folder', 'values', 'commands', 'dba_metadata_row'];
        const locals = ['fieldsAutoGroup', 'valuesAutoGroup', 'commandsAutoGroup', 'triggerAutoGroup', 'metadataGroups'];
        const found = new Map();
        function visit(node) {
            if (!node || typeof node !== 'object') return;
            if (['FunctionDeclaration', 'ClassDeclaration', 'VariableDeclarator'].includes(node.type) && [...names, ...locals].includes(node.id?.name)) {
                assert.ok(!found.has(node.id.name));
                found.set(node.id.name, (node.type === 'VariableDeclarator' ? 'const ' : '') + source.slice(node.start, node.end) + (node.type === 'VariableDeclarator' ? ';' : ''));
            }
            for (const value of Object.values(node)) {
                if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value === 'object') visit(value);
            }
        }
        visit(ast.program); assert.equal(found.size, names.length + locals.length);
        const declarations = names.map(name => found.get(name)).join('\n'), local = locals.map(name => found.get(name)).join('\n');
        const references = sourceReferences$(declarations + '\n' + local), imports = [];
        for (const node of ast.program.body) {
            if (node.type !== 'ImportDeclaration') continue;
            const selected = node.specifiers.filter(item => references.has(item.local.name)); if (!selected.length) continue;
            assert.ok(selected.every(item => ['ImportSpecifier', 'ImportDefaultSpecifier'].includes(item.type)));
            const named = selected.filter(item => item.type === 'ImportSpecifier').map(item => source.slice(item.start, item.end));
            const defaults = selected.filter(item => item.type === 'ImportDefaultSpecifier').map(item => item.local.name);
            imports.push('import ' + [...defaults, ...(named.length ? ['{' + named.join(', ') + '}'] : [])].join(', ') + ' from ' + JSON.stringify(node.source.value) + ';');
        }
        await writeNew('actual-tree.tsx', imports.join('\n') + '\nimport {initMetadata} from "src/platform/metadata/metadata-init";\n' + declarations + `
export function makeActualTree$(configuration) {
    for (const class$ of [folder, values, commands, standard, dba_metadata_row]) if (class$.spec_$.children$ !== 1) initMetadata(class$, false);
    let nextId = 0;
    class Rows {
        constructor(parentRow) {this.parentRow = parentRow; this.rows = [];}
        [Symbol.iterator]() {return this.rows[Symbol.iterator]();}
        clear() {this.rows.length = 0;}
        addLast() {const row = {id: ++nextId, parentRow: this.parentRow, marked_deleted$: false, is_new$: false, changed$: false}; row.children = new Rows(row); this.rows.push(row); return row;}
    }
    const form = {metadata_tree$: new Rows(undefined)};
    ${local}
    fillMetadataTree(form, configuration, metadataGroups); return form.metadata_tree$;
}
`);
        return {sourceSha256: hash(source), declarations: [...names, ...locals], adapter: 'Only row storage; actual tree/standard/owner/changed-state functions unchanged'};
    }
async function initializerWrite(item, relative, value) {
        const file=inside(item.root,relative);await fs.mkdir(path.dirname(file),{recursive:true});await physical(item.root,relative,false);
        await fs.writeFile(file,value,{flag:'wx'});return file;
    }
async function initializerClone(definition) {
        const item={...definition,root:inside(fixture,'initializer-contexts/'+definition.key),directory:'solutions.demo/'+definition.configurationRoot,files:new Set(),outputs:new Set(),operations:[],transforms:[]};
        await fs.mkdir(item.root,{recursive:true});assert.equal(await fs.realpath(item.root),item.root);
        const original='solutions.demo/'+item.sourceConfiguration,pending=[original+'/md.tsx',original+'/md-forms.tsx'];
        for(let index=0;index<pending.length;index++) {
            const relative=pending[index],target=item.directory+relative.slice(original.length);if(item.files.has(target))continue;
            assert.ok(relative.startsWith(original+'/')&&!relative.includes('/sites/'));
            const input=await fs.readFile(await physical(root,relative)),text=input.toString('utf8');
            if(/\.tsx?$/.test(relative)) {
                for(const module of sourceModulePaths$(text)) {
                    const specifier=module.replace(/\?raw$/,'');
                    if(specifier.startsWith('solutions.demo/')&&!specifier.startsWith(original+'/'))throw new Error('Foreign configuration import in initializer context');
                    if(!specifier.startsWith('.')&&!specifier.startsWith(original+'/'))continue;
                    const dependency=specifier.startsWith('.')?path.posix.normalize(path.posix.join(path.posix.dirname(relative),specifier)):specifier;
                    assert.ok(dependency.startsWith(original+'/')&&!dependency.includes('/sites/'));
                    if(/\.(?:tsx?|sql|css)$/.test(dependency)||dependency.endsWith('.json')){pending.push(dependency);continue;}
                    assert.equal(path.posix.extname(dependency),'');let selected;
                    for(const extension of ['.tsx','.ts']){try{if((await fs.stat(inside(root,dependency+extension))).isFile()){selected=dependency+extension;break;}}catch(error){if(error.code!=='ENOENT')throw error;}}
                    assert.ok(selected,dependency);pending.push(selected);
                }
            }
            await initializerWrite(item,target,input);item.files.add(target);
            item.transforms.push({source:relative,target,beforeSha256:hash(input),afterSha256:hash(await fs.readFile(inside(item.root,target)))});
        }
        assert.ok(item.transforms.every(file => file.beforeSha256 === file.afterSha256), 'Copy all configuration sources byte-for-byte');
        return item;
    }
function initializerIo(item) {
        return async(url,options)=>{
            assert.equal(options.method,'POST');assert.equal(options.headers['X-Deploy-Token'],'initializer-source-fixture');assert.ok(String(url).startsWith('/api/dev/'));
            const endpoint=String(url).slice('/api/dev/'.length),request=JSON.parse(options.body);item.operations.push({endpoint});
            if(endpoint==='get-md'){assert.ok(item.files.has(request.filePath));return Response.json({ok:1,source_protocol:2,content:await fs.readFile(await physical(item.root,request.filePath),'utf8')});}
            if(endpoint==='complete-save-files'){assert.equal(request.saveId,'initializer-source');return Response.json({ok:1});}
            if(endpoint==='save-files'){
                const staged=[];
                for(const change of request){assert.ok(item.files.has(change.filePath)&&change.filePath.startsWith(item.directory+'/'));assert.equal(change.newFilePath,undefined);if(change.createIfAbsent)assert.equal(change.filePath,item.directory+'/md-styles.module.css');
                    const file=await physical(item.root,change.filePath),original=await fs.readFile(file,'utf8');let replacement;
                    if(change.wholeFile){assert.equal(change.expectedContent,original);replacement=change.replacement;}
                    else {assert.ok(change.filePath.endsWith('.sql'));assert.equal(change.blockStart,'--<<MD');assert.equal(change.blockEnd,'--MD>>');const end=original.indexOf(change.blockEnd);assert.equal(original.indexOf(change.blockStart),0);assert.ok(end>0);replacement=change.blockStart+'\n'+change.replacement+'\n'+original.slice(end);}
                    staged.push({file,original,replacement});
                }
                for(const change of staged)assert.equal(await fs.readFile(change.file,'utf8'),change.original);
                for(const change of staged)await fs.writeFile(change.file,change.replacement);
                return Response.json({ok:1,save_id:'initializer-source',written:staged.length,created:0,renamed:0});
            }
            if(endpoint==='clear-site-forms'){
                assert.equal(request.sourceFilePath,item.directory+'/md.tsx');assert.ok(request.siteNames.every(site=>['app$','integration$','warehouse$'].includes(site)));
                let removed=0;for(const relative of [...item.outputs])if(request.siteNames.some(site=>relative.startsWith(item.directory+'/sites/'+site+'/forms/'))){await fs.unlink(await physical(item.root,relative));item.outputs.delete(relative);removed++;}
                return Response.json({ok:1,removed_files:removed});
            }
            assert.equal(endpoint,'recreate-from-md');assert.ok(item.files.has(request.sourceFilePath));assert.ok(request.targetFilePath.startsWith(item.directory+'/sites/'));
            assert.match(request.targetFilePath.slice((item.directory+'/sites/').length),/^(app\$|integration\$|warehouse\$)\/(?:md-styles\.module\.css|md(?:-forms)?\.tsx|forms\/[a-z_$]+\.tsx)$/);
            const original=await fs.readFile(await physical(item.root,request.sourceFilePath),'utf8');if(request.expectedContent!==undefined)assert.equal(request.expectedContent,original);
            const replacement=request.replacementContent??replaceSourceBlocks$(original,request.replacements),file=inside(item.root,request.targetFilePath);
            await fs.mkdir(path.dirname(file),{recursive:true});await physical(item.root,request.targetFilePath,false);if(item.outputs.has(request.targetFilePath))await physical(item.root,request.targetFilePath);
            await fs.writeFile(file,replacement,{flag:item.outputs.has(request.targetFilePath)?'w':'wx'});item.outputs.add(request.targetFilePath);return Response.json({ok:1});
        };
    }
async function initializerHashes(item,generated=false){return Object.fromEntries(await Promise.all([...(generated?item.outputs:item.files)].sort().map(async relative=>[relative,hash(await fs.readFile(await physical(item.root,relative)))])));}
function context(fetchAdapter) {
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
            console, URL, URLSearchParams, TextEncoder, TextDecoder, AbortController, Blob, performance, crypto: globalThis.crypto,
            setTimeout, clearTimeout, queueMicrotask, Response, fetch: fetchAdapter});
    }
    async function bundle(item){
        const entry='chain-entry.tsx', rootSource=await fs.readFile(await physical(root,'src/platform/configurator/root-layout.tsx'),'utf8');
        const rootAst=parse(rootSource,{sourceType:'module',plugins:['typescript','jsx']});
        const navigation=rootAst.program.body.find(node=>node.type==='FunctionDeclaration'&&node.id?.name==='writeNavigation');assert.ok(navigation);
        const actions=[];
        function visit(node){if(!node||typeof node!=='object')return;if(node.type==='JSXElement'&&node.openingElement.name.name==='FirstPublicationButton$'){
            const command=node.openingElement.attributes.find(attribute=>attribute.name?.name==='command$').value.expression;
            actions.push(command.arguments[0].properties.find(property=>property.key?.name==='action$').value);
        }for(const value of Object.values(node)){if(Array.isArray(value))value.forEach(visit);else if(value&&typeof value==='object')visit(value);}}
        visit(rootAst.program);assert.equal(actions.length,1);assert.ok(rootSource.includes('FirstPublicationButton$.activate_button_$()'));
        const code=[
            "import {initMetadata} from 'src/platform/metadata/metadata-init';",
            "import {configuration} from '"+item.directory+"/md';",
            "import {forms} from '"+item.directory+"/md-forms';",
            "import {makeActualTree$} from "+JSON.stringify(path.join(fixture,'actual-tree.tsx'))+";",
            "import {firstStartPublication$,firstStartNavigation$} from 'src/platform/configurator/quick-start-publication';",
            "import {ConfigurationSaveError$} from 'src/platform/configurator/save-to-pg';",
            "function rowPath(){return 'fixture-row';} function metadataRowName(){} function sysRowName(){}",
            rootSource.slice(navigation.start,navigation.end),
            "export function navigation$(replace$){const row$={id:1,rootRows:{getById(){return row$;}}};writeNavigation({mode:'md',mdRow:row$,sysRow:row$},replace$);return location.href;}",
            "export function navigationInput$(url$){return firstStartNavigation$(url$);}",
            "export async function run$(run$,checkpoint$,rootAction$){initMetadata(configuration,true,forms);const tree$=makeActualTree$(configuration);tree$.firstRow=[...tree$][0];if(tree$.firstRow.changed$)throw new Error('Fresh tree must be clean');",
            "const publicationSchema$=() => "+JSON.stringify(item.schema)+";",
            "if(!rootAction$)return firstStartPublication$(configuration,publicationSchema$(),run$,tree$,undefined,checkpoint$);",
            "const form={first_start_run$:run$,first_start_phase$:'pending',metadata_tree$:tree$},sourceAuthoringAllowed$=true;",
            "const metadataFieldSaveError$=()=>undefined,ui_enum_question_dialog_mode={ok$:1};async function doQueryBox$(){window.fixtureCalls.dialogs++;}",
            "await ("+rootSource.slice(actions[0].start,actions[0].end)+")();return {phase$:form.first_start_phase$};}",
        ].join('\n');
        await fs.writeFile(inside(item.root,entry),code);
        const own=devClassSourcePlugin({sourceRoot:item.root,ideaProject:'initializer-own-source'}),shared=devClassSourcePlugin({sourceRoot:fixture,ideaProject:'initializer-tree-source'}),platform=devClassSourcePlugin({sourceRoot:root,ideaProject:'initializer-platform-source'});
        const built=await build({root,configFile:false,envFile:false,cacheDir:inside(fixture,'vite-cache'),logLevel:'error',
            plugins:[own.plugin,{...shared.plugin,name:'chain-shared-source',transform(code,id){if(!path.resolve(id.split('?',1)[0]).startsWith(item.root+path.sep))return shared.plugin.transform.call(this,code,id);}},
                {...platform.plugin,name:'chain-platform-source',transform(code,id){if(path.resolve(id.split('?',1)[0]).startsWith(path.join(root,'src/platform')+path.sep))return platform.plugin.transform.call(this,code,id);}}],
            resolve:{alias:[{find:new RegExp('^'+item.directory+'(?=/|$)'),replacement:path.join(item.root,item.directory)},{find:'src',replacement:path.join(root,'src')}]},
            define:{__IS_DEV__:'1',__DEV_TOKEN__:'"initializer-source-fixture"','import.meta.env.TYPESER_ENVIRONMENT':'"dev"','process.env.NODE_ENV':'"production"'},
            build:{write:false,minify:false,target:'esnext',rolldownOptions:{output:{keepNames:true}},lib:{entry:inside(item.root,entry),name:'SourceChain',formats:['iife']}}});
        const chunk=[built].flat().flatMap(value=>value.output).find(value=>value.type==='chunk'&&value.isEntry);assert.ok(chunk);return chunk.code;
    }
    function server(item,options={}){
        const io=initializerIo(item),requests=[],run='11111111-1111-4111-8111-111111111111';
        let phase=options.phase??'not_attempted',completed=options.completed??'',sourcePosts=0,sitePosts=0,pgPosts=0,polls=0,pendingForPhase='';
        async function dev(endpoint,body){return io('/api/dev/'+endpoint,{method:'POST',headers:{'X-Deploy-Token':'initializer-source-fixture'},body:JSON.stringify(body)});}
        async function fetch(url,request){
            if(String(url).startsWith('/api/dev/'))return io(url,request);
            requests.push({url:String(url),body:JSON.parse(request.body)});const body=requests.at(-1).body;
            if(url==='/api/dba/first-start/status'){
                polls++;
                if(options.pendingAlways||options.pendingFirst&&polls===1||options.pendingAfterWrites&&['ts_done','sites_done','complete'].includes(phase)&&pendingForPhase!==phase){
                    pendingForPhase=phase;
                    return Response.json({ok:1,runId:run,schema:item.schema,code:'observation_changed',...options.pendingOverride});
                }
                if(options.pendingThenDone&&polls>1){phase=options.pendingThenDone;completed=phase==='ts_done'?'ts':'sites';}
                if(options.runningThenDone&&polls>1){phase=options.runningThenDone;completed=phase==='ts_done'?'ts':'sites';}
                return Response.json({ok:1,runId:run,schema:item.schema,preparation:{phase,completedSourceStep:completed,code:phase==='attention'?'fixture_failure':'fixture'},publication:{confirmed:phase==='complete',observedInRun:phase==='complete'}});
            }
            if(url==='/api/dba/first-start/ts'){
                sourcePosts++;assert.equal(phase,'not_attempted');assert.equal(body.runId,run);
                const saved=await(await dev('save-files',body.files)).json();phase='ts_done';completed='ts';
                if(options.lostTs)throw new Error('Lost source response after fixture write');return Response.json(saved);
            }
            if(url==='/api/dba/first-start/sites'){
                sitePosts++;assert.equal(phase,'ts_done');assert.equal(body.runId,run);assert.ok(body.files.length>0);
                const expected=item.schema==='demo_typeser'?[2,3,4]:[2];assert.deepEqual(body.sites.map(site=>site.siteId).sort(),expected);
                const removed=await(await dev('clear-site-forms',{sourceFilePath:body.sourceFilePath,siteNames:body.sites.map(site=>site.name)})).json();
                let written=0;for(const file of body.files){await dev('recreate-from-md',file);written++;if(options.partialSites&&written===1){phase='attention';throw new Error('Partial fixture Sites write');}}
                phase='sites_done';completed='sites';return Response.json({ok:1,saved_sites:body.sites.length,files:body.files.map(file=>file.targetFilePath),removed_files:removed.removed_files});
            }
            if(String(url).startsWith('/api/dba/conf-save?')){
                pgPosts++;assert.equal(phase,'sites_done');assert.ok(String(url).includes('first_publication_only=1'));assert.ok(String(url).includes('first_start_run='+run));assert.equal(body.schema_name,item.schema);
                const shapes = JSON.parse(await fs.readFile(new URL('../fixtures/first-start-demo-view-shapes.json', import.meta.url),'utf8'));
                const registered = body.dynamic_views.map(view => {
                    const fixtureView=shapes.find(value=>value.view_name===view.view_name);
                    assert.ok(fixtureView,'No PostgreSQL response fixture for '+view.view_name);
                    return {...fixtureView,ref:view.ref,fields:fixtureView.fields.map((field,index)=>({...field,type_oid:10000+index}))};
                });
                phase='pg_done';if(options.lostPg)throw new Error('Lost PG response');
                return Response.json({ok:1,publication_outcome:'committed',dynamic_views:options.extraView?[{ref:'unexpected',view_name:'unexpected',fields:[]}]:registered,publication_evidence_id:'fixture-evidence',publication_run_id:run});
            }
            if(url==='/api/dba/first-start/source'){
                assert.equal(phase,'pg_done');assert.equal(body.evidenceId,'fixture-evidence');phase=body.outcome==='not_required'?'complete':'attention';return Response.json({ok:1});
            }
            throw new Error('Unexpected source-check endpoint '+url);
        }
        return {run,fetch,requests,state:()=>({phase,completed,sourcePosts,sitePosts,pgPosts,polls})};
    }
    async function page(item,owner,checkpoint,rootAction=false,clock){
        const sandbox=context(owner.fetch),calls={reloads:0,dialogs:0,history:[]};sandbox.window.fixtureCalls=calls;
        function location(url){const value=new URL(url);value.reload=()=>{calls.reloads++;};sandbox.location=value;sandbox.window.location=value;}
        const initial=new URL('http://localhost:15201/?first_start='+owner.run);if(checkpoint)initial.searchParams.set('first_start_after',checkpoint);location(initial);
        sandbox.history={replaceState(_state,_title,url){calls.history.push(url);location(url);},pushState(_state,_title,url){calls.history.push(url);location(url);}};
        vm.runInContext(await bundle(item),sandbox,{timeout:20000});
        if(clock){
            sandbox.window.fixtureClock=clock;vm.runInContext('Date.now = () => window.fixtureClock.now',sandbox);
            sandbox.setTimeout=(callback,delay,...args)=>{if(delay===1000){clock.now+=delay;queueMicrotask(()=>callback(...args));return 1;}return setTimeout(callback,delay,...args);};
        }
        const result=await sandbox.SourceChain.run$(owner.run,checkpoint,rootAction);
        return {result:JSON.parse(JSON.stringify(result)),calls,sandbox};
    }
    async function fresh(name,key){return initializerClone({key,sourceConfiguration:name,configurationRoot:name,schema:name});}
    try{
        report.tree=await actualTree();
        for(const name of ['empty_template','demo_typeser']){
            const item=await fresh(name,'automatic-'+name),owner=server(item,{lostTs:name==='empty_template'});
            const first=await page(item,owner,undefined,true);assert.equal(first.result.phase$,'reloading');assert.equal(first.calls.reloads,1);assert.equal(first.calls.dialogs,0);
            const tsCheckpoint=new URL(first.calls.history.at(-1)).searchParams.get('first_start_after');assert.equal(tsCheckpoint,owner.run+'/'+name+'/ts');
            const second=await page(item,owner,tsCheckpoint,true);assert.equal(second.result.phase$,'reloading');assert.equal(second.calls.reloads,1);assert.equal(second.calls.dialogs,0);
            const sitesCheckpoint=new URL(second.calls.history.at(-1)).searchParams.get('first_start_after');assert.equal(sitesCheckpoint,owner.run+'/'+name+'/sites');
            const final=await page(item,owner,sitesCheckpoint,true);assert.equal(final.result.phase$,'confirmed_current',JSON.stringify(final.result));assert.equal(final.calls.reloads,0);assert.equal(final.calls.dialogs,1);
            const duplicate=await page(item,owner,sitesCheckpoint);assert.equal(duplicate.result.phase$,'complete');assert.equal(owner.state().sourcePosts,1);assert.equal(owner.state().sitePosts,1);assert.equal(owner.state().pgPosts,1);
            report.cases.push({case:'actual-root-action-and-generators-'+name,state:owner.state(),canonicalHashes:await initializerHashes(item),projectionHashes:await initializerHashes(item,true),requests:owner.requests});
        }
        for(const checkpointPresent of [false,true]){
            const item=await fresh('empty_template','running-'+checkpointPresent),owner=server(item,{phase:'ts_running',runningThenDone:'ts_done'}),checkpoint=checkpointPresent?owner.run+'/empty_template/ts':undefined;
            const observed=await page(item,owner,checkpoint);assert.equal(observed.result.phase$,'reload_required');assert.equal(observed.result.checkpoint$,owner.run+'/empty_template/ts');assert.equal(owner.state().sourcePosts,0);assert.equal(owner.state().sitePosts,0);
            report.cases.push({case:'model-loaded-during-running-'+checkpointPresent,state:owner.state(),result:observed.result});
        }
        for(const step of ['ts','sites'])for(const checkpointPresent of [false,true]){
            const item=await fresh('empty_template','pending-'+step+'-'+checkpointPresent),owner=server(item,{phase:step+'_done',completed:step,pendingFirst:true}),checkpoint=checkpointPresent?owner.run+'/empty_template/'+step:undefined;
            const observed=await page(item,owner,checkpoint,true,{now:0});
            assert.equal(observed.result.phase$,'reloading');assert.equal(observed.calls.reloads,1);assert.equal(observed.calls.dialogs,0);
            assert.equal(new URL(observed.calls.history.at(-1)).searchParams.get('first_start_after'),owner.run+'/empty_template/'+step);
            assert.equal(owner.state().polls,2);assert.equal(owner.state().sourcePosts,0);assert.equal(owner.state().sitePosts,0);assert.equal(owner.state().pgPosts,0);
            report.cases.push({case:'pending-to-'+step+'-reload-even-matching-checkpoint-'+checkpointPresent,state:owner.state(),result:observed.result});
        }
        {
            const item=await fresh('empty_template','pending-deadline'),owner=server(item,{pendingAlways:true}),clock={now:0};
            await assert.rejects(page(item,owner,owner.run+'/empty_template/sites',false,clock),/still unconfirmed; no write was repeated/);
            assert.equal(clock.now,120000);assert.equal(owner.state().polls,121);assert.equal(owner.state().sourcePosts,0);assert.equal(owner.state().sitePosts,0);assert.equal(owner.state().pgPosts,0);
            assert.ok(owner.requests.every(request=>request.url==='/api/dba/first-start/status'));
            report.cases.push({case:'pending-deadline-only-read-polls',clock,state:owner.state()});
        }
        {
            const item=await fresh('demo_typeser','pending-after-writes'),owner=server(item,{pendingAfterWrites:true,lostTs:true});
            const first=await page(item,owner,undefined,true,{now:0});assert.equal(first.result.phase$,'reloading');assert.equal(first.calls.reloads,1);
            const tsCheckpoint=new URL(first.calls.history.at(-1)).searchParams.get('first_start_after');
            const second=await page(item,owner,tsCheckpoint,true,{now:0});assert.equal(second.result.phase$,'reloading');assert.equal(second.calls.reloads,1);
            const sitesCheckpoint=new URL(second.calls.history.at(-1)).searchParams.get('first_start_after');
            const final=await page(item,owner,sitesCheckpoint,true,{now:0});assert.equal(final.result.phase$,'confirmed_current',JSON.stringify(final.result));assert.equal(final.calls.dialogs,1);
            const duplicate=await page(item,owner,sitesCheckpoint,false,{now:0});assert.equal(duplicate.result.phase$,'complete');
            assert.equal(owner.state().sourcePosts,1);assert.equal(owner.state().sitePosts,1);assert.equal(owner.state().pgPosts,1);
            report.cases.push({case:'pending-after-confirmed-writes-and-lost-reply-never-replays',state:owner.state(),requests:owner.requests});
        }
        {
            const invalids=[{runId:'wrong-run'},{schema:'other_schema'},{code:'other_code'},{publication:{confirmed:true,observedInRun:true}},{preparation:{phase:'sites_done',completedSourceStep:'sites',code:'forged'}}],states=[];
            for(const [index,invalid] of invalids.entries()){
                const item=await fresh('empty_template','invalid-pending-'+index),owner=server(item,{pendingAlways:true,pendingOverride:invalid});
                await assert.rejects(page(item,owner,owner.run+'/empty_template/sites',false,{now:0}),/status binding changed|Invalid pending/);
                assert.equal(owner.state().polls,1);assert.equal(owner.state().sourcePosts,0);assert.equal(owner.state().sitePosts,0);assert.equal(owner.state().pgPosts,0);states.push(owner.state());
            }
            report.cases.push({case:'pending-binding-and-confirmed-facts-refused',states});
        }
        {
            const item=await fresh('empty_template','pending-attention'),owner=server(item,{phase:'attention',pendingFirst:true});
            await assert.rejects(page(item,owner,owner.run+'/empty_template/sites',false,{now:0}),/requires attention/);
            assert.equal(owner.state().polls,2);assert.equal(owner.state().sourcePosts,0);assert.equal(owner.state().sitePosts,0);assert.equal(owner.state().pgPosts,0);
            report.cases.push({case:'pending-then-attention-never-writes',state:owner.state()});
        }
        for(const kind of ['partialSites','lostPg','extraView']){
            const item=await fresh('demo_typeser','refusal-'+kind),owner=server(item,{[kind]:true});
            const first=await page(item,owner);assert.equal(first.result.phase$,'reload_required');
            if(kind==='partialSites')await assert.rejects(page(item,owner,first.result.checkpoint$),/Sites result is not confirmed/);
            else{const second=await page(item,owner,first.result.checkpoint$);await assert.rejects(page(item,owner,second.result.checkpoint$));}
            const state=owner.state();assert.equal(state.sourcePosts,1);assert.equal(state.sitePosts,1);assert.equal(state.pgPosts,kind==='partialSites'?0:1);
            await assert.rejects(page(item,owner,owner.run+'/demo_typeser/sites'));assert.equal(owner.state().pgPosts,state.pgPosts);
            report.cases.push({case:'no-repeat-'+kind,state,requests:owner.requests});
        }
        const navItem=await fresh('empty_template','navigation'),navOwner=server(navItem,{phase:'attention'}),sandbox=context(navOwner.fetch);
        sandbox.location=new URL('http://localhost:15201/?first_start='+navOwner.run+'&first_start_after='+encodeURIComponent(navOwner.run+'/empty_template/ts')+'&credential=discard');sandbox.window.location=sandbox.location;
        sandbox.history={replaceState(_a,_b,url){sandbox.location=new URL(url);},pushState(_a,_b,url){sandbox.location=new URL(url);}};
        vm.runInContext(await bundle(navItem),sandbox,{timeout:20000});const href=sandbox.SourceChain.navigation$(true),parsed=new URL(href);assert.equal(parsed.searchParams.get('first_start'),navOwner.run);assert.equal(parsed.searchParams.get('first_start_after'),navOwner.run+'/empty_template/ts');assert.equal(parsed.searchParams.has('credential'),false);
        for(const url of ['http://localhost/?first_start=wrong','http://localhost/?first_start='+navOwner.run+'&first_start_after=other/empty_template/ts']){const result=sandbox.SourceChain.navigationInput$(new URL(url));if(url.includes('wrong'))assert.equal(result,undefined);else assert.equal(result.checkpoint$,undefined);}
        report.cases.push({case:'actual-writeNavigation-retains-only-valid-run-checkpoint',href});
        report.status='PASS';report.boundary='Actual TS/Sites/PG payload builders, extracted actual typed root command/navigation and fresh metadata/source VM evaluations. Existing row-storage/source-IO fixtures and explicit Java/status/PG response adapters. No mounted UI, real Java/PG/HTTP server/browser; Java owner completion is checked independently by FirstStartSourceChainTests.';
        await writeNew('result.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({status:'PASS',cases:report.cases.length,report:inside(fixture,'result.json')}));
    }catch(error){report.status='FAILED';report.failure={name:error.name,message:error.message};await writeNew('failed-result.json',JSON.stringify(report,null,2)+'\n');console.error(JSON.stringify({status:report.status,report:inside(fixture,'failed-result.json')}));throw error;}
}
await main();
