import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import * as ck from '../checks.mjs';
import {third} from '../lab.mjs';
import {lit} from '../stand.mjs';

function status(e){
    return JSON.parse(e.sql(`SELECT json_build_object(
        'objects',(SELECT jsonb_object_agg(code$,description$) FROM test_partner WHERE code$ IN ('X01','R01','Z01')),
        'versions',(SELECT jsonb_object_agg(code$,version$) FROM test_partner WHERE code$ IN ('X01','R01','Z01')),
        'rates',(SELECT coalesce(jsonb_object_agg(org$,value$),'{}') FROM test_rates WHERE key_code$='K'),
        'queues',json_build_array((SELECT count(*) FROM test_partner$chngr),(SELECT count(*) FROM test_rates$chngr)),
        'work',(SELECT count(*) FROM a_exchange_work),
        'contexts',(SELECT count(*) FROM a_exchange_context),
        'keys',(SELECT jsonb_agg(to_jsonb(q) ORDER BY ref$,node_ref$) FROM test_partner$chngr q),
        'state',a_exchange_node_status(${e.p},${e.remote}));`));
}

function verifyPacket(wire,number,to,...items){
    const data=JSON.parse(wire);
    assert.equal(data.header.to,to);
    assert.equal(data.header.message_no,number);
    assert.deepEqual(data.items.map(i=>i.data.code$).sort(),items.sort());
    return {number,to,items,ids:data.items.map(i=>i.change_id),digest:ck.hash(wire)};
}

