import assert from "node:assert/strict"
import {setTimeout as delay} from "node:timers/promises"
import {snapshotSql} from "./accounting-exchange-state.mjs"
import {accountingPublication} from "./accounting-model.mjs"
import {eventSource, itemDocument, linkHandlers} from "./document-links.mjs"

export function mixedDocument(source, extra) {
    return itemDocument(source)
        .replace("export class t_doc extends md_document {",`export class t_doc extends md_document {
    static posting_registers_$ = () => [t_accum, t_sales, t_facts, t_reg, ${extra.join(",")}] as const
    declare amount$: number
    declare alternate$: boolean
    declare note$: string`)
        .replace('description$: "Doc"', 'description$: "Doc", register_records_deletion$: "AutoDeleteOff", register_records_writing_on_post$: "WriteSelected"')
        .replace("item$: {role: attr_ref, type: t_dept, code$: 1}, lines$:",`amount$: {role:attr_scalar,type:t_amt,code$:3},
            alternate$: {role:attr_scalar,type:sys_bool,code$:4}, note$: {role:attr_scalar,type:sys_string100,code$:5},
            item$: {role: attr_ref, type: t_dept, code$: 1}, lines$:`)
}

export function mixedTypes(extra) {
    return 'import {md_turnover_register} from "src/platform/metadata/metadata"\n'+
        ["t_sales","t_facts",...extra].map((name,i)=>`
export class ${name} extends ${i?"md_info_register":"md_turnover_register"} {
    declare recorder$: Ref<t_doc>
    declare rn$: number
    declare period$: Date
    declare active$: boolean
    declare dept$: Ref<t_dept>
    declare amount$: number
    static spec_$ = {
        staticFieldValues$: () => ({code$: ${400+i}, sites$: [app_site.admin$,app_site.site1$],
            sub_system$:subsystems.core$, ${i?"periodicity$:sys_info_register_periodicity.recorder_position$,":""}}),
        instanceFields$: () => ({
            recorder$: {role:attr_standard,type:t_doc}, rn$: {role:attr_standard,type:sys_integer},
            period$: {role:attr_standard,type:sys_timestamp}, active$: {role:attr_standard,type:sys_bool},
            dept$: {role:attr_ref,type:t_dept,code$:1,info_register_kind$:sys_info_register_field_kind.dimension$},
            amount$: {role:attr_scalar,type:t_amt,code$:2,info_register_kind$:sys_info_register_field_kind.resource$},
        }),
    }
}`).join("\n")
}

