import {solutionInputs} from '../../tooling/app-catalog.ts';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {randomUUID} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {parse} from '../../../node_modules/@babel/parser/lib/index.js';
import {LauncherPaths} from '../../tooling/launcher-paths.ts';
import {OwnedProcess} from '../../tooling/launcher-process.ts';
import {ForegroundSelectedRun,runForegroundSelectedJava} from '../../tooling/selected-launch.ts';
import {activeRun} from '../../tooling/quick-start.ts';

async function main(){
    assert.equal(process.argv.length,2,'Autonomous check takes no live endpoint');
    const source=new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));
    assert.equal(source.root,fs.realpathSync(process.cwd()));
    const base='.local/verification/selected-java-'+randomUUID();source.mkdir(base);const checks=[];
    const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
    const bound=async(p,ms=3000)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('fixture_timeout')),ms);})]);}finally{clearTimeout(timer);}};
    async function check(name,body){await body();checks.push(name);}
    function declarations(file,names,scope){
        const text=fs.readFileSync(source.file(file),'utf8'),ast=parse(text,{sourceType:'module',plugins:['typescript']});
        const parts=ast.program.body.map(n=>n.type==='ExportNamedDeclaration'?n.declaration:n).filter(n=>names.includes(n?.id?.name)).map(n=>text.slice(n.start,n.end));
        assert.equal(parts.length,names.length);
        return runInNewContext(stripTypeScriptTypes(parts.join('\n'),{mode:'strip'})+'\n({'+names.join(',')+'})',scope);
    }
    function fixture(label){
        const dir=source.mkdir(base+'/'+label);
        fs.mkdirSync(path.join(dir, 'common-resources'));
        for(const file of ['pom.xml','common-resources/typeser-demo-apps.json'])fs.writeFileSync(path.join(dir,file),fs.readFileSync(source.file(file)),{flag:'wx'});
        const paths=new LauncherPaths(dir);paths.mkdir('.local');return paths;
    }
    function descriptor(paths,run=randomUUID()){
        const request=randomUUID();return {root:paths.root,runId:run,startRequestId:request,
            framePath:'.local/launcher/runs/'+run+'/selected-start-'+request+'.json',frameSha256:'c'.repeat(64),nonce:'b'.repeat(32)};
    }
    function simulated(options={}){
        const paths={root:'C:\\synthetic root',file:p=>'C:\\synthetic root\\'+p,physical:p=>p},d=descriptor(paths);
        const child=new EventEmitter();child.pid=123;child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.stdin=new EventEmitter();child.stdin.writableEnded=false;
        const commands=[],callbacks=[],trace=[];let worker,os=0;
        const emit=x=>child.stdout.emit('data',Buffer.from('TYPESER_CONTROL '+JSON.stringify(x)+'\n'));
        const event=(name,fields={})=>({event:name,version:2,root:d.root,runId:d.runId,nonce:d.nonce,...fields});
        const consumed=()=>emit(event('inputs_consumed2',{requestId:d.startRequestId,startRequestId:d.startRequestId,frameSha256:d.frameSha256}));
        const ready=()=>emit(event('ready2',{requestId:d.startRequestId,startRequestId:d.startRequestId,pid:123,quickStartReady:false}));
        const close=(code=0)=>{child.stdout.emit('end');child.stderr.emit('end');child.emit('close',code,null);};
        child.stdin.write=(line,callback)=>{
            commands.push(line);callbacks.push(callback);if(options.onWrite)options.onWrite(line,{emit,event,consumed,ready,close,child,callback});
            else {if(line.startsWith('START2')){consumed();ready();}else{const request=line.split('\t')[2];emit(event('stop_result2',{requestId:request,complete:false,journalComplete:true,poolComponent:'closed',contextCloseReturned:true,phase:'awaiting_process_exit'}));close();}callback();}
            return true;
        };
        child.stdin.end=(line,callback)=>{commands.push(line||'EOF');child.stdin.writableEnded=true;close(1);callback?.();};
        const scope={Buffer,TextDecoder,structuredClone,Set,Map,Promise,Error,JSON,Object,Number,String,RegExp,setTimeout,clearTimeout,path,randomUUID,
            process:{pid:7,platform:'win32',env:{SystemRoot:process.env.SystemRoot}},physicalToolFile:p=>p,
            openSync:()=>1,writeSync:(fd,b,o=0,n)=>n??Buffer.byteLength(b),closeSync:()=>trace.push('fd-close'),
            spawn:()=>child,readFileSync:()=>{throw new Error('No state read');},
            processIdentity:()=>{os++;throw new Error('WMI forbidden');},sameProcess:()=>false,execFile:()=>{os++;throw new Error('OS forbidden');}};
        const C=declarations('src/tooling/launcher-process.ts',['OwnedProcess'],scope).OwnedProcess;
        worker=new C(paths,d.runId,{label:'java',executable:'java',args:[],cwd:paths.root,env:{},protocol:'stdin2',selected:d},
            {mode:'foreground-selected',beforeSpawn:()=>{}});
        return {worker,d,child,commands,callbacks,emit,event,consumed,ready,close,os:()=>os};
    }
    await check('real selected codec and original-handle stop; public child replacement cannot redirect',async()=>{
        const f=simulated();await f.worker.start('logs');await f.worker.startSelected('a'.repeat(64));
        f.worker.child={stdin:{write(){throw new Error('Foreign handle');}}};
        const first=f.worker.stopSelected('a'.repeat(64));assert.equal(first,f.worker.stopSelected('a'.repeat(64)));
        const result=await first;assert.equal(result.complete,true);assert.equal(result.basis,'owned_process_exit');
        assert.equal(f.commands.filter(c=>c.startsWith('STOP2')).length,1);assert.equal(f.os(),0);
        assert.ok(!JSON.stringify(f.worker.snapshot()).includes('a'.repeat(64)));
    });
    await check('ordinary log text is streamed, including long line and final no-LF text',async()=>{
        const f=simulated({onWrite(line,x){
            if(line.startsWith('START2')){x.child.stdout.emit('data',Buffer.from('ordinary '+ 'λ'.repeat(100000)+'\n'));x.consumed();x.ready();x.callback();}
            else{const request=line.split('\t')[2];x.emit(x.event('stop_result2',{requestId:request,complete:false,journalComplete:true,poolComponent:'closed',contextCloseReturned:true,phase:'awaiting_process_exit'}));
                x.child.stdout.emit('data',Buffer.from('ordinary final without LF'));x.close();x.callback();}
        }});
        await f.worker.start('logs');await f.worker.startSelected('a'.repeat(64));assert.equal((await f.worker.stopSelected('a'.repeat(64))).complete,true);
        assert.ok(f.worker.selected.text.length<16);
    });
    for(const kind of ['duplicate','unknown','wrong-root','wrong-run','wrong-request','wrong-nonce','wrong-frame','ready-first','double-consumed','oversized','utf8','partial']){
        await check('codec refuses '+kind,async()=>{
            const f=simulated({onWrite:(line,x)=>x.callback()});await f.worker.start('logs');
            const starting=f.worker.startSelected('a'.repeat(64),100);const caught=assert.rejects(starting);await tick();
            const value=f.event('inputs_consumed2',{requestId:f.d.startRequestId,startRequestId:f.d.startRequestId,frameSha256:f.d.frameSha256});
            switch(kind){
                case 'duplicate':f.child.stdout.emit('data',Buffer.from('TYPESER_CONTROL '+JSON.stringify(value).replace('{','{"version":2,')+'\n'));break;
                case 'unknown':f.emit({...value,password:'PRIVATE-SENTINEL'});break;
                case 'wrong-root':f.emit({...value,root:'other'});break;
                case 'wrong-run':f.emit({...value,runId:randomUUID()});break;
                case 'wrong-request':f.emit({...value,requestId:randomUUID()});break;
                case 'wrong-nonce':f.emit({...value,nonce:'d'.repeat(32)});break;
                case 'wrong-frame':f.emit({...value,frameSha256:'d'.repeat(64)});break;
                case 'ready-first':f.ready();break;
                case 'double-consumed':f.consumed();f.consumed();break;
                case 'oversized':f.child.stdout.emit('data',Buffer.from('TYPESER_CONTROL '+'x'.repeat(8192)+'\n'));break;
                case 'utf8':f.child.stdout.emit('data',Buffer.from([255]));break;
                case 'partial':f.child.stdout.emit('data',Buffer.from('TYPESER_CONTROL {"event":'));f.close();break;
            }
            await caught;f.close();await f.worker.originalClose();assert.equal(f.os(),0);
        });
    }
    for(const kind of ['missing','null','stale','nonzero','signal','flags','wrong-nonce','write-error','late-write-error']){
        await check('stop cannot pass '+kind,async()=>{
            let later;
            const f=simulated({onWrite(line,x){
                if(line.startsWith('START2')){x.consumed();x.ready();x.callback();return;}
                const request=line.split('\t')[2];
                if(kind!=='missing')x.emit(x.event('stop_result2',{requestId:kind==='null'?null:kind==='stale'?randomUUID():request,
                    nonce:kind==='wrong-nonce'?'f'.repeat(32):'b'.repeat(32),complete:false,journalComplete:kind!=='flags',
                    poolComponent:'closed',contextCloseReturned:true,phase:kind==='null'?'incomplete':'awaiting_process_exit',...(kind==='null'?{reason:'owner_channel_closed'}:{})}));
                if(kind==='signal'){x.child.stdout.emit('end');x.child.stderr.emit('end');x.child.emit('close',null,'SIGTERM');}
                else x.close(kind==='nonzero'?9:0);
                if(kind==='late-write-error')later=x.callback;else x.callback(kind==='write-error'?new Error('PRIVATE-SENTINEL'):undefined);
            }});
            await f.worker.start('logs');await f.worker.startSelected('a'.repeat(64));const stopping=f.worker.stopSelected('a'.repeat(64),100);
            const rejected=assert.rejects(stopping);if(kind==='late-write-error'){await tick();assert.equal(f.worker.selectedWritesSettled(),false);later(new Error('PRIVATE-SENTINEL'));}
            await rejected;await f.worker.originalClose();assert.ok(!JSON.stringify(f.worker.snapshot()).includes('PRIVATE-SENTINEL'));
        });
    }
    await check('ready does not pass before START write callback, including late error',async()=>{
        let callback;const f=simulated({onWrite(line,x){x.consumed();x.ready();callback=x.callback;}});
        await f.worker.start('logs');let settled=false;
        const p=f.worker.startSelected('a'.repeat(64)).finally(()=>{settled=true;});const rejected=assert.rejects(p);await tick();
        assert.equal(settled,false);callback(new Error('PRIVATE-SENTINEL'));await rejected;f.close();
    });
    function fakeOwner(paths,options={}){
        const made=[];
        class FakeWorker {
            constructor(p,r,job,mode){this.job=job;this.mode=mode;this.completion=Promise.withResolvers();this.writes=Promise.withResolvers();this.writes.resolve();this.started=false;this.ended=false;made.push(this);}
            async start(){this.mode.beforeSpawn();this.started=true;if(this.job.protocol==='stdin2'&&options.spawnGate)await options.spawnGate.promise;}
            async checkTarget(){this.ended=true;this.completion.resolve({code:0,signal:null});return {};}
            targetObservation(){return {};}
            cancelDiagnosticInput(){if(this.job.protocol==='diagnostic'&&this.started){this.ended=true;this.completion.resolve({code:0,signal:null});}}
            async startSelected(){this.input=true;return {};}
            async stopSelected(){this.stops=(this.stops||0)+1;if(!options.holdClose){this.ended=true;this.completion.resolve({code:options.nonzero?9:0,signal:null});}
                if(options.holdWrites)this.writes=options.holdWrites;
                if(options.fail!==false)throw new Error('selected_stop_incomplete');
                return {complete:true};}
            originalClose(){return this.started?this.completion.promise:Promise.resolve(null);}
            settleSelectedWrites(){return this.writes.promise;}
            selectedWritesSettled(){return !options.holdWrites||options.holdWrites.done;}
            snapshot(){return {label:this.job.label,closed:this.ended};}
        }
        const Type=declarations('src/tooling/selected-launch.ts',['ForegroundSelectedRun'],{createServer,existsSync:fs.existsSync,
            readFileSync:fs.readFileSync,randomUUID,randomBytes:n=>Buffer.alloc(n,7),Promise,Set,Error,JSON,Object,OwnedProcess:FakeWorker}).ForegroundSelectedRun;
        return {owner:new Type(paths),made};
    }
    function fakeJob(paths,protocol){return{label:protocol==='diagnostic'?'target-probe':'java',protocol,executable:process.execPath,args:[],cwd:paths.root,env:{},...(protocol==='diagnostic'?{diagnostic:{}}:{selected:{}})};}
    await check('deferred Java spawn is registered before STOP settles spawn tasks',async()=>{
        const paths=fixture('deferred-spawn'),gate=Promise.withResolvers(),f=fakeOwner(paths,{spawnGate:gate});
        await f.owner.acquire();await f.owner.add(fakeJob(paths,'diagnostic'));
        const starting=f.owner.startup(()=>f.owner.startJava(fakeJob(paths,'stdin2'),()=>{}));const rejected=assert.rejects(starting);
        await tick();assert.equal(f.made.length,2);f.owner.requestStop();gate.resolve();
        await bound(rejected);const outcome=await bound(f.owner.stop());await bound(f.owner.finish());
        assert.equal(outcome.complete,false);assert.equal(f.made[1].stops,1);assert.equal(f.made[1].input,undefined);
        assert.equal(fs.existsSync(paths.file('.local/launcher/active.json')),false);
    });
    for(const kind of ['failed-ack','nonzero','late-close','pending-write']){
        await check('ownership release independent of failed outcome: '+kind,async()=>{
            const paths=fixture(kind),writes=Promise.withResolvers();writes.done=false;
            const f=fakeOwner(paths,{nonzero:kind==='nonzero',holdClose:kind==='late-close',holdWrites:kind==='pending-write'?writes:null});
            await f.owner.acquire();await f.owner.add(fakeJob(paths,'diagnostic'));await f.owner.startJava(fakeJob(paths,'stdin2'),()=>{});
            const result=await f.owner.stop();assert.equal(result.complete,false);
            if(kind==='late-close'||kind==='pending-write'){assert.equal(fs.existsSync(paths.file('.local/launcher/active.json')),true);await tick();
                if(kind==='late-close'){f.made[1].ended=true;f.made[1].completion.resolve({code:0,signal:null});}else{writes.done=true;writes.resolve();}}
            await bound(f.owner.finish());assert.equal(fs.existsSync(paths.file('.local/launcher/active.json')),false);
            assert.equal((await f.owner.stop()).complete,false,'late resource release never upgrades the result');
        });
    }
    await check('changed marker is retained after proven closure',async()=>{
        const paths=fixture('changed-marker'),f=fakeOwner(paths);await f.owner.acquire();
        const file=paths.file('.local/launcher/active.json');fs.writeFileSync(file,'{"foreign":true}\n');
        await assert.rejects(f.owner.finish(),/ownership/);assert.equal(fs.readFileSync(file,'utf8'),'{"foreign":true}\n');
    });
    await check('known own marker survives save fault until not-started owning cleanup',async()=>{
        const paths=fixture('save-fault'),original=paths.updateRun.bind(paths),f=fakeOwner(paths);
        paths.updateRun=()=>{throw new Error('fixture-save-fault');};
        await assert.rejects(f.owner.acquire(),/fixture-save-fault/);
        assert.equal(fs.existsSync(paths.file('.local/launcher/active.json')),true);
        paths.updateRun=original;await f.owner.finish();assert.equal(fs.existsSync(paths.file('.local/launcher/active.json')),false);
    });
    await check('uncertain write is never adopted or removed',async()=>{
        const paths=fixture('partial-marker'),original=paths.writeNew.bind(paths),f=fakeOwner(paths);
        paths.writeNew=(name,value)=>{if(name.endsWith('active.json')){fs.writeFileSync(paths.file(name),'partial');throw new Error('partial-write');}return original(name,value);};
        await assert.rejects(f.owner.acquire(),/partial-write/);await f.owner.finish();
        assert.equal(fs.readFileSync(paths.file('.local/launcher/active.json'),'utf8'),'partial');
    });
    await check('format2 barrier blocks legacy discovery before WMI',async()=>{
        const paths=fixture('legacy-barrier'),f=fakeOwner(paths);await f.owner.acquire();
        await assert.rejects(activeRun(paths),/active_owner_mismatch/);await f.owner.finish();
    });
    await check('STOP while acquiring waits the acquisition and leaves no own not-started marker',async()=>{
        const paths=fixture('acquire-stop'),f=fakeOwner(paths);const acquiring=f.owner.acquire();f.owner.requestStop();
        await Promise.allSettled([acquiring]);await f.owner.stop();await f.owner.finish();
        assert.equal(fs.existsSync(paths.file('.local/launcher/active.json')),false);
    });
    await check('immutable added/removed/changed source refuses while selected authoring additions/deletions pass',async()=>{
        const fn=declarations('src/tooling/selected-launch.ts',['assertSelectedJavaSourceInputs'],{solutionInputs,JSON,Object,Error}).assertSelectedJavaSourceInputs;
        const recorded={'src/platform/a.ts':'one','solutions.demo/empty_template/a.ts':'old'};let current={...recorded};
        const paths={inputs:()=>current},source={file:'common-resources/typeser-demo-apps.json',registry:{schemas:{empty_template:{sourcePath:'solutions.demo/empty_template'}}}};fn(paths,recorded,source,['empty_template']);
        current={'src/platform/a.ts':'one','solutions.demo/empty_template/new.ts':'new'};fn(paths,recorded,source,['empty_template']);
        for(const value of [{'src/platform/a.ts':'one','src/platform/new.ts':'new'},{},{'src/platform/a.ts':'changed'}]){
            current=value;assert.throws(()=>fn(paths,recorded,source,['empty_template']),/selected_inputs_changed/);
        }
    });
    await check('SIGINT across build result/finally prevents all next-run IO',async()=>{
        const signals=new EventEmitter(),finished=Promise.withResolvers();let next=0,captured;
        const paths=fixture('build-signal'),selection={actions:['build','start'],database:{},tools:{},configurations:['empty_template']};
        const fn=declarations('src/tooling/selected-launch.ts',['buildAndRunForegroundSelectedJava'],{LauncherPaths,
            parseRegisteredSelection:()=>selection,readRegistry:()=>({}),process:signals,AbortController,Error,
            runForegroundSelectedBuildWithContext:async(a,b,c,signal)=>{captured=signal;const context={computed:true};signals.emit('SIGINT');await finished.promise;return context;},
            runForegroundSelectedJava:async()=>{next++;throw new Error('must not run');}}).buildAndRunForegroundSelectedJava;
        const pending=fn(paths.root,selection);const rejected=assert.rejects(pending,/selected_stop_requested/);
        await tick();assert.equal(captured.aborted,true);assert.equal(next,0);finished.resolve();await rejected;
        assert.equal(signals.listenerCount('SIGINT'),0);assert.equal(signals.listenerCount('SIGTERM'),0);
    });
    await check('no live build refuses before settings/lease/frame/spawn',async()=>{
        const paths=fixture('no-build');await assert.rejects(runForegroundSelectedJava(paths.root,{actions:['start'],configurations:['empty_template'],
            tools:{node:process.execPath,java:null,maven:null},database:{host:'localhost',port:5432,name:'synthetic'}},null),/build_required/);
        assert.equal(fs.existsSync(paths.file('.local/launcher/active.json')),false);
    });

    await check('pending operation retains barrier after known not-started stop, then releases without outcome upgrade',async()=>{
        const paths=fixture('pending-task'),f=fakeOwner(paths),gate=Promise.withResolvers();await f.owner.acquire();
        const task=f.owner.startup(()=>gate.promise);const rejected=assert.rejects(task);
        await tick();const result=await f.owner.stop();assert.equal(result.complete,false);await tick();
        assert.equal(fs.existsSync(paths.file('.local/launcher/active.json')),true);
        gate.resolve();await rejected;await f.owner.finish();assert.equal(fs.existsSync(paths.file('.local/launcher/active.json')),false);
        assert.equal((await f.owner.stop()).complete,false);
    });
    await check('persistent state-save failure does not strand a known not-started ownership barrier',async()=>{
        const paths=fixture('persistent-save'),f=fakeOwner(paths);paths.updateRun=()=>{throw new Error('state-save-fault');};
        await assert.rejects(f.owner.acquire(),/state-save-fault/);await assert.rejects(f.owner.finish(),/ownership/);
        assert.equal(fs.existsSync(paths.file('.local/launcher/active.json')),false);
        const other=fakeOwner(paths);const update=LauncherPaths.prototype.updateRun;paths.updateRun=update.bind(paths);
        await other.owner.acquire();await other.owner.finish();
    });
    await check('marker replaced before ownership capture is never adopted',async()=>{
        const paths=fixture('marker-before-capture'),f=fakeOwner(paths),original=paths.writeNew.bind(paths);
        paths.writeNew=(name,value)=>{original(name,value);if(name.endsWith('active.json'))fs.writeFileSync(paths.file(name),'foreign replacement');};
        await assert.rejects(f.owner.acquire(),/ownership/);await f.owner.finish();
        assert.equal(fs.readFileSync(paths.file('.local/launcher/active.json'),'utf8'),'foreign replacement');
    });
    await check('immediate pre-spawn Java guard refuses changed inputs without START and still releases not-spawned ownership',async()=>{
        const paths=fixture('before-spawn'),f=fakeOwner(paths);await f.owner.acquire();await f.owner.add(fakeJob(paths,'diagnostic'));
        await assert.rejects(f.owner.startup(()=>f.owner.startJava(fakeJob(paths,'stdin2'),()=>{throw new Error('changed-before-spawn');})),/changed-before-spawn/);
        await f.owner.stop();await f.owner.finish();assert.equal(f.made[1].started,false);
        assert.equal(fs.existsSync(paths.file('.local/launcher/active.json')),false);
    });

    await check('real Node child stdout/EOF/original close proves the positive boundary without WMI',async()=>{
        const paths=fixture('real-child'),d=descriptor(paths);paths.mkdir('.local/logs');
        const body="let b='',s;const out=x=>process.stdout.write('TYPESER_CONTROL '+JSON.stringify(x)+'\\n');process.stdin.setEncoding('utf8');process.stdin.on('data',c=>{b+=c;let n;while((n=b.indexOf('\\n'))>=0){const f=b.slice(0,n).split('\\t');b=b.slice(n+1);if(f[0]==='START2'){s={event:'',version:2,root:process.cwd(),runId:f[1],nonce:f[5]};out({...s,event:'inputs_consumed2',requestId:"+JSON.stringify(d.startRequestId)+",startRequestId:"+JSON.stringify(d.startRequestId)+",frameSha256:f[4]});out({...s,event:'ready2',requestId:"+JSON.stringify(d.startRequestId)+",startRequestId:"+JSON.stringify(d.startRequestId)+",pid:process.pid,quickStartReady:false});}else if(f[0]==='STOP2'){out({...s,event:'stop_result2',requestId:f[2],complete:false,journalComplete:true,poolComponent:'closed',contextCloseReturned:true,phase:'awaiting_process_exit'});process.stdout.write('',()=>process.stderr.write('',()=>process.exit(0)));}}});process.stdin.on('end',()=>process.exit(1));setTimeout(()=>process.exit(19),5000).unref();";
        const worker=new OwnedProcess(paths,d.runId,{label:'java',protocol:'stdin2',selected:d,executable:process.execPath,args:['-e',body],cwd:paths.root,
            env:{SystemRoot:process.env.SystemRoot,PATH:path.dirname(process.execPath)}},{mode:'foreground-selected',beforeSpawn:()=>{}});
        await worker.start('.local/logs');await worker.startSelected('a'.repeat(64));assert.equal((await worker.stopSelected('a'.repeat(64))).complete,true);
        assert.equal((await worker.originalClose()).code,0);await worker.settleSelectedWrites();
    });
    source.writeNew(base+'/result.json',{checks,passed:checks.length,database:false,productRuntime:false,realChild:'Node fixture only'});
    console.log(JSON.stringify({check:'selected-java-launch',passed:checks.length,evidence:base+'/result.json'}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