export async function durable(t,out,{observe}){
    for(const commitA of [true,false])await k.activeClients(t,async({a,b,ids,sub,msg})=>k.withClients(a,3,async(A,B,O)=>{
        const {X01:x,R01:y}=ids;
        const write=(code,val)=>k.write(ids[code],code,val);
        const stale=()=>`pg_temp.lk_stale(${lit(x)},(SELECT version$ FROM test_partner WHERE ref$=${lit(x)}))`;
        await B.query(`CREATE FUNCTION pg_temp.lk_stale(id uuid,v bigint) RETURNS text LANGUAGE plpgsql AS $test$
        BEGIN
            RETURN pg_temp.write_obj('test_partner',jsonb_build_object('-1',id,'-2','B-optimistic','-3','X01','-16',v),false)::text;
        EXCEPTION WHEN OTHERS THEN
            IF position('Object was changed by another session' in SQLERRM)>0 THEN RETURN 'optimistic_refusal'; END IF;
            RAISE;
        END $test$;`);
        let fact;
        const rollbackB=v=>v==='optimistic_refusal';
        async function race(id,left,right,expected){
            const before=status(a);
            const p=await k.pairProbe([A,B,O],left,right,{commitA,commitB:true,rollbackB});
            fact={...p,id,expected,before,immediate:status(a),packets:[]};
            if(!observe)assert.equal(p.result,expected,id);
            assert.equal(p.B.commit,!(commitA && (id==='L02'||id==='L16')));
            assert.equal(fact.immediate.contexts,0);
            return [p.A.value,p.B.value];
        }
        function settle(){
            const next=a.export();
            assert.equal(b.import(next).status,'accepted');
            assert.equal(a.import(b.export()).status,'accepted');
            const [av,bv]=[status(a),status(b)];
            assert.deepEqual(av.objects,bv.objects);
            assert.deepEqual(av.rates,bv.rates);
            for(const v of [av,bv]){
                assert.deepEqual(v.queues,[0,0]);
                assert.equal(v.work,0);
                assert.equal(v.contexts,0);
                assert.equal(v.state.state,'active');
            }
            for(const [u,v] of [[av,bv],[bv,av]])assert.equal(u.state.sent,v.state.received);
            out.add('durable',{...fact,settled:[av,bv]});
            console.log(fact.id,commitA?'commit':'rollback',fact.result,fact.B.commit?'B committed':'B stale',av.state.sent);
            return av;
        }
        let r=await race('L15',k.receive(a,msg),write('R01','L15-B'),'P');
        assert.equal(JSON.parse(r[0]).applied,1);
        assert.equal(r[1],y);
        assert.equal(fact.immediate.versions.X01,fact.before.versions.X01+Number(commitA));
        assert.equal(fact.immediate.versions.R01,fact.before.versions.R01+1);
        if(!commitA)assert.equal(a.import(msg).applied,1);
        let state=settle();
        assert.equal(state.objects.X01,'from-SUB-LOCK');
        assert.equal(state.objects.R01,'L15-B');

        b.value(k.write(sub.X01,'X01','L16-A'));
        const incoming=b.export();
        r=await race('L16',k.receive(a,incoming),stale(),'W');
        assert.equal(JSON.parse(r[0]).applied,1);
        assert.equal(r[1],commitA?'optimistic_refusal':x);
        assert.equal(fact.immediate.objects.X01,commitA?'L16-A':'B-optimistic');
        assert.equal(fact.immediate.versions.X01,fact.before.versions.X01+1);
        if(!commitA){
            assert.equal(fact.immediate.keys[0].message_no$,null);
            assert.equal(a.import(incoming).applied,1);
        }
        assert.equal(settle().objects.X01,'L16-A');

        r=await race('L01',write('X01','L01-A'),write('R01','L01-B'),'P');
        assert.deepEqual(r,[x,y]);
        state=settle();
        assert.equal(state.objects.X01,commitA?'L01-A':'L16-A');
        assert.equal(state.objects.R01,'L01-B');
        assert.equal(state.versions.X01,fact.before.versions.X01+Number(commitA));
        assert.equal(state.versions.R01,fact.before.versions.R01+1);
        r=await race('L02',write('X01','L02-A'),stale(),'W');
        assert.deepEqual(r,[x,commitA?'optimistic_refusal':x]);
        assert.equal(settle().objects.X01,commitA?'L02-A':'B-optimistic');

        await race('L04',k.setRows('X01',11),k.setRows('R01',22),'P');
        assert.deepEqual(settle().rates,commitA?{X01:11,R01:22}:{R01:22});
        await race('L05',k.setRows('X01',31),k.setRows('X01',32),'W');
        assert.deepEqual(settle().rates,{X01:32,R01:22});
        function change(id){
            for(const code of ['X01','R01'])a.value(write(code,id+'-'+code));
            assert.deepEqual(status(a).queues,[2,0]);
        }
        for(const id of ['Q02','Q05']){
            change(id);
            const [packet,ref]=await race(id,k.send(a,id==='Q05'?x:null),write('R01',id+'-B'),id==='Q02'?'W':'P');
            assert.equal(ref,y);
            const keys=id==='Q05'?['X01']:['X01','R01'];
            fact.packets.push(verifyPacket(packet,fact.before.state.sent+1,'SUB',...keys));
            const later=ck.rowFor(a,y);
            assert.notEqual(later.change_id$,fact.before.keys.find(q=>q.ref$===y).change_id$);
            assert.equal(later.message_no$,null);
            assert.equal(fact.immediate.state.sent,fact.before.state.sent+Number(commitA));
            if(commitA){
                assert.equal(b.import(packet).applied,keys.length);
                assert.equal(a.import(b.export()).removed,1);
                assert.deepEqual(ck.rowFor(a,y),later);
                fact.newerSurvivedAck=true;
            }
            assert.equal(settle().objects.R01,id+'-B');
        }
        change('Q09');
        const [p1,p2]=await race('Q09',k.send(a,x),k.send(a,y),'W');
        const n=fact.before.state.sent+1;
        fact.packets.push(verifyPacket(p1,n,'SUB','X01'),
                verifyPacket(p2,n+Number(commitA),'SUB','R01'));
        assert.equal(fact.immediate.state.sent,n+Number(commitA));
        if(commitA)assert.equal(b.import(p1).applied,1);
        assert.equal(b.import(p2).applied,1);
        assert.equal(a.import(b.export()).removed,commitA?2:1);
        assert.equal(settle().objects.R01,'Q09-R01');

            // Registration commits while the completed import still owns its
            // data key. Neither a rollback nor a commit can discard that intent.
        b.value(k.write(sub.X01,'X01','L37-in'));
        const wire=b.export();
        const [received,recorded]=await race('L37',k.receive(a,wire),k.record(a,x),'P');
        assert.equal(JSON.parse(received).applied,1);
        assert.equal(recorded,'true');
        assert.equal(fact.immediate.objects.X01,commitA?'L37-in':fact.before.objects.X01);
        assert.equal(fact.immediate.keys.length,1);
        assert.equal(fact.immediate.keys[0].ref$,x);
        assert.equal(fact.immediate.keys[0].message_no$,null);
        if(!commitA)assert.equal(a.import(wire).applied,1);
        assert.equal(settle().objects.X01,'L37-in');

        change('Q10');
        await third(a,async(route,remote)=>{
            for(const nonempty of [false,true]){
                if(nonempty){
                    ck.manual(a,{table:'test_partner',keys:[{ref:x}]});
                    ck.manual(route,{table:'test_partner',keys:[{ref:y}]});
                }
                const [mainWire,otherWire]=await race(nonempty?'Q10-data':'Q10',k.send(a,x),k.send(route),'P');
                fact.packets.push(verifyPacket(mainWire,fact.before.state.sent+1,'SUB','X01'),
                    verifyPacket(otherWire,nonempty?2:1,'BRANCH',...nonempty?['R01']:[]));
                assert.equal(remote.import(otherWire).applied,Number(nonempty));
                assert.equal(route.import(remote.export()).removed,Number(nonempty));
                if(commitA){
                    assert.equal(b.import(mainWire).applied,1);
                    assert.equal(a.import(b.export()).removed,1);
                }
                assert.equal(settle().objects.X01,'Q10-X01');
            }
            assert.equal(status(remote).objects.R01,'Q10-R01');
        });
    }));
}
