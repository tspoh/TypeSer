-- Publish the task template in a dedicated warehouse_verification database before running.
BEGIN;
SET LOCAL search_path = demo_typeser, pg_temp;
SET LOCAL client_min_messages = warning;

CREATE FUNCTION pg_temp.stock_at(ctx a_ctx, warehouse uuid, sku uuid, audit uuid DEFAULT NULL)
RETURNS numeric LANGUAGE plpgsql AS $balance$
DECLARE
    selection demo_stock_balance_input;
    reply demo_stock_balance_result;
    result a_result;
    quantity numeric;
BEGIN
    selection.warehouse$ := warehouse;
    selection.audit$ := audit;
    result.failed := false;
    CALL event_demo_stock_balance(ctx, selection, result, reply);
    IF result.failed THEN RAISE EXCEPTION 'Balance lookup: %', result.msg; END IF;
    SELECT quantity$ INTO STRICT quantity FROM unnest(reply.rows$) WHERE sku$ = sku AND NOT folder_row$;
    RETURN quantity;
END;
$balance$;

DO $verify$
DECLARE
    ctx a_ctx;
    result a_result;
    north uuid;
    south uuid;
    carton uuid;
    tea uuid;
    oats uuid;
    baseline numeric;
    other_baseline numeric;
    receipt demo_purchase_receipt;
    pr_line demo_purchase_receipt_line;
    transfer_doc demo_stock_transfer;
    tr_line demo_stock_transfer_line;
    audit_doc demo_warehouse_audit;
    au_line demo_warehouse_audit_line;
    expense demo_sales_invoice;
    si_line demo_sales_invoice_line;
    first_code text;
    administrator uuid;
    clerk uuid := a_uuid_v7('0001');
    second_clerk uuid := a_uuid_v7('0001');
    staff demo_stock_access;
    grant_row demo_stock_access;
    sku demo_sku;
    kind demo_sku_kind;
    prop demo_sku_property;
    assignment demo_sku_kind_property;
    stored_value demo_sku_value;
    values_to_save demo_sku_value[];
    request jsonb;
    response jsonb;
    sku_type uuid;
