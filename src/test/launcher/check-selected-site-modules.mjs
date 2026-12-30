// Run with node --experimental-vm-modules src/test/launcher/check-selected-site-modules.mjs
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {configurationVersionQuery$} from '../../platform/auth/configuration-version.ts';
import {randomUUID} from 'node:crypto';
import * as fs from 'node:fs';
import {parse} from '@babel/parser';
import {build} from 'vite';
import {SelectedVitePolicy} from '../../tooling/selected-vite-policy.ts';
import {platformAliases} from '../../tooling/vite-config.ts';
import {physicalViteFixture,selectedViteServer} from './check-selected-vite-css.mjs';

async function checkLaunchers(paths) {
    for(const protectedMain of [false,true]){
        const result=await build({
            root:paths.root,configFile:false,envDir:false,publicDir:false,logLevel:'error',
            resolve:{alias:platformAliases(paths.root,protectedMain)},
            define:{__IS_DEV__:0,__DEV_TOKEN__:'""','import.meta.env.TYPESER_PROTECTED_MAIN':protectedMain},
            build:{write:false,modulePreload:false,minify:false,target:'esnext',
                rolldownOptions:{input:paths.file('solutions.demo/demo_typeser/app/launcher.tsx'),
                    preserveEntrySignatures:'strict',output:{format:'es',codeSplitting:false}}},
        });
        const chunks=result.output.filter(o=>o.type==='chunk');
        assert.equal(chunks.length,1);
        const [chunk]=chunks,modules=Object.keys(chunk.modules).map(id=>id.replaceAll('\\','/'));
        assert.ok(chunk.exports.includes('launchApp'));
        assert.ok(modules.some(id=>id.endsWith('/auth/pre-auth.tsx')));
        assert.equal(modules.some(id=>id.endsWith('/auth/protected-main.ts')),protectedMain);
        assert.equal(chunk.code.split('/-main.mjs?uid=').length,protectedMain?2:1);
    }
}

async function checkProtectedStart(paths){
    const source=fs.readFileSync(paths.file('src/platform/auth/protected-main.ts'),'utf8');
    for(const [ok,enabled,reject] of [[false,true,false],[true,false,false],[true,true,false],[true,true,true]]){
        const links=[{rel:'typeser-stylesheet'},{rel:'icon'}],requests=[],failures=[];
        const context=vm.createContext({document:{getElementsByTagName:name=>{assert.equal(name,'link');return links;}}});
        const init={ok,jsUid:'fixture',configuration_version:{enforced:true,ready:true,pg_version:'3',deploy_version:'7'}};
        const auth=new vm.SyntheticModule(['initResponse$','configurationLoadFailed$'],function(){
            this.setExport('initResponse$',init);
            this.setExport('configurationLoadFailed$',error=>failures.push(error.message));
        },{context});
        const version=new vm.SyntheticModule(['configurationVersionQuery$'],function(){
            this.setExport('configurationVersionQuery$',configurationVersionQuery$);
        },{context});
        const loader=new vm.SourceTextModule(source,{
            context,initializeImportMeta:meta=>{meta.env={TYPESER_PROTECTED_MAIN:enabled};},
            importModuleDynamically:async url=>{
                requests.push(url);
                if(reject)throw new Error('load failed');
                const main=new vm.SyntheticModule([],()=>{},{context});
                await main.link(()=>assert.fail());
                await main.evaluate();
                return main;
            },
        });
        await loader.link(id=>{
            if(id==='./pre-auth')return auth;
            assert.equal(id,'./configuration-version');
            return version;
        });
        await loader.evaluate();
        await new Promise(resolve=>setImmediate(resolve));
        assert.deepEqual(requests,ok&&enabled?['/-main.mjs?uid=fixture&pg_version=3&deploy_version=7']:[]);
        assert.deepEqual(links.map(item=>item.rel),[ok&&enabled?'stylesheet':'typeser-stylesheet','icon']);
        assert.deepEqual(failures,reject?['load failed']:[]);
    }
}

async function checkDocuments(paths) {
    const root='solutions.demo/demo_typeser/',md=paths.file(root+'md.tsx'),original=fs.readFileSync(md);
    const report='reports/skd_ledger_report.skd.json',template='templates/sku_stock.tsdoc.json';
    paths.mkdir(root+'reports');
    fs.copyFileSync(paths.file('src/test/skd/fixture-app/'+report),paths.file(root+report),fs.constants.COPYFILE_EXCL);
    fs.appendFileSync(md,'\nimport ledgerReport from "./'+report+'?raw";\nexport {ledgerReport};\n');
    const run=await selectedViteServer(paths,'demo_typeser.dba');
    try{
        const base='http://127.0.0.1:'+run.port;
        const url=file=>base+'/@fs/'+paths.file(root+file).replaceAll('\\','/')+'?import&raw';
        // Resolve through the model first, exactly as Vite does during application startup.
        const model=await fetch(base+'/@fs/'+md.replaceAll('\\','/'));
        const source=await model.text();
        assert.equal(model.status,200,source.slice(0,160));
        for(const file of [report,template])assert.ok(source.includes(new URL(url(file)).pathname+'?import&raw'),file+' missing from transformed model');
        async function document(file){
            const response=await fetch(url(file)),code=await response.text();
            assert.equal(response.status,200,code.slice(0,160));
            const statement=parse(code,{sourceType:'module'}).program.body.find(s=>s.type==='ExportDefaultDeclaration');
            assert.equal(statement?.declaration.type,'StringLiteral');
            assert.equal(statement.declaration.value,fs.readFileSync(paths.file(root+file),'utf8'));
            const tag=response.headers.get('etag');
            assert.ok(tag);
            return {'If-None-Match':tag};
        }
        await document(template);
        const headers=await document(report);
        assert.equal((await fetch(url(report),{headers})).status,304);
        fs.writeFileSync(md,original);
        assert.equal((await fetch(url(report),{headers})).status,503);
        assert.throws(()=>run.policy.assertServing(),/selected_vite_document_undeclared/);
        assert.equal((await fetch(base+'/')).status,503);
    }finally{
        await run.server.close();
        fs.writeFileSync(md,original);
    }
}

