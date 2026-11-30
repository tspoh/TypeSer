import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {LauncherPaths} from '../../tooling/launcher-paths.ts';
import {readLocalDevSettings,setupLocalDevSettings} from '../../tooling/local-settings.ts';

async function main() {
    assert.equal(process.argv.length,2,'Only synthetic settings in isolated physical checkouts');
    const source=new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));
    assert.equal(source.root,fs.realpathSync(process.cwd()));
    const directory='.local/verification/settings-setup-'+randomUUID();source.mkdir(directory);
    const checks=[],notRun=[],check=(name,value=true)=>{assert.ok(value,name);checks.push(name);};
    function fixture(name) {
        const root = source.mkdir(directory + '/' + name);
        fs.mkdirSync(path.join(root, 'common-resources'));
        for (const file of ['pom.xml', 'common-resources/typeser-demo-apps.json']) {
            fs.writeFileSync(path.join(root, file), fs.readFileSync(source.file(file)), {flag: 'wx'});
        }
        return new LauncherPaths(root);
    }
    const fresh=fixture('fresh spaces'),input={host:'localhost',port:5432,name:'typeser',user:'postgres',password:'  fixture \\" Ж password  '};
    const created=await setupLocalDevSettings(fresh.root,input),file=fresh.file('secrets/dev-secrets.json'),bytes=fs.readFileSync(file),mtime=fs.statSync(file).mtimeMs,settings=readLocalDevSettings(fresh.root);
    check('fresh settings created',created.status==='created'&&created.file===file);
    check('exact four-key contract',Object.keys(settings).sort().join(',')==='TYPESER_DATABASE_PASSWORD,TYPESER_DATABASE_URL,TYPESER_DATABASE_USER,TYPESER_DEPLOY_TOKEN');
    check('selected tuple and password preserved',settings.TYPESER_DATABASE_URL==='jdbc:postgresql://localhost:5432/typeser'&&settings.TYPESER_DATABASE_USER===input.user&&settings.TYPESER_DATABASE_PASSWORD===input.password);
    check('cryptographically generated token',/^[a-f0-9]{64}$/.test(settings.TYPESER_DEPLOY_TOKEN));
    check('staging link removed',fs.statSync(file).nlink===1&&fs.readdirSync(fresh.file('secrets')).join(',')==='dev-secrets.json');
    check('result contains neither password nor token',![input.password,settings.TYPESER_DEPLOY_TOKEN].some(secret=>JSON.stringify(created).includes(secret)));
    const reused=await setupLocalDevSettings(fresh.root);
    check('valid settings reused',reused.status==='reused');
    check('existing bytes/token/time unchanged',fs.readFileSync(file).equals(bytes)&&fs.statSync(file).mtimeMs===mtime);
    await setupLocalDevSettings(fresh.root,{...input,password:'must not replace'});
    check('existing file never overwritten by another input',fs.readFileSync(file).equals(bytes));
    const acl=fresh.file('acl-proof.txt');execFileSync(path.join(process.env.SystemRoot,'System32/icacls.exe'),[file,'/save',acl,'/q'],{windowsHide:true,stdio:'pipe'});
    const who=execFileSync(path.join(process.env.SystemRoot,'System32/whoami.exe'),['/user','/fo','csv','/nh'],{windowsHide:true}).toString('latin1').trim(),sid=/,"(S-[0-9]+(?:-[0-9]+)+)"$/.exec(who)[1];
    const lines=fs.readFileSync(acl,'utf16le').replace(/^\uFEFF/,'').split(/\r?\n/).filter(Boolean);
    check('native DACL has only current user full control',lines.length===2&&['D:P(A;;FA;;;'+sid+')','D:PAI(A;;FA;;;'+sid+')'].includes(lines[1]));
    const invalid=fixture('invalid'),initial=JSON.stringify(fs.readdirSync(invalid.root).sort());
    for(const [label,value] of [['missing',undefined],['remote',{...input,host:'remote.invalid'}],['zero-port',{...input,port:0}],['fractional-port',{...input,port:5432.1}],
        ['large-port',{...input,port:65536}],['bad-name',{...input,name:'../typeser'}],['blank-user',{...input,user:' '}],['blank-password',{...input,password:' '}],['placeholder',{...input,password:'<replace-me>'}],['extra-field',{...input,extra:'not allowed'}]]){
        await assert.rejects(setupLocalDevSettings(invalid.root,value),error=>error.message==='settings_input_invalid'&&!error.cause&&!String(error).includes(input.password));
        check('invalid '+label+' has no write',JSON.stringify(fs.readdirSync(invalid.root).sort())===initial);
    }
    for(const [label,value] of [['malformed','{"secret":"must-not-print'],['unknown-key',JSON.stringify({...settings,extra:'private fixture'})],['missing-key',JSON.stringify({TYPESER_DATABASE_PASSWORD:'private fixture'})]]){
        const paths=fixture(label);paths.mkdir('secrets');const target=paths.file('secrets/dev-secrets.json');fs.writeFileSync(target,value);
        await assert.rejects(setupLocalDevSettings(paths.root,input),error=>!String(error).includes('must-not-print')&&!String(error).includes('private fixture')&&!error.cause);
        check('invalid existing '+label+' is not replaced',fs.readFileSync(target,'utf8')===value);
    }
    const escaped=fixture('escaped'),outside=fixture('outside');fs.symlinkSync(outside.root,escaped.file('secrets'),'junction');
    await assert.rejects(setupLocalDevSettings(escaped.root,input),/linked_path/);check('linked directory does not escape',!fs.existsSync(path.join(outside.root,'dev-secrets.json')));
    const linked=fixture('linked-file');linked.mkdir('secrets');let fileLinkCreated=false;
    try{fs.symlinkSync(file,linked.file('secrets/dev-secrets.json'),'file');fileLinkCreated=true;}
    catch(error){if(error.code!=='EPERM')throw error;notRun.push({case:'direct file symlink refusal',code:'EPERM',reason:'OS denied creating the test link; no policy change or alternate link fixture'});}
    if(fileLinkCreated){await assert.rejects(setupLocalDevSettings(linked.root,input),/linked_path/);check('linked secret file refused',fs.readFileSync(file).equals(bytes));}
    const race=fixture('race');race.mkdir('secrets');let raced=false;
    const competitor=Buffer.from(JSON.stringify({...settings,TYPESER_DATABASE_PASSWORD:'competing synthetic fixture'}));
    const watcher=fs.watch(race.file('secrets'),(_event,name)=>{if(String(name).startsWith('.dev-secrets-')&&!fs.existsSync(race.file('secrets/dev-secrets.json'))){fs.writeFileSync(race.file('secrets/dev-secrets.json'),competitor,{flag:'wx'});raced=true;}});
    try{await assert.rejects(setupLocalDevSettings(race.root,input),/settings_race/);}finally{watcher.close();}
    check('causal concurrent destination never overwritten',raced&&fs.readFileSync(race.file('secrets/dev-secrets.json')).equals(competitor));
    for(const [name,tuple] of [['ipv6',{...input,host:'::1',port:5433,name:'fixture_ipv6'}],['ipv4',{...input,host:'127.0.0.1',port:5434,name:'fixture_ipv4'}]]){
        const paths=fixture(name);await setupLocalDevSettings(paths.root,tuple);const value=readLocalDevSettings(paths.root);
        check(name+' exact tuple',value.TYPESER_DATABASE_URL==='jdbc:postgresql://'+(tuple.host==='::1'?'[::1]':tuple.host)+':'+tuple.port+'/'+tuple.name);
        check(name+' has independent random token',value.TYPESER_DEPLOY_TOKEN!==settings.TYPESER_DEPLOY_TOKEN);
    }
    check('no runtime/control/DB state created',!fs.existsSync(fresh.file('.local'))&&!fs.existsSync(fresh.file('secrets/launcher-control.key')));
    const status=notRun.length?'PASS_WITH_UNAVAILABLE_FIXTURE':'PASS';
    source.writeNew(directory+'/result.json',{status,checks,notRun,inputSourceDigest:createHash('sha256').update(JSON.stringify(source.inputs())).digest('hex'),
        boundaries:['native Windows ACL','atomic exclusive same-file installation','causal concurrent writer','isolated synthetic secrets'],database:false,services:false,downloads:false,dotnet:false,powershell:false});
    console.log(JSON.stringify({status,checks:checks.length,notRun,report:source.file(directory+'/result.json')}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
