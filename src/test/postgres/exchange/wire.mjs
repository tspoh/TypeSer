import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {lit} from './stand.mjs';
import {pair} from './lab.mjs';
import {unchanged,queue,manual,convert,partner,events,hash,evidence} from './checks.mjs';
import {modify,runOnce,ok,accepted} from './boundary.mjs';
import {exportRequest,importRequest} from './runtime.mjs';
import {body,element} from './sets.mjs';

export const wire='test_wire',party='test_partner',payment='payment_kind',folder='test_folder';
export const property='test_property',settings='test_settings',nested='test_nested';
const role='exchange_nodes';
const zeros='00000000-0000-0000-0000-00000000';
export const tid=(e,type)=>e.value(`pg_temp.tid(${lit(type)})`);
export const empty=(e,type)=>zeros+(e.domains[type]??tid(e,type).slice(-4));
export const known=(e,type,name)=>e.sql(`SELECT ref$ FROM ${type} WHERE predefined_name$=${lit(name)};`);
export const house=e=>known(e,party,'house$');
export const entry=(e,type,ref)=>JSON.parse(e.sql(`SELECT to_jsonb(r) FROM ${type} r WHERE ref$=${lit(ref)};`));
export const enumValue=$value=>({$enum:payment,$value});
export const emptyEnum={$enum:payment,$empty:true};
export const node=code=>({$node:{plan:role,code}});
export const emptyNode={$node:{plan:role,$empty:true}};
const branch=($type,$ref)=>({$type,$ref});
const scalar=($type,$value)=>({$type,$value});
const typeName=$typeName=>({$typeName});
const byLabel=(file,label)=>body(file).find(i=>i.data?.description$===label);
const ack=(a,b,n)=>assert.equal(a.import(b.export()).removed,n);
export const newRef=(e,type)=>convert(e,type,randomUUID());

export async function precision(t) {
    await pair(t,async(a,b)=>{
        const large='1234567890123.45';
        const d=a.value(`pg_temp.write_obj('test_wire','{"-2":"Full precision","1":${large},"12":[{"4":-${large}}]}')`);
        const q=convert(b,wire,d);
        const check=(e,id)=>e.check(`(SELECT value$=${large} AND (lines$[1]).price$=-${large} FROM test_wire WHERE ref$=${lit(id)})`);
        check(a,d);
        const expected=(e,text)=>e.check(`(SELECT (j#>>'{items,0,data,value$}')::numeric=${large}
            AND (j#>>'{items,0,data,lines$,0,price$}')::numeric=-${large}
            AND jsonb_typeof(j#>'{items,0,data,value$}')='number'
            AND jsonb_typeof(j#>'{items,0,data,lines$,0,price$}')='number' FROM (SELECT ${lit(text)}::jsonb j) f)`);
        const file=ok(await runOnce(a,exportRequest(a)));
        expected(a,file);
        unchanged(b,'T14 precision and scale before domain casts',()=>{
            for (const wrong of ['1234567890123.456','12345678901234.50','1234567890123456e-3']) {
                const bad=file.replace(' '+large,' '+wrong);
                assert.notEqual(bad,file);
                b.import(bad,{error:/exchange_precision/});
            }
            b.import(file.replace(' '+large,' "'+large+'"'),{error:/exchange_number/});
            b.import(file.replace('-'+large,'-0.001'),{error:/exchange_precision/});
        });
        assert.equal(accepted(await runOnce(b,importRequest(file))).applied,1);
        check(b,q);
        manual(b,{table:wire,keys:[{ref:q}]});
        const reverse=ok(await runOnce(b,exportRequest(b)));
        expected(b,reverse);
        assert.equal(accepted(await runOnce(a,importRequest(reverse))).applied,1);
        check(a,d);
        ack(b,a,1);
        evidence(a,'T14 decimal round trip verified by PG numeric comparisons',{large,forward:hash(file),back:hash(reverse)});
    });
}

