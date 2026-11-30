import {selectedSource} from '../../tooling/app-catalog.ts';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {spawn} from 'node:child_process';
import {randomUUID,randomBytes} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {parse} from '../../../node_modules/@babel/parser/lib/index.js';
import {LauncherPaths} from '../../tooling/launcher-paths.ts';
import {OwnedProcess} from '../../tooling/launcher-process.ts';
import {readSelectedViteFrame} from '../../tooling/selected-launch.ts';
import {runtimeRunScope,runtimeActionRequest} from '../../tooling/runtime-scope.ts';
import {readLocalDevSettingsSnapshot} from '../../tooling/local-settings.ts';
import {readRegistry,resolveApplication} from '../../tooling/app-registry.ts';
import {physicalViteFixture,bounded} from './check-selected-vite-css.mjs';

function declarations(source,file,names,scope){
    const text=fs.readFileSync(source.file(file),'utf8'),ast=parse(text,{sourceType:'module',plugins:['typescript']});
    const parts=ast.program.body.map(n=>n.type==='ExportNamedDeclaration'?n.declaration:n).filter(n=>names.includes(n?.id?.name)).map(n=>text.slice(n.start,n.end));
    assert.equal(parts.length,names.length);
    return runInNewContext(stripTypeScriptTypes(parts.join('\n'),{mode:'strip'})+'\n({'+names.join(',')+'})',scope);
}
function descriptor(paths,runId=randomUUID()){
    const startRequestId=randomUUID();return {root:paths.root,runId,startRequestId,
        framePath:'.local/launcher/runs/'+runId+'/selected-start-'+startRequestId+'.json',frameSha256:'c'.repeat(64),nonce:'b'.repeat(32),application:'empty_template.dba',port:15200};
}
async function tick(){await new Promise(resolve=>setImmediate(resolve));}
function expectedPhysicalChecks(){return ['native IPC worker serves exact own HTTP transforms and closes original handle',
    ...['busy','partial-create','close-failure','create-gate','listen-gate','disconnect'].map(kind=>'native original resources settle for '+kind),
    'native cancel before input does not read the five absent private inputs',
    ...['request','capability','root','nonce'].map(kind=>'native cancel strictly refuses '+kind),
    'native STOP drains the actual admitted HTTP transform before closing',
    ...['immutable-change','private-frame-change','settings-change','artifact-change','authoring-change'].map(kind=>'worker live input boundary '+kind),
    'canonical frame rejects identity, shape and original input drift',
    'actual foreground owner with Node Java-protocol child and three native Vite children'];}
