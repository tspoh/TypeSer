import assert from 'node:assert/strict';
import {completeSourceIdentities$} from '../../../platform/configurator/source-authoring.ts';
import {randomUUID} from 'node:crypto';
import {grantsState} from './plan-grants.mjs';
import {modelFiles,pair,admin,json,activate,another} from './lab.mjs';
import {renamedModel,modelFrom,change,md,init,original,initSource} from './generation.mjs';
import {lit} from './stand.mjs';
import {behind} from './races.mjs';
import {ok} from './boundary.mjs';
import {exportRequest} from './runtime.mjs';
import {evidence,hash,unchanged,snapshot,noRight,grantRight,secondUser,exportSQL,queue,closePair} from './checks.mjs';

const draft=source=>completeSourceIdentities$(new Map([[md,source]])).get(md);
const extended=source=>draft(change(change(source,
    'declare contact$: Ref<exchange_nodes>;','declare revision$: string;\n    declare contact$: Ref<exchange_nodes>;'),
    'contact$: {role: attr_ref, type: exchange_nodes, code$: 3},',
    'revision$: {role: attr_scalar, type: sys_string100, code$: 0},\n            contact$: {role: attr_ref, type: exchange_nodes, code$: 3},'));
function singlePlan(source=original,version=1) {
    const one=source.replace(/export type Other_nodes =[\s\S]*?(?=export type Exch_export_in =)/,'')
        .replace(/^.*other_nodes\$read.*\n/gm,'').replaceAll(', other_nodes,',',');
    const sql=initSource.replace('fixture/1','fixture/'+version).replace(/^.*'other_nodes'.*\n/gm,'');
    assert(!/other_nodes/.test(one+sql));
    return modelFrom(one,[[init,sql]]);
}
const noOpenList=source=>source.replace(/^.*(?:known|selected)\$:.*\n/gm,'');
export function keyModel(source,length=24) {
    const raw=change(change(change(source,'md_number, md_temporal,','md_number, md_string, md_temporal,'),
        'amount, calendar_date,','amount, key_label, calendar_date,'),
        'export type Amount =',`export type Key_label = typeof key_label;
export class key_label extends md_string {
    static spec_$: MdModelClassSpec<Key_label> = {
        staticFieldValues$: () => ({code$: 0, description$: "Key label", sites$: [app_site.app$], length$: ${length}} as const satisfies SpecStaticValues<Key_label>),
    } as const satisfies MdModelClassSpec<Key_label>;
}

export type Amount =`);
    const start=raw.indexOf('export class test_full ');
    assert(start>0);
    return draft(raw.slice(0,start)+change(raw.slice(start),'org$: {role: attr_scalar, type: sys_string100,','org$: {role: attr_scalar, type: key_label,'));
}
function minusTable(source) {
    const one=source.replace(/export type Test_full =[\s\S]*?(?=export type Test_calendar =)/,'')
        .replace(/^.*(?:test_full\$|type\$: test_full,).*\n/gm,'').replaceAll(', test_full,',',');
    assert(!/\btest_full\b/.test(one));
    return one;
}
function withoutKey(source) {
    const one=minusTable(source).replace(/export type Key_label =[\s\S]*?(?=export type Amount =)/,'')
        .replaceAll(', key_label,',',');
    assert(!/\bkey_label\b/.test(one));
    return one;
}

function refusePublication(e,model,reason,where='conf-save') {
    const out=unchanged(e,'T02 refusal '+reason.source,()=>e.publish(model.payload(e.s.name),{error:reason}));
    assert.equal(out.stopped,where);
}