export function mixedHandlers(add,extra) {
    linkHandlers(add)
    const registers = ["t_accum","t_sales","t_facts","t_reg",...extra]
    add("sales_before","before_write",["t_sales"],eventSource("sales_before","before_write","a_register_before_write_ctx",`
BEGIN
    ASSERT jsonb_typeof(write_ctx.write_state)='object';
    IF write_ctx.write_state->>'step' IN ('prepared','saved') THEN
        write_ctx.write_state:=jsonb_build_object('step','before','recorder',write_ctx.recorder,
            'count',coalesce((write_ctx.write_state->>'count')::int,0)+1);
        write_ctx.recorder:=NULL;
        write_ctx.params:='{"untrusted":true}';
    ELSE
        ASSERT write_ctx.write_state='{}';
    END IF;
END;`))
    add("sales_after","on_write",["t_sales"],eventSource("sales_after","on_write","a_register_on_write_ctx",`
BEGIN
    IF write_ctx.write_state->>'step'='before' THEN
        ASSERT write_ctx.recorder IS NOT NULL AND (write_ctx.write_state->>'recorder')::uuid=write_ctx.recorder;
        ASSERT write_ctx.params IS DISTINCT FROM '{"untrusted":true}'::jsonb;
        write_ctx.write_state:=write_ctx.write_state || '{"step":"saved"}';
        IF cardinality(stored_rows)>0 THEN
            memory_rows[1]:=jsonb_populate_record(stored_rows[1],'{"amount$":919}');
        END IF;
    ELSE
        ASSERT write_ctx.write_state='{}';
    END IF;
END;`))
    add("prepare_action","before_write",["t_doc"],eventSource("prepare_action","before_write","a_before_write_ctx",`
BEGIN
    ASSERT write_ctx.write_state = '{}'::jsonb;
    IF current_setting('r1.test_matrix',true)='life' THEN
        DECLARE s t_sales; i integer:=a_document_set_index(write_ctx,'t_sales'); item a_document_set:=write_ctx.sets[i];
        BEGIN
            ASSERT item.write_state='{}' AND NOT item.modified AND NOT item.selected;
            item.write_state:='{"step":"prepared"}';
            write_ctx.sets[i]:=item;
            s.recorder$:=write_ctx.ref; s.rn$:=1; s.active$:=true; s.period$:=object_row.date$;
            s.dept$:=object_row.item$; s.amount$:=object_row.amount$;
            CALL a_document_set_records(write_ctx,ARRAY[s],true,true);
        END;
    END IF;
    write_ctx.write_state := jsonb_build_object('initial_ref',write_ctx.ref);
    -- The next handler can see the command and private state, never a forged ref.
    IF coalesce(current_setting('r1.test_action',true),'')<>'' THEN
        write_ctx.document_mode:=nullif(current_setting('r1.test_action'),'null');
    END IF;
    write_ctx.ref := NULL;
    IF NOT write_ctx.load_mode AND current_setting('r1.test_mark',true)='yes' THEN
        object_row := jsonb_populate_record(object_row,'{"is_deleted$":true}'::jsonb);
    END IF;
END;`))
    add("enforce_action","before_write",["t_doc"],eventSource("enforce_action","before_write","a_before_write_ctx",`
DECLARE d t_doc; prior t_doc; action text:=write_ctx.document_mode; keys jsonb; stock_id text;
BEGIN
    ASSERT write_ctx.ref IS NOT NULL AND write_ctx.write_state->>'initial_ref'=write_ctx.ref::text;
    IF NOT a_reference_admin(ctx) THEN CALL a_log_error(result.msg,result.failed,'Denied document'); RETURN; END IF;
    IF write_ctx.load_mode THEN RETURN; END IF;
    d := object_row;
    IF write_ctx.operation='update' THEN
        SELECT p.* INTO STRICT prior FROM t_doc p WHERE p.ref$=write_ctx.ref;
    END IF;
    write_ctx.write_state:=write_ctx.write_state || jsonb_build_object('posted$',prior.posted$,'alternate$',prior.alternate$);
    IF current_setting('r1.test_late',true)='yes' THEN write_ctx.document_mode:='post'; END IF;
    IF write_ctx.is_last IS NOT TRUE THEN
        CALL a_log_error(result.msg,result.failed,'Expected final permission and lock check'); RETURN;
    END IF;
    IF current_setting('r1.test_deny',true) IN ('document',action)
       OR d.date$<'2025-01-01' OR prior.date$<'2025-01-01' THEN
        CALL a_log_error(result.msg,result.failed,'Denied action '||action); RETURN;
    END IF;
    IF action='save' AND prior.posted$ AND (d.item$,d.lines$,d.amount$,d.date$,d.alternate$)
        IS DISTINCT FROM (prior.item$,prior.lines$,prior.amount$,prior.date$,prior.alternate$) THEN
        CALL a_log_error(result.msg,result.failed,'Repost after changing movements'); RETURN;
    END IF;
    IF action IN ('post','undo') THEN
        SELECT id INTO STRICT stock_id FROM a_type_map WHERE type_name='t_accum' AND t_typ='t';
        SELECT jsonb_agg(jsonb_build_object('1',k) ORDER BY k) INTO keys
            FROM (SELECT prior.item$ AS k UNION SELECT d.item$) s WHERE k IS NOT NULL;
        CALL a_call_data_lock(ctx,result,jsonb_build_array(jsonb_build_object('type_id',stock_id,'mode','exclusive','rows',keys)));
        IF result.failed THEN RETURN; END IF;
    END IF;
END;`))
    // A separate subscriber is used only to inject a conflict with a legitimate nested write.
    add("nested_version","on_write",["t_doc"],eventSource("nested_version","on_write","a_on_write_ctx",`
DECLARE d t_doc;
BEGIN
    ASSERT write_ctx.write_state->>'initial_ref'=write_ctx.ref::text;
    IF write_ctx.document_mode='undo' THEN ASSERT write_ctx.write_state->>'undo'='true'; END IF;
    IF current_setting('r1.test_matrix',true)='life' THEN
        ASSERT (write_ctx.sets[1]).selected;
        IF write_ctx.document_mode='undo' THEN
            ASSERT (write_ctx.sets[1]).records='[]' AND NOT (write_ctx.sets[1]).modified;
            ASSERT (write_ctx.sets[1]).write_state->>'step'=(CASE WHEN
                (SELECT rules->>'deletion'='AutoDeleteOff' FROM a_accounting_document_binding WHERE type_id=write_ctx.type_id)
                THEN 'prepared' ELSE 'saved' END);
        ELSE
            ASSERT (write_ctx.sets[1]).write_state->>'step'='prepared' AND (write_ctx.sets[1]).modified;
        END IF;
    END IF;
    write_ctx.write_state:=write_ctx.write_state || jsonb_build_object('saved_mode',write_ctx.document_mode);
    IF write_ctx.document_mode='post' AND current_setting('r1.test_nested',true)='yes' THEN
        d := object_row;
        d.note$:='nested';
        CALL a_call_save_obj(ctx,result,d,in_document_write_mode=>'save');
        IF result.failed THEN RETURN; END IF;
    END IF;
END;`))
    add("sales_post","posting",["t_doc"],eventSource("sales_post","posting","a_document_post_ctx",`
DECLARE d t_doc; prior t_doc; stock t_accum; sale t_sales; fact t_facts; ledger t_reg;
    stocks t_accum[]:='{}'; sales t_sales[]; facts t_facts[]:='{}'; flags text:=current_setting('r1.test_matrix',true);
    full_replace boolean:=current_setting('r1.test_full',true)='yes'; balance numeric;
BEGIN
    d := object_row;
    ASSERT NOT to_jsonb(write_ctx) ? 'old_data_rel';
    ASSERT write_ctx.write_state->>'saved_mode'='post';
    ASSERT write_ctx.write_state ? 'posted$';
    prior:=jsonb_populate_record(NULL::t_doc,write_ctx.write_state);
    IF NOT EXISTS(SELECT FROM t_doc WHERE ref$=d.ref$ AND version$=d.version$) THEN
        CALL a_log_error(result.msg,result.failed,'Stale document before Posting'); RETURN;
    END IF;
    INSERT INTO ax_exchange_events(event,detail) VALUES ('posting',to_jsonb(d));
    sale.recorder$:=d.ref$; sale.rn$:=1; sale.active$:=true; sale.period$:=d.date$;
    sale.dept$:=d.item$; sale.amount$:=d.amount$;
    IF flags LIKE 'bench%' THEN
        sales:=ARRAY(SELECT jsonb_populate_record(sale,jsonb_build_object('rn$',i))
            FROM generate_series(1,substr(flags,6)::integer) i);
        CALL a_document_set_records(write_ctx,sales,true,true);
        RETURN;
    END IF;
    IF flags<>'' THEN
        IF flags='life' THEN
            DECLARE erased boolean:=(SELECT b.rules->>'deletion'='AutoDelete'
                    FROM a_accounting_document_binding b WHERE b.type_id=write_ctx.type_id);
            BEGIN
                ASSERT (write_ctx.sets[1]).selected AND (write_ctx.sets[1]).modified<>erased;
                ASSERT (write_ctx.sets[1]).write_state->>'step'=(CASE WHEN erased THEN 'saved' ELSE 'prepared' END);
                ASSERT ((write_ctx.sets[1]).records='[]')=erased;
                CALL a_document_set_records(write_ctx,ARRAY[sale],true,true);
                CALL a_write_document_sets(ctx,result,write_ctx);
                IF result.failed THEN RETURN; END IF;
                ASSERT (write_ctx.sets[1]).write_state->>'step'='saved';
                ASSERT ((write_ctx.sets[1]).write_state->>'count')::integer=1+erased::integer;
                ASSERT ((write_ctx.sets[1]).records->0->>'2')::numeric=919;
                ASSERT (SELECT amount$ FROM t_sales WHERE recorder$=write_ctx.ref)=d.amount$;
                RETURN;
            END;
        END IF;
        -- Deliberately overwrite both the previous records and flags before the first flush.
        CALL a_document_set_records(write_ctx,ARRAY[]::t_sales[],true,true);
        CALL a_document_set_records(write_ctx,ARRAY[sale],left(flags,1)='1',right(flags,1)='1');
        IF flags='twice' THEN
            CALL a_document_set_records(write_ctx,ARRAY[sale],true,true);
            CALL a_write_document_sets(ctx,result,write_ctx);
            IF result.failed THEN RETURN; END IF;
            CALL a_document_set_records(write_ctx,ARRAY[]::t_sales[],true,true);
            CALL a_write_document_sets(ctx,result,write_ctx);
            IF result.failed THEN RETURN; END IF;
        ELSIF flags IN ('direct','direct-off','collect') THEN
            CALL a_document_set_records(write_ctx,ARRAY[sale],flags<>'direct-off',true);
            IF flags='collect' THEN
                CALL a_write_document_sets(ctx,result,write_ctx);
            ELSE
                CALL a_write_document_set(ctx,result,write_ctx,'t_sales');
            END IF;
            IF result.failed THEN RETURN; END IF;
            ASSERT NOT (write_ctx.sets[1]).modified;
            ASSERT (write_ctx.sets[1]).selected = (flags='direct' OR flags='collect' AND
                (SELECT b.rules->>'writing'='WriteModified' FROM a_accounting_document_binding b WHERE b.type_id=write_ctx.type_id));
        ELSIF flags='bad-target' THEN CALL a_write_document_set(ctx,result,write_ctx,'t_links');
        ELSIF flags='null-target' THEN CALL a_write_document_set(ctx,result,write_ctx,NULL);
        ELSIF flags='bad' THEN CALL a_document_set_records(write_ctx,ARRAY[]::t_links[],true,true);
        ELSIF flags='null' THEN CALL a_document_set_records(write_ctx,NULL::t_sales[],true,true);
        ELSIF flags='multi' THEN CALL a_document_set_records(write_ctx,ARRAY[[sale]],true,true);
        END IF;
        RETURN;
    END IF;
    IF d.alternate$ THEN
        fact:=jsonb_populate_record(NULL::t_facts,to_jsonb(sale));
        facts:=ARRAY[fact];
    ELSE
        stock:=jsonb_populate_record(NULL::t_accum,to_jsonb(sale));
        stock.is_debit$:=false;
        stocks:=ARRAY[stock];
    END IF;
    -- The previous operation completely determines the two optional sets in this model.
    IF NOT d.alternate$ OR prior.posted$ AND NOT prior.alternate$ OR full_replace THEN
        CALL a_document_set_records(write_ctx,stocks,true,true);
    END IF;
    IF d.alternate$ OR prior.posted$ AND prior.alternate$ OR full_replace THEN
        CALL a_document_set_records(write_ctx,facts,true,true);
    END IF;
    CALL a_document_set_records(write_ctx,ARRAY[sale],true,true);
    SELECT ref$ INTO STRICT ledger.account_dr$ FROM t_coa WHERE code$='41.08.1';
    SELECT ref$ INTO STRICT ledger.account_cr$ FROM t_coa WHERE code$='80';
    ledger.dept_bal$:=d.item$; ledger.period$:=d.date$; ledger.period_adjustment$:=5;
    ledger.active$:=true; ledger.amount$:=d.amount$; ledger.tag_dr$:='post'; ledger.tag_cr$:='sale';
    CALL a_document_set_records(write_ctx,ARRAY[ledger],true,true);
    ${extra.map((reg,i)=>`IF full_replace OR ${i}<7 AND (NOT d.alternate$ OR prior.posted$ AND NOT prior.alternate$) THEN
        CALL a_document_set_records(write_ctx,CASE WHEN ${i}<7 AND NOT d.alternate$ THEN
            ARRAY[jsonb_populate_record(NULL::${reg},to_jsonb(sale))] ELSE ARRAY[]::${reg}[] END,true,true);
    END IF;`).join("\n    ")}
    CALL a_write_document_sets(ctx,result,write_ctx);
    IF result.failed THEN RETURN; END IF;
    SELECT sum(CASE WHEN is_debit$ THEN amount$ ELSE -amount$ END) INTO balance
    FROM t_accum WHERE active$ AND dept$=d.item$ AND (period$,recorder$::uuid)<=(d.date$,d.ref$::uuid);
    IF balance<0 OR EXISTS(SELECT FROM t_accum$balance WHERE dept$=d.item$ AND amount$<0) THEN
        CALL a_log_error(result.msg,result.failed,'Insufficient stock'); RETURN;
    END IF;
END;`))
    add("sales_undo","undo_posting",["t_doc"],eventSource("sales_undo","undo_posting","a_document_post_ctx",`
DECLARE flags text:=current_setting('r1.test_matrix',true);
BEGIN
    ASSERT write_ctx.write_state->>'initial_ref'=write_ctx.ref::text;
    ASSERT write_ctx.write_state ? 'posted$';
    write_ctx.write_state:=write_ctx.write_state || '{"undo":true}'::jsonb;
    ASSERT write_ctx.operation='undo' AND write_ctx.sets IS NOT NULL;
    INSERT INTO ax_exchange_events(event,detail) VALUES ('undo_posting',to_jsonb(write_ctx));
    IF flags<>'' THEN
        IF flags='life' THEN
            ASSERT (write_ctx.sets[1]).modified AND jsonb_array_length((write_ctx.sets[1]).records)=1;
        END IF;
        IF flags LIKE 'undo-%' THEN
            CALL a_document_set_records(write_ctx,ARRAY[]::t_sales[],true,true);
        END IF;
        RETURN;
    END IF;
    ${registers.map(reg=>`CALL a_document_set_records(write_ctx,ARRAY[]::${reg}[],true,true);`).join("\n    ")}
END;`))
    add("sales_undo_flush","undo_posting",["t_doc"],eventSource("sales_undo_flush","undo_posting","a_document_post_ctx",`
DECLARE flags text:=current_setting('r1.test_matrix',true);
BEGIN
    ASSERT write_ctx.write_state->>'undo'='true';
    IF flags<>'' AND flags NOT IN ('undo-explicit','undo-staged') THEN RETURN; END IF;
    ASSERT cardinality(write_ctx.sets)>0;
    ASSERT NOT EXISTS (SELECT FROM unnest(write_ctx.sets) s
        WHERE NOT s.selected OR NOT s.modified OR s.records <> '[]'::jsonb);
    IF flags='undo-staged' THEN RETURN; END IF;
    CALL a_write_document_sets(ctx,result,write_ctx);
    IF result.failed THEN RETURN; END IF;
    ASSERT NOT EXISTS (SELECT FROM unnest(write_ctx.sets) s JOIN a_accounting_document_binding b ON b.type_id=write_ctx.type_id
        WHERE s.selected IS DISTINCT FROM (b.rules->>'writing'='WriteModified') OR s.modified);
    IF current_setting('r1.test_reject',true)='after_undo' THEN
        CALL a_log_error(result.msg,result.failed,'Reject after manual undo');
    END IF;
END;`))
    add("last_set","on_write",["t_reg"],eventSource("last_set","on_write","a_register_on_write_ctx",`
BEGIN
    IF current_setting('r1.test_reject',true)='ledger' THEN
        CALL a_log_error(result.msg,result.failed,'Last set refused');
    END IF;
END;`))
}

