import assert from 'node:assert/strict';
import {lit} from './stand.mjs';
import {modelDirectory,modelFiles,pair} from './lab.mjs';
import {change,md,modelFrom,original,init,initSource,read} from './generation.mjs';
import {evidence,hash,unchanged} from './checks.mjs';
import {sample,party,known,entry,tid,newRef,wire} from './wire.mjs';
import {balance,docFields,docType,stock} from './sets.mjs';
import {modify} from './boundary.mjs';

// Build two different local models. Only MAIN owns an exchange mapping.
// SUB's saved triggers and metadata use the public names directly.
const types={
    test_partner:'business', test_line:'detail', test_wire:'container_data', exchange_nodes:'branches',
    test_document:'transfer_doc', test_stock:'inventory', test_nested:'places', test_embedded:'location_data',
    payment_kind:'pay_method', amount:'currency_amount'
};
const fields={
    test_nested:{org$:'business_unit$',info$:'location$'},
    test_embedded:{selected$:'kind$',known$:'kinds$',mode$:'policy$'},
    test_line:{partner$:'supplier$',payment$:'method$',text$:'caption$'},
    test_wire:{member$:'branch$',payment$:'paid_by$',partner$:'client$',lines$:'items$'},
    test_stock:{article$:'sku$',value$:'qty$'},
};
const predefined={test_partner:{house$:'office$'},payment_kind:{cash$:'coins$',card$:'bank$'}};
const mapping={types:{...types,sys_allowed_message_no:'sys_allowed_message_no'},fields,predefined};
const rename=(input,map)=>Object.entries(map).reduce((s,[from,to])=>s.replaceAll(from,to),input);
const upper=s=>s[0].toUpperCase()+s.slice(1);

export async function translated({contract='fixture/1',omitPartner=false}={}) {
    const content=source=>omitPartner?change(source,
        '            {type$: test_partner, auto_record$: sys_auto_change_record.allow$},',''):source;
    const left=await modelFrom(content(original),[[init,change(initSource.replace('fixture/1',contract),"'{}'::jsonb",lit(JSON.stringify(mapping))+'::jsonb')]]);
    const files=modelFiles({side:'SUB'});
    files.set(init,files.get(init).replace('fixture/1',contract));
    let source=content(files.get(md));
    for (const [type,aliases] of Object.entries({...fields,...predefined})) {
        const start=source.indexOf('export class '+type+' ');
        const end=source.indexOf('\nexport type ',start);
        assert(start>0 && end>start);
        source=source.slice(0,start)+rename(source.slice(start,end),aliases)+source.slice(end);
    }
    const tokens={...types,...Object.fromEntries(Object.entries(types).map(([k,v])=>[upper(k),upper(v)]))};
    // Keep file locations unchanged. These are authoring inputs only.
    source=source.replace(/"[^"\n]+\.sql\?raw"|\b[A-Za-z_]\w*/g,word=>Object.hasOwn(tokens,word)?tokens[word]:word);
    for (const match of original.matchAll(/from "\.\/(triggers\/[^"]+\.sql)\?raw"/g)) {
        const file=modelDirectory+'/'+match[1];
        const sql=files.get(file)??read(file);
        files.set(file,rename(sql,types));
    }
    files.delete(md);
    const right=await modelFrom(source,files);
    return {left:{model:left},right:{model:right,plan:types.exchange_nodes}};
}

