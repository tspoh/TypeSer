import assert from 'node:assert/strict';
import {pair} from './lab.mjs';
import {lit} from './stand.mjs';
import {evidence,hash,queue,events,unchanged} from './checks.mjs';
import {modify} from './boundary.mjs';

const type='test_sort';
const fieldOrder=e=>e.sql(`SELECT string_agg(attname,',' ORDER BY attnum) FROM pg_attribute
    WHERE attrelid='test_sort'::regclass AND attname IN ('partner$','key_code$');`);
const refs=e=>JSON.parse(e.sql(`SELECT jsonb_object_agg(predefined_name$,ref$) FROM test_partner
    WHERE predefined_name$ IS NOT NULL;`));

export async function stableOrder(t) {
    await pair(t,async(a,b)=>{
        const physical=[fieldOrder(a),fieldOrder(b)];
        assert.deepEqual(physical,['partner$,key_code$','key_code$,partner$']);
        const left=refs(a),right=refs(b);
        assert(left.house$<left.remote$ && right.house$>right.remote$);
        const local=(ref,value,key='K')=>({1:'G',6:ref,5:key,4:value});
        const row=($predefined,value$,key_code$='K')=>({org$:'G',partner$:{$predefined},value$,key_code$});
        b.rows(type,[local(right.remote$,2),local(right.house$,1)]);
        const first=b.export(),[initial]=JSON.parse(first).items;
        assert.deepEqual(initial.rows,[row('house$',1),row('remote$',2)]);
        assert.equal(a.import(first).applied,1);
        a.check(`EXISTS(SELECT FROM test_sort r JOIN test_partner p ON p.ref$=r.partner$
                WHERE p.predefined_name$='house$' AND value$=1)
            AND EXISTS(SELECT FROM test_sort r JOIN test_partner p ON p.ref$=r.partner$
                WHERE p.predefined_name$='remote$' AND value$=2)`);
        const observed=events(a,type);
        assert.equal(observed.length,2);
        assert.deepEqual(observed[1].final_keys,[left.house$,left.remote$].map(p=>({1:'G',2:p,3:'K'})));
        a.publish();
        b.publish();
        const second=b.export();
        assert.deepEqual(JSON.parse(second).items,[initial]);
        unchanged(a,'T61 independent rows can arrive in a different order',()=>{
            const reverse=modify(second,(m,h,i)=>i.rows.reverse());
            const received=JSON.parse(a.run(`BEGIN;
                SELECT pg_temp.import_message(${a.p},${lit(reverse)},NULL,false);
                ROLLBACK;`));
            assert.equal(received.applied,1);
        });
        unchanged(a,'T61 uncorrected duplicate fails at write after republication',()=>{
            const duplicate=modify(second,(m,h,i)=>i.rows[1].partner$=i.rows[0].partner$);
            a.import(duplicate,{error:/exchange_write_refused/});
        });
        // A different envelope can carry a changed value under the same
        // registration. Neither digest nor change_id selects a winner.
        assert.equal(a.import(modify(second,(m,h,i)=>i.rows[1].value$=11)).applied,1);
        a.check(`(SELECT value$=11 FROM test_sort WHERE partner$='${left.remote$}')`);
        const third=b.export();
        assert.deepEqual(JSON.parse(third).items,[initial]);
        assert.equal(a.import(third).applied,1);
        assert.deepEqual(events(a,type).slice(observed.length).map(v=>v.event),
            ['before_write','on_write','before_write','on_write']);
        a.check(`(SELECT value$=2 FROM test_sort WHERE partner$='${left.remote$}')`);
        assert.deepEqual(queue(a,type),[]);
        assert.equal(b.import(a.export()).removed,1);
        const desc=['я','é','a','Z'];
        b.rows(type,desc.map((s,i)=>local(right.house$,i+10,s)));
        const complete=b.export();
        const [extended]=JSON.parse(complete).items;
        assert.notEqual(extended.change_id,initial.change_id);
        assert.deepEqual(extended.rows,[...initial.rows,...desc.map((s,i)=>row('house$',i+10,s)).reverse()]);
        assert.equal(a.import(complete).applied,1);
        assert.equal(b.import(a.export()).removed,1);
        evidence(a,'T61 reversed physical order and predefined refs, stable logical order',
            {physical,left,right,id:initial.change_id,initial:hash(first),repeated:hash(third),last:hash(complete)});
    },{right:{reverseSort:true}});
}