const day='2026-12-19T00:00:00.000Z',time='0001-01-01T12:05:06.000Z',instant='2026-12-19T01:02:03.004Z';
export function sample(a,x) {
    const y=house(a),cash=known(a,payment,'cash$'),bank=known(a,payment,'card$');
    const enum0=empty(a,payment),node0=empty(a,role);
    return {'-2':'Full',1:10.22,2:false,3:day,4:time,5:instant,6:x,7:[0,cash],8:bank,9:x,10:cash,11:a.address,
        12:[{1:y,2:cash,3:a.self,4:23.40,5:'0012'},{1:x,2:enum0,3:node0,4:0,5:''}]};
}

function checkFull(e,wireRef,partyRef,token,recipient) {
    const row=entry(e,wire,wireRef);
    const self=recipient?e.address:e.self,remote=recipient?e.self:e.address;
    const cash=known(e,payment,'cash$'),card=known(e,payment,'card$');
    assert.equal(row.token$,token);
    assert.equal(row.partner$,partyRef);
    assert.equal(row.payment$,cash);
    assert.equal(row.member$,remote);
    assert.equal(row.choice$.r,cash);
    assert.equal(row.link$,card);
    assert.deepEqual(row.lines$,[
        {partner$:house(e),payment$:cash,member$:self,price$:23.4,text$:'0012'},
        {partner$:partyRef,payment$:empty(e,payment),member$:empty(e,role),price$:0,text$:''}
    ]);
    assert.deepEqual([row.day$,row.time$,row.moment$],[day.slice(0,-5),time.slice(0,-5),instant.slice(0,-1)]);
}
function verifyFile(e,file,x,local='MAIN',remote='SUB') {
    const cash=enumValue('cash$'),card=enumValue('card$');
    const full=byLabel(file,'Full').data;
    assert.deepEqual(full,{description$:'Full',value$:10.22,flag$:false,day$:day,time$:time,moment$:instant,token$:full.token$,
        choice$:branch(payment,cash),link$:branch(payment,card),partner$:x,payment$:cash,member$:node(remote),
        lines$:[
            {partner$:{$predefined:'house$'},payment$:cash,member$:node(local),price$:23.4,text$:'0012'},
            {partner$:x,payment$:emptyEnum,member$:emptyNode,price$:0,text$:''}
        ]});
    const absent=byLabel(file,'Unset').data;
    assert.equal(absent.choice$,null);
    assert.equal(absent.link$,null);
    assert.equal(absent.flag$,false);
    assert.equal(absent.value$,0);
    assert.equal(absent.partner$,empty(e,party));
    assert.deepEqual(absent.lines$,[]);
    for (const [label,choice] of [['Enum',branch(payment,emptyEnum)],['Node',branch(role,emptyNode)],
        ['Plain',branch(party,empty(e,party))]]) {
        const item=byLabel(file,label).data;
        assert.deepEqual(item.choice$,choice);
        assert.deepEqual(item.link$,choice);
        assert.deepEqual(item.member$,emptyNode);
        assert.deepEqual(item.payment$,emptyEnum);
        assert.deepEqual(item.lines$[0],{partner$:empty(e,party),payment$:emptyEnum,member$:emptyNode,price$:0,text$:''});
    }
    for (const [label,value] of [['False',scalar('boolean',false)],['Zero',scalar('number',0)],
        ['String',scalar('string','')],['Time',scalar('temporal',instant)]]) {
        assert.deepEqual(byLabel(file,label).data.choice$,value);
    }
    const nodeKey=element(file,'test_nodes');
    assert.deepEqual(nodeKey.filter,{member$:emptyNode});
    assert.deepEqual(nodeKey.rows,[{member$:emptyNode,value$:7}]);
    const unionKeys=body(file).filter(v=>v.type==='test_union');
    assert.equal(unionKeys.length,2);
    for (const [value,token] of [[8,branch(payment,emptyEnum)],[9,branch(role,emptyNode)]]) {
        const item=unionKeys.find(q=>q.rows[0].value$===value);
        assert.deepEqual(item.filter,{choice$:token});
        assert.deepEqual(item.rows,[{choice$:token,value$:value}]);
    }
}

