import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {modelDirectory,Endpoint} from './lab.mjs';
import {evidence,hash,unchanged,manual} from './checks.mjs';
import {released,releasedSource} from './released.mjs';
import {scripts,bootstrap} from './publication.mjs';
import {dropTestSchema,lit} from './stand.mjs';
import {md,init,initSource,original} from './generation.mjs';
import {materialize} from './materialize.mjs';

// With no sibling plan keep the node references pointing to a catalog,
// just as in the ordinary-write control model. Omit open type lists so
// removal of the optional plan does not change the sibling's contract.
async function grantsModel({old=false,removed=false,neighbor=true,narrow=false}={}) {
    let src=(old?releasedSource(md):original).replace(/^.*(?:known|selected)\$:.*\n/gm,'');
    let sql=old?releasedSource(init):initSource;
    if(removed) {
        src=src.replace(/export type Other_nodes =[\s\S]*?(?=export type Exch_export_in =)/,'')
            .replace(/^.*other_nodes\$read.*\n/gm,'').replaceAll(', other_nodes,',',');
        sql=sql.replace(/^.*'other_nodes'.*\n/gm,'');
        assert(!src.includes('other_nodes'));
    }
    if(!neighbor) {
        const start=src.indexOf('export class exchange_nodes extends'),end=src.indexOf('    } as const satisfies MdModelClassSpec<Exchange_nodes>;',start);
        assert(start>0 && end>start);
        src=src.slice(0,start)+src.slice(start,end)
            .replace('extends md_exchange_plan {','extends md_catalog {')
            .replace(/^    static exchange_plan_binding_\$\(\)[\s\S]*?(?=^    static spec_\$: MdModelClassSpec<)/gm,'')
            .replace(/^ +(?:declare )?(?:sent_no|received_no|exchange_date)\$:.*\n/gm,'')+src.slice(end);
        src=src.replace(/^.*(?:exch_export|exch_import)\$(?:_handler\$|:).*\n/gm,'');
        sql=sql.replace(/^.*'exchange_nodes'.*\n/gm,'');
    }
    if(narrow)sql+="\nCALL a_exchange_grant('other_nodes','AGAIN','1@localhost',2,ARRAY['configure']);\n";
    return materialize(modelDirectory,{files:new Map([[md,src],[init,sql]]),release:old});
}
export function grantsState(e,id) {
    return JSON.parse(e.value(`jsonb_build_object(
        'plans',(SELECT count(*) FROM a_exchange_plan_binding),
        'plan',(SELECT plan_table_name FROM a_exchange_plan_binding WHERE plan_type_id=${lit(id)}),
        'acl',(SELECT coalesce(jsonb_agg(to_jsonb(g) ORDER BY g.actor,g.peer_code),'[]') FROM a_exchange_acl g WHERE plan_type_id=${lit(id)}),
        'suspensions',(SELECT coalesce(jsonb_agg(to_jsonb(g) ORDER BY to_jsonb(g)::text),'[]') FROM a_exchange_suspension g WHERE plan_type_id=${lit(id)}),
        'publisher',(SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex') FROM pg_proc WHERE proname='a_exchange_publish_nodes'
            AND pronamespace=current_schema()::regnamespace))`));
}

