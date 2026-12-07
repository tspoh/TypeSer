// Apply install-recorder-register-triggers to a disposable app and publish it first.
// The two libpq sessions use register_auxiliary_verification and TYPESER_TEST_SCHEMA.
import assert from "node:assert/strict"
import {randomUUID} from "node:crypto"
import {setTimeout as delay} from "node:timers/promises"
import {session} from "./register-test-session.mjs"

const schema = process.env.TYPESER_TEST_SCHEMA ?? "demo_typeser"
assert.match(schema, /^[a-z][a-z0-9_]*$/)
const setup = `SET search_path="${schema}",pg_temp;
SET statement_timeout='15s';
SET client_min_messages=warning;
CREATE FUNCTION pg_temp.actor() RETURNS a_ctx LANGUAGE plpgsql AS $fn$
DECLARE ctx a_ctx;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(1::smallint);
    CALL a_set_user_context(ctx);
    RETURN ctx;
END $fn$;
CREATE FUNCTION pg_temp.save(fields jsonb, params jsonb, document_type text) RETURNS uuid LANGUAGE plpgsql AS $fn$
DECLARE ctx a_ctx:=pg_temp.actor(); res a_result; reply jsonb; wire jsonb; tid text;
BEGIN
    res.failed:=false;
    SELECT id INTO STRICT tid FROM a_type_map WHERE type_name=document_type AND t_typ='t';
    SELECT jsonb_object_agg(field_id,fields->field_name) INTO STRICT wire FROM a_type_field_map
        WHERE owner_id=tid AND fields ? field_name;
    CALL a_call_json_save_obj(ctx,res,tid,wire,reply,in_params=>params);
    IF res.failed OR reply->>'-1' IS NULL THEN RAISE EXCEPTION 'Save failed: %, reply %',res.msg,reply; END IF;
    RETURN (reply->>'-1')::uuid;
END $fn$;
CREATE FUNCTION pg_temp.remove_doc(id uuid) RETURNS text LANGUAGE plpgsql AS $fn$
DECLARE doc rrw_document; peer rrw_peer_document; ctx a_ctx:=pg_temp.actor(); res a_result; gone boolean;
BEGIN
    SELECT * INTO doc FROM rrw_document WHERE ref$=id;
    IF FOUND THEN CALL a_call_delete_obj(ctx,res,doc,gone);
    ELSE
        SELECT * INTO peer FROM rrw_peer_document WHERE ref$=id;
        IF NOT FOUND THEN RETURN 'absent'; END IF;
        CALL a_call_delete_obj(ctx,res,peer,gone);
    END IF;
    IF res.failed OR NOT gone THEN RAISE EXCEPTION 'Delete failed: %',res.msg; END IF;
    RETURN 'deleted';
EXCEPTION WHEN serialization_failure THEN RETURN SQLSTATE;
END $fn$;
CREATE FUNCTION pg_temp.append(id uuid, warehouse text) RETURNS text LANGUAGE plpgsql AS $fn$
DECLARE ctx a_ctx:=pg_temp.actor(); res a_result; movements rrw_stock[];
BEGIN
    res.failed:=false;
    movements:=ARRAY[jsonb_populate_record(NULL::rrw_stock,jsonb_build_object(
        'recorder$',id,'rn$',1,'period$','2026-01-12','active$',true,'is_debit$',true,'warehouse$',warehouse,'quantity$',3))];
    CALL a_call_save_register_set(ctx,res,id,movements,'append');
    RETURN CASE WHEN res.failed THEN res.msg::text ELSE 'appended' END;
END $fn$;
SELECT pg_backend_pid();`

async function until(connection, predicate, description) {
    const until = Date.now() + 7000
    do {
        await connection.sql("SELECT pg_stat_clear_snapshot();")
        if (await connection.sql("SELECT " + predicate + ";") === "t") return
        await delay(20)
    } while (Date.now() < until)
    throw Error(description)
}
const a=session(), b=session(), created=new Set()
let pidA, pidB
const waitForB = () => until(a,`${pidA}=ANY(pg_blocking_pids(${pidB}))`,"Second writer did not wait for the first")
const save = (fields, params=null, table="rrw_document") => `SELECT pg_temp.save('${JSON.stringify(fields)}','${JSON.stringify(params)}','${table}');`
const create = async (fields, table) => {
    const ref = await a.sql(save(fields,null,table))
    assert.match(ref,/^[a-f0-9-]{36}$/)
    created.add(ref)
    return ref
}