export async function references(t) {
    await pair(t,async(a,b)=>{
        for (const type of [wire,party,payment,role]) assert.notEqual(tid(a,type),tid(b,type),type);
        const x=newRef(a,party);
        const id=a.write(wire,sample(a,x));
        const rows=[{'-2':'Unset'}];
        for (const [label,type] of [['Enum',payment],['Node',role],['Plain',party]]) {
            const ref=empty(a,type);
            rows.push({'-2':label,7:[0,ref],8:ref,12:[{}]});
        }
        for (const [label,value] of [['False',[1,false]],['Zero',[2,0]],['String',[3,'']],['Time',[4,instant]]]) {
            rows.push({'-2':label,7:value});
        }
        for (const fields of rows) a.write(wire,fields);
        a.rows('test_nodes',[{1:empty(a,role),2:7}]);
        a.rows('test_union',[{1:[0,empty(a,payment)],2:8},{1:[0,empty(a,role)],2:9}]);
        const file=a.export();
        verifyFile(a,file,x);
        const count=body(file).length;
        assert.equal(count,12);
        const response=b.import(file);
        assert.equal(response.applied,count);
        const q=convert(b,wire,id),y=convert(b,party,x);
        checkFull(b,q,y,x,true);
        b.check(`NOT EXISTS(SELECT FROM test_partner WHERE ref$=${lit(y)})`);
        const before=events(b,wire,q);
        assert.equal(b.import(a.export()).applied,count);
        assert.equal(events(b,wire,q).length,before.length+2);
        for (const table of [wire,'test_union','test_nodes']) {
            const keys=body(file).filter(i=>i.type===table).map(i=>i.ref?{ref:convert(b,table,i.ref)}:{filter:i.filter});
            manual(b,{table,keys});
        }
        const back=b.export();
        verifyFile(b,back,y);
        assert.equal(byLabel(back,'Full').data.token$,x);
        const result=a.import(back);
        assert.equal(result.applied,count);
        assert.equal(result.removed,count);
        checkFull(a,id,x,x,false);
        ack(b,a,count);
        evidence(a,'T14 T61 null vs typed empty, compound fields, forward and reverse references',
            {count,a:tid(a,role),b:tid(b,role),file:hash(file),back:hash(back),token:x});
    },{right:{differentNodes:true}});
}