export async function restoredGrants(t) {
    const plan='other_nodes',address='AGAIN';
    const versions={released,old:hash(scripts(t,released).sql),current:hash(scripts(t).sql)};
    for(const neighbor of [true,false]) {
        const first=await grantsModel({neighbor,old:true});
        const removed=await grantsModel({neighbor,old:true,removed:true});
        const missing=await grantsModel({neighbor,removed:true});
        const restored=await grantsModel({neighbor});
        const narrow=await grantsModel({neighbor,narrow:true});
        const cases=[{intermediate:false},{intermediate:true}];
        if(neighbor)cases.push({grantAtCreation:true},{grantAtCreation:true,fail:true});
        for(const {intermediate=false,grantAtCreation=false,fail=false} of cases) {
            const s=bootstrap(t,released);
            try {
                const e=new Endpoint(t,s,first);
                const publish=(model,old=false)=>e.publish(model.payload(s.name),{old});
                publish(first,released);
                const lookup=()=>e.value(`(a_exchange_plan('other_nodes')).plan_type_id`);
                const id=lookup(),state=()=>grantsState(e,id);
                const broad=['configure','record','export'];
                e.check("NOT EXISTS(SELECT FROM other_nodes WHERE code$='AGAIN')");
                e.grant(address,plan,broad);
                const keep=neighbor && e.value("(a_exchange_plan('exchange_nodes')).plan_type_id");
                if(neighbor)e.grant('KEEP','exchange_nodes',['configure']);
                const other=neighbor && grantsState(e,keep).acl;
                const initial=state();
                assert.deepEqual(initial.acl.map(g=>g.rights),[broad]);
                publish(removed,released);
                const orphan=state();
                assert.equal(orphan.plan,null);
                assert.equal(orphan.plans,Number(neighbor));
                assert.deepEqual(orphan.acl,initial.acl);
                assert.equal(initial.publisher,orphan.publisher);
                if(intermediate)publish(missing);
                const before=state();
                assert.equal(before.plan,null);
                assert.deepEqual(before.acl,orphan.acl);
                assert.equal(before.publisher!==initial.publisher,intermediate);
                if(neighbor)assert.deepEqual(grantsState(e,keep).acl,other);
                const expected=[{...initial.acl[0],rights:['configure']}];
                if(fail){
                    // A late publication error must restore even the orphaned ACL.
                    const bad=narrow.payload(s.name);
                    bad.configuration_saved[0].sql+=`
                        DO $$ BEGIN
                            IF NOT EXISTS(SELECT FROM a_exchange_plan_binding WHERE plan_type_id=${lit(id)}) THEN
                                RAISE EXCEPTION 'binding missing';
                            END IF;
                            RAISE EXCEPTION 'rollback restored plan';
                        END $$;`;
                    unchanged(e,'restoration rollback',()=>e.publish(bad,{error:/rollback restored plan/}));
                    assert.deepEqual(state(),before);
                }
                publish(grantAtCreation?narrow:restored);
                assert.equal(lookup(),id);
                const fresh=state();
                evidence(e,'restore previous ID',{neighbor,intermediate,grantAtCreation,fail,versions,id,initial,orphan,before,fresh});
                assert.equal(fresh.plan,plan);
                assert.notEqual(fresh.publisher,initial.publisher);
                assert.deepEqual([fresh.acl,fresh.suspensions],[grantAtCreation?expected:[],[]]);
                publish(restored);
                assert.deepEqual(state(),fresh);
                e.write(plan,{'-1':e.value("a_exchange_this_node('other_nodes')"),'-3':'MAIN'});
                const node=e.node(address,plan);
                const offer=`a_exchange_setup(pg_temp.lab_ctx(),'other_nodes',${lit(node)},${lit(randomUUID())},${lit(randomUUID())},'offer',NULL)`;
                if(!grantAtCreation){
                    unchanged(e,'no old grant',()=>e.refuse(offer,/exchange_access_denied/));
                    publish(narrow);
                }
                assert.deepEqual(state().acl,expected);
                publish(restored); // No grant in OnConfigurationSaved this time.
                assert.deepEqual(state().acl,expected);
                unchanged(e,'no inherited record',()=>manual(e,{plan,nodes:[node],table:'test_partner',error:/exchange_access_denied/}));
                const result=JSON.parse(e.value(offer));
                assert.equal(result.stage,'preparing');
                if(neighbor)assert.deepEqual(grantsState(e,keep).acl,other);
                evidence(e,'recreated permissions',{id,neighbor,intermediate,grantAtCreation,fail,expected,stage:result.stage});
            } finally {dropTestSchema(t,s);}
        }
    }
}
