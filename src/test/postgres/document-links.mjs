import assert from "node:assert/strict"
import {postedDocument} from "./accounting-exchange-conflicts.mjs"
import {snapshot, verifyLedger} from "./accounting-exchange-state.mjs"

export function itemDocument(source) {
    const start = source.indexOf("export class t_doc ")
    const end = source.indexOf("export class trigger ", start)
    assert(start>=0 && end>start)
    return postedDocument(source.slice(0,start)+source.slice(start,end)
        .replace("declare code$:","declare item$: Ref<t_dept>; declare lines$: attr_table_wrapper<t_line>; declare code$:")
        .replace("instanceFields$: () => ({",`instanceFields$: () => ({
            item$: {role: attr_ref, type: t_dept, code$: 1}, lines$: {role: attr_table, type: t_line, code$: 2}, `)
        +source.slice(end))
}

export function linkTypes() {
    return `
import {md_info_register, sys_info_register_periodicity} from "src/platform/metadata/metadata"
export class t_line extends md_memory_object {
    declare item$: Ref<t_dept>
    static spec_$ = {
        staticFieldValues$: () => ({code$: 360, sites$: [app_site.admin$,app_site.site1$]}),
        instanceFields$: () => ({item$: {role: attr_ref, type: t_dept, code$: 1}}),
    }
}
export class t_links extends md_info_register {
    declare recorder$: Ref<t_doc>
    declare rn$: number
    declare period$: Date
    declare active$: boolean
    declare item$: Ref<t_dept>
    static spec_$ = {
        staticFieldValues$: () => ({code$: 361, sites$: [app_site.admin$,app_site.site1$],
            sub_system$: subsystems.core$, periodicity$: sys_info_register_periodicity.recorder_position$}),
        instanceFields$: () => ({
            recorder$: {role: attr_standard, type: t_doc}, rn$: {role: attr_standard,type:sys_integer},
            period$: {role:attr_standard,type:sys_timestamp}, active$: {role:attr_standard,type:sys_bool},
            item$: {role:attr_ref,type:t_dept,code$:1,info_register_kind$:sys_info_register_field_kind.dimension$},
        }),
    }
}`
}

export function eventSource(name, kind, context, body) {
    return `--<<MD
-- Trigger type: ${kind}
DROP PROCEDURE IF EXISTS event_${name} CASCADE;
CREATE PROCEDURE event_${name}(
    IN ctx a_ctx,
    INOUT result a_result,
    ${context === "a_delete_ctx" ? "IN" : "INOUT"} write_ctx ${context}${context==="a_before_write_ctx" ? ",\n    INOUT object_row anyelement" :
        context==="a_on_write_ctx" || context==="a_document_post_ctx" ? ",\n    IN object_row anyelement" :
        context==="a_register_before_write_ctx" ? ",\n    IN old_rows anyarray,\n    INOUT new_rows anyarray" :
        context==="a_register_on_write_ctx" ? ",\n    IN old_rows anyarray,\n    IN stored_rows anyarray,\n    INOUT memory_rows anyarray" : ""}
) AS
--MD>>
$body$
${body}
$body$ LANGUAGE plpgsql;
`
}

