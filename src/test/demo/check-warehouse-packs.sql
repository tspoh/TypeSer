-- Run with psql on a fresh, published copy of the public template.
-- This volume check commits each batch just as separate form requests would.
\set ON_ERROR_STOP on
SET search_path = demo_typeser, pg_temp;
SET typeser.environment = 'dev';
DO $guard$
DECLARE
    total_docs integer;
BEGIN
    total_docs := (SELECT count(*) FROM demo_purchase_receipt)
                + (SELECT count(*) FROM demo_sales_invoice)
                + (SELECT count(*) FROM demo_stock_transfer)
                + (SELECT count(*) FROM demo_stock_write_off)
                + (SELECT count(*) FROM demo_warehouse_audit)
                + (SELECT count(*) FROM demo_minimum_stock);
    IF current_database() <> 'warehouse_verification' OR EXISTS (SELECT FROM demo_stock_pack_progress)
        OR total_docs <> 16 THEN
        RAISE EXCEPTION 'Use a freshly published, disposable warehouse_verification database (found % docs)', total_docs;
    END IF;
END;
$guard$;

\ir check-warehouse-pack-access.sql

CREATE PROCEDURE pg_temp.load_pack(pack_name text, max_batches integer, restart boolean DEFAULT false) LANGUAGE plpgsql AS $load$
DECLARE
    ctx a_ctx;
    req demo_stock_pack_input;
    reply demo_stock_pack_result;
    result a_result;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email = '1@localhost';
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := a_runtime_site_ref(2::smallint);
    ctx.is_debug := true;
    SELECT ref$ INTO STRICT req.pack$ FROM demo_stock_pack_size WHERE predefined_name$ = pack_name;
    FOR batch IN 1..max_batches LOOP
        CALL a_set_user_context(ctx);
        result.failed := false;
        req.restart_minimums$ := restart AND batch = 1;
        CALL event_demo_stock_pack_load(ctx, req, result, reply);
        IF result.failed THEN RAISE EXCEPTION '%', result.msg; END IF;
        COMMIT;
        EXIT WHEN CASE WHEN pack_name = 'large$' THEN reply.large_kinds$ = 20 AND reply.counterparties$ = 66 AND reply.documents$ = 10000 AND reply.minimum_documents$ = 6300
                       ELSE reply.small_kinds$ = 20 AND reply.counterparties$ = 66 AND reply.documents$ >= 40 AND reply.minimum_documents$ >= 105 END;
    END LOOP;
END;
$load$;

DO $access$
DECLARE ctx a_ctx; req demo_stock_pack_input; reply demo_stock_pack_result; result a_result;
BEGIN
    ctx.current_user_ref := a_uuid_v7('0001');
    ctx.real_user_ref := ctx.current_user_ref;
    result.failed := false;
    CALL event_demo_stock_pack_status(ctx, req, result, reply);
    IF result.failed OR reply.can_load$ OR reply.documents$ <> 0 THEN RAISE EXCEPTION 'Unexpected guest status'; END IF;
    SELECT ref$ INTO STRICT req.pack$ FROM demo_stock_pack_size WHERE predefined_name$ = 'large$';
    CALL event_demo_stock_pack_load(ctx, req, result, reply);
    IF NOT result.failed OR EXISTS (SELECT FROM demo_stock_pack_progress) THEN RAISE EXCEPTION 'Guest could load a pack'; END IF;
END;
$access$;

CREATE FUNCTION pg_temp.check_minimums(expected_docs int, expected_skus int) RETURNS void LANGUAGE plpgsql AS $check$
DECLARE
    item_count integer := (SELECT count(*) FROM demo_sku WHERE NOT is_group$);
    warehouses integer := 0;
    w record;
