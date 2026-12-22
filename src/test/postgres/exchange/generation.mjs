import assert from 'node:assert/strict';
import {completeSourceIdentities$} from '../../../platform/configurator/source-authoring.ts';
import {readFileSync} from 'node:fs';
import {materialize} from './materialize.mjs';
import {fixture,modelDirectory,modelFiles} from './lab.mjs';

export const md=modelDirectory+'/md.tsx';
export const init=modelDirectory+'/triggers/init_exchange-on_configuration_saved.sql';
export const read=file=>readFileSync(file,'utf8').replaceAll('\r\n','\n');
export const original=read(md);
export const initSource=read(init);

export function change(source,search,replacement) {
    assert(source.includes(search),search);
    return source.replace(search,()=>replacement);
}
export const modelFrom=(source,extra=[])=>materialize(modelDirectory,{files:new Map([[md,source],...extra])});

export function attachments() {
    const extraBlob=`export class unavailable_blob extends md_blob {
        static spec_$={staticFieldValues$:()=>({code$: 0, description$: "Unavailable", sites$: [app_site.app$]})};
    }
    `;
    const raw='import {md_blob} from "typeser";\n'+change(change(original,'app_user, amount,',
        'app_user, unavailable_blob, amount,'),'export class amount extends',extraBlob+'export class amount extends');
    const withAttachment=field=>completeSourceIdentities$(new Map([[md,change(raw,field,
        field+'\n            binary$: {role: attr_scalar, type: unavailable_blob, code$: 0},')]])).get(md);
    return {
        blob:withAttachment('vat$: {role: attr_scalar, type: sys_string100, code$: 1},'),
        binaryModel:withAttachment('text$: {role: attr_scalar, type: sys_string100, code$: 5},'),
    };
}

// A filter can omit every dimension as well as the calendar period.
// Keep the physical keys, the second plan with Deny, and the slice tables.
export function filterModel(side='MAIN',periodicity=null) {
    const files=modelFiles({side});
    let source=files.get(md)??original;
    const field='org$: {role: attr_scalar, type: sys_string100, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$}';
    for (const table of ['test_rates','test_calendar']) {
        const start=source.indexOf('export class '+table+' extends');
        const end=source.indexOf('\n}',start);
        assert(start>0 && end>start);
        source=source.slice(0,start)+change(source.slice(start,end),field,
            field.slice(0,-1)+', main_filter$: false}')+source.slice(end);
    }
    const period='periodicity$: sys_info_register_periodicity.month$';
    if (periodicity) {
        assert(['month','quarter','year','second'].includes(periodicity));
        source=change(source,'main_filter_on_period$: false','main_filter_on_period$: true');
        files.set(md,change(source,period,period.replace('month',periodicity)));
    } else {
        files.set(md,change(source,period,period+', main_filter_on_period$: false'));
    }
    return materialize(modelDirectory,{files});
}

