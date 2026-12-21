import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import * as k from './probe.mjs';
import {pair,prepare,gateTrigger,pass,rejected} from './attempt.mjs';
import {queue,partner,fields} from '../checks.mjs';

const table='test_partner';
export const route=(e,peers,refs,n=table)=>`pg_temp.route(${e.p},ARRAY[${peers.map(k.lit)}]::uuid[],${k.lit(n)},${k.json(refs.map(ref=>({ref})))})`;
export async function routes(...clients){
    for(const c of clients)await c.query(`CREATE FUNCTION pg_temp.route(p text, ns uuid[], n text, keys jsonb)
        RETURNS boolean LANGUAGE plpgsql AS $t$
        DECLARE actor a_ctx:=pg_temp.lab_ctx();
        BEGIN
            CALL a_exchange_record_changes(actor,p,ns,n,keys);
            RETURN true;
        END $t$;`);
}
const close=(e,op,action='drain',peer=null,purpose='disconnect')=>`a_exchange_close(pg_temp.lab_ctx(),${e.p},${e.remote},${k.lit(e.cycle)},${k.lit(op)},
    ${k.lit(purpose)},${k.lit(action)},${peer?k.lit(peer)+'::jsonb':'NULL'})`;
const open=(e,proof)=>`a_exchange_setup(pg_temp.lab_ctx(),${e.p},${e.remote},${k.lit(e.cycle)},${k.lit(e.op)},'open',${k.lit(proof)}::jsonb)`;
const remove=e=>`pg_temp.delete_obj(${e.p},${k.lit(e.address)})`;
async function activation(t,out,observe,first,commitA){
    await k.lab.pair(t,async(e,b)=>{
        k.lab.ids(e,b);
        const seed=partner(e,'existing');
        const left=e.setup('offer'),right=b.setup('offer');
        const aa=e.setup('agree',right),bb=b.setup('agree',left);
        const m=e.setup('commit',bb),s=b.setup('commit',aa);
        b.setup('open',m);
        await k.withClients(e,3,async(...clients)=>{
            const [u,v,o]=clients;
            await prepare(u,v);
            await gateTrigger(o,'a_exchange_channel','UPDATE');
            await gateTrigger(o,table+'$chngr','INSERT');
            const save=k.write(null,'joined','member');
            const action=open(e,s);
            const [l,r]=await pair(clients,out,'activate.'+first,...(first?[action,save]:[save,action]),'W',
                {observe,commitA,inside:true,category:'topology'});
            pass(l);pass(r);
            const obj=(first?r:l).replies[0];
            const provisional=queue(e,table);
            if(first&&!commitA){
                assert(provisional.every(q=>q.channel_id$===null));
                e.setup('open',s);
            }
            const q=queue(e,table);
            assert.deepEqual(q.map(x=>x.ref$).sort(),first||commitA?[seed,obj].sort():[seed]);
            assert(q.every(x=>x.channel_id$===e.cycle && x.message_no$===null));
            assert.equal(b.import(e.export()).applied,q.length);
            assert.equal(e.import(b.export()).removed,q.length);
            out.add('topology-result',{action:'activate',first,commitA,provisional,q,state:e.state()});
        });
    },{active:false});
}

async function closures(t,out,observe,first){
    await k.lab.pair(t,async(e,b)=>{
        const op=randomUUID();
        const ref=partner(e,'survive');
        assert.equal(b.import(e.export()).applied,1);
        assert.equal(e.import(b.export()).removed,1);
        await k.withClients(e,3,async(...clients)=>{
            const [u,v,o]=clients;
            await prepare(u,v);await routes(u,v);
            await gateTrigger(o,'a_exchange_channel','UPDATE');
            await gateTrigger(o,table+'$chngr','INSERT');
            const reg=route(e,[e.address],[ref]);
            const drain=close(e,op);
            const [l,r]=await pair(clients,out,'drain.'+first,...(first?[drain,reg]:[reg,drain]),'W',
                {observe,inside:true,category:'topology'});
            pass(l);pass(r);
            assert.equal(e.state().state,'closing');
            const remaining=queue(e,table);
            assert.deepEqual(remaining.map(q=>[q.ref$,q.message_no$,q.channel_id$]),[[ref,null,e.cycle]]);
            b.closeCycle(op,'disconnect','drain');
            assert.equal(b.import(e.export()).applied,1);
            assert.equal(e.import(b.export()).removed,1);
            const local=e.closeCycle(op,'disconnect','inspect');
            const remote=b.closeCycle(op,'disconnect','inspect');
            const freeze=close(e,op,'freeze',remote);
            const [f,write]=await pair(clients,out,'freeze.'+first,freeze,reg,'W',
                {observe,inside:true,category:'topology'});
            pass(f);pass(write);
            assert.equal(e.state().state,'frozen');
            const pending=queue(e,table);
            assert.deepEqual(pending.map(q=>[q.ref$,q.message_no$,q.channel_id$]),[[ref,null,e.cycle]]);
            e.export({error:/exchange_channel_inactive/});
            const remoteFrozen=b.closeCycle(op,'disconnect','freeze',local);
            const aa=e.closeCycle(op,'disconnect','approve',remoteFrozen);
            const bb=b.closeCycle(op,'disconnect','approve',f.replies[0]);
            e.closeCycle(op,'disconnect','finish',bb);
            b.closeCycle(op,'disconnect','finish',aa);
            const detached=queue(e,table);
            assert.deepEqual(detached,[{...pending[0],channel_id$:null}]);
            out.add('topology-result',{action:'close',first,remaining,pending,detached,after:e.state()});
        });
    });
}

async function deletion(t,out,observe){
    await k.lab.pair(t,async(e,b)=>{
        const ref=partner(e,'survivor');
        await k.withClients(e,3,async(...clients)=>{
            const [u,v,o]=clients;
            await prepare(u,v);await routes(u,v);
            await gateTrigger(o,e.plan,'DELETE');
            await gateTrigger(o,table+'$chngr','INSERT');
            let i=0;
            for(const first of [true,false])for(const commitA of [true,false]){
                const node=k.lab.another(e,'TEMP'+(++i));
                const drop=remove(node);
                const reg=route(e,[node.address],[ref]);
                const [l,r]=await pair(clients,out,'delete.'+first,...(first?[drop,reg]:[reg,drop]),'W',
                    {observe,commitA,inside:true,category:'topology'});
                pass(l);
                if(first&&commitA)rejected(r,/exchange_unknown_node/);else pass(r);
                const q=queue(e,table);
                if(first&&!commitA){
                    assert(q.some(row=>row.node_ref$===node.address && row.channel_id$===null));
                    assert.equal(node.remove(node.plan,node.address),'t');
                }
                assert.deepEqual(queue(e,table).map(x=>x.node_ref$),[e.address]);
                e.check(`NOT EXISTS(SELECT FROM exchange_nodes WHERE ref$=${k.lit(node.address)})`);
                out.add('topology-result',{action:'remove',first,commitA,q});
            }
            assert.equal(b.import(e.export()).applied,1);
            assert.equal(e.import(b.export()).removed,1);
        });
    });
}

export async function topology(t,out,{observe,quick}){
    await deletion(t,out,observe);
    for(const first of [false,true]){
        await closures(t,out,observe,first);
        for(const commitA of quick?[true]:[true,false])await activation(t,out,observe,first,commitA);
    }
}
