import assert from 'node:assert/strict';
import {pair} from './lab.mjs';
import {convert,evidence,hash,partner,unchanged} from './checks.mjs';
import {entry,party,empty} from './wire.mjs';
import {actor} from './groups.mjs';
import {modify} from './boundary.mjs';

// Unlike the transactional journal, this counter survives the refusal.
// Each probe targets a single message with one object. Only the receive
// callback and the two matching write events advance the sequence.
const witness=e=>Number(e.sql('SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM fixture_witness;'));
const journal=e=>JSON.parse(e.sql(`SELECT jsonb_agg(jsonb_build_object(
    'stage',operation,'op',details->'operation','key',details#>'{key,-1}',
    'ref',coalesce(details#>'{data,0,ref$}',details->'ref'),'previous',details#>'{local,0,ref$}',
    'description',details#>'{data,0,description$}','load',details->'load_mode') ORDER BY seq)
    FROM fixture_events WHERE writer=(SELECT writer FROM fixture_events WHERE operation='item'
    AND details->>'direction'='receive' ORDER BY seq DESC LIMIT 1)
    AND operation IN ('item','before_write','on_write');`));

export async function receiptStages(t) {
    await pair(t,async(a,b)=>{
        const x=partner(a,'KeyProbe','Source'),y=convert(b,party,x);
        assert.notEqual(x,y);
        b.flag('observe_items');
        const results=[];
        for(const op of ['insert','update']){
            const insert=op==='insert';
            if(!insert) partner(a,'KeyProbe','Second',x);
            const file=a.export();
            const previous=Number(!insert);
            const trigger={table:party,ref:y,load:true,trace_load:true};
            const probe=target=>{
                b.flag('receive',{trace_key:y,previous,[party]:{action:target==='item'?'refuse':'accept'}});
                for(const event of ['before_write','on_write']) b.flag(event,
                    {...trigger,...(event===target?{deny:true}:{})});
            };
            const reject=(stage,count,error,body=file)=>{
                const n=witness(b);
                unchanged(b,'T28 '+op+' refused at '+stage,()=>b.import(body,{error}));
                assert.equal(witness(b)-n,count,stage);
                results.push({op,stage,calls:count,outcome:'rollback'});
            };
            probe('item');
            reject('identity',0,/exchange_empty_reference/,modify(file,(_m,_h,item)=>item.ref=empty(a,party)));
            if(!insert){
                assert.equal(entry(b,party,y).vat$,'private');
                actor(b,'Partial');
                reject('RLS',0,/exchange_access_denied/);
                actor(b,'Owner');
            }
            reject('item',1,/exchange_item_refused/);
            for(const [event,n] of [['before_write',2],['on_write',3]]){
                probe(event);
                reject(event,n,/exchange_object_refused/);
            }
            probe(null);
            b.flag('before_write',{...trigger,rewrite:'description',value:'Adjusted'});
            const n=witness(b);
            assert.equal(b.import(file).applied,1);
            assert.equal(witness(b)-n,3);
            const events=journal(b);
            assert.deepEqual(events.map(ev=>ev.stage),['item','before_write','on_write']);
            assert(events.every(ev=>ev.ref===y));
            const [receive,...writes]=events;
            assert.equal(receive.key,y);
            assert.equal(receive.description,insert?'Source':'Second');
            assert.equal(receive.previous,insert?null:y);
            assert(writes.every(ev=>ev.op===op&&ev.load));
            assert.equal(entry(b,party,y).description$,'Adjusted');
            b.resetFlags('before_write','on_write','receive');
            assert.equal(a.import(b.export()).removed,1);
            results.push({op,events,packet:hash(file),outcome:'commit'});
            if(insert) partner(b,'KeyProbe','Local',y,true,{1:'private'});
        }
        evidence(b,'T28 envelope and accessible local row, refusals by stage',{x,y,results});
    });
}
