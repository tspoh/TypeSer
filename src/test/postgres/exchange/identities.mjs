import assert from 'node:assert/strict';
import {lit} from './stand.mjs';
import {pair,ids,activate} from './lab.mjs';
import {manual,snapshot,queue,unchanged,hash,partner,convert,evidence} from './checks.mjs';
import {modelFrom,original,init,initSource} from './generation.mjs';
import {party,house,entry,wire} from './wire.mjs';
import {exportRequest,importRequest} from './runtime.mjs';
import {modify,runOnce,ok,accepted,isolated,refusal} from './boundary.mjs';
import {element} from './sets.mjs';

const predefined={$predefined:'house$'};
const group='test_union';
const key=ref=>({$type:party,$ref:ref});
const one=(ref,n)=>({1:[0,ref],2:n});
const reserved=e=>'00000000-0000-0000-0000-00000073'+e.domains[party];

export async function predefinedNames(t) {
    const renamed=original.replace(/^.*house\$:.*\n/gm,'');
    assert(!renamed.includes('house$'));
    const configuration=initSource.replaceAll('/1','/2');
    const next=await modelFrom(renamed,[[init,configuration]]);
    await pair(t,async(a,b)=>{
        const ref=house(a),remote=house(b);
        const w=a.write(wire,{'-2':'Used',9:ref,12:[{1:ref,5:'Line'}]});
        a.rows(group,[one(ref,7)]);
        const survivor=partner(a,'Remove');
        assert.equal(a.remove(party,survivor),'t');
        assert.equal(queue(a,group).length,1);
        assert.equal(queue(a,party)[0].ref$,survivor);
        const rejected=unchanged(a,'T47 real Save to PG cannot drop an assigned predefined name, even under a fresh contract',
            ()=>a.publish(next.payload(a.s.name),{error:/exchange_predefined_unbound/}));
        assert.equal(rejected.stopped,'finalize');
        assert.equal(house(a),ref);
        assert.equal(entry(a,wire,w).lines$[0].partner$,ref);
        activate(a,b);
        const file=a.export();
        const member=element(file,group);
        assert.deepEqual(member.filter,{choice$:key(predefined)});
        assert.deepEqual(member.rows,[{choice$:key(predefined),value$:7}]);
        assert.equal(element(file,party).kind,'deletion');
        assert.deepEqual(element(file,wire).data.partner$,predefined);
        unchanged(b,'T47 raw former number invalid in filter, row, field or deletion',()=>{
            const bad=(type,edit,error)=>b.import(modify(file,m=>edit(m.items.find(i=>i.type===type))),{error});
            bad(group,i=>i.filter.choice$=key(ref),/exchange_reserved_reference/);
            bad(group,i=>i.rows[0].choice$=key(ref),/exchange_reserved_reference/);
            bad(wire,i=>i.data.partner$=ref,/exchange_reserved_reference/);
            bad(party,i=>i.ref=ref,/exchange_reserved_reference/);
            bad(party,i=>i.ref=predefined,/exchange_protected_deletion/);
        });
        const received=b.import(file);
        assert.equal(received.applied,2);
        assert.equal(received.deleted_noop,1);
        const transferred=entry(b,wire,convert(b,wire,w));
        assert.equal(transferred.partner$,remote);
        assert.equal(transferred.lines$[0].partner$,remote);
        b.check(`EXISTS(SELECT FROM test_union WHERE (choice$).r=${lit(remote)} AND value$=7)`);
        assert.equal(a.import(b.export()).removed,3);
        // Disposable late fault after activation. A name from the original
        // mapping alone is not proof that the row still has that identity.
        a.rows(group,[one(ref,9)]);
        a.sql(`UPDATE test_partner SET predefined_name$=NULL WHERE ref$=${lit(ref)};`);
        unchanged(a,'T47 export checks the current row, not just the compiled mapping',()=>{
            a.export({error:/exchange_predefined_unbound/});
        });
        a.sql(`UPDATE test_partner SET predefined_name$='house$' WHERE ref$=${lit(ref)};`);
        const restored=a.export();
        b.sql(`UPDATE test_partner SET predefined_name$=NULL WHERE ref$=${lit(remote)};`);
        unchanged(b,'T47 import also rejects missing name',()=>{
            b.import(restored,{error:/exchange_predefined_unbound/});
        });
        b.sql(`UPDATE test_partner SET predefined_name$='house$' WHERE ref$=${lit(remote)};`);
        assert.equal(b.import(restored).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        evidence(a,'T47 label retained, pending deletion and typed filters preserved, new value accepted',
            {ref,remote,original:hash(file),restored:hash(restored)});
    },{active:false});
}

export async function orphanIdentity(t) {
    await pair(t,async(a,b)=>{
        const raw=reserved(a);
        ids(a,b);
        // An ordinary reference in a nested field, even when its target
        // row is absent, cannot turn a reserved number into a forward link.
        const w=a.write(wire,{'-2':'Forward',12:[{1:raw}]},true);
        unchanged(a,'T47 forbidden unbound forward identity in a table part before activation',()=>{
            a.setup('offer',null,{error:/exchange_predefined_reference/});
        });
        a.write(wire,{'-1':w,'-2':'Resolved',12:[{1:house(a)}]},true);
        assert.equal(partner(a,'Former','Former',raw),raw);
        unchanged(a,'T47 reserved number without a name cannot be activated',()=>{
            a.setup('offer',null,{error:/exchange_predefined_unbound/});
        });
        assert.equal(a.remove(party,raw,true),'t');
        unchanged(a,'T47 pending object deletion without a live row prevents activation',()=>{
            a.setup('offer',null,{error:/exchange_predefined_pending/});
        });
        assert.equal(queue(a,party)[0].ref$,raw);
    },{active:false});
    await pair(t,async(a,b)=>{
        const raw=reserved(a);
        a.rows(group,[one(raw,4)],'write',true);
        a.rows(group,[{1:[0,raw]}],'delete',true);
        a.check('NOT EXISTS(SELECT FROM test_union)');
        ids(a,b);
        unchanged(a,'T47 cleared group with a reserved filter alone prevents activation',()=>{
            a.setup('offer',null,{error:/exchange_predefined_pending/});
        });
    },{active:false});
    await pair(t,async(a,b)=>{
        const raw=reserved(a);
        partner(a,'Former','Former',raw);
        unchanged(a,'T47 reserved number cannot be issued as ordinary live object',()=>{
            a.export({error:/exchange_reserved_reference/});
        });
        assert.equal(a.remove(party,raw,true),'t');
        unchanged(a,'T47 reserved number cannot be issued as ordinary deletion',()=>{
            a.export({error:/exchange_reserved_reference/});
        });
    });
}

// Compare the unmasked server exception with the public CustomTrigger result.
// A successful first item must roll back with a later protected deletion.
export async function protectedDeletion(t) {
    await pair(t,async(a,b)=>{
        const ref=house(a),source=entry(a,party,ref);
        const settings='test_settings';
        manual(a,{table:party,keys:{ref:predefined}});
        const registrations=()=>queue(a,party);
        const [row]=registrations();
        assert.equal(registrations().length,1);
        assert.deepEqual([row.ref$,row.node_ref$,row.channel_id$,row.message_no$],[ref,a.address,a.cycle,null]);
        assert(row.change_id$);
        a.flag('observe_items');
        a.flag('send',{[party]:{action:'delete'},[settings]:{action:'delete'}});
        const req=exportRequest(a);
        const attempt=async(label)=>{
            const before=snapshot(a),state=a.state();
            const verify=()=>{
                assert.deepEqual(registrations(),[row]);
                assert.deepEqual(entry(a,party,ref),source);
                assert.deepEqual(a.state(),state);
                assert.deepEqual(snapshot(a),before);
                assert.equal(b.state().received,0);
            };
            for(let i=0;i<2;i++){
                await isolated(a,label,async()=>refusal(await runOnce(a,req),'exchange_refused'));
                verify();
            }
            a.export({request:req.value[3],error:/exchange_protected_deletion/});
            verify();
            a.run(`DO $$ DECLARE items jsonb; BEGIN
                CALL a_exchange_select_changes(pg_temp.lab_ctx(),${a.p},${a.remote},1,items,NULL,fixture_callback('send'));
                END $$;`,{error:/exchange_protected_deletion/});
            verify();
            evidence(a,'sender rejected protected deletion',{label,registration:row,state,
                before:hash(before),after:hash(snapshot(a)),code:'exchange_refused',internal:'exchange_protected_deletion'});
        };
        await attempt('one predefined key');
        manual(a,{table:settings,defaults:true});
        assert.equal(queue(a,settings).length,1);
        await attempt('settings before predefined key');
        a.flag('send',{[settings]:{action:'delete'}});
        const file=ok(await runOnce(a,req)),message=JSON.parse(file);
        assert.equal(message.header.message_no,1);
        assert.equal(message.header.received_no,0);
        assert.deepEqual(message.items.map(i=>[i.type,i.kind,i.ref]),[
            [settings,'object',{$settings:true}],[party,'object',predefined]]);
        assert.equal(message.items[1].change_id,row.change_id$);
        assert.equal(ok(await runOnce(a,req)),file);
        assert.equal(a.export({request:null,retry:1}),file);
        assert.equal(accepted(await runOnce(b,importRequest(file))).applied,2);
        const numbered=registrations();
        assert.deepEqual(numbered,[{...row,message_no$:1}]);
        const receipt=b.export();
        assert.equal(JSON.parse(receipt).header.received_no,1);
        assert.equal(a.import(receipt,{remove:false}).removed,0);
        assert.deepEqual(registrations(),numbered);
        assert.equal(a.state().ack,1);
        manual(a,{erase:true,upTo:1});
        assert.deepEqual([registrations(),queue(a,settings)],[[],[]]);
        assert.deepEqual(entry(a,party,ref),source);
        evidence(a,'protected deletion recovery',{request:req.value[3],file:hash(file),numbered,sent:a.state(),received:b.state()});

        // A predefined value in an attribute does not protect the ordinary identity.
        const other=a.write(wire,{'-2':'Ordinary',9:ref});
        a.rows('test_rates',[{1:'K',2:'A',3:9}]);
        const seed=a.export();
        assert.deepEqual(element(seed,wire).data.partner$,predefined);
        assert.equal(b.import(seed).applied,2);
        assert.equal(a.import(b.export()).removed,2);
        manual(a,{table:wire,keys:{ref:other}});
        manual(a,{table:'test_rates',keys:{filter:{org$:'K'}}});
        a.flag('send',{[wire]:{action:'delete'},test_rates:{action:'delete'}});
        const erase=ok(await runOnce(a,exportRequest(a)));
        assert.deepEqual([element(erase,wire).kind,element(erase,wire).ref],['deletion',other]);
        assert.deepEqual(element(erase,'test_rates').rows,[]);
        assert.equal(b.import(erase).deleted,1);
        b.check(`NOT EXISTS(SELECT FROM test_wire WHERE ref$=${lit(convert(b,wire,other))})
            AND NOT EXISTS(SELECT FROM test_rates WHERE org$='K')`);
        assert.equal(a.import(b.export()).removed,2);
        assert.equal(entry(a,wire,other).partner$,ref);
    },{left:{numbers:'next'},right:{numbers:'next'}});
}
