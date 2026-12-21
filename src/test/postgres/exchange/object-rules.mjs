import assert from 'node:assert/strict';
import {lit} from './stand.mjs';
import {pair,json} from './lab.mjs';
import {unchanged,events,convert,evidence,queue,fields} from './checks.mjs';
import {docFields,docType,body,when,price,stock,sales,records,prices,balance,salesRow} from './sets.mjs';
import {entry,property,tid,party,folder} from './wire.mjs';
import {controlModel,standalone} from './locks/controls.mjs';
import {localWriters} from './load-mode.mjs';

const save=(e,table,data,error)=>e.sql(localWriters()+`SELECT pg_temp.write_obj(${lit(table)},${json(data)},true);`,
    error?{error}:undefined);

function chart(source) {
    const newType=source.replace('    declare type$: typeof test_value.types$;',`    declare type$: typeof test_value.types$;
    declare parent$: Ref<test_property>;
    declare is_group$: boolean;`)
        .replace('            type$: {role: attr_standard, type: test_value},',`            type$: {role: attr_standard, type: test_value},
            parent$: {role: attr_standard, type: test_property},
            is_group$: {role: attr_standard, type: sys_bool},`);
    assert.notEqual(newType,source);
    return newType;
}

function checkTypes(e) {
    const id=table=>e.sql(`SELECT id FROM a_type_map WHERE type_name=${lit(table)} AND t_typ IN ('t','d');`);
    const outside=id(docType).slice(-4),numeric=id('amount');
    for(const group of [false,true]) {
        const data={'-2':'Sample','-7':group};
        save(e,property,{...data,'-5':outside},/not a member of the plan/);
        const ref=save(e,property,{...data,'-5':numeric});
        const row=entry(e,property,ref);
        assert.equal(row.type$,group?null:numeric);
    }
    assert.equal(e.sql('SELECT count(*) FROM test_property;'),'2');
    evidence(e,'Loaded definition and folder',{numeric,outside});
}

// Both plans and characteristic bindings are optional. The definition's
// own value types still apply. Existing values can change independently.
export async function definitionTypes(t) {
    for(const bound of [false,true]) {
        const model=await controlModel(false,false,false,{transform(source) {
            const result=chart(source);
            if(bound)return result;
            const plain=result.replace(/    static characteristics_binding_\$\(\)[\s\S]*?(?=    static spec_\$: MdModelClassSpec<Test_partner>)/,'');
            assert.notEqual(plain,result);
            return plain;
        }});
        await standalone(t,model,false,e=>{
            e.check(`(a_characteristic_binding('definition',(SELECT id FROM a_type_map WHERE type_name='test_property' AND t_typ='t')) IS NOT NULL)=${bound}`);
            checkTypes(e);
        });
    }
    const side=async remote=>({model:await controlModel(true,false,remote,{transform:chart})});
    await pair(t,(a,b)=>{
        checkTypes(a);
        const packet=a.export();
        const incoming=body(packet);
        assert.equal(incoming.length,2);
        assert.equal(b.import(packet).applied,2);
        for(const item of incoming) {
            const row=entry(b,property,convert(b,property,item.ref));
            assert.equal(row.type$,item.data.is_group$?null:tid(b,'amount'));
        }
        assert.equal(a.import(b.export()).removed,2);
        evidence(a,'Loaded definition and folder, transmitted',{packet});
    },{left:await side(false),right:await side(true)});
}

const blankDate='0001-01-01T00:00:00.000Z';
const invalidPosting=/marked for deletion cannot be posted/;
const invalidDate=/date cannot be empty/i;

function documents(e) {
    const doc=(label,extra={})=>({...docFields(label),...extra});
    const load=(data,error)=>save(e,docType,data,error);
    const set=rewrite=>e.flag('before_write',{table:docType,rewrite});
    load(doc('Both',{'-9':true}),invalidPosting);
    load(doc('NoDate',{'-4':blankDate}),invalidDate);
    const old=load(doc('Old'));
    load(doc('Old',{'-1':old,'-9':true}),invalidPosting);
    assert.equal(entry(e,docType,old).posted$,true);
    assert.equal(entry(e,docType,old).is_deleted$,false);
    set('mark');
    load(doc('Cause'),invalidPosting);
    set('date');
    const dated=load(doc('FixDate',{'-4':blankDate}));
    set('unpost');
    const unposted=load(doc('FixMark',{'-9':true}));
    e.resetFlags();
    const states=[old,dated,unposted].map(id=>{
        const row=entry(e,docType,id);
        assert.deepEqual(events(e,docType,id).map(v=>[v.event,v.load_mode]),
            [['before_write',true],['on_write',true]]);
        assert.match(row.date$,/^2026-12-19/);
        return [row.is_deleted$,row.posted$];
    });
    assert.deepEqual(states,[[false,true],[false,true],[true,false]]);
    assert.equal(e.sql('SELECT count(*) FROM test_document;'),'3');
    evidence(e,'Document checks use the candidate after BeforeWrite',{old,dated,unposted,states});
    return {old,dated,unposted};
}

