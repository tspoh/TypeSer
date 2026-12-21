import assert from 'node:assert/strict';
import {pair,json} from './lab.mjs';
import {lit} from './stand.mjs';
import {events,evidence,partner,secondUser,unchanged,hash} from './checks.mjs';
import {runtime,importRequest} from './runtime.mjs';
import {refusal,accepted} from './boundary.mjs';

const first='AbC',second='ЯёЖ';
const invalid=['',' ','  ','MISSING','АbC','ЯеЖ']; // А in АbC is Cyrillic.
const variants=source=>[source,source.toLowerCase(),source.toUpperCase(),source+' ',source.toLowerCase()+'  ',' '+source,source[0]];
export const emptyNode=ref=>'00000000-0000-0000-0000-00000000'+ref.slice(-4);
export const findNode=(e,code,plan=e.plan,login='1@localhost')=>
    e.value(`a_exchange_find_by_code(pg_temp.lab_ctx(${lit(login)}),${lit(plan)},${lit(code)})`);

function searches(e) {
    const other='other_nodes';
    const own=e.value(`a_exchange_this_node(${lit(other)})`);
    const zero=emptyNode(e.self);
    const empty=emptyNode(own);
    assert.notEqual(zero,empty);
    assert.equal(findNode(e,'',other),own);
    assert.equal(findNode(e,' ',other),own);
    assert.equal(findNode(e,'never',other),empty);
    assert.equal(findNode(e,e.side,other),empty);
    e.refuse("a_exchange_find_by_code(pg_temp.lab_ctx(),'test_partner','')",/exchange_unknown_plan/);
    e.refuse(`a_exchange_find_by_code(pg_temp.lab_ctx(),${e.p},NULL)`,/exchange_invalid_address/);
    e.refuse(`a_exchange_node_by_code(${e.p},'Missing')`,/exchange_unknown_node/);
    const catalog=new Map([[e.side,e.self],[e.peer,e.address]]);
    const probes=[...variants(e.side),...invalid,...variants(e.peer)];
    const cases=[];
    for(const input of probes){
        const stored=[...catalog.keys()].find(x=>x.toLowerCase()===input.trimEnd().toLowerCase());
        const expected=catalog.get(stored)??zero;
        const ref=findNode(e,input);
        assert.equal(ref,expected,input);
        if(!catalog.has(input))e.refuse(`a_exchange_node_by_code(${e.p},${lit(input)})`,/exchange_unknown_node/);
        else assert.equal(ref,e.value(`a_exchange_node_by_code(${e.p},${lit(input)})`));
        const attempt=loading=>{
            const expr=`pg_temp.write_obj(${e.p},${json({'-3':input})},${loading})`;
            if(stored){
                e.refuse(expr,/exchange_node_protected|duplicate|unique/i);
                return false;
            }
            const data=JSON.parse(e.run(`BEGIN;
                SELECT ${expr} AS node \\gset
                SELECT jsonb_build_array(ref$=:'node'::uuid,code$,a_exchange_find_by_code(pg_temp.lab_ctx(),${e.p},${lit(input)})=ref$)
                    FROM exchange_nodes WHERE ref$=:'node'::uuid;
                ROLLBACK;`));
            assert.deepEqual(data,[true,input,true]);
            return true;
        };
        cases.push({input,found:stored??'',typedEmpty:ref===zero,ordinary:attempt(false),load:attempt(true)});
        assert.equal(findNode(e,input),expected);
    }
    const space=e.node(' ');
    for(const s of ['',' ','  '])assert.equal(findNode(e,s),space);
    assert.equal(e.remove(e.plan,space),'t');
    assert.equal(findNode(e,''),zero);
    e.flag('before_write',{table:'test_partner',plan:e.plan,lookup:e.peer.toLowerCase()+' '});
    const obj=partner(e,'Lookup');
    const [before]=events(e,'test_partner',obj);
    assert.equal(before.found,e.address);
    e.resetFlags();
    const login=secondUser(e,'2@localhost','Hidden');
    for(const name of [e.peer,e.side,'absent'])assert.equal(findNode(e,name,e.plan,login),zero);
    e.check(`NOT has_function_privilege('r1_runtime','a_exchange_find_by_code(a_ctx,text,text)','EXECUTE')`);
    e.run(`DO $trial$ DECLARE c a_ctx:=pg_temp.lab_ctx(); BEGIN
        -- The configurator is also in the published table's sites.
        ASSERT EXISTS (SELECT FROM a_type_map WHERE id=pg_temp.tid(${e.p}) AND a_runtime_site_ref(1::smallint)=ANY(sites));
        c.site:=a_runtime_site_ref(7::smallint);
        ASSERT NOT EXISTS (SELECT FROM a_type_map WHERE id=pg_temp.tid(${e.p}) AND c.site=ANY(sites));
        PERFORM a_exchange_find_by_code(c,${e.p},${lit(e.peer)});
    END $trial$;`,{error:/exchange_access_denied/});
    e.run(`DO $trial$ DECLARE c a_ctx:=pg_temp.lab_ctx(); BEGIN
        PERFORM pg_temp.lab_ctx(${lit(login)});
        PERFORM a_exchange_find_by_code(c,${e.p},${lit(e.peer)});
    END $trial$;`,{error:/exchange_access_denied/});
    e.run(`BEGIN; REVOKE SELECT ON exchange_nodes FROM r1_runtime;
        SELECT a_exchange_find_by_code(pg_temp.lab_ctx(),${e.p},${lit(e.peer)});
        ROLLBACK;`,{error:/exchange_access_denied/});
    evidence(e,'T03 node lookup, exact address and uniqueness',{side:e.side,zero,empty,cases,trigger:before.found,hidden:true});
}

async function headers(receiver,source){
    const message=source.export();
    const results=[];
    const expect=receiver.state();
    await runtime(receiver,async call=>{
        for(const [key,name]of [['to',receiver.side],['from',receiver.peer]]){
            for(const input of [...variants(name),...invalid]){
                const data=JSON.parse(message);
                data.header[key]=input;
                if(input===name)continue;
                const result=await call(importRequest(JSON.stringify(data)));
                refusal(result,input.trim()?'exchange_address_mismatch':'exchange_invalid_header');
                results.push({key,input,accepted:false,reason:result.code});
            }
        }
        assert.deepEqual(receiver.state(),expect);
        const exact=accepted(await call(importRequest(message)));
        assert.equal(exact.number,JSON.parse(message).header.message_no);
        for(const key of ['to','from'])results.push({key,input:JSON.parse(message).header[key],accepted:true});
        evidence(receiver,'T03 exact file addresses',{side:receiver.side,sha:hash(message),results,exact});
    });
}

export async function nodeCodes(t) {
    await pair(t,async(a,b)=>{
        for(const e of [a,b])unchanged(e,'T03 lookup is read-only',()=>{
            assert.equal(findNode(e,e.peer.toUpperCase()),e.address);
            assert.equal(findNode(e,'not present'),emptyNode(e.self));
        });
        for(const e of [a,b])searches(e);
        await headers(a,b);
        await headers(b,a);
    },{left:{side:first,peer:second},right:{side:second,peer:first,alternate:true}});
}