export async function generation() {
    await contentAuthoring();
    const baseline=await fixture();
    const saved=await baseline.generate();
    const again=await materialize(modelDirectory,{files:saved});
    const first=baseline.payload(), second=again.payload();
    for (const k of ['exchange_application_types','exchange_plan_bindings','exchange_operations'])
        assert.deepEqual(second[k],first[k],k);
    assert.deepEqual(completeSourceIdentities$(new Map([[md,original]])).get(md),original);
    const [primary,secondary]=first.exchange_plan_bindings;
    assert.equal(primary.content.length,21);
    assert.deepEqual([...new Set(primary.content.map(e=>e.dependency_order))],[10,20,30,40,50,60,70,80]);
    assert.deepEqual(first.exchange_operations.map(o=>o.operation),['export','import']);
    assert.equal(secondary.content.length,2);
    for (const [table,ids] of [['test_rates',[1]],['test_period',[-13]],['test_calendar',[1]],
        ['test_full',[1,2]],['assignments',[1,2]],['test_links',[1]],['test_prices',[-14]],['test_partner',[-1]]]) {
        const entry=primary.content.find(e=>e.chngr_table_name===table+'$chngr');
        assert.deepEqual(entry.key_ids,ids);
    }
    for (const entry of secondary.content) {
        const other=primary.content.find(e=>e.target_type_id===entry.target_type_id);
        assert.deepEqual(entry.key_ids,other.key_ids);
        assert.equal(entry.auto_record,entry.chngr_table_name==='test_rates$chngr'?'deny':'allow');
    }
    for (const name of ['exchange_nodes','other_nodes']) {
        const published=p=>p.types.find(t=>t.new_name===name && t.typ==='md_exchange_plan' && t.t_typ==='t');
        const attrs=published(first).attributes;
        assert.deepEqual(published(second).attributes,attrs);
        for (const [field,id] of Object.entries({ref$:-1,description$:-2,code$:-3,is_deleted$:-9,predefined_name$:-15,
            version$:-16,sent_no$:-20,received_no$:-21,exchange_date$:-22})) {
            assert.deepEqual(attrs.filter(f=>f.new_name===field).map(f=>f.id),[id]);
        }
        const type=alias=>first.types.find(t=>t.id===attrs.find(f=>f.new_name===alias).new_type);
        assert.equal(type('received_no$').new_name,'sys_exchange_number');
        assert.equal(type('sent_no$').new_name,'sys_exchange_number');
        assert.equal(type('exchange_date$').new_name,'sys_timestamp');
        assert.equal(type('version$').new_name,'sys_integer');
    }
    console.log('T02 TS source -> full init -> save -> second init, 2 plans, 21 + 2 bindings, 8 key families, standard IDs and types');

    const whole=await filterModel();
    const savedWhole=await materialize(modelDirectory,{files:await whole.generate()});
    for (const model of [whole,savedWhole]) {
        const lines=model.markdown().split('\n');
        const summary=title=>lines.find(line=>line.startsWith('| '+title+' |'));
        assert.match(summary('Test rates'),/Main filter — Empty \(whole register\)/);
        assert.match(summary('Test full'),/Main filter — Org, Key code/);
        assert.doesNotMatch(summary('Test partner'),/Main filter/);
        const content=model.payload().exchange_plan_bindings.flatMap(p=>p.content);
        for (const table of ['test_rates','test_calendar','test_period']) {
            const all=content.filter(c=>c.chngr_table_name===table+'$chngr');
            assert.equal(all.length,table==='test_rates'?2:1);
            for (const k of all) {
                assert.equal(k.key_kind,'info_key');
                assert.deepEqual(k.key_ids,[]);
                assert.deepEqual(k.key_names,[]);
                assert.deepEqual(k.index_bytes,[64,56]);
            }
        }
    }
    console.log('T02 empty main filter roundtrip, 2 plans, with and without periods and dimensions');

    // Actual full publication validator on the initialized configurator
    // including an authored but non-published concrete class.
    const start=original.indexOf('    static exchange_plan_binding_$()');
    const end=original.indexOf('    static spec_$:',start);
    assert(start>0 && end>start);
    const item='{type$: test_partner,auto_record$:sys_auto_change_record.allow$}';
    const invalid=[
        ['undefined',/content\$ is required/],
        ['{}',/content\$ is required/],
        ['{content$:['+item+','+item+']}',/test_partner\.type\$: duplicate/],
        ...['"allow"','null'].map(mode=>['{content$:['+item.replace('sys_auto_change_record.allow$',mode)+']}',/test_partner\.auto_record\$/]),
        ...['null','undefined','{}','class unlisted extends md_catalog {}','md_catalog','payment_kind','app_site',
            'exchange_nodes','other_nodes','exch_export_in','test_line','trigger','amount','configuration']
            .map(name=>['{content$:['+item.replace('test_partner',name)+']}',/exchange_nodes\.content\$\[0\].*type\$: expected a published application data type/])
    ];
    for (const [body,expected] of invalid) {
        const source=original.slice(0,start)+'    static exchange_plan_binding_$() {return '+body+'}\n'+original.slice(end);
        await assert.rejects(async()=>{(await modelFrom(source)).payload();},expected);
        console.log('T02 rejected binding',body);
    }
    const invalidSources=[
        ['wrong counter type','sent_no$: {role: attr_standard, type: sys_exchange_number}',
            'sent_no$: {role: attr_standard, type: sys_integer}',/sent_no\$/],
        ['missing field','            received_no$: {role: attr_standard, type: sys_exchange_number},','',/received_no\$/],
        ['missing recorder','            recorder$: {role: attr_standard, type: test_document},','',/recorder/i],
        ['node hierarchy','note$: {role: attr_scalar, type: sys_string100, code$: 1},\n            partner$:',
            'parent$: {role: attr_standard, type: exchange_nodes},\n            partner$:',/parent\$/],
        ['no period','description$: "Test rates"','description$: "Test rates", main_filter_on_period$: false',/main_filter_on_period\$/],
        ['filter on resource','info_register_kind$: sys_info_register_field_kind.resource$}',
            'info_register_kind$: sys_info_register_field_kind.resource$, main_filter$: false}',/main_filter\$/],
        ['wrong trigger direction','exchange_operation$: sys_exchange_operation.export$',
            'exchange_operation$: sys_exchange_operation.import$',/exch_export/],
        ['bad import type','allowed_mode$: {role: attr_scalar, type: sys_string,',
            'allowed_mode$: {role: attr_scalar, type: sys_string100,',/allowed_mode\$/]
    ];
    for (const [variant,find,replacement,expected] of invalidSources) {
        const source=change(original,find,replacement);
        await assert.rejects(async()=>{(await modelFrom(source)).payload();},expected);
        console.log('T02 rejected source',variant);
    }
    for (const [name,from] of [['md_dynamic_view','src/platform/query/dynamic-view'],
        ['sys_event_log_entry','src/platform/metadata/metadata']]) {
        const source='import {'+name+'} from "'+from+'";\n'+change(original,'{type$: test_settings,','{type$: '+name+',');
        await assert.rejects(async()=>{(await modelFrom(source)).payload();},/expected a published application data type/);
    }
    const view=await modelFrom(change(original,'class test_partner extends md_catalog {',
        'class test_partner extends md_catalog { static readonly reference_only_$ = true;'));
    assert.throws(()=>view.payload(),/expected a published application data type/);
    await assert.rejects(view.generate(),/expected a published application data type/);
    const {blob,binaryModel}=attachments();
    await assert.rejects(async()=>{(await modelFrom(blob)).payload();},/binary\$.*md_blob/);
    await assert.rejects(async()=>{(await modelFrom(binaryModel)).payload();},
        /exchange_nodes\.content\$\[\d+\]\.test_folder\.item_lines\$\.binary\$: md_blob/);
    const unsupported='import {attr_field} from "typeser";\n'+change(original,
        'known$: {role: attr_type_list, type: md_root','known$: {role: attr_type_list, type: attr_field');
    await assert.rejects(async()=>(await modelFrom(unsupported)).payload(),
        /exchange_nodes.*test_nested\.info\$\.known\$: unsupported exchange role attr_type_list/);
    const localOnly=change(unsupported,'{type$: test_nested, auto_record$: sys_auto_change_record.allow$},','');
    const local=await modelFrom(localOnly);
    assert.match(JSON.stringify(local.payload()),/"value_target":"attr_field"/);
    const tree='import {attr_tree} from "typeser";\n'+change(original,'item_lines$: {role: attr_table,',
        'item_lines$: {role: attr_tree,');
    await assert.rejects(async()=>{(await modelFrom(tree)).payload();},
        /exchange_nodes\.content\$\[\d+\]\.test_folder\.item_lines\$: unsupported exchange role attr_tree/);
    console.log('T14 field paths for nested attachment and unsupported tree');
    console.log('T02 rejected bindings',invalid.length,'and system catalog, log and blob');
}

