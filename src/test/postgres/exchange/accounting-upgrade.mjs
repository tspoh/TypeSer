import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {rmSync} from 'node:fs';
import path from 'node:path';
import {buildSyntheticModel} from '../accounting-model.mjs';
import {at,facts,publication,scripts} from './publication.mjs';
import {preAccounting} from './released.mjs';
import {exact,runUpgrade,snapshot,usingSchema} from './migration-fixtures.mjs';
import {accountingTarget,transition} from './migration.mjs';
import {materialize} from './materialize.mjs';
import {Endpoint,modelDirectory,modelFiles,pair} from './lab.mjs';
import {queue} from './checks.mjs';
import {lit} from './stand.mjs';

export async function accountingPublication(t) {
    await usingSchema(t,preAccounting(),async s=>{
        const {payload,tmpDir}=await buildSyntheticModel(s.name);
        try {
            const before=snapshot(t,s,'previous release');
            const refusal=/Runtime enum a_type_typ is incompatible/;
            assert.equal(publication(t,s,payload,{error:refusal}).stopped,'0400');
            exact(before,snapshot(t,s,'no implicit migration'));
            const upgraded=transition(t,s,false,true);
            // The released installer cannot be used to roll back the catalog.
            at(t,s,'BEGIN;\n'+scripts(t,preAccounting()).sql+'\nCOMMIT;',{error:/Runtime enum a_type_typ requires configuration schema recreation/});
            exact(upgraded,snapshot(t,s,'previous runtime refused'));
            for(const version of [1,2]){
                assert.equal(publication(t,s,payload).post.version,version);
                assert.equal(at(t,s,`SELECT count(*) FROM a_type_map WHERE
                    (type_name='t_coa' AND typ='md_chart_of_accounts') OR
                    (type_name IN ('t_reg','t_simple') AND typ='md_accounting_register');`),'3');
                assert.equal(at(t,s,`SELECT count(*) FROM a_accounting_register_binding
                    WHERE table_name IN ('t_reg','t_simple');`),'2');
                assert.equal(runUpgrade(t,accountingTarget(t,s),'already_updated').publication,version);
                assert.deepEqual(snapshot(t,s,'accounting installed').labels.a_type_typ,upgraded.labels.a_type_typ);
            }
        } finally {rmSync(tmpDir,{recursive:true,force:true});}
    });
}

function state(e) {
    return {
        channel:e.state(),queue:queue(e,'test_partner'),
        records:e.sql('SELECT ref$,version$,description$ FROM test_partner ORDER BY ref$;'),
        history:e.sql('SELECT to_jsonb(h) FROM a_exchange_contract h ORDER BY 1;'),
        packets:e.sql('SELECT to_jsonb(p) FROM a_exchange_packet p ORDER BY 1;'),
        nodes:e.sql('SELECT to_jsonb(n) FROM a_exchange_node_map n ORDER BY 1;'),
    };
}

// The restored server is a separate physical copy. Both peers are rolled back together.
export async function exchangeRestore(t,{dir,pgCtl,freePort}) {
    const old=preAccounting();
    const build=(side,release)=>materialize(modelDirectory,{files:modelFiles({side,alternate:false}),release});
    const left={model:await build('MAIN',old)},right={model:await build('SUB',old)};
    const main=await build('MAIN',false),sub=await build('SUB',false);
    await pair(t,async(a,b)=>{
        const ref=a.write('test_partner',{'-2':'First'});
        assert.equal(b.import(a.export()).applied,1);
        assert.equal(a.import(b.export()).ack,1);
        assert.equal(a.write('test_partner',{'-1':ref,'-2':'Pending'}),ref);
        const request=randomUUID(),packet=a.export({request});
        const before=state(a),peer=state(b);
        assert.equal(before.channel.ack,1);
        assert.equal(before.channel.sent,2);
        assert.equal(before.queue.length,1);
        assert.equal(before.queue[0].message_no$,2);
        const source=[a,b].map(e=>snapshot(t,e.s,'physical backup source'));
        const data=path.join(dir,'recovery');
        execFileSync('pg_basebackup',['-w','-h',t.host,'-p',String(t.pgport),'-U',t.user,'-D',data,
            '-X','stream','-c','fast'],{windowsHide:true,timeout:120000});
        for(const [e,model,saved] of [[a,main,before],[b,sub,peer]]){
            transition(t,e.s,false,true);
            assert.deepEqual(state(e),saved);
            const result=e.publish(model.payload(e.s.name));
            assert.equal(result.post.version,2);
            assert.deepEqual(state(e),saved);
        }
        const resume=(sender,receiver)=>{
            assert.equal(sender.export({request}),packet);
            assert.equal(receiver.import(packet).applied,1);
            receiver.check(`EXISTS(SELECT FROM test_partner WHERE ref$=${lit(ref)} AND description$='Pending')`);
            assert.equal(sender.import(receiver.export()).ack,2);
            assert.equal(sender.state().ack,2);
            assert.deepEqual(queue(sender,'test_partner'),[]);
            sender.check(`EXISTS(SELECT FROM a_exchange_packet WHERE channel_id=${lit(sender.cycle)}
                AND outgoing AND number=2 AND accepted AND body IS NULL)`);
        };
        resume(a,b);
        const copy={...t,pgport:await freePort(t.host),cluster:'restore_'+t.cluster};
        assert.notEqual(copy.pgport,t.pgport);
        const ctl=args=>execFileSync(pgCtl,['-D',data,'-w',...args],{windowsHide:true,stdio:'ignore'});
        ctl(['-l',path.join(dir,'recovery.log'),'-o',`-p ${copy.pgport} -h ${copy.host} -c cluster_name=${copy.cluster}`,'start']);
        try {
            const [sender,receiver]=[a,b].map((e,i)=>{
                exact(source[i],snapshot(copy,e.s,'physical restore'));
                assert.equal(facts(copy,e.s).labels,19);
                const restored=Object.assign(new Endpoint(copy,e.s,e.model),e,{t:copy});
                assert.deepEqual(state(restored),i?peer:before);
                return restored;
            });
            resume(sender,receiver);
            console.log('Both restored peers replayed the unacknowledged packet and cleared the queue');
        } finally {ctl(['-m','fast','stop']);}
    },{left,right,old});
}
