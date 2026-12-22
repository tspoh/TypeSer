import assert from 'node:assert/strict';
import {lit} from './stand.mjs';
import {ids,modelFiles,pair} from './lab.mjs';
import {attachments,change,init,modelFrom,original} from './generation.mjs';
import {closePair,convert,evidence,fields,hash,unchanged} from './checks.mjs';
import {modify} from './boundary.mjs';
import {reopen} from './cycles.mjs';
import {controlModel} from './locks/controls.mjs';

const subFiles=()=>modelFiles({side:'SUB',alternate:false});
const mismatch={error:/exchange_contract_mismatch/};

function difference(left,right,path='') {
    if (left===right) return [];
    if (!left||!right||typeof left!=='object'||typeof right!=='object') return [path];
    return Array.from(new Set([...Object.keys(left),...Object.keys(right)])).flatMap(
        k=>difference(left[k],right[k],path?path+'.'+k:k));
}

// Both endpoints independently compile and publish real authoring sources.
// Compare only what the administrator receives from the two setup procedures.
async function disagree(t,name,source,paths) {
    const model=await modelFrom(source,subFiles());
    await pair(t,async(a,b)=>{
        ids(a,b);
        const left=a.setup('offer'),right=b.setup('offer');
        const l=JSON.parse(left),r=JSON.parse(right);
        assert.equal(l.contract,'fixture/1');
        assert.equal(l.contract,r.contract);
        const actual=difference(l.descriptor.types,r.descriptor.types).sort();
        evidence(a,name,{actual,left:hash(l.descriptor),right:hash(r.descriptor)});
        assert.deepEqual(actual,paths.toSorted());
        for (const [e,peer] of [[a,right],[b,left]]) {
            unchanged(e,name+' '+e.side,()=>e.setup('agree',peer,mismatch));
            const s=e.state();
            assert.deepEqual([s.received,s.sent,s.ack],[0,0,0]);
            assert.notEqual(s.state,'active');
        }
    },{active:false,right:{model}});
}

export async function groupContracts(t) {
    await disagree(t,'T27 different calendar period',change(original,'sys_info_register_periodicity.day$',
        'sys_info_register_periodicity.month$'),['test_calendar.period']);
    await disagree(t,'T27 main filter',change(original,'main_filter$: false','main_filter$: true'),
        ['test_rates.fields.key_code$.main_filter']);
    await disagree(t,'T27 period in filter',change(original,'main_filter_on_period$: false',
        'main_filter_on_period$: true'),['test_calendar.fields.period$.main_filter']);
    await disagree(t,'T27 different precision',change(original,'precision$: 2','precision$: 3'),['amount.base']);
}

// A leading dimension affects a *local* cascade. Its presence does not
// change the group filter, the fields of a message or its decoding.
async function localMaster(t,source,table,field) {
    const model=await modelFrom(source,subFiles());
    await pair(t,(a,b)=>{
        for(const e of [a,b])e.check(`(SELECT is_master=${e===a} FROM a_type_field_map
            WHERE owner_id=pg_temp.tid(${lit(table)}) AND field_name=${lit(field)})`);
        if(table==='test_links') {
            a.rows(table,[{1:'G',2:a.address,3:21,4:a.self}]);
        } else {
            const obj=a.write('test_partner',fields('Own'));
            const def=a.write('test_property',{'-2':'Price','-5':a.value("pg_temp.tid('amount')")});
            a.rows(table,[{1:obj,2:def,3:[2,12.5]}]);
        }
        const expected=table==='test_links'?1:3;
        const message=a.export();
        assert.equal(b.import(message).applied,expected);
        b.check(table==='test_links'?
            `EXISTS(SELECT FROM test_links WHERE org$='G' AND member$=${lit(b.self)} AND blocker$=${lit(b.address)} AND value$=21)`:
            'EXISTS(SELECT FROM assignments WHERE (value$).n=12.5)');
        assert.equal(a.import(b.export()).removed,expected);
        evidence(a,'T59 different local master',{table,field,message});
    },{right:{model}});
}