function helpers(shared) {
    return shared+`
CREATE FUNCTION pg_temp.expense(code text, amount numeric, alternate boolean DEFAULT false, mode text DEFAULT 'post',
    expected bigint DEFAULT NULL, item text DEFAULT 'D', marked boolean DEFAULT false, note text DEFAULT '')
RETURNS text LANGUAGE plpgsql AS $expense$
DECLARE d t_doc; ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result;
BEGIN
    SELECT * INTO d FROM t_doc WHERE code$=code;
    IF NOT FOUND THEN
        d.version$:=0; d.posted$:=false; d.date$:='2025-03-31 23:59:59.321'; d.code$:=code; d.lines$:='{}';
    END IF;
    IF expected IS NOT NULL THEN d.version$:=expected; END IF;
    d.is_deleted$:=marked; d.amount$:=amount; d.alternate$:=alternate; d.note$:=note;
    SELECT ref$ INTO STRICT d.item$ FROM t_dept WHERE code$=item;
    CALL a_call_save_obj(ctx,res,d,in_load_mode=>current_setting('r1.test_load',true) IS NOT DISTINCT FROM 'yes',
        in_document_write_mode=>mode);
    IF res.failed THEN RETURN res.msg::text; END IF;
    RETURN 'ok';
END $expense$;`
}

