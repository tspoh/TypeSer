import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import {spawn} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createServer} from '../../../node_modules/vite/dist/node/index.js';
import {LauncherPaths} from '../../tooling/launcher-paths.ts';
import {SelectedVitePolicy} from '../../tooling/selected-vite-policy.ts';
import {createTypeSerViteConfig} from '../../tooling/vite-config.ts';
import {devClassSourcePlugin} from '../../tooling/vite-dev-class-source.ts';

export async function physicalViteFixture(label) {
    const source=new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));
    assert.equal(fs.realpathSync(process.cwd()),source.root);
    const directory=source.mkdir('.local/verification/'+label+'-'+randomUUID()),root=path.join(directory,'project');
    fs.mkdirSync(root);
    for(const name of Object.keys(source.inputs())){
        const target=path.join(root,name);fs.mkdirSync(path.dirname(target),{recursive:true});
        fs.writeFileSync(target,fs.readFileSync(source.file(name)),{flag:'wx'});
    }
    async function copy(relative){
        // npm links these workspace packages back into the checkout. Mirror the links inside the fixture.
        const workspaceRoot = relative === 'node_modules/typeser' ? '.' :
            relative === 'node_modules/typeser-empty-template' ? 'solutions.demo/empty_template' : undefined;
        if (workspaceRoot && fs.lstatSync(path.join(source.root,relative)).isSymbolicLink()) {
            assert.equal(fs.realpathSync(path.join(source.root,relative)),fs.realpathSync(path.join(source.root,workspaceRoot)));
            const packageTarget = path.join(root,workspaceRoot);
            fs.symlinkSync(packageTarget,path.join(root,relative),process.platform === 'win32' ? 'junction' : 'dir');
            return;
        }
        const from=source.file(relative),to=path.join(root,relative),item=fs.lstatSync(from);
        assert.ok(!item.isSymbolicLink());
        if(item.isDirectory()){fs.mkdirSync(to);for(const name of fs.readdirSync(from).sort())await copy(relative+'/'+name);}
        else{assert.ok(item.isFile());fs.writeFileSync(to,fs.readFileSync(from),{flag:'wx'});}
    }
    await copy('node_modules');
    return {source,paths:new LauncherPaths(root),directory};
}
export async function bounded(operation,ms=30000){
    let timer;
    try{return await Promise.race([operation,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('fixture_timeout')),ms);})]);}
    finally{clearTimeout(timer);}
}
export async function lockedFixtureFile(file,root) {
    assert.ok(path.resolve(file).startsWith(path.resolve(root)+path.sep));
    const literal="'"+file.replaceAll("'","''")+"'";
    const command="$ErrorActionPreference='Stop'; $stream=$null; try { $stream=[System.IO.File]::Open("+literal+",[System.IO.FileMode]::Open,[System.IO.FileAccess]::Read,[System.IO.FileShare]::None); if($null -eq $stream){throw 'fixture_lock_missing'}; [Console]::Out.WriteLine('TYPESER_FIXTURE_LOCKED'); [Console]::In.ReadLine() | Out-Null } catch { [Console]::Error.WriteLine('fixture_lock_failed'); exit 1 } finally { if($null -ne $stream){$stream.Dispose()} }";
    const executable=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const child=spawn(executable,['-NoProfile','-NonInteractive','-Command',command],{cwd:root,windowsHide:true,stdio:['pipe','pipe','pipe']});
    let text='',error='',resolveReady,rejectReady,exit=null,releaseRequested=false,unexpectedClose=false,releasePromise=null;
    const ready=new Promise((resolve,reject)=>{resolveReady=resolve;rejectReady=reject;});
    const closed=new Promise(resolve=>child.once('close',(code,signal)=>{
        exit={code,signal};unexpectedClose=!releaseRequested;
        if(!text.includes('TYPESER_FIXTURE_LOCKED')||unexpectedClose)rejectReady(new Error(error||'fixture_lock_closed_early'));
        resolve(exit);
    }));
    child.once('error',failure=>{error+='spawn:'+failure.message;rejectReady(failure);});
    child.stdin.on('error',failure=>{error+='stdin:'+failure.code;rejectReady(failure);});
    child.stdout.on('data',data=>{
        text+=data;
        if(text.length>4096){rejectReady(new Error('fixture_lock_output_limit'));return;}
        if(text.trim()==='TYPESER_FIXTURE_LOCKED')resolveReady();
        else if(text.includes('\n'))rejectReady(new Error('fixture_lock_output_invalid'));
    });
    child.stderr.on('data',data=>{error+=data;rejectReady(new Error('fixture_lock_stderr'));});
    try{await bounded(ready,10000);}catch(failure){releaseRequested=true;child.stdin.end();await closed;throw failure;}
    function assertHeld(){
        assert.equal(exit,null,'original lock child must remain open');
        assert.equal(error,'','lock helper must have no errors');
        assert.equal(text.trim(),'TYPESER_FIXTURE_LOCKED');
        assert.throws(()=>fs.readFileSync(file),failure=>{
            assert.ok(['EBUSY','EACCES','EPERM'].includes(failure.code),'held read must fail by file sharing');
            assert.equal(path.resolve(failure.path).toLowerCase(),path.resolve(file).toLowerCase(),'exact held path');
            return true;
        });
        assert.equal(exit,null);
    }
    return {assertHeld,release:()=>{
        if(releasePromise)return releasePromise;
        releaseRequested=true;
        releasePromise=(async()=>{
            const delivered=new Promise((resolve,reject)=>{
                try{child.stdin.end('\n',failure=>failure?reject(failure):resolve());}catch(failure){reject(failure);}
            });
            const [write,result]=await Promise.allSettled([delivered,closed]);
            assert.equal(result.status,'fulfilled');
            if(result.status==='fulfilled'){assert.equal(result.value.code,0,error);assert.equal(result.value.signal,null);}
            if(write.status==='rejected')throw write.reason;
            assert.equal(unexpectedClose,false,'no early original lock-child close');
            assert.equal(error,'','lock helper stderr/stdin/spawn failure');
        })();
        return releasePromise;
    }};
}
export async function selectedViteServer(paths,application='demo_typeser.dba',cacheDirectory='.local/fixture-cache/'+randomUUID(),predecessor=undefined,observe=undefined) {
    const startupStarted=performance.now();
    const registry=JSON.parse(fs.readFileSync(paths.file('common-resources/typeser-demo-apps.json'),'utf8'));
    const policy=new SelectedVitePolicy({root:paths.root,application,fullInputs:paths.inputs(),
        authoringRoots:[registry.schemas[registry.applications[application].schema].sourcePath],cacheDirectory,predecessor});
    if(observe)await observe(policy);
    const previous=process.cwd();process.chdir(paths.file(registry.applications[application].sourcePath));
    let server;
    try{
        const config=await createTypeSerViteConfig({projectRoot:paths.root,mode:'development',application,environment:'dev',
            selected:{policy,deployToken:'fixture-token'}});
        server=await createServer({...config,configFile:false,server:{...config.server,port:0,strictPort:true},logLevel:'silent'});
        policy.assertCurrent();
        await server.listen();policy.finishStartup(server);
        return {server,policy,port:server.httpServer.address().port,startupElapsedMs:performance.now()-startupStarted};
    }catch(error){if(server)await server.close();throw error;}
    finally{process.chdir(previous);}
}
export async function tracedViteCase(fixture,mode,relative,expectation='refuse') {
    const prefix=path.join(fixture.directory,mode+'-'+randomUUID()),trace=prefix+'.trace.json';
    const args=['--trace-event-categories=node.fs.async','--trace-event-file-pattern='+trace,
        fixture.paths.file('src/test/launcher/check-selected-vite-css.mjs'),'--native-case',fixture.paths.root,mode,relative,expectation];
    const stdout=[],stderr=[];
    const out=fs.openSync(prefix+'.stdout.log','wx'),err=fs.openSync(prefix+'.stderr.log','wx');
    const child=spawn(process.execPath,args,{cwd:fixture.paths.root,env:{...process.env,NODE_ENV:'development'},windowsHide:true,stdio:['ignore','pipe','pipe']});
    child.stdout.on('data',data=>{stdout.push(data);fs.writeSync(out,data);});
    child.stderr.on('data',data=>{stderr.push(data);fs.writeSync(err,data);});
    const close=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}));});
    fs.closeSync(out);fs.closeSync(err);
    const text=Buffer.concat(stdout).toString('utf8'),error=Buffer.concat(stderr).toString('utf8');
    const traceBytes=fs.readFileSync(trace),events=JSON.parse(traceBytes.toString('utf8')).traceEvents;
    assert.ok(Array.isArray(events));
    const record={format:1,command:{file:process.execPath,args,cwd:fixture.paths.root},...close,stdout:text,stderr:error,
        trace:{path:trace,sha256:createHash('sha256').update(traceBytes).digest('hex'),bytes:traceBytes.length,originalChildPid:child.pid},
        input:{path:relative,sha256:createHash('sha256').update(fs.readFileSync(fixture.paths.file(relative))).digest('hex')}};
    fs.writeFileSync(prefix+'.json',JSON.stringify(record,null,2)+'\n',{flag:'wx'});
    assert.equal(close.code,0,error);assert.equal(close.signal,null);
    const normalize=name=>path.normalize(name.startsWith('\\\\?\\UNC\\')?'\\\\'+name.slice(8):name.startsWith('\\\\?\\')?name.slice(4):name).replaceAll('\\','/').toLowerCase();
    const opens=events.filter(event=>event.name==='open'&&event.ph==='b'&&typeof event.args?.path==='string')
        .map(event=>normalize(event.args.path));
    return {record:prefix+'.json',opens,result:JSON.parse(text.trim().split(/\r?\n/).findLast(line=>line.startsWith('{"kind":"native-css-case"')))};
}
async function nativeCase(root,mode,relative,expectation) {
    const source=new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url))),paths=new LauncherPaths(root);
    assert.equal(paths.root,source.root);assert.equal(fs.realpathSync(process.cwd()),source.root);
    const absolute=paths.file(relative),url='/@fs/'+absolute.replaceAll('\\','/');
    let server,policy,lock;
    try{
        if(expectation==='locked-map')lock=await lockedFixtureFile(paths.file('solutions.demo/demo_typeser/css-cases/.local/input.map'),paths.root);
        if(mode==='selected'){
            const result=await selectedViteServer(paths);server=result.server;policy=result.policy;
        }else{
            const classes=devClassSourcePlugin({sourceRoot:paths.root,ideaProject:'T2'});
            server=await createServer({root:paths.file('solutions.demo/demo_typeser/dba'),configFile:false,envDir:false,publicDir:false,
                cacheDir:paths.file('.local/native-css-cache/'+randomUUID()),css:{devSourcemap:expectation==='locked-map',modules:{generateScopedName:classes.generateScopedName},postcss:{map:false,plugins:[]}},
                optimizeDeps:{noDiscovery:true,include:[]},server:{host:'127.0.0.1',port:0,strictPort:true},logLevel:'silent'});
            await server.listen();
        }
        if(expectation==='html'){
            const started=performance.now(),base='http://127.0.0.1:'+server.httpServer.address().port;
            const response=await fetch(base+'/'),html=await response.text();assert.equal(response.status,200,html);
            const scripts=[...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/g)].map(match=>new URL(match[1],base));
            assert.ok(scripts.some(url=>url.pathname==='/@vite/client'));
            const main=scripts.find(url=>url.pathname==='/main.tsx');assert.ok(main,'captured real HTML main route');
            let requests=1;
            for(const script of scripts){assert.equal(script.origin,base);const loaded=await fetch(script);requests++;const code=await loaded.text();assert.equal(loaded.status,200,code);}
            console.log(JSON.stringify({kind:'native-css-case',mode,htmlStatus:response.status,scripts:scripts.map(url=>url.pathname),requests,elapsedMs:performance.now()-started}));
            return;
        }
        if(lock)lock.assertHeld();
        let code=null,refusal=null;
        try{code=(await server.transformRequest(url))?.code??null;}
        catch(error){
            refusal=error.message;
            if(expectation==='locked-map'&&mode==='native')assert.match(refusal,/EBUSY|EACCES|EPERM/);
            else if(expectation==='refuse'&&mode==='selected')assert.match(refusal,/selected_css_unsupported/);
            else throw error;
        }
        if(expectation==='positive'||expectation==='locked-map'&&mode==='selected')assert.equal(refusal,null);
        const sanity=await fsp.readFile(paths.file('.local/private-css/trace-sanity.txt'),'utf8');
        assert.equal(sanity,'native trace positive sanity');
        console.log(JSON.stringify({kind:'native-css-case',mode,refusal,containsSentinel:code?.includes('rgb(1,2,3)')||code?.includes('fixture-sentinel')||false,
            codeSha256:code===null?null:createHash('sha256').update(code).digest('hex'),code}));
    }finally{
        let serverError;
        try{policy?.closeAdmission();if(server)await server.close();}catch(error){serverError=error;}
        finally{
            try{if(lock)await lock.release();}catch(error){if(serverError)throw new AggregateError([serverError,error],'fixture server and lock cleanup failed');throw error;}
        }
        if(serverError)throw serverError;
    }
}
async function main(mapOnly=false,htmlOnly=false){
    const fixture=await physicalViteFixture('selected-vite-css-trace'),{paths}=fixture,checks=[];
    if(htmlOnly){
        const result=await tracedViteCase(fixture,'selected','solutions.demo/demo_typeser/dba/index.html','html');
        console.log(JSON.stringify({kind:'selected-vite-html-control',record:result.record,result:result.result,status:'targeted-owning-route-control-only'}));return;
    }
    const privateDir=paths.mkdir('.local/private-css'),privateCss=path.join(privateDir,'native.css');
    fs.writeFileSync(privateCss,'.sentinel{color:rgb(1,2,3)}');
    const sanity=path.join(privateDir,'trace-sanity.txt');fs.writeFileSync(sanity,'native trace positive sanity');
    fs.writeFileSync(privateCss,':export {tone:rgb(1,2,3)} .sentinel{color:rgb(1,2,3)}');
    const privateSvg=path.join(privateDir,'native.svg');fs.writeFileSync(privateSvg,'<svg xmlns="http://www.w3.org/2000/svg"><path id="fixture-sentinel" d="M0 0h1v1z"/></svg>');
    const cases=paths.mkdir('solutions.demo/demo_typeser/css-cases'),cssUrl=JSON.stringify(privateCss.replaceAll('\\','/')),svgUrl=JSON.stringify(privateSvg.replaceAll('\\','/')+'?inline');
    const causal=[
        {name:'import.module.css',code:'@import '+cssUrl+'; .local{color:red}',target:privateCss},
        {name:'import.css',code:'@import '+cssUrl+'; .local{color:red}',target:privateCss},
        {name:'composes.module.css',code:'.local{composes:sentinel from '+cssUrl+';color:red}',target:privateCss},
        {name:'value-from.module.css',code:'@value tone from '+cssUrl+'; .local{color:tone}',target:privateCss},
        {name:'icss.module.css',code:':import('+cssUrl+'){tone:tone} .local{color:tone}',target:privateCss},
        {name:'value-url.module.css',code:'@value asset:url('+svgUrl+'); .local{background:asset}',target:privateSvg},
        {name:'nested-url.module.css',code:'.local{background:var(--asset,url('+svgUrl+'))}',target:privateSvg},
        {name:'image-set.module.css',code:'.local{background:image-set('+svgUrl+' 1x)}',target:privateSvg}
    ];
    const grammar=[
        ['compose-with.module.css','.local{compose-with:sentinel from '+cssUrl+'}'],
        ['escaped.module.css','.local{background:u\\72l('+svgUrl+')}'],
        ['comment.module.css','.local{background:u/**/rl('+svgUrl+')}'],
        ['adjacent.module.css','.local{background:url("data:image/png;base64,AA==")url('+svgUrl+')}'],
        ['second-url.module.css','.local{background:url("data:image/png;base64,AA=="),url('+svgUrl+')}'],
        ['icss-export.module.css',':export{color:red} .local{color:red}']
        ,['content-escaped-url.module.css','.local{content:"\\75\\72\\6c\\28private\\29"}']
        ,['content-concat.module.css','.local{content:"\\2600" "text"}']
        ,['content-zero.module.css','.local{content:"\\0"}']
        ,['content-surrogate.module.css','.local{content:"\\d800"}']
        ,['content-outside-scalar.module.css','.local{content:"\\110000"}']
    ];
    for(const item of causal)fs.writeFileSync(path.join(cases,item.name),item.code);
    for(const [name,code] of grammar)fs.writeFileSync(path.join(cases,name),code);
    const mapDirectory=paths.mkdir('solutions.demo/demo_typeser/css-cases/.local'),mapFile=path.join(mapDirectory,'input.map');
    fs.writeFileSync(mapFile,JSON.stringify({version:3,sources:['original.scss'],sourcesContent:['.local{color:red}'],names:[],mappings:'AAAA'}));
    const mapCss='solutions.demo/demo_typeser/css-cases/map.module.css';
    fs.writeFileSync(paths.file(mapCss),'.local{color:red}\n/*# sourceMappingURL='+path.relative(cases,mapFile).replaceAll('\\','/')+' */');
    const evidence=[];
    for(const item of mapOnly?[]:causal){
        const relative='solutions.demo/demo_typeser/css-cases/'+item.name,native=await tracedViteCase(fixture,'native',relative);
        assert.ok(native.opens.includes(sanity.replaceAll('\\','/').toLowerCase()));
        assert.ok(native.result.containsSentinel,'native bytes must enter '+item.name);
        assert.ok(native.opens.includes(item.target.replaceAll('\\','/').toLowerCase()),'native exact secondary open '+item.name);
        const selected=await tracedViteCase(fixture,'selected',relative);
        assert.ok(selected.opens.includes(sanity.replaceAll('\\','/').toLowerCase()));
        assert.match(selected.result.refusal,/selected_css_unsupported/);
        assert.ok(!selected.opens.includes(item.target.replaceAll('\\','/').toLowerCase()),'no secondary open '+item.name);
        checks.push('real native-reader causal pair '+item.name);evidence.push(native.record,selected.record);
    }
    for(const [name] of mapOnly?[]:grammar){
        const selected=await tracedViteCase(fixture,'selected','solutions.demo/demo_typeser/css-cases/'+name);
        assert.match(selected.result.refusal,/selected_css_unsupported/);checks.push('explicit unsupported grammar '+name);evidence.push(selected.record);
    }
    const nativeMap=await tracedViteCase(fixture,'native',mapCss,'locked-map');
    assert.match(nativeMap.result.refusal,/EBUSY|EACCES|EPERM/);
    const selectedMap=await tracedViteCase(fixture,'selected',mapCss,'locked-map');assert.equal(selectedMap.result.refusal,null);
    checks.push('real sync PreviousMap read fails on held FileShare.None; map:false selected succeeds with same lock');
    evidence.push(nativeMap.record,selectedMap.record);
    console.log(JSON.stringify({kind:'selected-vite-css',root:paths.root,checks:checks.length,names:checks,evidence,status:'css-reader-gates-only-remaining-positive-owner-checks-pending'}));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
    const task=process.argv[2]==='--native-case'?nativeCase(process.argv[3],process.argv[4],process.argv[5],process.argv[6]):main(process.argv[2]==='--map-only',process.argv[2]==='--html-only');
    task.catch(error=>{console.error(error);process.exitCode=1;});
}

