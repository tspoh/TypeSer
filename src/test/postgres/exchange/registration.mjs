import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {lit} from './stand.mjs';
import {admin,pair,third,json,fixture,ids} from './lab.mjs';
import {standalone} from './locks/controls.mjs';
import {partner,fields,byRef,rowFor,events,cancelWrite,readPhases,manual,pick,noRight,grantRight,convert,queue,
    unchanged,hash,evidence} from './checks.mjs';

const object='test_partner', deny='manual_item';
const target=(ref,table=object)=>({table,keys:[{ref}]});
const filter=(ref,table=object)=>({filter:pick(table,ref)});
const one=(body,ref)=>JSON.parse(body).items.find(x=>x.ref===ref);
const value=(e,ref,table=object)=>e.sql(`SELECT description$ FROM ${table} WHERE ref$=${lit(ref)};`);
const registered=(e,ref,table=object)=>`a_exchange_is_change_recorded(${admin},${e.p},${e.remote},
    ${lit(table)},${json({ref})})`;

export async function noHistory(t) {
    await pair(t,async(a,b)=>{
        const ref=convert(a,object,randomUUID());
        const options=target(ref);
        noRight(a,'absent');
        unchanged(a,'T04 T39 absent key requires explicit authorization even for lookup and cleanup',()=>{
            manual(a,{...options,error:/exchange_access_denied/});
            manual(a,{...options,erase:true,error:/exchange_access_denied/});
            a.refuse(registered(a,ref),/exchange_access_denied/);
        });
        grantRight(a,'absent');
        a.check('NOT '+registered(a,ref));
        manual(a,{...options,erase:true});
        manual(a,options);
        a.check(registered(a,ref));
        noRight(a,'absent');
        unchanged(a,'T39 stored absent key requires authorization on every path',()=>{
            manual(a,{...options,erase:true,error:/exchange_access_denied/});
            a.export({error:/exchange_access_denied/});
            a.refuse(registered(a,ref),/exchange_access_denied/);
        });
        grantRight(a,'absent');
        const packet=a.export();
        assert.equal(one(packet,ref).kind,'deletion');
        noRight(a,'absent');
        unchanged(a,'T39 absent key not disclosed by retry',()=>a.export({request:null,retry:1,error:/exchange_access_denied/}));
        grantRight(a,'absent');
        assert.equal(a.export({request:null,retry:1}),packet);
        assert.equal(b.import(packet).deleted_noop,1);
        assert.equal(a.import(b.export()).removed,1);
        manual(a,options);
        a.check(registered(a,ref));
        manual(a,{...options,erase:true});
        a.check('NOT '+registered(a,ref));
        evidence(a,'T04 T39 authorized tombstone can be registered again after ACK',{sha256:hash(packet)});
    });
}

// One SelectChanges call combines keys of the same form. Its empty
// array has the same effect on the queue as omitting the filter.
export async function arrayFilters(t) {
    await pair(t,(a,b)=>{
        const table=object;
        const x=partner(a,'X'),y=partner(a,'Y');
        const one={ref:x},two={ref:y};
        const by=(...keys)=>({type:table,keys});
        const type={type:table};
        const observations=[];
        const inputs=[
            ['same',[by(one,one)],[x]],['one',[by(one)],[x]],
            ['two',[by(two,one)],[x,y]],['mixed',[by(one,two,one)],[x,y]],
            ['separate',[by(one),by(two),by(one)],[x,y]],
            ['same_type',[type,type],[x,y]],['empty',[],[x,y]]
        ];
        for(const [index,[op,filter,refs]] of inputs.entries()) {
            manual(a,{table,keys:[one,two]});
            const request=randomUUID();
            const packet=a.export({request,filter});
            const body=JSON.parse(packet);
            const n=index+1;
            assert.equal(body.header.message_no,n);
            assert.deepEqual(body.items.map(i=>i.ref).sort(),refs.toSorted());
            const received=b.import(packet);
            assert.equal(received.applied,refs.length);
            const registered=queue(a,table);
            assert.equal(registered.length,2);
            for(const row of registered)assert.equal(row.message_no$,refs.includes(row.ref$)?n:null);
            assert.equal(a.export({request,filter}),packet);
            observations.push({op,filter,packet,received,registered});
        }
        unchanged(a,'T04 different filter forms, unknown keys and invalid parameters',()=>{
            for(const filter of [[type,by(one)],[by(one),type],[null],[by(null)],[by({})]]) {
                a.export({filter,error:/exchange_(filter|incomplete_key)/});
            }
            a.export({filter:[by(one),by(one,{ref:a.address})],error:/exchange_source_domain/});
        });
        assert.equal(a.import(b.export()).removed,2);
        evidence(a,'T04 selection with an array of references or metadata',{observations});
    });
}

const uint32=n=>Number(BigInt.asUintN(32,BigInt(n)));
const sampleNumbers=[0,-1,-2,1,2,2147483647,2147483648,4294967294,4294967295,4294967296,9999999999,10000000000];
const unlinked=async(t,run)=>standalone(t,await fixture(),true,e=>{
    e.grant();
    e.self=e.value(`pg_temp.write_obj(${e.p},jsonb_build_object('-1',a_exchange_this_node(${e.p}),'-3',${lit(e.side)}))`);
    e.address=e.node(e.peer);
    return run(e);
});