function syntheticStartFrame(paths,d,id,configurations=['empty_template']){
    const buildRunId=randomUUID(),receiptPath='.local/receipt-'+id+'.json',artifactPath='.local/artifact-'+id+'.jar',probeRequestId=randomUUID(),evidencePath='.local/launcher/runs/'+d.runId+'/target-observation-'+probeRequestId+'.json';
    paths.writeNew(receiptPath,{synthetic:true});fs.writeFileSync(paths.file(artifactPath),'synthetic artifact; never executed',{flag:'wx'});paths.writeNew(evidencePath,{synthetic:true});
    const startRequest=runtimeActionRequest(paths,runtimeRunScope(paths,{runId:d.runId,configurations,database:{host:'127.0.0.1',port:65432,name:'synthetic'}}),d.startRequestId,['start']);
    const frame={format:1,kind:'selected-start-input',root:paths.root,runtimeRunId:d.runId,startRequestId:d.startRequestId,nonce:d.nonce,startRequest,
        build:{receiptPath,receiptSha256:paths.digest(receiptPath),buildRunId},providerIdentity:'a'.repeat(64),pinsetSha256:'b'.repeat(64),artifact:{path:artifactPath,sha256:paths.digest(artifactPath)},fullInputs:paths.inputs(),
        expectedData:{target:{database:'synthetic',databaseOid:'123',systemIdentifier:'456'},settingsSha256:readLocalDevSettingsSnapshot(paths.root).sha256},
        targetObservation:{correlation:{root:paths.root,runId:d.runId,startRequestId:d.startRequestId,probeRequestId,frameSha256:'c'.repeat(64),nonce:'d'.repeat(32)},evidence:{path:evidencePath,sha256:paths.digest(evidencePath)}}};
    paths.writeNew(d.framePath,frame);d.frameSha256=paths.digest(d.framePath);assert.equal(readSelectedViteFrame(paths,d).startRequest.actionId,startRequest.actionId);return frame;
}
async function codecChecks(source,check){
    function simulated(options={}){
        const paths={root:'C:\\synthetic Vite root',file:p=>'C:\\synthetic Vite root\\'+p,physical:p=>p},d=descriptor(paths);
        const child=new EventEmitter();child.pid=123;child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.connected=true;
        const commands=[],log=[];let os=0,worker;
        const event=(name,extra={})=>({event:name,version:2,root:d.root,runId:d.runId,application:d.application,startRequestId:d.startRequestId,frameSha256:d.frameSha256,nonce:d.nonce,...extra});
        const emit=value=>child.emit('message',value),consumed=()=>emit(event('inputs_consumed2',{requestId:d.startRequestId}));
        const ready=()=>emit(event('ready2',{requestId:d.startRequestId,pid:child.pid,port:d.port,quickStartReady:false}));
        const close=(code=0,signal=null)=>{child.stdout.emit('end');child.stderr.emit('end');child.connected=false;child.emit('close',code,signal);};
        child.send=(value,callback)=>{
            commands.push(structuredClone(value));const context={value,callback,child,emit,event,consumed,ready,close};
            if(options.onSend)options.onSend(context);
            else{if(value.command==='start2'){consumed();ready();}else emit(event(value.command==='cancel2'?'cancel_result2':'stop_result2',{requestId:value.requestId,complete:false,serverClosed:true,admissionDrained:true,
                ...(value.command==='cancel2'?{inputsRead:false}:{}),phase:'awaiting_process_exit',code:value.command==='cancel2'?'cancelled_before_input':'closed',quickStartReady:false}));
                callback();if(value.command!=='start2')close();}return true;
        };
        child.disconnect=()=>{child.connected=false;child.emit('disconnect');close(1);};
        const scope={Buffer,TextDecoder,structuredClone,Set,Map,Promise,Error,JSON,Object,Number,String,RegExp,setTimeout,clearTimeout,path,randomUUID,
            process:{pid:7,platform:'win32',env:{SystemRoot:process.env.SystemRoot}},physicalToolFile:p=>p,
            openSync:()=>1,writeSync:(fd,b,o=0,n)=>{log.push(b.subarray(o,o+(n??b.length)));return n??Buffer.byteLength(b);},closeSync:()=>{},
            spawn:()=>child,readFileSync:()=>{throw new Error('State discovery forbidden');},
            processIdentity:()=>{os++;throw new Error('WMI forbidden');},execFile:()=>{os++;throw new Error('OS probe forbidden');}};
        const Type=declarations(source,'src/tooling/launcher-process.ts',['OwnedProcess'],scope).OwnedProcess;
        worker=new Type(paths,d.runId,{label:'vite-empty_template.dba',executable:process.execPath,args:[],cwd:paths.root,env:{},protocol:'ipc2',selectedVite:d},
            {mode:'foreground-selected',beforeSpawn:()=>{options.beforeSpawn?.();}});
        return {worker,d,child,commands,log,event,emit,consumed,ready,close,os:()=>os};
    }
    await check('IPC2 original handle, idempotent stop, component ack plus exit, no discovery',async()=>{
        const f=simulated();await f.worker.start('logs');await f.worker.startSelectedVite('a'.repeat(64));
        f.worker.child={send(){throw new Error('Foreign handle');},disconnect(){throw new Error('Foreign handle');}};
        const first=f.worker.stopSelectedVite('a'.repeat(64));assert.equal(first,f.worker.stopSelectedVite('a'.repeat(64)));
        const result=await first;assert.equal(result.complete,true);assert.equal(result.basis,'owned_process_exit');assert.equal(result.quickStartReady,false);
        assert.equal(f.commands.filter(x=>x.command==='stop2').length,1);assert.equal(f.os(),0);
        assert.ok(!JSON.stringify(f.worker.snapshot()).includes('a'.repeat(64)));
    });
    for(const kind of ['unknown','wrong-root','wrong-run','wrong-start','wrong-request','wrong-nonce','wrong-frame','wrong-app','ready-first','double-consumed','double-ready','wrong-pid','wrong-port','quick-ready','oversized','utf8']){
        await check('strict IPC2 startup refuses '+kind,async()=>{
            const f=simulated({onSend:x=>x.callback()});await f.worker.start('logs');
            const rejected=assert.rejects(f.worker.startSelectedVite('a'.repeat(64),100));await tick();
            let value=f.event('inputs_consumed2',{requestId:f.d.startRequestId});
            switch(kind){
                case 'unknown':value.password='PRIVATE-SENTINEL';break;
                case 'wrong-root':value.root='other';break;
                case 'wrong-run':value.runId=randomUUID();break;
                case 'wrong-start':value.startRequestId=randomUUID();break;
                case 'wrong-request':value.requestId=randomUUID();break;
                case 'wrong-nonce':value.nonce='d'.repeat(32);break;
                case 'wrong-frame':value.frameSha256='d'.repeat(64);break;
                case 'wrong-app':value.application='demo_typeser.dba';break;
                case 'ready-first':f.ready();break;
                case 'double-consumed':f.consumed();f.consumed();break;
                case 'double-ready':f.consumed();f.ready();f.ready();break;
                case 'wrong-pid':case 'wrong-port':case 'quick-ready':
                    f.consumed();value=f.event('ready2',{requestId:f.d.startRequestId,pid:kind==='wrong-pid'?456:123,port:kind==='wrong-port'?15300:15200,quickStartReady:kind==='quick-ready'});break;
                case 'oversized':value.extra='x'.repeat(8192);break;
                case 'utf8':f.child.stdout.emit('data',Buffer.from([255]));break;
            }
            if(!['ready-first','double-consumed','double-ready','utf8'].includes(kind))f.emit(value);
            await rejected;f.close();await f.worker.originalClose();assert.equal(f.os(),0);assert.ok(!JSON.stringify(f.worker.snapshot()).includes('PRIVATE-SENTINEL'));
        });
    }
    for(const kind of ['missing','null','stale','nonzero','signal','flags','wrong-nonce','late-write-error','disconnect','stream-error']){
        await check('IPC2 stop refuses '+kind,async()=>{
            let late;
            const f=simulated({onSend:x=>{
                if(x.value.command==='start2'){x.consumed();x.ready();x.callback();return;}
                if(kind!=='missing'&&kind!=='disconnect')x.emit(x.event('stop_result2',{requestId:kind==='null'?null:kind==='stale'?randomUUID():x.value.requestId,
                    nonce:kind==='wrong-nonce'?'d'.repeat(32):f.d.nonce,complete:false,serverClosed:kind!=='flags',admissionDrained:true,
                    phase:kind==='null'?'incomplete':'awaiting_process_exit',code:kind==='null'?'owner_disconnected':'closed',quickStartReady:false}));
                if(kind==='disconnect'){x.child.connected=false;x.child.emit('disconnect');}
                if(kind==='stream-error')x.child.stderr.emit('error',new Error('PRIVATE-SENTINEL'));
                x.close(kind==='nonzero'?9:0,kind==='signal'?'SIGTERM':null);
                if(kind==='late-write-error')late=x.callback;else x.callback();
            }});
            await f.worker.start('logs');await f.worker.startSelectedVite('a'.repeat(64));
            const rejected=assert.rejects(f.worker.stopSelectedVite('a'.repeat(64),100));
            if(kind==='late-write-error'){await tick();assert.equal(f.worker.selectedWritesSettled(),false);late(new Error('PRIVATE-SENTINEL'));}
            await rejected;await f.worker.originalClose();await f.worker.settleSelectedWrites();
            assert.ok(!JSON.stringify(f.worker.snapshot()).includes('PRIVATE-SENTINEL'));
        });
    }
    await check('IPC2 start and stop await their original send callbacks, even after events and close',async()=>{
        const callbacks=[];const f=simulated({onSend:x=>{callbacks.push(x.callback);if(x.value.command==='start2'){x.consumed();x.ready();}
            else{x.emit(x.event('stop_result2',{requestId:x.value.requestId,complete:false,serverClosed:true,admissionDrained:true,phase:'awaiting_process_exit',code:'closed',quickStartReady:false}));x.close();}}});
        await f.worker.start('logs');let started=false,stopped=false;
        const start=f.worker.startSelectedVite('a'.repeat(64)).then(()=>{started=true;});await tick();assert.equal(started,false);callbacks.shift()();await start;
        const stop=f.worker.stopSelectedVite('a'.repeat(64)).then(()=>{stopped=true;});await tick();assert.equal(stopped,false);assert.equal(f.worker.selectedWritesSettled(),false);
        callbacks.shift()();await stop;assert.equal(stopped,true);
    });
    await check('IPC2 cancellation before input uses only original channel, closes it in child, prevents late START',async()=>{
        const f=simulated();await f.worker.start('logs');f.worker.child={disconnect(){throw new Error('foreign');}};
        const stop=f.worker.stopSelectedVite('a'.repeat(64));assert.equal(stop,f.worker.stopSelectedVite('a'.repeat(64)));
        await assert.rejects(f.worker.startSelectedVite('a'.repeat(64)),/start_refused/);
        const result=await stop;assert.equal(result.complete,true);assert.equal(result.inputsRead,false);assert.equal(result.quickStartReady,false);
        assert.deepEqual(f.commands.map(x=>x.command),['cancel2']);assert.equal((await f.worker.originalClose()).code,0);
    });
    for(const kind of ['wrong-request','wrong-capability-shape','wrong-nonce','duplicate','consumed','ready','running-stop','late-write-error','nonzero','signal'])await check('IPC2 pre-input cancellation refuses '+kind,async()=>{
        let late;
        const f=simulated({onSend:x=>{
            const ack=x.event('cancel_result2',{requestId:kind==='wrong-request'?randomUUID():x.value.requestId,complete:false,inputsRead:false,serverClosed:true,admissionDrained:true,phase:'awaiting_process_exit',code:'cancelled_before_input',quickStartReady:false});
            if(kind==='wrong-nonce')ack.nonce='f'.repeat(32);
            if(kind==='consumed')x.consumed();else if(kind==='ready')x.ready();else if(kind==='running-stop')x.emit({...ack,event:'stop_result2'});else{x.emit(ack);if(kind==='duplicate')x.emit(ack);}
            x.close(kind==='nonzero'?9:0,kind==='signal'?'SIGTERM':null);if(kind==='late-write-error')late=x.callback;else x.callback();
        }});await f.worker.start('logs');
        const rejected=assert.rejects(f.worker.stopSelectedVite(kind==='wrong-capability-shape'?'invalid':'a'.repeat(64),100));
        if(kind==='late-write-error'){await tick();assert.equal(f.worker.selectedWritesSettled(),false);late(new Error('PRIVATE-SENTINEL'));}
        await rejected;if(kind==='wrong-capability-shape')f.close();await f.worker.originalClose();
    });
    await check('IPC2 cancel ACK and actual close still await original cancel send callback',async()=>{
        let late;const f=simulated({onSend:x=>{x.emit(x.event('cancel_result2',{requestId:x.value.requestId,complete:false,inputsRead:false,serverClosed:true,admissionDrained:true,phase:'awaiting_process_exit',code:'cancelled_before_input',quickStartReady:false}));x.close();late=x.callback;}});
        await f.worker.start('logs');let done=false;const stop=f.worker.stopSelectedVite('a'.repeat(64)).then(x=>{done=true;return x;});await tick();assert.equal(done,false);late();assert.equal((await stop).complete,true);
    });
    await check('IPC2 start already attempted preserves ordered start2 then stop2',async()=>{
        const calls=[];const f=simulated({onSend:x=>{calls.push(x);if(x.value.command==='start2')return;
            x.emit(x.event('stop_result2',{requestId:x.value.requestId,complete:false,serverClosed:true,admissionDrained:true,phase:'awaiting_process_exit',code:'closed',quickStartReady:false}));x.callback();}});
        await f.worker.start('logs');const rejected=assert.rejects(f.worker.startSelectedVite('a'.repeat(64),100));const stop=f.worker.stopSelectedVite('a'.repeat(64),100);await tick();
        assert.deepEqual(f.commands.map(x=>x.command),['start2','stop2']);calls[0].callback();f.close();await rejected;assert.equal((await stop).complete,true);
    });
    await check('IPC2 a different capability after start cannot send control',async()=>{
        const f=simulated();await f.worker.start('logs');await f.worker.startSelectedVite('a'.repeat(64));
        await assert.rejects(f.worker.stopSelectedVite('f'.repeat(64)),/control_refused/);assert.deepEqual(f.commands.map(x=>x.command),['start2']);f.close();await f.worker.originalClose();
    });
    await check('IPC2 cancellation ACK arriving after original close cannot prove cancellation',async()=>{
        const f=simulated({onSend:x=>{x.close();x.emit(x.event('cancel_result2',{requestId:x.value.requestId,complete:false,inputsRead:false,serverClosed:true,admissionDrained:true,phase:'awaiting_process_exit',code:'cancelled_before_input',quickStartReady:false}));x.callback();}});
        await f.worker.start('logs');await assert.rejects(f.worker.stopSelectedVite('a'.repeat(64),100));await f.worker.originalClose();
    });
    await check('IPC2 component success without actual original close remains unconfirmed',async()=>{
        const f=simulated({onSend:x=>{if(x.value.command==='start2'){x.consumed();x.ready();}else x.emit(x.event('stop_result2',{requestId:x.value.requestId,complete:false,serverClosed:true,admissionDrained:true,phase:'awaiting_process_exit',code:'closed',quickStartReady:false}));x.callback();}});
        await f.worker.start('logs');await f.worker.startSelectedVite('a'.repeat(64));await assert.rejects(f.worker.stopSelectedVite('a'.repeat(64),30));
        f.close();await f.worker.originalClose();assert.throws(()=>f.worker.assertSelectedReady());
    });
}