export async function malformed(t) {
    await pair(t,async(a,b)=>{
        const x=newRef(a,party);
        const w=a.write(wire,sample(a,x));
        const file=a.export();
        const plain=empty(a,party),foreign=convert(b,party,x);
        assert.notEqual(plain,empty(b,party));
        const change=mutate=>modify(file,(_m,_h,i)=>mutate(i.data,i));
        const cases=[];
        const wrong=(error,mutate)=>cases.push([error,change(mutate)]);
        for (const bad of [null,'',zeros+'0000',empty(b,party),foreign,convert(a,folder,x)]) {
            wrong(/exchange_(?:null_field|source_domain)/,d=>d.partner$=bad);
        }
        for (const bad of [null,'',zeros+'0000',convert(b,wire,w)]) wrong(/exchange_source_domain/,(_d,i)=>i.ref=bad);
        wrong(/exchange_empty_reference/,(_d,i)=>i.ref=empty(a,wire));
        wrong(/exchange_incomplete_key/,(_d,i)=>delete i.ref);
        wrong(/exchange_reserved_reference/,d=>d.partner$=house(a));
        wrong(/exchange_unknown_name/,d=>d.partner$={$predefined:'unknown$'});
        wrong(/exchange_source_domain/,d=>d.lines$[0].partner$=foreign);
        wrong(/exchange_source_domain/,d=>d.link$=branch(party,empty(b,party)));
        wrong(/exchange_source_domain/,d=>d.choice$=branch(party,foreign));
        wrong(/exchange_union_member/,d=>d.choice$=branch(folder,convert(a,folder,x)));
        wrong(/exchange_unknown_enum/,d=>d.choice$=branch(payment,x));
        wrong(/exchange_union/,d=>d.link$={...branch(payment,emptyEnum),$value:0});
        wrong(/exchange_unknown_name/,d=>d.choice$=branch('invalid',x));
        wrong(/exchange_union_member/,d=>d.choice$=scalar('n',1));
        wrong(/exchange_union/,d=>d.link$=scalar('number',1));
        wrong(/exchange_missing_field/,d=>delete d.lines$[1].price$);
        wrong(/exchange_missing_field/,d=>delete d.link$);
        wrong(/exchange_extra_field/,d=>d.lines$[1].rn$=2);
        for (const key of ['ref$','version$','predefined_name$','field_id','type_id','unknown']) {
            wrong(/exchange_extra_field/,d=>d[key]=0);
        }
        for (const token of [{$enum:payment,$empty:false},{$enum:payment,$empty:null},
            {$enum:payment,$empty:'true'},{...emptyEnum,$value:'cash$'},{...emptyEnum,extra:false},
            {$enum:role,$empty:true},{$enum:'',$empty:true},empty(a,payment),enumValue(''),enumValue('unknown$')]) {
            wrong(/exchange_(?:unknown_enum|unknown_name)/,d=>d.payment$=token);
        }
        for (const token of [{$node:{plan:role,$empty:false}},{$node:{plan:role,$empty:null}},
            {$node:{plan:role,$empty:true,code:'SUB'}},{$node:{plan:role,$empty:true,extra:0}},
            {...emptyNode,extra:true},{$node:{plan:'',$empty:true}},{$node:{plan:payment,code:'MAIN'}},
            node(''),node('absent'),a.address,empty(a,role)]) {
            wrong(/exchange_(?:node_format|unmapped_node)/,d=>d.member$=token);
        }
        wrong(/exchange_node_format/,d=>d.choice$=branch(role,emptyEnum));
        wrong(/exchange_unknown_enum/,d=>d.link$=branch(payment,emptyNode));
        wrong(/exchange_temporal/,d=>d.time$='12:05:06');
        wrong(/"CLOCK_TIME_check1"/i,d=>d.time$='0001-01-02T12:05:06.000Z');
        wrong(/"CLOCK_TIME_check1"/i,d=>d.time$='0001-01-01T12:05:06.001Z');
        wrong(/"CALENDAR_DATE_check1"/i,d=>d.day$=instant);
        wrong(/exchange_temporal/,d=>d.day$='2026-12-19');
        wrong(/exchange_temporal/,d=>d.moment$='2026-12-19T01:02:03.004+03:00');
        wrong(/exchange_boolean/,d=>d.flag$=0);
        wrong(/exchange_out_of_plan/,(_d,i)=>i.type='missing');
        wrong(/exchange_invalid_item/,(_d,i)=>i.kind='info_register_set');
        cases.push([/exchange_duplicate_key/,modify(file,(m,h,i)=>m.items.push({...i}))]);
        cases.push([/exchange_duplicate_key/,modify(file,(m,h,i)=>m.items.push({...i,ref:newRef(a,wire)}))]);
        cases.push([/exchange_duplicate_key/,modify(file,(m,h,i)=>m.items.push({kind:'deletion',type:wire,
            ref:i.ref,change_id:i.change_id}))]);
        cases.push([/exchange_invalid_json/,file.replace('"text$":','"text$":"shadow","text$":')]);
        unchanged(b,'T14 reject malformed fields, source domains, duplicate item identifiers',()=>{
            for (const [i,[error,packet]] of cases.entries()) {
                assert.notEqual(packet,file);
                try { b.import(packet,{error}); }
                catch (e) { throw new Error('Case '+i+' '+error+' '+e.message,{cause:e}); }
            }
        });
        assert.equal(b.import(file).applied,1);
        checkFull(b,convert(b,wire,w),foreign,x,true);
        ack(a,b,1);
        evidence(b,'T14 malformed cases rejected before accepting the original',{count:cases.length,file:hash(file)});
    });
}