// These are the explicit local method arguments, independent of the
// positive message numbers in the file transport.
export async function localNumbers(t) {
    await unlinked(t,e=>{
        const [x,y,z]=['X','Y','Z'].map(code=>partner(e,code));
        const reset=()=>manual(e,{table:object,keys:[x,y,z].map(ref=>({ref}))});
        const current=()=>queue(e,object).map(q=>[q.ref$,q.message_no$]);
        const observations=[];
        for(const n of sampleNumbers) {
            reset();
            if(n<0) {
                assert.throws(()=>selectLocal(e,n,pick(object,x)),/exchange_invalid_number/);
                assert.deepEqual(current(),[[x,null],[y,null],[z,null]]);
            } else {
                const selection=selectLocal(e,n,pick(object,x));
                assert.deepEqual(selection.map(item=>item.ref),[x]);
                assert.deepEqual(current(),[[x,uint32(n)],[y,null],[z,null]]);
            }
            const selected=current();
            reset();
            selectLocal(e,2,pick(object,x));
            selectLocal(e,3,pick(object,y));
            manual(e,{erase:true,upTo:n});
            const erased=current();
            assert.deepEqual(erased,[[x,2],[y,3],[z,null]].filter(([,no])=>no===null||no>uint32(n)));
            observations.push({n,selected,erased});
        }
        assert.equal(e.state().sent,0);
        evidence(e,'Explicit numbers for local SelectChanges and DeleteChangeRecords',{observations});
    });
}

export async function nodeNumbers(t) {
    await unlinked(t,e=>{
        const observations=[];
        for(const load of [false,true])for(const [i,n] of sampleNumbers.entries()) {
            const code='N'+i;
            const id=e.write(e.plan,{'-3':code,'-20':n,'-21':n},load);
            const current=()=>JSON.parse(e.sql(`SELECT jsonb_build_array(sent_no$,received_no$)
                FROM exchange_nodes WHERE ref$=${lit(id)};`));
            const row=current();
            assert.deepEqual(row,[uint32(n),uint32(n)]);
            // Assign a different pair through the positional input. Unlike
            // the JSON inputs, the typed fields already have their own domain.
            const other=sampleNumbers[(i+1)%sampleNumbers.length];
            e.run(`DO $node$ DECLARE ctx a_ctx:=pg_temp.lab_ctx(); w exchange_nodes;
                res a_result:=(false,'{}',false)::a_result; args jsonb; response jsonb;
            BEGIN
                SELECT * INTO STRICT w FROM exchange_nodes WHERE ref$=${lit(id)};
                SELECT jsonb_build_array(w.ref$)||jsonb_agg(CASE field_name
                    WHEN 'sent_no$' THEN to_jsonb((${other})::bigint)
                    ELSE to_jsonb(w)->field_name END ORDER BY field_id DESC)
                INTO args FROM a_type_field_map WHERE owner_name='exchange_nodes'
                    AND field_name NOT IN ('ref$','predefined_name$');
                CALL a_call_conf_save_obj(ctx,res,args,response,NULL,${load});
                IF res.failed THEN RAISE EXCEPTION 'node %',res.msg; END IF;
            END $node$;`);
            const positional=current();
            assert.deepEqual(positional,[uint32(other),uint32(n)]);
            e.run(`DO $node$ DECLARE ctx a_ctx:=pg_temp.lab_ctx(); w exchange_nodes;
                res a_result:=(false,'{}',false)::a_result;
            BEGIN
                SELECT * INTO STRICT w FROM exchange_nodes WHERE ref$=${lit(id)};
                w.received_no$:=4294967297;
                CALL a_call_save_obj(ctx,res,w,NULL,${load});
                IF res.failed THEN RAISE EXCEPTION 'node %',res.msg; END IF;
            END $node$;`);
            const typed=current();
            assert.deepEqual(typed,[uint32(other),1]);
            assert.equal(e.remove(e.plan,id),'t');
            observations.push({load,n,row,other,positional,typed});
        }
        evidence(e,'Setting the counters of local nodes',{observations});
    });
}

// A fresh cycle for each case. Both nodes write empty number 1 before
// either receives it. Only the reader's exact receipt can use ack rights.
export async function activeRemovals(t) {
    for(const writer of [false,true])for(const n of [0,1,2,3,-1])await pair(t,(a,b)=>{
        const [x,y,z]=['X','Y','Z'].map(code=>partner(a,code));
        selectLocal(a,0,pick(object,x));
        selectLocal(a,2,pick(object,y));
        const current=()=>queue(a,object).map(q=>[q.ref$,q.message_no$]);
        const before=current();
        assert.deepEqual(before,[[x,0],[y,2],[z,null]]);
        const remove=`CALL a_exchange_delete_change_records(ctx,${a.p},ARRAY[${a.remote}],NULL,NULL,${n});`;
        const request=randomUUID();
        const write=error=>a.run(`DO $write$ DECLARE ctx a_ctx:=pg_temp.lab_ctx(); head jsonb;
            BEGIN
                CALL a_exchange_begin_write(ctx,${a.p},${a.remote},${lit(a.cycle)},${lit(request)},head);
                ${writer?remove:''}
                CALL a_exchange_end_write(${a.p},${a.remote},1,a_exchange_wire(head,'[]'));
            END $write$;`,error?{error}:undefined);
        const authorized=(permission,run)=>{
            noRight(a,permission);
            unchanged(a,'Numbered removal requires '+permission,()=>run(/exchange_access_denied/));
            grantRight(a,permission);
            run();
        };
        if(writer)authorized('erase',write);else write();
        const afterWrite=current();
        const expected=before.filter(([,no])=>no===null||no>uint32(n));
        assert.deepEqual(afterWrite,writer?expected:before);
        const packet=b.export();
        const {items,header}=JSON.parse(packet);
        assert.deepEqual([items,header.message_no,header.received_no],[[],1,0]);
        const read=error=>readPhases(a,packet,{before:writer?'':remove,error});
        if(writer)read();else authorized(n===0?'ack':'erase',read);
        const after=current(),{sent,received,ack}=a.state();
        assert.deepEqual(after,expected);
        assert.deepEqual([sent,received,ack],[1,1,0]);
        evidence(a,'Local removal inside a message and receipt authorization',
            {n,writer,packet,before,afterWrite,after,sent,received,ack});
    });
}