BEGIN
    IF (SELECT count(*) FROM demo_stock_pack_object WHERE source_key LIKE 'minimum/%') <> expected_docs
        OR (SELECT count(*) FROM demo_sku_minimum) <> expected_docs * 9 + 3
        OR (SELECT count(*) FROM demo_sku_minimum$slice_last) <> 7 * expected_skus + 3
        OR EXISTS (SELECT FROM demo_sku_minimum WHERE active$ GROUP BY warehouse$,sku$,period$::date HAVING count(*) > 1)
        THEN RAISE EXCEPTION 'Minimum document, history, current slice or period uniqueness mismatch'; END IF;
    FOR w IN
        WITH dates AS (
            SELECT d.warehouse$,count(*) AS docs,count(DISTINCT date$::date) AS days
            FROM demo_minimum_stock d JOIN demo_stock_pack_object o ON o.object_ref = d.ref$
            WHERE o.source_key LIKE 'minimum/%' AND d.posted$ AND cardinality(d.lines$) = 9 GROUP BY d.warehouse$
        )
        SELECT dates.*,count(*) AS covered,count(*) FILTER (WHERE coalesce(b.quantity$,0)<m.minimum$) AS low
        FROM dates JOIN demo_sku_minimum$slice_last m USING(warehouse$)
        LEFT JOIN demo_sku_stock$balance b ON b.warehouse$=m.warehouse$ AND b.sku$=m.sku$ AND b.period$=timestamp '3999-11-01'
        GROUP BY dates.warehouse$,dates.docs,dates.days
    LOOP
        warehouses := warehouses + 1;
        IF w.docs <> expected_docs / 7 OR w.days < 3 OR w.covered::numeric / item_count NOT BETWEEN 0.70 AND 0.80
           OR w.low NOT BETWEEN 1 AND w.covered-1 THEN RAISE EXCEPTION 'Invalid warehouse coverage: %',w; END IF;
    END LOOP;
    IF warehouses <> 7 THEN RAISE EXCEPTION 'Expected minima on all seven warehouses'; END IF;
    IF EXISTS (
        SELECT FROM demo_sku_minimum m JOIN demo_stock_pack_object o ON o.object_ref=m.recorder$
        WHERE o.source_key LIKE 'minimum/%' GROUP BY warehouse$,sku$ HAVING count(DISTINCT period$) <> 3
    ) THEN RAISE EXCEPTION 'Each covered pack SKU must have three dated reviews'; END IF;
END $check$;

CALL pg_temp.load_pack('small$', 4);
CALL pg_temp.load_pack('small$', 45);
CALL pg_temp.load_pack('small$', 1);
DO $small$
DECLARE
    total_docs integer;
BEGIN
    total_docs := (SELECT count(*) FROM demo_purchase_receipt)
                + (SELECT count(*) FROM demo_sales_invoice)
                + (SELECT count(*) FROM demo_stock_transfer)
                + (SELECT count(*) FROM demo_stock_write_off)
                + (SELECT count(*) FROM demo_warehouse_audit)
                + (SELECT count(*) FROM demo_minimum_stock);
    IF (SELECT count(*) FROM demo_stock_pack_object WHERE source_key LIKE 'sku/%') <> 60
        OR (SELECT count(*) FROM demo_stock_pack_object WHERE source_key LIKE 'counterparty/%') <> 66
        OR total_docs <> 161
        OR (SELECT count(*) FROM demo_warehouse WHERE NOT is_group$ AND public$) <> 5
        OR (SELECT count(*) FROM demo_warehouse WHERE NOT is_group$ AND NOT public$) <> 2 THEN RAISE EXCEPTION 'Small pack totals (docs=%)', total_docs; END IF;
END;
$small$;
SELECT pg_temp.check_minimums(105,45);
CREATE TEMP TABLE small_minimums AS SELECT d.ref$,d.code$,d.date$,d.warehouse$,d.lines$ FROM demo_minimum_stock d
    JOIN demo_stock_pack_object o ON o.object_ref=d.ref$ WHERE o.source_key LIKE 'minimum/%';
-- Unpost one generated sheet through the same document write path as a user.
DO $unpost$
DECLARE ctx a_ctx; doc demo_minimum_stock; result a_result;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(ctx);
    SELECT d.* INTO STRICT doc FROM demo_minimum_stock d JOIN demo_stock_pack_object o ON o.object_ref=d.ref$ WHERE o.source_key='minimum/1';
    doc.posted$ := false;
    CALL a_call_save_obj(ctx,result,doc);
    IF result.failed OR EXISTS (SELECT FROM demo_sku_minimum WHERE recorder$=doc.ref$) THEN RAISE EXCEPTION 'Unpost fixture: %',result.msg; END IF;