// The same builder is used by the version-checked backfill and the live handler.
export function linkBuilder() {
    return `CREATE OR REPLACE FUNCTION lab_links(d t_doc) RETURNS t_links[] LANGUAGE plpgsql STABLE AS $links$
DECLARE links t_links[]:='{}'; link t_links; item uuid;
BEGIN
    link.recorder$:=d.ref$; link.rn$:=0; link.period$:=d.date$; link.active$:=true;
    FOR item IN SELECT k FROM (SELECT d.item$::uuid AS k UNION SELECT l.item$::uuid FROM unnest(d.lines$) l) s
        WHERE k>'00000000-0000-0000-0000-00000000ffff'::uuid ORDER BY k LOOP
        link.rn$:=link.rn$+1;
        link.item$:=item;
        links:=array_append(links,link);
    END LOOP;
    RETURN links;
END $links$;
REVOKE ALL ON FUNCTION lab_links(t_doc) FROM PUBLIC, r1_runtime;
CREATE OR REPLACE PROCEDURE lab_rebuild_links(ctx a_ctx, INOUT res a_result, id uuid, expected bigint)
LANGUAGE plpgsql AS $backfill$
DECLARE d t_doc; links t_links[];
BEGIN
    SELECT * INTO STRICT d FROM t_doc WHERE ref$=id FOR UPDATE;
    IF d.version$ IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Stale document during backfill'; END IF;
    links:=lab_links(d);
    CALL a_call_save_register_set(ctx,res,id,links,'replace');
    IF res.failed THEN RETURN; END IF;
END $backfill$;
REVOKE ALL ON PROCEDURE lab_rebuild_links(a_ctx,a_result,uuid,bigint) FROM PUBLIC,r1_runtime;`
}

export function linkHandlers(add) {
    add("local_links","on_write",["t_doc"],eventSource("local_links","on_write","a_on_write_ctx",`
DECLARE d t_doc; links t_links[];
BEGIN
    d := object_row;
    links:=lab_links(d);
    CALL a_call_save_register_set(ctx,result,write_ctx.ref,links,'replace',NULL,write_ctx.load_mode);
    IF result.failed THEN RETURN; END IF;
    IF current_setting('r1.test_reject',true)='local_links' THEN
        CALL a_log_error(result.msg,result.failed,'Local links refused');
    END IF;
END;`))
    add("remove_links","before_delete",["t_doc"],eventSource("remove_links","before_delete","a_delete_ctx",`
DECLARE links t_links[]:='{}';
BEGIN
    IF write_ctx.load_mode THEN
        CALL a_call_save_register_set(ctx,result,write_ctx.ref,links,'replace',NULL,true);
        IF result.failed THEN RETURN; END IF;
    END IF;
END;`))
    add("link_event","on_write",["t_links"],eventSource("link_event","on_write","a_register_on_write_ctx",`
BEGIN
    INSERT INTO ax_exchange_events(event,detail) VALUES('links',to_jsonb(write_ctx));
    IF current_setting('r1.test_reject',true)='link_event' THEN
        CALL a_log_error(result.msg,result.failed,'Link set refused');
    END IF;
END;`))
}

