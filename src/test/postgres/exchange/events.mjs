import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pair,third,json} from './lab.mjs';
import {events,partner,byRef,fields,pick,queue,rowFor,unchanged,evidence,manual,cancelWrite,convert} from './checks.mjs';

const partnerType='test_partner';
const sort=v=>[...v].sort();
const set=(actual,expected)=>assert.deepEqual(sort(actual),sort(expected));
const filtered=(ref,table=partnerType)=>({filter:pick(table,ref)});
const withNode=(e,include=true)=>({node:e.address,plan:e.plan,include});
const effect=(e,event,recipients,table=partnerType)=>e.flag(event,{table,recipients});
const clear={clear:true};
const noAuto={auto:false};

function inspect(e,table,ref) {
    const pair=events(e,table,ref);
    assert.deepEqual(pair.map(v=>v.event),['before_write','on_write']);
    assert.deepEqual(pair[0].current,pair[1].initial);
    return pair;
}

export async function recipients(t) {
    await pair(t,(a,b)=>third(b,async(r,c,s,u)=>{
        const [A,B,S]=[b.address,r.address,s.address];
        const all=[A,B,S],sender={plan:b.plan,sender:true};
        const observations={};
        for (const load of [false,true]) {
            const name=load?'LOAD':'ORDINARY';
            const ref=partner(b,name,name,undefined,load);
            const [before,on]=inspect(b,partnerType,ref);
            assert.equal(before.initial.load_mode,load);
            assert.equal(before.current.sender,null);
            assert.equal(on.pending,0);
            set(before.initial.recipients,all);
            set(byRef(b,ref).map(q=>q.node_ref$),all);
        }
        for (const [name,before,on,atEnd,recorded] of [
            ['SEND',[],[],all,[B,S]],
            ['AUTOSENDER',[sender,sender],[],all,[B,S]],
            ['CUT',[withNode(r,false)],[],[A,S],[S]],
            ['OWCUT',[],[withNode(r,false)],[A,S],[S]],
            ['MANUALSENDER',[noAuto,sender,sender],[],[A],[]],
            ['EMPTY',[clear],[],[],[]],
            ['RETAIN_EXPLICIT',[withNode(s),withNode(s),noAuto],[],[S],[S]],
            ['DISABLED',[noAuto],[],[],[]],
            ['NO_REFILL',[withNode(r,false),{auto:true}],[],[A,S],[S]],
            ['DENYAUTO',[withNode(r)],[],[B],[B]],
            ['DENYMANUAL',[noAuto,withNode(r)],[],[B],[B]]
        ]) {
            const table=name.startsWith('DENY')?'manual_item':partnerType;
            const x=a.write(table,fields(name));
            if (table==='manual_item') manual(a,{table,keys:[{ref:x}]});
            const y=convert(b,table,x);
            effect(b,'before_write',before,table);
            effect(b,'on_write',on,table);
            const packet=a.export(filtered(x,table));
            assert.equal(b.import(packet).applied,1);
            const [start,end]=inspect(b,table,y);
            assert.equal(start.initial.sender,A);
            assert.equal(end.current.sender,A);
            assert.equal(end.current.sender_plan,b.plan);
            assert(start.initial.load_mode);
            assert.equal(end.current.auto_fill,!before.includes(noAuto));
            if (table===partnerType) assert.equal(end.pending,0);
            set(start.initial.recipients,table===partnerType?all:[]);
            set(end.current.recipients,atEnd);
            set(byRef(b,y,table).map(q=>q.node_ref$),recorded);
            observations[name]={initial:start.initial.recipients.length,final:atEnd.length,
                queue:recorded.map(n=>n===A?'A':n===B?'B':'S')};
            b.resetFlags();
        }
        evidence(b,'T05 LAB-06..09 recipient lists before sender exclusion',observations);

        const pending=a.export(filtered(partner(a,'Refusal')));
        unchanged(b,'T05 EXPLICITME, wrong plan, exception and handler refusal',()=>{
            for (const [option,error] of [
                [{recipients:[{plan:b.plan,self:true}]},/exchange_unavailable_recipient/],
                [{recipients:[{plan:s.plan,node:A}]},/exchange_unknown_node/],
                [{boundary:'error'},/Private handler detail/],
                [{deny:true},/Fixture refused change|exchange_write/]
            ]) {
                b.flag('on_write',{...option,table:partnerType});
                b.refuse("pg_temp.write_obj('test_partner',"+json(fields('RefusalTest'))+")",error);
                b.import(pending,{error:/exchange_object_refused/});
                b.resetFlags();
            }
        });
        assert.equal(b.import(pending).applied,1);
        b.check('NOT EXISTS(SELECT FROM a_exchange_scope) AND NOT EXISTS(SELECT FROM a_exchange_context)');
        const source=partner(a,'X'),sourceHere=convert(b,partnerType,source);
        const independent={action:'save',table:partnerType,fields:fields('Z')};
        const body=a.export(filtered(source));
        b.flag('before_write',{ref:sourceHere,nested:[independent],recipients:[withNode(r,false)]});
        b.flag('on_write',{ref:sourceHere,deny:true});
        unchanged(b,'T05 nested Z rolls back on outer refusal',()=>b.import(body,{error:/exchange_object_refused/}));
        b.resetFlags('on_write');
        assert.equal(b.import(body).applied,1);
        const z=b.sql("SELECT ref$ FROM test_partner WHERE code$='Z';");
        const [zBefore]=inspect(b,partnerType,z);
        assert.equal(zBefore.initial.sender,null);
        assert.equal(zBefore.initial.load_mode,false);
        set(zBefore.initial.recipients,all);
        set(byRef(b,z).map(q=>q.node_ref$),all);
        set(byRef(b,sourceHere).map(q=>q.node_ref$),[S]);
        b.resetFlags();
        evidence(b,'T05 nested Z has independent context, X and Z committed together',
            {x:sourceHere,z,channels:[b.cycle,r.cycle,s.cycle]});

        const p=partner(a,'Prior','Source');
        const prior=convert(b,partnerType,p);
        assert.equal(partner(b,'Prior','Local',prior),prior);
        const issued=[b,r,s].map(e=>e.export(filtered(prior)));
        const numbered=byRef(b,prior);
        assert.equal(numbered.length,3);
        assert(numbered.every(q=>q.message_no$===1));
        effect(b,'before_write',[clear]);
        partner(b,'Prior','Local without new registrations',prior);
        assert.deepEqual(byRef(b,prior),numbered);
        assert.equal(b.import(a.export(filtered(p))).applied,1);
        const transit=numbered.filter(q=>q.node_ref$!==A);
        assert.deepEqual(byRef(b,prior),transit);
        assert.equal(s.export({request:null,retry:1}),issued[2]);
        const selected=byId(s.export(filtered(prior)),prior);
        assert.equal(selected.data.description$,'Source');
        assert.equal(selected.change_id,numbered.find(q=>q.node_ref$===S).change_id$);
        assert.deepEqual(byRef(b,prior),transit);
        effect(b,'before_write',[clear,withNode(r)]);
        partner(b,'Prior','Only B',prior);
        const after=byRef(b,prior);
        const at=(rows,id)=>rows.find(q=>q.node_ref$===id);
        assert.equal(at(after,A),undefined);
        assert.deepEqual(at(after,S),at(numbered,S));
        assert.equal(at(after,B).message_no$,null);
        assert.notEqual(at(after,B).change_id$,at(numbered,B).change_id$);
        evidence(b,'T06 three pre-numbered entries, empty list then sender accept then explicit B',
            {before:numbered.map(q=>q.change_id$),after:after.map(q=>[q.change_id$,q.message_no$])});
    },{both:true}));
}

