import assert from 'node:assert/strict';
import {modes,localTypes} from './controls.mjs';
import {withClients,json,pairProbe,fingerprint,lit} from './probe.mjs';

function mutate(org,key,editor,value){
    const row={1:org,2:key};
    const call=editor?`pg_temp.edit_info('test_rates',${json(row)},${json({3:value})})`:
        `pg_temp.group_rows('test_rates',${json([{...row,3:value}])})`;
    return `pg_temp.probe_rates(${call},${lit(org)},${lit(key)})`;
}

async function initialize(c){
    await c.query(`CREATE FUNCTION pg_temp.probe_rates(saved jsonb,org text,k text) RETURNS jsonb
      LANGUAGE plpgsql AS $$
      BEGIN
        IF saved IS NULL THEN RAISE EXCEPTION 'missing write result'; END IF;
        RETURN jsonb_build_array((SELECT value$ FROM test_rates WHERE org$=org AND key_code$=k),
          (SELECT count(*) FROM fixture_events WHERE writer=pg_current_xact_id() AND operation='before_write'),
          (SELECT count(*) FROM fixture_events WHERE writer=pg_current_xact_id() AND operation='on_write'));
      END $$;`);
}

// The actual public editor has its own lifecycle and CAS, including the
// expected row loaded by pg_temp.edit_info. Do not replace it by a set call.
export async function independent(t,out,{observe}={}){
    for(const noBefore of [false,true])await modes(t,false,false,async(e,peer,label)=>{
        await withClients(e,3,async(...clients)=>{
            const [a,b,o]=clients;
            await localTypes(...clients);
            for(const c of [a,b])await initialize(c);
            const config=JSON.parse(await o.query(`SELECT json_build_object('before',cardinality(before_write),
                'id',id,'oldKey',(hashtext(current_schema()||':independent-write:'||id)::bigint & 4294967295))
                FROM a_type_map WHERE type_name='test_rates';`));
            assert.equal(config.before,Number(!noBefore));
            const rows=[{1:'P',2:'X',3:1},{1:'Q',2:'Y',3:2}];
            await a.query(`SELECT pg_temp.group_rows('test_rates',${json(rows)});`);
            for(const rewrite of noBefore?[false]:[false,true]){
                if(rewrite)e.flag('before_write',{table:'test_rates',rewrite:'value',value:73});
                for(const [ea,eb] of [[false,false],[true,true],[true,false],[false,true]]){
                    const before=await fingerprint(o);
                    const p=await pairProbe(clients,mutate('P','X',ea,31),mutate('Q','Y',eb,32),{hold:300});
                    const after=await fingerprint(o);
                    assert.equal(after,before);
                    for(const [i,r] of [p.A,p.B].entries()){
                        assert.deepEqual(JSON.parse(r.value),[rewrite?73:31+i,config.before,1]);
                    }
                    out.add('independent',{label,config,rewrite,editors:[ea,eb],before,after,...p});
                    console.log(label,config.before,rewrite,ea,eb,p.result,(p.B.end-p.B.start)/1000,p.seen?.id);
                    if(!observe)assert.equal(p.result,'P');
                }
            }
            if(!noBefore)e.resetFlags('before_write');
            if(peer){
                assert.equal(peer.import(e.export()).applied,2);
                assert.equal(e.import(peer.export()).removed,2);
            }
        });
    },{noBefore});
}
