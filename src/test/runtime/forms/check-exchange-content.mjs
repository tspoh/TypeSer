import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {existsSync,readFileSync,realpathSync} from 'node:fs';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {devClassSourcePlugin} from '../../../tooling/vite-dev-class-source.ts';
import {completeSourceIdentities$} from '../../../platform/configurator/source-authoring.ts';
import {md,original,change} from '../../postgres/exchange/generation.mjs';

// Static assets for a single isolated configurator. The server can read only
// this test model and handles source writes in memory, with compare-and-swap.
export async function bundle(root,files,entry='./exchange-content.tsx') {
    const plugin=devClassSourcePlugin({sourceRoot:root,ideaProject:'fixture'});
    const result=await build({
        configFile:false,envDir:false,publicDir:false,root,logLevel:'error',
        css:{modules:{generateScopedName:plugin.generateScopedName}},
        plugins:[{name:'test-configurator',enforce:'pre',resolveId(id,importer) {
            if(!importer || !id.startsWith('./triggers/') || !id.endsWith('.sql?raw'))return;
            const file=path.resolve(path.dirname(importer),id.slice(0,-4));
            if(files.has(path.relative(root,file).replaceAll('\\','/')))return file+'?raw';
        },load(id){
            const [file,raw]=id.split('?');
            if(!path.isAbsolute(file))return;
            const name=path.relative(root,file).replaceAll('\\','/');
            if(files.has(name))return raw==='raw'?'export default '+JSON.stringify(files.get(name)):files.get(name);
        }},plugin.plugin],
        resolve:{dedupe:['react','react-dom'],alias:{src:path.join(root,'src'),
            'typeser-apps.json':path.join(root,'common-resources/typeser-demo-apps.json')}},
        define:{__IS_DEV__:'1',__DEV_TOKEN__:'"fixture"','import.meta.env.DEV':'true',
            'import.meta.env.PROD':'false','process.env.NODE_ENV':'"production"','import.meta.env.TYPESER_ENVIRONMENT':'"dev"'},
        build:{write:false,minify:false,target:'esnext',modulePreload:false,
            lib:{entry:fileURLToPath(new URL(entry,import.meta.url)),formats:['es']},
            rolldownOptions:{output:{keepNames:true,codeSplitting:false}}},
    });
    const out=[result].flat().flatMap(x=>x.output);
    const js=out.find(f=>f.isEntry).code;
    const css=out.find(f=>f.fileName.endsWith('.css')).source;
    return {js,css};
}

function transport(root,fixture,errors) {
    const read=file=>{
        assert(file.startsWith(path.posix.dirname(md)+'/'));
        const absolute=path.resolve(root,file);
        assert(absolute.startsWith(path.resolve(root,path.dirname(md))+path.sep));
        if(fixture.files.has(file))return fixture.files.get(file);
        assert.equal(absolute,realpathSync(absolute));
        return readFileSync(absolute,'utf8');
    };
    return createServer(async(req,res)=>{
        try {
            const url=new URL(req.url,'http://127.0.0.1');
            res.setHeader('Cache-Control','no-store');
            if(req.method==='POST'){
                assert.equal(req.headers.origin,'http://127.0.0.1:'+req.socket.localPort);
                assert.equal(req.headers['x-deploy-token'],'fixture');
                let input='';
                for await(const chunk of req)input+=chunk.toString();
                const body=JSON.parse(input);
                const reply=out=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:1,...out}))};
                if(url.pathname==='/api/dev/get-md')return reply({content:read(body.filePath),source_protocol:2});
                if(url.pathname==='/api/dev/save-files'){
                    const changes=new Map();
                    for(const f of body){
                        if(f.createIfAbsent){
                            assert(f.filePath.startsWith(path.posix.dirname(md)+'/triggers/') && !existsSync(f.filePath) && !fixture.files.has(f.filePath));
                            changes.set(f.filePath,f.replacement);
                            continue;
                        }
                        const old=read(f.filePath);
                        assert.equal(f.newFilePath,undefined);
                        if(f.wholeFile){
                            assert.equal(old,f.expectedContent);
                            changes.set(f.filePath,f.replacement);
                        } else {
                            const start=old.indexOf(f.blockStart),end=old.indexOf(f.blockEnd);
                            assert(start>=0 && end>start);
                            changes.set(f.filePath,old.slice(0,start+f.blockStart.length)+'\n'+f.replacement+'\n'+old.slice(end));
                        }
                    }
                    assert(changes.has(md));
                    const combined=new Map([...fixture.files,...changes]);
                    const ready=completeSourceIdentities$(new Map([...combined].filter(([k])=>k.endsWith('.tsx'))));
                    fixture.files=new Map([...combined,...ready]);
                    fixture.saved++;
                    return reply({written:changes.size,created:0,renamed:0,save_id:'fixture'});
                }
                if(url.pathname==='/api/dev/complete-save-files')return reply({});
                throw Error('Unexpected API '+url.pathname);
            }
            if(url.pathname==='/api/dev/css-locations'){res.setHeader('Content-Type','application/json');return res.end('{"locations$":[]}')}
            if(url.pathname==='/fixture.js'){res.setHeader('Content-Type','text/javascript');return res.end(fixture.assets.js)}
            if(url.pathname==='/fixture.css'){res.setHeader('Content-Type','text/css');return res.end(fixture.assets.css)}
            assert(['/','/view','/edit'].includes(url.pathname),url.pathname);
            res.setHeader('Content-Type','text/html; charset=utf-8');
            res.end('<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
        } catch(error){errors.push(String(error));res.writeHead(500);res.end()}
    });
}