BEGIN
    IF current_database() <> 'warehouse_verification' THEN RAISE EXCEPTION 'Use a disposable warehouse_verification database'; END IF;
    SELECT id INTO STRICT administrator FROM a_auth_user WHERE dba AND email = '1@localhost';
    ctx.real_user_ref := administrator;
    ctx.current_user_ref := administrator;
    ctx.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(ctx);
    result.failed := false;
    SELECT ref$ INTO STRICT north FROM demo_warehouse WHERE predefined_name$ = 'north$';
    SELECT ref$ INTO STRICT south FROM demo_warehouse WHERE predefined_name$ = 'south$';
    SELECT ref$ INTO STRICT carton FROM demo_sku WHERE predefined_name$ = 'carton$';
    SELECT ref$ INTO STRICT tea FROM demo_sku WHERE predefined_name$ = 'tea$';
    SELECT ref$ INTO STRICT oats FROM demo_sku WHERE predefined_name$ = 'oats$';
    baseline := pg_temp.stock_at(ctx, north, carton);
    other_baseline := pg_temp.stock_at(ctx, south, carton);

    pr_line := NULL; pr_line.sku$ := carton; pr_line.quantity$ := 10.125; pr_line.price$ := 2; pr_line.amount$ := 20.25;
    receipt := NULL; receipt.date$ := timestamp '2040-01-01 09:00'; receipt.warehouse$ := north;
    receipt.supplier$ := (SELECT ref$ FROM demo_counterparty WHERE predefined_name$ = 'meadow_foods$');
    receipt.posted$ := false; receipt.is_deleted$ := false; receipt.lines$ := ARRAY[pr_line];
    CALL a_call_save_obj(ctx, result, receipt);
    IF result.failed OR receipt.code$ !~ '^NTH[0-9]{6}$' OR EXISTS (SELECT FROM demo_sku_stock WHERE recorder$ = receipt.ref$)
        THEN RAISE EXCEPTION 'Draft receipt and prefix: %', result.msg; END IF;
    first_code := receipt.code$;
    receipt.posted$ := true;
    CALL a_call_save_obj(ctx, result, receipt);
    IF result.failed OR pg_temp.stock_at(ctx, north, carton) <> baseline + 10.125 THEN RAISE EXCEPTION 'Receipt: %', result.msg; END IF;
    pr_line.quantity$ := 12.125; pr_line.amount$ := 24.25; receipt.lines$ := ARRAY[pr_line];
    CALL a_call_save_obj(ctx, result, receipt);
    IF result.failed OR receipt.code$ <> first_code OR pg_temp.stock_at(ctx, north, carton) <> baseline + 12.125
        OR (SELECT count(*) FROM demo_sku_stock WHERE recorder$ = receipt.ref$) <> 1 THEN RAISE EXCEPTION 'Repost must replace movements'; END IF;

    transfer_doc := NULL; transfer_doc.date$ := receipt.date$ + interval '1 hour';
    transfer_doc.warehouse$ := north; transfer_doc.destination$ := south;
    transfer_doc.posted$ := true; transfer_doc.is_deleted$ := false;
    tr_line := NULL; tr_line.sku$ := carton; tr_line.quantity$ := 3.125; transfer_doc.lines$ := ARRAY[tr_line];
    CALL a_call_save_obj(ctx, result, transfer_doc);
    IF result.failed OR transfer_doc.code$ !~ '^TBW[0-9]{6}$' OR pg_temp.stock_at(ctx, north, carton) <> baseline + 9
        OR pg_temp.stock_at(ctx, south, carton) <> other_baseline + 3.125 THEN RAISE EXCEPTION 'Two-sided transfer: %', result.msg; END IF;
    transfer_doc.destination$ := north;
    CALL a_call_save_obj(ctx, result, transfer_doc);
    IF NOT result.failed OR pg_temp.stock_at(ctx, south, carton) <> other_baseline + 3.125 THEN RAISE EXCEPTION 'Invalid transfer changed stock'; END IF;
    result.failed := false; result.msg := '{}'; transfer_doc.destination$ := south;
    transfer_doc.posted$ := false;
    CALL a_call_save_obj(ctx, result, transfer_doc);
    IF result.failed OR pg_temp.stock_at(ctx, south, carton) <> other_baseline OR pg_temp.stock_at(ctx, north, carton) <> baseline + 12.125
        THEN RAISE EXCEPTION 'Unposting must clear both sides: %', result.msg; END IF;

    expense := NULL; expense.date$ := receipt.date$ + interval '2 hours'; expense.warehouse$ := north;
    expense.customer$ := (SELECT ref$ FROM demo_counterparty WHERE predefined_name$ = 'northside_bakery$');
    expense.posted$ := true; expense.is_deleted$ := false;
    si_line := NULL; si_line.sku$ := carton; si_line.quantity$ := 13; si_line.price$ := 4; si_line.amount$ := 52;
    expense.lines$ := ARRAY[si_line];
    CALL a_call_save_obj(ctx, result, expense);
    IF NOT result.failed OR pg_temp.stock_at(ctx, north, carton) <> baseline + 12.125 THEN RAISE EXCEPTION 'Negative stock must be rejected'; END IF;
    result.failed := false; result.msg := '{}'; si_line.quantity$ := 5; si_line.amount$ := 20; expense.lines$ := ARRAY[si_line];
    CALL a_call_save_obj(ctx, result, expense);
    IF result.failed OR pg_temp.stock_at(ctx, north, carton) <> baseline + 7.125 THEN RAISE EXCEPTION 'Sales invoice within stock: %', result.msg; END IF;
    audit_doc := NULL; audit_doc.date$ := receipt.date$ + interval '3 hours'; audit_doc.warehouse$ := north;
    audit_doc.posted$ := true; audit_doc.is_deleted$ := false;
    au_line := NULL; au_line.sku$ := carton; au_line.plan$ := pg_temp.stock_at(ctx, north, carton);
    au_line.actual$ := 4; au_line.surplus_price$ := 0; audit_doc.lines$ := ARRAY[au_line];
    CALL a_call_save_obj(ctx, result, audit_doc);
    IF result.failed OR pg_temp.stock_at(ctx, north, carton) <> 4 OR pg_temp.stock_at(ctx, north, carton, audit_doc.ref$) <> au_line.plan$
        THEN RAISE EXCEPTION 'Audit variance or plan refill: %', result.msg; END IF;
    expense.posted$ := false;
    CALL a_call_save_obj(ctx, result, expense);
    IF NOT result.failed OR pg_temp.stock_at(ctx, north, carton) <> 4 THEN RAISE EXCEPTION 'A posted audit must protect earlier movements'; END IF;
    result.failed := false; result.msg := '{}';
    audit_doc.is_deleted$ := true;
    CALL a_call_save_obj(ctx, result, audit_doc);
    IF result.failed OR audit_doc.posted$ OR pg_temp.stock_at(ctx, north, carton) <> au_line.plan$ THEN RAISE EXCEPTION 'Marking audit: %', result.msg; END IF;

    INSERT INTO a_auth_user(id, email, name_from_vendor, version) VALUES (clerk, 'stock-clerk@example.test', 'Warehouse clerk', 0);
    grant_row.description$ := 'stock-clerk@example.test'; grant_row.catalogs$ := true; grant_row.documents$ := false;
    grant_row.group$ := false; grant_row.members$ := '{}'; grant_row.all_warehouses$ := true; grant_row.warehouses$ := '{}';
    CALL a_call_save_obj(ctx, result, grant_row);
    IF result.failed OR grant_row.account$ <> clerk THEN RAISE EXCEPTION 'Warehouse grant: %', result.msg; END IF;
    ctx.current_user_ref := clerk; ctx.real_user_ref := clerk; CALL a_set_user_context(ctx);
    CALL a_call_save_obj(ctx, result, receipt);
    IF NOT result.failed THEN RAISE EXCEPTION 'Catalog permission must not grant document writes'; END IF;
    result.failed := false; result.msg := '{}';
    kind.description$ := 'Verification item kind';
    CALL a_call_save_obj(ctx, result, kind);
    SELECT * INTO STRICT sku FROM demo_sku WHERE ref$ = carton;
    sku.kind$ := kind.ref$;
    CALL a_call_save_obj(ctx, result, sku);
    SELECT * INTO STRICT prop FROM demo_sku_property WHERE predefined_name$ = 'origin$';
    assignment.description$ := 'Origin'; assignment.owner$ := kind.ref$; assignment.property$ := prop.ref$;
    CALL a_call_save_obj(ctx, result, assignment);
    IF result.failed THEN RAISE EXCEPTION 'Create item kind and assign property: %', result.msg; END IF;
    stored_value.sku$ := carton; stored_value.property$ := prop.ref$; stored_value.value$.s := 'Canada';
    values_to_save := ARRAY[stored_value];
    CALL a_call_save_info_register(ctx, result, values_to_save);
    IF result.failed THEN RAISE EXCEPTION 'Save typed SKU property: %', result.msg; END IF;
    SELECT (repeat('0', 28) || right(id, 4))::uuid INTO STRICT sku_type FROM a_type_map WHERE t_typ = 't' AND type_name = 'demo_sku';
    request := jsonb_build_object('1', sku_type, '2', carton, '3', kind.ref$);
    CALL a_call_www_characteristics(ctx, result, request, response);
    IF result.failed OR jsonb_array_length(response->'1') <> 1 OR response #>> '{1,0,1}' <> prop.ref$::text
        OR response #>> '{1,0,4,1}' IS DISTINCT FROM 'Canada' THEN RAISE EXCEPTION 'Reopened SKU values: % %', response, result.msg; END IF;
    IF NOT EXISTS (SELECT FROM demo_sku_value WHERE sku$ = tea AND (value$).b IS TRUE)
        OR NOT EXISTS (SELECT FROM demo_sku_value WHERE sku$ = oats AND (value$).n = 180) THEN RAISE EXCEPTION 'Sample property branches'; END IF;
    grant_row.documents$ := true;
    CALL a_call_save_obj(ctx, result, grant_row);
    IF NOT result.failed THEN RAISE EXCEPTION 'A clerk must not grant themselves document rights'; END IF;
    result.failed := false; result.msg := '{}';
    ctx.current_user_ref := administrator; ctx.real_user_ref := administrator; CALL a_set_user_context(ctx);
    grant_row.catalogs$ := false;
    CALL a_call_save_obj(ctx, result, grant_row);
    IF result.failed THEN RAISE EXCEPTION 'Change warehouse grant: %', result.msg; END IF;
    ctx.current_user_ref := clerk; ctx.real_user_ref := clerk; CALL a_set_user_context(ctx);
    CALL a_call_save_obj(ctx, result, receipt);
    IF result.failed THEN RAISE EXCEPTION 'Document-only writer: %', result.msg; END IF;
    CALL a_call_save_obj(ctx, result, kind);
    IF NOT result.failed THEN RAISE EXCEPTION 'Document permission must not grant catalog writes'; END IF;
    result.failed := false; result.msg := '{}';
    ctx.current_user_ref := administrator; ctx.real_user_ref := administrator; CALL a_set_user_context(ctx);
    INSERT INTO a_auth_user(id, email, name_from_vendor, version) VALUES (second_clerk, 'second-clerk@example.test', 'Second clerk', 0);
    staff.group$ := true; staff.description$ := 'Catalog editors'; staff.catalogs$ := true; staff.documents$ := false;
    staff.members$ := ARRAY[clerk, second_clerk]; staff.all_warehouses$ := true; staff.warehouses$ := '{}';
    CALL a_call_save_obj(ctx, result, staff);
    IF result.failed OR NOT demo_stock_can_edit(clerk, false) OR NOT demo_stock_can_edit(second_clerk, false)
        OR demo_stock_can_edit(second_clerk, true) THEN RAISE EXCEPTION 'Shared group permissions: %', result.msg; END IF;
    staff.members$ := ARRAY[second_clerk];
    CALL a_call_save_obj(ctx, result, staff);
    IF result.failed OR demo_stock_can_edit(clerk, false) OR NOT demo_stock_can_edit(clerk, true)
        THEN RAISE EXCEPTION 'Group removal must preserve individual permissions: %', result.msg; END IF;
END;
$verify$;

ROLLBACK;
