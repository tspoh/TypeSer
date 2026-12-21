import assert from 'node:assert/strict';
import {lit} from './stand.mjs';
import {pair,json} from './lab.mjs';
import {partner,fields,convert,events,queue,pick,unchanged,hash,evidence,noRight,grantRight,manual} from './checks.mjs';
import {modify,refusal} from './boundary.mjs';
import {body,element} from './sets.mjs';
import {party,folder,wire,empty,house,newRef,entry} from './wire.mjs';
import {strict} from './presence.mjs';

const object=(code,owner,group,ref,other={})=>fields(code,code,ref,{'-7':group,'-8':owner,...other});
const local=(e,id)=>convert(e,folder,id);
const folderQueue=e=>queue(e,folder).map(r=>r.ref$);
const ack=(a,b,n)=>assert.equal(a.import(b.export()).removed,n);
export async function forwardParent(t) {
    await pair(t,async(a,b)=>{
        for (const [s,r] of [[a,b],[b,a]]) {
            const owner=newRef(s,party);
            const top=newRef(s,folder);
            const low=s.write(folder,object(s.side+'I',owner,false,undefined,{'-6':top}),true);
            const child=local(r,low),parent=local(r,top);
            const toOwner=convert(r,party,owner);
            const first=s.export({filter:pick(folder,low)});
            const n=JSON.parse(first).header.message_no;
            assert.equal(body(first).length,1);
            assert.equal(element(first,folder).data.parent$,top);
            assert.notEqual(top,parent);
            assert.notEqual(owner,toOwner);
            const fail=(file,error)=>r.import(file,{error});
            unchanged(r,'T38 wrong parent or owner domain, no state transition in next '+s.side,()=>{
                for (const wrong of [parent,empty(r,folder),convert(s,party,top)]) {
                    fail(modify(first,(m,h,i)=>i.data.parent$=wrong),/exchange_source_domain/);
                }
                fail(modify(first,(m,h,i)=>i.data.owner$=toOwner),/exchange_source_domain/);
                fail(modify(first,(m,h,i)=>i.data.owner$=empty(s,folder)),/exchange_source_domain/);
            });
            assert.equal(r.import(first).applied,1);
            const saved=entry(r,folder,child);
            assert.equal(saved.parent$,parent);
            assert.equal(saved.owner$,toOwner);
            const original=events(r,folder,child);
            assert.deepEqual(original.map(z=>z.event),['before_write','on_write']);
            assert.deepEqual(folderQueue(r),[]);
            assert.equal(r.state().received,n);
            ack(s,r,1);
            assert.deepEqual(folderQueue(s),[]);
            evidence(s,'T29 T38 next stores the child and original translated references',
                {side:s.side,n,source:top,receiver:parent,first:JSON.parse(first),calls:original,saved});
        }
    },strict);
}

// A single owner has a typed empty reference. A reference union can
// represent both Undefined and the empty reference of a specific type.
export async function emptyOwners(t) {
    for(const unionOwner of [false,true]) await pair(t,(a,b)=>{
        const inputs=[];
        for(const group of [false,true]) for(const explicit of [false,true]) {
            const code=(group?'G':'I')+Number(explicit);
            const owner=explicit?empty(a,party):undefined;
            const data=object(code,owner,group);
            a.refuse(`pg_temp.write_obj(${lit(folder)},${json(data)},false)`,/Owner must be filled/);
            const ref=a.write(folder,data,true);
            const expected=e=>unionOwner&&!explicit?null:empty(e,party);
            assert.equal(entry(a,folder,ref).owner$,expected(a));
            inputs.push({ref,group,explicit,source:expected(a),dest:expected(b)});
        }
        const packet=a.export();
        assert.equal(body(packet).length,inputs.length);
        for(const {ref,source} of inputs) {
            const item=body(packet).find(v=>v.ref===ref);
            assert.deepEqual(item.data.owner$,unionOwner&&source?{$type:party,$ref:source}:source);
        }
        unchanged(b,'Owner type must be in the declared domain',()=>{
            const bad=modify(packet,(m,h,i)=>i.data.owner$=unionOwner?{$type:folder,$ref:empty(a,folder)}:empty(a,folder));
            b.import(bad,{error:/exchange_union_member|exchange_source_domain/});
        });
        assert.equal(b.import(packet).applied,inputs.length);
        for(const {ref,group,dest} of inputs) {
            const id=local(b,ref);
            const row=entry(b,folder,id);
            assert.equal(row.owner$,dest);
            assert.equal(row.is_group$,group);
            assert.deepEqual(events(b,folder,id).map(v=>[v.event,v.load_mode,v.initial.sender]),
                [['before_write',true,b.address],['on_write',true,b.address]]);
        }
        assert.deepEqual(folderQueue(b),[]);
        ack(a,b,inputs.length);
        assert.deepEqual(folderQueue(a),[]);
        evidence(a,'Empty owner on items and folders',{unionOwner,inputs,packet});
    },{left:{unionOwner,numbers:'next'},right:{unionOwner,numbers:'next'}});
}