export async function registrationArrays(t) {
    await unlinked(t,e=>{
        const other=e.node('EXTRA');
        e.grant('EXTRA');
        const table=deny;
        const [x,y]=['X','Y'].map(code=>({ref:e.write(table,fields(code))}));
        const nodes=[e.address,other];
        const cases=[
            ['same',[x,x],[e.address]],['one',[x],[e.address]],['mixed',[x,y,x],[e.address]],
            ['nodes_empty',[x],[]],['nodes_same',[x],[e.address,e.address]],['nodes_both',[x],nodes]
        ];
        const observations=[];
        for(const erase of [false,true])for(const [name,keys,dest] of cases) {
            manual(e,{table,keys:[x,y],nodes});
            for(const peer of nodes)assert.equal(selectLocal(e,1,[{type:table}],peer).length,2);
            const before=queue(e,table);
            assert.equal(before.length,4);
            assert(before.every(row=>row.message_no$===1));
            manual(e,{table,keys,nodes:dest,erase});
            const after=queue(e,table);
            const affected=before.filter(row=>dest.includes(row.node_ref$)&&keys.some(k=>k.ref===row.ref$));
            assert.equal(after.length,before.length-(erase?affected.length:0));
            for(const row of before) {
                const current=after.find(q=>q.ref$===row.ref$&&q.node_ref$===row.node_ref$);
                if(!affected.includes(row))assert.deepEqual(current,row);
                else if(erase)assert.equal(current,undefined);
                else assert.equal(current.message_no$,null);
            }
            observations.push({name,erase,keys,dest,before,after});
        }
        evidence(e,'T04 registration and erasure by node and key arrays',{nodes,observations});
    });
}

