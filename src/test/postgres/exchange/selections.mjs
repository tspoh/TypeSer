import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {lit} from './stand.mjs';
import {json,pair} from './lab.mjs';
import {runtime,exportRequest} from './runtime.mjs';
import {ok,refusal} from './boundary.mjs';
import {document,there,info,movement,pickSets,records} from './sets.mjs';
import {rates,entry,select,byOrg} from './groups.mjs';
import {cancelWrite,readPhases,convert,partner,fields,pick,rowFor,queue,unchanged,events,evidence,noRight,grantRight} from './checks.mjs';

const table='test_partner';
const edit=(id,code,label)=>`PERFORM pg_temp.write_obj('test_partner',${json(fields(code,label,id))},true);`;
const remove=id=>`PERFORM pg_temp.delete_obj('test_partner',${lit(id)},true);`;

// Use the published server phases to obtain the exact file, including
// repeated occurrences. Never edit a message on its way to the reader.
function issue(e,selections,{before=''}={}) {
    const request=randomUUID();
    const calls=selections.map(({filter,pre='',source,number})=>`
        ${pre}
        CALL a_exchange_select_changes(${e.p},${source?lit(source):e.remote},${number??'n'},part,${filter?json(filter):'NULL'},
            (a_exchange_plan(${e.p})).dictionary);
        slices:=slices||jsonb_build_array(part);
        contents:=contents||part;`).join('\n');
    const response=JSON.parse(e.run(`
        CREATE FUNCTION pg_temp.compose() RETURNS jsonb LANGUAGE plpgsql AS $body$
        DECLARE
            ctx a_ctx:=pg_temp.lab_ctx(); head jsonb; n bigint; part jsonb;
            slices jsonb:='[]'; contents jsonb:='[]'; packet text;
        BEGIN
            CALL a_exchange_begin_write(ctx,${e.p},${e.remote},${lit(e.cycle)},${lit(request)},head);
            n:=(head->>'message_no')::bigint;
            ${before}
            ${calls}
            packet:=a_exchange_wire(head,contents);
            CALL a_exchange_end_write(${e.p},${e.remote},n,packet);
            RETURN jsonb_build_object('parts',slices,'packet',packet,'n',n);
        END $body$;
        SELECT pg_temp.compose();`));
    const message=JSON.parse(response.packet);
    assert.equal(response.parts.length,selections.length);
    assert.deepEqual(message.items,response.parts.flat());
    assert.equal(new Set(message.items.map(x=>x.change_id)).size,message.items.length);
    assert.equal(e.export({request,retry:response.n}),response.packet);
    return {...response,request,items:message.items};
}

// Each call targets its own queue, even while a message is open.
// A local selection changes the first number without appending to a file.
const localPick=(e,node,n,ref)=>`
    DECLARE chosen jsonb;
    BEGIN
        CALL a_exchange_select_changes(ctx,${e.p},${lit(node)},${n},chosen,${json(pick(table,ref))});
        IF jsonb_array_length(chosen)<>1 OR chosen#>>'{0,ref}' IS DISTINCT FROM ${lit(ref)} THEN
            RAISE EXCEPTION 'Local selection %',chosen;
        END IF;
    END;`;
const numbersFor=(a,node)=>queue(a,table,`node_ref$=${lit(node)}`).map(r=>r.message_no$);
export async function activeSelections(t) {
    for(const writer of [false,true])for(const [n,other] of [[0,false],[1,false],[9,false],[9,true],[-1,false]]) {
        await pair(t,(a,b)=>{
            const extra=a.node('OTHER');
            a.grant('OTHER');
            const [x]=['X','Y','Z'].map(code=>partner(a,code));
            const state=()=>[a.address,extra].map(node=>numbersFor(a,node));
            const empty=[null,null,null],before=state();
            assert.deepEqual(before,[empty,empty]);
            const local=localPick(a,other?extra:a.address,n,x);
            const expected=before.slice();
            if(n>=0)expected[Number(other)]=[n,null,null];
            let outgoing,incoming;
            if(n<0&&writer) {
                unchanged(a,'Negative number inside BeginWrite',()=>
                    cancelWrite(a,{filter:false,pre:local,error:/exchange_invalid_number/}));
            } else {
                const issued=issue(a,[],{before:writer?local:''});
                assert.deepEqual([issued.n,issued.items],[1,[]]);
                assert.deepEqual(state(),writer?expected:before);
                outgoing=issued.packet;
                incoming=b.export();
                assert.equal(JSON.parse(incoming).header.received_no,0);
                if(n<0) {
                    unchanged(a,'Negative number inside BeginRead',()=>
                        readPhases(a,incoming,{before:local,error:/exchange_invalid_number/}));
                } else readPhases(a,incoming,{before:writer?'':local});
            }
            const {sent,received}=a.state();
            assert.deepEqual([sent,received],n<0?[Number(!writer),0]:[1,1]);
            assert.deepEqual(state(),expected);
            a.check('NOT EXISTS(SELECT FROM a_exchange_selection) AND NOT EXISTS(SELECT FROM a_exchange_context)');
            evidence(a,'Local SelectChanges with an open reader or writer',{writer,n,other,before,outgoing,incoming,after:state(),sent,received});
        },{left:{numbers:'next'},right:{numbers:'next'}});
    }
}