export async function typeValues(t) {
    await pair(t,async(a,b)=>{
        const names=e=>[e.domains[party],tid(e,'amount'),''];
        assert.equal(a.domains[party],b.domains[property]);
        assert.notEqual(names(a)[1],names(b)[1]);
        const x=newRef(a,party),refs=[a.write(property,{'-2':'Reference','-5':names(a)[0]}),
            a.write(property,{'-2':'Numeric','-5':names(a)[1]})];
        const value={1:'A',2:x,3:names(a),4:[x,house(a),empty(a,party)],5:['001','','A'],6:1};
        a.rows(nested,[{1:'A',2:{...value,7:''}},{1:'B',2:{...value,7:names(a)[1]}}]);
        const packet=a.export();
        const verify=(e,file)=>{
            assert.equal(body(file).length,4);
            assert.deepEqual(byLabel(file,'Reference').data.type$,typeName(party));
            assert.deepEqual(byLabel(file,'Numeric').data.type$,typeName('amount'));
            const actual=body(file).filter(v=>v.type===nested);
            assert.equal(actual.length,2);
            for (const row of actual) {
                const id=convert(e,party,x);
                assert.deepEqual(row.rows,[{org$:row.filter.org$,info$:{unit$:'A',partner$:id,
                    known$:[typeName(party),typeName('amount'),typeName('')],
                    parties$:[id,{$predefined:'house$'},empty(e,party)],codes$:value[5],
                    selected$:typeName(row.filter.org$==='A'?'':'amount'),
                    mode$:{$sysEnum:'sys_allowed_message_no',$value:'next$'}}}]);
            }
        };
        verify(a,packet);
        const check=e=>{
            const [ref,num]=names(e);
            for (const [i,expected] of [ref,num].entries())
                assert.equal(entry(e,property,convert(e,property,refs[i])).type$,expected);
            e.check(`(SELECT count(*)=2 AND bool_and((info$).known$::text[]=ARRAY[${lit(ref)},${lit(num)},'']
                AND (info$).selected$=CASE org$ WHEN 'A' THEN '' ELSE ${lit(num)} END AND (info$).mode$=1
                AND (info$).partner$=${lit(convert(e,party,x))}) FROM test_nested)`);
        };
        check(a);
        unchanged(b,'T31 reject unknown/forbidden classes, physical type tokens, invalid enum, incomplete object',()=>{
            const failure=(edit,error)=>b.import(modify(packet,m=>{
                edit(m.items.find(i=>i.type===property).data,m.items.find(i=>i.type===nested).rows[0].info$);
            }),{error});
            for (const wrong of [typeName('not_in_model'),typeName('test_wire'),typeName('test_line'),typeName('test_property')]) {
                failure(d=>d.type$=wrong,/exchange_(?:type_choice|unknown_name)/);
            }
            failure(d=>d.type$=names(a)[0],/exchange_type_token/);
            failure((_d,v)=>v.known$[0]=typeName('test_nested'),/exchange_(?:type_choice|unknown_name)/);
            failure((_d,v)=>v.known$[0]=typeName('not_in_model'),/exchange_unknown_name/);
            failure((_d,v)=>v.mode$=1,/exchange_system_enum/);
            failure((_d,v)=>v.mode$.$value='bad$',/exchange_system_enum/);
            failure((_d,v)=>v.mode$.$sysEnum='sys_conflict_mode',/exchange_system_enum/);
            failure((_d,v)=>delete v.partner$,/exchange_missing_field/);
            failure((_d,v)=>v.parties$[0]=convert(b,party,x),/exchange_source_domain/);
        });
        assert.equal(b.import(packet).applied,4);
        check(b);
        manual(b,{table:property,keys:refs.map(id=>({ref:convert(b,property,id)}))});
        manual(b,{table:nested,keys:['A','B'].map(org$=>({filter:{org$}}))});
        const back=b.export();
        verify(b,back);
        assert.equal(a.import(back).applied,4);
        check(a);
        ack(b,a,4);
        const emptyType=a.write(property,{'-2':'Undefined','-5':''},true);
        const optional=a.export();
        assert.deepEqual(byLabel(optional,'Undefined').data.type$,typeName(''));
        assert.equal(b.import(optional).applied,1);
        assert.equal(entry(b,property,convert(b,property,emptyType)).type$,'');
        evidence(a,'T31 remapped type names, nested lists, empty optional type and system enum',
            {refA:names(a)[0],otherB:b.domains[property],refB:names(b)[0],numA:names(a)[1],numB:names(b)[1],
                forward:hash(packet),back:hash(back)});
    });
}