export async function registrations(t) {
    await pair(t,async(a,b)=>{
        const extra=a.node('B');
        a.grant('B');
        a.check(`a_exchange_this_node(${a.p})=${lit(a.self)} AND ${a.remote}=${lit(a.address)}
            AND a_exchange_node_by_code(${a.p},'B')=${lit(extra)}`);
        a.refuse(`a_exchange_node_by_code(${a.p},'Missing')`,/exchange_unknown_node/);
        const nodes=[a.address,extra],table=deny;
        const refs=['A','B','C'].map(n=>a.write(deny,fields(n)));
        const [x,y,z]=refs;
        const keys=refs.map(ref=>({ref}));
        assert.deepEqual(queue(a,table),[]);
        for (const ref of refs) a.check('NOT '+registered(a,ref,deny));
        manual(a,{nodes,table,keys:keys.slice(0,2)});
        assert.equal(queue(a,table).length,4);
        manual(a,{nodes,table,keys:keys[2],defaults:true});
        const complete=queue(a,table);
        assert.equal(complete.length,6);
        for (const ref of refs) a.check(registered(a,ref,deny));
        manual(a,{nodes,table});
        const refreshed=queue(a,table);
        assert.deepEqual(refreshed.map(({change_id$,...rest})=>rest),complete.map(({change_id$,...rest})=>rest));
        assert(refreshed.every((q,i)=>q.change_id$!==complete[i].change_id$));
        manual(a,{nodes:[extra],table,keys:keys.slice(1),erase:true});
        assert.equal(queue(a,table).length,4);
        manual(a,{nodes,table,keys:keys[0],erase:true,defaults:true});
        assert.equal(queue(a,table).length,2);
        manual(a,{nodes,table,erase:true});
        assert.deepEqual(queue(a,table),[]);
        manual(a,{nodes,table,defaults:true});
        assert.equal(queue(a,table).length,6);
        // With the data argument omitted, both operations take a single node.
        unchanged(a,'T04 full plan deletion has one addressee',()=>{
            manual(a,{nodes,erase:true,defaults:true,error:/exchange_registration_arguments/});
        });
        for(const node of nodes)manual(a,{nodes:[node],erase:true,defaults:true});
        assert.deepEqual(queue(a,table),[]);
        manual(a,{defaults:true});
        assert.equal(queue(a,table).length,3);
        assert(queue(a,object).length>=2); // included predefined rows
        manual(a,{erase:true,defaults:true});
        assert.deepEqual(queue(a,object),[]);
        assert.deepEqual(queue(a,table),[]);
        a.check('to_regclass(\'a_exchange_progress\') IS NULL AND NOT EXISTS(SELECT FROM a_exchange_packet)');

        const args=/exchange_registration_arguments/;
        for (const erase of [false,true]) unchanged(a,'T04 invalid registration combinations erase='+erase,()=>{
            for (const [options,error] of [
                [{nodes:[]},args],[{nodes:[a.address,null]},args],[{nodes:[a.address,a.self],table,keys},/exchange_access_denied/],
                [{nodes:[a.address,b.address],table,keys},/exchange_unknown_node/],[{keys},args],
                [{table,keys:[]},/exchange_incomplete_key/],[{table,keys:[{ref:x},{}]},/exchange_incomplete_key/],
                [{table,keys:[{ref:x},{ref:a.self}]},/exchange_source_domain/],
                [{table,keys:[{ref:y,field:true}]},/exchange_incomplete_key/],
                ...['payment_kind','exchange_nodes','a_exchange_acl','app_site','md_dynamic_view','a_event_log','sys_event_log_entry',
                    'test_private_movements','exch_export_in','trigger'].map(name=>[{table:name},/exchange_type_not_in_plan/])
            ]) manual(a,{...options,erase,error});
        });
        unchanged(a,'T04 numbered removal has one peer and no key filter',()=>{
            manual(a,{nodes,error:args});
            for (const upTo of [0,1,2147483648,9999999999]) {
                manual(a,{erase:true,upTo});
                manual(a,{erase:true,table,keys,nodes,upTo,error:args});
            }
        });

        manual(a,{table,keys});
        const pending=queue(a,table);
        const wrong=`CALL a_exchange_end_write(${a.p},${lit(extra)},1,a_exchange_wire(head,items));`;
        const reason=/exchange_invalid_phase/;
        unchanged(a,'T04 wrong peer, number or text at writer completion',()=>{
            for (const post of [wrong,`CALL a_exchange_end_write(${a.p},${a.remote},2,a_exchange_wire(head,items));`,
                `CALL a_exchange_end_write(${a.p},${a.remote},1,a_exchange_wire(head,items)||' ');`,
                `CALL a_exchange_cancel_write(${a.p},${lit(extra)});`])
                cancelWrite(a,{post,error:reason});
            for (const bad of [[{}],[{type:table,keys:[]}],[{type:table},{type:table,keys:[{ref:x}]}]])
                a.export({filter:bad,error:/exchange_filter/});
            a.export({filter:[{type:'a_exchange_acl'}],error:/exchange_type_not_in_plan/});
            a.export({filter:pick(table,x,a.address),error:/exchange_source_domain/});
        });
        assert.deepEqual(queue(a,table),pending);
        const req=randomUUID();
        const body=a.run(`CREATE FUNCTION pg_temp.standard() RETURNS text LANGUAGE plpgsql AS $api$
            DECLARE ctx a_ctx:=${admin}; head jsonb; items jsonb; body text;
            BEGIN
                CALL a_exchange_begin_write(ctx,${a.p},${a.remote},${lit(a.cycle)},${lit(req)},head);
                CALL a_exchange_select_changes(${a.p},${a.remote},1,items);
                body:=a_exchange_wire(head,items);
                CALL a_exchange_end_write(${a.p},${a.remote},1,body);
                RETURN body;
            END $api$;
            SELECT pg_temp.standard();`);
        assert.equal(a.export({request:req}),body);
        assert.equal(JSON.parse(body).items.length,3);
        assert.equal(b.import(body).applied,3);
        assert.equal(a.import(b.export()).removed,3);
        const lock=ref=>`CALL a_exchange_lock_node(pg_temp.tid(${a.p}),${lit(ref)});`;
        a.run(lock(a.self)+lock(a.address));
        unchanged(a,'T04 lock requires a real node of this plan',()=>{
            for (const ref of [x,randomUUID().slice(0,-4)+a.address.slice(-4)])
                a.run(lock(ref),{error:/exchange_unknown_node/});
        });

        // Omit optional parameters on the actual published routines too.
        // The helpers used above always pass all values, including NULL.
        const added=partner(a,'Defaults');
        const intent=randomUUID();
        const next=a.run(`CREATE FUNCTION pg_temp.defaults() RETURNS text LANGUAGE plpgsql AS $api$
            DECLARE ctx a_ctx:=${admin}; res a_result:=(false,'{}',false)::a_result; body text;
            BEGIN
                CALL a_exchange_export_message(ctx,res,${a.p},${a.remote},${lit(a.cycle)},${lit(intent)},body);
                IF res.failed THEN RAISE EXCEPTION 'Export failed'; END IF;
                RETURN body;
            END $api$;
            SELECT pg_temp.defaults();`);
        assert.equal(a.export({request:intent}),next);
        const stats=JSON.parse(b.run(`CREATE FUNCTION pg_temp.defaults() RETURNS jsonb LANGUAGE plpgsql AS $api$
            DECLARE ctx a_ctx:=${admin}; res a_result:=(false,'{}',false)::a_result; summary jsonb;
            BEGIN
                CALL a_exchange_read_message(ctx,${b.p},${lit(next)},summary);
                CALL a_exchange_apply_items(ctx,res,${b.p},${b.remote},${json(JSON.parse(next).items)},summary);
                CALL a_exchange_end_read(${b.p},${b.remote},(summary->>'number')::bigint);
                IF res.failed THEN RAISE EXCEPTION 'Import failed'; END IF;
                RETURN summary;
            END $api$;
            SELECT pg_temp.defaults();`));
        assert.deepEqual([stats.status,stats.number,stats.applied],['accepted',2,1]);
        assert.equal(value(b,convert(b,object,added)),'Defaults');
        assert.equal(a.import(b.export()).removed,1);
        evidence(a,'T04 manual API, multiple keys and nodes, deny, defaults, complete low-level export',
            {entries:complete.length,packet:hash(body),state:a.state()});
    });
}