async function ownerChecks(source,base,check){
    function fixture() {
        const root = source.mkdir(base + '/owner-' + randomUUID());
        fs.mkdirSync(path.join(root, 'common-resources'));
        for (const name of ['pom.xml', 'common-resources/typeser-demo-apps.json']) {
            fs.copyFileSync(source.file(name), path.join(root, name));
        }
        return new LauncherPaths(root);
    }
    function ownerFixture(configurations=['empty_template'],options={}){
        const paths=fixture(),made=[],trace=[];let frame;
        class Worker{
            constructor(p,r,job,mode){this.job=job;this.mode=mode;this.started=false;this.completion=Promise.withResolvers();this.unconfirmed=Promise.withResolvers();made.push(this);}
            async start(){this.mode.beforeSpawn();this.started=true;trace.push('spawn:'+this.job.label);if(this.job.protocol==='ipc2'&&options.spawnGate)await options.spawnGate.promise;}
            close(code=0){if(this.ended)return;this.ended=true;trace.push('close:'+this.job.label);this.completion.resolve({code,signal:null});this.unconfirmed.resolve();}
            async checkTarget(){this.close();return {};}
            targetObservation(){return {};}
            cancelDiagnosticInput(){if(this.started&&this.job.protocol==='diagnostic')this.close();}
            async startSelected(){this.input=true;this.ready=true;return {};}
            async startSelectedVite(){this.input=true;trace.push('input:'+this.job.label);if(options.failApplication===this.job.selectedVite.application){this.failed=true;this.unconfirmed.resolve();throw new Error('fixture-vite-refused');}
                if(options.readyGate)await options.readyGate.promise;this.ready=true;return {};}
            assertSelectedReady(){if(!this.ready||this.ended||this.failed)throw new Error('fixture-not-ready');}
            selectedUnconfirmed(){return this.unconfirmed.promise;}
            async stopSelected(){trace.push('stop:java');if(options.javaGate)await options.javaGate.promise;if(!options.unknownJavaClose)this.close(options.failedJava?9:0);
                if(options.failedJava)throw new Error('fixture-java-failed');return {complete:true};}
            async stopSelectedVite(){trace.push('stop:'+this.job.label);if(options.viteWrites)await options.viteWrites.promise;this.close();if(this.failed)throw new Error('fixture-vite-incomplete');return {complete:true,...(!this.input?{inputsRead:false}:{})};}
            originalClose(){return this.started?this.completion.promise:Promise.resolve(null);}
            settleSelectedWrites(){return options.writes?.promise??Promise.resolve();}
            selectedWritesSettled(){return !options.writes||options.writes.done;}
            snapshot(){return {label:this.job.label,closed:!!this.ended};}
        }
        const Type=declarations(source,'src/tooling/selected-launch.ts',['ForegroundSelectedRun'],{createServer,existsSync:fs.existsSync,readFileSync:fs.readFileSync,
            randomUUID,randomBytes,Promise,Set,Error,JSON,Object,OwnedProcess:Worker,selectedSource,readRegistry,resolveApplication,
            readSelectedViteFrame:()=>frame,readLocalDevSettingsSnapshot:()=>({sha256:'a'.repeat(64)})}).ForegroundSelectedRun;
        const owner=new Type(paths),registry=readRegistry(paths.file('common-resources/typeser-demo-apps.json'));
        frame={startRequest:{run:{scope:{configurations,applications:Object.keys(registry.applications).filter(key=>configurations.includes(registry.applications[key].schema)).sort()}}},expectedData:{settingsSha256:'a'.repeat(64)}};
        const job=protocol=>({label:protocol==='diagnostic'?'target-probe':'java',protocol,executable:process.execPath,args:[],cwd:paths.root,env:{},
            ...(protocol==='diagnostic'?{diagnostic:{}}:{selected:descriptor(paths,owner.runId)})});
        async function prepare(){await owner.acquire();await owner.add(job('diagnostic'));await owner.startJava(job('stdin2'),()=>{});}
        return {owner,paths,made,trace,frame,prepare,start:()=>owner.startViteApplications({nodeExecutable:process.execPath,env:{}},()=>{})};
    }
    for(const configurations of [['empty_template'],['demo_typeser'],['empty_template','demo_typeser']])await check('exact selected applications and Java-first reverse Vite stop: '+configurations.join('+'),async()=>{
        const f=ownerFixture(configurations);await f.prepare();await f.start();
        assert.deepEqual(f.made.filter(x=>x.job.protocol==='ipc2').map(x=>x.job.selectedVite.application),f.frame.startRequest.run.scope.applications);
        const stop=f.owner.stop();assert.equal(stop,f.owner.stop());assert.equal((await stop).complete,true);await f.owner.finish();
        const javaClose=f.trace.indexOf('close:java'),stops=f.trace.filter(x=>x.startsWith('stop:vite-'));
        assert.ok(javaClose>=0);assert.ok(f.trace.indexOf(stops[0])>javaClose);
        assert.deepEqual(stops,f.frame.startRequest.run.scope.applications.toReversed().map(x=>'stop:vite-'+x));
        assert.equal(fs.existsSync(f.paths.file('.local/launcher/active.json')),false);
    });
    for(let index=0;index<7;index++)await check('partial startup failure closes only spawned prefix at index '+index,async()=>{
        const app=Object.keys(readRegistry(source.file('common-resources/typeser-demo-apps.json')).applications).sort()[index];
        const f=ownerFixture(['empty_template','demo_typeser'],{failApplication:app});
        await f.prepare();await assert.rejects(f.start(),/fixture-vite-refused/);f.owner.incomplete();const result=await f.owner.stop();await f.owner.finish();
        assert.equal(result.complete,false);assert.equal(f.made.filter(x=>x.job.protocol==='ipc2').length,index+1);
        assert.ok(f.trace.indexOf('stop:vite-'+app)>f.trace.indexOf('close:java'));
        assert.equal(fs.existsSync(f.paths.file('.local/launcher/active.json')),false);
    });
    for(const gateName of ['spawnGate','readyGate'])await check('STOP during '+gateName+' owns pending startup before release',async()=>{
        const gate=Promise.withResolvers(),f=ownerFixture(['empty_template'],{[gateName]:gate});await f.prepare();
        const rejected=assert.rejects(f.start());await tick();f.owner.requestStop();await tick();assert.equal(fs.existsSync(f.paths.file('.local/launcher/active.json')),true);
        gate.resolve();await rejected;await f.owner.stop();await f.owner.finish();assert.equal(f.made.filter(x=>x.job.protocol==='ipc2').length,1);
        assert.equal(fs.existsSync(f.paths.file('.local/launcher/active.json')),false);
    });
    await check('Java drain and original exit precede every Vite STOP',async()=>{
        const gate=Promise.withResolvers(),f=ownerFixture(['empty_template'],{javaGate:gate});await f.prepare();await f.start();
        const stopping=f.owner.stop();await tick();assert.equal(f.trace.some(x=>x.startsWith('stop:vite-')),false);gate.resolve();await stopping;await f.owner.finish();
    });
    await check('failed Java result stays incomplete; unknown close retains marker until original closure',async()=>{
        const f=ownerFixture(['empty_template'],{failedJava:true,unknownJavaClose:true});await f.prepare();await f.start();
        assert.equal((await f.owner.stop()).complete,false);await tick();assert.equal(fs.existsSync(f.paths.file('.local/launcher/active.json')),true);
        assert.equal(f.trace.some(x=>x.startsWith('stop:vite-')),false);f.made.find(x=>x.job.protocol==='stdin2').close(9);await f.owner.finish();
        assert.equal(fs.existsSync(f.paths.file('.local/launcher/active.json')),false);assert.equal((await f.owner.stop()).complete,false);
    });
    await check('pending Vite writes retain active ownership after Java closure',async()=>{
        const writes=Promise.withResolvers(),f=ownerFixture(['empty_template'],{viteWrites:writes});await f.prepare();await f.start();let settled=false;
        const stop=f.owner.stop().then(x=>{settled=true;return x;});await tick();assert.equal(settled,false);assert.equal(fs.existsSync(f.paths.file('.local/launcher/active.json')),true);
        writes.resolve();await stop;await f.owner.finish();assert.equal(fs.existsSync(f.paths.file('.local/launcher/active.json')),false);
    });
    await check('runtime marker drift is retained after known component closure',async()=>{
        const f=ownerFixture();await f.prepare();await f.start();fs.writeFileSync(f.paths.file('.local/launcher/active.json'),'foreign marker');
        await f.owner.stop();await assert.rejects(f.owner.finish(),/ownership/);assert.equal(fs.readFileSync(f.paths.file('.local/launcher/active.json'),'utf8'),'foreign marker');
    });
    for(const protocol of ['stdin2','ipc2'])await check('live component refusal after ready stops the invocation: '+protocol,async()=>{
        const f=ownerFixture();await f.prepare();await f.start();const worker=f.made.find(value=>value.job.protocol===protocol);worker.failed=true;worker.unconfirmed.resolve();
        await tick();assert.equal((await f.owner.stop()).complete,false);await f.owner.finish();assert.throws(()=>f.owner.assertStartup());
        assert.equal(fs.existsSync(f.paths.file('.local/launcher/active.json')),false);assert.ok(f.trace.indexOf('close:java')<f.trace.findIndex(value=>value.startsWith('stop:vite-')));
    });
}