export async function fidelity(t) {
    await pair(t,async(a,b)=>{
        const marker=partner(b,'Marker');
        assert.equal(a.import(b.export()).applied,1);
        const x=newRef(a,party);
        const w=a.write(wire,{...sample(a,x),'-2':'0012'}),q=convert(b,wire,w);
        a.rows('test_rates',[{1:'A',2:'X',3:12.50},{1:'A',2:'Y',3:0}]);
        const packet=a.export();
        const rates=element(packet,'test_rates');
        assert.deepEqual(rates.rows,[{org$:'A',key_code$:'X',value$:12.5},{org$:'A',key_code$:'Y',value$:0}]);
        const state=b.state();
        assert.equal(state.ack,0);
        assert.equal(JSON.parse(packet).header.received_no,1);
        b.flag('before_write',{table:wire,deny:true});
        unchanged(b,'T30 T61 refused object rolls back receipt',()=>b.import(packet,{error:/exchange_object_refused/}));
        assert.deepEqual(b.state(),state);
        assert.equal(queue(b,party)[0].ref$,marker);
        b.resetFlags();
        for (const [rewrite,value] of [['description','12'],['line','12'],['order',null]]) {
            b.flag('before_write',{table:wire,rewrite,value});
            const applied=b.import(rewrite==='description'?packet:a.export());
            assert.deepEqual([applied.applied,applied.removed],[2,rewrite==='description'?1:0]);
            const row=entry(b,wire,q);
            assert.equal(row.description$,rewrite==='description'?'12':'0012');
            const lines=row.lines$.map(v=>v.text$);
            assert.deepEqual(lines,rewrite==='order'?['','0012']:[rewrite==='line'?'12':'0012','']);
            b.resetFlags();
            evidence(b,'T30 T61 BeforeWrite rewrote '+rewrite,{applied,description:row.description$,lines});
        }
        // A new representation of the same numeric and a reversible map of
        // the referred object's identity preserve meaning, including order.
        b.flag('before_write',{table:wire,rewrite:'line',value:'0012'});
        const repeated=a.export();
        const same=repeated.replace('10.22','10.22000');
        assert.notEqual(repeated,same);
        const result=b.import(same);
        assert.equal(result.removed,0);
        assert.equal(result.applied,2);
        checkFull(b,q,convert(b,party,x),x,true);
        assert.equal(entry(b,wire,q).description$,'0012');
        assert.equal(convert(a,party,entry(b,wire,q).partner$),x);
        b.check(`(SELECT count(*)=2 AND sum(value$)=12.50 FROM test_rates)`);
        b.resetFlags();
        ack(a,b,2);
        a.rows('test_rates',[{1:'A',2:'X'},{1:'A',2:'Y'}],'delete');
        const clear=a.export();
        assert.deepEqual(element(clear,'test_rates').rows,[]);
        assert.equal(b.import(clear).applied,1);
        b.check('NOT EXISTS(SELECT FROM test_rates)');
        ack(a,b,1);
        evidence(a,'T30 T61 T14 same number, reversible UUID translation, all rows and their order preserved',
            {packet:hash(same),cleared:hash(clear),ack:result.ack});
    });
}

