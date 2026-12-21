import assert from 'node:assert/strict';
import {pair} from './lab.mjs';
import {lit} from './stand.mjs';
import {partner,queue,evidence,snapshot,hash} from './checks.mjs';

// Every probe is a distinct transaction, including successful changes.
// Keep the full row so that the flag or address is the only edited field.
const trial=`
CREATE FUNCTION pg_temp.node_trial(subject uuid,action text,loading boolean) RETURNS jsonb LANGUAGE plpgsql AS $test$
DECLARE
    ctx a_ctx:=pg_temp.lab_ctx();
    res a_result:=(false,'{}',false)::a_result;
    entry exchange_nodes;
    removed boolean;
    audit jsonb;
    reason text;
    since bigint;
    own uuid;
    events jsonb;
    access text;
    c a_exchange_channel;
BEGIN
    SELECT * INTO STRICT c FROM a_exchange_channel WHERE stage='active';
    SELECT * INTO STRICT entry FROM exchange_nodes WHERE ref$=subject;
    SELECT max(seq) INTO since FROM fixture_events;
    BEGIN
        IF action='delete' THEN
            CALL a_delete_obj_tracked(ctx,res,pg_temp.tid('exchange_nodes'),subject,entry.version$,loading,removed,audit);
        ELSE
            CASE action
                WHEN 'mark' THEN entry.is_deleted$:=true;
                WHEN 'rename' THEN entry.code$:='Changed';
                WHEN 'sent' THEN entry.sent_no$:=entry.sent_no$+1;
                WHEN 'received' THEN entry.received_no$:=entry.received_no$+1;
                WHEN 'date' THEN entry.exchange_date$:='2031-06-01';
            END CASE;
            CALL a_call_save_obj(ctx,res,entry,NULL,loading);
        END IF;
        IF res.failed THEN reason:=res.msg::text; END IF;
    EXCEPTION WHEN raise_exception THEN reason:=SQLERRM;
    END;
    SELECT coalesce(jsonb_agg(jsonb_build_array(operation,details->'load_mode') ORDER BY seq),'[]')
        INTO events FROM fixture_events WHERE seq>since AND details->>'table'='exchange_nodes';
    BEGIN
        own:=a_exchange_this_node('exchange_nodes');
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM<>'exchange_this_node_missing' THEN RAISE; END IF;
    END;
    BEGIN
        PERFORM a_exchange_channel_for(ctx,'exchange_nodes',c.peer,'export',c.channel_id);
        access:='allowed';
    EXCEPTION WHEN raise_exception THEN access:=SQLERRM;
    END;
    RETURN jsonb_build_object('reason',reason,'removed',removed,'self',own,'access',access,'events',events,
        'member',(SELECT to_jsonb(n) FROM exchange_nodes n WHERE ref$=subject),
        'active',EXISTS(SELECT FROM a_exchange_channel t WHERE t.channel_id=c.channel_id AND t.stage='active'),
        'archive',(SELECT count(*) FROM a_exchange_packet WHERE channel_id=c.channel_id AND outgoing AND NOT accepted AND body IS NOT NULL),
        'held',(SELECT count(*) FROM test_partner$chngr WHERE node_ref$=c.peer AND message_no$ IS NOT NULL));
END $test$;`;

export async function activeNodes(t){
    await pair(t,(a,b)=>{
        partner(a,'Local');
        partner(b,'Inbound');
        assert.equal(a.import(b.export()).applied,1);
        const issued=a.export();
        const free=a.node('Free');
        a.grant('Free');
        const initial=snapshot(a);
        const held=queue(a,'test_partner');
        assert.equal(held.filter(r=>r.node_ref$===a.address&&r.message_no$===1).length,1);
        const before=JSON.parse(a.sql('SELECT jsonb_object_agg(ref$,to_jsonb(n)) FROM exchange_nodes n;'));
        const records=[];
        for(const [role,ref] of [['self',a.self],['peer',a.address],['free',free]])
            for(const load of [false,true])for(const action of ['mark','delete','rename','sent','received','date']){
                const result=JSON.parse(a.run(`BEGIN; ${trial}
                    SELECT pg_temp.node_trial(${lit(ref)},${lit(action)},${load});
                    ROLLBACK;`));
                const erasing=action==='delete';
                const allowed=role==='free'||(role==='self'?load&&(erasing||action==='mark'):action==='mark');
                assert.equal(result.reason===null,allowed,JSON.stringify({role,load,action,result}));
                if(!allowed){
                    const reason=erasing?(role==='peer'?/exchange_node_in_use/:/Predefined objects cannot be deleted/):/exchange_node_protected/;
                    assert.match(result.reason,reason);
                    assert.deepEqual(result.member,before[ref]);
                    assert.deepEqual(result.events,[]);
                }else{
                    const verb=erasing?'delete':'write';
                    assert.deepEqual(result.events,[['before_'+verb,load],['on_'+verb,load]]);
                    if(erasing){
                        assert.equal(result.removed,true);
                        assert.equal(result.member,null);
                    }else{
                        const field={mark:'is_deleted$',rename:'code$',sent:'sent_no$',received:'received_no$',date:'exchange_date$'}[action];
                        const value={mark:true,rename:'Changed',sent:1,received:1,date:'2031-06-01T00:00:00'}[action];
                        assert.deepEqual(result.member,{...before[ref],[field]:value,version$:before[ref].version$+1});
                    }
                }
                const missing=allowed&&erasing&&role==='self';
                assert.equal(result.self,missing?null:a.self);
                if(missing)assert.match(result.access,/exchange_(access_denied|unknown_node|this_node_missing)/);
                else assert.equal(result.access,'allowed');
                assert(result.active);
                assert.equal(result.held,1);
                assert.equal(result.archive,1);
                const after=snapshot(a);
                assert.deepEqual(after,initial);
                records.push({role,ref,load,action,result,after:hash(after)});
            }
        assert.equal(a.value(`a_exchange_this_node(${a.p})`),a.self);
        assert.equal(a.export({request:null,retry:1}),issued);
        assert.deepEqual(queue(a,'test_partner'),held);
        evidence(a,'T03 active node operations with rollback',{initial,issued:hash(issued),records});
        assert.equal(b.import(issued).applied,1);
        assert.equal(a.import(b.export()).removed,1);
    });
}