END $unpost$;
CALL pg_temp.load_pack('small$', 1, true);
DO $$ BEGIN IF (SELECT minimum_documents FROM demo_stock_pack_progress) <> 8 THEN RAISE EXCEPTION 'Rebuild must be batched'; END IF; END $$;
CALL pg_temp.load_pack('small$', 14);
SELECT pg_temp.check_minimums(105,45);
DO $$ BEGIN IF EXISTS (SELECT * FROM small_minimums EXCEPT SELECT ref$,code$,date$,warehouse$,lines$ FROM demo_minimum_stock)
    THEN RAISE EXCEPTION 'Rebuilding changed the identities or contents of the minimum documents'; END IF; END $$;
-- Preserve a real user edit through the small-to-large upgrade and repeated requests.
CREATE TEMP TABLE original_item AS SELECT s.* FROM demo_sku s JOIN demo_stock_pack_object o
    ON s.ref$ = o.object_ref WHERE source_key = 'sku/1';
UPDATE demo_sku SET description$ = 'My own flour label' WHERE ref$ IN (SELECT ref$ FROM original_item);
-- Separate top-level calls let PostgreSQL report activity and vacuum churn between requests.
SELECT $$CALL pg_temp.load_pack('large$', 1)$$
FROM generate_series(1, 20 + ceil((10000 - 40) / 8.0)::integer + ceil((6300 - 105) / 8.0)::integer)
\gexec
CALL pg_temp.load_pack('large$', 1);
CALL pg_temp.load_pack('small$', 1);

SELECT pg_temp.check_minimums(6300,2700);
DO $large$
DECLARE
    pack_rows integer; min_lines integer; max_lines integer; kind_count integer; minimum integer; maximum integer;
    total_docs integer; pack_start timestamp;
    ctx a_ctx; res a_result; wl_in demo_walkthrough_input; wl_out demo_walkthrough_result;
