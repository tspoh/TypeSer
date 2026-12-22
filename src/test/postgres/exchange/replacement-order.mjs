import assert from 'node:assert/strict';
import {pair,modelDirectory,modelFiles} from './lab.mjs';
import {read,change} from './generation.mjs';
import {materialize} from './materialize.mjs';
import {released} from './released.mjs';
import {lit} from './stand.mjs';
import {events,queue,unchanged,evidence} from './checks.mjs';
import {select,byOrg} from './groups.mjs';

// During OnWrite the same channel is still applying. Probe the sort of the
// stored rows independently with a local attribute absent from its node map.
async function storedProbe(release) {
    const files=modelFiles({side:'SUB'});
    const name=modelDirectory+'/triggers/records_on_write-on_write.sql';
    files.set(name,change(read(name),'    CALL fixture_event',`    IF EXISTS (SELECT FROM fixture_flags WHERE key='check_order') THEN
        IF NOT (SELECT array_agg(r.member$::uuid ORDER BY a_exchange_local_order(
                 pg_temp.tid('test_links'),to_jsonb(r)||jsonb_build_object('blocker$',c.ref$)))
                 =ARRAY[a_exchange_node_by_code('exchange_nodes','MAIN'),a_exchange_this_node('exchange_nodes')]
                FROM test_links r CROSS JOIN exchange_nodes c WHERE org$='A' AND c.code$='LOCAL') THEN
            RAISE EXCEPTION 'wrong member order';
        END IF;
    END IF;
    CALL fixture_event`));
    return materialize(modelDirectory,{files,release});
}

export async function replacementOrder(t) {
    for(const release of [true,false])await orderedGroups(t,release);
}

export async function orderedGroups(t,release,scenarios=['replace','clear','stored']) {
    const probe=await storedProbe(release);
    const main=await materialize(modelDirectory,{release});
    for (const scenario of scenarios) await pair(t,(a,b)=>{
        const type='test_links',local=b.node('LOCAL');
        const row=(member,value,blocker,org='A')=>({1:org,2:member,3:value,4:blocker});
        const old=scenario==='stored'?b.address:local;
        b.rows(type,[row(b.self,12,old),row(b.address,11,old),row(b.self,99,local,'B')]);
        b.check(`NOT EXISTS (SELECT FROM a_exchange_node_map WHERE channel_id=${lit(a.cycle)}
            AND node_ref=${lit(local)})`);
        const initial=queue(b,type),previous=events(b,type).length;
        const outgoing=[row(a.address,22,a.self),row(a.self,21,a.self)];
        a.rows(type,scenario==='stored'?outgoing.toReversed():outgoing);
        if(scenario==='clear')a.rows(type,outgoing.map(r=>({1:r[1],2:r[2]})),'delete');
        const body=a.export(select(type,byOrg('A')));
        const {items,header}=JSON.parse(body);
        assert.equal(header.message_no,1);
        assert.equal(items.length,1);
        assert.deepEqual(items[0].rows.map(r=>r.member$.$node.code),scenario==='clear'?[]:['MAIN','SUB']);
        assert(!body.includes('LOCAL'));
        if(scenario==='stored')b.flag('check_order');
        console.log('group order',release?'2.0.17':'current',scenario);
        if(release) {
            unchanged(b,'release rollback '+scenario,()=>b.import(body,{error:/exchange_write_refused/}));
            assert.equal(b.state().received,0);
            const localRow="(SELECT to_jsonb(r)||jsonb_build_object('blocker$',"+lit(local)+"::uuid) FROM test_links r WHERE org$='A' LIMIT 1)";
            b.refuse(`(SELECT a_exchange_row(ch,pg_temp.tid('test_links'),${localRow},'encode')
                FROM a_exchange_channel ch WHERE channel_id=${lit(a.cycle)})`,/exchange_unmapped_node/);
            return;
        }
        assert.equal(b.import(body).applied,1);
        b.resetFlags('check_order');
        const history=events(b,type).slice(previous);
        assert.deepEqual(history.map(e=>e.event),['before_write','on_write']);
        const keys=[b.address,b.self].map(ref=>({1:'A',2:ref}));
        for(const e of history){
            assert.deepEqual(e.original_keys,keys);
            assert.equal(e.initial.sender,b.address);
            assert(e.load_mode && e.current.replacement);
        }
        assert.deepEqual(history[1].final_keys,scenario==='clear'?[]:keys);
        const rows=JSON.parse(b.value(`(SELECT jsonb_agg(jsonb_build_array(org$,member$,value$,blocker$)
                ORDER BY value$) FROM test_links)`));
        assert.deepEqual(rows,[...scenario==='clear'?[]:[
            ['A',b.address,21,b.address],['A',b.self,22,b.address]],['B',b.self,99,local]]);
        const live=queue(b,type);
        assert.equal(live.length,4);
        const changed=live.find(r=>r.node_ref$===local&&r.org$==='A');
        assert(changed?.change_id$);
        assert.notEqual(changed.change_id$,initial.find(r=>r.node_ref$===local&&r.org$==='A').change_id$);
        assert.deepEqual(live,initial.map(r=>r.node_ref$===local&&r.org$==='A'?{...r,change_id$:changed.change_id$}:r));
        assert.equal(b.state().received,1);
        const receipt=b.export({filter:[{type:'manual_item'}]});
        assert.equal(JSON.parse(receipt).header.received_no,1);
        assert.equal(a.import(receipt).removed,1);
        assert.equal(queue(a,type,`node_ref$=${lit(a.address)}`).length,0);
        const bad=b.export.bind(b,{...select(type,byOrg('B')),error:/exchange_unmapped_node/});
        unchanged(b,'unmapped attribute still refused on export',bad);
        assert.equal(b.state().sent,1);
        evidence(b,'group sort '+scenario,{rows,order:history[1].final_keys});
    },{old:release?released:false,left:{model:main},right:{model:probe}});
}