export async function referenceContracts(t) {
    await localMaster(t,change(original,'master$: true, main_filter$: false',
        'master$: false, main_filter$: false'),'test_links','member$');
    const prop='property$: {role: attr_ref, type: test_property, code$: 2,';
    const noBinding=original.replace(/    static characteristics_binding_\$\(\)[^]*?\n    }\n/,'');
    assert.notEqual(noBinding,original);
    await localMaster(t,change(noBinding,prop,prop+' master$: true,'),'assignments','entity$');
    await disagree(t,'T59 field applicability',change(original,'use_for$: sys_attribute_use.for_folder$',
        'use_for$: sys_attribute_use.for_item$'),['test_folder.fields.folder_note$.use_for']);
    await disagree(t,'T59 owner type',change(change(original,'owner$: Ref<test_partner>',
        'owner$: Ref<manual_item>'),'owner$: {role: attr_standard, type: test_partner}',
        'owner$: {role: attr_standard, type: manual_item}'),
        ['test_folder.fields.owner$.target','test_folder.fields.owner$.members.0']);
    const manual='export class manual_item extends md_catalog {';
    const spec='as const satisfies SpecStaticValues<Manual_item>),\n        instanceFields$: () => ({';
    await disagree(t,'T59 hierarchy',change(change(original,manual,manual+'\n    declare parent$: Ref<manual_item>;'),
        spec,spec+'\n            parent$: {role: attr_standard, type: manual_item},'),
        ['manual_item.fields.parent$']);
}

export async function domains(t) {
    await pair(t,async(a,b)=>{
        ids(a,b);
        let left=a.setup('offer'),right=b.setup('offer');
        const l=JSON.parse(left),r=JSON.parse(right);
        assert.deepEqual(l.descriptor,r.descriptor);
        assert.notEqual(l.domains.test_partner,r.domains.test_partner);
        const reject=(action,receipt,alter)=>{
            const o=JSON.parse(receipt);
            alter(o,o.domains);
            a.setup(action,JSON.stringify(o),mismatch);
        };
        unchanged(a,'T27 T59 actual setup refuses wrong label or incomplete, invalid, ambiguous bindings',()=>{
            reject('agree',right,o=>o.contract='fixture/2');
            reject('agree',right,o=>delete o.domains);
            reject('agree',right,(_,d)=>delete d.test_partner);
            reject('agree',right,(_,d)=>d.test_partner='!000');
            reject('agree',right,(_,d)=>d.test_partner=d.test_wire);
            reject('agree',right,(_,d)=>d.unbound='abcd');
        });
        [left,right]=[a.setup('agree',right),b.setup('agree',left)];
        unchanged(a,'T27 cannot exchange domains after accepting the peer',()=>reject('commit',right,
            (_,d)=>[d.test_partner,d.test_wire]=[d.test_wire,d.test_partner]));
        [left,right]=[a.setup('commit',right),b.setup('commit',left)];
        a.setup('open',right);
        b.setup('open',left);
        const ref=a.write('test_partner',fields('Domain'));
        const body=a.export();
        unchanged(b,'T27 contract header',()=>b.import(modify(body,(_m,h)=>h.contract_id='fixture/2'),
            {error:/exchange_address_mismatch/}));
        b.import(body);
        b.check(`EXISTS(SELECT FROM test_partner WHERE ref$=${lit(convert(b,'test_partner',ref))} AND code$='Domain')`);
        evidence(a,'T27 T59 equivalent descriptions and two different local identities',
            {hash:hash(l.descriptor),left:l.domains.test_partner,right:r.domains.test_partner});
    },{active:false});
}

// Same public shape at two local addresses. Swapping their names cannot
// be detected by descriptor comparison alone.
function twinModel(side,contract='fixture/1',swap=false) {
    const files=modelFiles({side,alternate:false});
    const manual=original.slice(original.indexOf('export type Manual_item ='),original.indexOf('export type Test_folder ='));
    const wire=original.slice(original.indexOf('export type Test_wire ='),original.indexOf('export type Assignments ='));
    const identity=wire.match(/code\$: \d+, description\$: "Test wire"/)[0];
    const converted=change(manual,'code$: 112, description$: "Manual item"',identity)
        .replaceAll('Manual_item','Test_wire').replaceAll('manual_item','test_wire');
    let sql=change(files.get(init),'fixture/1',contract);
    if (swap) sql=change(sql,"'{}'::jsonb",`'{"types":{"test_wire":"manual_item","manual_item":"test_wire"}}'::jsonb`);
    files.set(init,sql);
    return modelFrom(change(original,wire,converted),files);
}