export async function checkMixed(a,shared,extra,benchmark) {
    const setup = helpers(shared)
    if (benchmark) return console.log(a.sql(setup+'\n'+benchmark))
    const save = (args,settings="")=>a.sql(setup+settings+"SELECT pg_temp.expense("+args+");")
    const stock = ()=>Number(a.sql("SELECT amount$ FROM t_accum$balance WHERE dept$=(SELECT ref$ FROM t_dept WHERE code$='D');"))
    const trace = ()=>Number(a.sql("SELECT max(seq) FROM ax_exchange_events;"))
    const sets = since=>a.sql(`SELECT string_agg(m.type_name,',' ORDER BY e.seq)
        FROM ax_exchange_events e JOIN a_type_map m ON m.id=e.detail->>'type_id'
        WHERE e.seq>${since} AND e.event='records_on_write';`)
    a.sql(shared+`DO $initial$
    DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; m t_accum; rows t_accum[];
    BEGIN
        SELECT ref$ INTO STRICT m.recorder$ FROM t_doc WHERE code$='DOC-1';
        SELECT ref$ INTO STRICT m.dept$ FROM t_dept WHERE code$='D';
        m.period$:='2025-03-01'; m.active$:=true; m.rn$:=1; m.amount$:=10; m.is_debit$:=true;
        rows:=ARRAY[m];
        CALL a_call_save_register_set(ctx,res,m.recorder$,rows,'replace');
        IF res.failed THEN RAISE EXCEPTION 'Initial stock: %',res.msg; END IF;
    END $initial$;`)
    assert.equal(stock(),10)
    if (extra.length) return measure(a,setup,extra)
    let since=trace()
    assert.equal(save("'SALE',7"),"ok")
    assert.equal(sets(since),"t_accum,t_sales,t_reg")
    assert.equal(stock(),3)
    since=trace()
    assert.equal(save("'SALE',5,true"),"ok")
    assert.equal(sets(since),"t_accum,t_sales,t_facts,t_reg")
    assert.equal(stock(),10)
    console.log("PASS ordered mixed movements, obsolete stock removed")
    await verifySales(a,setup,save,stock,sets,trace)
}