export async function filters(t) {
    for (const variant of ['lost','cancel','newer','cancel-and-edit']) await pair(t,async(a,b)=>{
        const x=partner(a,'X','X1'),y=partner(a,'Y','Y1');
        const q=()=>[x,y].map(ref=>rowFor(a,ref).message_no$);
        const cancel=variant.startsWith('cancel'),edit=variant==='newer'||variant==='cancel-and-edit';
        const request=randomUUID();
        const req={request,...filter(x),dictionary:a.dictionary()};
        const before=a.state();
        let first;
        if (cancel) {
            cancelWrite(a,req);
            assert.deepEqual(a.state(),before);
            a.check('NOT EXISTS(SELECT FROM a_exchange_packet) AND NOT EXISTS(SELECT FROM a_exchange_disclosure)');
            a.export({request:null,retry:1,error:/exchange_no_archive/});
        } else {
            first=a.export(req);
            const firstItems=JSON.parse(first).items;
            assert.deepEqual(firstItems.map(i=>i.ref),[x]);
            assert.equal(firstItems[0].data.description$,'X1');
        }
        assert.deepEqual(q(),[1,null]);
        const early=rowFor(a,x);
        if (edit) {
            partner(a,'X','X2',x);
            assert.deepEqual(q(),[null,null]);
            assert.notEqual(rowFor(a,x).change_id$,early.change_id$);
        }
        const send=a.export({request:cancel?request:randomUUID(),...filter(y)});
        const n=cancel?1:2;
        assert.equal(JSON.parse(send).header.message_no,n);
        assert.deepEqual(q(),[edit?null:1,n]);
        assert.equal(one(send,y).data.description$,'Y1');
        assert.equal(one(send,x),undefined);
        assert.deepEqual(JSON.parse(send).items.map(i=>i.ref),[y]);
        if (first) assert.equal(a.export(req),first);
        const ack=b.import(send);
        assert.equal(ack.applied,1);
        if (first) unchanged(b,'T08 T10 late M1 '+variant,()=>b.import(first,{error:/exchange_old_number/}));
        assert.equal(a.import(b.export()).removed,edit?1:2);
        assert.equal(value(b,convert(b,object,y)),'Y1');
        if (edit) {
            assert.equal(value(b,convert(b,object,x)),'');
            assert.equal(rowFor(a,x).message_no$,null);
            const last=a.export();
            assert.equal(one(last,x).data.description$,'X2');
            assert.equal(b.import(last).applied,1);
            assert.equal(a.import(b.export()).removed,1);
        }
        assert.equal(value(b,convert(b,object,x)),edit?'X2':'');
        assert.equal(queue(a,object).length,0);
        assert.equal(a.state().ack,n+(edit?1:0));
        evidence(a,'T08 filter and cancellation '+variant,{first:early.change_id$,n,items:JSON.parse(send).items.map(i=>i.ref),
            state:a.state(),receiver:b.state()});
    });
}

// File numbers use the published decimal range; only free node counters
// use the local 32-bit conversion. Start the first cycle from real counters.
export async function fileBoundary(t) {
    await pair(t,(a,b)=>{
        const initial=4294967294;
        for(const [e,key] of [[a,'-20'],[b,'-21']])
            assert.equal(e.write(e.plan,fields(e.peer,e.peer,e.address,{'-16':0,[key]:initial})),e.address);
        ids(a,b);
        let aa,bb;
        for(const action of ['offer','agree','commit','open'])
            [aa,bb]=[a.setup(action,bb),b.setup(action,aa)];
        assert.equal(a.state().sent,initial);
        assert.equal(b.state().received,initial);
        const series=[];
        for(const n of [4294967295,4294967296,4294967297]){
            const ref=partner(a,'F'+(n-initial));
            const request=randomUUID();
            const body=a.export({request});
            const packet=JSON.parse(body);
            assert.equal(packet.header.message_no,n);
            assert.equal(rowFor(a,ref).message_no$,n);
            unchanged(a,'T04 T48 numbered archive and zero retry by export id',()=>{
                assert.equal(a.export({request,retry:0}),body);
                assert.equal(a.export({request:null,retry:n}),body);
            });
            const invalid=field=>{
                const wrong=JSON.parse(body);
                wrong.header[field]=field==='message_no'?0:10000000000;
                b.import(JSON.stringify(wrong),{error:/exchange_invalid_number/});
            };
            unchanged(b,'T04 T48 reject file zero and ACK overflow',()=>{
                invalid('message_no'); invalid('received_no');
            });
            const receipt=b.import(body);
            assert.equal(receipt.applied,1);
            assert.equal(receipt.number,n);
            assert.equal(b.state().received,n);
            const reply=b.export();
            assert.equal(JSON.parse(reply).header.received_no,n);
            const ack=a.import(reply);
            assert.equal(ack.ack,n);
            assert.equal(ack.removed,1);
            assert.equal(rowFor(a,ref),undefined);
            assert.equal(a.state().ack,n);
            unchanged(a,'T04 T48 archive released on ACK',()=>{
                a.export({request,error:/export_released/});
            });
            series.push({n,header:packet.header,digest:hash(body),receipt,ack,issuer:a.state(),reader:b.state()});
        }
        evidence(a,'T04 T48 no file wrap at uint32',{initial,series});
    },{active:false,left:{numbers:'next'},right:{numbers:'next'}});
}