function checkRestrictions(paths) {
    const root='solutions.demo/demo_typeser',fullInputs=paths.inputs();
    const file=name=>paths.file(root+'/'+name);
    const template=file('templates/sku_stock.tsdoc.json'),warehouse=file('warehouse/main.tsx');
    function policy(site){
        return new SelectedVitePolicy({root:paths.root,application:'demo_typeser.'+site,fullInputs,
            authoringRoots:[root],cacheDirectory:'.local/test-'+randomUUID()});
    }
    function refuse(site,expected,run){
        const selected=policy(site);
        assert.throws(()=>run(selected),expected);
        assert.throws(()=>selected.assertServing(),expected);
    }
    function change(name,transform,run){
        const bytes=fs.readFileSync(name);
        try{
            const replacement=transform(bytes.toString('utf8'));
            assert.notEqual(replacement,bytes.toString('utf8'));
            fs.writeFileSync(name,replacement);
            run();
        }finally{fs.writeFileSync(name,bytes);}
    }
    const asset=/selected_vite_source_asset_unsupported/;
    const raw=template+'?raw';
    policy('warehouse').assertServedFile(raw);
    refuse('warehouse',/selected_vite_document_undeclared/,p=>
        p.assertServedFile(file('templates/demo_stock_document$minimum.tsdoc.json')+'?raw'));
    refuse('warehouse',/selected_vite_document_owner/,p=>p.resolveInput(raw,warehouse));
    refuse('auth',asset,p=>p.assertServedFile(raw));
    const report='reports/skd_ledger_report.skd.json';
    refuse('warehouse',asset,p=>change(file('sites/warehouse$/md.tsx'),
        source=>source+'\nimport leakedReport from "../../'+report+'?raw";\n',()=>p.assertServedFile(file(report)+'?raw')));
    refuse('dba',asset,p=>p.assertServedFile(template));
    refuse('dba',asset,p=>p.assertServedFile(raw+'&raw'));
    refuse('app',asset,p=>p.assertServedFile(file('md-styles.module.css')+'?raw'));
    refuse('app',asset,p=>p.assertServedFile(file('shared-ui/feature-excerpts.json')));
    refuse('warehouse',/selected_vite_immutable_changed/,p=>change(warehouse,
        source=>source.replace('warehouse$/md','app$/md'),()=>p.assertServedFile(raw)));
    refuse('dba',/selected_vite_document_invalid/,p=>change(template,()=>'{}',()=>p.assertServedFile(raw)));
    refuse('app',/selected_vite_source_scope/,p=>p.assertServedFile(paths.file('package.json')));
    const list=paths.file('src/platform/query/list-options.ts'),code=fs.readFileSync(list,'utf8');
    const target='"./list-options-form"',dynamic=/selected_vite_dynamic_import_unsupported/;
    const index=code.lastIndexOf(target);
    assert.ok(index>0);
    for(const replacement of ['computed','"./other"'])
        refuse('dba',dynamic,p=>p.validateModule(code.slice(0,index)+replacement+code.slice(index+target.length),list));
    refuse('dba',dynamic,p=>p.validateModule(code,warehouse));
    refuse('dba',dynamic,p=>p.load(paths.file('src/platform/auth/protected-main.ts')));
    const sdk='@modelcontextprotocol/ext-apps/app-with-deps';
    refuse('app',/selected_vite_bare_unsupported/,p=>p.resolveInput(sdk,warehouse));
    refuse('integration',/selected_vite_dependency_unsupported/,p=>p.assertServedFile(
        paths.file('node_modules/@modelcontextprotocol/ext-apps/dist/src/app-with-deps.js')));
    refuse('app',/selected_vite_bare_unsupported/,p=>p.resolveInput('qrcode/lib/core/qrcode.js',warehouse));
}

async function main(){
    const {paths}=await physicalViteFixture('selected-site-modules');
    await checkProtectedStart(paths);
    await checkLaunchers(paths);
    await checkDocuments(paths);
    checkRestrictions(paths);
    console.log('PASS: launcher isolation, declared templates and reports, cached HTTP denials, deferred modules and integration scope');
}
await main();
