import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync, copyFileSync, symlinkSync, readFileSync, existsSync} from 'node:fs';
import {createServer} from 'node:net';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import * as path from 'node:path';
import {parse} from '../../../node_modules/@babel/parser/lib/index.js';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {LauncherPaths} from '../../tooling/launcher-paths.ts';
import {assertNewCluster, preparedTarget} from '../../tooling/owned-postgres.ts';
import {assertPortsFree} from '../../tooling/quick-start.ts';

async function main() {
    const source = new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));
    const directory = source.mkdir('.local/verification/pg-guards-' + randomUUID());
    const checks = [];
    const fixture = name => {
        const root = path.join(directory,name);mkdirSync(path.join(root, 'common-resources'), {recursive: true});writeFileSync(path.join(root,'pom.xml'),'<project/>');copyFileSync(source.file('common-resources/typeser-demo-apps.json'),path.join(root,'common-resources/typeser-demo-apps.json'));
        const paths = new LauncherPaths(root);paths.mkdir('.local/postgres');paths.mkdir('src/tooling');copyFileSync(source.file('src/tooling/launcher-process.ps1'),paths.file('src/tooling/launcher-process.ps1'));
        const target={format:2,root,host:'127.0.0.1',port:15432,database:'typeser',owner:'typeser_owner',runtimeRole:'r1_runtime',dataDirectory:paths.file('.local/postgres/data'),registrySha256:paths.digest('common-resources/typeser-demo-apps.json')};
        paths.writeNew('.local/postgres/target.json',target);return {paths,target};
    };
    for (const file of ['src/tooling/owned-postgres.ts','src/tooling/quick-start-host.ts','src/tooling/launcher-first-start.ts','src/platform/configurator/quick-start-publication.ts','src/platform/configurator/publication-source-result.ts']) {
        const ast=parse(readFileSync(source.file(file),'utf8'),{sourceType:'module',plugins:['typescript']});
        assert.equal(ast.program.body.some(n=>n.type==='VariableDeclaration'||n.type==='ExportNamedDeclaration'&&n.declaration?.type==='VariableDeclaration'),false,file);
    }
    checks.push('new modules contain no module-level variables');
    const absent=fixture('absent');assertNewCluster(absent.paths,preparedTarget(absent.paths));assert.equal(existsSync(absent.target.dataDirectory),false);checks.push('absent pgdata accepted read-only');
    const empty=fixture('empty_template');empty.paths.mkdir('.local/postgres/data');assertNewCluster(empty.paths,empty.target);assert.equal(readFileSync(empty.paths.file('.local/postgres/target.json'),'utf8').includes('logicalWalPrepared'),false);checks.push('empty physical pgdata accepted');
    const dirty=fixture('dirty');dirty.paths.mkdir('.local/postgres/data');writeFileSync(path.join(dirty.target.dataDirectory,'foreign.txt'),'retain');assert.throws(()=>assertNewCluster(dirty.paths,dirty.target),/pgdata_not_empty/);assert.equal(readFileSync(path.join(dirty.target.dataDirectory,'foreign.txt'),'utf8'),'retain');checks.push('dirty pgdata rejected without mutation');
    const foreign=fixture('foreign');foreign.paths.writeNew('.local/postgres/ownership.json',{root:'foreign'});assert.throws(()=>assertNewCluster(foreign.paths,foreign.target),/cluster_ownership_exists/);checks.push('foreign/partial ownership rejected');
    const linked=fixture('linked');const elsewhere=source.mkdir('.local/verification/pg-link-' + randomUUID());symlinkSync(elsewhere,linked.target.dataDirectory,'junction');assert.throws(()=>assertNewCluster(linked.paths,linked.target),/linked_path/);checks.push('linked pgdata rejected before inspection');
    const escaping=fixture('escaping');assert.throws(()=>assertNewCluster(escaping.paths,{...escaping.target,dataDirectory:directory}),/prepared_target_invalid/);checks.push('escaping data path rejected');
    const tampered=fixture('tampered');writeFileSync(tampered.paths.file('common-resources/typeser-demo-apps.json'),'{"changed":true}');assert.throws(()=>preparedTarget(tampered.paths),/prepared_target_invalid/);checks.push('registry drift rejected');
    const wrongDb=fixture('wrong-db');writeFileSync(wrongDb.paths.file('.local/postgres/target.json'),JSON.stringify({...wrongDb.target,database:'other'}));assert.throws(()=>preparedTarget(wrongDb.paths),/prepared_target_invalid/);checks.push('descriptor database must match its registry');
    const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;
    try {await assert.rejects(assertPortsFree(absent.paths,[port]),/foreign_port_occupied/);} finally {await new Promise(resolve=>server.close(resolve));}
    assert.equal(existsSync(absent.target.dataDirectory),false);checks.push('occupied port rejected without adopting process or initializing data');
    const functionCode = (file,name) => {
        const text=readFileSync(source.file(file),'utf8');const ast=parse(text,{sourceType:'module',plugins:['typescript']});
        const declaration=ast.program.body.map(n=>n.type==='ExportNamedDeclaration'?n.declaration:n).find(n=>n?.type==='FunctionDeclaration'&&n.id.name===name);
        assert.ok(declaration);return stripTypeScriptTypes(text.slice(declaration.start,declaration.end))+`\n(${name})`;
    };
    const events=[];let listener;
    const hostProcess={argv:['node','host','fixture'],connected:true,once:(name,callback)=>{assert.equal(name,'message');listener=callback;},
        send:(message,callback)=>{events.push('ack');queueMicrotask(()=>{events.push('ack_flushed');callback();});},disconnect:()=>{events.push('disconnect');hostProcess.connected=false;}};
    class PathsFixture {constructor(root){this.root=root;} file(relative){return relative;} mkdir(relative){return relative;}}
    class CoordinatorFixture {async listen(){events.push('lease');}snapshot(){return {root:'fixture'};}save(){}assertStartup(){}fail(){}}
    const host=runInNewContext(functionCode('src/tooling/quick-start-host.ts','main'),{process:hostProcess,LauncherPaths:PathsFixture,
        preparedTarget:()=>({port:15432}),assertPortsFree:async()=>{},devPlan:()=>({ports:[]}),LauncherCoordinator:CoordinatorFixture,
        verifiedTools:()=>{events.push('verify_inventory');throw new Error('fixture boundary before build/PG');},safeFailure:()=> 'fixture_boundary',Error,Promise});
    await host();await listener({root:'fixture',capability:'a'.repeat(64)});
    assert.deepEqual(events,['lease','ack','ack_flushed','disconnect','verify_inventory']);checks.push('host acknowledgement flushed before expensive inventory and bootstrap');
    let unreferenced=false;let disconnected=false;let descriptorClosed=false;
    const child={connected:true,once(){return this;},send(){},unref(){unreferenced=true;},disconnect(){disconnected=true;this.connected=false;}};
    const command=runInNewContext(functionCode('src/tooling/quick-start.ts','managedCommand'),{
        LauncherPaths:PathsFixture,activeRun:async()=>null,verifiedTools:()=>({node:{executablePath:'own-node'}}),randomUUID:()=> 'fixture',
        openSync:()=>12,closeSync:fd=>{assert.equal(fd,12);descriptorClosed=true;},spawn:()=>child,ownedEnvironment:()=>({}),
        setTimeout:callback=>{queueMicrotask(callback);return 1;},clearTimeout:()=>{},Error,Promise});
    await assert.rejects(command('fixture','start','a'.repeat(64),true),/host_start_unconfirmed/);
    assert.equal(unreferenced,true);assert.equal(disconnected,true);assert.equal(descriptorClosed,true);checks.push('unconfirmed startup releases client handles without stopping detached owner');
    source.writeNew('.local/verification/owned-postgres-guards-' + randomUUID() + '.json',{status:'PASS',checks,database:'not_connected',fixtureRoot:directory});
    console.log(JSON.stringify({status:'PASS',checks:checks.length,database:'not_connected'}));
}
await main();