export async function numbers(t) {
    await pair(t,async(a,b)=>{
        const old=b.node('ANOTHER');
        const p=partner(a,'First');
        const m=a.export();
        const remap=(n,ack=0)=>{const v=JSON.parse(m);v.header.message_no=n;v.header.received_no=ack;return JSON.stringify(v);};
        const bad=[-1,10000000000,1.5,'1',null,false];
        unchanged(b,'T04 header number and ACK bounds, incomplete and foreign phase',()=>{
            for (const n of [0,...bad]) b.import(remap(n),{error:/exchange_invalid_number/});
            for (const n of bad) b.import(remap(1,n),{error:/exchange_invalid_number/});
            const error=/exchange_invalid_phase/;
            for (const after of [
                `CALL a_exchange_end_read(${b.p},${lit(old)},1);`,
                `CALL a_exchange_end_read(${b.p},sender,2);`,
                `CALL a_exchange_cancel_read(${b.p},${lit(old)});`])
                readPhases(b,m,{after,error});
            readPhases(b,m,{before:"RAISE EXCEPTION 'post_header';",error:/post_header/});
            readPhases(b,m,{end:false,error:/a_exchange_.*(fkey|fk)|a_exchange_incomplete/});
        });
        readPhases(b,m);
        assert.equal(b.state().received,1);
        assert.equal(value(b,convert(b,object,p)),'First');
        for (const n of [2147483648,9999999999]) {
            const incoming=b.import(remap(n));
            assert.equal(incoming.applied,1);
            assert.equal(b.state().received,n);
            assert(b.state().version<10);
        }
        evidence(b,'T04 T48 real low-level read at 1, then high incoming numbers at low versions',b.state());
    });
    // Only seed the counter in this isolated boundary fixture. The actual
    // writes, assignments, serialization, reception and archive run normally.
    await pair(t,async(a,b)=>{
        for (const n of [2147483648,9999999999]) {
            a.sql(`UPDATE a_exchange_channel SET sent=${n-1} WHERE channel_id=${lit(a.cycle)};
                UPDATE exchange_nodes SET sent_no$=${n-1} WHERE ref$=${lit(a.address)};`);
            const x=partner(a,'High'+n);
            const req={request:randomUUID()};
            const body=a.export(req);
            assert.equal(JSON.parse(body).header.message_no,n);
            assert.equal(rowFor(a,x).message_no$,n);
            assert.equal(b.import(body).number,n);
            assert.equal(a.export(req),body);
            assert.equal(a.import(b.export()).ack,n);
            assert.equal(rowFor(a,x),undefined);
            assert(a.state().version<10);
        }
        partner(a,'Beyond');
        unchanged(a,'T04 number space exhausted, no partial assignment',()=>a.export({error:/exchange_number_exhausted/}));
        evidence(a,'T04 T48 maximum sent, received and acknowledged number',a.state());
    });
}


export function selectLocal(e,n,selection=null,peer=e.address) {
    const selected=selection?json(selection):'NULL';
    return JSON.parse(e.run(`CREATE FUNCTION pg_temp.choose() RETURNS jsonb LANGUAGE plpgsql AS $api$
        DECLARE ctx a_ctx:=${admin}; items jsonb;
        BEGIN
            CALL a_exchange_select_changes(ctx,${e.p},${lit(peer)},${n},items,${selected});
            RETURN items;
        END $api$;
        SELECT pg_temp.choose();`));
}

// Registration and SelectChanges do not need a second installation.
export async function localSelection(t) {
    await unlinked(t,e=>{
        const x=partner(e,'X'),y=partner(e,'Y');
        const history=[];
        for(const [n,ref,expected] of [[1,x,[1,null]],[2,y,[1,2]],[3,x,[1,2]]]) {
            const items=selectLocal(e,n,pick(object,ref));
            assert.deepEqual(items.map(i=>i.ref),[ref]);
            const rows=queue(e,object);
            assert(rows.every(q=>q.channel_id$===null));
            assert.deepEqual(rows.map(q=>q.message_no$),expected);
            history.push({n,filter:ref,items,rows});
        }
        const before=e.state();
        assert.equal(before.sent,0);
        assert.equal(before.channel,null);
        manual(e,{erase:true,upTo:2});
        assert.deepEqual(queue(e,object),[]);
        assert.deepEqual(before,e.state());
        e.check('NOT EXISTS(SELECT FROM a_exchange_packet) AND NOT EXISTS(SELECT FROM a_exchange_channel)');
        manual(e,target(x));
        const source={plan:e.plan,node:e.address};
        for(const load of [false,true]) {
            manual(e,target(x));
            assert.equal(selectLocal(e,4)[0].ref,x);
            e.flag('before_write',{table:object,source,recipients:[source]});
            partner(e,'X','with sender',x,load,{'-16':Number(e.sql(`SELECT version$ FROM test_partner WHERE ref$=${lit(x)};`))});
            e.resetFlags();
            assert.deepEqual(byRef(e,x),[]);
            const on=events(e,object,x).at(-1);
            assert.equal(on.current.sender,e.address);
            assert.equal(on.current.load_mode,load);
            history.push({load,sender:on.current,after:byRef(e,x)});
        }
        partner(e,'X','marked',x,true,{'-9':true});
        assert.equal(selectLocal(e,5)[0].data.is_deleted$,true);
        e.flag('before_delete',{table:object,source,recipients:[source]});
        assert.equal(e.remove(object,x,true),'t');
        assert.deepEqual(byRef(e,x),[]);
        e.resetFlags();
        assert.equal(e.remove(object,y),'t');
        assert.equal(selectLocal(e,6)[0].kind,'deletion');
        assert.equal(rowFor(e,y).message_no$,6);
        manual(e,{erase:true,upTo:7});
        assert.deepEqual(queue(e,object),[]);
        evidence(e,'Local SelectChanges X,Y,X, explicit Sender, mark and delete',
            {history,events:events(e,object,x),before,after:e.state()});
    });
}