export async function projection() {
    const source=change(original,'description$: "Test sales", sites$: [app_site.app$]',
        'description$: "Test sales", sites$: [app_site.admin$]');
    const baseline=await modelFrom(change(source,'description$: "Other nodes", sites$: [app_site.app$]',
        'description$: "Other nodes", sites$: [app_site.admin$]'));
    const generated=await baseline.generate(true);
    const entry=[...generated.keys()].find(f=>f.endsWith('/app$/md.tsx'));
    assert(entry);
    const reduced=generated.get(entry);
    assert(!/exchange_plan_binding_\$|characteristics_binding_\$|auto_record\$:|class test_sales\b/.test(reduced),
        'Server-only bindings or omitted target in site source');
    const files=new Map([[md,reduced],[modelDirectory+'/md-forms.tsx',generated.get(entry.replace('/md.tsx','/md-forms.tsx'))]]);
    const data=await materialize(modelDirectory,{files,project:true});
    assert.equal(data.model.exchange_nodes.exchange_plan_binding_$,undefined);
    assert.equal(data.model.test_sales,undefined);
    assert.equal(data.model.other_nodes,undefined);
    assert(data.model.exchange_nodes.fields_$.sent_no$);
    console.log('T02 reduced source materialized without hidden register or server bindings');
}

// The old table token and one dimension name become other valid, accessible
// fields. Both physical identities survive. Only the local source is changed.
export async function renamedModel({map=true}={}) {
    let source=original.replaceAll(/"[^"\n]+\.sql\?raw"|test_rates|test_full|Test_rates|Test_full/g,
        s=>({test_rates:'revised_rates',test_full:'test_rates',Test_rates:'Revised_rates',Test_full:'Test_rates'})[s]??s);
    const start=source.indexOf('export class revised_rates ');
    const end=source.indexOf('export type Test_rates =',start);
    assert(start>0 && end>start);
    source=source.slice(0,start)+source.slice(start,end).replaceAll('org$','enterprise$')+source.slice(end);
    const mapping={types:{revised_rates:'test_rates',test_rates:'test_full'},fields:{revised_rates:{enterprise$:'org$'}}};
    const initSQL=map?initSource.replaceAll("'{}'::jsonb",()=>"'"+JSON.stringify(mapping)+"'::jsonb"):initSource;
    const changes=[[init,initSQL]];
    for (const m of original.matchAll(/from "\.\/(triggers\/(test_rates|test_full)\$[^"]+\.sql)\?raw"/g)) {
        const file=modelDirectory+'/'+m[1];
        const renamed=m[2]==='test_rates';
        const sql=read(file).replaceAll(m[2],renamed?'revised_rates':'test_rates');
        changes.push([file,renamed?sql.replaceAll('org$','enterprise$'):sql]);
    }
    assert.equal(changes.length,9);
    return modelFrom(source,changes);
}