export async function until(check,attempts=130) {
    for(let i=0;i<attempts;i++){
        const result=await check();
        if(result)return result;
        await delay(60);
    }
    throw Error('Timed out: '+check);
}

export async function browser(errors,task){
    const executable=[process.env.CHROME_BIN,'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        'C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/chromium','/usr/bin/google-chrome',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(f=>f&&existsSync(f));
    assert(executable,'CHROME_BIN must name a Chromium browser');
    const parent=realpathSync(tmpdir()),profile=await mkdtemp(path.join(parent,'typeser-exchange-'));
    const proc=spawn(executable,['--headless=new','--disable-gpu','--no-first-run','--disable-extensions',
        '--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+profile,
        ...(process.getuid?.()===0?['--no-sandbox']:[]),'about:blank'],{stdio:'ignore',windowsHide:true});
    const exited=new Promise(resolve=>proc.once('exit',resolve));
    let ws,send;
    try{
        const port=await until(async()=>Number((await readFile(path.join(profile,'DevToolsActivePort'),'utf8').catch(()=>'')).split(/\r?\n/)[0]));
        const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
        ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
        await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject});
        const pending=new Map();
        let id=0;
        send=(method,params={})=>new Promise((resolve,reject)=>{
            pending.set(++id,{resolve,reject});
            ws.send(JSON.stringify({id,method,params}));
        });
        ws.onmessage=({data})=>{
            const msg=JSON.parse(data);
            if(msg.method==='Runtime.exceptionThrown')errors.push(msg.params.exceptionDetails.exception?.description??msg.params.exceptionDetails.text);
            if(msg.method==='Runtime.consoleAPICalled'&&msg.params.type==='error')
                errors.push(msg.params.args.map(v=>v.value??v.description).join(' '));
            if(msg.method==='Page.javascriptDialogOpening')void send('Page.handleJavaScriptDialog',{accept:true});
            const reply=pending.get(msg.id);
            if(!reply)return;
            pending.delete(msg.id);
            if(msg.error)reply.reject(Error(msg.error.message));
            else reply.resolve(msg.result);
        };
        const evaluate=async expression=>{
            const {result,exceptionDetails}=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
            if(exceptionDetails)throw Error(exceptionDetails.exception?.description??exceptionDetails.text);
            return result.value;
        };
        await send('Runtime.enable');
        await send('Page.enable');
        await send('Emulation.setDeviceMetricsOverride',{width:1440,height:950,deviceScaleFactor:1,mobile:false});
        try{await task(send,evaluate)}catch(error){
            console.error(errors.slice(-4),await evaluate('location.search+" "+document.body.innerText.slice(-1300)'));
            throw error;
        }
    } finally {
        if(ws?.readyState===WebSocket.OPEN&&send){
            await send('Browser.close').catch(()=>{});
            await Promise.race([exited,delay(1600)]);
        }
        ws?.close();
        if(proc.exitCode===null)proc.kill();
        await exited;
        assert(path.dirname(realpathSync(profile))===parent&&realpathSync(profile)===profile);
        await rm(profile,{recursive:true,force:true,maxRetries:8,retryDelay:100});
    }
}

