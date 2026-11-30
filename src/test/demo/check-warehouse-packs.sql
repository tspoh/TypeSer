-- Run with psql on a fresh, published copy of the public template.
-- This volume check commits each batch just as separate form requests would.
\set ON_ERROR_STOP on
SET search_path = demo_typeser, pg_temp;
SET typeser.environment = 'dev';
DO $guard$
BEGIN
    IF current_database() <> 'warehouse_verification' OR EXISTS (SELECT FROM demo_stock_pack_progress)
        OR (SELECT count(*) FROM demo_stock_document) <> 12 THEN
        RAISE EXCEPTION 'Use a freshly published, disposable warehouse_verification database';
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
        EXIT WHEN CASE WHEN pack_name = 'large$' THEN reply.large_kinds$ = 20 AND reply.documents$ = 10000 AND reply.minimum_documents$ = 6300
                       ELSE reply.small_kinds$ = 20 AND reply.documents$ >= 40 AND reply.minimum_documents$ >= 105 END;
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
            FROM demo_stock_document d JOIN demo_stock_pack_object o ON o.object_ref = d.ref$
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
BEGIN
    IF (SELECT count(*) FROM demo_stock_pack_object WHERE source_key LIKE 'sku/%') <> 60
        OR (SELECT count(*) FROM demo_stock_document) <> 157
        OR (SELECT count(*) FROM demo_warehouse WHERE NOT is_group$ AND public$) <> 5
        OR (SELECT count(*) FROM demo_warehouse WHERE NOT is_group$ AND NOT public$) <> 2 THEN RAISE EXCEPTION 'Small pack totals'; END IF;
END;
$small$;
SELECT pg_temp.check_minimums(105,45);
CREATE TEMP TABLE small_minimums AS SELECT d.ref$,d.code$,d.date$,d.warehouse$,d.lines$ FROM demo_stock_document d
    JOIN demo_stock_pack_object o ON o.object_ref=d.ref$ WHERE o.source_key LIKE 'minimum/%';
-- Unpost one generated sheet through the same document write path as a user.
DO $unpost$
DECLARE ctx a_ctx; doc demo_stock_document; result a_result;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(ctx);
    SELECT d.* INTO STRICT doc FROM demo_stock_document d JOIN demo_stock_pack_object o ON o.object_ref=d.ref$ WHERE o.source_key='minimum/1';
    doc.posted$ := false;
    CALL a_call_save_obj(ctx,result,doc);
    IF result.failed OR EXISTS (SELECT FROM demo_sku_minimum WHERE recorder$=doc.ref$) THEN RAISE EXCEPTION 'Unpost fixture: %',result.msg; END IF;
