import assert from 'node:assert/strict';
import {modelFrom,original,change} from './generation.mjs';

export async function nodePolicy() {
    const source=change(original,'description$: "Exchange nodes",',
        'description$: "Exchange nodes", list_presentation$: "Recipients", navigation_text$: "Delivery", include_in_interface$: sys_include_in_interface.yes$,');
    const {model:m,client:u}=await modelFrom(source);
    const plan=m.exchange_nodes;
    const fields=type=>u.referencePresentationFields$(type).map(f=>f.name$);
    const standard=[plan,m.test_document,m.test_property,m.test_partner].map(type=>u.standardObjectType$(type));
    const nav=u.buildSiteNavigationPreview$(m.configuration,m.app_site.app$).nodes$.find(r=>r.target$===plan);
    const obj=new plan();
    Object.assign(obj,{code$:'SUB',description$:'Branch',note$:'local',sent_no$:16,received_no$:9,exchange_date$:new Date(),is_deleted$:true});
    const draft=await u.copyPersistentDraft$(obj);
    assert.deepEqual({standard,fields:fields(plan),title:nav?.title$,text:nav?.subtitle$,sent:draft.sent_no$,received:draft.received_no$},
        {standard:[true,true,true,true],fields:['description$'],title:'Recipients',text:'Delivery',sent:0,received:0});
    assert(!u.createGroupSupported$(plan));
    assert(!draft.code$ && !draft.is_deleted$ && !draft.version$ && draft.ref$===plan.empty_value_$);
    assert.notEqual(draft.exchange_date$?.getTime(),obj.exchange_date$.getTime());
    assert.equal(draft.note$,'local');
    assert.equal(draft.description$,'Branch');
    const undo=u.changeObjectStatus$(draft,'mark');
    assert(draft.is_deleted$);
    undo();
    assert(!draft.is_deleted$);
    assert.throws(()=>u.changeObjectStatus$(draft,'post'),/posting/);
    assert.equal(obj.sent_no$,16);
    const custom=await modelFrom(change(source,'description$: "Exchange nodes",',
        'description$: "Exchange nodes", presentation_template$: {code$: {prefix$: "#"}},'));
    assert.deepEqual(custom.client.referencePresentationFields$(custom.model.exchange_nodes).map(f=>f.name$),['code$']);
}
