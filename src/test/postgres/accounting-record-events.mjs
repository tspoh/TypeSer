// The caller owns and verifies the isolated synthetic schema. Replacing
// its dispatchers is transactional, including on assertion failure.
export function checkAccountingRecordEvents(sql) {
    sql(`
BEGIN;
CREATE TEMP TABLE observed (event text, rows jsonb);

CREATE FUNCTION pg_temp.accounting_state() RETURNS jsonb LANGUAGE sql AS $state$
    SELECT jsonb_build_array(
        (SELECT jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)) FROM t_reg r),
        (SELECT jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)) FROM "t_reg$ed" r),
        (SELECT jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)) FROM "t_reg$at0" r),
        (SELECT jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)) FROM "t_reg$at1" r),
        (SELECT jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)) FROM "t_reg$at2" r),
        (SELECT jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)) FROM "t_reg$ct" r)
    )
$state$;

CREATE OR REPLACE FUNCTION a_register_before_write_trigger_dispatch(
    in_trigger_name text, in_ctx a_ctx, in_result a_result, in_write_ctx a_register_before_write_ctx,
    in_old_rows anyarray, INOUT in_new_rows anyarray, OUT result a_result, OUT write_state jsonb
) RETURNS record LANGUAGE plpgsql AS $before$
DECLARE
    c a_register_before_write_ctx := in_write_ctx;
BEGIN
    INSERT INTO observed SELECT 'before',jsonb_agg(jsonb_build_array(
        (in_new_rows[i])."recorder$",(in_new_rows[i])."rn$",(in_new_rows[i])."amount$") ORDER BY i)
        FROM generate_subscripts(in_new_rows,1) i;
    in_new_rows:=ARRAY(SELECT CASE WHEN r."amount$"=110 THEN jsonb_populate_record(r,'{"amount$":115}')
        ELSE r END FROM unnest(in_new_rows) r);
    IF c.params->>'fail'='before' THEN
        CALL a_log_error(in_result.msg,in_result.failed,'Candidate refused');
    END IF;
    write_state:=in_write_ctx.write_state;
    result:=in_result;
END $before$;

CREATE OR REPLACE FUNCTION a_register_on_write_trigger_dispatch(
    in_trigger_name text, in_ctx a_ctx, in_result a_result, in_write_ctx a_register_on_write_ctx,
    in_old_rows anyarray, in_stored_rows anyarray, INOUT in_memory_rows anyarray, OUT result a_result, OUT write_state jsonb
) RETURNS record LANGUAGE plpgsql AS $after$
DECLARE
    c a_register_on_write_ctx := in_write_ctx;
BEGIN
    INSERT INTO observed SELECT 'after',jsonb_agg(jsonb_build_array(
        "recorder$","rn$","amount$") ORDER BY "rn$") FROM unnest(in_stored_rows);
    IF c.params->>'fail'='after' THEN
        IF c.params->'totals' IS NOT DISTINCT FROM pg_temp.accounting_state()->2 THEN
            RAISE EXCEPTION 'Missing delta before OnWrite';
        END IF;
        RAISE EXCEPTION 'Refused after totals';
    END IF;
    -- IN arguments are local. The mutable return copy must remain independent.
    in_stored_rows:=NULL;
    in_memory_rows:=ARRAY(SELECT jsonb_populate_record(r,jsonb_build_object('amount$',r."amount$"+13))
        FROM unnest(in_memory_rows) r);
    write_state:=in_write_ctx.write_state;
    result:=in_result;
END $after$;

UPDATE a_type_map SET before_write=ARRAY['event_test_before'],on_write=ARRAY['event_test_after']
WHERE type_name='t_reg';
DO $test$
DECLARE
    ctx a_ctx; res a_result;
    d1 uuid; d2 uuid; blank uuid;
    row1 t_reg; row2 t_reg; data t_reg[];
    original jsonb; after_write jsonb; requested text;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := a_runtime_site_ref(1::smallint);
    CALL a_set_user_context(ctx);
    SELECT "ref$" INTO STRICT d1 FROM t_doc WHERE "code$"='DOC-1';
    SELECT "ref$" INTO STRICT d2 FROM t_doc WHERE "code$"='DOC-2';
    blank:=a_accounting_empty_uuid('1'||right(d1::text,4));
    SELECT * INTO STRICT row1 FROM t_reg WHERE "recorder$"=d1;
    SELECT jsonb_agg(to_jsonb(r) ORDER BY "rn$") INTO original FROM t_reg r WHERE "recorder$"=d2;
    row1."rn$":=0;
    row1."recorder$":=d2;
    row1."amount$":=110;
    row2:=row1;
    row2."recorder$":=blank;
    row2."amount$":=120;
    data:=ARRAY[row1,row2];
    res.failed:=false;
    CALL a_call_save_register_set(ctx,res,d1,data,'replace');
    IF res.failed OR cardinality(data)<>2 OR data[1]."amount$"<>128 OR data[2]."amount$"<>133
       OR data[1]."recorder$"<>d1 OR data[2]."recorder$"<>d1
       OR (SELECT rows FROM observed WHERE event='before')
            IS DISTINCT FROM jsonb_build_array(jsonb_build_array(d2,0,110),jsonb_build_array(blank,0,120))
       OR (SELECT rows FROM observed WHERE event='after')
            IS DISTINCT FROM jsonb_build_array(jsonb_build_array(d1,1,115),jsonb_build_array(d1,2,120))
    THEN RAISE EXCEPTION 'Accounting handler order or memory: %',res.msg; END IF;
    data:=ARRAY[row1,row2];
    CALL a_call_save_register_set(ctx,res,d1,data,'append');
    IF res.failed OR data IS DISTINCT FROM ARRAY[]::t_reg[]
       OR (SELECT array_agg("amount$" ORDER BY "rn$") FROM t_reg WHERE "recorder$"=d1)
            IS DISTINCT FROM ARRAY[115,120,115,120]::t_amt[]
       OR (SELECT array_agg("rn$"::int ORDER BY "rn$") FROM t_reg WHERE "recorder$"=d1)
            IS DISTINCT FROM ARRAY[1,2,3,4]
       OR original IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(r) ORDER BY "rn$") FROM t_reg r WHERE "recorder$"=d2)
    THEN RAISE EXCEPTION 'Append changed filter, order or memory: %',res.msg; END IF;

    after_write:=pg_temp.accounting_state();
    FOREACH requested IN ARRAY ARRAY['before','after'] LOOP
        data:=ARRAY[row1];
        res:=NULL; res.failed:=false;
        CALL a_call_save_register_set(ctx,res,d1,data,'replace',jsonb_build_object('fail',requested,'totals',after_write->2));
        IF NOT res.failed OR after_write IS DISTINCT FROM pg_temp.accounting_state()
           OR (SELECT count(*) FROM observed)<>4
           OR strpos(coalesce(res.msg::text,''),CASE requested WHEN 'before' THEN 'Candidate refused'
             WHEN 'after' THEN 'Refused after totals' END)=0
        THEN RAISE EXCEPTION 'Refusal % failed to roll back: %',requested,res.msg; END IF;
    END LOOP;
END $test$;
ROLLBACK;
`)
    console.log("Verified accounting set order, memory, immutable snapshots and rollback after totals")
}