export async function translation(t) {
    const sides=await translated();
    await pair(t,async(a,b)=>{
        const descriptor=e=>JSON.parse(e.value(`(a_exchange_plan(${e.p})).descriptor`));
        const {test_value:value,test_ref:ref}=descriptor(a).types;
        evidence(a,'union descriptors with translated types',{value,ref});
        assert.deepEqual(value,descriptor(b).types.test_value);
        assert.deepEqual(ref,descriptor(b).types.test_ref);
        const members=['branches','business','pay_method'];
        assert.deepEqual(value.fields,{
            b:{kind:'s',target:'sys_bool'},n:{kind:'s',target:'currency_amount'},
            s:{kind:'s',target:'sys_string100'},t:{kind:'s',target:'sys_timestamp'},
            r:{kind:'s',members},
        });
        assert.deepEqual(ref.members,members);
        const x=newRef(a,'business');
        const concrete=sample(a,x);
        const val='test_partner.tax_code$ $node cash$ amount';
        concrete[12][0][5]=val;
        const w=a.write(wire,concrete);
        const doc=a.write(docType,docFields('T'));
        a.sets(stock,doc,[balance(doc,13,'main_partner')]);
        const org='org$';
        const nested={1:val,2:x,3:[a.domains.business,tid(a,'amount')],4:[x],5:[val],6:1,7:tid(a,'amount')};
        a.rows('test_nested',[{1:org,2:nested}]);
        const msg=a.export();
        const verify=(text,end)=>{
            const {items,header}=JSON.parse(text);
            assert.equal(items.length,4);
            assert.equal(header.exchange_plan,'branches');
            assert.deepEqual(items.map(i=>i.type),['container_data','transfer_doc','places','inventory']);
            const [data,d,z,r]=items;
            const row=data.data;
            assert.deepEqual(row.choice$,{$type:'pay_method',$ref:{$enum:'pay_method',$value:'coins$'}});
            assert.deepEqual(row.link$,{$type:'pay_method',$ref:{$enum:'pay_method',$value:'bank$'}});
            assert.deepEqual(row.paid_by$,{$enum:'pay_method',$value:'coins$'});
            assert.deepEqual(row.branch$,{$node:{plan:'branches',code:'SUB'}});
            assert.equal(row.client$,x.slice(0,-4)+end.domains.business);
            assert.equal(row.token$,x);
            assert.deepEqual(row.items$[0].supplier$,{$predefined:'office$'});
            assert.equal(row.items$[0].caption$,val);
            assert.deepEqual(row.items$[1].method$,{$enum:'pay_method',$empty:true});
            assert.deepEqual(row.items$[1].member$,{$node:{plan:'branches',$empty:true}});
            assert.deepEqual(z.filter,{business_unit$:org});
            const loc=z.rows[0].location$;
            assert.deepEqual(loc.kind$,{$typeName:'currency_amount'});
            assert.deepEqual(loc.kinds$,[{$typeName:'business'},{$typeName:'currency_amount'}]);
            assert.deepEqual(loc.policy$,{$sysEnum:'sys_allowed_message_no',$value:'next$'});
            assert.deepEqual(loc.codes$,[val]);
            assert.equal(r.recorder_type,d.type);
            assert.equal(r.recorder,d.ref);
            assert.deepEqual([r.rows[0].sku$,r.rows[0].qty$,r.rows[0].recorder$],['main_partner',13,d.ref]);
        };
        verify(msg,a);
        b.check(`(a_exchange_plan(${b.p})).mapping='{}'::jsonb`);
        unchanged(b,'T14 T31 reject untranslated local identifiers',()=>{
            b.import(modify(msg,(_m,_h,i)=>i.data.choice$.$type='payment_kind'),{error:/exchange_unknown_name/});
            b.import(modify(msg,(_m,_h,i)=>i.data.items$[0].supplier$={$predefined:'house$'}),{error:/exchange_unknown_name/});
        });
        assert.equal(b.import(msg).applied,4);
        assert.equal(a.import(b.export()).removed,4);
        const local=(ref,type)=>ref.slice(0,-4)+b.domains[type];
        const backRef=local(w,'container_data'),otherDoc=local(doc,'transfer_doc');
        const row=entry(b,'container_data',backRef);
        assert.equal(row.items$[0].supplier$,known(b,'business','office$'));
        assert.equal(row.paid_by$,known(b,'pay_method','coins$'));
        assert.equal(row.branch$,b.self);
        assert.equal(row.token$,x);
        assert.equal(entry(b,'transfer_doc',otherDoc).code$,'T');
        const reply={...concrete,'-1':backRef,'-2':'Returned',7:[0,row.paid_by$],
            8:known(b,'pay_method','bank$'),9:local(x,'business'),10:row.paid_by$,11:b.self,
            12:[{...concrete[12][0],1:row.items$[0].supplier$,2:row.paid_by$,3:b.address},
                {...concrete[12][1],1:local(x,'business'),2:row.items$[1].method$,3:row.items$[1].member$}]};
        b.write('container_data',reply,true);
        b.write('transfer_doc',docFields('T','Return',otherDoc),true);
        b.sets('inventory',otherDoc,[balance(otherDoc,13,'main_partner',1,false)]);
        const amount=tid(b,'currency_amount');
        b.rows('places',[{1:org,2:{...nested,1:'Returned',2:reply[9],3:[b.domains.business,amount],4:[reply[9]],7:amount}}]);
        const back=b.export();
        verify(back,b);
        assert.equal(a.import(back).applied,4);
        const actual=entry(a,wire,w);
        assert.equal(actual.description$,'Returned');
        assert.equal(actual.lines$[0].text$,val);
        assert.equal(actual.lines$[0].partner$,known(a,party,'house$'));
        assert.equal(actual.member$,a.address);
        a.check(`(SELECT NOT is_debit$ AND value$=13 FROM test_stock WHERE recorder$=${lit(doc)})
            AND (SELECT (info$).unit$='Returned' AND (info$).selected$=pg_temp.tid('amount')
                FROM test_nested WHERE org$=${lit(org)})`);
        assert.equal(b.import(a.export()).removed,4);
        evidence(a,'T14 T31 structural map in both directions',{forward:hash(msg),reverse:hash(back)});
    },sides);

    // Aliases of synthetic fields label the descriptor only. Both sides
    // must keep their local arm mapping when forming and reading messages.
    const mapped=async side=>{
        const files=modelFiles({side});
        const arms={fields:{test_value:{n:'quantity',r:'link'}}};
        files.set(init,change(files.get(init),"'{}'::jsonb",lit(JSON.stringify(arms))+'::jsonb'));
        const source=files.get(md)??original;
        files.delete(md);
        return {model:await modelFrom(source,files)};
    };
    await pair(t,(a,b)=>{
        const arms=e=>JSON.parse(e.value(`(a_exchange_plan(${e.p})).descriptor#>'{types,test_value,fields}'`));
        const fields=arms(a);
        assert.deepEqual(arms(b),fields);
        assert.deepEqual(Object.keys(fields).sort(),['b','link','quantity','s','t']);
        assert.equal(fields.quantity.target,'amount');
        assert.deepEqual(fields.link.members,['exchange_nodes','payment_kind','test_partner']);
        a.write(wire,{'-2':'Number',7:[2,7]});
        a.write(wire,{'-2':'Enum',7:[0,known(a,'payment_kind','cash$')]});
        const msg=a.export(),items=JSON.parse(msg).items;
        const choices=Object.fromEntries(items.map(i=>[i.data.description$,i.data.choice$]));
        assert.deepEqual(choices,{
            Number:{$type:'number',$value:7},Enum:{$type:'payment_kind',$ref:{$enum:'payment_kind',$value:'cash$'}},
        });
        unchanged(b,'descriptor label as scalar tag',()=>b.import(
            modify(msg,m=>m.items.find(i=>i.data.description$==='Number').data.choice$.$type='quantity'),
            {error:/exchange_union_member/}));
        assert.equal(b.import(msg).applied,2);
        assert.equal(a.import(b.export()).removed,2);
        evidence(a,'synthetic aliases',{fields,choices});
    },{left:await mapped('MAIN'),right:await mapped('SUB')});
}
