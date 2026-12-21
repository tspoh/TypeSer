import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as k from './probe.mjs';

const sql=path=>readFileSync(new URL(path,import.meta.url),'utf8');
function nodes(root){
    return [root,...(root.Plans??[]).flatMap(nodes)];
}
function checks(out,raw) {
    out.put('explain',raw);
    for(const [tag,report] of Object.entries(raw)){
        const plan=nodes(report.Plan);
        const indexes=plan.flatMap(n=>n['Index Name']?[n['Index Name']]:[]);
        const data=plan.filter(n=>n['Relation Name']||n['Index Name']).map(n=>[
            n['Node Type'],n['Relation Name'],n['Index Name'],n['Actual Rows'],n['Actual Loops'],
            n['Shared Hit Blocks'],n['Shared Read Blocks']]);
        out.add('scans',{tag,data,ms:report['Execution Time']});
        console.log(tag,report['Execution Time'],indexes);
        if(['ack','cover','candidates','filter','incoming','stamp','select','numbered','protectedFilter'].includes(tag))
            assert(indexes.some(s=>s.startsWith('a_exchange_number_')),tag);
        if(['identity','twoKeys'].includes(tag))assert(indexes.some(s=>s.startsWith('a_exchange_identity_')),tag);
        if(['archive','receipt','visible'].includes(tag))
            assert(indexes.includes('a_exchange_'+(tag==='visible'?'visibility':'disclosure')+'_pkey'),tag);
        if(['auto','manual'].includes(tag))assert(indexes.some(s=>s.startsWith('a_object_number_')),tag);
        if(['group','row'].includes(tag))assert(indexes.length,tag);
    }
    for(const [tag,count] of Object.entries({archive:48,receipt:144,visible:1,group:32,cover:144,identity:1,twoKeys:2}))
        assert.equal(raw[tag].Plan['Actual Rows'],count,tag);
    for(const [tag,count] of Object.entries({candidates:768,filter:2,incoming:2,numbered:144,select:768,protectedFilter:2}))
        assert.equal(raw[tag].Plan.Plans[0]['Actual Rows'],count,tag);
    assert.equal(raw.row.Plan['Actual Rows'],1);
    assert.equal(raw.manual.Plan['Actual Rows'],1);
}
export async function queries(t,out){
    const measure=sql('../measure.sql'),marker="            EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)";
    assert(measure.includes(marker));
    const statement=measure.replace(marker,()=>sql('repeat.sql')+'\n'+marker);
    await k.lab.pair(t,async e=>k.withClients(e,2,async(c,o)=>{
        const before=await k.fingerprint(o);
        const data=JSON.parse(e.sql(statement));
        assert.equal(before,await k.fingerprint(o));
        await k.startTx(c);
        try{
            for(let i=0;i<8;i++){
                const saved=await c.query(`SELECT jsonb_array_length(pg_temp.group_rows('test_rates',
                    (SELECT jsonb_agg(jsonb_build_object(1,'org'||(x/32)::text,2,'k'||(x%32)::text,3,x))
                     FROM generate_series(${i*512},${(i+1)*512-1}) x)));`);
                assert.equal(+saved,512);
            }
            await c.query('ANALYZE test_rates;');
            for(const [tag,filter] of [['group',"org$='org71'"],['row',"org$='org71' AND key_code$='k12'"]]){
                const report=await c.query(`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON)
                    SELECT * FROM test_rates WHERE ${filter} FOR UPDATE;`);
                data[tag]=JSON.parse(report)[0];
            }
        }finally{await k.release(c)}
        const after=await k.fingerprint(o);
        assert.equal(after,before);
        out.put('check',{before,after});
        checks(out,data);
    }));
}