export async function republish(t) {
    await pair(t,(a,b)=>{
        const x=partner(a,'X','10'),bx=convert(b,object,x);
        const log=[];
        for (const [scope,options] of [['key',target(x)],['type',{table:object}],['plan',{}]]) {
            const active=filter(x);
            manual(a,options);
            const req={request:randomUUID(),...active};
            const first=a.export(req),n=JSON.parse(first).header.message_no;
            const original=rowFor(a,x);
            assert.equal(original.message_no$,n);
            assert.equal(b.import(first).applied,1);
            const held=b.export();
            const repeated=a.export(active);
            assert.equal(JSON.parse(repeated).header.message_no,n+1);
            assert.deepEqual(one(repeated,x),one(first,x));
            assert.deepEqual(rowFor(a,x),original);
            noRight(a,'record');
            unchanged(a,'repeat '+scope+' denied without record',()=>manual(a,{...options,error:/exchange_access_denied/}));
            grantRight(a,'record');
            manual(a,options);
            const current=rowFor(a,x);
            assert.equal(current.message_no$,null);
            assert.notEqual(current.change_id$,original.change_id$);
            assert.equal(a.export(req),first);
            if(scope==='key') {
                assert.equal(a.import(held).removed,0);
                assert.deepEqual(rowFor(a,x),current);
            }
            const next=a.export(active);
            const renewed=rowFor(a,x);
            assert.equal(renewed.message_no$,n+2);
            assert.deepEqual(one(next,x).data,one(first,x).data);
            assert.equal(one(next,x).change_id,current.change_id$);
            if(scope!=='key') {
                assert.equal(a.import(held).removed,0);
                assert.deepEqual(rowFor(a,x),renewed);
            }
            partner(b,'X','20',bx);
            assert.equal(b.import(next).applied,1);
            assert.equal(value(b,bx),'10');
            assert.deepEqual(byRef(b,bx),[]);
            const ack=b.export();
            assert.equal(a.import(ack,{remove:false}).removed,0);
            assert.deepEqual(rowFor(a,x),renewed);
            const same=b.export();
            assert.equal(JSON.parse(same).header.received_no,n+2);
            assert.equal(a.import(same).removed,1);
            assert.deepEqual(byRef(a,x),[]);
            manual(a,options);
            assert.equal(rowFor(a,x).message_no$,null);
            manual(a,{...options,erase:true});
            assert.deepEqual(byRef(a,x),[]);
            log.push({scope,original,current,renewed,first:JSON.parse(first),again:JSON.parse(repeated),
                old:JSON.parse(held).header,ack:JSON.parse(ack).header,explicit:JSON.parse(same).header});
        }
        evidence(a,'T04 T37 T52 T64 explicit RecordChanges and optional receipt removal', {log});
    });
}

export async function duplicate(t) {
    for (const numbers of ['greater','next']) await pair(t,(a,b)=>third(b,(bc,c)=>{
        const x=partner(a,'X01','1'),y=convert(b,object,x),z=convert(c,object,x);
        for(let i=1;i<=3;i++) {
            const idle=a.export({filter:pick(deny)});
            assert.equal(b.import(idle).number,i);
        }
        const original=a.export(),first=one(original,x);
        assert.equal(b.import(original).number,4);
        const held=b.export();
        assert.equal(c.import(bc.export()).applied,1);
        const transit=rowFor(bc,y);
        partner(b,'X01','2',y);
        const changed=rowFor(b,y),forward=rowFor(bc,y);
        const prior=events(b,object,y).length;
        assert.equal(value(b,y),'2');
        const newRef=partner(a,'Y01','new');
        const other=a.export();
        assert.equal(JSON.parse(other).header.message_no,5);
        assert.equal(rowFor(a,x).message_no$,4);
        assert.deepEqual(one(other,x),first);
        assert(one(other,newRef));
        const result=b.import(other);
        assert.equal(result.applied,2);
        assert.equal(value(b,y),'1');
        assert.equal(rowFor(b,y),undefined);
        assert.equal(events(b,object,y).length,prior+2);
        const updated=rowFor(bc,y);
        assert.notEqual(updated.change_id$,forward.change_id$);
        assert.notEqual(updated.change_id$,transit.change_id$);
        assert.equal(updated.message_no$,null);
        const pass=bc.export();
        assert.equal(c.import(pass).applied,2);
        assert.equal(value(c,z),'1');
        const later=b.export();
        assert.deepEqual(JSON.parse(later).items,[]);
        if(numbers==='next') {
            unchanged(a,'T21 previous reply lost, next requires C1',()=>a.import(later,{error:/exchange_number_gap/}));
            assert.equal(a.import(held).removed,1);
        }
        assert.equal(a.import(later).removed,numbers==='next'?1:2);
        if(numbers==='greater') a.import(held,{error:/exchange_old_number/});
        assert.deepEqual(queue(a,object),[]);
        evidence(a,'T21 T64 unconfirmed X01=1 in a new message overwrites 2 '+numbers,
            {original:JSON.parse(original),other:JSON.parse(other),held:JSON.parse(held).header,
                changed,transit,forward,updated,result,events:events(b,object,y),later:JSON.parse(later).header});
    },{numbers}),{left:{numbers},right:{numbers}});
}