async function verifySales(a,setup,save,stock,sets,trace) {
    const rows = code=>a.sql(`SELECT jsonb_build_array(d.posted$, d.date$, ${["t_accum","t_sales","t_facts","t_reg","t_links"]
        .map(t=>`(SELECT jsonb_agg(to_jsonb(m)-'recorder$') FROM ${t} m WHERE m.recorder$=d.ref$)`).join(",")})
        FROM t_doc d WHERE code$='${code}';`)
    const snapshot = ()=>a.sql(snapshotSql+`SELECT jsonb_build_array(${["t_accum","t_accum$balance","t_sales","t_facts","t_links"]
        .map(t=>`(SELECT jsonb_agg(to_jsonb(m) ORDER BY to_jsonb(m)) FROM ${t} m)`).join(",")});`)
    function refuse(action,pattern) {
        const before=snapshot()
        assert.match(action(),pattern)
        assert.equal(snapshot(),before)
    }
    const initial=JSON.parse(rows("SALE"))
    assert.deepEqual(initial.map((value,i)=>i<2?value:value?.length??0),[true,"2025-03-31T23:59:59.321",0,1,1,1,1])
    assert.equal(save("'SALE',5,true","SET r1.test_full='yes';"),"ok")
    assert.deepEqual(JSON.parse(rows("SALE")),initial)
    assert.equal(save("'SALE',5,true,'save',NULL,'D',false,'memo'"),"ok")
    refuse(()=>save("'SALE',4,true,'save'"),/Repost after changing/)
    refuse(()=>save("'SALE',4,false","SET r1.test_deny='post';"),/Denied action post/)
    for (const [mark,setting] of [[true,""],[false,"SET r1.test_mark='yes';"]])
        refuse(()=>save(`'SALE',5,true,'save',NULL,'D',${mark}`,setting+"SET r1.test_deny='undo';"),/Denied action undo/)
    refuse(()=>save("'SALE',4,false","SET r1.test_nested='yes';"),/Stale document before Posting/)
    refuse(()=>save("'SALE',4,false","SET r1.test_reject='ledger';"),/Last set refused/)
    refuse(()=>save("'SALE',11,false"),/Insufficient stock/)
    refuse(()=>save("'SALE',7,false,'post',NULL,'D2'"),/Insufficient stock/)
    refuse(()=>save("'SALE',3,false,'post',0"),/version|changed|modified|updated/i)
    for (const [value,message] of [["bad",/does not belong to this document/],
            ["bad-target",/does not belong to this document/],["null-target",/published recorder-owned register/],
            ["null",/one-dimensional/],["multi",/one-dimensional/]]) {
        refuse(()=>save("'SALE',3",`SET r1.test_matrix='${value}';`),message)
    }
    a.sql(`CREATE POLICY lab_partial ON t_sales AS RESTRICTIVE FOR SELECT TO r1_runtime
        USING (current_setting('r1.test_hidden',true) IS DISTINCT FROM 'yes');`)
    refuse(()=>save("'SALE',3","SET r1.test_hidden='yes';"),/Posting register access denied/)
    refuse(()=>a.sql(setup+`DO $forge$
    DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; candidate jsonb; reply jsonb;
    BEGIN
        ctx.request_mode:='www';
        EXECUTE format('SELECT %s FROM t_doc d WHERE code$=''SALE''',a_conf_full_json_expr(pg_temp.tid('t_doc'),'d',false))
            INTO STRICT candidate;
        PERFORM set_config('r1.test_deny','post',true);
        CALL a_call_www_save_obj(ctx,res,jsonb_build_object('1',a_accounting_empty_uuid(pg_temp.tid('t_doc')),
            '2',candidate,'3','[]'::jsonb,'4',NULL,'6','{"permission":true}'::jsonb,'7','post'),reply);
        IF NOT res.failed OR res.msg::text NOT LIKE '%Denied action post%' THEN RAISE EXCEPTION 'WWW %',res.msg; END IF;
        PERFORM set_config('r1.test_deny','',true);
        res:=(false,'{}',false)::a_result;
        CALL a_call_www_save_obj(ctx,res,jsonb_build_object('1',a_accounting_empty_uuid(pg_temp.tid('t_doc')),
            '2',candidate||'{"-4":"2024-01-01T00:00:00.000Z"}'::jsonb,'3','[]'::jsonb,'4',NULL,'7','post'),reply);
        IF NOT res.failed OR res.msg::text NOT LIKE '%Denied action post%' THEN RAISE EXCEPTION 'Closed period %',res.msg; END IF;
    END $forge$; SELECT 'denied';`),/^denied$/)
    for (const [code, pattern] of [["after_undo",/Reject after manual undo/],["ledger",/Last set refused/]])
        refuse(()=>save("'SALE',5,true,'undo'",`SET r1.test_reject='${code}';`),pattern)
    const since=trace()
    assert.equal(save("'SALE',5,true,'undo'"),"ok")
    assert.equal(sets(since),"t_accum,t_sales,t_facts,t_reg")
    assert.deepEqual(JSON.parse(rows("SALE")).slice(2).map(v=>v?.length??0),[0,0,0,0,1])
    console.log("PASS manual undo, live permissions, stale and nested writes, rollback including events, totals and exchange queues")
    const act=mode=>"SET r1.test_action='"+mode+"';"
    const plain="'SALE',5,true,'save'"
    for (const mode of ["null","other"]) refuse(()=>save(plain,act(mode)),/Invalid BeforeWrite document mode/)
    refuse(()=>save(plain,"SET r1.test_late='yes';"),/document mode before the final/)
    refuse(()=>save(plain,act("undo")+"SET r1.test_deny='undo';"),/Denied action undo/)
    assert.equal(save(plain,act("undo")),"ok")
    assert.equal(JSON.parse(rows("SALE"))[0],false)
    refuse(()=>save(plain,act("post")+"SET r1.test_mark='yes';"),/marked for deletion/)
    refuse(()=>save(plain,act("post")+"SET r1.test_load='yes';"),/Invalid BeforeWrite document mode/)
    refuse(()=>save(plain,act("post")+"SET r1.test_deny='post';"),/Denied action post/)
    assert.equal(save("'SALE',5,true",act("save")),"ok")
    assert.equal(JSON.parse(rows("SALE"))[0],false)
    assert.equal(save(plain,act("post")),"ok")
    assert.deepEqual(JSON.parse(rows("SALE")),initial)
    refuse(()=>save(plain,act("undo")+"SET r1.test_deny='undo';"),/Denied action undo/)
    assert.equal(save(plain,act("undo")),"ok")
    assert.equal(JSON.parse(rows("SALE"))[0],false)
    console.log("PASS command override before the final check, invalid actions and loading, permissions and undo")
    await competition(a,setup,save,stock)
    matrix(a,setup)
    validatePublication(a)
}

