import assert from 'node:assert/strict';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Transfer,area,readState,checkpoint} from './files.mjs';
import {lit} from './stand.mjs';
import {json} from './lab.mjs';
import {importRequest} from './runtime.mjs';
import {runOnce} from './boundary.mjs';

function endpoint(e,cycle,log,offline,actor) {
    // The adapter only translates fixture field IDs. Transport admission,
    // actor, history and bytes all come from the published test schema.
    function observe(action) {
        log.push([e.side,action]);
        assert(!offline.has(e.side),'Endpoint offline: '+e.side);
    }
    assert(/^[0-9a-f-]{36}$/.test(actor));
    return {
        side:e.side,peer:e.peer,principal:{actor,site:2},
        state(){observe('state');return e.state();},
        history(outgoing,key) {
            observe(outgoing?'out':'in');
            if (!outgoing) assert(Number.isSafeInteger(key));
            const data=e.sql(`SELECT jsonb_build_object('n',p.number,'ack',p.ack,'digest',d.digest,'actor',p.actor,
                'contract',p.contract_id,'id',p.export_id,'cycle',p.channel_id,'summary',p.summary,
                'released',p.outgoing AND p.accepted AND p.body IS NULL,'closed',c.stage='closed')
                FROM a_exchange_packet p JOIN a_exchange_fingerprint d USING(channel_id,outgoing,number)
                JOIN a_exchange_channel c USING(channel_id)
                WHERE p.outgoing=${outgoing} AND p.channel_id=${lit(cycle)} AND
                    ${outgoing?'p.export_id='+lit(key):'p.number='+key}
                    AND p.site=a_runtime_site_ref(2::smallint);`);
            return data?JSON.parse(data):null;
        },
        // Filtered selection is the trusted SQL interface of this test
        // fixture. The ordinary trigger still has only its four arguments.
        filtered(id,filter,dictionary) {
            observe('filtered');
            // Use the same public error contract as the marked entry.
            return JSON.parse(e.run(`CREATE FUNCTION pg_temp.filtered_export(
                plan text,peer uuid,cycle uuid,request uuid,selection jsonb,dictionary uuid)
                RETURNS jsonb LANGUAGE plpgsql AS $test$
                BEGIN
                    RETURN jsonb_build_object('ok',1,'body',
                        pg_temp.export_message(plan,peer,cycle,request,selection,0,dictionary));
                EXCEPTION WHEN raise_exception THEN
                        RETURN a_exchange_error(SQLERRM);
                END $test$;
                SELECT pg_temp.filtered_export(${e.p},${e.remote},${lit(cycle)},${lit(id)},
                    ${json(filter)},${lit(dictionary)});`));
        },
        async send(direction,x) {
            observe(direction);
            assert(['import','export'].includes(direction));
            const request=direction==='export'?{trigger_id:1,value:{
                1:x.node_code,2:x.expected_channel_id,3:x.export_id,4:x.retry_message_no
            }}:importRequest(x.message_json,x.allowed_mode);
            const outcome=await runOnce(e,request);
            return outcome.ok===1?{ok:1,body:outcome.data[1]}:outcome;
        }
    };
}

export function openDriver(a,b,{run=randomUUID(),owner=randomUUID(),cycle=a.cycle,contract='fixture/1',fault,existing=false,recordFile}={}) {
    const file=path.join(area('secrets','exchange',run),cycle+'.json');
    if (recordFile) assert.equal(file,recordFile);
    const point=e=>({side:e.side,peer:e.peer,s:e.s});
    const record=existing?readState(file):{run,owner,cycle,contract,plan:a.plan,targets:[point(a),point(b)]};
    assert.equal(record.run,run);
    assert.equal(record.owner,owner);
    assert.equal(record.cycle,cycle);
    assert.deepEqual(record.targets,[point(a),point(b)]);
    const log=[],offline=new Set();
    // Pin authorized principals while both endpoints are reachable.
    // Resuming an outbound request needs no connection to the other DB.
    if (!existing) record.actors=[a,b].map(e=>e.sql("SELECT id FROM a_auth_user WHERE email='1@localhost';"));
    const ends=[a,b].map((e,i)=>endpoint(e,cycle,log,offline,record.actors[i]));
    const driver=new Transfer(record,()=>checkpoint(file,record),ends,fault);
    const resume=()=>openDriver(a,b,{run,owner,cycle,existing:true});
    return {driver,record,file,run,owner,cycle,log,offline,resume};
}

export function childDelivery(session,key) {
    return runChild(session,key,'deliver');
}

export function childIssue(session,key) {return runChild(session,key,'issue');}

function runChild({run,owner,cycle},key,action) {
    const output=execFileSync(process.execPath,[fileURLToPath(new URL('./resume-delivery.mjs',import.meta.url)),
        run,owner,cycle,key,action],{encoding:'utf8',windowsHide:true,timeout:60000});
    const result=JSON.parse(output.trim().split('\n').at(-1));
    assert.notEqual(result.pid,process.pid);
    return result;
}