async function reserveFixturePort(excluded=new Set()){
    const seed=createServer();await new Promise((resolve,reject)=>{seed.once('error',reject);seed.listen(0,'127.0.0.1',resolve);});
    const seedPort=seed.address().port,base=Math.floor(seedPort/10)*10;await new Promise((resolve,reject)=>seed.close(error=>error?reject(error):resolve()));
    const allocation={seedPort,seedClose:{closed:true,listening:seed.listening},attempts:[]};assert.equal(seed.listening,false);
    // Bounded fixture allocation by native bind, with no process/OS port discovery.
    for(let offset=0;offset<8;offset++){
        const port=base+offset*10;
        if(port<1024||port>65530||excluded.has(port)||[15000,15200,15210,15220,15300,15310,15320,15330].includes(port))continue;
        const reservation=createServer(socket=>socket.destroy());
        try{await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(port,'127.0.0.1',resolve);});}
        catch(error){
            assert.equal(reservation.listening,false);
            const close=await new Promise(resolve=>reservation.close(value=>resolve(value?.code??'closed')));
            allocation.attempts.push({port,status:'bind-refused',code:error.code,nativeClose:close,listening:reservation.listening});
            // A denied explicit fixture port is unavailable too; keep the same eight-attempt bound.
            if(error.code!=='EADDRINUSE'&&error.code!=='EACCES')throw error;continue;
        }
        allocation.attempts.push({port,status:'reserved'});let releasing=null;
        return {port,allocation,release:()=>{
            if(releasing)return releasing;
            releasing=new Promise((resolve,reject)=>reservation.close(error=>{if(error){reject(error);return;}allocation.nativeClose={closed:true,listening:reservation.listening};
                if(reservation.listening){reject(new Error('fixture_reservation_close_unconfirmed'));return;}resolve(allocation.nativeClose);}));return releasing;
        }};
    }
    throw new Error('fixture_port_allocation_exhausted');
}
function awaitPhase(paths,name){
    let watcher;const pending=new Promise((resolve,reject)=>{
        const inspect=()=>{try{if(fs.existsSync(paths.file('.local/'+name))){watcher?.close();resolve();}}catch(error){watcher?.close();reject(error);}};
        watcher=fs.watch(paths.file('.local'),inspect);watcher.on('error',reject);inspect();
    });
    return bounded(pending,45000).finally(()=>watcher?.close());
}
async function physicalChecks(root){
    const paths=new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));assert.equal(paths.root,fs.realpathSync(root));assert.equal(paths.root,fs.realpathSync(process.cwd()));
    const checks=[],records=[];let current='initial';
    process.once('beforeExit',()=>fs.writeFileSync(paths.file('.local/before-exit.json'),JSON.stringify({checks,records,current,activeResources:process.getActiveResourcesInfo()},null,2)+'\n',{flag:'wx'}));
    async function check(name,body){current=name;await body();checks.push(name);fs.writeFileSync(paths.file('.local/physical-progress.json'),JSON.stringify({checks,records,current},null,2)+'\n');console.log(JSON.stringify({physicalCheck:name,status:'PASS'}));}
    paths.mkdir('.local');paths.mkdir('secrets');paths.writeNew('secrets/dev-secrets.json',{TYPESER_DATABASE_URL:'jdbc:postgresql://127.0.0.1:65432/synthetic',TYPESER_DATABASE_USER:'fixture',TYPESER_DATABASE_PASSWORD:'synthetic-password',TYPESER_DEPLOY_TOKEN:'synthetic-token'});
    const originalRegistry=fs.readFileSync(paths.file('common-resources/typeser-demo-apps.json'));
    const tiny='solutions.demo/empty_template/dba/protocol-fixture.ts';fs.writeFileSync(paths.file(tiny),'export const nativeFixtureValue = "native-original";\n',{flag:'wx'});
    fs.writeFileSync(paths.file('.local/vite-entry.mjs'),`import {selectedViteWorker} from '../src/tooling/selected-vite-worker.ts';
import {createServer} from '../node_modules/vite/dist/node/index.js';
import * as fs from 'node:fs';
async function main(){
 const root=new URL('../',import.meta.url),mode=JSON.parse(fs.readFileSync(new URL('.local/native-mode.json',root),'utf8'));
 const gate=Promise.withResolvers();const release=value=>{if(value?.command==='stop2')gate.resolve();};process.on('message',release);process.once('disconnect',()=>gate.resolve());
 function phase(name){fs.writeFileSync(new URL('.local/'+mode.id+'-'+name,root),'observed',{flag:'wx'});fs.appendFileSync(new URL('.local/'+mode.id+'-phases.jsonl',root),JSON.stringify(name)+'\\n');}
 async function native(config){
  const result=await createServer({...config,logLevel:'silent',plugins:[{name:'fixture-admitted-transform',enforce:'pre',configureServer:{order:'pre',handler:server=>{
   if(mode.kind!=='http-drain')return;const original=server.environments.client.transformRequest.bind(server.environments.client);
   server.environments.client.transformRequest=async(...args)=>{const result=await original(...args);if(args[0].includes('protocol-fixture.ts')){phase('admitted');await gate.promise;phase('transform-return');}return result;};
  }}},...(config.plugins??[]),{name:'fixture-native-public-hook',configureServer:{order:'post',handler:async()=>{
   phase('configure');if(mode.kind==='create-gate')await gate.promise;if(mode.kind==='partial-create')throw new Error('fixture-partial-create');
  }}}]});
  const close=result.close.bind(result);result.close=async()=>{phase('close-enter');await close();phase('close-return');if(mode.kind==='close-failure')throw new Error('fixture-close-failure');};
  if(mode.kind==='listen-gate'){const listen=result.listen.bind(result);result.listen=async(...args)=>{phase('listen');await gate.promise;return listen(...args);};}
  return result;
 }
 try{await selectedViteWorker(native);}finally{process.off('message',release);}
}
await main().catch(()=>{process.exitCode=1;if(process.connected)process.disconnect();});\n`,{flag:'wx'});
    async function setup(kind='normal'){
        const reservation=await reserveFixturePort(),registry=JSON.parse(originalRegistry.toString('utf8'));
        registry.applications['empty_template.dba'].targets.dev.entryPointId=reservation.port;fs.writeFileSync(paths.file('common-resources/typeser-demo-apps.json'),JSON.stringify(registry,null,2)+'\n');
        const id=randomUUID(),d={...descriptor(paths),port:reservation.port};paths.mkdir('.local/launcher/runs/'+d.runId);
        paths.writeNew('.local/native-mode-'+id+'.json',{kind,id});fs.copyFileSync(paths.file('.local/native-mode-'+id+'.json'),paths.file('.local/native-mode.json'));
        const frame=syntheticStartFrame(paths,d,id);
        const worker=new OwnedProcess(paths,d.runId,{label:'vite-empty_template.dba',protocol:'ipc2',selectedVite:d,executable:process.execPath,args:[paths.file('.local/vite-entry.mjs')],
            cwd:paths.file('solutions.demo/empty_template/dba'),env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,PATH:path.dirname(process.execPath),NODE_ENV:'development'}},{mode:'foreground-selected',beforeSpawn:()=>{readSelectedViteFrame(paths,d);}});
        if(kind!=='busy')await reservation.release();
        await worker.start('.local/launcher/runs/'+d.runId);
        const original=worker.child,events=[];original.on('message',value=>events.push(value));
        const exited=Promise.withResolvers(),stdoutEof=Promise.withResolvers(),stderrEof=Promise.withResolvers(),trace=[];
        for(const name of ['disconnect','exit','close'])original.on(name,(...args)=>trace.push({event:name,args}));
        original.stdout.once('end',()=>{trace.push({event:'stdout:end'});stdoutEof.resolve();});original.stderr.once('end',()=>{trace.push({event:'stderr:end'});stderrEof.resolve();});
        original.stdout.once('close',()=>trace.push({event:'stdout:close'}));original.stderr.once('close',()=>trace.push({event:'stderr:close'}));
        original.once('exit',(code,signal)=>{fs.writeFileSync(paths.file('.local/'+id+'-exit.json'),JSON.stringify({code,signal,events})+'\n',{flag:'wx'});exited.resolve({code,signal});});
        let closed=false,recorded=false;const close=worker.originalClose().then(result=>{closed=true;if(!recorded){recorded=true;records.push({id,kind,pid:original.pid,descriptor:d,events,originalClose:result,trace,snapshot:worker.snapshot()});}return result;});
        return {worker,d,id,frame,events,original,close,reservation,isClosed:()=>closed,phase:name=>awaitPhase(paths,id+'-'+name),exited:exited.promise,eof:Promise.all([stdoutEof.promise,stderrEof.promise]),
            recordUnknown:observedExit=>{assert.equal(recorded,false);recorded=true;records.push({id,kind,pid:original.pid,descriptor:d,events,originalClose:null,originalClosure:'unconfirmed',observedExit,trace,snapshot:worker.snapshot(),observationWindowMs:500});}};
    }
    await check('native IPC worker serves exact own HTTP transforms and closes original handle',async()=>{
        const f=await setup();try{
            await f.worker.startSelectedVite('a'.repeat(64));const base='http://127.0.0.1:'+f.d.port;
            const page=await fetch(base+'/?mode=md&md=configuration&sys=dba_root_layout');assert.equal(page.status,200);assert.match(await page.text(),/type="module"/);
            const response=await fetch(base+'/protocol-fixture.ts');assert.equal(response.status,200);assert.match(await response.text(),/native-original/);
            f.worker.child={send(){throw new Error('foreign child');}};assert.equal((await f.worker.stopSelectedVite('a'.repeat(64))).complete,true);
            assert.deepEqual(await f.close,{code:0,signal:null});assert.equal(f.events.filter(x=>x.event==='ready2').length,1);assert.equal(f.events.find(x=>x.event==='ready2').quickStartReady,false);
        }finally{if(!f.isClosed())await Promise.allSettled([f.worker.stopSelectedVite('a'.repeat(64))]);await f.close;}
    });
    for(const kind of ['busy','partial-create','close-failure','create-gate','listen-gate','disconnect'])await check('native original resources settle for '+kind,async()=>{
        const f=await setup(kind);let disconnected=false;try{
            const start=f.worker.startSelectedVite('a'.repeat(64),45000);const settled=start.then(()=>true,()=>false);
            if(['create-gate','listen-gate'].includes(kind)){await f.phase(kind==='create-gate'?'configure':'listen');await Promise.allSettled([f.worker.stopSelectedVite('a'.repeat(64),45000)]);assert.equal(await settled,false);}
            else if(kind==='disconnect'){
                assert.equal(await settled,true);f.original.disconnect();disconnected=true;
                const observedExit=await bounded(f.exited,45000);await bounded(f.eof,45000);assert.deepEqual(observedExit,{code:1,signal:null});
                let timer;const observed=await Promise.race([f.close.then(()=>true),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),500);})]);clearTimeout(timer);
                assert.equal(observed,false,'pinned Node creator-disconnect negative retains unconfirmed original close in the recorded window');
                f.recordUnknown(observedExit);assert.throws(()=>f.worker.assertSelectedReady());assert.ok(fs.existsSync(paths.file('.local/'+f.id+'-close-return')));return;
            }
            else if(kind==='close-failure'){assert.equal(await settled,true);await assert.rejects(f.worker.stopSelectedVite('a'.repeat(64),45000));}
            else assert.equal(await settled,false);
            const result=await bounded(f.close,45000);assert.equal(result.signal,null);assert.equal(f.events.some(x=>x.quickStartReady===true),false);
            if(kind==='close-failure')assert.equal(result.code,1);else if(['busy','partial-create','disconnect'].includes(kind))assert.equal(result.code,1);
            if(!['busy','partial-create'].includes(kind))assert.ok(fs.existsSync(paths.file('.local/'+f.id+'-close-return')),'native close actually returned');
            if(kind==='partial-create')assert.equal(f.events.find(x=>x.event==='stop_result2')?.serverClosed,true,'partial original public server was closed');
        }finally{if(kind==='busy')await f.reservation.release();if(!f.isClosed()&&!disconnected){await Promise.allSettled([f.worker.stopSelectedVite('a'.repeat(64),45000)]);await f.close;}}
    });
    await check('native cancel before input does not read the five absent private inputs',async()=>{
        const f=await setup('cancel'),privateFiles=[f.d.framePath,'secrets/dev-secrets.json',f.frame.build.receiptPath,f.frame.artifact.path,f.frame.targetObservation.evidence.path];
        try{
            for(const file of privateFiles)fs.renameSync(paths.file(file),paths.file(file+'.fixture-held'));
            const stop=f.worker.stopSelectedVite('a'.repeat(64));await assert.rejects(f.worker.startSelectedVite('a'.repeat(64)),/start_refused/);
            assert.equal((await stop).inputsRead,false);assert.deepEqual(await f.close,{code:0,signal:null});
            assert.deepEqual(f.events.map(x=>x.event),['cancel_result2']);assert.equal(f.events[0].code,'cancelled_before_input');
            assert.equal(fs.existsSync(paths.file('.local/'+f.id+'-configure')),false);
        }finally{if(!f.isClosed()){await Promise.allSettled([f.worker.stopSelectedVite('a'.repeat(64))]);await f.close;}
            for(const file of privateFiles)fs.renameSync(paths.file(file+'.fixture-held'),paths.file(file));}
    });
    for(const kind of ['request','capability','root','nonce'])await check('native cancel strictly refuses '+kind,async()=>{
        const f=await setup('bad-cancel-'+kind);try{
            const control={command:'cancel2',version:2,...f.d,capability:'a'.repeat(64),requestId:randomUUID()};
            if(kind==='request')control.requestId='invalid';if(kind==='capability')control.capability='invalid';if(kind==='root')control.root+='-foreign';if(kind==='nonce')control.nonce='invalid';
            await new Promise((resolve,reject)=>f.original.send(control,error=>error?reject(error):resolve()));assert.deepEqual(await bounded(f.close,45000),{code:1,signal:null});
            assert.equal(f.events.some(x=>['cancel_result2','inputs_consumed2','ready2'].includes(x.event)),false);
            assert.equal(fs.existsSync(paths.file('.local/'+f.id+'-configure')),false);
        }finally{if(!f.isClosed()){await Promise.allSettled([f.worker.stopSelectedVite('a'.repeat(64))]);await f.close;}}
    });
    await check('native STOP drains the actual admitted HTTP transform before closing',async()=>{
        const f=await setup('http-drain');try{
            await f.worker.startSelectedVite('a'.repeat(64),45000);const request=fetch('http://127.0.0.1:'+f.d.port+'/protocol-fixture.ts');await f.phase('admitted');
            const stopping=f.worker.stopSelectedVite('a'.repeat(64),45000);const response=await request;assert.equal(response.status,200);assert.match(await response.text(),/native-original/);
            assert.equal((await stopping).complete,true);await f.close;
            const phases=fs.readFileSync(paths.file('.local/'+f.id+'-phases.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line));
            assert.ok(phases.indexOf('admitted')<phases.indexOf('transform-return'));assert.ok(phases.indexOf('transform-return')<phases.indexOf('close-enter'));assert.ok(phases.indexOf('close-enter')<phases.indexOf('close-return'));
        }finally{if(!f.isClosed()){await Promise.allSettled([f.worker.stopSelectedVite('a'.repeat(64),45000)]);await f.close;}}
    });
    for(const kind of ['immutable-change','private-frame-change','settings-change','artifact-change','authoring-change'])await check('worker live input boundary '+kind,async()=>{
        const f=await setup(),immutable='src/platform/core/constants.ts',settings='secrets/dev-secrets.json';
        const file=kind==='immutable-change'?immutable:kind==='private-frame-change'?f.d.framePath:kind==='settings-change'?settings:kind==='artifact-change'?f.frame.artifact.path:tiny;
        const before=fs.readFileSync(paths.file(file));try{
            await f.worker.startSelectedVite('a'.repeat(64),45000);
            if(kind==='authoring-change'){
                fs.writeFileSync(paths.file(tiny),'export const nativeFixtureValue = "native-edited";\n');const response=await fetch('http://127.0.0.1:'+f.d.port+'/protocol-fixture.ts');assert.equal(response.status,200);assert.match(await response.text(),/native-edited/);
                assert.equal((await f.worker.stopSelectedVite('a'.repeat(64))).complete,true);
            }else{
                fs.appendFileSync(paths.file(file),'\n ');
                // Refusal comes from the real watcher, not an unrelated request's whole-input scan.
                await bounded(f.close,45000);assert.throws(()=>f.worker.assertSelectedReady());
                assert.ok(f.events.some(x=>x.event==='refused2'||x.event==='stop_result2'&&x.phase==='incomplete'));
            }
        }finally{if(!f.isClosed()){await Promise.allSettled([f.worker.stopSelectedVite('a'.repeat(64),45000)]);await f.close;}fs.writeFileSync(paths.file(file),before);}
    });
    await check('canonical frame rejects identity, shape and original input drift',async()=>{
        const f=await setup('frame-matrix');await f.worker.stopSelectedVite('a'.repeat(64));await f.close;
        const changes=[value=>value.extra=true,value=>value.root+='-foreign',value=>value.nonce='f'.repeat(32),value=>value.startRequestId=randomUUID(),
            value=>value.build.buildRunId=f.d.runId,value=>value.artifact.sha256='f'.repeat(64),value=>value.expectedData.target.database='other',
            value=>value.targetObservation.correlation.runId=randomUUID(),value=>value.targetObservation.evidence.sha256='f'.repeat(64),
            value=>value.fullInputs['src/platform/core/constants.ts']='f'.repeat(64),value=>delete value.fullInputs['src/platform/core/constants.ts'],
            value=>value.fullInputs['src/platform/unknown-fixture.ts']='f'.repeat(64),value=>value.fullInputs['secrets/forbidden.json']='f'.repeat(64)];
        const original=fs.readFileSync(paths.file(f.d.framePath));try{
            for(const change of changes){const value=structuredClone(f.frame);change(value);fs.writeFileSync(paths.file(f.d.framePath),JSON.stringify(value)+'\n');
                assert.throws(()=>readSelectedViteFrame(paths,{...f.d,frameSha256:paths.digest(f.d.framePath)}));}
        }finally{fs.writeFileSync(paths.file(f.d.framePath),original);}
        assert.equal(readSelectedViteFrame(paths,f.d).root,paths.root);
    });
    const ownerRecords=[],ownerTrace=[],ownerAllocations=[];
    await check('actual foreground owner with Node Java-protocol child and three native Vite children',async()=>{
        const registry=JSON.parse(originalRegistry.toString('utf8')),reservations=[];
        let owner=null;try{
        for(const key of ['empty_template.dba','empty_template.auth','empty_template.app']){const reservation=await reserveFixturePort(new Set(reservations.map(value=>value.port)));reservations.push(reservation);ownerAllocations.push(reservation.allocation);registry.applications[key].targets.dev.entryPointId=reservation.port;}
        registry.schemas.empty_template.targets.dev.authOrigin='http://localhost:'+(registry.applications['empty_template.auth'].targets.dev.entryPointId+1);
        fs.writeFileSync(paths.file('common-resources/typeser-demo-apps.json'),JSON.stringify(registry,null,2)+'\n');
        let selected;const workers=[];
        class Probe{
            constructor(job,mode){this.job=job;this.mode=mode;}
            async start(){this.mode.beforeSpawn();}
            async checkTarget(){return {};}
            targetObservation(){return {};}
            cancelDiagnosticInput(){}
            originalClose(){return Promise.resolve({code:0,signal:null});}
            settleSelectedWrites(){return Promise.resolve();}
            selectedWritesSettled(){return true;}
            snapshot(){return {label:'target-probe',syntheticProbeAdapter:true};}
        }
        function Adapter(p,r,job,mode){
            if(job.protocol==='diagnostic')return new Probe(job,mode);
            if(job.protocol==='stdin2'){
                const body=`function main(){let buffer='',state,stopping=false;const out=(x,callback)=>process.stdout.write('TYPESER_CONTROL '+JSON.stringify(x)+'\\n',callback);function input(chunk){buffer+=chunk;let end;while((end=buffer.indexOf('\\n'))>=0){const fields=buffer.slice(0,end).split('\\t');buffer=buffer.slice(end+1);if(fields[0]==='START2'){state={version:2,root:process.cwd(),runId:fields[1],nonce:fields[5]};out({...state,event:'inputs_consumed2',requestId:${JSON.stringify(job.selected.startRequestId)},startRequestId:${JSON.stringify(job.selected.startRequestId)},frameSha256:fields[4]});out({...state,event:'ready2',requestId:${JSON.stringify(job.selected.startRequestId)},startRequestId:${JSON.stringify(job.selected.startRequestId)},pid:process.pid,quickStartReady:false});}else if(fields[0]==='STOP2'){stopping=true;out({...state,event:'stop_result2',requestId:fields[2],complete:false,journalComplete:true,poolComponent:'closed',contextCloseReturned:true,phase:'awaiting_process_exit'},()=>{process.stdin.off('data',input);process.stdin.destroy();});}}}process.stdin.setEncoding('utf8');process.stdin.on('data',input);process.stdin.on('end',()=>{if(!stopping)process.exitCode=1;});}main();`;
                job={...job,executable:process.execPath,args:['-e',body]};
            }
            const worker=new OwnedProcess(p,r,job,mode),start=worker.start.bind(worker);
            worker.start=async(...args)=>{await start(...args);const original=worker.child;ownerTrace.push('spawn:'+job.label);
                original.once('close',(code,signal)=>{ownerTrace.push('close:'+job.label);ownerRecords.push({label:job.label,pid:original.pid,code,signal,snapshot:worker.snapshot()});});};
            for(const method of ['stopSelected','stopSelectedVite']){const original=worker[method].bind(worker);worker[method]=(...args)=>{ownerTrace.push('stop:'+job.label);return original(...args);};}
            workers.push(worker);return worker;
        }
        const Type=declarations(paths,'src/tooling/selected-launch.ts',['ForegroundSelectedRun'],{createServer,existsSync:fs.existsSync,readFileSync:fs.readFileSync,
            randomUUID,randomBytes,Promise,Set,Error,JSON,Object,OwnedProcess:Adapter,selectedSource,readRegistry,resolveApplication,readSelectedViteFrame,readLocalDevSettingsSnapshot}).ForegroundSelectedRun;
        owner=new Type(paths);await owner.acquire();
        const d=descriptor(paths,owner.runId);syntheticStartFrame(paths,d,randomUUID());const {application,port,...javaDescriptor}=d;selected=javaDescriptor;
            await owner.add({label:'target-probe',protocol:'diagnostic',executable:process.execPath,args:[],cwd:paths.root,env:{},diagnostic:{}});
            await owner.startJava({label:'java',protocol:'stdin2',selected,executable:process.execPath,args:[],cwd:paths.root,env:{SystemRoot:process.env.SystemRoot}},()=>{readSelectedViteFrame(paths,selected);});
            for(const reservation of reservations)await reservation.release();
            await owner.startViteApplications({nodeExecutable:process.execPath,env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,PATH:path.dirname(process.execPath)}},()=>{readSelectedViteFrame(paths,selected);});
            assert.deepEqual(workers.filter(worker=>worker.job.protocol==='ipc2').map(worker=>worker.job.selectedVite.application),['empty_template.app','empty_template.auth','empty_template.dba']);
            const response=await fetch('http://127.0.0.1:'+registry.applications['empty_template.dba'].targets.dev.entryPointId+'/protocol-fixture.ts');assert.equal(response.status,200);assert.match(await response.text(),/native-original/);
            const stop=owner.stop();assert.equal(stop,owner.stop());const result=await stop;assert.equal(result.complete,true);assert.equal(result.quickStartReady,false);await owner.finish();
            assert.deepEqual(ownerTrace.filter(value=>value.startsWith('stop:')),['stop:java','stop:vite-empty_template.dba','stop:vite-empty_template.auth','stop:vite-empty_template.app']);
            assert.ok(ownerTrace.indexOf('close:java')<ownerTrace.indexOf('stop:vite-empty_template.dba'));assert.equal(ownerRecords.length,4);assert.ok(ownerRecords.every(value=>value.code===0&&value.signal===null));
            assert.equal(fs.existsSync(paths.file('.local/launcher/active.json')),false);
        }finally{await Promise.all(reservations.map(value=>value.release()));if(owner){await owner.stop();await owner.finish();}}
    });
    assert.deepEqual(checks,expectedPhysicalChecks());assert.equal(records.length,19);
    assert.equal(ownerAllocations.length,3);assert.ok(ownerAllocations.every(value=>value.nativeClose?.closed===true&&value.nativeClose.listening===false));
    paths.writeNew('.local/physical-result.json',{status:'PASS',node:process.version,platform:process.platform,checks,records,ownerRecords,ownerTrace,ownerAllocations,boundary:'Actual foreground owner with synthetic probe adapter; original Node Java-protocol and actual native Vite children; synthetic settings/artifact/target observation; no Java or database'});
    console.log(JSON.stringify({status:'PASS',physicalChecks:checks.length,report:'.local/physical-result.json'}));
}