// The message number identifies the file. The first number belongs to
// each registration and may be assigned by a different selection.
export async function fileNumbers(t) {
    const cases=[[0],[1],[9],[9,false,true],[0,true],[1,true],[8,true],[9,true],[10,true],[11,true,true]];
    for(const [n,prior=false,other=false] of cases)await pair(t,(a,b)=>{
        const extra=a.node('OTHER');
        a.grant('OTHER');
        const x=partner(a,'X'),y=partner(a,'Y');
        if(prior)a.run(`DO $num$ DECLARE ctx a_ctx:=pg_temp.lab_ctx(); BEGIN
            ${localPick(a,a.address,9,x)}
            ${localPick(a,a.address,0,y)}
        END $num$;`);
        const state=()=>[a.address,extra].map(node=>numbersFor(a,node));
        const empty=[null,null],before=state();
        assert.deepEqual(before,[prior?[9,0]:empty,empty]);
        const source=other?extra:a.address;
        const file=issue(a,[{source,number:n}]);
        const {header}=JSON.parse(file.packet);
        assert.deepEqual([file.n,header.to,header.received_no],[1,a.peer,0]);
        assert.deepEqual(file.items.map(v=>v.ref).sort(),[x,y].sort());
        const after=state();
        assert.deepEqual(after,[prior||other?before[0]:[n,n],other?[n,n]:empty]);
        assert.equal(b.import(file.packet).applied,2);
        const ack=a.import(b.export());
        assert.equal(ack.removed,after[0].filter(v=>v!==null&&v<=1).length);
        assert.deepEqual(state(),[after[0].filter(v=>v===null||v>1),after[1]]);
        evidence(a,'Explicit queue and stamp in file number 1',{n,prior,other,before,packet:file.packet,after,ack,final:state()});
    });
}

