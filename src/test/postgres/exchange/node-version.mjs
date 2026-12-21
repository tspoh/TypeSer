import assert from 'node:assert/strict';
import {pair,json,lab} from './lab.mjs';
import {lit} from './stand.mjs';
import {events,evidence,partner,queue,unchanged,fields} from './checks.mjs';
import {orderedSQL} from './races.mjs';

const max=2147483647;
const read=(e,ref)=>JSON.parse(e.sql(`SELECT to_jsonb(n) FROM exchange_nodes n WHERE ref$=${lit(ref)};`));
function seed(e,ref){
    assert(/^exchange_test_[0-9a-f]{32}$/.test(e.s.name));
    assert([e.self,e.address].includes(ref));
    e.sql(`UPDATE exchange_nodes SET version$=${max-1} WHERE ref$=${lit(ref)};`);
    assert.equal(read(e,ref).version$,max-1);
}
function edit(e,ref,expected,value,loading=false) {
    const code=ref===e.self?e.side:e.peer;
    return `pg_temp.write_obj(${e.p},${json(fields(code,value,ref,{'-16':expected}))},${loading})`;
}
function typed(e,ref,expected,value,loading) {
    return e.run(`DO $test$
        DECLARE item exchange_nodes; result a_result:=(false,'{}',false)::a_result;
        BEGIN
            SELECT * INTO STRICT item FROM exchange_nodes WHERE ref$=${lit(ref)};
            ASSERT item.version$=${expected};
            item.description$:=${lit(value)};
            CALL a_call_save_obj(pg_temp.lab_ctx(),result,item,NULL,${loading});
            ASSERT result.failed IS FALSE,result.msg;
            ASSERT item.ref$=${lit(ref)} AND item.version$=${(expected+1)%(max+1)};
        END $test$;`);
}

function updates(e,ref,viaTyped,loading) {
    seed(e,ref);
    const before=read(e,ref);
    for(const phase of ['before_write','on_write'])e.flag(phase,{table:e.plan,observe_version:true});
    const offset=events(e,e.plan,ref).length;
    const states=[before.version$];
    for(const n of [max-1,max,0]){
        const label=(viaTyped?'typed':'json')+n;
        if(n===max){
            unchanged(e,'T48 maximum refuses stale version, refusal and rollback',()=>{
                e.refuse(edit(e,ref,0,'premature',loading),/changed by another session/);
                e.flag('before_write',{table:e.plan,rewrite:'version',version:0});
                e.refuse(edit(e,ref,n,'changed',loading),/BeforeWrite changed the candidate object version/);
                e.flag('before_write',{table:e.plan,observe_version:true});
                e.flag('on_write',{table:e.plan,deny:true});
                e.refuse(edit(e,ref,n,'denied',loading),/Fixture refused change/);
                e.flag('on_write',{table:e.plan,observe_version:true});
                e.run(`BEGIN; DO $rollback$
                    BEGIN PERFORM ${edit(e,ref,n,'aborted',loading)};
                    ASSERT (SELECT version$=0 FROM exchange_nodes WHERE ref$=${lit(ref)});
                    END $rollback$; ROLLBACK;`);
            });
        }
        if(viaTyped)typed(e,ref,n,label,loading);
        else assert.equal(e.value(edit(e,ref,n,label,loading)),ref);
        const actual=read(e,ref);
        assert.deepEqual(actual,{...before,version$:(n+1)%(max+1),description$:label});
        states.push(actual.version$);
        if(n===max)e.refuse(edit(e,ref,n,'late',loading),/changed by another session/);
    }
    const trace=events(e,e.plan,ref).slice(offset)
        .map(v=>[v.event,v.operation,v.load_mode,v.expected_version,v.seen_version]);
    assert.deepEqual(trace,[max-1,max,0].flatMap(n=>[
        ['before_write','update',loading,n,n],['on_write','update',loading,n,(n+1)%(max+1)]]));
    e.resetFlags();
    evidence(e,'T48 cyclic node save',{ref,self:e.self===ref,viaTyped,loading,states,trace});
}

export async function nodeVersions(t) {
    await pair(t,async(e,f)=>{
        const start=e.state();
        const x=partner(e,'Held');
        const pending=queue(e,'test_partner');
        for(const target of [e.address,e.self])for(const viaTyped of [false,true])for(const loading of [false,true]) {
            updates(e,target,viaTyped,loading);
            assert.deepEqual(queue(e,'test_partner'),pending);
            assert.deepEqual(e.state(),{...start,version:1,remaining:max-1});
            assert.equal(e.value(`a_exchange_this_node(${e.p})`),e.self);
        }
        const ref=e.address;
        for(const end of ['COMMIT','ROLLBACK']){
            seed(e,ref);
            e.value(edit(e,ref,max-1,'before'));
            const one=read(e,ref),two=read(e,ref);
            assert.equal(one.version$,max);
            assert.deepEqual(one,two);
            const command=(row,s)=>lab+`SELECT ${edit(e,ref,row.version$,s)};`;
            await orderedSQL(e,'T48 two copies of MAX',command(one,'A'),command(two,'B'),{
                end,error:end==='COMMIT'?/changed by another session/:undefined,
            });
            const current=read(e,ref);
            assert.deepEqual(current,{...one,version$:0,description$:end==='COMMIT'?'A':'B'});
            assert.equal(e.value(edit(e,ref,current.version$,'new read')),ref);
            assert.equal(read(e,ref).version$,1);
            evidence(e,'T48 read zero after race',{end,one,two,current});
        }
        assert.deepEqual(queue(e,'test_partner'),pending);
        assert.equal(f.import(e.export()).applied,1);
        assert.equal(e.import(f.export()).removed,1);
        assert.equal(e.state().version,3);
        unchanged(e,'T48 counters must not decrease and the physical peer must exist',()=>{
            const call=(node,sent)=>`CALL a_exchange_touch_node(pg_temp.tid(${e.p}),${lit(node)},${sent},1);`;
            e.run(call(ref,0),{error:/exchange_node_protected/});
            e.run(call(x.slice(0,-4)+ref.slice(-4),1),{error:/exchange_unknown_node/});
        });
        // The same integer limit is still enforced by a normal catalog.
        assert(/^exchange_test_[0-9a-f]{32}$/.test(e.s.name));
        e.sql(`UPDATE test_partner SET version$=${max} WHERE ref$=${lit(x)};`);
        unchanged(e,'T48 keep normal object overflow',()=>{
            e.refuse(`pg_temp.write_obj('test_partner',${json(fields('Held','edit',x,{'-16':max}))})`,
                /integer out of range|numeric field overflow|check constraint/);
        });
    });
}
