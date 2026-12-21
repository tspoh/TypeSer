import assert from 'node:assert/strict';
import {readFileSync,appendFileSync} from 'node:fs';
import {pair,third} from './lab.mjs';
import {lit} from './stand.mjs';
import {evidence,queue,manual,unchanged} from './checks.mjs';

function visit(node,scans=[]) {
    if (node['Index Name'] || node['Relation Name']==='test_partner$chngr') {
        scans.push({kind:node['Node Type'],index:node['Index Name'],rows:node['Actual Rows'],
            loops:node['Actual Loops'],hits:node['Shared Hit Blocks'],reads:node['Shared Read Blocks']});
    }
    for (const child of node.Plans??[]) visit(child,scans);
    return scans;
}

export async function plans(t) {
    const statement=readFileSync(new URL('./measure.sql',import.meta.url),'utf8');
    await pair(t,async e=>{
        const raw=unchanged(e,'T17 rollback of measured selection and ACK',()=>JSON.parse(e.sql(statement)));
        appendFileSync('.local/exchange-plans.jsonl',JSON.stringify({run:t.run,schema:e.s.name,raw})+'\n');
        const report={rows:196608,peers:256,perPeer:768,confirmed:48};
        const counts={candidates:768,filter:2,incoming:2,select:768,stamp:192,numbered:144,ack:144,cover:144,identity:1,twoKeys:2};
        for (const [key,rows] of Object.entries(counts)) {
            const plan=raw[key],scans=visit(plan.Plan);
            const indexes=scans.filter(s=>s.index?.startsWith('a_exchange_'));
            report[key]={rows,fraction:rows/report.rows,timeMs:plan['Execution Time'],scans};
            assert(indexes.some(x=>x.index.startsWith('a_exchange_'+(['identity','twoKeys'].includes(key)?'identity_':'number_'))),
                'No selective queue index for '+key+' '+JSON.stringify(scans));
        }
        evidence(e,'T17 real PG queue plans with ANALYZE, BUFFERS and no forced scan',report);
    });
}

function definitions(e,name,keys) {
    const indexes=JSON.parse(e.sql(`SELECT json_agg(json_build_object('name',x.relname,
        'ddl',pg_get_indexdef(x.oid),'unique',i.indisunique,'valid',i.indisvalid,
        'strict',i.indnullsnotdistinct,'columns',(SELECT array_agg(attname ORDER BY n)
            FROM unnest(i.indkey) WITH ORDINALITY ix(att,n) JOIN pg_attribute a
            ON a.attrelid=i.indrelid AND a.attnum=ix.att)) ORDER BY x.relname)
        FROM pg_index i JOIN pg_class x ON x.oid=i.indexrelid WHERE i.indrelid=${lit(name+'$chngr')}::regclass;`));
    assert.equal(indexes.length,2);
    const [identity,number]=indexes;
    assert(indexes.every(i=>i.unique&&i.valid));
    assert.equal(identity.strict,true);
    assert.equal(number.strict,false);
    assert.deepEqual(identity.columns,[...keys,'plan_type_id$','node_ref$']);
    assert.deepEqual(number.columns,['plan_type_id$','node_ref$','message_no$',...keys]);
    assert.match(identity.ddl,/NULLS NOT DISTINCT/);
    assert.doesNotMatch(number.ddl,/NULLS NOT DISTINCT/);
    e.check(`NOT EXISTS(SELECT FROM pg_attribute WHERE attrelid=${lit(name+'$chngr')}::regclass
        AND attnum>0 AND NOT attisdropped AND attname NOT IN ('channel_id$','message_no$') AND NOT attnotnull)`);
    return indexes.map(i=>i.ddl);
}

export async function uniqueness(t) {
    await pair(t,(a,b)=>third(a,async(r,c,s,d)=>{
        const table='test_rates',opts={table,keys:[{filter:{org$:'A'}}]};
        const ddl=[...definitions(a,table,['org$']),...definitions(a,'test_full',['org$','key_code$'])];
        a.check(`(SELECT count(*)=2 AND count(DISTINCT queue_oid)=1 AND bool_or(auto_record='deny')
            FROM a_exchange_plan_content WHERE target_table_name='test_rates')
            AND (SELECT count(*)=2 FROM pg_attribute WHERE attrelid='test_rates'::regclass
                AND attname IN ('org$','key_code$') AND attnotnull)`);
        const write=n=>a.rows(table,[{1:'A',2:'X',3:n}]);
        write(1);
        const selected=e=>queue(e,table,`node_ref$=${lit(e.address)}`);
        const pending=selected(a);
        assert.equal(pending[0].message_no$,null);
        assert.deepEqual(selected(s),[]);
        manual(a,opts);
        manual(a,opts);
        const manualRows=selected(a);
        assert.equal(manualRows.length,1);
        assert.equal(manualRows[0].message_no$,null);
        assert.notEqual(manualRows[0].change_id$,pending[0].change_id$);
        manual(s,opts);
        assert.equal(queue(a,table).length,3);
        assert.equal(new Set(queue(a,table).map(x=>x.change_id$)).size,3);
        const deny=selected(s);
        assert.equal(deny[0].message_no$,null);
        const first=a.export();
        const numbered=selected(a);
        assert.equal(numbered[0].message_no$,1);
        assert.equal(numbered[0].change_id$,manualRows[0].change_id$);
        unchanged(a,'T17 null, absent and duplicate queue key refused',()=>{
            for (const [filter,error] of [[{},/exchange_missing_field/],[{org$:null},/exchange_null_field|exchange_incomplete_key/]])
                manual(a,{table,keys:[{filter}],error});
            a.sql('BEGIN; UPDATE test_rates$chngr SET org$=NULL; ROLLBACK;',{error:/null value in column "org\$"/});
            a.sql('BEGIN; UPDATE test_rates SET org$=NULL; ROLLBACK;',{error:/null value in column "org\$"/});
            for (const serial of ['IS NULL','=1'])
                a.sql(`BEGIN; INSERT INTO test_rates$chngr SELECT * FROM test_rates$chngr
                    WHERE message_no$ ${serial} LIMIT 1; ROLLBACK;`,{error:/duplicate key value violates unique constraint/});
            a.sql(`BEGIN; UPDATE test_rates$chngr SET message_no$=NULL;
                INSERT INTO test_rates$chngr SELECT * FROM test_rates$chngr LIMIT 1; ROLLBACK;`,
                {error:/a_exchange_identity_/});
        });
        manual(a,opts);
        const renewed=selected(a);
        assert.equal(renewed.length,1);
        assert.equal(renewed[0].message_no$,null);
        assert.notEqual(renewed[0].change_id$,numbered[0].change_id$);
        write(2);
        const fresh=selected(a);
        assert.equal(fresh.length,1);
        assert.equal(fresh[0].message_no$,null);
        assert.notEqual(fresh[0].change_id$,renewed[0].change_id$);
        assert.deepEqual(selected(s),deny);
        assert.equal(b.import(first).applied,1);
        assert.equal(a.import(b.export()).removed,0);
        assert.deepEqual(selected(a),fresh);
        for (const [from,to] of [[a,b],[r,c],[s,d]]) {
            const msg=from.export();
            assert.equal(to.import(msg).applied,1);
            to.check("EXISTS(SELECT FROM test_rates WHERE org$='A' AND value$=2)");
            assert.equal(from.import(to.export()).removed,1);
        }
        assert.deepEqual(queue(a,table),[]);
        evidence(a,'T17 T65 typed queue, shared plan ownership, numbered and NULL upserts',
            {ddl,before:pending[0].change_id$,after:fresh[0].change_id$});
    },{both:true}));
}