export async function selectionRights(t) {
    await pair(t,(a,b)=>{
        const extra=a.node('OTHER');
        a.grant('OTHER');
        const other=Object.assign(Object.create(a),{peer:'OTHER'});
        const x=partner(a,'X'),y=partner(a,'Y');
        const selected=pick(table,x);
        const attempt=`CALL a_exchange_select_changes(${a.p},${lit(extra)},9,items,${json(selected)},
            (a_exchange_plan(${a.p})).dictionary);`;
        const eachSide=(phase,task)=>{
            for(const peer of [a,other])for(const right of ['export','read']) {
                noRight(peer,right);
                unchanged(a,phase+' without '+right+' on '+peer.peer,task);
                grantRight(peer,right);
            }
        };
        eachSide('Foreign selection',()=>cancelWrite(a,{pre:attempt,filter:false,error:/exchange_access_denied/}));
        const original=issue(a,[
            {filter:pick('manual_item')},
            {source:extra,number:9,filter:selected},
            {filter:selected,pre:localPick(a,extra,10,x)}
        ]);
        assert.deepEqual(original.parts.map(rows=>rows.length),[0,1,1]);
        assert.deepEqual(original.items.map(i=>i.ref),[x,x]);
        assert.deepEqual(numbersFor(a,a.address),[1,null]);
        assert.deepEqual(numbersFor(a,extra),[9,null]);
        const replay={request:original.request,retry:original.n};
        const selection={source:extra,number:9,filter:selected};
        const issued={request:original.request,filter:[pick('manual_item'),selection,selected]};
        eachSide('Foreign archive by request',()=>a.export({...issued,error:/exchange_access_denied/}));
        assert.equal(a.export(issued),original.packet);
        for(const change of [{number:8},{source:a.address},{filter:pick(table,y)}]) {
            a.export({...issued,filter:[issued.filter[0],{...selection,...change},selected],error:/exchange_export_mismatch/});
        }
        eachSide('Foreign queue archive',()=>a.export({...replay,error:/exchange_access_denied/}));
        assert.equal(a.export(replay),original.packet);
        a.export({request:original.request,error:/exchange_export_mismatch/});
        assert.equal(b.import(original.packet).applied,2);
        assert.equal(a.import(b.export()).removed,1);
        assert.deepEqual(numbersFor(a,a.address),[null]);
        assert.deepEqual(numbersFor(a,extra),[9,null]);
        assert.equal(rowFor(a,y,table).message_no$,null);
        a.check('NOT EXISTS(SELECT FROM a_exchange_selection) AND NOT EXISTS(SELECT FROM a_exchange_context)');
        const after=queue(a,table);
        const next={request:randomUUID(),dictionary:null,filter:[{source:extra,number:4294967307,filter:null}]};
        const packet=a.export(next);
        assert.equal(JSON.parse(packet).header.message_no,2);
        assert.deepEqual(JSON.parse(packet).items.map(i=>i.ref).sort(),[x,y].sort());
        assert.deepEqual(numbersFor(a,extra),[9,11]);
        assert.deepEqual(numbersFor(a,a.address),[null]);
        eachSide('Foreign archive without a key filter',()=>a.export({...next,error:/exchange_access_denied/}));
        assert.equal(a.export(next),packet);
        assert.equal(a.export({request:next.request,retry:2}),packet);
        assert.equal(b.import(packet).applied,2);
        assert.equal(a.import(b.export()).removed,0);
        assert.deepEqual(numbersFor(a,extra),[9,11]);
        assert.deepEqual(numbersFor(a,a.address),[null]);
        evidence(a,'Source and destination checked on issue and replay',{original,after,packet,final:queue(a,table)});
    });
}

// SelectChanges treats metadata, references and record sets as three
// distinct forms of filter. Explicit calls can share a message number.
export async function selectionForms(t) {
    await pair(t,(a,b)=>{
        const doc='test_document';
        const d=document(a,'ONE');
        const x=partner(a,'X');
        const y=partner(a,'Y');
        a.sets(info,d,[movement(d,10)]);
        a.rows(rates,[entry('A','X',15)]);
        const [one]=pick(table,x);
        const [documentRef]=pick(doc,d);
        const [recordSet]=pickSets(d,info).filter;
        const [group]=select(rates,byOrg('A')).filter;
        const meta={type:table};
        const observations=[];
        unchanged(a,'T04 one selection rejects mixing references, record sets and metadata',()=>{
            for(const filter of [[documentRef,recordSet],[recordSet,documentRef],[documentRef,group],
                [meta,documentRef],[documentRef,meta],[meta,recordSet],[group,{type:rates}]]) {
                a.export({filter,error:/exchange_filter/});
            }
        });
        const tests=[
            ['doc_file',[documentRef,one],[table,doc]],['file_doc',[one,documentRef],[table,doc]],
            ['set_set',[recordSet,recordSet],[info]],
            ['types',[{type:doc},meta,{type:info}],[table,table,doc,info]],
            ['rates_stock',[recordSet,group],[rates,info]],['stock_rates',[group,recordSet],[rates,info]],
            ['rates_rates',[group,group],[rates]],
            ['split',[[documentRef],[recordSet]],[doc,info]],['split_rev',[[recordSet],[documentRef]],[info,doc]],
            ['repeat',[[one],[one]],[table,table]]
        ];
        for(const [label,filter,types] of tests) {
            const request=randomUUID();
            const packet=a.export({request,filter});
            const {items,header}=JSON.parse(packet);
            const names=items.map(i=>i.type);
            assert.deepEqual(names,types);
            if(Array.isArray(filter[0])) {
                a.export({request,filter:filter[0],error:/exchange_export_mismatch/});
                if(label!=='repeat')a.export({request,filter:filter.toReversed(),error:/exchange_export_mismatch/});
            }
            assert.equal(new Set(items.map(i=>i.change_id)).size,types.length);
            assert.equal(a.export({request,filter}),packet);
            assert.equal(a.export({request,retry:header.message_no}),packet);
            const result=b.import(packet);
            assert.equal(result.applied,types.length);
            observations.push({label,filter,packet,result});
        }
        assert.equal(rowFor(a,x).message_no$,1);
        assert.equal(rowFor(a,y).message_no$,4);
        assert.equal(a.import(b.export()).removed,5);
        evidence(a,'T04 filters by form and multiple selections in one request',{observations});
    });
}