export async function hierarchyCycles(t) {
    await pair(t,async(a,b)=>{
        const o=house(a),x=newRef(a,folder),y=newRef(a,folder);
        const refA=local(b,x),refB=local(b,y);
        a.write(folder,object('A',o,true,x,{3:y}),true);
        a.write(folder,object('B',o,true,y,{3:x,'-6':x}),true);
        const first=a.export();
        assert.equal(b.import(first).applied,2);
        assert.equal(entry(b,folder,refA).other$,refB);
        assert.equal(entry(b,folder,refB).other$,refA);
        for(const ref of [refA,refB]) assert.equal(events(b,folder,ref).length,2);
        assert.equal(entry(b,folder,refA).parent$,empty(b,folder));
        partner(b,'Pending');
        assert.equal(a.import(b.export()).removed,2);
        a.write(folder,object('A',o,true,x,{3:y,'-6':y}),true);
        const second=a.export();
        assert.equal(body(second).length,1);
        const number=JSON.parse(second).header.received_no;
        assert(number>b.state().ack);
        b.flag('before_write',{table:folder,strict_parent:true});
        unchanged(b,'T29 explicit prohibition of cycle before EndRead, ACK unchanged',()=>{
            b.import(second,{error:/exchange_object_refused/});
        });
        b.resetFlags();
        unchanged(b,'T29 deny a change from folder to item',()=>{
            b.import(modify(second,(m,h,i)=>Object.assign(i.data,{is_group$:false,item_note$:'',
                item_partner$:empty(a,party),item_lines$:[],folder_note$:null,folder_partner$:null})),
                {error:/exchange_object_refused/});
        });
        const result=b.import(second);
        assert.equal(result.removed,1);
        assert.equal(result.ack,number);
        assert.equal(result.applied,1);
        assert.equal(entry(b,folder,refA).parent$,refB);
        assert.equal(entry(b,folder,refB).parent$,refA);
        assert.equal(events(b,folder,refB).length,2);
        ack(a,b,1);
        manual(b,{table:folder,keys:[{ref:refA},{ref:refB}]});
        noRight(b,'read');
        b.export({error:/exchange_access_denied/});
        grantRight(b,'read');
        const sent=b.export();
        assert.deepEqual(body(sent).map(i=>i.ref).sort(),[refA,refB].sort());
        evidence(b,'T29 linked records loaded when configuration allows them',
            {items:body(sent),ack:number});
    });
}

export async function sameCode(t) {
    await pair(t,async(a,b)=>{
        const code='Q0042';
        const x=partner(a,code,'First'),y=partner(b,code,'Second');
        const ax=x,ay=convert(a,party,y),bx=convert(b,party,x),by=y;
        assert.notEqual(ax,ay);
        const next=e=>e.value(`a_next_object_code(pg_temp.tid('test_partner'),'{}'::jsonb,'Q',4)`);
        const check=(e,m,n)=>{
            const original=entry(e,party,m),other=entry(e,party,n);
            assert.deepEqual([original.code$,other.code$],[code,code]);
            assert.deepEqual([original.description$,other.description$],['First','Second']);
            e.check(`(SELECT check_unique FROM a_type_map WHERE type_name='test_partner')
                AND (SELECT count(*)=2 AND count(DISTINCT (series_id,scope_key))=1 FROM a_object_number
                    WHERE object_ref IN (${lit(m)},${lit(n)}) AND code_text=${lit(code)})`);
            assert.equal(next(e),'Q0043');
            unchanged(e,'T44 ordinary input rejects duplicate in the same series',()=>{
                e.refuse(`pg_temp.write_obj('test_partner',${json(fields(code,'Third'))})`,/Object code is already in use/);
            });
        };
        const file=a.export();
        const previous=b.state();
        b.flag('before_write',{table:party,strict_code:true});
        unchanged(b,'T44 strict policy rejects same code before ACK without merging',()=>{
            b.import(file,{error:/exchange_object_refused/});
        });
        assert.deepEqual(b.state(),previous);
        b.resetFlags();
        assert.equal(b.import(file).applied,1);
        const calls=events(b,party,bx);
        unchanged(b,'T44 greater refuses an already read number',()=>b.import(file,{error:/exchange_old_number/}));
        assert.equal(b.import(a.export()).applied,1);
        assert.equal(events(b,party,bx).length,calls.length+2);
        check(b,bx,by);
        const back=b.export();
        assert.equal(a.import(back).applied,1);
        ack(b,a,1);
        check(a,ax,ay);
        partner(a,next(a),'Third');
        assert.equal(b.import(a.export()).applied,1);
        ack(a,b,1);
        assert.equal(next(a),'Q0044');
        assert.equal(next(b),'Q0044');
        evidence(a,'T44 two IDs one code, explicit refusal or ordinary load and synchronized series',
            {x,y,code,forward:hash(file),back:hash(back),next:next(a)});
    });
}