export async function preferences(t) {
    await pair(t,async(a,b)=>{
        const read=e=>JSON.parse(e.sql('SELECT to_jsonb(t) FROM test_settings t;'));
        const [ma,sb]=[read(a),read(b)];
        assert.notEqual(ma.description$,sb.description$);
        assert.notEqual(ma.ref$,sb.ref$);
        const verify=(e,note,enabled)=>{
            const row=read(e);
            assert.equal(row.description$,e===a?ma.description$:sb.description$);
            assert.equal(row.note$,note);
            assert.equal(row.enabled$,enabled);
            assert.equal(row.ref$,e===a?ma.ref$:sb.ref$);
        };
        for (const [sender,recipient,text,enabled] of [[a,b,'Local',true],[b,a,'Remote',false],[a,b,'',false]]) {
            const id=read(sender).ref$;
            assert.equal(sender.write(settings,{'-1':id,'-2':read(sender).description$,1:text,2:enabled},true),id);
            verify(sender,text,enabled);
            const outgoing=sender.export();
            const item=element(outgoing,settings);
            assert.deepEqual(item.ref,{$settings:true});
            assert.deepEqual(item.data,{note$:text,enabled$:enabled});
            if (text==='Local') {
                unchanged(recipient,'T33 no local caption, erasure or arbitrary UUID for settings',()=>{
                    recipient.import(modify(outgoing,(m,h,i)=>i.data.description$='Not local'),{error:/exchange_extra_field/});
                    recipient.import(modify(outgoing,(m,h,i)=>i.ref=id),{error:/exchange_settings_reference/});
                    recipient.import(modify(outgoing,(m,h,i)=>{i.kind='deletion';delete i.data}),{error:/exchange_protected_deletion/});
                });
                unchanged(sender,'T15 settings cannot be deleted locally either',()=>sender.run(`
                    DO $verify$
                    DECLARE ctx a_ctx:=pg_temp.lab_ctx(); data test_settings; res a_result; removed boolean; mode boolean;
                    BEGIN
                        SELECT * INTO STRICT data FROM test_settings;
                        FOREACH mode IN ARRAY ARRAY[false,true] LOOP
                            res:=(false,'{}',false)::a_result;
                            CALL a_call_delete_obj(ctx,res,data,removed,mode);
                            IF res.failed IS NOT TRUE OR removed IS NOT FALSE OR
                                res.msg::text NOT LIKE '%single Settings record cannot be deleted%'
                            THEN RAISE EXCEPTION 'Missing deliberate settings protection'; END IF;
                        END LOOP;
                    END $verify$;`));
            }
            assert.equal(recipient.import(outgoing).applied,1);
            verify(recipient,text,enabled);
            const before=events(recipient,settings,read(recipient).ref$);
            assert.equal(recipient.import(sender.export()).applied,1);
            assert.equal(events(recipient,settings,read(recipient).ref$).length,before.length+2);
            verify(recipient,text,enabled);
            ack(sender,recipient,1);
            sender.publish();
            recipient.publish();
            verify(sender,text,enabled);
            verify(recipient,text,enabled);
            evidence(sender,'T15 T33 one settings object preserved through publication',
                {sender:sender.side,captions:[ma.description$,sb.description$],file:hash(outgoing)});
        }
    });
}