async function competition(a,setup,save,stock) {
    const writers=await Promise.all([a.connect(),a.connect(),a.connect()])
    const [first,second,observer]=writers
    try {
        const [pid1,pid2]=await Promise.all(writers.slice(0,2).map(c=>c.query(setup+"SET statement_timeout='20s'; SELECT pg_backend_pid();")))
        for (const commit of [true,false]) {
            const one=commit?"OUT-7":"BACK-7", two=commit?"OUT-6":"BACK-6"
            for (const [code,qty] of [[one,7],[two,6]]) assert.equal(save(`'${code}',${qty},false,'save'`),"ok")
            assert.equal(await first.query(`BEGIN; SELECT pg_temp.expense('${one}',7);`),"ok")
            const start=Date.now()
            const [answer]=await Promise.all([
                second.query(`SELECT pg_temp.expense('${two}',6);`),
                (async()=>{
                    while (await observer.query(`SELECT ${pid1}=ANY(pg_blocking_pids(${pid2}));`)!=="t") {
                        assert(Date.now()-start<8000,"No concurrent stock lock observed")
                        await delay(20)
                    }
                    assert.equal(stock(),10)
                    await first.query(commit?"COMMIT;":"ROLLBACK;")
                })(),
            ])
            if (commit) assert.match(answer,/Insufficient stock/)
            else assert.equal(answer,"ok")
            const winner=commit?one:two, loser=commit?two:one
            assert.equal(stock(),commit?3:4)
            assert.equal(a.sql(`SELECT posted$ AND version$=1 FROM t_doc WHERE code$='${winner}';`),"t")
            assert.equal(a.sql(`SELECT NOT posted$ AND version$=0 AND NOT EXISTS(SELECT FROM t_accum WHERE recorder$=d.ref$)
                FROM t_doc d WHERE code$='${loser}';`),"t")
            console.log("PASS concurrent 7+6 from 10",commit?"commit":"rollback",stock(),Date.now()-start,"ms")
            assert.equal(save(`'${winner}',${commit?7:6},false,'undo'`),"ok")
            assert.equal(stock(),10)
        }
    } finally {
        await Promise.all(writers.map(c=>c.close()))
    }
}