// A recorder constrains the type and the scope of the set. The document may
// be absent even on a regular Write. Each sql() opens a fresh connection.
export function checkAccountingMissingRecorder(sql, committed) {
    const header = `
DECLARE
    ctx a_ctx; res a_result;
    source_doc uuid; recorder uuid; invalid uuid;
    row1 t_reg; data t_reg[]; type_id text;
    accum t_accum; non_accounting t_accum[];
    payload jsonb; reply jsonb; load boolean;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := a_runtime_site_ref(1::smallint);
    CALL a_set_user_context(ctx);
    SELECT "ref$" INTO STRICT source_doc FROM t_doc WHERE "code$"='DOC-1';
    SELECT id INTO STRICT type_id FROM a_type_map WHERE type_name='t_reg';
    SELECT * INTO STRICT row1 FROM t_reg WHERE "recorder$"=source_doc AND "rn$"=1;
    FOR i IN 1..4 LOOP
        recorder:=('01234567-89ab-7000-8000-0000000'||i||right(source_doc::text,4))::uuid;
        load:=i%2=0;
        res:=NULL; res.failed:=false;
        IF EXISTS (SELECT FROM t_doc WHERE "ref$"=recorder) THEN RAISE EXCEPTION 'Unexpected recorder %',i; END IF;
        row1."recorder$":=recorder;
        row1."amount$":=90+i;
        data:=ARRAY[row1];
        EXECUTE format('SELECT jsonb_build_array(%s) FROM unnest($1) r',a_conf_full_json_expr(type_id,'r',false))
            INTO payload USING data;`
    sql(`BEGIN;
DO $test$ ${header}
        IF i<=2 THEN
            CALL a_call_save_register_set(ctx,res,recorder,data,'replace',NULL,load);
        ELSE
            CALL a_call_json_register_set(ctx,res,type_id,'replace',recorder,payload,reply,NULL,load);
        END IF;
        IF res.failed THEN RAISE EXCEPTION 'Absent recorder refused in case %: %',i,res.msg; END IF;
        IF i=1 THEN
            accum."recorder$":=recorder;
            accum."rn$":=1;
            accum."period$":=row1."period$";
            accum."active$":=true;
            accum."is_debit$":=true;
            accum."dept$":=row1."dept_bal$";
            accum."amount$":=90+i;
            non_accounting:=ARRAY[accum];
            CALL a_call_save_register_set(ctx,res,recorder,non_accounting,'replace');
            IF res.failed IS NOT TRUE OR strpos(coalesce(res.msg::text,''),'The recorder was deleted or does not exist')=0
                OR EXISTS (SELECT FROM t_accum WHERE "recorder$"=recorder)
            THEN RAISE EXCEPTION 'Accumulation register must still require a recorder: %',res.msg; END IF;
        END IF;
        FOREACH invalid IN ARRAY ARRAY[a_accounting_empty_uuid('1'||right(source_doc::text,4)),row1."account_dr$"::uuid] LOOP
            res:=NULL; res.failed:=false;
            IF i<=2 THEN
                CALL a_call_save_register_set(ctx,res,invalid,data,'replace',NULL,load);
            ELSE
                CALL a_call_json_register_set(ctx,res,type_id,'replace',invalid,payload,reply,NULL,load);
            END IF;
            IF res.failed IS NOT TRUE OR strpos(coalesce(res.msg::text,''),CASE WHEN invalid=row1."account_dr$"
                THEN 'Register recorder does not match the published document type'
                ELSE 'Register recorder must be a nonempty document reference' END)=0
                OR EXISTS (SELECT FROM t_reg WHERE "recorder$"=invalid)
            THEN RAISE EXCEPTION 'Wrong refusal for invalid recorder % in case %: %',invalid,i,res.msg; END IF;
        END LOOP;
    END LOOP;
END $test$;
COMMIT;`)
    committed?.()
    sql(`BEGIN;
DO $test$ ${header}
        CALL a_call_json_register_set(ctx,res,type_id,'read',recorder,'[]',reply);
        IF res.failed OR reply IS DISTINCT FROM payload THEN RAISE EXCEPTION 'Absent recorder round trip %: % / %',i,payload,reply; END IF;
        data:=ARRAY[]::t_reg[];
        CALL a_call_save_register_set(ctx,res,recorder,data,'replace',NULL,load);
        IF res.failed OR EXISTS (SELECT FROM t_reg WHERE "recorder$"=recorder)
            OR EXISTS (SELECT FROM "t_reg$ed" WHERE "recorder$"=recorder)
        THEN RAISE EXCEPTION 'Empty replacement under absent recorder %: %',i,res.msg; END IF;
    END LOOP;
END $test$;
COMMIT;`)
    console.log("Verified absent accounting recorders across sessions, both APIs and modes, 8 invalid keys and an accumulation control")
}