export async function emptyPhases(t) {
    await pair(t,(a,b)=>{
        const x=partner(a,'EMPTY');
        const {packet,n}=issue(a,[]);
        assert.equal(n,1);
        assert.equal(rowFor(a,x).message_no$,null);
        b.run(`DO $steps$ DECLARE state jsonb; BEGIN
            CALL a_exchange_read_message(pg_temp.lab_ctx(),${b.p},${lit(packet)},state);
            CALL a_exchange_end_read(${b.p},${b.remote},(state->>'number')::bigint);
        END $steps$;`);
        assert.equal(b.state().received,n);
        const next=a.export();
        unchanged(b,'A nonempty unread body cannot be ended',()=>b.run(`
            DO $steps$ DECLARE state jsonb; BEGIN
                CALL a_exchange_read_message(pg_temp.lab_ctx(),${b.p},${lit(next)},state);
                CALL a_exchange_end_read(${b.p},${b.remote},(state->>'number')::bigint);
            END $steps$;`,{error:/exchange_invalid_phase/}));
        assert.equal(b.import(next).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        evidence(a,'BeginWrite without selection and EndRead of empty body',{packet,next});
    });
}

export async function multiSelections(t) {
    await pair(t,(a,b)=>{
        for(const operation of ['twice','update','erase','revive','other']){
            const x=partner(a,operation,'First'),peer=convert(b,table,x);
            const other=operation==='other'?partner(a,'spare','Other'):null;
            const first=operation==='revive'?remove(x):'';
            const second=operation==='erase'?remove(x):['update','revive'].includes(operation)?edit(x,operation,'Last'):'';
            const scope=pick(table,x);
            const {packet,n,request,items}=issue(a,[
                {filter:scope,pre:first},
                {filter:other?pick(table,other):scope,pre:second},
            ]);
            assert.deepEqual(items.map(i=>i.ref),[x,other??x]);
            assert.deepEqual(items.map(i=>i.data?.description$??i.kind),
                [first?'deletion':'First',other?'Other':operation==='erase'?'deletion':second?'Last':'First']);
            assert.equal(rowFor(a,x).message_no$,n);
            const passes=[scope,other?pick(table,other):scope];
            assert.equal(a.export({request,filter:passes}),packet);
            a.export({request,filter:scope,error:/exchange_export_mismatch/});
            noRight(a,'read');
            a.export({request,retry:n,error:/exchange_access_denied/});
            grantRight(a,'read');
            assert.equal(a.export({request,retry:n}),packet);
            const reply=b.import(packet);
            assert.deepEqual([reply.applied,reply.deleted,reply.deleted_noop],
                [1+Number(operation!=='erase'&&!first),Number(operation==='erase'),Number(!!first)]);
            const final=b.value(`coalesce((SELECT description$ FROM test_partner WHERE ref$=${lit(peer)}),'gone')`);
            assert.equal(final,operation==='erase'?'gone':second?'Last':'First');
            const hooks=events(b,table,peer).map(e=>e.event);
            const writes=other?1:reply.applied;
            for(const event of ['before_write','on_write'])assert.equal(hooks.filter(x=>x===event).length,writes);
            assert.equal(hooks.filter(x=>x==='before_delete').length,reply.deleted);
            const ack=a.import(b.export());
            assert.equal(ack.removed,other?2:1);
            for(const e of [a,b]) assert.deepEqual(queue(e,table),[]);
            evidence(a,'Two SelectChanges calls '+operation,{operation,packet,reply,hooks,final,ack});
        }
    });
}

// The CLI client has no filter or write parameters. The published trigger
// selects just X, then its OnSend handler writes X after reading its data.
export async function serverSelection(t) {
    await pair(t,async(a,b)=>{
        const x=partner(a,'X','First'),y=partner(a,'Y','Excluded');
        const dest=convert(b,table,x);
        const request=exportRequest(a);
        const version=()=>Number(a.sql(`SELECT version$ FROM test_partner WHERE ref$=${lit(x)};`));
        const prior=version();
        a.flag('observe_items');
        a.flag('server_filter',pick(table,x));
        a.flag('during_send',fields('X','Last',x,{'-16':prior}));
        let initial;
        await runtime(a,async call=>{
            refusal(await call({...request,value:{...request.value,5:pick(table,y)}}),'exchange_invalid_parameters');
            initial=ok(await call(request));
            assert.equal(version(),prior+1);
            assert.equal(ok(await call(request)),initial);
            assert.equal(ok(await call(exportRequest(a,request.value[3],1))),initial);
            assert.equal(version(),prior+1);
            a.flag('server_filter',pick(table,y));
            refusal(await call(request),'exchange_export_mismatch');
        });
        const contents=packet=>JSON.parse(packet).items.map(i=>[i.ref,i.data.description$]);
        assert.deepEqual(contents(initial),[[x,'First']]);
        const now=rowFor(a,x);
        assert.equal(now.message_no$,null);
        assert.equal(rowFor(a,y).message_no$,null);
        assert.equal(b.import(initial).applied,1);
        const value=()=>b.sql(`SELECT description$ FROM test_partner WHERE ref$=${lit(dest)};`);
        assert.equal(value(),'First');
        const receipt=a.import(b.export());
        assert.equal(receipt.ack,1);
        assert.equal(receipt.removed,0);
        assert.deepEqual(rowFor(a,x),now);
        a.resetFlags('during_send','server_filter');
        let next;
        await runtime(a,async call=>{next=ok(await call(exportRequest(a)))});
        assert.deepEqual(contents(next).sort(),[[x,'Last'],[y,'Excluded']].sort());
        assert.equal(b.import(next).applied,2);
        assert.equal(value(),'Last');
        assert.equal(a.import(b.export()).removed,2);
        assert.deepEqual(queue(a,table),[]);
        evidence(a,'Server filter and write during SelectChanges',{initial,prior,now,receipt,next});
    });
}

// The same group can occur twice. OnWrite must finish before its next write.
export async function repeatedSets(t) {
    await pair(t,(a,b)=>{
        const id=document(a,'RPT');
        const peer=there(b,id);
        a.sets(info,id,[movement(id,7)]);
        a.rows(rates,[entry('A','X',5)]);
        const filter=[...pickSets(id,info).filter,...select(rates,byOrg('A')).filter];
        const pre=`
            PERFORM pg_temp.movements(${lit(info)},${lit(id)},${json([movement(id,17)])});
            PERFORM pg_temp.group_rows(${lit(rates)},${json([entry('A','X',15)])});`;
        const {packet,items,n}=issue(a,[{filter},{filter,pre},{filter}]);
        assert.equal(items.length,6);
        const values=key=>items.filter(x=>x.type===key).map(x=>x.rows[0].value$);
        assert.deepEqual(values(info),[7,17,17]);
        assert.deepEqual(values(rates),[5,15,15]);
        for (const reg of [info,rates]) assert.deepEqual(queue(a,reg).map(x=>x.message_no$),[n]);
        const msg=b.import(packet);
        assert.equal(msg.applied,6);
        assert.equal(b.value(`(SELECT value$ FROM test_rates WHERE org$='A')`),'15.00');
        assert.deepEqual(records(b,info,peer).map(x=>x.value$),[17]);
        for(const reg of [info,rates]){
            const hooks=events(b,reg);
            assert.deepEqual(hooks.map(v=>v.event),Array(3).fill(['before_write','on_write']).flat());
            assert.deepEqual(queue(b,reg),[]);
        }
        const ack=a.import(b.export());
        assert.equal(ack.removed,2);
        for (const reg of [info,rates])assert.deepEqual(queue(a,reg),[]);
        evidence(a,'Three successive reads of the same independent and subordinate groups',{packet,msg,ack});
    });
}