async function main(){
    if(process.argv[2]==='--physical'){assert.equal(process.argv.length,4);return physicalChecks(process.argv[3]);}
    assert.equal(process.argv.length,2,'Autonomous check accepts no live target');
    const source=new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));assert.equal(source.root,fs.realpathSync(process.cwd()));
    const base='.local/verification/selected-vite-launch-'+randomUUID();source.mkdir(base);const checks=[];
    async function check(name,body){await bounded(body(),15000);checks.push(name);}
    await codecChecks(source,check);await ownerChecks(source,base,check);
    const fixture=await physicalViteFixture('selected-vite-launch-native');
    const args=[fixture.paths.file('src/test/launcher/check-selected-vite-launch.mjs'),'--physical',fixture.paths.root];
    const out=fs.openSync(source.file(base+'/native.stdout.log'),'wx'),err=fs.openSync(source.file(base+'/native.stderr.log'),'wx');
    const child=spawn(process.execPath,args,{cwd:fixture.paths.root,env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,PATH:path.dirname(process.execPath),NODE_ENV:'development'},windowsHide:true,stdio:['ignore','pipe','pipe']});
    child.stdout.on('data',data=>{fs.writeSync(out,data);process.stdout.write(data);});child.stderr.on('data',data=>{fs.writeSync(err,data);process.stderr.write(data);});
    const close=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}));});fs.closeSync(out);fs.closeSync(err);
    const physical=fs.existsSync(fixture.paths.file('.local/physical-result.json'))?JSON.parse(fs.readFileSync(fixture.paths.file('.local/physical-result.json'),'utf8')):null;
    const complete=close.code===0&&close.signal===null&&physical?.status==='PASS'&&JSON.stringify(physical.checks)===JSON.stringify(expectedPhysicalChecks())&&physical.records?.length===19&&physical.ownerRecords?.length===4;
    source.writeNew(base+'/result.json',{status:complete?'PASS':'INCOMPLETE',checks,codecOwnerChecks:checks.length,physicalRoot:fixture.paths.root,originalChild:{pid:child.pid,command:{executable:process.execPath,args,cwd:fixture.paths.root},...close},
        physicalResult:physical,
        boundary:'No Java, PostgreSQL, OS process discovery, existing host or public setup activation'});
    assert.equal(close.code,0,'native fixture failed; original logs retained');assert.equal(close.signal,null);
    assert.ok(physical,'original child exit alone does not prove that the checks finished');
    assert.equal(physical.status,'PASS');assert.deepEqual(physical.checks,expectedPhysicalChecks());assert.equal(physical.records.length,19);assert.equal(physical.ownerRecords.length,4);
    console.log(JSON.stringify({status:'PASS',codecOwnerChecks:checks.length,evidence:base+'/result.json'}));
}
await main().catch(error=>{console.error(error);process.exitCode=1;});
