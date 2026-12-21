import assert from 'node:assert/strict';
import {checkExchangeContent} from '../../runtime/forms/check-exchange-content.mjs';
import {materialize} from './materialize.mjs';
import {modelDirectory,pair,another} from './lab.mjs';
import {md} from './generation.mjs';
import {composition,publish} from './content.mjs';
import {evidence,fields,hash,partner,queue,snapshot} from './checks.mjs';
import {body} from './sets.mjs';

function entries(model,index=0) {
    return model.payload().exchange_plan_bindings[index].content.map(e=>[e.chngr_table_name.slice(0,-6),e.auto_record]);
}

function published(e,model) {
    const content=JSON.parse(e.value(`(SELECT jsonb_agg(jsonb_build_array(target_table_name,auto_record) ORDER BY content_position)
        FROM a_exchange_plan_content WHERE plan_type_id=pg_temp.tid(${e.p}))`));
    assert.deepEqual(content,entries(model));
}

export async function contentForm(t) {
    const saved=await checkExchangeContent();
    const load=files=>materialize(modelDirectory,{files});
    const before=await load(saved.before),after=await load(saved.after);
    const created=await load(saved.created),empty=await load(saved.empty);
    const ids=['catalog1','catalog2','exchange_plan1'].map(name=>created.model[name].code$);
    assert(ids.every(code=>code>0));
    assert.equal(new Set(ids).size,3);
    assert.deepEqual(entries(created,2),[['catalog2','deny'],['catalog1','allow']]);
    assert.deepEqual(entries(empty,2),[]);
    assert.match(empty.markdown(),/Content — Empty/);
    const first=entries(before),last=entries(after);
    assert.equal(first.length,21);
    assert(first.findIndex(([n])=>n==='manual_item')<first.findIndex(([n])=>n==='test_partner'));
    assert.deepEqual(last,first.filter(([n])=>n!=='test_partner'));
    assert.deepEqual(entries(before,1),entries(after,1));
    const checkMD=(model,included)=>{
        const row=model.markdown().split('\n').find(line=>line.startsWith('| Exchange nodes |'));
        assert(row);
        assert(row.includes('Manual item (automatic)'));
        assert.equal(row.includes('Test partner (automatic)'),included);
        return row;
    };
    await pair(t,async(a,b)=>{
        const q=another(a,'REMOTE','other_nodes');
        published(a,before);
        const ref=partner(a,'NEW'),u=a.write('manual_item',fields('U'));
        const packet=a.export();
        assert.deepEqual(body(packet).map(i=>i.ref),[u,ref]);
        const prev=snapshot(a),shared=queue(a,'test_partner'),keep=queue(a,'manual_item');
        const md1=checkMD(before,true),md2=checkMD(after,false);
        const emitted=await after.generate();
        const bindings=text=>text.match(/static exchange_plan_binding_\$\(\)[\s\S]*?\n    }/g);
        assert.equal(bindings(emitted.get(md)).length,2);
        assert.deepEqual(bindings(emitted.get(md)),bindings(saved.after.get(md)));
        assert.deepEqual((await load(emitted)).payload().exchange_plan_bindings,after.payload().exchange_plan_bindings);
        const sites=await after.generate(true);
        const clients=[...sites].filter(([file])=>file.endsWith('/md.tsx'));
        assert(clients.length);
        for(const [file,source] of clients)
            assert.doesNotMatch(source,/exchange_plan_binding_\$|ExchangePlanBinding\$|sys_auto_change_record|auto_record\$:/,file);
        assert.deepEqual(snapshot(a),prev);
        publish(a,after);
        published(a,after);
        assert.deepEqual(queue(a,'test_partner'),shared.filter(r=>r.node_ref$===q.address));
        assert.deepEqual(queue(a,'manual_item'),keep);
        const next=a.export();
        assert.deepEqual(body(next).map(i=>i.ref),[u]);
        b.import(next);
        assert.equal(a.import(b.export()).removed,1);
        assert.deepEqual(queue(a,'manual_item'),[]);
        assert.deepEqual(queue(a,'test_partner').map(r=>[r.node_ref$,r.ref$]),[[q.address,ref]]);
        evidence(a,'EXC form -> generated TS -> init -> MD, Sites -> PG -> export/import and ACK',
            {ids,before:hash(saved.before.get(md)),after:hash(saved.after.get(md)),md1,md2,shared,keep,first,last,packet:hash(packet),next:hash(next)});
    },{left:{model:before},right:{model:await composition({side:'SUB'})}});
}