function matrix(a,setup) {
    const id=a.ids.t_doc, sale=a.ids.t_sales
    const result=a.sql(setup+`
BEGIN;
DO $matrix$
DECLARE
    del text; writing text; flags text; before_seq bigint; doc text; chosen boolean;
    rules jsonb; declaration jsonb; response text; n int:=0; expected int;
    post_trace text[]; undo_trace text[];
BEGIN
    SELECT jsonb_object_agg(type_id,ruleset) INTO rules FROM (SELECT type_id,b.rules ruleset FROM a_accounting_document_binding b) x;
    declaration:=jsonb_build_array(jsonb_build_object('id','${id}','typ','md_document','t_typ','t','posting_registers',jsonb_build_array('${sale}')));
    rules:=jsonb_set(rules,'{${id},registers}',jsonb_build_array('${sale}'));
    FOREACH del IN ARRAY ARRAY['AutoDelete','AutoDeleteOnUnpost','AutoDeleteOff'] LOOP
        FOREACH writing IN ARRAY ARRAY['WriteSelected','WriteModified'] LOOP
            rules:=jsonb_set(jsonb_set(rules,'{${id},writing}',to_jsonb(writing)),'{${id},deletion}',to_jsonb(del));
            CALL a_publish_accounting_documents(rules,declaration);
            FOREACH flags IN ARRAY ARRAY['00','01','10','11','twice','direct','direct-off','collect'] LOOP
                n:=n+1; doc:='MX-'||n;
                PERFORM set_config('r1.test_matrix',flags,true);
                SELECT max(seq) INTO before_seq FROM ax_exchange_events;
                response:=pg_temp.expense(doc,2);
                IF response<>'ok' THEN RAISE EXCEPTION 'Matrix post %',response; END IF;
                chosen:=CASE WHEN writing='WriteSelected' THEN left(flags,1) ELSE right(flags,1) END='1';
                chosen:=chosen OR flags IN ('direct','direct-off','collect');
                expected:=CASE WHEN flags='twice' OR flags='direct' AND writing='WriteSelected' THEN 2 ELSE chosen::int END;
                SELECT array_agg(event ORDER BY seq) INTO post_trace FROM ax_exchange_events
                    WHERE seq>before_seq AND event<>'links';
                IF post_trace IS DISTINCT FROM (ARRAY['object_before_write','object_on_write'] ||
                    ARRAY['posting'] || CASE WHEN expected>0 THEN ARRAY['records_before_write','records_on_write'] ELSE '{}'::text[] END ||
                    CASE WHEN expected=2 THEN ARRAY['records_before_write','records_on_write'] ELSE '{}'::text[] END)
                    OR (SELECT count(*) FROM t_sales s JOIN t_doc d ON s.recorder$=d.ref$ WHERE d.code$=doc)<>chosen::int
                THEN RAISE EXCEPTION 'Matrix % % % post trace %',del,writing,flags,post_trace; END IF;
                SELECT max(seq) INTO before_seq FROM ax_exchange_events;
                response:=pg_temp.expense(doc,2,false,'undo');
                IF response<>'ok' THEN RAISE EXCEPTION 'Matrix undo %',response; END IF;
                SELECT array_agg(event ORDER BY seq) INTO undo_trace FROM ax_exchange_events
                    WHERE seq>before_seq AND event<>'links';
                IF undo_trace IS DISTINCT FROM (ARRAY['object_before_write','undo_posting'] ||
                    CASE WHEN del<>'AutoDeleteOff' THEN ARRAY['records_before_write','records_on_write'] ELSE '{}'::text[] END ||
                    ARRAY['object_on_write']) OR (SELECT count(*) FROM t_sales s JOIN t_doc d ON s.recorder$=d.ref$ WHERE d.code$=doc)
                    <>(chosen AND del='AutoDeleteOff')::int
                THEN RAISE EXCEPTION 'Matrix % % % undo trace %',del,writing,flags,undo_trace; END IF;
            END LOOP;
            -- The command runs even when the saved flag was false. A
            -- draft may own records. Exercise a direct request and a
            -- BeforeWrite override without first posting this document.
            doc:='DRAFT-'||n;
            PERFORM set_config('r1.test_matrix','life',true);
            response:=pg_temp.expense(doc,6,false,'save');
            IF response<>'ok' OR NOT EXISTS (SELECT FROM t_sales s JOIN t_doc d ON d.ref$=s.recorder$
                WHERE d.code$=doc AND NOT d.posted$ AND s.amount$=6) THEN RAISE EXCEPTION 'Missing draft %',response; END IF;
            FOREACH flags IN ARRAY ARRAY['undo','save'] LOOP
                SELECT max(seq) INTO before_seq FROM ax_exchange_events;
                IF flags='save' THEN PERFORM set_config('r1.test_action','undo',true); END IF;
                response:=pg_temp.expense(doc,8,false,flags);
                PERFORM set_config('r1.test_action','',true);
                SELECT array_agg(event ORDER BY seq) INTO undo_trace FROM ax_exchange_events
                    WHERE seq>before_seq AND event<>'links';
                IF response<>'ok' OR undo_trace IS DISTINCT FROM (ARRAY['object_before_write','undo_posting'] ||
                    CASE WHEN del<>'AutoDeleteOff' THEN ARRAY['records_before_write','records_on_write'] ELSE '{}'::text[] END ||
                    ARRAY['object_on_write'])
                    OR NOT EXISTS (SELECT FROM t_doc WHERE code$=doc AND NOT posted$ AND amount$=8)
                    OR (SELECT count(*) FROM t_sales s JOIN t_doc d ON d.ref$=s.recorder$ WHERE d.code$=doc)
                        <>(del='AutoDeleteOff')::int
                    OR EXISTS (SELECT FROM t_sales s JOIN t_doc d ON d.ref$=s.recorder$ WHERE d.code$=doc AND s.amount$<>6)
                THEN RAISE EXCEPTION 'Draft undo % % % % %',del,writing,flags,response,undo_trace; END IF;
            END LOOP;
            -- A new object has no stored recorder. Failure occurs after
            -- UndoPosting, at the automatic clear, and rolls everything back.
            doc:='NEW-'||n;
            SELECT max(seq) INTO before_seq FROM ax_exchange_events;
            response:=pg_temp.expense(doc,8,false,'undo');
            IF del='AutoDeleteOff' THEN
                SELECT array_agg(event ORDER BY seq) INTO undo_trace FROM ax_exchange_events
                    WHERE seq>before_seq AND event<>'links';
                IF response<>'ok' OR undo_trace IS DISTINCT FROM ARRAY['object_before_write','undo_posting','object_on_write']
                    OR NOT EXISTS (SELECT FROM t_doc WHERE code$=doc AND NOT posted$)
                    OR EXISTS (SELECT FROM t_sales s JOIN t_doc d ON d.ref$=s.recorder$ WHERE d.code$=doc)
                THEN RAISE EXCEPTION 'Manual new undo % %',response,undo_trace; END IF;
            ELSIF response NOT LIKE '%no stored recorder%' OR EXISTS (SELECT FROM t_doc WHERE code$=doc)
                OR EXISTS (SELECT FROM ax_exchange_events WHERE seq>before_seq)
            THEN RAISE EXCEPTION 'New undo did not roll back % % %',del,writing,response; END IF;
            -- A draft can already own records. Follow one set through all document events.
            doc:='LIFE-'||n;
            PERFORM set_config('r1.test_matrix','life',true);
            response:=pg_temp.expense(doc,6,false,'save');
            IF response<>'ok' OR NOT EXISTS (SELECT FROM t_sales s JOIN t_doc d ON d.ref$=s.recorder$
                WHERE d.code$=doc AND NOT d.posted$ AND s.amount$=6) THEN RAISE EXCEPTION 'Draft %',response; END IF;
            response:=pg_temp.expense(doc,7);
            IF response<>'ok' THEN RAISE EXCEPTION 'Post draft %',response; END IF;
            response:=pg_temp.expense(doc,7,false,'undo');
            IF response<>'ok' OR (SELECT count(*) FROM t_sales s JOIN t_doc d ON d.ref$=s.recorder$
                WHERE d.code$=doc AND NOT d.posted$ AND s.amount$=7)<>(del='AutoDeleteOff')::int
                THEN RAISE EXCEPTION 'Undo draft %',response; END IF;
            -- A repost that generates nothing must preserve old sets except under AutoDelete.
            FOREACH flags IN ARRAY ARRAY['undo-explicit','undo-staged'] LOOP
                doc:='OLD-'||n||right(flags,1);
                PERFORM set_config('r1.test_matrix','11',true);
                response:=pg_temp.expense(doc,2);
                IF response<>'ok' THEN RAISE EXCEPTION 'Seed %',response; END IF;
                PERFORM set_config('r1.test_matrix','00',true);
                SELECT max(seq) INTO before_seq FROM ax_exchange_events;
                response:=pg_temp.expense(doc,2);
                IF response<>'ok' THEN RAISE EXCEPTION 'Repost %',response; END IF;
                SELECT array_agg(event ORDER BY seq) INTO post_trace FROM ax_exchange_events
                    WHERE seq>before_seq AND event<>'links';
                IF post_trace IS DISTINCT FROM (ARRAY['object_before_write','object_on_write'] ||
                    CASE WHEN del='AutoDelete' THEN ARRAY['records_before_write','records_on_write'] ELSE '{}'::text[] END ||
                    ARRAY['posting'])
                    OR (SELECT count(*) FROM t_sales s JOIN t_doc d ON s.recorder$=d.ref$ WHERE d.code$=doc)
                    <>(del<>'AutoDelete')::int
                THEN RAISE EXCEPTION 'Repost % % %: %',del,writing,flags,post_trace; END IF;
                PERFORM set_config('r1.test_matrix',flags,true);
                SELECT max(seq) INTO before_seq FROM ax_exchange_events;
                response:=pg_temp.expense(doc,2,false,'undo');
                IF response<>'ok' THEN RAISE EXCEPTION 'Undo %',response; END IF;
                SELECT array_agg(event ORDER BY seq) INTO undo_trace FROM ax_exchange_events
                    WHERE seq>before_seq AND event<>'links';
                IF undo_trace IS DISTINCT FROM (ARRAY['object_before_write','undo_posting'] ||
                    CASE WHEN flags='undo-explicit' THEN ARRAY['records_before_write','records_on_write'] ELSE '{}'::text[] END ||
                    CASE WHEN del<>'AutoDeleteOff' THEN ARRAY['records_before_write','records_on_write'] ELSE '{}'::text[] END ||
                    ARRAY['object_on_write'])
                    OR (SELECT count(*) FROM t_sales s JOIN t_doc d ON s.recorder$=d.ref$ WHERE d.code$=doc)
                    <>(del='AutoDeleteOff' AND flags='undo-staged')::int
                THEN RAISE EXCEPTION 'Undo % % %: %',del,writing,flags,undo_trace; END IF;
            END LOOP;
        END LOOP;
    END LOOP;
    IF n<>48 THEN RAISE EXCEPTION 'Missing cases'; END IF;
END $matrix$;
ROLLBACK;
SELECT 'passed';`)
    assert.equal(result,"passed")
    console.log("PASS 3 x 2 x 4 policy matrix, six double flushes, 18 direct or collection writes, 12 reposts with staged or explicit undo, six draft lifecycles, twelve draft undos, six new-object undos and set state across events")
}

