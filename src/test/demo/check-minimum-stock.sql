-- Run against a locally published demo_typeser. All test documents are rolled back.
BEGIN;
SET LOCAL search_path = demo_typeser, pg_temp;
SET LOCAL plpgsql.check_asserts = on;
SET LOCAL client_min_messages = warning;
DO $test$
DECLARE
    ctx a_ctx;
    result a_result;
    doc demo_minimum_stock;
    other demo_minimum_stock;
    future_doc demo_minimum_stock;
    line demo_minimum_stock_line;
    north uuid := (SELECT ref$ FROM demo_warehouse WHERE predefined_name$ = 'north$');
    south uuid := (SELECT ref$ FROM demo_warehouse WHERE predefined_name$ = 'south$');
    sku uuid := (SELECT ref$ FROM demo_sku WHERE predefined_name$ = 'carton$');
    day1 timestamp := timestamp '2097-06-11 15:30';
    before_balance numeric;
    at_day numeric;
    slice_rows demo_sku_minimum[];
    shape regtype;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email = '1@localhost';
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(ctx);
    result.failed := false;
    SELECT quantity$ INTO before_balance FROM demo_sku_stock$balance WHERE warehouse$ = north AND sku$ = sku;

    doc.date$ := day1;
    doc.warehouse$ := north;
    doc.posted$ := false;
    doc.is_deleted$ := false;
    line.sku$ := sku;
    line.minimum$ := 7.5;
    doc.lines$ := ARRAY[line];
    CALL a_call_save_obj(ctx, result, doc);
    ASSERT NOT result.failed AND NOT EXISTS (SELECT FROM demo_sku_minimum WHERE recorder$ = doc.ref$), 'Draft';
    doc.posted$ := true;
    CALL a_call_save_obj(ctx, result, doc);
    ASSERT NOT result.failed AND (SELECT count(*) FROM demo_sku_minimum WHERE recorder$ = doc.ref$ AND minimum$ = 7.5 AND period$ = day1::date) = 1, 'Posting at day precision';
    line.minimum$ := 0;
    doc.lines$ := ARRAY[line];
    CALL a_call_save_obj(ctx, result, doc);
    ASSERT NOT result.failed AND (SELECT count(*) FROM demo_sku_minimum WHERE recorder$ = doc.ref$ AND minimum$ = 0) = 1, 'Replace with explicit zero';

    other := doc; other.ref$ := NULL; other.code$ := NULL; other.version$ := 0;
    other.date$ := day1 + interval '1 hour';
    CALL a_call_save_obj(ctx, result, other);
    ASSERT result.failed, 'Second recorder for the same warehouse, SKU and day rejected';
    result.failed := false; result.msg := '{}';
    other.warehouse$ := south;
    CALL a_call_save_obj(ctx, result, other);
    ASSERT NOT result.failed AND (SELECT count(*) FROM demo_sku_minimum WHERE recorder$ = other.ref$ AND warehouse$ = south) = 1, 'Independent warehouse';

    future_doc := doc; future_doc.ref$ := NULL; future_doc.code$ := NULL; future_doc.version$ := 0;
    future_doc.date$ := day1 + interval '1 day'; line.minimum$ := 12; future_doc.lines$ := ARRAY[line];
    CALL a_call_save_obj(ctx, result, future_doc);
    ASSERT NOT result.failed AND (SELECT minimum$ FROM slice_last(NULL::demo_sku_minimum) WHERE warehouse$ = north AND sku$ = sku) = 12, 'Next day is effective';
    -- Use the same typed, warehouse-filtered slice overload as the published SKU stock query.
    SELECT p.proargtypes[2]::regtype INTO STRICT shape FROM pg_proc p
    WHERE p.pronamespace = current_schema()::regnamespace AND p.proname = 'slice_last' AND p.pronargs = 3
        AND p.proargtypes[0] = 'demo_sku_minimum'::regtype
        AND p.proargtypes[1] = '"demo_warehouse$_ref"'::regtype;
    EXECUTE format('SELECT minimum$ FROM slice_last(NULL::demo_sku_minimum, $1::"demo_warehouse$_ref", true::%s) WHERE sku$ = $2', shape)
        INTO STRICT at_day USING north, sku;
    ASSERT at_day = 12, 'Compiled warehouse-filtered slice_last must return latest threshold';
    slice_rows := '{}';
    CALL a_call_read_register_slice_boundary(ctx, result, 'last', day1, NULL, NULL, true,
        jsonb_build_object('1', north, '2', sku), slice_rows);
    ASSERT NOT result.failed AND cardinality(slice_rows) = 1 AND (slice_rows[1]).minimum$ = 0,
        'A later threshold must not affect an earlier day';
    ASSERT (SELECT count(*) FROM demo_sku_stock WHERE recorder$::uuid IN (doc.ref$::uuid,other.ref$::uuid,future_doc.ref$::uuid)) = 0, 'Threshold documents do not post stock movements';
    ASSERT before_balance IS NOT DISTINCT FROM (SELECT quantity$ FROM demo_sku_stock$balance WHERE warehouse$ = north AND sku$ = sku), 'Stock totals preserved';
    future_doc.posted$ := false;
    CALL a_call_save_obj(ctx, result, future_doc);
    ASSERT NOT result.failed AND NOT EXISTS (SELECT FROM demo_sku_minimum WHERE recorder$ = future_doc.ref$)
        AND (SELECT minimum$ FROM slice_last(NULL::demo_sku_minimum) WHERE warehouse$ = north AND sku$ = sku) = 0, 'Unposting restores previous day';
    line.minimum$ := -1; doc.lines$ := ARRAY[line];
    CALL a_call_save_obj(ctx, result, doc);
    ASSERT result.failed, 'Negative minimum rejected';
    result.failed := false; result.msg := '{}';
    line.minimum$ := 1; doc.lines$ := ARRAY[line,line];
    CALL a_call_save_obj(ctx, result, doc);
    ASSERT result.failed AND (SELECT count(*) FROM demo_sku_minimum WHERE recorder$ = doc.ref$ AND minimum$ = 0) = 1, 'Duplicate SKU rejected without partial writes';
END;
$test$;
ROLLBACK;