export async function checkExchangeContent() {
    const root=realpathSync(process.cwd()),errors=[];
    const fixture={files:new Map(),saved:0};
    fixture.assets=await bundle(root,fixture.files);
    const server=transport(root,fixture,errors);
    // The development CSS inspector redirects ports ending in 1 to
    // their paired port. Keep every request inside this one listener.
    do {
        await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
        if(server.address().port%10!==1)break;
        await new Promise(resolve=>server.close(resolve));
    } while(true);
    const origin='http://127.0.0.1:'+server.address().port;
    try{
        await browser(errors,async(send,evaluate)=>{
            const frame=()=>evaluate("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))");
            const read=expression=>evaluate(`(()=>{
                const all=tag=>[...document.getElementsByTagName(tag)].filter(e=>e.offsetWidth>0&&e.offsetHeight>0);
                const label=name=>['button','select','input','section'].flatMap(all).find(e=>e.ariaLabel===name||e.title===name||e.innerText===name);
                const item=name=>label('Registration for '+name);
                const panel=()=>label('Content');
                const rows=()=>all('select').filter(e=>e.ariaLabel?.startsWith('Registration for '));
                const summary=()=>rows().map(e=>[e.ariaLabel.slice(17),e.value,e.disabled]);
                return (${expression});
            })()`);
            const ready=condition=>until(()=>read('!!('+condition+')'));
            const visit=async(page='edit',name='exchange_nodes')=>{
                await send('Page.navigate',{url:origin+'/'+page+'?mode=md&md='+encodeURIComponent('configuration>md_exchange_plan>'+name)});
                await ready('panel() && item("test_partner") && !panel().innerText.includes("Checking the source")');
                await frame();
            };
            const click=async name=>{
                const target='label('+JSON.stringify(name)+')';
                await ready(target+'&&!'+target+'.disabled');
                await read(target+'.click()');
                await frame();
            };
            const select=async(name,value)=>{
                const target='label('+JSON.stringify(name)+')';
                await ready(target+'&&!'+target+'.disabled');
                await read(`(()=>{const e=${target};e.focus();e.value=${JSON.stringify(value)};e.dispatchEvent(new Event("change",{bubbles:true}));return true})()`);
                await frame();
            };
            const mode=(type,value)=>select('Registration for '+type,value);
            const navigate=async name=>{
                await read(`(()=>{const url=new URL(location.href);url.searchParams.set('md','configuration>md_exchange_plan>'+${JSON.stringify(name)});
                    history.pushState({},'',url);dispatchEvent(new PopStateEvent('popstate'));return true})()`);
                await frame();
            };
            const proof=async title=>{
                const view=await read('({title:panel().innerText.split("\\n")[0],rows:summary(),publish:!label("Save to PG").disabled})');
                console.log('EXC form',title,JSON.stringify(view));
                if(process.env.TYPESER_CONTENT_PROOF){
                    const directory=realpathSync(process.env.TYPESER_CONTENT_PROOF);
                    assert(directory.startsWith(realpathSync(process.cwd())+path.sep+'.local'+path.sep+'exc'+path.sep));
                    const shot=await send('Page.captureScreenshot',{format:'png'});
                    await writeFile(path.join(directory,title+'.png'),Buffer.from(shot.data,'base64'),{flag:'wx'});
                }
            };
            const keyboard=async(key,code)=>{
                for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:code});
                await frame();
            };
            const save=async()=>{
                const expected=fixture.saved+1;
                await click('Save to TS');
                await ready('document.body.innerText.includes("Save to TS completed") || document.body.innerText.includes("Save to TS failed")');
                assert.equal(fixture.saved,expected,await read('document.body.innerText.slice(-460)'));
                await click('OK');
                fixture.assets=await bundle(root,fixture.files);
                await visit();
            };
            await visit();
            await proof('initial');
            const before=await read('summary()');
            assert.equal(before.filter(([,v])=>v!=='off').length,21);
            assert(await read('panel().innerText.includes("Test partner") && panel().innerText.includes("Recorder") && panel().innerText.includes("Main filter · org$")'));
            await read('all("label").find(e=>e.innerText.includes("Sort by name")).click()');
            await frame();
            assert(await read('summary().every(([t],i,l)=>!i||l[i-1][0].localeCompare(t)<=0)'));
            await read('all("label").find(e=>e.innerText.includes("Sort by name")).click()');
            await frame();
            assert.deepEqual(await read('summary()'),before);
            assert(!await read('label("Save to PG").disabled'));
            const position=name=>read('summary().findIndex(([n])=>n==='+JSON.stringify(name)+')');
            const movements=await position('test_movements');
            assert.equal(await position('test_union'),movements-1);
            await click('Move test_movements up');
            assert.equal(await position('test_union'),movements);
            await click('Cancel content changes');
            assert.deepEqual(await read('summary()'),before);
            await read('label("Search content").focus()');
            await send('Input.insertText',{text:'test partner'});
            await frame();
            assert.deepEqual(await read('summary()'),[['test_partner','auto',false]]);
            await read('item("test_partner").focus()');
            await keyboard('ArrowUp',38);
            assert(await read('document.activeElement===item("test_partner") && item("test_partner").value==="manual"'));
            assert(await read('label("Save to PG").disabled && label("Save Sites").disabled'));
            await mode('test_partner','off');
            assert(await read('panel().innerText.includes("numbered registrations")'));
            await proof('exclude');
            await click('Cancel content changes');
            assert.equal(await read('item("test_partner").value'),'auto');
            assert(!await read('label("Save to PG").disabled'));
            await visit();
            await select('Metadata kind','3');
            assert((await read('summary()')).every(([name])=>['test_partner','manual_item','test_folder','test_wire','app_user'].includes(name)));
            await click('Move manual_item up');
            assert.deepEqual((await read('summary()')).slice(0,2).map(row=>row[0]),['manual_item','test_partner']);
            await mode('manual_item','auto');
            await navigate('other_nodes');
            await ready('panel()?.innerText.includes("Content (2)") && !item("test_partner").disabled');
            assert.equal(await read('item("test_partner").value'),'auto');
            await navigate('exchange_nodes');
            await ready('panel()?.innerText.includes("Content (21)")');
            assert.equal(await read('item("manual_item").value'),'auto');
            await save();
            fixture.before=fixture.files;
            assert.equal(await read('item("manual_item").value'),'auto');
            assert.equal(await read('item("test_partner").value'),'auto');
            await mode('test_partner','off');
            await proof('modified');
            await save();
            await proof('reloaded');
            assert.equal(await read('item("test_partner").value'),'off');
            assert.equal(await read('item("manual_item").value'),'auto');
            assert(!await read('label("Save to PG").disabled'));
            fixture.after=fixture.files;
            await save();
            for(const [key,text] of fixture.after)assert.equal(fixture.files.get(key),text,key+' drift after a second save');
            await visit('view');
            assert((await read('summary()')).every(row=>row[2]));
            assert(await read('label("Save to TS").disabled'));
            await proof('readonly');
            await visit();
            await mode('test_partner','manual');
            fixture.files.set(md,fixture.files.get(md)+'\n// External author\n');
            await click('Save to TS');
            await ready('document.body.innerText.includes("source changed outside this editor")');
            assert.equal(fixture.saved,3);
            assert(fixture.files.get(md).endsWith('// External author\n'));
            console.log('EXC form refused concurrent source change with no write');
            await click('OK');
            const variant=async source=>{
                fixture.files=new Map([[md,source]]);
                fixture.assets=await bundle(root,fixture.files);
                await visit();
            };
            await variant(change(original,'return {content$: [','const enabled = true; if (!enabled) throw Error(); return {content$: ['));
            await ready('panel().innerText.includes("Computed binding")');
            assert((await read('summary()')).every(row=>row[2]));
            assert.equal(await read('item("test_partner").value'),'auto');
            await proof('computed');
            const item='{type$: test_partner, auto_record$: sys_auto_change_record.allow$},';
            await variant(change(original,item,item+item));
            await ready('panel().innerText.includes("duplicate exchange target")');
            assert((await read('summary()')).every(row=>row[2]));
            await proof('duplicate');
            await variant(change(original,item,item.replace('test_partner','null')));
            await ready('panel().innerText.includes("expected a published application data type")');
            assert((await read('summary()')).every(row=>row[2]));
            await proof('invalid');
            await variant(original);
            const open=async name=>{
                await read(`(()=>{const url=new URL(location.href);url.searchParams.set('md','configuration>'+${JSON.stringify(name)});
                    history.pushState({},'',url);dispatchEvent(new PopStateEvent('popstate'));return true})()`);
                await frame();
            };
            await open('md_catalog>test_partner');
            await click('Delete');
            await ready('document.body.innerText.includes("Type used in exchange plans")');
            assert(await read('document.body.innerText.includes("exchange_nodes, other_nodes")'));
            await click('OK');
            await open('md_catalog');
            await click('Add');
            await open('md_catalog');
            await click('Add');
            await open('md_exchange_plan');
            await click('Add');
            await ready('panel()?.innerText.includes("No types included")');
            await proof('empty');
            await mode('catalog1','auto');
            await mode('catalog2','manual');
            await click('Move catalog2 up');
            await proof('new');
            await save();
            fixture.created=fixture.files;
            await navigate('exchange_plan1');
            await ready('panel()?.innerText.includes("Content (2)")');
            await proof('allocated');
            assert.deepEqual((await read('summary()')).slice(0,2),[['catalog2','manual',false],['catalog1','auto',false]]);
            await mode('catalog2','off');
            await mode('catalog1','off');
            await save();
            await navigate('exchange_plan1');
            await ready('panel()?.innerText.includes("No types included")');
            fixture.empty=fixture.files;
            assert.deepEqual(errors,[]);
            console.log('EXC browser console errors',errors.length);
        });
    }finally{server.closeAllConnections();server.close()}
    return {before:fixture.before,after:fixture.after,created:fixture.created,empty:fixture.empty};
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await checkExchangeContent();