export async function contentAuthoring() {
    const start=original.indexOf('    static exchange_plan_binding_$()');
    const end=original.indexOf('    static spec_$:',start);
    const extension='    // Preserve this hook.\n    static authored() { return "manual" }\n';
    const method=original.slice(start,end);
    const aliases=change(change(change(original,method,extension+
        change(method,'return {content$: [','return {content$: [\n            /* local note */')),
        'ExchangePlanBinding$,','ExchangePlanBinding$ as PlanBody,'),
        'sys_auto_change_record,','sys_auto_change_record as Capture,')
        .replaceAll('(): ExchangePlanBinding$', '(): PlanBody').replaceAll('sys_auto_change_record.', 'Capture.');
    const draft=(rows,model)=>rows.find(row=>row.md$===model.exchange_nodes).exchange_content$;
    const custom=await modelFrom(aliases);
    const revised=await custom.generate(false,(rows,model,modes)=>{
        const editor=draft(rows,model);
        editor.inspect$(aliases);
        assert(!editor.readOnly$);
        editor.set$(model.test_partner,modes.deny$);
        editor.move$(model.manual_item,-1);
    });
    const source=revised.get(md);
    for(const text of [extension.trim(),'/* local note */','ExchangePlanBinding$ as PlanBody',
        'sys_auto_change_record as Capture','{type$: test_partner, auto_record$: Capture.deny$}'])
        assert(source.includes(text),text);
    assert.equal(source.match(/static exchange_plan_binding_\$\(\): PlanBody/g)?.length,2);
    const loaded=await materialize(modelDirectory,{files:revised});
    assert.equal(loaded.model.exchange_nodes.authored(),'manual');
    assert.equal((await loaded.generate()).get(md),source);
    const plans=loaded.payload().exchange_plan_bindings;
    assert.equal(plans[0].content[2].chngr_table_name,'manual_item$chngr');
    assert.equal(plans[0].content[3].auto_record,'deny');
    assert.equal(plans[1].content[0].auto_record,'allow');
    const rename=(rows,model)=>{
        model.exchange_nodes.name$='new_nodes';
        model.manual_item.name$='moved_item';
    };
    await assert.rejects(custom.generate(false,rename),/rename with authored members/);
    const clean=await modelFrom(original);
    const initial=clean.payload();
    const renamed=await clean.generate(false,rename);
    const text=renamed.get(md);
    assert(text.includes('class new_nodes extends md_exchange_plan'));
    assert(text.includes('type$: moved_item, auto_record$:'));
    const fresh=(await materialize(modelDirectory,{files:renamed})).payload();
    for(const [old,name] of [['exchange_nodes','new_nodes'],['manual_item','moved_item']]){
        const before=initial.types.find(item=>item.new_name===old),after=fresh.types.find(item=>item.new_name===name);
        assert.deepEqual(after.id,before.id);
    }
    assert.deepEqual(fresh.exchange_plan_bindings[0].content.map(e=>e.target_type_id),initial.exchange_plan_bindings[0].content.map(e=>e.target_type_id));
    const functionBody=change(method,'return {content$: [','const value = true; if (!value) throw Error(); return {content$: [');
    const computed=change(original,method,functionBody);
    const readOnly=await modelFrom(computed);
    const copy=await readOnly.generate(false,(rows,model)=>{
        const editor=draft(rows,model);
        editor.inspect$(computed);
        assert.match(editor.readOnly$,/Computed binding/);
        model.manual_item.description$='Manually named';
    });
    assert(copy.get(md).includes(functionBody.trim()));
    assert(copy.get(md).includes('Manually named'));
    await assert.rejects(readOnly.generate(false,(rows,model)=>draft(rows,model).set$(model.test_partner)),
        /computed exchange content requires source editing/);
    const missing=await modelFrom(change(original,method,''));
    await assert.rejects(missing.generate(),/content\$ is required/);
    const explicit=await modelFrom(change(original,method,'    static exchange_plan_binding_$(): ExchangePlanBinding$ { return {content$: []} }\n'));
    assert.deepEqual((await materialize(modelDirectory,{files:await explicit.generate()})).payload().exchange_plan_bindings[0].content,[]);
    console.log('EXC authored method, aliases, rename, stable IDs, computed, missing vs empty, repeat save');
}
