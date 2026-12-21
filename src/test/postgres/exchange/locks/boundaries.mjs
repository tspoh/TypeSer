import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {pair,prepare,pass,attempt,rejected} from './attempt.mjs';
import {controlModel,standalone,localTypes} from './controls.mjs';
import {partner,queue} from '../checks.mjs';

async function publication(e,out,observe,planned){
    await k.withClients(e,3,async(...clients)=>{
        const [u,v,o]=clients;
        if(!planned)await localTypes(...clients);
        await prepare(u,v);
        for(const c of [u,v])await c.query(`CREATE FUNCTION pg_temp.publish_lock() RETURNS boolean LANGUAGE plpgsql AS $t$
            BEGIN
                PERFORM pg_advisory_xact_lock(hashtext(current_database()),hashtext(current_schema()));
                RETURN true;
            END $t$;`);
        const gate='pg_temp.publish_lock()';
        for(const first of [true,false]){
            const save=k.write(null,first?'PUB1':'PUB2','concurrent');
            const [left,right,p]=await pair(clients,out,'publication.'+planned+'.'+first,...(first?[gate,save]:[save,gate]),'W',
                {observe,category:'publication'});
            pass(left);pass(right);
            assert.deepEqual([p.seen.kind,+p.seen.id.part,p.seen.want,p.seen.held],
                ['advisory',2,...first?['ShareLock','ExclusiveLock']:['ExclusiveLock','ShareLock']]);
        }
        for(const [i,level] of ['repeatable read','serializable'].entries()){
            const expr=attempt(k.write(null,'SNAP'+i,'snapshot'));
            const entry=await k.startTx(v,level);
            const snapshot=await v.query('SELECT pg_current_snapshot();');
            const published=e.publish();
            // Publication replaces a_ctx and hence its dependent temp test
            // adapter. Rebind the adapter without advancing B's snapshot.
            const rebind=k.lab.lab.split('CREATE FUNCTION pg_temp.tid(')[0]
                .replace('CREATE FUNCTION','CREATE OR REPLACE FUNCTION');
            await v.query(rebind);
            const before=await k.fingerprint(o);
            const old=await k.operation(v,expr);
            const attempt1=JSON.parse(old.value);
            const release=await k.release(v);
            const after=await k.fingerprint(o);
            assert.equal(before,after);
            await v.query(rebind);
            const fresh=await k.startTx(v,level);
            const next=await k.operation(v,expr);
            const repeat=JSON.parse(next.value);
            const end=await k.release(v,!repeat.state);
            out.add('published',{planned,level,entry,snapshot,published,old,release,before,after,fresh,next,end});
            console.log('Old dictionary',level,planned,attempt1.state,repeat.state??'OK');
            if(!observe)assert.equal(attempt1.state,'40001',JSON.stringify(attempt1).slice(0,450));
            pass(repeat);
        }
        assert.equal(await o.query("SELECT count(*) FROM test_partner WHERE description$ IN ('snapshot','concurrent');"),'4');
    });
}

const edit=(ref,from,to)=>`pg_temp.replace_link(${k.lit(from)},${k.lit(to)},${k.lit(ref)})`;
export const tools=`CREATE FUNCTION pg_temp.replace_link(prior uuid,other uuid,src uuid) RETURNS boolean LANGUAGE plpgsql AS $test$
    DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; request jsonb; answer jsonb;
    BEGIN
        SELECT jsonb_build_object('action','replace','target',prior,'replacement',other,'hit',to_jsonb(r))
            INTO STRICT request FROM a_find_references(ARRAY[prior],ctx.site) r
            WHERE (src IS NULL AND r.source_type='test_sort' OR src=r.source_ref);
        CALL a_call_www_reference_tools(ctx,res,request,answer);
        IF res.failed OR answer IS DISTINCT FROM '{"data":true}' THEN RAISE EXCEPTION 'Replace refused: % %',res.msg,answer; END IF;
        RETURN true;
    END $test$;`;
async function references(a,out,observe){
    await k.withClients(a,3,async(...clients)=>{
        const [u,v]=clients;
        await prepare(u,v);
        for(const c of [u,v])await c.query(tools);
        const run=(label,left,right,exp,commitA=true)=>pair(clients,out,label,left,right,exp,{observe,commitA,category:'references'});
        const root=partner(a,'Owner');
        const x=partner(a,'ValueA'),y=partner(a,'ValueB'),z=partner(a,'ValueC');
        const link=(code,ref)=>a.write('test_folder',{'-8':root,'-3':code,'-2':code,4:ref});
        const l=link('Link1',x),r=link('Link2',x);
        const [first,second]=await run('link.different',edit(l,x,y),edit(r,x,z),'P');
        pass(first);pass(second);
        for(const commitA of [false,true]){
            const from=commitA?z:y;
            const [ok,stale]=await run('link.same.'+commitA,edit(l,from,x),edit(l,from,commitA?y:z),'W',commitA);
            pass(ok);
            if(commitA)rejected(stale,/version changed|changed or is unavailable/);else pass(stale);
        }
        assert.equal(a.sql(`SELECT item_partner$ FROM test_folder WHERE ref$=${k.lit(l)};`),x);
        assert.equal(a.sql(`SELECT item_partner$ FROM test_folder WHERE ref$=${k.lit(r)};`),z);
        const row=(org,id)=>({1:org,2:id,3:'K',4:10});
        a.rows('test_sort',[row('North',x),row('South',y)]);
        const reg=(src,dst)=>`pg_temp.replace_link(${k.lit(src)},${k.lit(dst)},NULL)`;
        const [north,south]=await run('link.groups',reg(x,z),reg(y,z),'P');
        pass(north);pass(south);
        assert.equal(a.sql(`SELECT count(*) FROM test_sort WHERE partner$=${k.lit(z)};`),'2');
        assert.deepEqual(queue(a,'test_sort').map(q=>q.org$).sort(),['North','South']);
        for(const first of [false,true]){
            const tag=first?'M1':'M0';
            const id=partner(a,tag,tag,undefined,false,{'-9':true});
            const drop=`pg_temp.marked(${k.lit(id)},false)`;
            const other=k.write(null,tag+'Y','separate');
            const [one,two]=await run('marked.'+first,...(first?[drop,other]:[other,drop]),'W');
            pass(one);pass(two);
            assert.equal(JSON.parse((first?one:two).replies[0])[0].status,'deleted');
            assert.equal(a.sql(`SELECT count(*) FROM test_partner WHERE ref$=${k.lit(id)};`),'0');
        }
        assert.equal(a.sql('SELECT count(*) FROM a_exchange_context;'),'0');
    });
}

export async function boundaries(t,out,{observe}){
    await standalone(t,await controlModel(false),false,e=>publication(e,out,observe,false));
    await k.lab.pair(t,async(a,b)=>{
        await publication(a,out,observe,true);
        assert.equal(b.import(a.export()).applied,4);
        assert.equal(a.import(b.export()).removed,4);
        await references(a,out,observe);
        const wire=a.export();
        const n=JSON.parse(wire).items.length;
        assert(n>=10);
        const applied=b.import(wire);
        assert.equal(applied.status,'accepted');
        const ack=a.import(b.export());
        assert.equal(ack.removed,n);
        for(const name of ['test_partner','test_folder','test_sort'])assert.deepEqual(queue(a,name),[]);
        out.put('settled',{n,applied,ack,states:[a.state(),b.state()]});
    });
}