export function checkLocalLinks(a,b,c,ab,ba,api) {
    const {sqlHelpers,confirm,items,unchanged,pending} = api
    const read = peer => JSON.parse(peer.sql(`SELECT coalesce(jsonb_agg(jsonb_build_array(d.code$,l.rn$,i.code$,l.period$,l.active$)
        ORDER BY d.code$,l.rn$),'[]') FROM t_links l JOIN t_doc d ON d.ref$=l.recorder$ JOIN t_dept i ON i.ref$=l.item$;`))
    const write = (code,mode,month) => a.sql(sqlHelpers+`DO $save$
    DECLARE d t_doc; l t_line; ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result;
    BEGIN
        SELECT * INTO d FROM t_doc WHERE code$='${code}';
        IF NOT FOUND THEN d.code$:='${code}'; d.version$:=0; d.is_deleted$:=false; d.posted$:=false; END IF;
        d.date$:=make_timestamp(2025,${month},10,12,0,0);
        SELECT ref$ INTO STRICT d.item$ FROM t_dept WHERE code$='D';
        l.item$:=d.item$; d.lines$:=ARRAY[l,l];
        SELECT ref$ INTO STRICT l.item$ FROM t_dept WHERE code$='D2';
        d.lines$:=array_append(d.lines$,l);
        CALL a_call_save_obj(ctx,res,d,'{"amount":14}',in_document_write_mode=>'${mode}');
        IF res.failed THEN RAISE EXCEPTION 'Local document %',res.msg; END IF;
    END $save$;`)
    const phases = peer => peer.sql("SELECT count(*) FROM ax_exchange_events WHERE event IN ('posting','undo_posting');")
    const earlier = phases(b)
    const deliver = (types,ref,fail) => {
        const packet = ab.issue({filter:types.map(type=>[{type,keys:[type==="t_doc"?{ref}:{recorder_type:"t_doc",recorder:ref}]}])})
        assert.deepEqual(items(packet).map(i=>i.type), types)
        if (fail) {
            const saved = read(b)
            unchanged(b,fail,()=>ab.deliver(packet,null,fail),/refused|rejected/)
            assert.deepEqual(read(b),saved)
        }
        const applied = ab.deliver(packet)
        assert.equal(applied.applied+applied.deleted,types.length)
        assert.throws(()=>ab.deliver(packet),/exchange_old_number/)
        assert.equal(phases(b),earlier)
        confirm(ba,types.length)
    }
    const refFor = code => a.sql(`SELECT ref$ FROM t_doc WHERE code$='${code}';`)
    const sets = ["t_reg","t_simple"]
    write("DOC-A","save",1)
    const ref = refFor("DOC-A")
    assert.equal(read(a).length,2)
    deliver(["t_doc"],ref,"local_links")
    assert.deepEqual(read(b),read(a))
    write("DOC-A","post",2)
    deliver(["t_doc"],ref)
    assert.deepEqual(read(b),read(a))
    deliver(sets,ref,"records_on_write")
    write("DOC-B","post",3)
    const second = refFor("DOC-B")
    deliver(sets,second)
    assert.equal(read(b).length,2)
    deliver(["t_doc"],second,"link_event")
    assert.deepEqual(read(b),read(a))
    write("DOC-A","undo",4)
    deliver(sets,ref)
    deliver(["t_doc"],ref)
    assert.deepEqual(read(b),read(a))
    assert.equal(read(b).length,4)
    checkSearch(a,sqlHelpers)
    const local = snapshot(a,"local-links"), remote = snapshot(b,"received-links")
    for (const type of ["t_doc",...sets]) {
        assert.equal(pending(remote,"A",type).length,0)
        assert.equal(pending(local,"B",type).length,0)
        assert(pending(local,"C",type).length>0)
        assert(pending(remote,"C",type).length>0)
    }
    for (const peer of [a,b,c]) {
        assert.equal(peer.sql("SELECT count(*) FROM a_exchange_plan_content WHERE target_table_name='t_links';"),"0")
        assert.equal(peer.sql("SELECT to_regclass('t_links$chngr') IS NULL;"),"t")
    }
    verifyLedger(a,local)
    verifyLedger(b,remote)
    a.sql(sqlHelpers+`SELECT pg_temp.delete_obj('t_doc','${second}');`)
    deliver(["t_doc"],second,"link_event")
    assert.equal(b.sql("SELECT count(*) FROM t_reg WHERE amount$=14;"),"1")
    deliver(sets,second)
    assert.equal(b.sql("SELECT count(*) FROM t_reg WHERE amount$=14;"),"0")
    assert.deepEqual(read(b),read(a))
    assert.equal(read(b).length,2)
    assert.equal(b.sql("SELECT count(*) FROM t_links l LEFT JOIN t_doc d ON d.ref$=l.recorder$ WHERE d.ref$ IS NULL;"),"0")
    console.log("Verified local links, document-first and sets-first, replay, undo, separate deletion and three-peer queues")
}