function movementState(doc,warehouse) {
    return `SELECT (SELECT count(*) FROM rrw_document WHERE ref$='${doc}'),
        (SELECT count(*) FROM rrw_stock WHERE recorder$='${doc}'),count(*),coalesce(sum(quantity$),0)
        FROM rrw_stock$balance WHERE warehouse$='${warehouse}';`
}

async function firstMovement(isolation) {
    const doc=await create({date$:"2026-01-12",is_deleted$:true})
    const warehouse="race-"+randomUUID(), state=movementState(doc,warehouse)
    assert.equal(await a.sql(`BEGIN; SELECT pg_temp.append('${doc}','${warehouse}');`),"appended")
    assert.equal(await a.sql(state),"1|1|1|3")
    await b.sql("BEGIN ISOLATION LEVEL "+isolation+";")
    assert.equal(await b.sql(state),"1|0|0|0")
    const [status]=await Promise.all([b.sql(`SELECT pg_temp.remove_doc('${doc}');`),
        (async()=>{ await waitForB(); await a.sql("COMMIT;") })()])
    if (isolation==="REPEATABLE READ") {
        assert.equal(status,"40001")
        await b.sql("ROLLBACK; BEGIN;")
        assert.equal(await b.sql(`SELECT pg_temp.remove_doc('${doc}');`),"deleted")
    } else assert.equal(status,"deleted")
    await b.sql("COMMIT;")
    assert.equal(await a.sql(state),"0|0|0|0")
    created.delete(doc)
    console.log("PASS first append vs delete, "+isolation+": document=0 movements=0 balance=0")
}

async function deleteBeforeAppend() {
    const doc=await create({date$:"2026-01-12",is_deleted$:true}), warehouse="race-"+randomUUID()
    assert.equal(await a.sql(`BEGIN; SELECT pg_temp.remove_doc('${doc}');`),"deleted")
    await b.sql("BEGIN;")
    const [reply]=await Promise.all([b.sql(`SELECT pg_temp.append('${doc}','${warehouse}');`),
        (async()=>{ await waitForB(); await a.sql("COMMIT;") })()])
    assert.match(reply,/recorder was deleted/)
    await b.sql("COMMIT;")
    assert.equal(await b.sql(movementState(doc,warehouse)),"0|0|0|0")
    created.delete(doc)
    console.log("PASS delete before first append: stale recorder refused, no movement or balance")
}

async function oppositeYears(reserve) {
    const tables=["rrw_document","rrw_peer_document"]
    assert.equal(await a.sql(`SELECT count(*)=2 AND count(DISTINCT numbering_series_id)=1 AND
        bool_and(numbering_scope='year' AND numbering_series_id LIKE 'n%') FROM a_type_map
        WHERE type_name IN ('rrw_document','rrw_peer_document') AND t_typ='t';`),"t")
    const years=(await a.sql(`SELECT y FROM generate_series(3000,9000) y WHERE NOT EXISTS
        (SELECT FROM a_object_number WHERE left(scope_key,4)=y::text) ORDER BY y LIMIT 2;`)).split("\n").map(Number)
    assert.equal(years.length,2)
    const initial=years.map(y=>y+"-01-07"), final=initial.toReversed()
    const refs=[await create({date$:initial[0],code$:7},tables[0]),await create({date$:initial[1],code$:13},tables[1])]
    const versions=await Promise.all(refs.map((ref,i)=>[a,b][i].sql(`SELECT version$ FROM ${tables[i]} WHERE ref$='${ref}';`)))
    const move=i=>save({ref$:refs[i],version$:Number(versions[i]),date$:initial[i],code$:0},
        {numbering_test_date:final[i],reserve_before_move:reserve,pause_before_move:i===0},tables[i])
    await Promise.all([a.sql("BEGIN;"),b.sql("BEGIN;")])
    await Promise.all([(async()=>{
        assert.equal(await a.sql(move(0)),refs[0])
        await waitForB()
        await a.sql("COMMIT;")
    })(),(async()=>{
        await until(b,`EXISTS(SELECT FROM pg_stat_activity WHERE pid=${pidA} AND wait_event='PgSleep')`,
            "First writer did not reach BeforeWrite")
        assert.equal(await b.sql(move(1)),refs[1])
        await b.sql("COMMIT;")
    })()])
    for (let i=0;i<2;i++) {
        const row=await a.sql(`SELECT date$::date,code$,version$,n.scope_key,n.code_num FROM ${tables[i]} d
            JOIN a_object_number n ON n.object_ref=d.ref$ WHERE ref$='${refs[i]}';`)
        const expectedCode=i===0 ? 14 : 1
        assert.equal(row,[final[i],expectedCode,Number(versions[i])+1,final[i].slice(0,4)+"-01-01",expectedCode].join("|"))
    }
    console.log("PASS opposite BeforeWrite years"+(reserve?" with explicit reservation":" with automatic numbering")+": both committed, numbers 14 and 1")
}