function byId(body,ref) {
    const item=JSON.parse(body).items.find(v=>v.ref===ref);
    assert(item);
    return item;
}
const hidden=e=>e.sql("UPDATE app_user SET description$='Hidden' WHERE ref$=(SELECT id FROM a_auth_user WHERE email='1@localhost');");
const visible=e=>e.sql("UPDATE app_user SET description$='Owner' WHERE ref$=(SELECT id FROM a_auth_user WHERE email='1@localhost');");

export async function exclude(t) {
    await pair(t,async (a,b)=>{
        for (const mode of ['first','cancel','issued']) {
            const ref=partner(a,mode,'10');
            const record=rowFor(a,ref);
            const req={request:randomUUID(),...filtered(ref)};
            const opts={...req,dictionary:a.dictionary()};
            const number=a.state().sent+1;
            if (mode==='cancel') {
                cancelWrite(a,opts);
                assert.equal(a.state().sent,number-1);
                assert.equal(rowFor(a,ref).message_no$,number);
            }
            const original=mode==='issued'?a.export(opts):null;
            const issued=rowFor(a,ref);
            effect(a,'on_write',[withNode(a,false)]);
            partner(a,mode,'20',ref);
            a.resetFlags();
            assert.deepEqual(rowFor(a,ref),issued);
            hidden(a);
            unchanged(a,'T06 EX7-06 access lost '+mode,()=>a.export({...opts,error:/exchange_access_denied/}));
            visible(a);
            if (original) {
                assert.equal(byId(original,ref).data.description$,'10');
                const now=a.export(filtered(ref)),current=byId(now,ref);
                assert.equal(current.data.description$,'20');
                assert.equal(current.change_id,record.change_id$);
                assert.deepEqual(rowFor(a,ref),issued);
                assert.equal(a.export(opts),original);
                manual(a,{table:partnerType,keys:[{ref}]});
                assert.equal(rowFor(a,ref).message_no$,null);
                assert.notEqual(rowFor(a,ref).change_id$,record.change_id$);
                assert.equal(a.export(opts),original);
                evidence(a,'T06 same registration, new file reads current value, old file immutable',
                    {original:byId(original,ref),current,first:issued.message_no$,manual:rowFor(a,ref)});
                assert.equal(b.import(original).number,number);
                partner(a,mode,'30',ref);
                const next=rowFor(a,ref);
                assert.notEqual(next.change_id$,record.change_id$);
                assert.equal(next.message_no$,null);
                assert.equal(a.import(b.export()).ack,number);
                assert.deepEqual(rowFor(a,ref),next);
                const fresh=a.export();
                assert.equal(byId(fresh,ref).data.description$,'30');
                assert.equal(b.import(fresh).applied,1);
            } else {
                const body=a.export(opts);
                const actual=byId(body,ref);
                assert.equal(actual.change_id,record.change_id$);
                assert.equal(actual.data.description$,'20');
                assert.equal(JSON.parse(body).header.message_no,number);
                assert.equal(b.import(body).applied,1);
                evidence(a,'T06 EX7-06 '+mode+' retained registration carries current value',
                    {original:record.change_id$,actual:actual.change_id,value:actual.data.description$,number});
            }
            assert.equal(a.import(b.export()).removed,1);
            assert.equal(rowFor(a,ref),undefined);
        }
    });
}