function validatePublication(a) {
    const id=a.ids.t_doc
    const rules=()=>a.sql("SELECT jsonb_object_agg(type_id,rules) FROM a_accounting_document_binding;")
    const original=rules()
    assert.deepEqual(JSON.parse(original)[id].registers,[a.ids.t_accum,a.ids.t_sales,a.ids.t_facts,a.ids.t_reg])
    a.sql(accountingPublication(a.owner.name,a.payload))
    assert.equal(rules(),original)
    for (const [change,pattern] of [
        [(docs)=>delete docs[id],/Invalid posting policy/],
        [(docs)=>docs[id].posting.push(docs[id].posting[0]),/Invalid accounting posting handler/],
        [(docs)=>docs[id].registers.reverse(),/Invalid register list/],
        [(docs)=>docs[id].deletion="unrecognized",/Invalid posting policy/],
        [(docs)=>docs[a.ids.t_dept]=docs[id],/Unexpected posting document/],
        [(docs,t)=>both(docs,t,a.ids.t_accum),/Invalid posting registers/],
        [(docs,t)=>both(docs,t,a.ids.t_dept),/Invalid posting registers/],
    ]) {
        const payload=structuredClone(a.payload)
        change(payload.accounting_bindings.document,payload.types.find(t=>t.id===id))
        assert.throws(()=>a.sql(accountingPublication(a.owner.name,payload)),pattern)
        assert.equal(rules(),original)
    }
    function both(docs,t,reg) {
        t.posting_registers=[...t.posting_registers,reg]
        docs[id].registers=[...docs[id].registers,reg]
    }
    console.log("PASS repeated publication and seven invalid payloads retained the original policy")
}

async function measure(a,setup,extra) {
    assert.equal(extra.length,51)
    const writer=await a.connect(), monitor=await a.connect()
    try {
        const pid=await writer.query(setup+"SELECT pg_backend_pid();")
        const time=async (name,statement,expected)=>{
            await writer.query("BEGIN;")
            const since=Number(await writer.query("SELECT max(seq) FROM ax_exchange_events;"))
            const start=performance.now()
            let waits=0,done=false
            const pending=writer.query(statement).then(result=>({result,ms:performance.now()-start})).finally(()=>{done=true})
            const [result]=await Promise.all([
                pending,
                (async()=>{
                    while (!done) {
                        await delay(12)
                        if (!done) waits+=Number(await monitor.query(`SELECT count(*) FROM pg_locks WHERE NOT granted AND pid=${pid};`))
                    }
                })(),
            ])
            assert.equal(result.result,expected)
            const locks=Number(await writer.query("SELECT count(*) FROM pg_locks WHERE pid=pg_backend_pid();"))
            const events=Number(await writer.query("SELECT count(*) FROM ax_exchange_events WHERE event='records_on_write' AND seq>"+since+";"))
            await writer.query("COMMIT;")
            console.log(JSON.stringify({registers:55,name,ms:Math.round(result.ms),locks,waitSamples:waits,events}))
            return events
        }
        for (const full of [false,true]) {
            const code=full?"FULL":"SELECTED"
            await writer.query(`SET r1.test_full='${full?"yes":"no"}';`)
            for (const [name,sql,expected] of [
                ["post",`'${code}',7`,10],
                ["repost",`'${code}',5,true`,11],
                ["undo",`'${code}',5,true,'undo'`,55],
                ["delete",null,56],
            ]) {
                const n=await time(code+" "+name,sql?`SELECT pg_temp.expense(${sql});`:
                    `SELECT pg_temp.delete_obj('t_doc',ref$) FROM t_doc WHERE code$='${code}';`,sql?"ok":"t")
                assert.equal(n,full && sql?55:expected)
            }
        }
    } finally {
        await Promise.all([writer.close(),monitor.close()])
    }
}
