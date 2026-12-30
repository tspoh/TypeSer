import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {spawn} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import * as vm from 'node:vm';
import {parse} from '../../../node_modules/@babel/parser/lib/index.js';
import {TraceMap,originalPositionFor} from '../../../node_modules/@jridgewell/trace-mapping/dist/trace-mapping.mjs';
import {createServer} from '../../../node_modules/vite/dist/node/index.js';
import {LauncherPaths} from '../../tooling/launcher-paths.ts';
import {SelectedVitePolicy,selectedViteCapabilities} from '../../tooling/selected-vite-policy.ts';
import {createTypeSerViteConfig} from '../../tooling/vite-config.ts';
import {devClassSourcePlugin} from '../../tooling/vite-dev-class-source.ts';
import {physicalViteFixture,selectedViteServer,bounded,lockedFixtureFile} from './check-selected-vite-css.mjs';

function mdiInput(paths,name) {
    const file=fileURLToPath(import.meta.resolve('@iconify-icons/mdi/'+name));
    assert.ok(file.startsWith(paths.file('node_modules/@iconify-icons/mdi')+path.sep));
    return paths.physical(file);
}

async function moduleFingerprint(port,url) {
    const context=vm.createContext({console,setTimeout,clearTimeout,setImmediate,clearImmediate,performance});
    const modules=new Map();
    async function at(address){
        if(modules.has(address))return modules.get(address);
        const pending=(async()=>{
            const response=await fetch(address);assert.equal(response.status,200,await response.clone().text());
            return new vm.SourceTextModule(await response.text(),{context,identifier:address,initializeImportMeta:meta=>{meta.url=address;}});
        })();
        modules.set(address,pending);return pending;
    }
    const entry=await at('http://127.0.0.1:'+port+url);
    await entry.link((specifier,referrer)=>at(new URL(specifier,referrer.identifier).href));
    await entry.evaluate();
    return JSON.parse(JSON.stringify(entry.namespace.probe()));
}
function position(code,token){
    const index=code.indexOf(token);assert.ok(index>=0,'generated token missing '+token);
    const prefix=code.slice(0,index),lines=prefix.split('\n');return {line:lines.length,column:lines.at(-1).length};
}
function checkPosition(map,mapFile,code,generatedToken,sourceFile,originalCode,originalToken){
    assert.ok(map&&map.mappings.length>0,'native mappings must be meaningful');
    const point=position(code,generatedToken),original=originalPositionFor(new TraceMap(map,pathToFileURL(mapFile).href),point);
    assert.ok(original.source,'mapped original source required');
    assert.equal(path.resolve(fileURLToPath(original.source)).toLowerCase(),path.resolve(sourceFile).toLowerCase());
    assert.equal(original.line,position(originalCode,originalToken).line);
    return {generated:point,original:{source:original.source,line:original.line,column:original.column}};
}
async function nativeServer(paths){
    const classes=devClassSourcePlugin({sourceRoot:paths.root,ideaProject:path.basename(paths.root)});
    const server=await createServer({root:paths.file('solutions.demo/demo_typeser/dba'),configFile:false,envDir:false,publicDir:false,
        resolve:{alias:{src:paths.file('src'),'typeser-apps.json':paths.file('common-resources/typeser-demo-apps.json')}},tsconfig:paths.file('tsconfig.json'),
        cacheDir:paths.file('.local/native-optimizer/'+randomUUID()),mode:'development',plugins:[classes.plugin],
        css:{devSourcemap:false,modules:{generateScopedName:classes.generateScopedName},postcss:{map:false,plugins:[]}},
        optimizeDeps:{noDiscovery:true,include:selectedViteCapabilities().include},
        server:{host:'127.0.0.1',port:0,strictPort:true,forwardConsole:false,preTransformRequests:false,fs:{strict:true,allow:[paths.root]}},
        environments:{client:{dev:{preTransformRequests:false}}},logLevel:'silent'});
    await server.listen();return server;
}
async function fixtureRun(root){
    const paths=new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));
    assert.equal(paths.root,path.resolve(root));assert.equal(fs.realpathSync(process.cwd()),paths.root);
    const checks=[],proof=[],hash=value=>createHash('sha256').update(value).digest('hex');
    function checked(name){checks.push(name);console.log(JSON.stringify({kind:'optimizer-check-progress',name,proof:[...proof]}));}
    const probe='solutions.demo/demo_typeser/optimizer-probe.ts',mapped='solutions.demo/demo_typeser/source-map-probe.ts';
    const sql='solutions.demo/demo_typeser/raw-sql-boundary.sql',sqlText="SELECT 'SYNTHETIC_RAW_SQL_RUNTIME_MUST_HIDE';\n";
    fs.writeFileSync(paths.file(sql),sqlText,{flag:'wx'});
    fs.writeFileSync(paths.file(probe),[
        "import React, {useState} from 'react';",
        "import ReactDOM, {createPortal} from 'react-dom';",
        "import ReactClient, {createRoot} from 'react-dom/client';",
        "import JSX, {jsx} from 'react/jsx-runtime';",
        "import JSXDev, {jsxDEV} from 'react/jsx-dev-runtime';",
        "import icon from '@iconify-icons/mdi/account-circle';",
        "import {Icon} from '@iconify/react/offline';",
        "import {parse} from '@babel/parser';",
        "export function probe(){const element=React.createElement('span',null,'fixture');return {react:React.useState===useState,dom:ReactDOM.createPortal===createPortal,client:ReactClient.createRoot===createRoot,jsx:JSX.jsx===jsx,jsxDEV:JSXDev.jsxDEV===jsxDEV,createRoot:typeof createRoot,portal:typeof createPortal,hook:typeof useState,icon:icon.body,Icon:String(Icon.$$typeof),babel:parse('const value=1').program.body.length,element:{type:element.type,text:element.props.children}};}"
    ].join('\n'),{flag:'wx'});
    const mappedSource=[
        'export function mappedProbe(value: number): number {',
        '    const stableValue = 42;',
        '    return value + stableValue;',
        '}',
        'export class AuthoredMappedClass {',
        '    execute(value: number): number {',
        '        return value + 7;',
        '    }',
        '}',
        'export function sqlProbe() { return {query_text$: "SQL_SENTINEL_NEVER_IN_RUNTIME"}; }',
        ''
    ].join('\n');
    fs.writeFileSync(paths.file(mapped),mappedSource,{flag:'wx'});
    let baseline,cold,warm,runtime,template;
    const sourceUrl='/@fs/'+paths.file(probe).replaceAll('\\','/'),mappedUrl='/@fs/'+paths.file(mapped).replaceAll('\\','/');
    try{
        baseline=await nativeServer(paths);
        const reference=await moduleFingerprint(baseline.httpServer.address().port,sourceUrl);
        assert.ok(reference.react&&reference.dom&&reference.client&&reference.jsx&&reference.jsxDEV);
        assert.equal(reference.hook,'function');assert.equal(reference.babel,1);assert.equal(reference.element.text,'fixture');
        checked('unmodified pinned native CJS default/named/deep reference executes');
        cold=await selectedViteServer(paths,'demo_typeser.dba','.local/verified-cold-cache');
        const actual=await moduleFingerprint(cold.port,sourceUrl);assert.deepEqual(actual,reference);
        checked('cold selected optimizer preserves actual React/ReactDOM/JSX default+named+deep and ESM imports');
        const metadata=cold.server.environments.client.depsOptimizer.metadata;
        assert.deepEqual(Object.keys(metadata.optimized).sort(),selectedViteCapabilities().include.sort());
        for(const id of selectedViteCapabilities().needsInterop)assert.equal(metadata.optimized[id].needsInterop,true,id);
        assert.equal(metadata.optimized['@iconify/react'].needsInterop,false);
        assert.ok(!Object.hasOwn(metadata.optimized,'@iconify/types'));
        checked('finite include/interop metadata matches actual standard browser resolution; no fake type runtime');
        const declarations=[...cold.policy.declarations.values()];
        assert.ok(declarations.some(value=>value.kind==='native-unmapped'));
        assert.ok(declarations.some(value=>value.kind==='mapped'&&value.map.mappings.length>0));
        assert.equal(cold.policy.declarationState,'cold-generated');
        const babelFile=metadata.optimized['@babel/parser'].file,babelMap=JSON.parse(fs.readFileSync(babelFile+'.map','utf8'));
        const babelCode=fs.readFileSync(babelFile,'utf8'),babelSource=paths.file('node_modules/@babel/parser/lib/index.js'),babelInput=fs.readFileSync(babelSource,'utf8');
        proof.push({kind:'dependency-native-TraceMap',...checkPosition(babelMap,babelFile+'.map',babelCode,'function parse(',babelSource,babelInput,'function parse(')});
        checked('actual generated dependency position maps to exact Babel source and original line');
        const authored=await cold.server.transformRequest(mappedUrl);assert.ok(authored);
        assert.ok(authored.code.includes('SQL_SENTINEL_NEVER_IN_RUNTIME'));
        proof.push({kind:'authored-function-TraceMap',...checkPosition(authored.map,paths.file(mapped)+'.map',authored.code,'return value + stableValue',paths.file(mapped),mappedSource,'return value + stableValue')});
        proof.push({kind:'authored-class-TraceMap',...checkPosition(authored.map,paths.file(mapped)+'.map',authored.code,'return value + 7',paths.file(mapped),mappedSource,'return value + 7')});
        const generated=position(authored.code,'return value + 7');
        const location=await fetch('http://127.0.0.1:'+cold.port+'/__dev/source-location?module='+encodeURIComponent(mappedUrl)+'&line='+generated.line+'&column='+(generated.column+1));
        assert.equal(location.status,200);const located=await location.json();
        const sourcePrefix='project='+encodeURIComponent(path.basename(paths.root))+'&path=';
        assert.equal(located.location$,sourcePrefix+mapped+':'+position(mappedSource,'return value + 7').line);
        checked('authored TS/class real maps and protected source-location endpoint remain usable');
        const sqlUrl='/@fs/'+paths.file(sql).replaceAll('\\','/')+'?raw',dbaSql=await cold.server.transformRequest(sqlUrl);assert.ok(dbaSql?.code.includes('SYNTHETIC_RAW_SQL_RUNTIME_MUST_HIDE'));
        const sqlResponse=await fetch('http://127.0.0.1:'+cold.port+sqlUrl);assert.equal(sqlResponse.status,200);assert.ok((await sqlResponse.text()).includes('SYNTHETIC_RAW_SQL_RUNTIME_MUST_HIDE'));
        checked('declared DBA owner retains actual raw SQL and metadata SQL through transform and HTTP');
        const css=Object.keys(paths.inputs()).filter(name=>name.endsWith('.css'));
        for(const name of css){
            const url='/@fs/'+paths.file(name).replaceAll('\\','/');
            const expected=await baseline.transformRequest(url),actual=await cold.server.transformRequest(url);
            assert.equal(actual?.code,expected?.code,'CSS classes/content changed '+name);
        }
        for(const weight of ['400','500','700']){
            const name='node_modules/@fontsource/roboto/'+weight+'.css',url='/@fs/'+paths.file(name).replaceAll('\\','/');
            assert.equal((await cold.server.transformRequest(url))?.code,(await baseline.transformRequest(url))?.code,'Roboto CSS');
        }
        checked('all supplied CSS class names/content and demo data cursor match native pipeline; pinned Roboto CSS retained');
        const table='src/platform/styles/table.module.css',tableCss=await cold.server.transformRequest('/@fs/'+paths.file(table).replaceAll('\\','/')),classNames=new Set();
        function collectCssClassNames(node){
            if(!node||typeof node!=='object')return;if(Array.isArray(node)){node.forEach(collectCssClassNames);return;}
            if(node.type==='StringLiteral'&&/^[A-Za-z0-9_-]+-table-module-[A-Za-z0-9_-]{3}$/.test(node.value))classNames.add(node.value);
            for(const value of Object.values(node))collectCssClassNames(value);
        }
        collectCssClassNames(parse(tableCss.code,{sourceType:'module'}).program);assert.ok(classNames.size>0);
        const cssLocations=await fetch('http://127.0.0.1:'+cold.port+'/api/dev/css-locations?classes='+encodeURIComponent([...classNames].join(' ')));
        assert.equal(cssLocations.status,200);const cssLocationBody=await cssLocations.json();assert.equal(cssLocationBody.locations$.length,classNames.size);
        for(const location of cssLocationBody.locations$){
            assert.ok(location.path.startsWith(sourcePrefix));
            assert.match(location.path.slice(sourcePrefix.length),/^src\/platform\/styles\/table\.module\.css:[1-9][0-9]*$/);
        }
        checked('actual generated scoped CSS class names retain registered source-location HTTP ownership');
        for(const font of ['roboto-latin-400-normal.woff','roboto-latin-400-normal.woff2','roboto-latin-700-normal.woff2']){
            const name='node_modules/@fontsource/roboto/files/'+font;
            const response=await fetch('http://127.0.0.1:'+cold.port+'/@fs/'+paths.file(name).replaceAll('\\','/'));
            assert.equal(response.status,200);assert.equal(hash(Buffer.from(await response.arrayBuffer())),hash(fs.readFileSync(paths.file(name))));
        }
        checked('actual font HTTP bytes match pinned owned font assets');
        const html=await fetch('http://127.0.0.1:'+cold.port+'/'),htmlBody=await html.text();assert.equal(html.status,200,htmlBody);assert.ok(htmlBody.includes('/@vite/client'));
        const client=await fetch('http://127.0.0.1:'+cold.port+'/@vite/client'),clientBody=await client.text();assert.equal(client.status,200,clientBody);assert.ok(clientBody.includes('createHotContext'));
        assert.equal(cold.server.config.server.forwardConsole.enabled,false);assert.ok(!cold.server.config.plugins.some(plugin=>plugin.name==='vite:forward-console'));
        checked('captured HTML and own-root Vite client HTTP owners work');
        await cold.server.close();assert.equal(cold.policy.originalCloseComplete,true);
        warm=await selectedViteServer(paths,'demo_typeser.dba','.local/verified-cold-cache',cold.policy);
        assert.equal(warm.policy.declarationState,'warm-inherited');
        assert.deepEqual(await moduleFingerprint(warm.port,sourceUrl),reference);
        checked('actual warm persisted-cache run retains live verified cold declaration and CJS semantics');
        await warm.server.close();warm=null;
        runtime=await selectedViteServer(paths,'demo_typeser.app','.local/runtime-map-cache');
        const projected=await runtime.server.transformRequest(mappedUrl);
        assert.ok(projected&&!projected.code.includes('SQL_SENTINEL_NEVER_IN_RUNTIME'));
        assert.ok(projected.map&&!JSON.stringify(projected.map).includes('SQL_SENTINEL_NEVER_IN_RUNTIME'));
        const response=await fetch('http://127.0.0.1:'+runtime.port+mappedUrl);assert.equal(response.status,200);
        const raw=await response.text();assert.ok(!raw.includes('SQL_SENTINEL_NEVER_IN_RUNTIME'));
        const annotation=raw.match(/sourceMappingURL=data:application\/json;base64,([A-Za-z0-9+/=]+)/);
        assert.ok(annotation);assert.ok(!Buffer.from(annotation[1],'base64').toString('utf8').includes('SQL_SENTINEL_NEVER_IN_RUNTIME'));
        const runtimeSql=await runtime.server.transformRequest(sqlUrl);assert.ok(runtimeSql&&!JSON.stringify(runtimeSql).includes('SYNTHETIC_RAW_SQL_RUNTIME_MUST_HIDE'));
        const rawSql=await fetch('http://127.0.0.1:'+runtime.port+sqlUrl);assert.equal(rawSql.status,200);assert.ok(!(await rawSql.text()).includes('SYNTHETIC_RAW_SQL_RUNTIME_MUST_HIDE'));
        checked('runtime SQL projection and actual raw SQL stub precede transformed code, HTTP and meaningful generated sourcesContent');
        template=await selectedViteServer(paths,'empty_template.dba');
        const main=await template.server.transformRequest('/main.tsx');
        assert.ok(main);
        for(const name of ['md.tsx','md-forms.tsx']){
            assert.ok(main.code.includes(paths.file('solutions.demo/empty_template/'+name).replaceAll('\\','/')),name);
        }
        checked('empty configurator resolves both declared package imports to its own metadata files');
        const invalid=paths.file('solutions.demo/empty_template/unknown-binding.ts');
        fs.writeFileSync(invalid,'import "#typeser/unknown";\n',{flag:'wx'});
        await assert.rejects(template.server.transformRequest('/@fs/'+invalid.replaceAll('\\','/')),/selected_vite_bare_unsupported/);
        checked('unregistered configuration import is refused');
        console.log(JSON.stringify({kind:'selected-vite-optimizer-positive',checks:checks.length,names:checks,proof,
            nativeMapped:declarations.filter(d=>d.kind==='mapped').length,nativeUnmapped:declarations.filter(d=>d.kind==='native-unmapped').length,
            status:'positive-owner-gates-only-negative-and-full-graphs-pending'}));
    }finally{
        if(template)await template.server.close();
        if(runtime)await runtime.server.close();
        if(warm)await warm.server.close();
        if(cold)await cold.server.close();
        if(baseline)await baseline.close();
    }
}
async function graphRun(root,profile=false){
    const paths=new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));
    assert.equal(paths.root,path.resolve(root));assert.equal(fs.realpathSync(process.cwd()),paths.root);
    const registry=JSON.parse(fs.readFileSync(paths.file('common-resources/typeser-demo-apps.json'),'utf8'));
    const applications=Object.keys(registry.applications).filter(key=>registry.applications[key].authoring.start);
    assert.deepEqual([...applications].sort(),[
        'demo_typeser.app','demo_typeser.auth','demo_typeser.dba','demo_typeser.integration','demo_typeser.public','demo_typeser.warehouse',
        'empty_template.app','empty_template.auth','empty_template.dba',
    ]);
    assert.equal(new Set(applications.map(key=>registry.applications[key].sourcePath)).size,7);
    assert.equal(new Set(applications.map(key=>registry.applications[key].targets.dev.entryPointId)).size,applications.length);
    const graphs=[];
    for(const application of profile?applications.slice(0,1):applications){
        const measurements={scope:'per-policy methods after constructor, before configure/createServer; inclusive times are nested',assertCurrent:{calls:0,elapsedMs:0},
            sourceInventory:{calls:0,elapsedMs:0},readBytesInsideAssert:{calls:0,elapsedMs:0},physicalInsideAssert:{calls:0,elapsedMs:0}};
        let depth=0;
        const run=await selectedViteServer(paths,application,undefined,undefined,profile?policy=>{
            const assertCurrent=policy.assertCurrent.bind(policy),inventory=policy.sourceInventory.bind(policy),read=policy.readBytes.bind(policy),physical=policy.paths.physical.bind(policy.paths),captured=policy.capturedPhysical.bind(policy);
            policy.assertCurrent=()=>{const started=performance.now();depth++;try{return assertCurrent();}finally{depth--;measurements.assertCurrent.calls++;measurements.assertCurrent.elapsedMs+=performance.now()-started;}};
            policy.sourceInventory=()=>{const started=performance.now();try{return inventory();}finally{if(depth){measurements.sourceInventory.calls++;measurements.sourceInventory.elapsedMs+=performance.now()-started;}}};
            policy.readBytes=(file,...args)=>{const started=performance.now();try{return read(file,...args);}finally{if(depth){measurements.readBytesInsideAssert.calls++;measurements.readBytesInsideAssert.elapsedMs+=performance.now()-started;}}};
            policy.paths.physical=file=>{const started=performance.now();try{return physical(file);}finally{if(depth){measurements.physicalInsideAssert.calls++;measurements.physicalInsideAssert.elapsedMs+=performance.now()-started;}}};
            policy.capturedPhysical=(file,...args)=>{const started=performance.now();try{return captured(file,...args);}finally{if(depth){measurements.physicalInsideAssert.calls++;measurements.physicalInsideAssert.elapsedMs+=performance.now()-started;}}};
        }:undefined);
        const startupMeasurements=structuredClone(measurements),originalHttp=run.server.httpServer,started=performance.now();
        try{
            const origin='http://127.0.0.1:'+run.port;
            const response=await fetch(origin+'/'),html=await response.text();assert.equal(response.status,200,html);
            const pending=[...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/g)].map(match=>new URL(match[1],origin).href);
            assert.ok(pending.some(url=>new URL(url).pathname==='/main.tsx'));
            const visited=new Set(),hashes=[],counts={requests:1,modules:0,bytes:Buffer.byteLength(html),dynamicImports:0,deferredModules:0};
            let lastProgress=performance.now();
            console.log(JSON.stringify({kind:'optimizer-graph-started',application,startupElapsedMs:run.startupElapsedMs}));
            while(pending.length&&(!profile||visited.size<60)){
                const batch=[];
                while(pending.length&&batch.length<4&&(!profile||visited.size<60)){const url=pending.shift();if(visited.has(url))continue;visited.add(url);batch.push(url);}
                const results=await Promise.allSettled(batch.map(async url=>{
                    assert.equal(new URL(url).origin,origin,'entry graph must stay on its original fixture server');
                    let result,code;
                    try{result=await fetch(url);code=await result.text();}
                    catch(cause){
                        const network=[];let item=cause;
                        for(let index=0;item&&typeof item==='object'&&index<4;index++,item=item.cause)
                            network.push({name:item.name,message:item.message,code:item.code,errno:item.errno,syscall:item.syscall});
                        throw new Error('entry_graph_request_failed '+JSON.stringify({application,url,startupElapsedMs:run.startupElapsedMs,graphElapsedMs:performance.now()-started,...counts,
                            originalServer:{sameResource:run.server.httpServer===originalHttp,listening:originalHttp.listening,address:originalHttp.address(),
                                admitted:run.policy.admitted,failure:run.policy.failure,keepAliveTimeout:originalHttp.keepAliveTimeout,requestTimeout:originalHttp.requestTimeout,headersTimeout:originalHttp.headersTimeout},network}),{cause});
                    }
                    counts.requests++;
                    assert.equal(result.status,200,application+' '+url+' '+code.slice(0,1200));
                    counts.modules++;counts.bytes+=Buffer.byteLength(code);
                    hashes.push({url:url.slice(origin.length),sha256:createHash('sha256').update(code).digest('hex')});
                    const ast=parse(code,{sourceType:'module'}),imports=[];
                    for(const node of ast.program.body)if((node.type==='ImportDeclaration'||node.type==='ExportNamedDeclaration'||node.type==='ExportAllDeclaration')&&node.source)
                        imports.push(new URL(node.source.value,url).href);
                    function dynamic(value){
                        if(!value||typeof value!=='object')return;
                        if(Array.isArray(value)){value.forEach(dynamic);return;}
                        if(value.type==='ImportExpression'){
                            counts.dynamicImports++;
                            // Vite's own HMR client loads update URLs. Application imports must be literal and reachable.
                            if(new URL(url).pathname!=='/@vite/client'){
                                assert.equal(value.source.type,'StringLiteral',url);
                                imports.push(new URL(value.source.value,url).href);
                                counts.deferredModules++;
                            }
                        }
                        for(const item of Object.values(value))dynamic(item);
                    }
                    dynamic(ast.program);return imports;
                }));
                const failures=results.filter(result=>result.status==='rejected');
                if(failures.length)throw new AggregateError(failures.map(result=>result.reason),'entry_graph_batch_failed');
                pending.push(...results.flatMap(result=>result.value));
                if(performance.now()-lastProgress>30000){lastProgress=performance.now();console.log(JSON.stringify({kind:'optimizer-graph-loading',application,graphElapsedMs:performance.now()-started,...counts}));}
            }
            run.policy.assertCurrent();
            if(!profile){
                const site=registry.applications[application];
                assert.equal(counts.deferredModules,site.requestMode==='auth'?0:6,application+' deferred UI modules');
                assert.equal(Object.hasOwn(run.server.environments.client.depsOptimizer.metadata.optimized,
                    '@modelcontextprotocol/ext-apps/app-with-deps'),site.mcp===true,application+' widget scope');
            }
            const css=await fetch(origin+'/api/dev/css-locations');assert.equal(css.status,200);
            const locations=await css.json();assert.ok(locations&&typeof locations==='object');counts.requests++;
            const result={application,sourcePath:registry.applications[application].sourcePath,entryPointId:registry.applications[application].targets.dev.entryPointId,
                startupElapsedMs:run.startupElapsedMs,graphElapsedMs:performance.now()-started,...counts,hashes:hashes.sort((a,b)=>a.url.localeCompare(b.url))};
            if(profile){
                result.measurements=measurements;result.measurementPhases={startup:startupMeasurements,graph:{}};
                for(const key of ['assertCurrent','sourceInventory','readBytesInsideAssert','physicalInsideAssert'])
                    result.measurementPhases.graph[key]={calls:measurements[key].calls-startupMeasurements[key].calls,elapsedMs:measurements[key].elapsedMs-startupMeasurements[key].elapsedMs};
                result.pendingStaticModules=pending.filter(url=>!visited.has(url)).length;result.completeEntryGraph=false;
            }
            graphs.push(result);console.log(JSON.stringify({kind:'optimizer-graph-progress',...result}));
        }catch(error){
            console.log(JSON.stringify({kind:'optimizer-graph-failed',application,profile,elapsedMs:performance.now()-started,measurements,startupMeasurements,
                originalServer:{sameResource:run.server.httpServer===originalHttp,listening:originalHttp.listening,admitted:run.policy.admitted,failure:run.policy.failure},error:error.message}));
            throw error;
        }finally{await run.server.close();}
    }
    console.log(JSON.stringify({kind:profile?'selected-vite-graph-profile':'selected-vite-entry-graphs',graphs,
        scope:profile?'idle representative first60 real HTTP modules; profiling only, full graph compatibility not established':'real HTTP static and deferred module graphs; no browser execution or connected services'}));
}
async function observedSelectedServer(paths,application,observe,beforeAdmission=()=>{}){
    const registry=JSON.parse(fs.readFileSync(paths.file('common-resources/typeser-demo-apps.json'),'utf8'));
    const policy=new SelectedVitePolicy({root:paths.root,application,fullInputs:paths.inputs(),
        authoringRoots:[registry.schemas[registry.applications[application].schema].sourcePath],cacheDirectory:'.local/observed-cache/'+randomUUID()});
    const previous=process.cwd();process.chdir(paths.file(registry.applications[application].sourcePath));
    let server;
    try{
        const config=await createTypeSerViteConfig({projectRoot:paths.root,mode:'development',application,environment:'dev',selected:{policy,deployToken:'fixture-token'}});
        await observe(config,policy);
        server=await createServer({...config,configFile:false,server:{...config.server,port:0,strictPort:true,watch:null},logLevel:'silent'});
        policy.assertCurrent();await server.listen();await beforeAdmission(server,policy);policy.finishStartup(server);
        return {server,policy,port:server.httpServer.address().port};
    }catch(error){if(server)await server.close();throw error;}
    finally{process.chdir(previous);}
}
async function moduleDefault(code){
    const module=new vm.SourceTextModule(code,{context:vm.createContext({})});
    await module.link(()=>{throw new Error('standalone_native_fixture_import_unexpected');});await module.evaluate();
    return JSON.parse(JSON.stringify(module.namespace.default));
}
function canonicalOptimizerImports(code,server){
    const metadata=server.environments.client.depsOptimizer.metadata,replacements=[];
    for(const node of parse(code,{sourceType:'module'}).program.body){
        if(!node.source)continue;
        const entry=Object.entries(metadata.optimized).find(([,info])=>node.source.value==='/@fs/'+info.file.replaceAll('\\','/')+'?v='+info.browserHash);
        if(entry)replacements.push({start:node.source.start,end:node.source.end,value:JSON.stringify('verified-native-dependency:'+entry[0])});
    }
    for(const item of replacements.sort((a,b)=>b.start-a.start))code=code.slice(0,item.start)+item.value+code.slice(item.end);
    return code;
}
async function nativeGateRun(root){
    const paths=new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));
    assert.equal(paths.root,path.resolve(root));assert.equal(fs.realpathSync(process.cwd()),paths.root);
    const input=mdiInput(paths,'account-circle'),bytes=fs.readFileSync(input),expected=await moduleDefault(bytes.toString('utf8'));
    const checks=[],proof=[];
    function checked(name,value){checks.push(name);if(value)proof.push(value);console.log(JSON.stringify({kind:'optimizer-native-progress',name,proof:[...proof]}));}
    let native,selected,lock,nativeReadError;
    try{
        lock=await lockedFixtureFile(input,paths.root);lock.assertHeld();
        native=await createServer({root:paths.file('solutions.demo/demo_typeser/dba'),configFile:false,envDir:false,publicDir:false,
            cacheDir:paths.file('.local/native-export-lock/'+randomUUID()),optimizeDeps:{noDiscovery:true,include:selectedViteCapabilities().include},
            server:{host:'127.0.0.1',port:0,strictPort:true,forwardConsole:false,watch:null},logLevel:'silent'});
        await assert.rejects(native.listen(),error=>{
            nativeReadError=error.stack;
            assert.match(error.stack,/extractExportsData/);assert.match(error.stack,/EBUSY|EACCES|EPERM/);
            assert.ok(error.stack.replaceAll('\\','/').includes(input.replaceAll('\\','/')));return true;
        });
        checked('native default extractExportsData really reads the exact held input via fs.readFileSync',
            {kind:'native-default-reader-negative-control',error:nativeReadError,inputSha256:createHash('sha256').update(bytes).digest('hex')});
    }finally{
        try{if(lock)await lock.release();}finally{if(native)await native.close();}lock=null;native=null;
    }
    let analysis=false,writeProved=false,lockPhase=null,capturedHash=null,generatedHash=null,writeHash=null,outputInfo=null,reached=false,observed=false;
    try{
        selected=await observedSelectedServer(paths,'demo_typeser.dba',config=>{
            const plugin=config.optimizeDeps.rolldownOptions.plugins[0],load=plugin.load.handler,generate=plugin.generateBundle.handler;
            plugin.load.handler=async function(id,...args){
                const result=await load.call(this,id,...args);
                if(path.resolve(id)===input){
                    assert.equal(result.code,bytes.toString('utf8'));capturedHash=createHash('sha256').update(result.code).digest('hex');
                    assert.equal(lock,null);assert.equal(writeProved,false);
                    lockPhase=analysis?'optimizer-write':'export-analysis';lock=await lockedFixtureFile(input,paths.root);lock.assertHeld();
                }
                return result;
            };
            plugin.generateBundle.handler=async function(options,bundle,isWrite){
                generate.call(this,options,bundle,isWrite);
                if(lock&&((!isWrite&&lockPhase==='export-analysis')||(isWrite&&lockPhase==='optimizer-write'))){
                    for(const value of Object.values(bundle)){
                        if(value.type!=='chunk'||!value.code.includes('M12 19.2c-2.5'))continue;
                        lock.assertHeld();const code=String(value.code);assert.deepEqual(await moduleDefault(code),expected);
                        if(isWrite){writeHash=createHash('sha256').update(code).digest('hex');writeProved=true;}
                        else{generatedHash=createHash('sha256').update(code).digest('hex');analysis=true;}
                        await lock.release();lock=null;lockPhase=null;
                    }
                }
            };
            const owner=config.plugins.find(plugin=>plugin?.name==='typeser-selected-input'),sourceLoad=owner.load.handler;
            owner.load.handler=async function(id,...args){
                const result=await sourceLoad.call(this,id,...args);
                if(outputInfo&&path.resolve(id.split('?')[0])===path.resolve(outputInfo.file)){
                    assert.equal(result.code,outputInfo.code);reached=true;
                    lock=await lockedFixtureFile(outputInfo.file,paths.root);lock.assertHeld();
                }
                return result;
            };
            config.plugins.push({name:'fixture-verify-optimized-byte-owner',enforce:'post',transform:{order:'post',handler:async(code,id)=>{
                if(!outputInfo||path.resolve(id.split('?')[0])!==path.resolve(outputInfo.file))return;
                assert.equal(reached,true);lock.assertHeld();assert.ok(code.includes('M12 19.2c-2.5'));observed=true;
                await lock.release();lock=null;
            }}});
        });
        assert.equal(analysis,true);assert.equal(capturedHash,createHash('sha256').update(bytes).digest('hex'));assert.ok(generatedHash);
        assert.equal(selected.server.environments.client.depsOptimizer.metadata.optimized['@iconify-icons/mdi/account-circle'].needsInterop,false);
        checked('actual public extensions/load bytes reach native export analysis while the original input is kernel-locked',
            {kind:'native-export-analysis-under-held-input',phase:'isWrite=false',inputSha256:capturedHash,generatedSha256:generatedHash,actualDefault:expected});
        assert.equal(writeProved,true);assert.ok(writeHash);
        checked('actual full native optimizer write consumes captured bytes while original input is independently kernel-locked',
            {kind:'native-full-write-under-held-input',phase:'isWrite=true',inputSha256:capturedHash,generatedSha256:writeHash,actualDefault:expected});
        const metadata=selected.server.environments.client.depsOptimizer.metadata,info=metadata.optimized['@iconify-icons/mdi/account-circle'];
        const expectedOutput=fs.readFileSync(info.file,'utf8'),url='/@fs/'+info.file.replaceAll('\\','/')+'?v='+info.browserHash;
        outputInfo={file:info.file,code:expectedOutput};
        const output=await selected.server.transformRequest(url);assert.ok(output);assert.equal(reached,true);assert.equal(observed,true);
        assert.ok(output.code.includes('M12 19.2c-2.5'));
        checked('order:pre non-null captured optimized load supplies real native transform bytes without a second file read',
            {kind:'optimized-output-held-after-own-load',sha256:createHash('sha256').update(expectedOutput).digest('hex')});
    }finally{
        try{if(lock)await lock.release();}finally{if(selected)await selected.server.close();}
    }
    lock=null;selected=null;
    try{
        let fullWriteReached=false;
        native=await createServer({root:paths.file('solutions.demo/demo_typeser/dba'),configFile:false,envDir:false,publicDir:false,
            cacheDir:paths.file('.local/native-full-write-lock/'+randomUUID()),optimizeDeps:{noDiscovery:true,include:selectedViteCapabilities().include,
                rolldownOptions:{plugins:[{name:'fixture-native-full-write-reader',load:{order:'pre',handler:async id=>{
                    if(path.resolve(id)===input){assert.equal(fullWriteReached,false);fullWriteReached=true;lock=await lockedFixtureFile(input,paths.root);lock.assertHeld();}
                    return null;
                }}}]}},server:{host:'127.0.0.1',port:0,strictPort:true,forwardConsole:false,watch:null},logLevel:'silent'});
        await assert.rejects(native.listen(),error=>{
            nativeReadError=error.message;assert.match(nativeReadError,/EBUSY|EACCES|EPERM|os error 32|being used by another process/i);
            assert.ok(nativeReadError.replaceAll('\\','/').includes('account-circle.js'));return true;
        });
        assert.equal(fullWriteReached,true);lock.assertHeld();
        checked('native full optimizer negative control reaches kernel-locked original input after export analysis',
            {kind:'native-full-write-reader-negative-control',phase:'full-optimization-load-after-default-analysis',error:nativeReadError});
    }finally{try{if(lock)await lock.release();}finally{if(native)await native.close();}lock=null;native=null;}
    try{
        native=await nativeServer(paths);
        const entry=native.environments.client.depsOptimizer.metadata.optimized['@iconify-icons/mdi/account-circle'];
        const request='/@fs/'+entry.file.replaceAll('\\','/')+'?v='+entry.browserHash;
        const unlocked=await native.transformRequest(request);assert.ok(unlocked?.code.includes('M12 19.2c-2.5'));
        native.environments.client.moduleGraph.invalidateAll();
        lock=await lockedFixtureFile(entry.file,paths.root);lock.assertHeld();
        await assert.rejects(native.transformRequest(request),error=>{
            assert.equal(error.code,'ERR_OUTDATED_OPTIMIZED_DEP');nativeReadError=error.message;return true;
        });
        checked('native optimized-loader negative control reaches the exact held output file',
            {kind:'native-optimized-reader-negative-control',file:entry.file,expectedAsyncOpens:2,error:nativeReadError,
                unlockedCodeSha256:createHash('sha256').update(unlocked.code).digest('hex')});
    }finally{try{if(lock)await lock.release();}finally{if(native)await native.close();}lock=null;native=null;}
    for(const mode of ['native','selected']){
        const original=paths.mkdir('node_modules/@iconify-icons/mdi/selected-reader-fixture-'+randomUUID()),retained=paths.file('.local/retained-icons-'+randomUUID()),privateDirectory=paths.mkdir('.local/private-icons-'+randomUUID());
        const resolvedFixture=path.join(original,'account-circle.js'),poison=path.join(privateDirectory,'account-circle.js');
        fs.writeFileSync(resolvedFixture,bytes,{flag:'wx'});fs.writeFileSync(poison,bytes.toString('utf8').replace('currentColor','SYNTHETIC_LINK_NATIVE'),{flag:'wx'});
        const resolver={name:'fixture-controlled-resolved-input',resolveId:{order:'pre',handler:async function(id,importer,options){
            const resolved=await this.resolve(id,importer,{...options,skipSelf:true});
            return resolved&&path.resolve(resolved.id)===input?{...resolved,id:resolvedFixture}:resolved;
        }}};
        let replaced=false;
        async function afterResolution(id){
            if(path.resolve(id)!==resolvedFixture||replaced)return;
            fs.renameSync(original,retained);fs.symlinkSync(privateDirectory,original,'junction');replaced=true;
            if(mode==='selected'){lock=await lockedFixtureFile(poison,paths.root);lock.assertHeld();}
        }
        try{
            if(mode==='native'){
                native=await createServer({root:paths.file('solutions.demo/demo_typeser/dba'),configFile:false,envDir:false,publicDir:false,
                    cacheDir:paths.file('.local/native-linked-cache/'+randomUUID()),optimizeDeps:{noDiscovery:true,include:selectedViteCapabilities().include,extensions:['.js','.mjs'],
                        rolldownOptions:{plugins:[resolver,{name:'fixture-post-resolution-link-control',load:{order:'pre',handler:async id=>{await afterResolution(id);return null;}}}]}},
                    server:{host:'127.0.0.1',port:0,strictPort:true,forwardConsole:false,watch:null},logLevel:'silent'});
                await native.listen();assert.equal(replaced,true);
                const entry=native.environments.client.depsOptimizer.metadata.optimized['@iconify-icons/mdi/account-circle'];
                assert.ok(fs.readFileSync(entry.file,'utf8').includes('SYNTHETIC_LINK_NATIVE'));
                checked('native actual resolver-to-load gap consumes linked private-package sentinel');
            }else{
                await assert.rejects(observedSelectedServer(paths,'demo_typeser.dba',config=>{
                    const plugin=config.optimizeDeps.rolldownOptions.plugins[0],load=plugin.load.handler;
                    config.optimizeDeps.rolldownOptions.plugins.unshift(resolver);
                    plugin.load.handler=async function(id,...args){await afterResolution(id);return load.call(this,id,...args);};
                }),/selected_vite_dependency_path_changed/);
                assert.equal(replaced,true);lock.assertHeld();
                checked('selected post-resolution package junction refuses before exact kernel-locked private input bytes');
            }
        }finally{
            try{if(lock)await lock.release();}finally{
                try{if(native)await native.close();}finally{
                    if(replaced){fs.unlinkSync(original);fs.renameSync(retained,original);}
                }
            }
            lock=null;native=null;
        }
    }
    console.log(JSON.stringify({kind:'selected-vite-native-gates',checks:checks.length,names:checks,proof}));
}
async function boundaryRun(root){
    const paths=new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));
    assert.equal(paths.root,path.resolve(root));assert.equal(fs.realpathSync(process.cwd()),paths.root);
    const immutable='src/platform/selected-boundary-fixture.ts',authored='solutions.demo/demo_typeser/boundary-fixture.tsx';
    const immutableFile=paths.file(immutable),authoredFile=paths.file(authored),initial='export function immutableValue(){return 17;}\n';
    fs.writeFileSync(immutableFile,initial,{flag:'wx'});
    fs.writeFileSync(authoredFile,'export function AuthoredBoundary(){return <span>typed JSX boundary</span>;}\n',{flag:'wx'});
    const checks=[],proof=[];
    function checked(name,value){checks.push(name);if(value)proof.push(value);console.log(JSON.stringify({kind:'optimizer-boundary-progress',name,proof:[...proof]}));}
    let baseline,run;
    try{
        baseline=await nativeServer(paths);run=await selectedViteServer(paths);
        const started=performance.now(),original=paths.inputs(),originalElapsedMs=performance.now()-started,fastStarted=performance.now(),fresh=run.policy.sourceInventory();
        const freshElapsedMs=performance.now()-fastStarted,guardStarted=performance.now();run.policy.assertCurrent();
        assert.deepEqual(fresh,original);checked('fresh selected inventory exactly equals original physical build inventory',
            {kind:'fresh-inventory-equivalence',files:Object.keys(original).length,originalElapsedMs,freshElapsedMs,wholeGuardElapsedMs:performance.now()-guardStarted,
                capturedDependencyFiles:run.policy.immutableDependencies.size,capturedDependencyBytes:[...run.policy.immutableDependencies.values()].reduce((sum,item)=>sum+item.bytes.length,0)});
        for(const name of ['src/platform/core/helpers.ts',authored]){
            const url='/@fs/'+paths.file(name).replaceAll('\\','/');
            const expected=await baseline.transformRequest(url),actual=await run.server.transformRequest(url);assert.ok(expected&&actual);
            assert.equal(canonicalOptimizerImports(actual.code,run.server),canonicalOptimizerImports(expected.code,baseline));
            const response=await fetch('http://127.0.0.1:'+run.port+url),body=await response.text();assert.equal(response.status,200,body);
            proof.push({kind:'real-native-selected-source',name,sha256:createHash('sha256').update(actual.code).digest('hex')});
        }
        checked('exact supplied generic-arrow helpers.ts and typed JSX pass real native/selected transform and HTTP');
        const mutableAdd=paths.file('solutions.demo/demo_typeser/added-boundary.ts');
        fs.writeFileSync(mutableAdd,'export function addedValue(){return 19;}\n',{flag:'wx'});run.policy.assertCurrent();
        assert.ok((await run.server.transformRequest('/@fs/'+mutableAdd.replaceAll('\\','/'))).code.includes('return 19'));
        fs.writeFileSync(authoredFile,'export function AuthoredBoundary(){return <span>edited JSX boundary</span>;}\n');
        run.server.environments.client.moduleGraph.invalidateAll();run.policy.assertCurrent();
        assert.ok((await run.server.transformRequest('/@fs/'+authoredFile.replaceAll('\\','/'))).code.includes('edited JSX boundary'));
        fs.unlinkSync(mutableAdd);run.policy.assertCurrent();
        checked('selected authoring additions, edits and removal remain accepted without rebasing immutable map');
        const excluded=paths.mkdir('src/platform/.local'),secret=path.join(excluded,'synthetic-private.txt');
        fs.writeFileSync(secret,'SYNTHETIC_ONLY_NOT_A_REAL_SECRET',{flag:'wx'});
        const held=await lockedFixtureFile(secret,paths.root);
        try{held.assertHeld();run.policy.assertCurrent();assert.deepEqual(run.policy.sourceInventory(),paths.inputs());}
        finally{await held.release();}
        checked('fresh inventory excludes nested private output before touching held synthetic bytes');
    }finally{if(run)await run.server.close();if(baseline)await baseline.close();run=null;baseline=null;}
    for(const action of ['change','remove']){
        const added=paths.file('src/platform/selected-added-fixture.ts');
        try{
            run=await observedSelectedServer(paths,'demo_typeser.dba',()=>{});
            const url='/@fs/'+immutableFile.replaceAll('\\','/'),base='http://127.0.0.1:'+run.port;
            const first=await fetch(base+url);assert.equal(first.status,200);await first.text();const etag=first.headers.get('etag');assert.ok(etag);
            if(action==='change')fs.writeFileSync(immutableFile,initial+'// changed immutable bytes\n');
            else fs.unlinkSync(immutableFile);
            const cached=await fetch(base+url,{headers:{'If-None-Match':etag}});assert.equal(cached.status,503);assert.match(await cached.text(),/selected_vite_immutable_changed|selected_vite_input_unavailable/);
            await assert.rejects(run.server.transformRequest(url),/selected_vite_immutable_changed|selected_vite_input_unavailable/);
            checked('watcher-disabled served immutable '+action+' refuses cached304 and direct transform before response');
        }finally{
            fs.writeFileSync(immutableFile,initial);if(fs.existsSync(added))fs.unlinkSync(added);
            if(run)await run.server.close();run=null;
        }
    }
    // Unused-input drift is now observed by a full boundary, not an unrelated response.
    for(const action of ['add-unrelated','change-unrelated']){
        const added=paths.file('src/platform/selected-added-fixture.ts'),other=paths.file('src/platform/core/constants.ts'),before=fs.readFileSync(other);
        try{
            run=await observedSelectedServer(paths,'demo_typeser.dba',()=>{});
            const full=run.policy.assertCurrent.bind(run.policy),audits=[];
            run.policy.assertCurrent=()=>{audits.push('full');full();};
            const url='/@fs/'+immutableFile.replaceAll('\\','/'),base='http://127.0.0.1:'+run.port;
            const first=await fetch(base+url);assert.equal(first.status,200);await first.text();const etag=first.headers.get('etag');assert.ok(etag);
            if(action==='add-unrelated')fs.writeFileSync(added,'export function addedImmutable(){return 1;}\n',{flag:'wx'});
            else fs.appendFileSync(other,'\n// unrelated immutable change\n');
            const cached=await fetch(base+url,{headers:{'If-None-Match':etag}});assert.equal(cached.status,304);await cached.text();
            assert.ok(await run.server.transformRequest(url));
            for(const protocol of ['/@vite/client','/@vite/env']){const response=await fetch(base+protocol);assert.equal(response.status,200,await response.text());}
            assert.deepEqual(audits,[],'ordinary/cached/direct/protocol responses must not invoke a full audit');
            assert.throws(()=>run.policy.assertCurrent(),/selected_vite_immutable_changed/);
            assert.deepEqual(audits,['full']);
            const refused=await fetch(base+url);assert.equal(refused.status,503);await refused.text();
            checked('watcher-disabled '+action+' permits unrelated cached/direct/protocol responses until explicit full check latches refusal');
        }finally{
            fs.writeFileSync(other,before);if(fs.existsSync(added))fs.unlinkSync(added);if(run)await run.server.close();run=null;
        }
    }
    const container=paths.mkdir('src/platform/selected-junction-fixture'),inside=path.join(container,'probe.ts'),retained=paths.file('.local/retained-junction-fixture');
    fs.writeFileSync(inside,'export function junctionValue(){return 1;}\n',{flag:'wx'});
    try{
        run=await observedSelectedServer(paths,'demo_typeser.dba',()=>{});
        fs.renameSync(container,retained);fs.symlinkSync(retained,container,'junction');
        assert.throws(()=>run.policy.assertCurrent(),/selected_vite_source_inventory_unavailable/);
        checked('fresh immutable directory junction is rejected by lstat before descent');
    }finally{
        if(fs.lstatSync(container).isSymbolicLink())fs.unlinkSync(container);
        if(fs.existsSync(retained))fs.renameSync(retained,container);
        if(run)await run.server.close();run=null;
    }
    console.log(JSON.stringify({kind:'selected-vite-boundary-gates',checks:checks.length,names:checks,proof}));
}
async function negativeRun(root){
    const paths=new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));
    assert.equal(paths.root,path.resolve(root));assert.equal(fs.realpathSync(process.cwd()),paths.root);
    const checks=[],proof=[];
    function checked(name,value){checks.push(name);if(value)proof.push(value);console.log(JSON.stringify({kind:'optimizer-negative-progress',name,proof:[...proof]}));}
    const immutable=paths.file('src/platform/selected-async-fixture.ts'),initial='export function asyncBoundary(){return 23;}\n',url='/@fs/'+immutable.replaceAll('\\','/');
    fs.writeFileSync(immutable,initial,{flag:'wx'});
    const other=paths.file('src/platform/selected-other-async-fixture.ts'),otherInitial='export function otherBoundary(){return 31;}\n';fs.writeFileSync(other,otherInitial,{flag:'wx'});
    let run,baseline,lock;
    for(const phase of ['transform','http','http-cached','http-unrelated','http-cached-unrelated','startup']){
        let entered,release,pending,armed=!phase.includes('cached');
        const enteredPromise=new Promise(resolve=>{entered=resolve;}),released=new Promise(resolve=>{release=resolve;});
        try{
            const observe=config=>{
                if(phase!=='startup')config.plugins.push({name:'fixture-transform-mutation-barrier',enforce:'post',transform:{order:'post',handler:async(code,id)=>{
                    if(!armed||path.resolve(id.split('?')[0])!==path.resolve(immutable))return;entered();await released;return null;
                }}});
                else{
                    const plugin=config.optimizeDeps.rolldownOptions.plugins[0],generate=plugin.generateBundle.handler;
                    plugin.generateBundle.handler=async function(options,bundle,isWrite){generate.call(this,options,bundle,isWrite);if(isWrite){entered();await released;}};
                }
            };
            if(phase!=='startup'){
                run=await observedSelectedServer(paths,'demo_typeser.dba',observe);
                if(phase==='transform')pending=run.server.transformRequest(url).then(value=>({value}),error=>({error}));
                else{
                    const endpoint='http://127.0.0.1:'+run.port+url,headers={};
                    if(phase.includes('cached')){
                        const first=await fetch(endpoint);assert.equal(first.status,200);await first.text();headers['If-None-Match']=first.headers.get('etag');assert.ok(headers['If-None-Match']);
                        const cached=await fetch(endpoint,{headers});assert.equal(cached.status,304);await cached.text();
                        armed=true;run.server.environments.client.moduleGraph.invalidateAll();
                    }
                    pending=fetch(endpoint,{headers}).then(async response=>({value:{status:response.status,body:await response.text()}}),error=>({error}));
                }
            }else pending=observedSelectedServer(paths,'demo_typeser.dba',observe).then(value=>({value}),error=>({error}));
            await bounded(enteredPromise);
            if(phase.endsWith('-unrelated'))fs.writeFileSync(other,otherInitial+'// unrelated immutable changed during HTTP await\n');
            else fs.writeFileSync(immutable,initial+'// immutable changed during awaited '+phase+'\n');
            release();const result=await pending;
            if(phase.endsWith('-unrelated')){
                assert.equal(result.value?.status,phase.includes('cached')?304:200);
                assert.throws(()=>run.policy.assertCurrent(),/selected_vite_immutable_changed/);
            }
            else if(phase.startsWith('http')){assert.equal(result.value?.status,503);assert.match(result.value.body,/selected_vite_immutable_changed/);}
            else{assert.ok(result.error,'awaited operation must refuse');assert.match(result.error.message,/selected_vite_immutable_changed/);}
            checked(phase.endsWith('-unrelated')?'actual public '+phase+' allows unrelated drift until retained full check':
                'actual public '+phase+' await barrier catches watcher-disabled served mutation before admission/response');
        }finally{
            release();if(pending)await pending;fs.writeFileSync(immutable,initial);fs.writeFileSync(other,otherInitial);if(run)await run.server.close();run=null;
        }
    }
    for(const kind of ['missing-map','changed-map','changed-code','extra-output','metadata-file-drift']){
        let before;
        await assert.rejects(observedSelectedServer(paths,'demo_typeser.dba',()=>{},(server,policy)=>{
            const metadata=server.environments.client.depsOptimizer.metadata,entry=metadata.optimized['@iconify-icons/mdi/account-circle'],file=kind.includes('map')?entry.file+'.map':entry.file;
            before={kind,path:file,sha256:createHash('sha256').update(fs.readFileSync(file)).digest('hex')};
            if(kind==='missing-map')fs.unlinkSync(file);
            else if(kind==='changed-map'){const map=JSON.parse(fs.readFileSync(file,'utf8'));map.names.push('SYNTHETIC_CHANGED_MAP');fs.writeFileSync(file,JSON.stringify(map));}
            else if(kind==='changed-code')fs.appendFileSync(file,'\n// SYNTHETIC_CHANGED_OUTPUT\n');
            else if(kind==='extra-output')fs.writeFileSync(path.join(path.dirname(file),'unregistered-output.js'),'export function unexpected(){return 1;}\n',{flag:'wx'});
            else entry.file=path.join(policy.cacheDirectory,'deps','unregistered-output.js');
        }),/selected_vite_input_unavailable|selected_optimizer_(?:map_changed|output_changed|output_invalid)/);
        checked('post-native-write '+kind+' refuses before selected admission',before);
    }
    for(const action of ['stale-hash','unknown-output','changed-output','changed-dependency','double-binding']){
        let file,original;
        try{
            run=await observedSelectedServer(paths,'demo_typeser.dba',()=>{});
            const entry=run.server.environments.client.depsOptimizer.metadata.optimized['@iconify-icons/mdi/account-circle'];
            let request='/@fs/'+entry.file.replaceAll('\\','/')+'?v='+entry.browserHash;
            if(action==='stale-hash')request=request.replace(entry.browserHash,'stale-selected-fixture');
            else if(action==='unknown-output')request='/@fs/'+path.join(path.dirname(entry.file),'unregistered.js').replaceAll('\\','/');
            else if(action==='changed-output'||action==='changed-dependency'){
                file=action==='changed-output'?entry.file:mdiInput(paths,'account-circle');original=fs.readFileSync(file);
                fs.appendFileSync(file,'\n// SYNTHETIC_CHANGED_CAPTURE\n');
            }
            if(action==='changed-dependency'){
                assert.ok(await run.server.transformRequest(request));
                const allowed=await fetch('http://127.0.0.1:'+run.port+request);assert.equal(allowed.status,200);await allowed.text();
                assert.throws(()=>run.policy.assertCurrent(),/selected_vite_dependency_changed/);
            }
            else if(action==='double-binding')assert.throws(()=>run.policy.finishStartup(run.server),/selected_vite_server_mismatch/);
            else await assert.rejects(run.server.transformRequest(request),/selected_vite_optimized_unknown|selected_vite_dependency_changed/);
            const response=await fetch('http://127.0.0.1:'+run.port+request);assert.equal(response.status,503);assert.match(await response.text(),/selected_/);
            checked(action==='changed-dependency'?'optimized owning-file response permits unrelated npm-input drift until full check latches refusal':
                action+' refuses direct and actual HTTP access with a latched failure');
        }finally{if(file)fs.writeFileSync(file,original);if(run)await run.server.close();run=null;}
    }
    for(const kind of ['optimized-js-cached','mapped-js-sidecar','map-response','font-response','vite-client-response','vite-env-response']){
        let file,original;
        try{
            run=await observedSelectedServer(paths,'demo_typeser.dba',()=>{});
            const base='http://127.0.0.1:'+run.port,full=run.policy.assertCurrent.bind(run.policy),audits=[];
            run.policy.assertCurrent=()=>{audits.push('full');full();};
            let request;
            if(kind.startsWith('vite-')){
                const name=kind==='vite-client-response'?'client':'env';
                file=paths.file('node_modules/vite/dist/client/'+name+'.mjs');request='/@vite/'+name;
            }else if(kind==='font-response'){
                file=[...run.policy.fonts.keys()][0];assert.ok(file);request='/@fs/'+file.replaceAll('\\','/');
            }else{
                const [js,output]=[...run.policy.optimized].find(([,value])=>kind==='optimized-js-cached'||value.declaration.kind==='mapped')??[];
                assert.ok(js&&output,'native optimizer must provide the owning output');
                const map=output.declaration.kind==='mapped'?paths.file(path.relative(paths.root,path.join(run.policy.cacheDirectory,'deps',output.declaration.mapFileName)).replaceAll('\\','/')):null;
                file=kind==='optimized-js-cached'?js:map;assert.ok(file);
                request='/@fs/'+(kind==='map-response'?file:js).replaceAll('\\','/')+'?v='+output.browserHash;
            }
            const first=await fetch(base+request);assert.equal(first.status,200,await first.clone().text());await first.text();
            const headers=first.headers.has('etag')?{'If-None-Match':first.headers.get('etag')}:{};
            assert.deepEqual(audits,[]);
            original=fs.readFileSync(file);fs.appendFileSync(file,'\n');
            const refused=await fetch(base+request,{headers});assert.equal(refused.status,503);assert.match(await refused.text(),/selected_vite_dependency_changed/);
            assert.deepEqual(audits,[],'owning-file failure must not be supplied by a whole-input audit');
            fs.writeFileSync(file,original);
            const latched=await fetch(base+request);assert.equal(latched.status,503);await latched.text();
            checked(kind+' checks its own backing bytes on cached/direct HTTP and latches refusal without a full scan');
        }finally{if(file&&original)fs.writeFileSync(file,original);if(run)await run.server.close();run=null;}
    }
    await assert.rejects(observedSelectedServer(paths,'demo_typeser.dba',()=>{},(server,policy)=>{
        policy.finishStartup({httpServer:null,middlewares:server.middlewares,environments:server.environments});
    }),/selected_vite_server_mismatch/);checked('different returned public server resources refuse original-server binding');
    for(const kind of ['captured-dependency-parent','captured-output-parent','captured-output-leaf']){
        let original,retained,replaced=false;
        try{
            run=await observedSelectedServer(paths,'demo_typeser.dba',()=>{});
            const entry=run.server.environments.client.depsOptimizer.metadata.optimized['@iconify-icons/mdi/account-circle'];
            original=kind==='captured-dependency-parent'?paths.file('node_modules/@iconify-icons/bi'):kind==='captured-output-parent'?path.dirname(entry.file):entry.file;
            paths.physical(original);retained=paths.file('.local/retained-captured-'+randomUUID());
            const target=kind==='captured-output-leaf'?paths.mkdir('.local/captured-leaf-directory-'+randomUUID()):retained;
            fs.renameSync(original,retained);fs.symlinkSync(target,original,'junction');replaced=true;
            assert.throws(()=>run.policy.assertCurrent(),/selected_vite_input_unavailable/);
            const response=await fetch('http://127.0.0.1:'+run.port+'/@fs/'+entry.file.replaceAll('\\','/')+'?v='+entry.browserHash);
            assert.equal(response.status,503);assert.match(await response.text(),/selected_vite_input_unavailable/);
            checked(kind+' junction refuses with a fresh per-call ancestor set and exact leaf check');
        }finally{
            if(replaced)fs.unlinkSync(original);if(retained&&fs.existsSync(retained))fs.renameSync(retained,original);
            if(run)await run.server.close();run=null;
        }
    }
    for(const kind of ['output','dependency']){
        let file,original;
        try{
            run=await selectedViteServer(paths,'demo_typeser.dba','.local/warm-negative-'+randomUUID());await run.server.close();
            file=kind==='dependency'?mdiInput(paths,'account-circle'):run.server.environments.client.depsOptimizer.metadata.optimized['@iconify-icons/mdi/account-circle'].file;
            original=fs.readFileSync(file);fs.appendFileSync(file,'\n// SYNTHETIC_WARM_DRIFT\n');
            assert.throws(()=>new SelectedVitePolicy({root:paths.root,application:'demo_typeser.dba',fullInputs:paths.inputs(),authoringRoots:['solutions.demo/demo_typeser'],
                cacheDirectory:path.relative(paths.root,run.policy.cacheDirectory).replaceAll('\\','/'),predecessor:run.policy}),/selected_vite_dependency_changed/);
            checked('live warm predecessor '+kind+' drift refuses without rebasing captured bytes');
        }finally{if(file)fs.writeFileSync(file,original);if(run)await run.server.close();run=null;}
    }
    const privateJson=paths.file('.local/private-boundary.json');fs.writeFileSync(privateJson,'{"sentinel":"SYNTHETIC_PRIVATE_HTTP"}\n',{flag:'wx'});
    try{
        baseline=await nativeServer(paths);const privateUrl='/@fs/'+privateJson.replaceAll('\\','/');
        const response=await fetch('http://127.0.0.1:'+baseline.httpServer.address().port+privateUrl),body=await response.text();assert.equal(response.status,200);assert.ok(body.includes('SYNTHETIC_PRIVATE_HTTP'));
        await baseline.close();baseline=null;run=await observedSelectedServer(paths,'demo_typeser.dba',()=>{});lock=await lockedFixtureFile(privateJson,paths.root);lock.assertHeld();
        const guarded=await fetch('http://127.0.0.1:'+run.port+privateUrl);assert.equal(guarded.status,503);assert.match(await guarded.text(),/selected_vite_source_scope/);lock.assertHeld();
        checked('native static private JSON reader reaches sentinel; selected HTTP refuses scope while exact payload remains kernel-locked',
            {kind:'private-HTTP-native-control',nativeBodySha256:createHash('sha256').update(body).digest('hex')});
    }finally{try{if(lock)await lock.release();}finally{if(run)await run.server.close();if(baseline)await baseline.close();}lock=null;run=null;baseline=null;}
    const mapped=paths.file('solutions.demo/demo_typeser/input-map-boundary.js'),mapFile=paths.file('.local/native-input-map.json'),mappedUrl='/@fs/'+mapped.replaceAll('\\','/');
    fs.writeFileSync(mapFile,JSON.stringify({version:3,sources:['original-input.js'],sourcesContent:['export function originalInput(){return "SYNTHETIC_NATIVE_MAP";}'],names:[],mappings:'AAAA'}),{flag:'wx'});
    fs.writeFileSync(mapped,'export function mapBoundary(){return 29;}\n//# sourceMappingURL='+path.relative(path.dirname(mapped),mapFile).replaceAll('\\','/')+'\n',{flag:'wx'});
    try{
        baseline=await nativeServer(paths);const native=await baseline.transformRequest(mappedUrl);assert.ok(JSON.stringify(native.map).includes('SYNTHETIC_NATIVE_MAP'));
        await baseline.close();baseline=null;run=await observedSelectedServer(paths,'demo_typeser.dba',()=>{});lock=await lockedFixtureFile(mapFile,paths.root);lock.assertHeld();
        await assert.rejects(run.server.transformRequest(mappedUrl),/selected_vite_input_map_unsupported/);lock.assertHeld();
        checked('native JS input-map extraction reaches real sentinel; selected annotation refusal precedes the held map reader');
    }finally{try{if(lock)await lock.release();}finally{if(run)await run.server.close();if(baseline)await baseline.close();}lock=null;run=null;baseline=null;}
    const bareFile=paths.file('solutions.demo/demo_typeser/unknown-bare-boundary.ts'),bareUrl='/@fs/'+bareFile.replaceAll('\\','/');
    for(const item of [{specifier:'@jridgewell/trace-mapping',binding:'TraceMap',held:paths.file('node_modules/@jridgewell/trace-mapping/package.json')},
        {specifier:'@iconify-icons/mdi/rocket',binding:'default',held:mdiInput(paths,'rocket')}]){
        fs.writeFileSync(bareFile,'export {'+item.binding+'} from '+JSON.stringify(item.specifier)+';\n');
        try{
            baseline=await nativeServer(paths);const native=await baseline.transformRequest(bareUrl);assert.ok(native);
            const ast=parse(native.code,{sourceType:'module'}),entry=ast.program.body.find(node=>node.type==='ExportNamedDeclaration'&&node.source);assert.ok(entry);
            const target=await baseline.transformRequest(entry.source.value);assert.ok(target&&target.code.length>100);
            await baseline.close();baseline=null;run=await observedSelectedServer(paths,'demo_typeser.dba',()=>{});lock=await lockedFixtureFile(item.held,paths.root);lock.assertHeld();
            await assert.rejects(run.server.transformRequest(bareUrl),/selected_vite_bare_unsupported/);lock.assertHeld();
            checked('unknown '+item.specifier+' is reachable natively and refused before its held package/deep input can be resolved');
        }finally{try{if(lock)await lock.release();}finally{if(run)await run.server.close();if(baseline)await baseline.close();}lock=null;run=null;baseline=null;}
    }
    console.log(JSON.stringify({kind:'selected-vite-negative-gates',checks:checks.length,names:checks,proof}));
}
async function main(mode='positive'){
    const fixture=await physicalViteFixture('selected-vite-optimizer-'+mode),prefix=path.join(fixture.directory,mode+'-'+randomUUID());
    const args=['--experimental-vm-modules',fixture.paths.file('src/test/launcher/check-selected-vite-optimizer.mjs'),mode==='positive'?'--fixture-run':'--'+mode+'-run',fixture.paths.root];
    if(mode==='native-gates')args.unshift('--trace-event-categories=node.fs.async','--trace-event-file-pattern='+prefix+'.trace.json');
    const out=fs.openSync(prefix+'.stdout.log','wx'),err=fs.openSync(prefix+'.stderr.log','wx'),stdout=[],stderr=[];
    const child=spawn(process.execPath,args,{cwd:fixture.paths.root,env:{...process.env,NODE_ENV:'development'},windowsHide:true,stdio:['ignore','pipe','pipe']});
    child.stdout.on('data',d=>{fs.writeSync(out,d);stdout.push(d);});child.stderr.on('data',d=>{fs.writeSync(err,d);stderr.push(d);});
    const close=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}));});
    fs.closeSync(out);fs.closeSync(err);
    const record={format:1,command:{file:process.execPath,args,cwd:fixture.paths.root},originalChildPid:child.pid,...close,
        stdout:Buffer.concat(stdout).toString('utf8'),stderr:Buffer.concat(stderr).toString('utf8')};
    let trace;
    if(mode==='native-gates'){
        const bytes=fs.readFileSync(prefix+'.trace.json');trace=JSON.parse(bytes.toString('utf8')).traceEvents;
        record.trace={path:prefix+'.trace.json',sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length};
    }
    fs.writeFileSync(prefix+'.json',JSON.stringify(record,null,2)+'\n',{flag:'wx'});
    assert.equal(close.code,0,record.stderr);assert.equal(close.signal,null);
    const kind=mode==='graphs'?'selected-vite-entry-graphs':mode==='profile'?'selected-vite-graph-profile':mode==='native-gates'?'selected-vite-native-gates':mode==='boundaries'?'selected-vite-boundary-gates':mode==='negatives'?'selected-vite-negative-gates':mode==='routes'?'selected-vite-route-gates':'selected-vite-optimizer-positive';
    const result=JSON.parse(record.stdout.trim().split(/\r?\n/).findLast(line=>line.startsWith('{"kind":"'+kind+'"')));
    if(mode==='native-gates'){
        const control=result.proof.find(value=>value.kind==='native-optimized-reader-negative-control');assert.ok(control);
        const normalize=name=>path.normalize(name.startsWith('\\\\?\\UNC\\')?'\\\\'+name.slice(8):name.startsWith('\\\\?\\')?name.slice(4):name).replaceAll('\\','/').toLowerCase();
        const opens=trace.filter(event=>event.name==='open'&&event.ph==='b'&&typeof event.args?.path==='string'&&normalize(event.args.path)===normalize(control.file));
        assert.equal(opens.length,control.expectedAsyncOpens,'real async native optimized read must occur in both unlocked and held phases');
    }
    console.log(JSON.stringify({kind:'selected-vite-optimizer',record:prefix+'.json',result}));
}
async function routeRun(root){
    const paths=new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));
    assert.equal(paths.root,path.resolve(root));assert.equal(fs.realpathSync(process.cwd()),paths.root);
    let baseline,run;
    const checks=[];
    try{
        baseline=await nativeServer(paths);run=await selectedViteServer(paths);
        for(const route of ['/','/?mode=md&md=configuration&sys=dba_root_layout','/?token=fixture-browser-state&first_start=1','/configuration?token=fixture-browser-state','/index.html?state=fixture-auth-state']){
            const reference=await fetch('http://127.0.0.1:'+baseline.httpServer.address().port+route),native=await reference.text();assert.equal(reference.status,200,native);
            const result=await fetch('http://127.0.0.1:'+run.port+route),body=await result.text();
            console.log(JSON.stringify({kind:'optimizer-route-progress',route,nativeStatus:reference.status,selectedStatus:result.status,selectedRefusal:result.status===200?null:body}));
            assert.equal(result.status,200,body);assert.ok(body.includes('/@vite/client'));assert.ok(body.includes('/main.tsx'));checks.push(route);
        }
        const head=await fetch('http://127.0.0.1:'+run.port+'/?token=fixture-browser-state&first_start=1',{method:'HEAD'});
        assert.equal(head.status,200);assert.equal(await head.text(),'');checks.push('HEAD captured page with application query');
        for(const method of ['GET','HEAD']){
            const icon=await fetch('http://127.0.0.1:'+run.port+'/favicon.ico',{method});
            assert.equal(icon.status,404);assert.equal(await icon.text(),'');
            run.policy.assertCurrent();assert.equal(run.server.httpServer.listening,true);
            checks.push(method+' optional favicon is an empty 404 without refusing policy');
        }
        const main=await fetch('http://127.0.0.1:'+run.port+'/main.tsx');
        assert.equal(main.status,200,await main.text());run.policy.assertCurrent();
        checks.push('main.tsx still loads after both favicon probes');
        const postIcon=await fetch('http://127.0.0.1:'+run.port+'/favicon.ico',{method:'POST'});
        assert.equal(postIcon.status,405);assert.equal(await postIcon.text(),'');run.policy.assertCurrent();
        checks.push('POST favicon retains the existing method refusal');
        await run.server.close();run=null;
        run=await selectedViteServer(paths,'demo_typeser.app');
        const home=await fetch('http://127.0.0.1:'+run.port+'/home');
        assert.equal(home.status,200);
        assert.match(await home.text(),/<link\b[^>]+href="\/favicon\.ico"/);
        const expectedIcon=fs.readFileSync(paths.file('solutions.demo/demo_typeser/app/public/favicon.ico'));
        for(const method of ['GET','HEAD']){
            const icon=await fetch('http://127.0.0.1:'+run.port+'/favicon.ico',{method});
            assert.equal(icon.status,200);
            assert.equal(icon.headers.get('content-type'),'image/x-icon');
            assert.equal(Number(icon.headers.get('content-length')),expectedIcon.length);
            assert.deepEqual(Buffer.from(await icon.arrayBuffer()),method==='GET'?expectedIcon:Buffer.alloc(0));
            checks.push(method+' serves the registered Tasks favicon');
        }
        await run.server.close();run=null;
        for(const route of ['/main.tsx?mode=md','/@fs/'+paths.file('solutions.demo/demo_typeser/dba/index.html').replaceAll('\\','/'),'/other.html','/bad%00route','/favicon.ico?v=fixture']){
            run=await selectedViteServer(paths);
            const result=await fetch('http://127.0.0.1:'+run.port+route),body=await result.text();assert.equal(result.status,503,body);assert.match(body,/selected_vite_(?:query_unsupported|source_asset_unsupported|id_invalid)/);
            checks.push('refused unsupported module/HTML route '+route);await run.server.close();run=null;
        }
        console.log(JSON.stringify({kind:'selected-vite-route-gates',checks:checks.length,names:checks}));
    }finally{if(run)await run.server.close();if(baseline)await baseline.close();}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))
    (process.argv[2]==='--fixture-run'?fixtureRun(process.argv[3]):process.argv[2]==='--graphs-run'?graphRun(process.argv[3]):process.argv[2]==='--profile-run'?graphRun(process.argv[3],true):process.argv[2]==='--native-gates-run'?nativeGateRun(process.argv[3]):process.argv[2]==='--boundaries-run'?boundaryRun(process.argv[3]):process.argv[2]==='--negatives-run'?negativeRun(process.argv[3]):process.argv[2]==='--routes-run'?routeRun(process.argv[3]):main(process.argv[2]==='--graphs'?'graphs':process.argv[2]==='--profile'?'profile':process.argv[2]==='--native-gates'?'native-gates':process.argv[2]==='--boundaries'?'boundaries':process.argv[2]==='--negatives'?'negatives':process.argv[2]==='--routes'?'routes':'positive')).catch(error=>{console.error(error);process.exitCode=1;});

