// Serve one selected application through Vite and handle lifecycle messages from its launcher.
import {createServer} from '../../node_modules/vite/dist/node/index.js';
import type {InlineConfig,Plugin,ViteDevServer} from '../../node_modules/vite/dist/node/index.js';
import {fileURLToPath} from 'node:url';
import * as path from 'node:path';
import {LauncherPaths} from './launcher-paths.ts';
import {selectedSource} from './app-catalog.ts';
import {resolveApplication} from './app-registry.ts';
import {readLocalDevSettingsSnapshot} from './local-settings.ts';
import {readSelectedViteFrame} from './selected-launch.ts';
import type {SelectedViteStartFrame} from './selected-launch.ts';
import type {SelectedViteDescriptor} from './launcher-process.ts';
import {SelectedVitePolicy} from './selected-vite-policy.ts';
import {createTypeSerViteConfig} from './vite-config.ts';

/** One private IPC invocation. The optional engine parameter is a native test decorator. */
export async function selectedViteWorker(create:typeof createServer=createServer):Promise<void>{
    if(!process.send||!process.connected||process.argv.length!==2||process.env.NODE_ENV!=='development')throw new Error('private_selected_vite_invocation_required');
    const paths=new LauncherPaths(fileURLToPath(new URL('../../',import.meta.url)));
    paths.dependencyPaths();
    let descriptor:SelectedViteDescriptor|null=null,capability:string|null=null,frame:SelectedViteStartFrame|null=null;
    let policy:SelectedVitePolicy|null=null,ownedServer:ViteDevServer|null=null,returnedServer:ViteDevServer|null=null;
    let started=false,createAttempted=false,stopIntent=false,stopRequestId:string|null=null,refused=false,cancelledBeforeInput=false;
    let failure:'startup_refused'|'input_refused'|'owner_channel_failed'|'invalid_control'|'close_failed'|'owner_disconnected'|null=null;
    let startup:Promise<void>|null=null,closing:Promise<void>|null=null;
    const operations=new Set<Promise<unknown>>(),writes=new Set<Promise<void>>(),finished=Promise.withResolvers<void>();
    function fields(value:unknown,names:string[]):Record<string,unknown>{
        if(!value||typeof value!=='object'||Array.isArray(value)||Buffer.byteLength(JSON.stringify(value))>8192
            ||Object.keys(value).length!==names.length||Object.keys(value).some(name=>!names.includes(name)))throw new Error('selected_vite_control_shape');
        return value as Record<string,unknown>;
    }
    function emit(extra:Record<string,unknown>):Promise<void>{
        const pending=new Promise<void>((resolve,reject)=>{
            try{
                if(!descriptor||!process.connected||!process.send)throw new Error();
                process.send({version:2,root:descriptor.root,runId:descriptor.runId,application:descriptor.application,
                    startRequestId:descriptor.startRequestId,frameSha256:descriptor.frameSha256,nonce:descriptor.nonce,...extra},error=>error?reject(new Error('selected_vite_output_failed')):resolve());
            }catch{reject(new Error('selected_vite_output_failed'));}
        });
        writes.add(pending);void pending.then(()=>writes.delete(pending),()=>writes.delete(pending));return pending;
    }
    function fail(code:NonNullable<typeof failure>):void{
        failure??=code;process.exitCode=1;stopIntent=true;policy?.closeAdmission();
        if(descriptor&&!refused&&process.connected&&['startup_refused','input_refused','owner_channel_failed','invalid_control'].includes(failure)){
            refused=true;void emit({event:'refused2',requestId:descriptor.startRequestId,code:failure,quickStartReady:false}).catch(()=>{failure??='owner_channel_failed';});
        }
        void close();
    }
    function assertPrivateInputs():string{
        if(failure)throw new Error('selected_vite_inputs_refused');
        try{
            if(!descriptor||!frame)throw new Error();
            const settings=readLocalDevSettingsSnapshot(paths.root);
            if(settings.sha256!==frame.expectedData.settingsSha256||paths.digest(descriptor.framePath)!==descriptor.frameSha256
                ||paths.digest(frame.build.receiptPath)!==frame.build.receiptSha256||paths.digest(frame.artifact.path)!==frame.artifact.sha256
                ||paths.digest(frame.targetObservation.evidence.path)!==frame.targetObservation.evidence.sha256)throw new Error();
            return settings.values.TYPESER_DEPLOY_TOKEN;
        }catch{fail('input_refused');throw new Error('selected_vite_inputs_refused');}
    }
    function tracked<T>(pending:Promise<T>):Promise<T>{
        operations.add(pending);void pending.then(()=>operations.delete(pending),()=>operations.delete(pending));return pending;
    }
    function ownershipPlugin():Plugin{
        return {name:'typeser-selected-vite-owner',enforce:'pre',configureServer:{order:'pre',handler:server=>{
            if(ownedServer!==null)throw new Error('selected_vite_duplicate_server');ownedServer=server;
            const client=server.environments.client,original=client.transformRequest.bind(client);
            client.transformRequest=(...args)=>tracked(original(...args));
            server.middlewares.use((req,res,next)=>{
                const settled=Promise.withResolvers<void>();operations.add(settled.promise);let done=false;
                const finish=()=>{if(done)return;done=true;res.off('finish',finish);res.off('close',finish);operations.delete(settled.promise);settled.resolve();};
                res.once('finish',finish);res.once('close',finish);
                if(stopIntent){res.statusCode=503;res.end('Selected admission closed');return;}
                next();
            });
            const changed=()=>{try{policy!.assertCurrent();}catch{fail('input_refused');}};
            server.watcher.add([paths.file(descriptor!.framePath),paths.file(frame!.build.receiptPath),paths.file(frame!.artifact.path),
                paths.file(frame!.targetObservation.evidence.path),paths.file('secrets/dev-secrets.json'),
                ...Object.keys(frame!.fullInputs).map(file=>paths.file(file))]);
            server.watcher.on('change',changed);server.watcher.on('add',changed);server.watcher.on('unlink',changed);
        }}};
    }
    function close():Promise<void>{
        if(closing)return closing;stopIntent=true;policy?.closeAdmission();
        closing=Promise.resolve().then(async()=>{
            if(startup)await Promise.allSettled([startup]);
            let admissionDrained=false,serverClosed=false;
            try{
                while(operations.size)await Promise.allSettled([...operations]);admissionDrained=true;
                const server=returnedServer??ownedServer;
                if(server){await server.close();serverClosed=true;}
                else serverClosed=!createAttempted;
                while(operations.size)await Promise.allSettled([...operations]);
                if(!serverClosed)failure??='close_failed';
            }catch{failure??='close_failed';}
            if(failure)process.exitCode=1;
            if(descriptor&&process.connected){
                try{await emit({event:cancelledBeforeInput?'cancel_result2':'stop_result2',requestId:stopRequestId,complete:false,serverClosed,admissionDrained,
                    ...(cancelledBeforeInput?{inputsRead:false}:{}),phase:failure||stopRequestId===null?'incomplete':'awaiting_process_exit',
                    code:failure??(cancelledBeforeInput?'cancelled_before_input':stopRequestId===null?'owner_disconnected':'closed'),quickStartReady:false});}
                catch{failure??='owner_channel_failed';process.exitCode=1;}
            }
            if(writes.size)await Promise.allSettled([...writes]);
            process.off('message',message);process.off('disconnect',disconnect);process.off('error',channelError);
            if(process.connected&&process.disconnect)process.disconnect();finished.resolve();
        });
        void closing.catch(()=>{process.exitCode=1;finished.reject(new Error('selected_vite_close_failed'));});return closing;
    }
    async function start():Promise<void>{
        try{
            frame=readSelectedViteFrame(paths,descriptor!);
            const registry=selectedSource(paths,frame.startRequest.run.scope.configurations).registry,app=resolveApplication(registry,'dev',descriptor!.application);
            if(!frame.startRequest.run.scope.applications.includes(descriptor!.application)||!app.app.authoring.start||!app.app.actions.includes('start')
                ||!app.target.profiles.includes('dev')||app.target.entryPointId!==descriptor!.port||process.cwd()!==paths.file(app.app.sourcePath))throw new Error('selected_vite_application_refused');
            const token=assertPrivateInputs();if(stopIntent)return;
            await emit({event:'inputs_consumed2',requestId:descriptor!.startRequestId});if(stopIntent)return;
            policy=new SelectedVitePolicy({root:paths.root,application:descriptor!.application,fullInputs:frame.fullInputs,
                authoringRoots:frame.startRequest.run.scope.configurations.map(name=>registry.schemas[name].sourcePath),
                cacheDirectory:'.local/launcher/runs/'+descriptor!.runId+'/vite-cache/'+descriptor!.application,onRefusal:()=>fail('input_refused')});
            const current=policy.assertCurrent.bind(policy);policy.assertCurrent=()=>{assertPrivateInputs();current();};
            const serving=policy.assertServing.bind(policy);policy.assertServing=()=>{
                if(failure)throw new Error('selected_vite_inputs_refused');
                // Normal Stop closes new admission; already accepted transforms still drain.
                serving();
            };
            const config=await createTypeSerViteConfig({projectRoot:paths.root,mode:'development',environment:'dev',application:descriptor!.application,selected:{policy,deployToken:token}});
            if(stopIntent)return;
            const inline:InlineConfig={...config,configFile:false,plugins:[ownershipPlugin(),...(config.plugins??[])]};
            createAttempted=true;const server=await create(inline);returnedServer=server;
            if(!ownedServer||server.httpServer!==ownedServer.httpServer||server.middlewares!==ownedServer.middlewares||server.environments.client!==ownedServer.environments.client)throw new Error('selected_vite_server_mismatch');
            policy.assertCurrent();if(stopIntent)return;
            await server.listen();policy.assertCurrent();if(stopIntent)return;
            policy.finishStartup(server);assertPrivateInputs();
            const address=server.httpServer?.address();
            if(!server.httpServer?.listening||!address||typeof address==='string'||address.address!=='127.0.0.1'||address.port!==descriptor!.port)throw new Error('selected_vite_listen_refused');
            if(stopIntent)return;
            await emit({event:'ready2',requestId:descriptor!.startRequestId,pid:process.pid,port:descriptor!.port,quickStartReady:false});
        }catch{fail(failure??'startup_refused');}
    }
    function message(value:unknown):void{
        try{
            if(!started){
                const cancel=!!value&&typeof value==='object'&&(value as Record<string,unknown>).command==='cancel2';
                const x=fields(value,['command','version','root','runId','startRequestId','framePath','frameSha256','nonce','application','port','capability',...(cancel?['requestId']:[])]);
                if(!['start2','cancel2'].includes(String(x.command))||x.version!==2||typeof x.capability!=='string'||! /^[a-f0-9]{64}$/.test(x.capability)
                    ||typeof x.root!=='string'||typeof x.runId!=='string'||typeof x.startRequestId!=='string'||typeof x.framePath!=='string'
                    ||typeof x.frameSha256!=='string'||typeof x.nonce!=='string'||typeof x.application!=='string'||typeof x.port!=='number')throw new Error();
                const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
                if(x.root!==paths.root||!uuid.test(x.runId)||!uuid.test(x.startRequestId)||! /^[a-f0-9]{64}$/.test(x.frameSha256)
                    ||! /^[a-f0-9]{32}$/.test(x.nonce)||! /^[a-z][a-z0-9_-]*\.[a-z][a-z0-9_-]*$/.test(x.application)
                    ||!Number.isInteger(x.port)||x.port<1024||x.port>65530||x.port%10!==0
                    ||x.framePath!=='.local/launcher/runs/'+x.runId+'/selected-start-'+x.startRequestId+'.json'
                    ||cancel&&(typeof x.requestId!=='string'||!uuid.test(x.requestId)))throw new Error();
                descriptor={root:x.root,runId:x.runId,startRequestId:x.startRequestId,framePath:x.framePath,frameSha256:x.frameSha256,nonce:x.nonce,application:x.application,port:x.port};
                capability=x.capability;started=true;
                if(cancel){cancelledBeforeInput=true;stopRequestId=x.requestId as string;void close();return;}
                startup=Promise.resolve().then(start);void startup.then(()=>{if(stopIntent)void close();},()=>fail('startup_refused'));return;
            }
            const x=fields(value,['command','version','root','runId','application','startRequestId','frameSha256','nonce','capability','requestId']);
            if(x.command!=='stop2'||x.version!==2||!descriptor||x.root!==descriptor.root||x.runId!==descriptor.runId||x.application!==descriptor.application
                ||x.startRequestId!==descriptor.startRequestId||x.frameSha256!==descriptor.frameSha256||x.nonce!==descriptor.nonce||x.capability!==capability
                ||stopRequestId!==null||typeof x.requestId!=='string'||! /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x.requestId))throw new Error();
            stopRequestId=x.requestId;void close();
        }catch{fail('invalid_control');}
    }
    function disconnect():void{fail('owner_disconnected');}
    function channelError():void{fail('owner_channel_failed');}
    process.on('message',message);process.once('disconnect',disconnect);process.on('error',channelError);
    await finished.promise;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))
    await selectedViteWorker().catch(()=>{process.exitCode=1;if(process.connected&&process.disconnect)process.disconnect();});
