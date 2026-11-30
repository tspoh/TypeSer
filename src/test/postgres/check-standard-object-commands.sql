-- Run against the locally published Tasks template. Every change is rolled back.
BEGIN;
SET LOCAL client_min_messages = warning;
SET LOCAL search_path = demo_typeser, pg_temp;
DO $commands$
DECLARE
    actor a_ctx;
    result a_result;
    doc demo_stock_document;
    stale demo_stock_document;
    removed boolean;
BEGIN
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE email = '1@localhost' AND dba;
    actor.real_user_ref := actor.current_user_ref;
    actor.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(actor);
    result.failed := false;
    SELECT d.* INTO STRICT doc FROM demo_stock_document d JOIN demo_stock_kind k ON k."ref$" = d."kind$"
        WHERE k."predefined_name$" = 'receipt$' AND cardinality(d."lines$") > 0 LIMIT 1;
    doc."ref$" := NULL;
    doc."version$" := 0;
    doc."code$" := NULL;
    SELECT greatest(localtimestamp, max("date$") + interval '1 day') INTO doc."date$" FROM demo_stock_document;
    doc."posted$" := true;
    doc."is_deleted$" := false;
    CALL a_call_save_obj(actor, result, doc);
    IF result.failed OR NOT EXISTS (SELECT FROM demo_sku_stock WHERE "recorder$" = doc."ref$") THEN
        RAISE EXCEPTION 'Posting a copy must create movements: %', result.msg;
    END IF;
    stale := doc;
    doc."is_deleted$" := true;
    CALL a_call_save_obj(actor, result, doc);
    IF result.failed OR doc."posted$" OR NOT doc."is_deleted$" OR
        EXISTS (SELECT FROM demo_sku_stock WHERE "recorder$" = doc."ref$") THEN
        RAISE EXCEPTION 'Marking must cancel posting and remove movements: %', result.msg;
    END IF;
    doc."posted$" := true;
    CALL a_call_save_obj(actor, result, doc);
    IF NOT result.failed OR array_to_string(result.msg, ' ') NOT LIKE '%marked for deletion cannot be posted%' THEN
        RAISE EXCEPTION 'Subsequent post must be rejected: %', result.msg;
    END IF;
    result := NULL; result.failed := false;
    doc."posted$" := false;
    doc."is_deleted$" := false;
    CALL a_call_save_obj(actor, result, doc);
    IF result.failed OR doc."posted$" OR doc."is_deleted$" THEN RAISE EXCEPTION 'Unmark failed: %', result.msg; END IF;
    CALL a_call_delete_obj(actor, result, stale, removed);
    IF NOT result.failed OR removed THEN RAISE EXCEPTION 'Stale physical deletion was accepted'; END IF;
    result := NULL; result.failed := false;
    CALL a_call_delete_obj(actor, result, doc, removed);
    IF result.failed OR NOT removed OR EXISTS (SELECT FROM demo_stock_document WHERE "ref$" = doc."ref$") THEN
        RAISE EXCEPTION 'Authorized fresh deletion failed: %', result.msg;
    END IF;
END;
$commands$;
ROLLBACK;