export async function removal(t) {
    // Use a dedicated key domain and no md_root list. In the full model
    // removing other_nodes also changes the allowed external type list.
    const ls=keyModel(noOpenList(original)), rs=modelFiles({side:'SUB'});
    const left=await modelFrom(ls);
    const right=await modelFrom(keyModel(noOpenList(rs.get(md))),[[init,rs.get(init)]]);
    const one=await singlePlan(ls), without=await singlePlan(withoutKey(ls),2);
    await pair(t,async (a,b)=>{
        a.write('test_partner',{'-2':'John'});
        a.rows('test_full',[{1:'A',2:'X',3:1}]);
        const first=a.export();
        const common=queue(a,'test_partner');
        const distinct=queue(a,'test_full');
        const oids=()=>a.sql("SELECT 'test_partner$chngr'::regclass::oid,'test_rates$chngr'::regclass::oid;");
        const old=oids();
        a.check(`(SELECT atttypid='key_label'::regtype FROM pg_attribute
            WHERE attrelid='test_full$chngr'::regclass AND attname='org$')`);
        a.publish(one.payload(a.s.name));
        a.check(`to_regclass('other_nodes') IS NULL AND (SELECT count(*)=1 FROM a_exchange_plan_binding)
            AND (SELECT count(*)=21 FROM a_exchange_plan_content)`);
        assert.deepEqual(queue(a,'test_partner'),common);
        assert.deepEqual(queue(a,'test_full'),distinct);
        assert.equal(oids(),old);
        assert.equal(a.export({request:null,retry:1}),first);
        refusePublication(a,without,/exchange_pending_content: .*test_full/);
        assert.equal(b.import(first).applied,2);
        assert.equal(a.import(b.export()).removed,2);
        assert.deepEqual(queue(a,'test_full'),[]);
        closePair(a,b,'disconnect');
        assert.equal(a.state().state,'closed');
        const last=a.publish(without.payload(a.s.name));
        a.check(`to_regclass('test_full$chngr') IS NULL AND to_regclass('test_full') IS NULL
            AND to_regtype('key_label') IS NULL AND (SELECT count(*)=20 FROM a_exchange_plan_content)
            AND (SELECT count(*)=1 FROM a_exchange_channel WHERE stage='closed')`);
        assert.equal(oids(),old);
        evidence(a,'T02 EX7-10 second plan removed, last domain released only after bilateral close',
            {preserved:old,removed:distinct[0].change_id$,pg:last.post.version});
    },{left:{model:left},right:{model:right}});
}

function nodeData(e) {
    return e.sql(`SELECT to_jsonb(n)-'revision$' FROM exchange_nodes n ORDER BY ref$;`);
}
const oid=e=>Number(e.sql("SELECT 'exchange_nodes'::regclass::oid;"));
const history=e=>Object.fromEntries(Object.entries(snapshot(e)).filter(([k])=>
    /^(?:a_exchange_(?!plan_|type$|field$|name$)|fixture_events$)/.test(k)));

