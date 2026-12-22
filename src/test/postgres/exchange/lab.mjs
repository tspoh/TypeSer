import assert from 'node:assert/strict';
import {completeSourceIdentities$} from '../../../platform/configurator/source-authoring.ts';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {at, bootstrap, publication} from './publication.mjs';
import {materialize} from './materialize.mjs';
import {dropTestSchema,lit} from './stand.mjs';

export const modelDirectory='src/test/postgres/exchange/model';
const text=path=>readFileSync(path,'utf8').replaceAll('\r\n','\n');
export const lab=text(new URL('./lab.sql',import.meta.url));
export const json=o=>lit(JSON.stringify(o))+'::jsonb';
export const admin='pg_temp.lab_ctx()';
const rights=['export','import','ack','read','write','absent','any','erase','record',
    'configure','close','send_back','scope'];
const models=new Map();

// Separate new schema model. Allocate fresh type identities from drafts rather
// than changing a suffix in data or postprocessing the generated PG payload.
export function modelFiles({side='MAIN',peer=side==='MAIN'?'SUB':'MAIN',numbers='greater',
    alternate=side==='SUB',extraType=false,differentNodes=false,reverseSort=false,denyStock=false,externalValues=false,movementsOnly=false,rib=false,unionOwner=false}={}) {
    for (const value of [side,peer]) assert(/^[\p{L}_]+$/u.test(value));
    assert(/^[A-Za-z_]+$/.test(numbers));
    const sources=new Map();
    const init=modelDirectory+'/triggers/init_exchange-on_configuration_saved.sql';
    sources.set(init,text(init).replaceAll("'MAIN', 'SUB', 'greater'",
        [side,peer,numbers].map(lit).join(', ')));
    if (alternate) {
        const file=modelDirectory+'/md.tsx';
        let source=text(file);
        if (reverseSort) {
            const block=source.slice(source.indexOf('export type Test_sort ='),source.indexOf('export type Test_nested ='));
            const reversed=block.replace(/(    declare partner\$:[^\n]*\n)(    declare key_code\$:[^\n]*\n)/,'$2$1')
                .replace(/(            partner\$:[^\n]*\n)(            key_code\$:[^\n]*\n)/,'$2$1');
            assert.notEqual(block,reversed);
            source=source.replace(block,reversed.replace(/code\$: [23],/g,'code$: 0,'));
        }
        const local=source.slice(source.indexOf('export type Amount ='),source.indexOf('export type Calendar_date ='))
            .replaceAll('Amount','Local_amount').replaceAll('amount','local_amount').replace('Local_local_amount','Local_amount');
        if (extraType) source=source.replace('export type Amount =',local+'export type Amount =')
            .replace('[app_site, app_user, amount,','[app_site, app_user, local_amount, amount,');
        const outside=source.slice(source.indexOf('export type Test_private_movements ='),source.indexOf('export type Test_prices ='));
        source=source.replace(outside,'').replace('export type Amount =',outside+'export type Amount =')
            .replaceAll(/(staticFieldValues\$: \(\) => \(\{code\$: )\d{3,}/g,(_,prefix)=>prefix+'0')
            .replace(/((?:cash|card|house|remote)\$: \{ref\$: )([12])/g,(_,prefix,n)=>prefix+(3-Number(n)))
            .replace('description$: "Test settings"','description$: "Settings at SUB"');
        if (differentNodes) {
            const other=source.slice(source.indexOf('export type Other_nodes ='),source.indexOf('export type Exch_export_in ='));
            source=source.replace(other,'').replace('export type Exchange_nodes =',other+'export type Exchange_nodes =');
        }
        const draft=new Map([[file,source]]);
        const ready=completeSourceIdentities$(draft);
        assert.notEqual(ready.get(file),source);
        assert.equal(completeSourceIdentities$(ready).get(file),ready.get(file));
        sources.set(file,ready.get(file));
    }
    if (rib) {
        const file=modelDirectory+'/md.tsx',source=sources.get(file)??text(file);
        const start=source.indexOf('export class exchange_nodes extends'),end=source.indexOf('        ]}',start);
        assert(start>0&&end>start);
        const members=['test_document','test_stock'];
        if(rib==='elements')members.push('test_partner','test_rates');
        const head=source.slice(start,end).split('\n').filter(line=>!line.includes('auto_record$:')||
            members.some(type=>line.includes('type$: '+type+',')));
        assert.equal(head.filter(line=>line.includes('auto_record$:')).length,members.length);
        sources.set(file,source.slice(0,start)+head.join('\n')+source.slice(end));
    }
    if (movementsOnly) {
        const file=modelDirectory+'/md.tsx',source=sources.get(file)??text(file);
        const changed=source.replace('            {type$: test_document, auto_record$: sys_auto_change_record.allow$},','');
        assert.notEqual(changed,source);
        sources.set(file,changed);
    }
    if (unionOwner) {
        const file=modelDirectory+'/md.tsx',source=sources.get(file)??text(file);
        const changed=source.replace('owner$: Ref<test_partner>','owner$: Ref<test_partner | manual_item>')
            .replace('owner$: {role: attr_standard, type: test_partner}', 'owner$: {role: attr_standard, type: test_ref}')
            .replaceAll('test_partner | payment_kind | exchange_nodes','test_partner | manual_item')
            .replace('typeof test_partner | typeof payment_kind | typeof exchange_nodes','typeof test_partner | typeof manual_item')
            .replace('[test_partner, payment_kind, exchange_nodes]','[test_partner, manual_item]');
        assert.notEqual(changed,source);
        sources.set(file,changed);
    }
    if (externalValues) {
        const file=modelDirectory+'/md.tsx',source=sources.get(file)??text(file);
        const changed=source.replace('            {type$: assignments, auto_record$: sys_auto_change_record.allow$},','');
        assert.notEqual(changed,source);
        sources.set(file,changed);
    }
    if (denyStock) {
        const file=modelDirectory+'/md.tsx',source=sources.get(file)??text(file);
        const changed=source.replace('type$: test_stock, auto_record$: sys_auto_change_record.allow$',
            'type$: test_stock, auto_record$: sys_auto_change_record.deny$');
        assert.notEqual(changed,source);
        sources.set(file,changed);
    }
    return sources;
}

export function fixture(options={}) {
    const key=JSON.stringify(options);
    if (!models.has(key)) models.set(key,materialize(modelDirectory,{files:modelFiles(options)}));
    return models.get(key);
}

export class Endpoint {
    constructor(t,s,model,options={}) {
        this.t=t;
        this.s=s;
        this.model=model;
        this.side=options.side??'MAIN';
        this.peer=options.peer??(this.side==='MAIN'?'SUB':'MAIN');
        this.plan=options.plan??'exchange_nodes';
        this.p=lit(this.plan);
        this.remote=`a_exchange_node_by_code(${this.p},${lit(this.peer)})`;
    }
    publish(payload=this.model.payload(this.s.name),options) {
        return publication(this.t,this.s,payload,options);
    }
    sql(sql,options) {return at(this.t,this.s,sql,options);}
    run(sql,options) {return this.sql(lab+'\n'+sql,options);}
    value(expression,options) {return this.run('SELECT '+expression+';',options);}
    check(expression,diagnosis) {assert.equal(this.value(expression),'t',diagnosis??expression);}
    refuse(expression,reason) {return this.value(expression,{error:reason});}
    grant(code=this.peer,plan=this.plan,permissions=rights,login='1@localhost') {
        this.sql(`CALL a_exchange_grant(${lit(plan)},${lit(code)},${lit(login)},2,
            ARRAY[${permissions.map(lit).join(',')}]::text[]);`);
    }
    node(code,plan=this.plan,extra={}) {
        return this.value(`pg_temp.write_obj(${lit(plan)},${json({'-3':code,...extra})})`);
    }
    init(old=false) {
        this.publish(undefined,{old});
        this.grant();
        this.self=this.value(`pg_temp.write_obj(${this.p},jsonb_build_object('-1',a_exchange_this_node(${this.p}),'-3',${lit(this.side)}))`);
        this.address=this.node(this.peer);
        this.domains=JSON.parse(this.value(`(a_exchange_plan(${this.p})).domains`));
        return this;
    }
    setup(action,receipt=null,options) {
        const out=this.value(`a_exchange_setup(${admin},${this.p},${this.remote},${lit(this.cycle)},${lit(this.op)},${lit(action)},
            ${receipt===null?'NULL':lit(receipt)+'::jsonb'})` ,options);
        if (!options) assert.equal(JSON.parse(out).channel,this.cycle);
        return out;
    }
    state() {return JSON.parse(this.value(`a_exchange_node_status(${this.p},${this.remote})`));}
    closeCycle(op,purpose,action,other=null,options) {
        return this.value(`a_exchange_close(${admin},${this.p},${this.remote},${lit(this.cycle)},${lit(op)},
            ${lit(purpose)},${lit(action)},${other?lit(other)+'::jsonb':'NULL'})`,options);
    }
    numbers(mode,options) {
        this.run(`CALL a_exchange_set_number_mode(${admin},${this.p},${this.remote},${lit(this.cycle)},${lit(mode)});`,options);
    }
    flag(key,value=true) {
        this.sql(`INSERT INTO fixture_flags VALUES(${lit(key)},${json(value)}) ON CONFLICT(key) DO UPDATE SET value=excluded.value;`);
    }
    resetFlags(...keys) {
        this.sql('DELETE FROM fixture_flags'+(keys.length?' WHERE key IN ('+keys.map(lit).join(',')+')':'')+';');
    }
    dictionary() {return this.value(`(a_exchange_plan(${this.p})).dictionary`);}
    export({request=randomUUID(),filter=null,retry=0,cycle=this.cycle,dictionary=filter?this.dictionary():null,error}={}) {
        const arg=id=>id===null?'NULL':lit(id);
        return this.value(`pg_temp.export_message(${this.p},${this.remote},${arg(cycle)},${arg(request)},
            ${filter===null?'NULL':json(filter)},${retry},${arg(dictionary)})`,error?{error}:undefined);
    }
    import(body,{numbers=null,remove=true,error}={}) {
        const arg=v=>v===null?'NULL':lit(v);
        const out=this.value(`pg_temp.import_message(${this.p},${lit(body)},${arg(numbers)},${remove})`,error?{error}:undefined);
        return error?out:JSON.parse(out);
    }
    write(table,fields,loading=false) {
        return this.value(`pg_temp.write_obj(${lit(table)},${json(fields)},${loading})`);
    }
    remove(table,ref,loading=false) {
        return this.value(`pg_temp.delete_obj(${lit(table)},${lit(ref)},${loading})`);
    }
    rows(table,rows,op='write',loading=false) {
        return this.value(`pg_temp.group_rows(${lit(table)},${json(rows)},${lit(op)},${loading})`);
    }
    sets(table,doc,rows,op='replace',loading=false) {
        return this.value(`pg_temp.movements(${lit(table)},${lit(doc)},${json(rows)},${lit(op)},${loading})`);
    }
}

export function ids(left,right) {
    left.cycle=right.cycle=randomUUID();
    left.op=right.op=randomUUID();
}

export function activate(left,right) {
    ids(left,right);
    let a,b;
    for (const action of ['offer','agree','commit','open']) {
        [a,b]=[left.setup(action,b),right.setup(action,a)];
    }
    for (const e of [left,right]) {
        const actual=e.state();
        assert.deepEqual(actual,{sent:0,received:0,state:'active',channel:e.cycle,
            ack:0,version:actual.version,remaining:2147483647-actual.version});
    }
    return left.cycle;
}

export async function pair(t,task,{left={},right={},active=true,old=false}={}) {
    const a={side:'MAIN',...left}, b={side:'SUB',...right};
    const m=a.model??await fixture(a), n=b.model??await fixture(b);
    const first=bootstrap(t,old);
    try {
        const l=new Endpoint(t,first,m,a).init(old);
        const second=bootstrap(t,old);
        try {
            const r=new Endpoint(t,second,n,b).init(old);
            if (active) activate(l,r);
            await task(l,r);
        } finally {dropTestSchema(t,second);}
    } finally {dropTestSchema(t,first);}
}

// Open additional real channels through published plans in a third schema.
// Each Endpoint keeps its own channel identity and pair of node references.
export function another(e,peer,plan=e.plan,newAddress=true) {
    const other=new Endpoint(e.t,e.s,e.model,{side:e.side,peer,plan});
    other.grant();
    if (plan!==e.plan) {
        other.self=e.value(`pg_temp.write_obj(${other.p},jsonb_build_object('-1',a_exchange_this_node(${other.p}),'-3',${lit(e.side)}))`);
    } else other.self=e.self;
    other.address=newAddress?other.node(peer):other.value(other.remote);
    other.domains=JSON.parse(other.value(`(a_exchange_plan(${other.p})).domains`));
    return other;
}

export async function third(home,task,{code='BRANCH',numbers='greater',both=false,model}={}) {
    const settings={side:code,peer:home.side,numbers};
    const m=model??await fixture(settings);
    const s=bootstrap(home.t);
    try {
        const remote=new Endpoint(home.t,s,m,settings).init();
        const route=another(home,code);
        activate(route,remote);
        let secondary,other;
        if (both) {
            secondary=another(home,code,'other_nodes');
            other=another(remote,home.side,'other_nodes');
            activate(secondary,other);
        }
        return await task(route,remote,secondary,other);
    } finally {dropTestSchema(home.t,s);}
}
