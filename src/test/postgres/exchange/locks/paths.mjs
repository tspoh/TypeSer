import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {controlModel,standalone,localTypes} from './controls.mjs';
import {numberingModel} from './number-model.mjs';
import {prepare,pass,rejected,pair} from './attempt.mjs';
import {house,newRef} from '../wire.mjs';

function fixture(kind){
    return (source,variants)=>{
        const model=numberingModel(source,variants);
        const hook=k.lab.modelDirectory+'/triggers/fixture-on_configuration_pre_policies.sql';
        const original=variants.get(hook);
        const marker="        cmd:=nullif(current_setting('probe.number_options',true),'')::jsonb;";
        assert(original.includes(marker));
        variants.set(hook,original.replace(marker,`        cmd:=nullif(current_setting('probe.options',true),'')::jsonb;
        IF cmd ? 'id' AND table_name='test_partner' THEN
            rel:=(event_data->>'candidate_data_rel')::regclass;
            EXECUTE format('UPDATE %s SET ref$=$1',rel) USING (cmd->>'id')::uuid;
        END IF;
${marker}`));
        if(kind!=='item')return model;
        const begin=model.indexOf('export class probe_parent ');
        const end=model.indexOf('export type Amount =',begin);
        assert(begin>0&&end>begin);
        const def=model.slice(begin,end).replace(/^.*is_group\$:.*\n/gm,'');
        return model.slice(0,begin)+def+model.slice(end);
    };
}

async function reassigned(e,clients,out,observe){
    const [,,o]=clients;
    for(const first of [true,false])for(const commitA of [true,false]){
        const tag='chosen-'+Number(first)+Number(commitA);
        const id=newRef(e,'test_partner');
        const read=k.check(e,id),save=k.write(null,tag,tag);
        const [l,r,p]=await pair(clients,out,tag,...(first?[save,read]:[read,save]),'W',{
            observe,commitA,category:'chosen',flagsA:first?{id}:{},flagsB:first?{}:{id}});
        const [writer,reader]=first?[l,r]:[r,l];
        assert.equal(pass(writer).replies[0],id);
        pass(reader);
        const real=!first||commitA;
        const q=k.ck.queue(e,'test_partner',`ref$=${k.lit(id)}`);
        assert.equal(q.length,Number(real));
        assert.equal(await o.query(`SELECT count(*) FROM test_partner WHERE ref$=${k.lit(id)};`),String(Number(real)));
        const answer=reader.replies[0];
        out.add('chosen-check',{id,tag,q,answer,first,commitA,real,result:p.result});
        if(!observe)assert.equal(answer,String(first&&commitA));
    }
}

async function tree(e,kind,out,observe,peer){
    const plan=kind==='plan',table=plan?'test_folder':'probe_parent';
    const attrs=kind==='item'?{}:{'-7':true};
    if(plan)attrs['-8']=house(e);
    await k.withClients(e,3,async(...clients)=>{
        const [a,b,o]=clients;
        if(!plan)await localTypes(...clients);
        await prepare(a,b);
        const put=(name,id,parent)=>`pg_temp.write_obj(${k.lit(table)},${k.json({
            ...attrs,'-3':name,'-2':id?'edit':'seed',...id?{'-1':id,'-16':0}:{},...parent?{'-6':parent}:{}
        })})`;
        const del=id=>`pg_temp.delete_obj(${k.lit(table)},${k.lit(id)})`;
        const seed=(name,parent)=>a.query(`SELECT ${put(name,null,parent)};`);
        const state=(...ids)=>o.query(`SELECT coalesce(jsonb_agg(jsonb_build_array(code$,description$,version$,parent$::uuid)
            ORDER BY code$),'[]') FROM ${table} WHERE ref$ IN (${ids.map(k.lit)});`).then(JSON.parse);
        for(const commitA of [false,true]){
            const tag=kind+Number(commitA);
            const probe=(name,l,r,goal)=>pair(clients,out,tag+'.'+name,l,r,goal,{commitA,observe,category:'tree'});
            const roots=[await seed(tag+'P'),await seed(tag+'Q')];
            const x=await seed(tag+'A',roots[0]),y=await seed(tag+'B',roots[0]);
            const [,description]=await probe('description',put(tag+'A',x,roots[0]),put(tag+'B',y,roots[0]),'P');
            pass(description);
            const siblings=await state(x,y);
            assert.deepEqual(siblings.map(r=>r.slice(1)),[[commitA?'edit':'seed',Number(commitA),roots[0]],['edit',1,roots[0]]]);
            const m=await seed(tag+'M'),n=await seed(tag+'N');
            const [,moved]=await probe('disjoint',put(tag+'M',m,roots[0]),put(tag+'N',n,roots[1]),'P');
            pass(moved);
            const moves=await state(m,n);
            assert.deepEqual(moves.map(r=>r[2]),[Number(commitA),1]);
            assert.equal(moves[1][3],roots[1]);
            if(commitA)assert.equal(moves[0][3],roots[0]);
            const h=await seed(tag+'U'),j=await seed(tag+'V');
            const [,cross]=await probe('cycle',put(tag+'U',h,j),put(tag+'V',j,h),'W');
            if(commitA)rejected(cross,/cycle|hierarchy/i);else pass(cross);
            const crossed=await state(h,j);
            assert.deepEqual(crossed.map(r=>r[2]),[Number(commitA),Number(!commitA)]);
            assert.equal(crossed[commitA?0:1][3],commitA?j:h);
            const d=await seed(tag+'D'),z=await seed(tag+'Z');
            const [,removed]=await probe('remove-free',del(d),del(z),'P');
            pass(removed);
            assert.equal((await state(d,z)).length,Number(!commitA));
            const parent=await seed(tag+'R');
            const [,child]=await probe('remove-attach',del(parent),put(tag+'C',null,parent),'W');
            if(commitA)rejected(child,/parent|hierarchy/i);else pass(child);
            assert.equal((await state(parent)).length,Number(!commitA));
            const count=await o.query(`SELECT count(*) FROM ${table} WHERE parent$=${k.lit(parent)};`);
            assert.equal(count,String(Number(!commitA)));
            out.add('tree-state',{tag,commitA,roots,siblings,moves,crossed,count});
        }
        if(plan)await reassigned(e,clients,out,observe);
        assert.equal(await o.query(`SELECT count(*) FROM ${table} t WHERE NOT EXISTS
            (SELECT FROM a_object_number n WHERE n.object_ref=t.ref$ AND n.code_text=t.code$) AND t.code$<>'';`),'0');
        assert.equal(await o.query('SELECT count(*) FROM a_exchange_context;'),'0');
    });
    if(peer){
        const body=e.export(),rows=JSON.parse(body).items;
        const reply=peer.import(body);
        const ack=e.import(peer.export());
        assert.equal(ack.removed,rows.length);
        assert.deepEqual(k.ck.queue(e,table),[]);
        assert.deepEqual(k.ck.queue(e,'test_partner'),[]);
        assert(reply.applied>0);
        out.put('path-ack',{rows,reply,ack});
    }
}

export async function paths(t,out,{observe,quick}){
    if(!quick)for(const kind of ['item','folder']){
        const model=await controlModel(false,false,false,{transform:fixture(kind)});
        await standalone(t,model,false,e=>tree(e,kind,out,observe));
    }
    const model=async remote=>controlModel(true,false,remote,{transform:fixture('plan')});
    await k.lab.pair(t,(e,peer)=>tree(e,'plan',out,observe,peer),
        {left:{model:await model(false)},right:{model:await model(true)}});
}