BEGIN
    SELECT start_date INTO STRICT pack_start FROM demo_stock_pack_progress WHERE singleton;
    total_docs := (SELECT count(*) FROM demo_purchase_receipt)
                + (SELECT count(*) FROM demo_sales_invoice)
                + (SELECT count(*) FROM demo_stock_transfer)
                + (SELECT count(*) FROM demo_stock_write_off)
                + (SELECT count(*) FROM demo_warehouse_audit)
                + (SELECT count(*) FROM demo_minimum_stock);
    IF (SELECT documents FROM demo_stock_pack_progress WHERE singleton) <> 10000
      OR total_docs <> 16316 THEN RAISE EXCEPTION 'Large pack document count: %', total_docs; END IF;
    IF (SELECT payments FROM demo_stock_pack_progress WHERE singleton) <> 3100
      OR (SELECT count(*) FROM demo_payment WHERE date$ >= pack_start AND posted$) <> 3100 THEN
      RAISE EXCEPTION 'Large pack payment count mismatch'; END IF;
    IF NOT EXISTS (SELECT FROM original_item a JOIN demo_sku s USING (ref$) WHERE s.description$ = 'My own flour label' AND s.code$ = a.code$)
       THEN RAISE EXCEPTION 'Upgrade overwrote a user edit'; END IF;
    SELECT count(*), min(n), max(n) INTO kind_count, minimum, maximum FROM (
        SELECT s.kind$, count(*) AS n FROM demo_stock_pack_object o JOIN demo_sku s ON s.ref$ = o.object_ref
        WHERE o.source_key LIKE 'sku/%' GROUP BY s.kind$
        HAVING count(DISTINCT s.parent$) = 3 AND count(DISTINCT s.description$) = count(*)
    ) kinds;
    IF (kind_count, minimum, maximum) <> (20, 180, 180) THEN RAISE EXCEPTION 'Kinds, parents or distinct names'; END IF;
    SELECT sum(line_cnt), min(line_cnt), max(line_cnt) INTO pack_rows, min_lines, max_lines FROM (
        SELECT cardinality(lines$) AS line_cnt FROM demo_purchase_receipt WHERE date$ >= pack_start
        UNION ALL SELECT cardinality(lines$) FROM demo_sales_invoice WHERE date$ >= pack_start
        UNION ALL SELECT cardinality(lines$) FROM demo_stock_transfer WHERE date$ >= pack_start
        UNION ALL SELECT cardinality(lines$) FROM demo_stock_write_off WHERE date$ >= pack_start
        UNION ALL SELECT cardinality(lines$) FROM demo_warehouse_audit WHERE date$ >= pack_start
    ) all_docs;
    IF min_lines <> 5 OR max_lines <> 10 OR pack_rows NOT BETWEEN 70000 AND 80000 THEN RAISE EXCEPTION 'Document lines'; END IF;
    IF (SELECT count(*) FROM demo_purchase_receipt WHERE posted$ AND date$ >= pack_start) <> 2000
        OR (SELECT count(*) FROM demo_sales_invoice WHERE posted$ AND date$ >= pack_start) <> 2000
        OR (SELECT count(*) FROM demo_stock_transfer WHERE posted$ AND date$ >= pack_start) <> 2000
        OR (SELECT count(*) FROM demo_stock_write_off WHERE posted$ AND date$ >= pack_start) <> 2000
        OR (SELECT count(*) FROM demo_warehouse_audit WHERE posted$ AND date$ >= pack_start) <> 2000
        OR (SELECT count(DISTINCT m.warehouse$) FROM demo_sku_stock m WHERE m.active$ AND m.period$ >= pack_start) <> 5
        OR EXISTS (SELECT FROM demo_sku_stock$balance WHERE quantity$ < 0)
        OR EXISTS (SELECT FROM demo_sku_cost$balance WHERE cost$ < 0)
        OR EXISTS (SELECT FROM demo_settlement$balance WHERE amount$ < 0)
        THEN RAISE EXCEPTION 'Posting counts, warehouses, or negative stock/cost/settlement balance'; END IF;
    IF EXISTS (
        WITH expected AS (
            SELECT d.ref$::uuid AS recorder, d.warehouse$::uuid AS wh, l.sku$::uuid AS sku, l.quantity$::numeric AS delta
            FROM demo_purchase_receipt d, unnest(d.lines$) l WHERE d.date$ >= pack_start AND d.posted$
            UNION ALL
            SELECT d.ref$::uuid, d.warehouse$::uuid, l.sku$::uuid, -l.quantity$::numeric
            FROM demo_sales_invoice d, unnest(d.lines$) l WHERE d.date$ >= pack_start AND d.posted$
            UNION ALL
            SELECT d.ref$::uuid, d.warehouse$::uuid, l.sku$::uuid, -l.quantity$::numeric
            FROM demo_stock_transfer d, unnest(d.lines$) l WHERE d.date$ >= pack_start AND d.posted$
            UNION ALL
            SELECT d.ref$::uuid, d.destination$::uuid, l.sku$::uuid, l.quantity$::numeric
            FROM demo_stock_transfer d, unnest(d.lines$) l WHERE d.date$ >= pack_start AND d.posted$
            UNION ALL
            SELECT d.ref$::uuid, d.warehouse$::uuid, l.sku$::uuid, -l.quantity$::numeric
            FROM demo_stock_write_off d, unnest(d.lines$) l WHERE d.date$ >= pack_start AND d.posted$
            UNION ALL
            SELECT d.ref$::uuid, d.warehouse$::uuid, l.sku$::uuid, (l.actual$ - l.plan$)::numeric
            FROM demo_warehouse_audit d, unnest(d.lines$) l WHERE d.date$ >= pack_start AND d.posted$ AND l.actual$ <> l.plan$
        ), actual AS (
            SELECT m.recorder$::uuid AS recorder, m.warehouse$::uuid AS wh, m.sku$::uuid AS sku,
                   CASE WHEN m.is_debit$ THEN m.quantity$::numeric ELSE -m.quantity$::numeric END AS delta
            FROM demo_sku_stock m WHERE m.active$ AND m.period$ >= pack_start
        )
        (TABLE expected EXCEPT ALL TABLE actual) UNION ALL (TABLE actual EXCEPT ALL TABLE expected)
    ) THEN RAISE EXCEPTION 'Register movements disagree with the posted lines'; END IF;
    IF EXISTS (SELECT FROM demo_stock_pack_object o JOIN demo_sku s ON s.ref$ = o.object_ref
        JOIN demo_sku_kind_property a ON a.owner$ = s.kind$ LEFT JOIN demo_sku_value v ON v.sku$ = s.ref$ AND v.property$ = a.property$
        WHERE o.source_key LIKE 'sku/%' AND v.sku$ IS NULL) THEN RAISE EXCEPTION 'Missing applicable property'; END IF;
    IF NOT EXISTS (SELECT FROM demo_sku s JOIN demo_sku_value v ON v.sku$ = s.ref$ JOIN demo_sku_property p ON p.ref$ = v.property$
        WHERE s.description$ = 'USB-C 100cm nylon' AND p.description$ = 'Cable length (cm)' AND (v.value$).n = 100)
       OR NOT EXISTS (SELECT FROM demo_sku s JOIN demo_sku_value v ON v.sku$ = s.ref$ JOIN demo_sku_property p ON p.ref$ = v.property$
        WHERE s.description$ = 'Coffee CO 250g med' AND p.description$ = 'Roast level' AND (v.value$).s = 'Medium')
       OR NOT EXISTS (SELECT FROM demo_sku s JOIN demo_sku_value v ON v.sku$ = s.ref$ JOIN demo_sku_property p ON p.ref$ = v.property$
        WHERE s.description$ = 'Shipping 3kg S box' AND p.description$ = 'Rated payload (kg)' AND (v.value$).n = 3)
       OR NOT EXISTS (SELECT FROM demo_sku s JOIN demo_sku_value v ON v.sku$ = s.ref$ JOIN demo_sku_property p ON p.ref$ = v.property$
        WHERE s.description$ = 'M4×60 pan screw' AND p.description$ = 'Screw length (mm)' AND (v.value$).n = 60)
       THEN RAISE EXCEPTION 'Typed characteristics disagree with SKU labels'; END IF;
    IF (SELECT array_agg(quantity ORDER BY code) FROM (
        SELECT w.code$ AS code, sum(CASE WHEN m.is_debit$ THEN m.quantity$ ELSE -m.quantity$ END) AS quantity
        FROM demo_sku_stock m JOIN demo_sku s ON s.ref$ = m.sku$ JOIN demo_warehouse w ON w.ref$ = m.warehouse$
        WHERE s.predefined_name$ = 'oats$' AND m.active$ GROUP BY w.code$) qty) IS DISTINCT FROM ARRAY[18,71,20]::numeric[]
       THEN RAISE EXCEPTION 'The walkthrough stock changed'; END IF;
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email = '1@localhost';
    ctx.real_user_ref := ctx.current_user_ref; ctx.site := a_runtime_site_ref(2::smallint); ctx.is_debug := true;
    CALL a_set_user_context(ctx);
    wl_in.anchor$ := 'jan-2025'; res.failed := false; res.msg := '{}';
    CALL event_demo_walkthrough_links(ctx, wl_in, res, wl_out);
    IF res.failed OR wl_out.inventory_value$ <> 1550 OR wl_out.receivable$ <> 100 OR wl_out.payable$ <> 760
       OR wl_out.gross_profit$ <> 136 OR wl_out.net_profit$ <> 90 THEN
       RAISE EXCEPTION 'January 2025 control scenario drifted after large pack: %', to_jsonb(wl_out); END IF;
    RAISE NOTICE 'Verified 20 kinds, 3600 SKUs, 66 counterparties, 5 movement warehouses, 10000 trading documents, 3100 payments, % lines; 6300 minimum documents across 7 warehouses.', pack_rows;
END;
$large$;
UPDATE demo_sku s SET description$ = original.description$ FROM original_item original WHERE s.ref$ = original.ref$;