// The parent is a typed reference. A later account must not be able to
// complete a cycle, including a path whose last parent is still missing.
export function checkAccountingParents(sql, committed) {
    const context = `
DECLARE
    ctx a_ctx; res a_result; a t_coa; b t_coa; x t_coa;
    coa text; foreign_chart text; external_id uuid; entry jsonb; saved jsonb;
    invalid boolean; removed boolean; audit jsonb;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref:=ctx.current_user_ref;
    ctx.site:=a_runtime_site_ref(1::smallint);
    CALL a_set_user_context(ctx);
    SELECT id INTO STRICT coa FROM a_type_map WHERE type_name='t_coa';
    SELECT id INTO STRICT foreign_chart FROM a_type_map WHERE type_name='t_coa2';
    external_id:=('01234567-89ab-7000-8000-44444444'||right(coa,4))::uuid;
    IF EXISTS (SELECT FROM t_coa WHERE ref$=external_id) THEN RAISE EXCEPTION 'Unexpected parent'; END IF;
`
    sql(`BEGIN;
DO $create$ ${context}
    FOR i IN 1..4 LOOP
        a:=NULL; res:=(false,'{}',false)::a_result;
        a.code$:='PARENT'||i; a.description$:='Missing parent'; a.version$:=0;
        a.parent$:=external_id; a.account_type$:=2; a.off_balance$:=false;
        a.flag_qty$:=true; a.ext_dimension_types$:='{}'; a.is_deleted$:=false; a.order$:=a.code$;
        IF i<=2 THEN
            CALL a_call_save_obj(ctx,res,a,NULL,i=2);
        ELSE
            EXECUTE format('SELECT %s FROM (SELECT ($1).*) r',a_conf_full_json_expr(coa,'r',false))
                INTO entry USING a;
            CALL a_call_json_save_obj(ctx,res,coa,entry,saved,NULL,NULL,i=4);
        END IF;
        IF res.failed THEN RAISE EXCEPTION 'Refused external parent %: %',i,res.msg; END IF;
    END LOOP;
END $create$;
COMMIT;`)
    committed?.()
    sql(`BEGIN;
DO $check$ ${context}
    IF (SELECT count(*) FROM t_coa c JOIN a_accounting_account_meta m ON m.account_ref=c.ref$ AND m.coa_type_id=coa
        WHERE c.code$ ~ '^PARENT[1-4]$' AND c.parent$=external_id AND m.parent_ref=external_id)<>4
    THEN RAISE EXCEPTION 'Account references did not survive commit'; END IF;
    SELECT * INTO STRICT a FROM t_coa WHERE code$='PARENT1';
    SELECT * INTO STRICT b FROM t_coa WHERE code$='PARENT2';
    BEGIN
        res:=(false,'{}',false)::a_result;
        b.parent$:=a.ref$;
        CALL a_call_save_obj(ctx,res,b);
        IF res.failed THEN RAISE EXCEPTION 'Broken chain: %',res.msg; END IF;
        FOREACH x IN ARRAY ARRAY[a,b] LOOP
            a.parent$:=x.ref$;
            res:=(false,'{}',false)::a_result;
            CALL a_call_save_obj(ctx,res,a);
            IF res.failed IS NOT TRUE OR strpos(coalesce(res.msg::text,''),'Hierarchy cycle')=0
                THEN RAISE EXCEPTION 'Wrong cycle decision: %',res.msg; END IF;
        END LOOP;
        res:=(false,'{}',false)::a_result;
        CALL a_call_save_obj(ctx,res,a,NULL,true);
        IF res.failed OR (SELECT parent$ FROM t_coa WHERE ref$=a.ref$) IS DISTINCT FROM b.ref$
            THEN RAISE EXCEPTION 'Explicit Load cycle: %',res.msg; END IF;
        RAISE SQLSTATE 'ZL001';
    EXCEPTION WHEN SQLSTATE 'ZL001' THEN NULL; END;
    FOR i IN 1..2 LOOP
        BEGIN
            res:=(false,'{}',false)::a_result;
            CALL a_call_json_save_obj(ctx,res,coa,jsonb_build_object('-3','BADCOA','-2','Wrong type',
                '-6',('01234567-89ab-7000-8000-44444444'||right(foreign_chart,4))::uuid),saved,NULL,NULL,i=2);
            IF res.failed IS NOT TRUE THEN RAISE EXCEPTION 'Wrong chart accepted'; END IF;
        EXCEPTION WHEN check_violation OR invalid_text_representation THEN NULL; END;
        IF EXISTS(SELECT FROM t_coa WHERE code$='BADCOA') THEN RAISE EXCEPTION 'Wrong chart survived'; END IF;
    END LOOP;
    FOR x IN SELECT * FROM t_coa WHERE code$ ~ '^PARENT[1-4]$' ORDER BY code$ LOOP
        res:=(false,'{}',false)::a_result;
        CALL a_delete_obj_tracked(ctx,res,coa,x.ref$,x.version$,false,removed,audit);
        ${committed ? `IF removed IS NOT TRUE OR res.failed THEN RAISE EXCEPTION 'Cleanup failed: %',res.msg; END IF;` :
            `IF res.failed IS NOT TRUE OR strpos(coalesce(res.msg::text,''),'BeforeDelete authorization handler')=0
                OR NOT EXISTS (SELECT FROM t_coa WHERE ref$=x.ref$ AND parent$=external_id)
            THEN RAISE EXCEPTION 'Unexpected deletion without permission: %',res.msg; END IF;`}
    END LOOP;
END $check$;
COMMIT;`)
    console.log("Verified four missing parents after commit, a nested path, cycles, explicit load and foreign chart rejection")
}