export async function shadow(t) {
    const source=extended(original);
    const changed=await modelFrom(source);
    const finalize=await modelFrom(source,[[init,initSource+
        "\nDO $failure$ BEGIN RAISE EXCEPTION 'after_rebuild'; END $failure$;\n"]]);
    const different=await modelFrom(change(original,
        'sys_info_register_field_kind.dimension$, main_filter$: false},\n            value$: {role: attr_scalar, type: amount, code$: 3,',
        'sys_info_register_field_kind.dimension$, main_filter$: true},\n            value$: {role: attr_scalar, type: amount, code$: 3,'));
    const incompatible=await singlePlan();
    await pair(t,async (a,b)=>{
        const x=a.write('test_partner',{'-2':'X','-3':'AX'});
        a.write(a.plan,{'-1':a.address,'-3':a.peer,'-2':'Important',1:'Foo',2:x,3:a.self,4:[{1:x,3:a.self,4:1,5:'line'}]},true);
        assert.equal(b.import(a.export()).applied,1);
        assert.equal(a.import(b.export()).ack,1);
        a.rows('test_rates',[{1:'B',2:'W',3:6}]);
        const request=randomUUID(), body=a.export({request});
        a.rows('test_rates',[{1:'C',2:'H',3:9}]);
        const baseline=queue(a,'test_rates');
        assert.deepEqual(baseline.map(q=>q.message_no$),[2,null]);
        const node=nodeData(a), past=history(a);
        const before=oid(a);
        a.check(`(SELECT sent_no$=2 AND received_no$=1 AND note$='Foo' AND (lines$[1]).text$='line'
            AND exchange_date$>'2000-01-01' FROM exchange_nodes WHERE code$='SUB')`);
        refusePublication(a,different,/exchange_pending_content: .*test_rates/);
        refusePublication(a,incompatible,/exchange_contract_changed/,'finalize');
        a.sql('ALTER TABLE exchange_nodes ADD CONSTRAINT user_note_check CHECK(note$ IS NOT NULL);');
        refusePublication(a,changed,/UNMANAGED_CONSTRAINT_DEPENDENCY/);
        a.sql('ALTER TABLE exchange_nodes DROP CONSTRAINT user_note_check;');
        refusePublication(a,finalize,/after_rebuild/,'finalize');
        assert.equal(oid(a),before);
        a.check(`NOT EXISTS(SELECT FROM pg_attribute WHERE attrelid='exchange_nodes'::regclass
            AND attname='revision$') AND a_exchange_this_node(${a.p})=${lit(a.self)}`);
        a.publish(changed.payload(a.s.name));
        const after=oid(a);
        assert.notEqual(after,before);
        assert.equal(nodeData(a),node);
        assert.deepEqual(history(a),past);
        assert.deepEqual(queue(a,'test_rates'),baseline);
        a.check(`(SELECT count(*)=1 FROM exchange_nodes WHERE predefined_name$='this_node$')
            AND (SELECT bool_and(revision$='') FROM exchange_nodes)
            AND (SELECT count(*)=1 FROM pg_constraint WHERE conrelid='exchange_nodes'::regclass
                AND oid=(a_exchange_plan(${a.p})).node_check AND convalidated)`);
        a.sql("UPDATE exchange_nodes SET predefined_name$='broken$' WHERE code$='SUB';",{error:/a_exchange_node_/});
        assert.equal(a.export({request}),body);
        assert.equal(b.import(body).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        assert.deepEqual(queue(a,'test_rates'),[baseline[1]]);
        evidence(a,'T02 EX7-10 rollback after rebuild, private CHECK restored, issued and unissued queue',
            {before,after,node:hash(node),message:hash(body),state:a.state()});
    });
}

// Preserve a filtered-out revision, a pending explicit return and the
// access witnesses for earlier disclosures through publication.
async function prepareRename(a,b) {
    const save=(e,id,code,name)=>e.write('test_partner',{'-1':id,'-2':name,'-3':code},true);
    const x=a.write('test_partner',{'-2':'Original','-3':'X'});
    const z=a.write('test_partner',{'-2':'Shared','-3':'Z'});
    const doc=a.write('test_document',{'-4':'2026-12-19T00:00:00.000Z','-3':'100',1:'D'});
    assert.equal(b.import(a.export()).applied,3);
    assert.equal(a.import(b.export()).ack,1);
    save(a,x,'X','Changed');
    a.export();
    save(a,x,'X','Original');
    const y=a.write('test_partner',{'-2':'Y','-3':'Y'});
    assert.equal(b.import(a.export({filter:[{type:'test_partner',keys:[{ref:y}]}]})).number,3);
    const bz=b.sql("SELECT ref$ FROM test_partner WHERE code$='Z';");
    save(a,z,'Z','Main');
    save(b,bz,'Z','Sub');
    a.flag('receive',{test_partner:{action:'ignore',send_back:true}});
    const reply=a.import(b.export());
    a.resetFlags('receive');
    assert.equal(reply.ignore,1);
    assert.equal(reply.ack,3);
    assert.equal(reply.send_back,1);
    const verify=()=>a.check(`EXISTS(SELECT FROM a_exchange_disclosure d JOIN a_exchange_key k USING(key_id)
        WHERE d.number=2 AND k.val->>'-1'=${lit(x)}) AND EXISTS(SELECT FROM a_exchange_visibility v
        JOIN a_exchange_key k USING(key_id) WHERE k.val->>'-1'=${lit(doc)})
        AND (SELECT count(*)=2 FROM test_partner$chngr WHERE ref$ IN (${lit(x)},${lit(z)}))`);
    verify();
    for (const n of [4,5,6]) {
        const body=a.export({filter:[{type:'manual_item'}]});
        assert.equal(JSON.parse(body).header.message_no,n);
        assert.equal(b.import(body).number,n);
    }
    a.rows('test_rates',[{1:'A',2:'X',3:1},{1:'B',2:'Y',3:2}]);
    a.rows('test_full',[{1:'A',2:'X',3:3},{1:'B',2:'Y',3:4}]);
    return verify;
}

function rejectLowLevel(a,bound,stale) {
    const lower=(request,extra,error)=>a.run(`DO $phase$ DECLARE
        ctx a_ctx:=${admin}; header jsonb; items jsonb;
        BEGIN
            CALL a_exchange_begin_write(ctx,${a.p},${a.remote},${lit(a.cycle)},${lit(request)},header);
            ${extra}
        END $phase$;`,{error});
    lower(bound.request,'',/exchange_export_exists/);
    lower(stale.request,`CALL a_exchange_select_changes(${a.p},${a.remote},(header->>'message_no')::bigint,
        items,${json(stale.filter)},${lit(stale.dictionary)});`,/exchange_dictionary_changed/);
}

export async function rename(t) {
    const renamed=await renamedModel();
    const broken=await renamedModel({map:false});
    await pair(t,async(a,b)=>{
        const verify=await prepareRename(a,b);
        const dictionary=a.dictionary();
        const never={request:randomUUID(),filter:[{type:'test_rates'}],dictionary};
        const rolled={...never,request:randomUUID()};
        const filter=[
            {type:'test_rates',keys:[{filter:{org$:'A'}},{filter:{org$:'B'}}]},
            {type:'test_full',keys:[{filter:{org$:'A',key_code$:'X'}}]}
        ];
        const seven={request:randomUUID(),filter,dictionary};
        const before=unchanged(a,'T35 EX7-02 first attempt rolled back before commit',()=>
            a.run(`BEGIN; SELECT ${exportSQL(a,rolled)}; ROLLBACK;`));
        assert.equal(JSON.parse(before).header.message_no,7);
        assert.equal(JSON.parse(before).items.filter(v=>v.type==='test_rates').length,2);
        const m7=a.export(seven);
        assert.equal(JSON.parse(m7).header.message_no,7);
        const m8=a.export();
        assert.equal(JSON.parse(m8).header.message_no,8);
        a.rows('test_rates',[{1:'C',2:'Y',3:5}]);
        const login=secondUser(a);
        const issued=a.state();
        assert.equal(issued.ack,3);
        const rows=queue(a,'test_rates');
        const full=queue(a,'test_full');
        const ids=a.sql("SELECT id FROM a_exchange_type WHERE name IN ('test_rates','test_full') ORDER BY name;");
        const data=nodeData(a);
        const old=history(a);
        refusePublication(a,broken,/exchange_contract_changed/,'finalize');
        let replay;
        const published=await a.publish(renamed.payload(a.s.name),{interleave:async script=>{
            const {saved,reply}=await behind(a,'T16 T35 archive retry behind real rename',
                c=>c.query(script),exportRequest(a,seven.request,7));
            replay=reply;
            return saved;
        }});
        assert.equal(ok(replay),m7);
        assert.equal(Number(replay.observed.pg),published.post.version);
        assert.notEqual(a.dictionary(),dictionary);
        a.check(`EXISTS(SELECT FROM pg_policy WHERE polrelid='revised_rates'::regclass AND
            polcmd='r' AND pg_get_expr(polqual,polrelid) LIKE '%enterprise$%')`);
        verify();
        assert.equal(nodeData(a),data);
        assert.deepEqual(history(a),old);
        assert.deepEqual(a.state(),issued);
        assert.equal(a.sql("SELECT id FROM a_exchange_type WHERE name IN ('revised_rates','test_rates') ORDER BY name DESC;"),ids);
        assert.deepEqual(queue(a,'test_rates'),full);
        assert.deepEqual(queue(a,'revised_rates'),rows.map(({org$,...rest})=>({...rest,enterprise$:org$})));
        const reversed=[{type:'test_full',keys:[{filter:{key_code$:'X',org$:'A'}}]},
            {type:'test_rates',keys:filter[0].keys.toReversed()}];
        unchanged(a,'T35 bound old names + order, new names, different actor, unknown ID order of checks',()=>{
            for (const req of [seven,{...seven,filter:reversed},{request:null,retry:7}]) assert.equal(a.export(req),m7);
            assert.equal(a.export({request:null,retry:8}),m8);
            a.export({...seven,filter:[{type:'revised_rates',keys:[{filter:{enterprise$:'A'}}]}],error:/exchange_export_mismatch/});
            a.export({...seven,filter:[filter[0]],error:/exchange_export_mismatch/});
            a.export({...seven,dictionary:a.dictionary(),error:/exchange_export_mismatch/});
            a.refuse(exportSQL(a,{...seven,login}),/exchange_export_mismatch/);
            for (const opt of [never,rolled,{...never,dictionary:null}])
                a.export({...opt,error:/exchange_dictionary_changed/});
            rejectLowLevel(a,seven,rolled);
        });
        noRight(a,'read');
        unchanged(a,'T35 suspended stable-id access to issued message',()=>{
            a.export({...seven,error:/exchange_access_denied/});
            a.export({request:null,retry:7,error:/exchange_access_denied/});
        });
        grantRight(a,'read');
        assert.equal(a.export({...seven,filter:reversed}),m7);
        assert.equal(b.import(m7).number,7);
        assert.equal(a.import(b.export()).ack,7);
        assert.equal(a.state().sent,8);
        unchanged(a,'T35 released M7 cannot be reissued',()=>{
            a.export({...seven,error:/export_released/});
            a.export({request:null,retry:7,error:/export_released/});
        });
        noRight(a,'export');
        a.publish(renamed.payload(a.s.name));
        unchanged(a,'T35 permanently revoked export after publication',()=>{
            a.export({request:null,retry:8,error:/exchange_access_denied/});
            a.export({error:/exchange_access_denied/});
        });
        assert.equal(a.state().sent,8);
        evidence(a,'T02 T35 EX7-02 stable IDs, no M9, RLS witnesses and pending keys survived rename',
            {pg:published.post.version,dictionary,newDictionary:a.dictionary(),m7:hash(m7),m8:hash(m8),state:a.state()});
    });
}

export async function contractHistory(t) {
    const source=noOpenList(original);
    const excluded=change(source,'            {type$: test_full, auto_record$: sys_auto_change_record.allow$},','');
    const start=excluded.indexOf('export class test_full ');
    const changed=excluded.slice(0,start)+change(excluded.slice(start),'value$: {role: attr_scalar, type: amount,','value$: {role: attr_scalar, type: sys_integer,');
    const model=(text,rev=1,sub=false)=>modelFrom(text,[[init,initSource.replace('fixture/1','fixture/'+rev)
        .replaceAll("'MAIN', 'SUB'",sub?"'SUB', 'MAIN'":"'MAIN', 'SUB'")]]);
    const left={model:await model(source)},right={model:await model(source,1,true)};
    const out=await model(excluded),incompatible=await model(changed),deleted=await model(minusTable(source));
    const next=await model(changed,2),remote=await model(changed,2,true);
    await pair(t,(a,b)=>{
        const request=randomUUID();
        a.rows('test_full',[{1:'K',2:'A',3:1}]);
        const old=a.export({request});
        a.publish(out.payload(a.s.name));
        const reject=()=>{for(const item of [incompatible,deleted])
            refusePublication(a,item,/exchange_contract_changed: exchange_nodes fixture\/1.*test_full/,'finalize')};
        reject();
        a.publish(left.model.payload(a.s.name));
        assert.equal(queue(a,'test_full').length,0);
        assert.equal(a.export({request}),old);
        assert.equal(b.import(old).applied,1);
        a.import(b.export());
        a.publish(out.payload(a.s.name));
        unchanged(a,'active contract',()=>a.publish(next.payload(a.s.name),{error:/exchange_active_contract/}));
        closePair(a,b,'disconnect');
        reject();
        a.publish(next.payload(a.s.name));
        b.publish(remote.payload(b.s.name));
        a.check(`(SELECT count(*)=2 FROM a_exchange_contract WHERE plan_type_id=pg_temp.tid(${a.p}))
            AND EXISTS(SELECT FROM a_exchange_packet WHERE channel_id=${lit(a.cycle)} AND number=1 AND outgoing AND body IS NULL)`);
        const archived=a.cycle;
        activate(a,b);
        const file=a.export();
        assert.equal(JSON.parse(file).header.contract_id,'fixture/2');
        assert.equal(b.import(file).applied,0);
        unchanged(a,'retired request',()=>a.export({request,cycle:archived,error:/exchange_channel|exchange_.*cycle|exchange_wrong/}));
        evidence(a,'contract transition',{archived,current:a.cycle});
    },{left,right});
}

export async function planRemoval(t) {
    const source=noOpenList(original);
    const left={plan:'other_nodes',model:await modelFrom(source)};
    const right={plan:'other_nodes',model:await modelFrom(source,[[init,initSource.replaceAll("'MAIN', 'SUB'","'SUB', 'MAIN'")]])};
    const removed=await singlePlan(source);
    const recreated=await modelFrom(draft(change(source,'code$: 133, description$: "Other nodes"','code$: 0, description$: "Other nodes"')));
    await pair(t,(a,b)=>{
        const prev=a.value(`pg_temp.tid(${a.p})`);
        const neighbor=()=>a.value("(a_exchange_plan('exchange_nodes')).this_node");
        const unchangedNode=neighbor();
        a.write('test_partner',{'-2':'Archived'});
        const request=randomUUID(),packet=a.export({request});
        assert.equal(b.import(packet).applied,1);
        refusePublication(a,removed,/exchange_plan_in_use/);
        assert.equal(a.export({request}),packet);
        a.import(b.export());
        a.export({request,error:/export_released/});
        secondUser(a);
        a.run(`CALL a_exchange_suspend(pg_temp.lab_ctx(),${a.p},${a.remote},${lit(a.cycle)},'2@localhost','record',true);`);
        closePair(a,b,'disconnect');
        const prior=grantsState(a,prev);
        assert(prior.acl.length && prior.suspensions.length===1);
        const other=another(a,b.side,'exchange_nodes'),remote=another(b,a.side,'exchange_nodes');
        activate(other,remote);
        other.grant(other.peer,other.plan,undefined,'2@localhost');
        other.run(`CALL a_exchange_suspend(pg_temp.lab_ctx(),${other.p},${other.remote},${lit(other.cycle)},'2@localhost','record',true);`);
        const keep=a.value("pg_temp.tid('exchange_nodes')");
        const sibling=grantsState(a,keep);
        assert(sibling.acl.length && sibling.suspensions.length===1);
        const checkGrants=()=>{
            const old=grantsState(a,prev),current=grantsState(a,keep);
            assert.deepEqual([old.acl,old.suspensions],[[],[]]);
            assert.deepEqual(current.acl,sibling.acl);
            assert.deepEqual(current.suspensions,sibling.suspensions);
            assert.equal(other.state().channel,other.cycle);
        };
        const past=()=>a.value(`(SELECT jsonb_agg(to_jsonb(p) ORDER BY outgoing,number) FROM a_exchange_packet p WHERE channel_id=${lit(a.cycle)})`);
        const archive=past();
        const bad=removed.payload(a.s.name);
        bad.configuration_saved[0].sql+="\nDO $$ BEGIN RAISE EXCEPTION 'test rollback'; END $$;";
        unchanged(a,'rolled back plan removal',()=>a.publish(bad,{error:/test rollback/}));
        assert.deepEqual(grantsState(a,prev),prior);
        a.publish(removed.payload(a.s.name));
        checkGrants();
        assert.equal(past(),archive);
        assert.equal(neighbor(),unchangedNode);
        refusePublication(a,left.model,/exchange_peer_mismatch/);
        a.publish(recreated.payload(a.s.name));
        const id=a.value(`pg_temp.tid(${a.p})`);
        assert.notEqual(id,prev);
        assert.notEqual(a.value(`a_exchange_this_node(${a.p})`),a.self);
        const node=a.node(a.peer);
        assert.notEqual(node,a.address);
        assert.equal(a.state().sent,0);
        assert.equal(a.state().received,0);
        assert.equal(a.state().channel,null);
        a.check(`NOT EXISTS(SELECT FROM a_exchange_acl WHERE plan_type_id=${lit(id)})
            AND NOT EXISTS(SELECT FROM a_exchange_suspension WHERE plan_type_id=${lit(id)})`);
        a.export({request,error:/exchange_access_denied|exchange_channel|exchange_inactive/});
        assert.equal(past(),archive);
        assert.equal(neighbor(),unchangedNode);
        checkGrants();
        evidence(a,'recreate fresh',{prev,id,archive:hash(archive),prior,other:sibling,retired:grantsState(a,prev)});
        a.remove(a.plan,node);
        a.publish(removed.payload(a.s.name));
    },{left,right});
    // A plan without peers can be removed even after its administrator
    // provisioned future addresses. Reuse must not activate a prior grant.
    await pair(t,a=>{
        const plan='other_nodes';
        a.grant('AGAIN',plan);
        a.publish(removed.payload(a.s.name));
        a.publish(left.model.payload(a.s.name));
        a.write(plan,{'-1':a.value("a_exchange_this_node('other_nodes')"),'-3':'MAIN'});
        const node=a.node('AGAIN',plan);
        const expression=`a_exchange_setup(pg_temp.lab_ctx(),'other_nodes',${lit(node)},${lit(randomUUID())},${lit(randomUUID())},'offer',NULL)`;
        unchanged(a,'unissued grant does not leak',()=>a.refuse(expression,/exchange_access_denied/));
        a.grant('AGAIN',plan);
        assert(JSON.parse(a.value(expression)).channel);
    },{left:{model:left.model},right:{model:right.model},active:false});
}