// Reusing the registration does not suppress a group, deletion or object
// when a different message number is offered to the receiver.
export async function repeats(t) {
    await pair(t,(a,b)=>{
        const x=partner(a,'X','A'),y=convert(b,object,x);
        const initial=a.export();
        assert.equal(b.import(initial).applied,1);
        for (const next of ['B','A']) {
            partner(a,'X',next,x);
            const m=a.export();
            assert.equal(b.import(m).applied,1);
            assert.equal(value(b,y),next);
            assert.notEqual(one(initial,x).change_id,one(m,x).change_id);
        }
        a.remove(object,x);
        const deletion=a.export();
        assert.equal(b.import(deletion).deleted,1);
        partner(b,'X','restored',y);
        const repeated=a.export();
        assert.deepEqual(one(repeated,x),one(deletion,x));
        assert.equal(b.import(repeated).deleted,1);
        assert.deepEqual(byRef(b,y),[]);
        assert.equal(b.import(a.export()).deleted_noop,1);
        assert.equal(a.import(b.export()).removed,1);
        evidence(a,'T21 T37 deletion submitted again, local recreation removed',
            {deletion:JSON.parse(deletion),repeated:JSON.parse(repeated),events:events(b,object,y)});
    });
}

export async function conflict(t) {
    await pair(t,(a,b)=>{
        const log=[];
        for (const [name,choice,stored,pending] of [
            ['default',null,'remote',false],
            ['auto',{action:'auto'},'remote',false],
            ['accept',{action:'accept'},'remote',false],
            ['ignore',{action:'ignore'},'local',true],
            ['ignoredReturn',{action:'ignore',send_back:true},'local',true],
            ['recordReturn',{action:'accept',send_back:true},'remote',true]
        ]) {
            const x=partner(a,name,'remote'),y=convert(b,object,x);
            partner(b,name,'local',y);
            const held=b.export(filter(y)),before=rowFor(b,y);
            const incoming=a.export(filter(x));
            if(choice) b.flag('receive',{[object]:choice});
            if(choice?.send_back) {
                noRight(b,'send_back');
                unchanged(b,'T11 send_back denied',()=>b.import(incoming,{error:/exchange_access_denied/}));
                grantRight(b,'send_back');
            }
            const result=b.import(incoming);
            const after=rowFor(b,y);
            assert.equal(value(b,y),stored);
            assert.equal(result.ignore,Number(stored==='local'));
            assert.equal(result.send_back,Number(!!choice?.send_back));
            assert.equal(!!after,pending);
            if(stored==='local') assert.deepEqual(after,before);
            if(stored==='remote'&&pending) assert.equal(after.message_no$,null);
            assert.equal(b.export({request:null,retry:JSON.parse(held).header.message_no}),held);
            log.push({name,choice,body:JSON.parse(incoming),result,before,after,events:events(b,object,y),stored});
            b.resetFlags();
            manual(b,{...target(y),erase:true});
            manual(a,{...target(x),erase:true});
        }
        evidence(b,'T11 independent receive action and SendBack flags', {log});
        const d=partner(a,'D','one'),r=convert(b,object,d);
        assert.equal(b.import(a.export()).applied,1);
        const answer=b.export();
        assert.equal(a.import(answer).removed,1);
        partner(a,'D','10',d);
        partner(b,'D','20',r);
        const first=a.export();
        a.flag('receive',{[object]:{pending:{action:'ignore',send_back:true},free:{action:'accept'}}});
        b.flag('receive',{[object]:{action:'ignore'}});
        const early=b.export();
        const prior=rowFor(a,d);
        assert.equal(a.import(early).ignore,1);
        assert.deepEqual(rowFor(a,d),prior);
        assert.equal(b.import(first).ignore,1);
        partner(b,'D','30',r);
        const last=b.export();
        assert.equal(a.import(last).applied,1);
        assert.equal(value(a,d),'30');
        assert.equal(rowFor(a,d),undefined);
        evidence(a,'T22 pending registration observed after explicit removal',
            {prior,first:JSON.parse(first),early:JSON.parse(early),last:JSON.parse(last),stored:value(a,d)});
    });
}
