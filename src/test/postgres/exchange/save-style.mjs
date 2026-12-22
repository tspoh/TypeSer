import assert from 'node:assert/strict';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs';
import {md,original,change} from './generation.mjs';
import {materialize} from './materialize.mjs';
import {controlModel} from './locks/controls.mjs';
import {modelDirectory,pair} from './lab.mjs';

function internal(source) {
    const paths={'typeser':'metadata/metadata','typeser/ref':'runtime/impl-ref','typeser/types':'types/types',
        'typeser/tree-wrappers':'metadata/tree-wrappers','typeser/ui':'ui/contracts/types-ui'};
    return source.replace(/from "(typeser[^"]*)"/g,(_,name)=>{
        assert(paths[name],name);
        return 'from "src/platform/'+paths[name]+'"';
    });
}

// Compile all saved modules together against the checkout and its public exports.
function checkTypes(samples) {
    const root=process.cwd(),dir=mkdtempSync(path.resolve('.local','check-exchange-source-'));
    const files=[];
    function put(name,value) {
        const file=path.join(dir,name);
        writeFileSync(file,value,{flag:'wx'});
        files.push(file);
    }
    try {
        samples.forEach((text,i)=>put('model-'+i+'.tsx',text));
        put('tsconfig.json',JSON.stringify({extends:path.join(root,'tsconfig.json'),
            compilerOptions:{noEmit:true,rootDir:root,types:['node','react','vite/client']},include:[],exclude:[],
            files:[...files,path.join(root,'src/env.d.ts'),path.join(root,'src/platform/globals.d.ts')]}));
        const run=spawnSync(process.execPath,[path.join(root,'node_modules/typescript/bin/tsc'),'-p',dir],
            {windowsHide:true,encoding:'utf8'});
        if(run.error)throw run.error;
        assert.equal(run.status,0,run.stdout+run.stderr);
    } finally {
        for(const file of files)unlinkSync(file);
        rmdirSync(dir);
    }
}
const load=(source,extra={})=>materialize(modelDirectory,{files:new Map([[md,source]]),...extra});
async function twice(start,edit,pkg,plan) {
    const files=await start.generate(false,edit);
    const once=await materialize(modelDirectory,{files});
    const second=await once.generate();
    const twice=await materialize(modelDirectory,{files:second});
    const result=second.get(md);
    assert.equal(result,files.get(md));
    assert.equal(result.match(/import type \{[^\n]*\bExchangePlanBinding\$/g)?.length,1);
    assert.equal(result.includes('from "src/platform/'),!pkg);
    assert.equal(result.includes('from "typeser'),pkg);
    assert.equal(once.model[plan].code$,twice.model[plan].code$);
    assert.deepEqual(once.payload().exchange_plan_bindings,twice.payload().exchange_plan_bindings);
    const site=await twice.generate(true);
    const entry=[...site.keys()].find(f=>f.endsWith('/app$/md.tsx'));
    assert(entry);
    assert(!/exchange_plan_binding_\$|ExchangePlanBinding\$|auto_record\$:/.test(site.get(entry)));
    return {source:result,model:twice};
}

export async function saveModels() {
    const samples=[];
    const plain=(await (await controlModel(false)).generate()).get(md);
    const legacy=(await (await load(internal(original),{release:true})).generate()).get(md);
    assert(legacy.includes('import type {ExchangePlanBinding$} from "typeser"'));
    const authored='import type {Md_root as AuthorRoot} from "typeser";\n'+internal(original)+
        '\nexport function authored(t: AuthorRoot) { return t.code$ }\n';
    for(const pkg of [false,true]) {
        const initial=await load(pkg?plain:internal(plain),{newPlan:true});
        assert.deepEqual(initial.payload().exchange_plan_bindings,[]);
        const first=await twice(initial,initial.client.createPlan,pkg,'added_nodes');
        assert.equal(first.model.payload().exchange_plan_bindings[0].content[0].chngr_table_name,'test_partner$chngr');
        samples.push(first.source);
    }
    let edited;
    for(const [source,pkg] of [[internal(original),false],[original,true],[legacy,false],[authored,true]]) {
        const hook=change(source,'export class exchange_nodes extends md_exchange_plan {',
            'export class exchange_nodes extends md_exchange_plan {\n    static localHook() { return "preserved" }');
        const initial=await load(hook);
        const saved=await twice(initial,(rows,model,modes)=>{
            const editor=rows.find(r=>r.md$===model.exchange_nodes).exchange_content$;
            editor.inspect$(hook);
            editor.set$(model.manual_item,modes.allow$);
            editor.move$(model.manual_item,-1);
        },pkg,'exchange_nodes');
        assert.equal(saved.model.model.exchange_nodes.localHook(),'preserved');
        if(source===authored)assert(saved.source.includes('Md_root as AuthorRoot'));
        const content=saved.model.payload().exchange_plan_bindings[0].content;
        assert.equal(content[2].chngr_table_name,'manual_item$chngr');
        assert.equal(content[2].auto_record,'allow');
        assert.equal(content[3].chngr_table_name,'test_partner$chngr');
        samples.push(saved.source);
        if(source===legacy)edited=saved.model;
    }
    checkTypes(samples);
    return edited;
}

export async function saveAndExchange(t) {
    const model=await saveModels();
    await pair(t,(a,b)=>{
        a.node('Additional');
        const ref=a.write('manual_item',{'-2':'After saving'});
        const packet=a.export();
        assert.deepEqual(JSON.parse(packet).items.map(i=>i.type),['manual_item']);
        assert.equal(b.import(packet).applied,1);
        b.check(`EXISTS(SELECT FROM manual_item WHERE left(ref$::text,32)='${ref.slice(0,32)}' AND description$='After saving')`);
        assert.equal(a.import(b.export()).removed,1);
    },{left:{model}});
}