// This transaction also simulates a document that predates the item index.
function checkSearch(a,helpers) {
    assert.equal(a.sql(helpers+`
BEGIN;
SET LOCAL plpgsql.check_asserts=on;
CREATE POLICY hide_one ON t_doc AS RESTRICTIVE FOR SELECT TO r1_runtime
    USING (code$ IS DISTINCT FROM current_setting('r1.test_hidden_code',true));
DO $test$
DECLARE
    d t_doc; ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result;
    empty_set t_links[]:='{}'; observed jsonb; query text; n int; page jsonb; event_count int; prior_version bigint;
BEGIN
    SELECT * INTO STRICT d FROM t_doc WHERE code$='DOC-A';
    prior_version:=d.version$;
    CALL a_call_save_register_set(ctx,res,d.ref$,empty_set,'replace');
    ASSERT NOT res.failed AND NOT EXISTS(SELECT FROM t_links WHERE recorder$=d.ref$);
    BEGIN
        CALL lab_rebuild_links(ctx,res,d.ref$,prior_version-1);
        RAISE EXCEPTION 'Missing version check';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM<>'Stale document during backfill' THEN RAISE; END IF;
    END;
    ASSERT NOT EXISTS(SELECT FROM t_links WHERE recorder$=d.ref$);
    CALL lab_rebuild_links(ctx,res,d.ref$,prior_version);
    ASSERT NOT res.failed AND (SELECT count(*) FROM t_links WHERE recorder$=d.ref$)=2;
    ASSERT (SELECT version$ FROM t_doc WHERE ref$=d.ref$)=prior_version;
    query:='WITH visible AS (SELECT d.code$,d.date$,d.ref$ FROM t_links l JOIN t_doc d ON l.recorder$=d.ref$
                WHERE l.item$=$1 AND NOT d.is_deleted$)
            SELECT (SELECT count(*)::int FROM visible),jsonb_agg(code$) FROM
                (SELECT code$ FROM visible ORDER BY date$ DESC,ref$ DESC LIMIT 1) p';
    SELECT row_count,rows INTO n,page FROM a_execute_rls_list_query(query,d.item$,current_schema());
    ASSERT n=2 AND page='["DOC-A"]'::jsonb, format('Expected both documents (%s, %s)',n,page);
    PERFORM set_config('r1.test_hidden_code','DOC-A',true);
    SELECT row_count,rows INTO n,page FROM a_execute_rls_list_query(query,d.item$,current_schema());
    ASSERT n=1 AND page='["DOC-B"]'::jsonb, format('Expected only B (%s, %s)',n,page);
    PERFORM set_config('r1.test_hidden_code','',true);
    d.lines$:='{}'; d.date$:='2025-04-11 12:13:14.321';
    CALL a_call_save_obj(ctx,res,d,in_document_write_mode=>'save');
    ASSERT NOT res.failed AND (SELECT count(*)=1 AND bool_and(period$=d.date$ AND item$=d.item$) FROM t_links WHERE recorder$=d.ref$);
    d.posted$:=true;
    SELECT count(*) INTO event_count FROM ax_exchange_events WHERE event IN ('posting','undo_posting');
    FOR i IN 1..2 LOOP
        CALL a_call_save_obj(ctx,res,d,in_load_mode=>true);
        ASSERT NOT res.failed AND d.posted$;
        SELECT jsonb_agg(to_jsonb(l)) INTO page FROM t_links l WHERE recorder$=d.ref$;
        ASSERT jsonb_array_length(page)=1;
        IF i=1 THEN observed:=page; ELSE ASSERT observed=page; END IF;
    END LOOP;
    ASSERT event_count=(SELECT count(*) FROM ax_exchange_events WHERE event IN ('posting','undo_posting'));
    d.item$:=a_accounting_empty_uuid(pg_temp.tid('t_dept'));
    CALL a_call_save_obj(ctx,res,d,in_load_mode=>true);
    ASSERT NOT res.failed AND NOT EXISTS(SELECT FROM t_links WHERE recorder$=d.ref$);
    ASSERT pg_temp.delete_obj('t_doc',d.ref$,true);
    SELECT count(*) INTO event_count FROM ax_exchange_events;
    ASSERT NOT pg_temp.delete_obj('t_doc',d.ref$,true);
    ASSERT event_count=(SELECT count(*) FROM ax_exchange_events);
    ASSERT NOT EXISTS(SELECT FROM t_links l LEFT JOIN t_doc d0 ON d0.ref$=l.recorder$ WHERE d0.ref$ IS NULL);
END $test$;
ROLLBACK;
SELECT 'passed';`),"passed")
    console.log("PASS versioned backfill, RLS before count/limit, period change, last item removal, repeated trusted load and orphan check")
}