async function addressedUuidUnlock() {
    const key="abcdefab-"+randomUUID().slice(9), form=randomUUID()
    const sessions=(await a.sql(`INSERT INTO a_auth_session(id,owner,site_id,token_hash,expire,version)
        SELECT id,(pg_temp.actor()).real_user_ref,1,sha256(uuid_send(id)),now()+interval '1 hour',0
        FROM (SELECT a_uuid_v7('0002') AS id FROM generate_series(1,2)) ids RETURNING id;`)).split("\n")
    const editSql=`CREATE FUNCTION pg_temp.edit(request text, session_ref uuid, form_id uuid, input_key text)
        RETURNS text LANGUAGE plpgsql AS $fn$
        DECLARE ctx a_ctx:=pg_temp.actor(); res a_result; info jsonb; tid text; target jsonb;
        BEGIN
            ctx.session_id:=session_ref; res.failed:=false;
            SELECT owner_id,jsonb_build_object(field_id,input_key) INTO STRICT tid,target FROM a_type_field_map
                WHERE owner_name='rrw_uuid_key' AND field_name='key$';
            IF request='lock' THEN CALL a_call_lock_data_for_edit(ctx,res,tid,target,NULL,form_id,900,info);
            ELSE CALL a_call_unlock_data_for_edit(ctx,res,tid,target,form_id); END IF;
            RETURN CASE WHEN res.failed THEN res.msg::text ELSE 'ok' END;
        END $fn$;`
    const edit=(i,op)=>[a,b][i].sql(`SELECT pg_temp.edit('${op}','${sessions[i]}','${form}','${key.toUpperCase()}');`)
    const insert=`INSERT INTO rrw_uuid_key(key$,quantity$) VALUES('${key}',42);`
    try {
        await Promise.all([a.sql(editSql),b.sql(editSql)])
        await a.sql(insert)
        assert.equal(await edit(0,"lock"),"ok")
        assert.match(await edit(1,"lock"),/locked for editing/)
        await a.sql(`UPDATE rrw_uuid_key SET quantity$=43 WHERE key$='${key}';`)
        assert.equal(await edit(0,"unlock"),"ok")
        assert.equal(await edit(1,"lock"),"ok")
        await b.sql(`DELETE FROM rrw_uuid_key WHERE key$='${key}';`)
        assert.equal(await edit(1,"unlock"),"ok")
        assert.equal(await a.sql(`SELECT count(*) FROM a_edit_lock WHERE form_id='${form}';`),"0")
        await a.sql(insert)
        assert.equal(await edit(0,"lock"),"ok")
        console.log("PASS addressed UUID unlock after row update and deletion, second session acquired immediately")
    } finally {
        await a.sql(`DELETE FROM rrw_uuid_key WHERE key$='${key}';
            DELETE FROM a_auth_session WHERE id IN ('${sessions[0]}','${sessions[1]}');`)
    }
}

try {
    [pidA,pidB]=await Promise.all([a.sql(setup),b.sql(setup)])
    assert.match(pidA,/^\d+$/)
    assert.match(pidB,/^\d+$/)
    assert.notEqual(pidA,pidB)
    console.log("PostgreSQL backend PIDs",pidA,pidB)
    await firstMovement("READ COMMITTED")
    await firstMovement("REPEATABLE READ")
    await deleteBeforeAppend()
    await oppositeYears(false)
    await oppositeYears(true)
    await addressedUuidUnlock()
} finally {
    try {
        await Promise.allSettled([a.sql("ROLLBACK;"),b.sql("ROLLBACK;")])
        for (const ref of created) await a.sql(`SELECT pg_temp.remove_doc('${ref}');`)
    } finally { a.close(); b.close() }
}