export async function remap(t) {
    const left=await twinModel('MAIN'),right=await twinModel('SUB');
    const swap=await twinModel('MAIN','fixture/1',true);
    const next=await twinModel('MAIN','fixture/2',true),other=await twinModel('SUB','fixture/2');
    await pair(t,async(a,b)=>{
        const old=a.export();
        b.import(old);
        a.import(b.export());
        unchanged(a,'T27 changed local domains with identical description',
            ()=>a.publish(swap.payload(a.s.name),{error:/exchange_open_contract/}));
        unchanged(a,'T27 changed contract while open',
            ()=>a.publish(next.payload(a.s.name),{error:/exchange_active_contract/}));
        const descriptor=()=>a.value(`(a_exchange_plan(${a.p})).descriptor`);
        const before=descriptor(),previous=a.cycle;
        closePair(a,b);
        a.publish(next.payload(a.s.name));
        b.publish(other.payload(b.s.name));
        assert.equal(descriptor(),before);
        const updated=JSON.parse(a.value(`(a_exchange_plan(${a.p})).domains`));
        assert.equal(updated.manual_item,a.domains.test_wire);
        assert.equal(updated.test_wire,a.domains.manual_item);
        await reopen(a,b,{contract:'fixture/2',check:async()=>unchanged(b,'T27 obsolete channel, valid first number',
            ()=>b.import(old,{error:/exchange_wrong_channel/}))});
        const source=a.write('test_wire',fields('NewMap'));
        const body=a.export();
        const {header,items}=JSON.parse(body);
        assert.equal(header.contract_id,'fixture/2');
        assert.equal(items.length,1);
        assert.equal(items[0].type,'manual_item');
        assert.equal(items[0].ref,source);
        unchanged(b,'T27 old domain under new contract',()=>b.import(modify(body,(_m,_h,i)=>
            i.ref=convert(a,'manual_item',source)),{error:/exchange_source_domain/}));
        b.import(body);
        b.check(`EXISTS(SELECT FROM manual_item WHERE ref$=${lit(convert(b,'manual_item',source))} AND code$='NewMap')
            AND NOT EXISTS(SELECT FROM test_wire WHERE code$='NewMap')`);
        evidence(a,'T27 explicit rotation rebinds domains',{previous,current:a.cycle,source,target:updated.manual_item});
    },{left:{model:left},right:{model:right}});
}

