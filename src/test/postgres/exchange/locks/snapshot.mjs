import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {modes,localTypes} from './controls.mjs';
import {pair,prepare,pass,rejected,attempt} from './attempt.mjs';

// In a disposable copy, observe exactly the payload passed to NOTICE.
// Keep its original execution, including its transaction-independent log.
const tap=`DO $watch$
DECLARE def text;
BEGIN
    SELECT pg_get_functiondef(oid) INTO STRICT def FROM pg_proc
        WHERE pronamespace=current_schema()::regnamespace AND proname='a_event_log_emit';
    IF position('RETURN event_id;' IN def)=0 THEN RAISE EXCEPTION 'Missing notice hook'; END IF;
    EXECUTE replace(def,'RETURN event_id;',$code$
        PERFORM set_config('probe.audit',jsonb_build_object('id',in_object,'event',in_event,
            'old',payload->'data_presentation_before','new',payload->'data_presentation')::text,true);
        RETURN event_id;
    $code$);
END $watch$;`;
const adapters=`CREATE FUNCTION pg_temp.audited(id uuid,code text,descr text,rev bigint,typed boolean)
RETURNS jsonb LANGUAGE plpgsql AS $test$
DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; val manual_item;
    previous text; actual text; chosen uuid; note jsonb;
BEGIN
    IF id IS NOT NULL THEN
        SELECT * INTO STRICT val FROM manual_item m WHERE m.ref$=id;
        previous:=presentation(val);
    END IF;
    PERFORM set_config('probe.audit','',true);
    IF typed THEN
        val.code$:=code;
        val.description$:=descr;
        val.version$:=rev;
        CALL a_call_save_obj(ctx,res,val);
        IF res.failed THEN RAISE EXCEPTION 'Refused: %',res.msg; END IF;
        chosen:=val.ref$;
    ELSE
        chosen:=pg_temp.write_obj('manual_item',jsonb_build_object('-1',id,'-2',descr,'-3',code,'-16',rev));
    END IF;
    note:=current_setting('probe.audit')::jsonb;
    SELECT presentation(m) INTO STRICT actual FROM manual_item m WHERE m.ref$=chosen;
    IF note IS DISTINCT FROM jsonb_build_object('id',chosen,'event',
        CASE WHEN id IS NULL THEN '_$Data$_.New' ELSE '_$Data$_.Update' END,'old',previous,'new',actual)
    THEN RAISE EXCEPTION 'Audit mismatch, % / % / %',previous,note,actual; END IF;
    RETURN note;
END $test$;`;
const write=(id,code,text,v,typed=false)=>`pg_temp.audited(${id?k.lit(id):'NULL'},${k.lit(code)},${k.lit(text)},${v},${typed})`;
const audit=result=>JSON.parse(pass(result).replies[0]);

export async function snapshot(t,out,{observe}){
    await modes(t,false,false,async(e,peer,label)=>{
        const hasPlan=label!=='plain';
        e.check("(SELECT cardinality(before_write)=0 AND cardinality(on_write)=0 AND check_unique FROM a_type_map WHERE type_name='manual_item')");
        e.sql(tap);
        await k.withClients(e,3,async(...clients)=>{
            const [a,b,o]=clients;
            await localTypes(...clients);
            await prepare(a,b);
            for(const c of [a,b])await c.query(adapters);
            const fields=id=>o.query(`SELECT jsonb_build_array(m.version$,m.code$,m.description$,n.code_text)
                FROM manual_item m JOIN a_object_number n ON n.object_ref=m.ref$ WHERE m.ref$=${k.lit(id)};`).then(JSON.parse);
            for(const typed of [true,false])for(const commitA of [true,false]){
                const name=label+'-'+Number(typed)+Number(commitA);
                const initial=JSON.parse(await a.query(`SELECT ${write(null,name,'seed',0)};`));
                const id=initial.id;
                const [l,r,p]=await pair(clients,out,name,write(id,name,'left',0,typed),write(id,name,'right',0,!typed),'W',
                    {observe,commitA,category:'audit'});
                const expected=commitA?'left':'right';
                const next=audit(commitA?l:r);
                assert.equal(next.old,initial.new);
                if(commitA)rejected(r,/changed by another session/);
                assert.deepEqual(await fields(id),[1,name,expected,name]);
                const before=await k.fingerprint(o);
                const entry=await k.startTx(b);
                const failure=await k.operation(b,attempt(write(id,'stale','old',0,!typed)));
                // Commit the surrounding valid transaction after catching a
                // stale write inside try_calls. No failed inner DML can leak.
                const end=await k.release(b,true);
                rejected(JSON.parse(failure.value),/changed by another session/);
                const after=await k.fingerprint(o);
                assert.equal(before,after);
                assert.deepEqual(await fields(id),[1,name,expected,name]);
                const fresh=JSON.parse(await b.query(`SELECT ${write(id,name+'N','final',1,!typed)};`));
                assert.equal(fresh.old,next.new);
                assert.deepEqual(await fields(id),[2,name+'N','final',name+'N']);
                if(hasPlan)assert.deepEqual(k.ck.queue(e,'manual_item'),[]);
                out.add('audit-state',{name,typed,commitA,initial,next,fresh,before,after,entry,failure,end,result:p.result});
            }
        });
        if(peer){
            e.check("NOT EXISTS(SELECT FROM a_exchange_context)");
            assert.equal(JSON.parse(e.export()).items.length,0);
        }
    });
}