function shape(kind,partnerRef) {
    return kind?{folder_note$:'folder',folder_partner$:partnerRef,item_lines$:null,item_note$:null,item_partner$:null}:
        {folder_note$:null,folder_partner$:null,item_lines$:[],item_note$:'item',item_partner$:partnerRef};
}

export async function applicability(t) {
    await pair(t,async(a,b)=>{
        const f=a.write(folder,object('Folder',house(a),true,undefined,{2:'folder',5:house(a)}));
        const i=a.write(folder,object('Item',house(a),false,undefined,{1:'item',4:house(a),6:[],'-6':f}));
        for (const [s,r] of [[a,b],[b,a]]) {
            const src=local(s,f),dst=local(r,f);
            if (s===b) manual(s,{table:folder,keys:[{ref:src},{ref:local(s,i)}]});
            const file=s.export();
            const rows=body(file);
            assert.equal(rows.length,2);
            for (const item of rows) {
                const data=item.data;
                assert.deepEqual(data,{...data,...shape(item.ref===src,{$predefined:'house$'})});
            }
            const mutate=(group,edit)=>modify(file,m=>edit(m.items.find(v=>v.data.is_group$===group).data));
            unchanged(r,'T14 T15 T59 EX7-12 null is required only in inapplicable positions '+r.side,()=>{
                for (const [group,key,value] of [[true,'item_lines$',[]],[true,'item_note$',''],
                    [true,'item_partner$',empty(s,party)],[false,'folder_note$',''],
                    [false,'folder_partner$',{$predefined:'house$'}]]) {
                    r.import(mutate(group,d=>d[key]=value),{error:/exchange_inapplicable_field/});
                    r.import(mutate(group,d=>delete d[key]),{error:/exchange_missing_field/});
                }
                r.import(mutate(false,d=>d.item_lines$=null),{error:/exchange_list/});
            });
            assert.equal(r.import(file).applied,2);
            for (const ref of [f,i]) {
                const row=entry(r,folder,local(r,ref));
                assert.deepEqual(row,{...row,...shape(local(r,ref)===dst,house(r))});
            }
            assert.equal(r.import(s.export()).applied,2);
            ack(s,r,2);
            evidence(s,'EX7-12 explicit inapplicable null, applicable empty list or reference, round trip',
                {sender:s.side,file:hash(file)});
        }
        const folderB=local(b,f);
        const oldRows=[{1:house(b),2:empty(b,'payment_kind'),3:empty(b,b.plan),4:10,5:'Old row'}];
        unchanged(b,'Catalog fields are unavailable on the opposite kind even in load',()=>{
            for(const [group,id,wrong] of [[true,folderB,{1:''}],[true,folderB,{4:empty(b,party)}],
                [true,folderB,{6:[]}],[true,folderB,{6:oldRows}],[false,local(b,i),{5:house(b)}]]){
                const inconsistent=object(group?'Folder':'Item',house(b),group,id,wrong);
                b.value(`pg_temp.write_obj('test_folder',${json(inconsistent)},true)`,
                    {error:/is unavailable for this kind/});
            }
        });
        // An existing installation can still contain historical fields.
        // Seed the fixture outside the writer, then use normal registration.
        b.sql(`UPDATE test_folder SET item_note$='Legacy' WHERE ref$=${lit(folderB)};`);
        manual(b,{table:folder,keys:[{ref:folderB}]});
        assert.equal(entry(b,folder,folderB).item_note$,'Legacy');
        unchanged(b,'EX7-12 refuse historical inapplicable data before issue',()=>{
            b.export({error:/exchange_inapplicable_field/});
        });
        a.write(folder,object('Folder',house(a),true,f,{2:'Fresh',5:house(a)}),true);
        const update=a.export();
        assert.equal(b.import(update).applied,1);
        assert.equal(entry(b,folder,folderB).folder_note$,'Fresh');
        assert.equal(entry(b,folder,folderB).item_note$,null);
        ack(a,b,1);
        for (const ref of [i,f]) assert.equal(a.remove(folder,ref),'t');
        assert.equal(b.import(a.export()).deleted,2);
        ack(a,b,2);
        b.check('NOT EXISTS(SELECT FROM test_folder)');
    });
}
