-- Run against the freshly published task template in the disposable work_ledger_verification database.
BEGIN;
DO $$ BEGIN
    IF current_database() <> 'work_ledger_verification' THEN RAISE EXCEPTION 'Use the isolated work_ledger_verification database'; END IF;
END $$;
SET LOCAL search_path = demo_typeser, pg_temp;

DO $check$
DECLARE
    ctx a_ctx;
    result a_result;
    atlas uuid;
    issue uuid;
    allocation demo_feat_work_entry;
    spent demo_feat_work_entry;
    older demo_feat_work_entry;
    first_policy demo_feat_work_entry;
    second_policy demo_feat_work_entry;
    cost_doc demo_feat_work_entry;
    line demo_feat_work_line;
    request demo_feat_ledger_input;
    report demo_feat_ledger_result;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.is_debug := true;
    ctx.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(ctx);
    result.failed := false;
    SELECT ref$ INTO STRICT atlas FROM demo_warehouse WHERE predefined_name$ = 'north$';
    SELECT ref$ INTO STRICT issue FROM demo_sku WHERE predefined_name$ = 'oats$';
    SELECT ref$ INTO STRICT allocation.kind$ FROM demo_feat_entry_kind WHERE predefined_name$='allocation$';
    allocation.warehouse$ := atlas;
    allocation.target$ := 0;
    allocation.total_hours$ := 0;
    allocation.total_amount$ := 0;
    allocation.date$ := timestamp '2031-07-01 10:00';
    allocation.posted$ := true;
    line.hours$ := 8;
    line.rate$ := 0;
    allocation.lines$ := ARRAY[line];
    CALL a_call_save_obj(ctx, result, allocation);
    IF result.failed OR allocation.total_hours$ IS DISTINCT FROM 8 OR allocation.code$ IS NULL OR allocation.ref$ IS NULL THEN
        RAISE EXCEPTION 'Allocation failed: %', result.msg;
    END IF;

    spent.target$ := 0; spent.total_hours$ := 0; spent.total_amount$ := 0;
    SELECT ref$ INTO STRICT spent.kind$ FROM demo_feat_entry_kind WHERE predefined_name$='work$';
    spent.warehouse$ := atlas;
    spent.date$ := timestamp '2031-07-03 10:00';
    spent.posted$ := true;
    line.sku$ := issue;
    line.hours$ := 3.50;
    spent.lines$ := ARRAY[line];
    CALL a_call_save_obj(ctx,result,spent);
    IF result.failed OR allocation.code$ = spent.code$ THEN RAISE EXCEPTION 'Time entry or independent numbering failed: %', result.msg; END IF;
    request.warehouse$ := atlas;
    request.begin$ := timestamp '2031-07-01';
    request.end$ := timestamp '2031-07-02';
    CALL event_demo_feat_work_summary(ctx, request, result, report);
    IF result.failed OR (report.balance$,report.as_of$,report.worked$) IS DISTINCT FROM (4.50,8,0) THEN
        RAISE EXCEPTION 'Historical balance and turnover mismatch: %, %', report, result.msg;
    END IF;
    request.end$ := timestamp '2031-07-04';
    request.monthly$ := true;
    CALL event_demo_feat_work_summary(ctx, request, result, report);
    IF result.failed OR report.worked$ IS DISTINCT FROM 3.50 OR report.buckets$ NOT LIKE '%2031-07-01%Rolled oats%' THEN
        RAISE EXCEPTION 'Monthly workload breakdown mismatch: %, %', report, result.msg;
    END IF;
    older := spent;
    line.hours$ := 2;
    spent.lines$ := ARRAY[line];
    CALL a_call_save_obj(ctx,result,spent);
    CALL a_call_save_obj(ctx,result,spent);
    CALL event_demo_feat_work_summary(ctx,request,result,report);
    IF result.failed OR (report.balance$,report.worked$) IS DISTINCT FROM (6,2) THEN RAISE EXCEPTION 'Replacing movements failed: %, %', report,result.msg; END IF;

    BEGIN
        CALL a_call_save_obj(ctx,result,older);
        IF result.failed THEN RAISE EXCEPTION USING ERRCODE = 'P9901', MESSAGE = 'Expected stale write rejection'; END IF;
        RAISE EXCEPTION 'An old document version overwrote the latest entry';
    EXCEPTION WHEN SQLSTATE 'P9901' THEN NULL;
    END;
    result.failed := false;
    result.msg := ARRAY[]::text[];
    spent.posted$ := false;
    CALL a_call_save_obj(ctx,result,spent);
    CALL event_demo_feat_work_summary(ctx,request,result,report);
    IF result.failed OR (report.balance$,report.worked$) IS DISTINCT FROM (8,0) THEN RAISE EXCEPTION 'Withdrawal failed: %, %',report,result.msg; END IF;

    cost_doc.target$ := 0; cost_doc.total_hours$ := 0;
    cost_doc.warehouse$ := atlas;
    cost_doc.kind$ := allocation.kind$;
    cost_doc.date$ := timestamp '2031-07-05';
    cost_doc.posted$ := false;
    line.sku$ := NULL;
    line.hours$ := 0.25; line.rate$ := 40.50; line.amount$ := 999;
    cost_doc.lines$ := ARRAY[line,line];
    cost_doc.total_amount$ := 999;
    CALL a_call_save_obj(ctx,result,cost_doc);
    IF result.failed OR (cost_doc.total_hours$,cost_doc.total_amount$,(cost_doc.lines$[1]).amount$,(cost_doc.lines$[2]).amount$)
        IS DISTINCT FROM (0.50,20.26,10.13,10.13) THEN RAISE EXCEPTION 'Server rounding mismatch: %, %',cost_doc,result.msg; END IF;

    SELECT ref$ INTO STRICT first_policy.kind$ FROM demo_feat_entry_kind WHERE predefined_name$='policy$';
    first_policy.total_hours$ := 0; first_policy.total_amount$ := 0; first_policy.lines$ := ARRAY[]::demo_feat_work_line[];
    first_policy.warehouse$ := atlas; first_policy.posted$ := true;
    first_policy.date$ := timestamp '2031-07-01'; first_policy.target$ := 24;
    second_policy := first_policy; second_policy.date$ := timestamp '2031-07-09'; second_policy.target$ := 8;
    CALL a_call_save_obj(ctx,result,first_policy);
    CALL a_call_save_obj(ctx,result,second_policy);
    CALL event_demo_feat_work_summary(ctx,request,result,report);
    IF result.failed OR report.previous$ NOT LIKE '24%h from 2031-07-01%' OR report.next$ NOT LIKE '8%h from 2031-07-09%' THEN
        RAISE EXCEPTION 'Policy slices mismatch: %, %', report,result.msg;
    END IF;
    SELECT ref$ INTO STRICT request.warehouse$ FROM demo_warehouse WHERE predefined_name$='south$';
    CALL event_demo_feat_work_summary(ctx,request,result,report);
    IF result.failed OR (report.balance$,report.worked$) IS DISTINCT FROM (0,0) THEN RAISE EXCEPTION 'Independent warehouses share work rows: %, %', report,result.msg; END IF;
END;
$check$;
ROLLBACK;