export async function invalidFields(t) {
    // Generate a normal root attachment outside both plans. A direct PG
    // request cannot move its type onto a nested transferable column.
    const source=attachments().blob.replace(/^ +\{type\$: test_partner, auto_record\$:.+\n/gm,'');
    const control=await modelFrom(source);
    await pair(t,async(a,b)=>{
        const table='test_partner';
        const ref=a.write(table,fields('Preserve'));
        const originalPacket=a.export();
        const fail=(p,name,error,stopped)=>{
            const actual=unchanged(a,'T14 '+name,()=>a.publish(p,{error}));
            assert.equal(actual.stopped,stopped);
        };
        for (const [id,map] of [
            ['types',{types:{test_wire:'test_folder'}}],
            ['fields',{fields:{test_partner:{vat$:'code$'}}}],
            ['predefined',{predefined:{test_partner:{house$:'remote$'}}}],
        ]) {
            const p=a.model.payload(a.s.name);
            const cmd=p.configuration_saved[0];
            cmd.sql=change(cmd.sql,"'{}'::jsonb",lit(JSON.stringify(map))+'::jsonb');
            fail(p,'ambiguous '+id,/a_exchange_name_plan_id_scope_wire_name_key/,'finalize');
        }
        const p=control.payload(a.s.name);
        const normal=a.model.payload(a.s.name);
        const unsupported=a.model.payload(a.s.name);
        const list=unsupported.types.find(t=>t.new_name==='test_embedded').attributes.find(f=>f.new_name==='known$');
        assert(list.exchange.choices.length);
        list.exchange.value_target='attr_field';
        fail(unsupported,'nested field path list',/exchange_unsupported_role: exchange_nodes\.[^ ]+\.known\$ attr_type_list/,'conf-save');
        const line=p.types.find(t=>t.new_name==='test_line');
        line.attributes.find(f=>f.new_name==='text$').new_type=p.types.find(t=>t.typ==='md_blob').id;
        fail(p,'nested blob path',/exchange_unavailable_type: exchange_nodes\.test_folder\.item_lines\$\.text\$ md_blob/,'conf-save');
        normal.types.find(t=>t.new_name==='test_folder').attributes.find(f=>f.new_name==='item_lines$').exchange.role='attr_tree';
        fail(normal,'unsupported role path',/exchange_unsupported_role: exchange_nodes\.test_folder\.item_lines\$ attr_tree/,'conf-save');
        assert.equal(a.export({request:null,retry:1}),originalPacket);
        assert.equal(b.import(originalPacket).applied,1);
        b.check(`EXISTS(SELECT FROM test_partner WHERE ref$=${lit(convert(b,table,ref))} AND code$='Preserve')`);
    });
}

// The two sides agree on how to represent and address the rows. Local
// fill checks, numbering and master dimensions are independent settings.
async function localSettingsModel(strict) {
    const model=await controlModel(true,false,strict,{transform(source) {
        let s=change(source,'description$: "Test folder", sites$: [app_site.app$], auto_numbering$: false',
            `description$: "Test folder", sites$: [app_site.app$], auto_numbering$: ${strict}, check_unique$: ${strict}`);
        const scope=s.slice(s.indexOf('export class test_calendar '),s.indexOf('export class test_period '));
        const updated=scope.replace('declare org$: string;', 'declare org$: Ref<test_folder>;')
            .replace('org$: {role: attr_scalar, type: sys_string100,',()=>`org$: {role: attr_ref, type: test_folder, master$: ${strict},`)
            .replace('main_filter_on_period$: false','main_filter_on_period$: true').replace('main_filter$: false','main_filter$: true');
        s=change(s,scope,updated);
        if (strict) {
            for (const name of ['item_note$', 'folder_note$']) {
                const part=name+': {role: attr_scalar, type: sys_string100,';
                s=change(s,part,part+' required$: true,');
            }
        }
        return s;
    }});
    return {model};
}

export async function differentSettings(t) {
    await pair(t,(a,b)=>{
        for(const e of [a,b]) {
            e.numbers('next');
            e.check(`(SELECT auto_numbering=${e===b} AND check_unique=${e===b} FROM a_type_map WHERE type_name='test_folder' AND t_typ='t')
                AND (SELECT is_master=${e===b} FROM a_type_field_map f JOIN a_type_map m ON m.id=f.owner_id
                    WHERE m.type_name='test_calendar' AND m.t_typ='t' AND f.field_name='org$')`);
        }
        for (const [sender,receiver] of [[a,b],[b,a]]) {
            const table='test_folder';
            const docs=[false,false,true].map(group=>sender.write(table,
                fields(group?'':'DUP','',undefined,{'-7':group,[group?2:1]:''}),true));
            const period='0001-01-01T00:00:00.000Z';
            sender.rows('test_calendar',[{'-13':period,1:docs[2],2:'W',3:11}],'write',true);
            const message=sender.export();
            assert.equal(JSON.parse(message).items.length,4);
            assert.equal(receiver.import(message,{numbers:'next'}).applied,4);
            const ids=docs.map(ref=>convert(receiver,table,ref));
            for(const [index,ref] of ids.entries()){
                receiver.check(`EXISTS(SELECT FROM test_folder WHERE ref$=${lit(ref)} AND is_group$=${index===2}
                    AND code$=${lit(index===2?'':'DUP')} AND description$='' AND ${index===2?'folder_note$':'item_note$'}='')`);
            }
            receiver.check(`EXISTS(SELECT FROM test_calendar WHERE org$=${lit(ids[2])} AND key_code$='W' AND value$=11
                AND period$=timestamp '0001-01-01')`);
            assert.equal(sender.import(receiver.export()).removed,4);
            evidence(sender,'Independent settings, both directions',{docs,ids,message});
        }
    },{left:await localSettingsModel(false),right:await localSettingsModel(true)});
}
