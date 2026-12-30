import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lab,st,pub} from './probe.mjs';
import {releasedSource} from '../released.mjs';
import {materialize} from '../materialize.mjs';

// Test-only metadata in memory. Keep the business catalogs as defined in the real fixture.
// References to node types still resolve, but now target ordinary catalogs without exchange.
export async function controlModel(plans,free=false,remote=false,options={}){
    const root=lab.modelDirectory;
    const path=root+'/md.tsx';
    const init=root+'/triggers/init_exchange-on_configuration_saved.sql';
    // The stock test event logger requires a live exchange scope. Do not use
    // that optional logger on the control catalog in ANY of the three models.
    const variants=remote?lab.modelFiles({side:'SUB'}):new Map();
    let source=(variants.get(path)??readFileSync(path,'utf8')).replaceAll('\r\n','\n')
        .replaceAll('event_source$: [test_partner, manual_item,','event_source$: [test_partner,');
    const uses=source.split('\n').filter(s=>s.includes('event_source$:')&&s.includes('manual_item'));
    assert.equal(uses.length,1);
    assert(uses[0].includes('sys_trigger_type.rls_select_permissive$'));
    if(free){
        const marker='description$: "Manual item", sites$: [app_site.app$], auto_numbering$: false';
        assert.equal(source.split(marker).length,2);
        source=source.replace(marker,marker+', check_unique$: false');
    }
    if(options.noBefore){
        const where='trigger_type$: sys_trigger_type.before_write$, event_source$: [assignments, test_rates,';
        assert(source.includes(where));
        source=source.replace(where,where.replace(' test_rates,',''));
    }
    if(options.transform)source=options.transform(source,variants);
    if(plans)return materialize(root,{files:new Map([...variants,[path,source]])});
    const onlyCatalogs=source
        .replaceAll('extends md_exchange_plan {','extends md_catalog {')
        .replace(/^    static exchange_plan_binding_\$\(\)[\s\S]*?(?=^    static spec_\$: MdModelClassSpec<)/gm,'')
        .replace(/^ +(?:declare )?(?:sent_no|received_no|exchange_date)\$:.*\n/gm,'')
        .replace(/^.*(?:exch_export|exch_import)\$(?:_handler\$|:).*\n/gm,'');
    assert(!onlyCatalogs.includes('extends md_exchange_plan'));
    assert(!onlyCatalogs.includes('exchange_operation$:'));
    const before=readFileSync(init,'utf8').replaceAll('\r\n','\n');
    // Keep the real BeforeWrite/OnWrite and policies. Without exchange there is
    // no exchange diagnostic context. Preserve candidate edits, refusal and the event log.
    const hook=root+'/triggers/fixture-on_configuration_pre_policies.sql';
    const logger=(variants.get(hook)??(options.release?releasedSource(hook,options.release):readFileSync(hook,'utf8'))).replaceAll('\r\n','\n')
        .replaceAll('a_exchange_write_context()','NULL::jsonb')
        .replaceAll('(a_exchange_current_scope()).depth','1')
        .replace('SELECT count(*) INTO affected FROM test_partner$chngr WHERE ref$=subject;','affected:=NULL;');
    const files=new Map([...variants,[hook,logger],[path,onlyCatalogs],[init,before.replace(/^CALL a_exchange_configure\(.*\n?/gm,'')]]);
    return materialize(root,{files,release:options.release});
}

export async function standalone(t,model,withPlans,callback){
    const owner=pub.bootstrap(t);
    try{
        const e=new lab.Endpoint(t,owner,model);
        const payload=model.payload(owner.name);
        assert.equal(payload.exchange_plan_bindings.length,withPlans?2:0);
        e.publish(payload);
        e.check(`(SELECT count(*)=${withPlans?2:0} FROM a_exchange_plan_binding) AND NOT EXISTS(SELECT FROM a_exchange_channel)`);
        await callback(e);
    }finally{st.dropTestSchema(t,owner)}
}

// The generic lab adapters resolve type names through exchange bindings.
// A model without plans has the same published type map.
export async function localTypes(...clients) {
    for(const c of clients)await c.query(`CREATE OR REPLACE FUNCTION pg_temp.tid(n text)
        RETURNS text LANGUAGE sql STABLE AS $fn$ SELECT id FROM a_type_map WHERE type_name=n AND t_typ='t' $fn$;`);
}
export async function modes(t,free,reversed,task,options={}){
    const planned=await controlModel(true,free,false,options);
    const remote=await controlModel(true,free,true,options);
    const order=[
        async()=>standalone(t,await controlModel(false,free,false,options),false,e=>task(e,null,'plain')),
        async()=>standalone(t,planned,true,e=>task(e,null,'idle')),
        async()=>lab.pair(t,(a,b)=>task(a,b,'active'),{left:{model:planned},right:{model:remote}})
    ];
    for(const test of reversed?order.reverse():order)await test();
}