END $unpost$;
CALL pg_temp.load_pack('small$', 1, true);
DO $$ BEGIN IF (SELECT minimum_documents FROM demo_stock_pack_progress) <> 8 THEN RAISE EXCEPTION 'Rebuild must be batched'; END IF; END $$;
CALL pg_temp.load_pack('small$', 14);
SELECT pg_temp.check_minimums(105,45);
DO $$ BEGIN IF EXISTS (SELECT * FROM small_minimums EXCEPT SELECT ref$,code$,date$,warehouse$,lines$ FROM demo_stock_document)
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
DECLARE pack_rows integer; min_lines integer; max_lines integer; kind_count integer; minimum integer; maximum integer;
BEGIN
    IF (SELECT documents FROM demo_stock_pack_progress WHERE singleton) <> 10000
      OR (SELECT count(*) FROM demo_stock_document) <> 16312 THEN RAISE EXCEPTION 'Large pack document count'; END IF;
    IF NOT EXISTS (SELECT FROM original_item a JOIN demo_sku s USING (ref$) WHERE s.description$ = 'My own flour label' AND s.code$ = a.code$)
       THEN RAISE EXCEPTION 'Upgrade overwrote a user edit'; END IF;
    SELECT count(*), min(n), max(n) INTO kind_count, minimum, maximum FROM (
        SELECT s.kind$, count(*) AS n FROM demo_stock_pack_object o JOIN demo_sku s ON s.ref$ = o.object_ref
        WHERE o.source_key LIKE 'sku/%' GROUP BY s.kind$
        HAVING count(DISTINCT s.parent$) = 3 AND count(DISTINCT s.description$) = count(*)
    ) kinds;
    IF (kind_count, minimum, maximum) <> (20, 180, 180) THEN RAISE EXCEPTION 'Kinds, parents or distinct names'; END IF;
    SELECT sum(cardinality(lines$)), min(cardinality(lines$)), max(cardinality(lines$)) INTO pack_rows, min_lines, max_lines
        FROM demo_stock_document WHERE date$ >= (SELECT start_date FROM demo_stock_pack_progress)
        AND kind$ <> (SELECT ref$ FROM demo_stock_kind WHERE predefined_name$='minimum$');
    IF min_lines <> 5 OR max_lines <> 10 OR pack_rows NOT BETWEEN 70000 AND 80000 THEN RAISE EXCEPTION 'Document lines'; END IF;
    IF (SELECT count(*) FROM (SELECT kind$ FROM demo_stock_document WHERE posted$ AND date$ >=
        (SELECT start_date FROM demo_stock_pack_progress) GROUP BY kind$ HAVING count(*) = 2500) k) <> 4
        OR (SELECT count(DISTINCT m.warehouse$) FROM demo_sku_stock m JOIN demo_stock_document d ON d.ref$=m.recorder$
            WHERE m.active$ AND d.date$ >= (SELECT start_date FROM demo_stock_pack_progress)) <> 5
        OR EXISTS (SELECT FROM demo_sku_stock WHERE active$ AND sku$ IN (
                      SELECT object_ref FROM demo_stock_pack_object WHERE source_key LIKE 'sku/%') GROUP BY sku$, warehouse$
                   HAVING sum(CASE WHEN is_debit$ THEN quantity$ ELSE -quantity$ END) < 0)
        THEN RAISE EXCEPTION 'Posting, warehouses or negative stock'; END IF;
    IF EXISTS (
        WITH docs AS (
            SELECT d.*, k.predefined_name$ AS kind FROM demo_stock_document d JOIN demo_stock_kind k ON k.ref$ = d.kind$
            WHERE d.date$ >= (SELECT start_date FROM demo_stock_pack_progress) AND k.predefined_name$ <> 'minimum$'
        ), lines AS (
            SELECT ref$, warehouse$, destination$, kind, l.sku$, l.quantity$, l.plan$, l.actual$ FROM docs, unnest(lines$) l
        ), expected AS (
            SELECT ref$, warehouse$, sku$, CASE kind WHEN 'receipt$' THEN quantity$ WHEN 'audit$' THEN actual$ - plan$ ELSE -quantity$ END AS delta
            FROM lines WHERE kind <> 'audit$' OR actual$ <> plan$
            UNION ALL SELECT ref$, destination$, sku$, quantity$ FROM lines WHERE kind = 'transfer$'
        ), actual AS (
            SELECT m.recorder$, m.warehouse$, m.sku$, CASE WHEN m.is_debit$ THEN m.quantity$ ELSE -m.quantity$ END
            FROM demo_sku_stock m JOIN docs d ON d.ref$ = m.recorder$ WHERE m.active$
        )
        (TABLE expected EXCEPT ALL TABLE actual) UNION ALL (TABLE actual EXCEPT ALL TABLE expected)
    ) THEN RAISE EXCEPTION 'Register movements disagree with the posted lines'; END IF;
    IF EXISTS (SELECT FROM demo_stock_pack_object o JOIN demo_sku s ON s.ref$ = o.object_ref
        JOIN demo_sku_kind_property a ON a.owner$ = s.kind$ LEFT JOIN demo_sku_value v ON v.sku$ = s.ref$ AND v.property$ = a.property$
        WHERE o.source_key LIKE 'sku/%' AND v.sku$ IS NULL) THEN RAISE EXCEPTION 'Missing applicable property'; END IF;
    IF NOT EXISTS (SELECT FROM demo_sku s JOIN demo_sku_value v ON v.sku$ = s.ref$ JOIN demo_sku_property p ON p.ref$ = v.property$
        WHERE s.description$ LIKE '%USB-C charging cable%100 cm' AND p.description$ = 'Cable length (cm)' AND (v.value$).n = 100)
       OR NOT EXISTS (SELECT FROM demo_sku s JOIN demo_sku_value v ON v.sku$ = s.ref$ JOIN demo_sku_property p ON p.ref$ = v.property$
        WHERE s.description$ LIKE '%Colombian coffee beans%Medium%250 g' AND p.description$ = 'Roast level' AND (v.value$).s = 'Medium')
       OR NOT EXISTS (SELECT FROM demo_sku s JOIN demo_sku_value v ON v.sku$ = s.ref$ JOIN demo_sku_property p ON p.ref$ = v.property$
        WHERE s.description$ LIKE '%Shipping carton%3 kg load' AND p.description$ = 'Rated payload (kg)' AND (v.value$).n = 3)
       THEN RAISE EXCEPTION 'Typed characteristics disagree with SKU labels'; END IF;
    IF (SELECT array_agg(quantity ORDER BY code) FROM (
        SELECT w.code$ AS code, sum(CASE WHEN m.is_debit$ THEN m.quantity$ ELSE -m.quantity$ END) AS quantity
        FROM demo_sku_stock m JOIN demo_sku s ON s.ref$ = m.sku$ JOIN demo_warehouse w ON w.ref$ = m.warehouse$
        WHERE s.predefined_name$ = 'oats$' AND m.active$ GROUP BY w.code$) qty) IS DISTINCT FROM ARRAY[18,71,20]::numeric[]
       THEN RAISE EXCEPTION 'The walkthrough stock changed'; END IF;
    RAISE NOTICE 'Verified 20 kinds, 3600 SKUs, 5 movement warehouses, 10000 movement documents, % lines; 6300 minimum documents across 7 warehouses.', pack_rows;
END;
$large$;
UPDATE demo_sku s SET description$ = original.description$ FROM original_item original WHERE s.ref$ = original.ref$;