export async function loadedDocuments(t) {
    await standalone(t,await controlModel(false),false,documents);
    await pair(t,(a,b)=>{
        const {old,unposted}=documents(a);
        const packet=a.export();
        assert.equal(body(packet).length,3);
        b.flag('before_write',{table:docType,rewrite:'mark',ref:convert(b,docType,old)});
        unchanged(b,'A handler made a posted document invalid',()=>{
            b.import(packet,{error:/exchange_object_refused/});
        });
        b.resetFlags();
        assert.equal(b.import(packet).applied,3);
        const copy=entry(b,docType,convert(b,docType,unposted));
        assert.deepEqual([copy.is_deleted$,copy.posted$],[true,false]);
        assert.deepEqual(queue(b,docType),[]);
        assert.equal(a.import(b.export()).removed,3);
        evidence(b,'Valid posted and marked documents delivered separately',{packet});
    });
}

// Fill checking in a form is independent of an object write or a
// representation on the wire. Use the generated required flag on both
// standard fields and application attributes.
function mandatory(source) {
    for (const field of ['vat$', 'item_note$', 'folder_note$']) {
        const part=field+': {role: attr_scalar, type: sys_string100,';
        assert.equal(source.split(part).length,2);
        source=source.replace(part,part+' required$: true,');
    }
    return source;
}

export async function emptyFields(t) {
    const side=async remote=>({model:await controlModel(true,false,remote,{transform:mandatory})});
    await pair(t,(a,b)=>{
        const p=save(a,party,fields('Blank','',undefined,{1:''}));
        for(const group of [false,true]) {
            save(a,folder,fields(group?'Grp':'Item','',undefined,{'-7':group,'-8':p,[group?2:1]:''}));
        }
        const packet=a.export();
        const items=body(packet);
        assert.equal(items.length,3);
        assert.equal(b.import(packet).applied,3);
        for(const i of items) {
            const name=i.type===party?'vat$':i.data.is_group$?'folder_note$':'item_note$';
            const row=entry(b,i.type,convert(b,i.type,i.ref));
            for(const value of [i.data,row])assert.deepEqual([value.description$,value[name]],['','']);
        }
        assert.equal(a.import(b.export()).removed,3);
        evidence(a,'Empty descriptions and attributes transmitted',{packet});
    },{left:await side(false),right:await side(true)});
}

const calendar='test_calendar';
function checkPeriods(e,d) {
    const checks={};
    for(const [name,key,val] of [[calendar,'org$','1'],[price,'article$','2']]) {
        for(const rel of [name,name+'$slice_first',name+'$slice_last']) {
            const record=e.sql(`SELECT to_char(period$,'YYYY-MM-DD'),value$::integer FROM ${rel} WHERE ${key}='';`);
            checks[rel]=record;
            assert.equal(record,'0001-01-01|'+val,rel);
        }
    }
    for(const name of [stock,sales]) {
        const rows=records(e,name,d);
        checks[name]=rows;
        assert.equal(rows.length,1);
        assert.equal(rows[0].article$,'');
        assert.equal(rows[0].value$,3);
        assert.match(rows[0].period$,/^2026-12-19/);
    }
    evidence(e,'Information and accumulation periods',{checks});
}

function periods(e) {
    const d=save(e,docType,docFields('Dates'));
    const local=(s,error)=>e.sql(localWriters()+`SELECT ${s};`,error?{error}:undefined);
    const write=(name,row,error)=>local(`pg_temp.movements(${lit(name)},${lit(d)},${json([row])},'replace',true)`,error);
    for(const [name,make] of [[stock,balance],[sales,salesRow]]) {
        const initial={...make(d,3,''),'-13':blankDate};
        const refused=/period cannot be empty/i;
        write(name,initial,refused);
        assert.deepEqual(records(e,name,d),[]);
        const rewrite=date=>e.flag('before_write',{table:name,rewrite:'period',date});
        rewrite(blankDate);
        write(name,make(d,3,''),refused);
        rewrite(when);
        write(name,initial);
        e.resetFlags();
        assert.deepEqual(events(e,name,d).map(v=>v.event),['before_write','on_write']);
    }
    write(price,{...prices(d,2,10,1,''),'-13':blankDate});
    const dates=[{'-13':blankDate,1:'',2:'X',3:1}];
    local(`pg_temp.group_rows('test_calendar',${json(dates)},'write',true)`);
    checkPeriods(e,d);
    return d;
}

export async function periodRules(t) {
    await standalone(t,await controlModel(false),false,periods);
    await pair(t,(a,b)=>{
        const d=periods(a);
        const packet=a.export();
        const items=body(packet);
        assert.equal(items.length,5);
        for(const name of [calendar,price])assert.equal(items.find(i=>i.type===name).rows[0].period$,blankDate);
        b.flag('before_write',{table:sales,rewrite:'period',date:blankDate});
        unchanged(b,'A handler emptied the period of a turnover',()=>{
            b.import(packet,{error:/period cannot be empty|exchange_write_refused/i});
        });
        b.resetFlags();
        assert.equal(b.import(packet).applied,5);
        checkPeriods(b,convert(b,docType,d));
        assert.equal(a.import(b.export()).removed,5);
        evidence(a,'Blank periods on the wire',{packet});
    });
}
