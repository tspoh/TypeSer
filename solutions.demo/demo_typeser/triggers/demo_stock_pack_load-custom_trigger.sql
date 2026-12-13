--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_demo_stock_pack_load CASCADE;
CREATE PROCEDURE event_demo_stock_pack_load(
    IN ctx a_ctx,
    IN input_value demo_stock_pack_input,
    INOUT result a_result,
    OUT output_value demo_stock_pack_result
) AS
--MD>>
$body$
DECLARE
    progress record;
    is_large boolean;
    kind_no integer;
    target integer;
    last_document integer;
    minimum_target integer;
BEGIN
    CALL event_demo_stock_pack_status(ctx, input_value, result, output_value);
    IF NOT output_value.can_load$ THEN
        CALL a_log_error(result.msg, result.failed, 'Loading requires catalog, document, and finance edit rights for all warehouses.'); RETURN;
    END IF;
    IF input_value.pack$ = predefined_value_$('demo_stock_pack_size.large$') THEN is_large := true;
    ELSIF input_value.pack$ = predefined_value_$('demo_stock_pack_size.small$') THEN is_large := false;
    ELSE CALL a_log_error(result.msg, result.failed, 'Select the small or large warehouse pack.'); RETURN;
    END IF;
    -- The bookmark and its rows commit together. Concurrent loaders share the same series.
    PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || ':warehouse-demo-pack', 0));
    SELECT * INTO progress FROM demo_stock_pack_progress WHERE singleton;
    IF NOT FOUND THEN
        -- Start pack operations in March 2025 or after existing documents, keeping Jan 2025 control period clean.
        INSERT INTO demo_stock_pack_progress (singleton, start_date)
            SELECT true, greatest(timestamp '2025-03-01 08:00', coalesce(date_trunc('day', max(d)) + interval '1 day 8 hours', timestamp '2025-03-01 08:00'))
            FROM (
                SELECT max(date$) AS d FROM demo_purchase_receipt
                UNION ALL SELECT max(date$) FROM demo_sales_invoice
                UNION ALL SELECT max(date$) FROM demo_stock_transfer
                UNION ALL SELECT max(date$) FROM demo_stock_write_off
                UNION ALL SELECT max(date$) FROM demo_warehouse_audit
            ) all_dates RETURNING * INTO progress;
    END IF;
    target := CASE WHEN is_large THEN 10000 ELSE 40 END;
    minimum_target := CASE WHEN is_large THEN 6300 ELSE 105 END;
    IF NOT is_large AND progress.large_kinds > 0 AND (input_value.restart_minimums$ OR progress.minimum_documents < 6300) THEN
        CALL a_log_error(result.msg, result.failed, 'The large pack has already started. Select the large pack to continue.'); RETURN;
    END IF;
    IF input_value.restart_minimums$ AND progress.minimum_documents >= minimum_target THEN
        UPDATE demo_stock_pack_progress SET minimum_documents = 0 WHERE singleton RETURNING * INTO progress;
    END IF;
    kind_no := 1 + CASE WHEN is_large THEN progress.large_kinds ELSE progress.small_kinds END;
    IF progress.counterparties < 66 THEN
        PERFORM demo_stock_pack_counterparties(ctx);
        UPDATE demo_stock_pack_progress SET counterparties = 66 WHERE singleton;
    ELSIF kind_no <= 20 THEN
        IF kind_no = 1 THEN PERFORM demo_stock_pack_warehouses(ctx); END IF;
        PERFORM demo_stock_pack_catalog(ctx, kind_no, is_large);
        UPDATE demo_stock_pack_progress SET small_kinds = greatest(small_kinds, kind_no),
            large_kinds = CASE WHEN is_large THEN kind_no ELSE large_kinds END WHERE singleton;
    ELSIF progress.documents < target THEN
        last_document := least(progress.documents + 8, target);
        PERFORM demo_stock_pack_documents(ctx, progress.documents + 1, last_document, progress.start_date);
        UPDATE demo_stock_pack_progress SET documents = last_document WHERE singleton;
    ELSIF progress.minimum_documents < minimum_target THEN
        last_document := least(progress.minimum_documents + 8, minimum_target);
        PERFORM demo_stock_pack_minimums(ctx, progress.minimum_documents + 1, last_document, progress.start_date);
        UPDATE demo_stock_pack_progress SET minimum_documents = last_document WHERE singleton;
    END IF;
    CALL event_demo_stock_pack_status(ctx, input_value, result, output_value);
END;
$body$ LANGUAGE plpgsql;

-- Keys belong only to this loader. User renames, moves and stock codes survive an upgrade.
CREATE OR REPLACE FUNCTION demo_stock_pack_save(ctx a_ctx, source text, obj anyelement)
RETURNS uuid LANGUAGE plpgsql AS $save$
DECLARE
    known uuid;
    result a_result;
BEGIN
    SELECT object_ref INTO known FROM demo_stock_pack_object WHERE source_key = source;
    IF FOUND THEN RETURN known; END IF;
    result.failed := false;
    CALL a_call_save_obj(ctx, result, obj);
    IF result.failed THEN RAISE EXCEPTION 'Warehouse pack, %: %', source, result.msg; END IF;
    INSERT INTO demo_stock_pack_object VALUES (source, obj.ref$);
    RETURN obj.ref$;
END;
$save$;

-- 30 suppliers (1..30), 30 customers (31..60), and 6 dual-role trading partners (61..66).
-- Distinct from control counterparties Meadow Foods and Northside Bakery.
CREATE OR REPLACE FUNCTION demo_stock_pack_counterparties(ctx a_ctx)
RETURNS void LANGUAGE plpgsql AS $cps$
DECLARE
    cp demo_counterparty;
    empty_wh uuid;
    sup_prefixes text[] := ARRAY['Alpine','Brookside','Cedar','Clearwater','Copper','Crestline','Evergreen','Fairfield','Golden','Harbour','Highland','Ironwood','Lakeside','Maplewood','Oakridge'];
    sup_suffixes text[] := ARRAY['Foods','Wholesale'];
    cus_prefixes text[] := ARRAY['Artisan','Bayside','Beacon','Bridgewater','Central','Cornerstone','Elm','Fountain','Garden','Grand','Hearth','Linden','Market','Metro','Riverside'];
    cus_suffixes text[] := ARRAY['Grocers','Hospitality'];
    dual_names text[] := ARRAY['Summit Trade Group','Pacific Pantry Co','Northern Supply & Bake','Valley Provisioners','Crossroads Mercantile','Sterling Distributors'];
    i integer;
BEGIN
    SELECT (repeat('0', 28) || right(id, 4))::uuid INTO STRICT empty_wh FROM a_type_map WHERE type_name = 'demo_warehouse' AND t_typ = 't';
    FOR i IN 1..30 LOOP
        cp := NULL;
        cp.is_deleted$ := false;
        cp.is_supplier$ := true;
        cp.is_customer$ := false;
        cp.public$ := true;
        cp.scope_warehouse$ := empty_wh;
        cp.code$ := format('PSUP-%s', lpad(i::text, 3, '0'));
        cp.description$ := sup_prefixes[1 + (i - 1) % 15] || ' ' || sup_suffixes[1 + (i - 1) / 15];
        PERFORM demo_stock_pack_save(ctx, 'counterparty/' || i, cp);
    END LOOP;
    FOR i IN 1..30 LOOP
        cp := NULL;
        cp.is_deleted$ := false;
        cp.is_supplier$ := false;
        cp.is_customer$ := true;
        cp.public$ := true;
        cp.scope_warehouse$ := empty_wh;
        cp.code$ := format('PCUS-%s', lpad(i::text, 3, '0'));
        cp.description$ := cus_prefixes[1 + (i - 1) % 15] || ' ' || cus_suffixes[1 + (i - 1) / 15];
        PERFORM demo_stock_pack_save(ctx, 'counterparty/' || (30 + i), cp);
    END LOOP;
    FOR i IN 1..6 LOOP
        cp := NULL;
        cp.is_deleted$ := false;
        cp.is_supplier$ := true;
        cp.is_customer$ := true;
        cp.public$ := true;
        cp.scope_warehouse$ := empty_wh;
        cp.code$ := format('PBOTH-%s', lpad(i::text, 2, '0'));
        cp.description$ := dual_names[i];
        PERFORM demo_stock_pack_save(ctx, 'counterparty/' || (60 + i), cp);
    END LOOP;
END;
$cps$;

CREATE OR REPLACE FUNCTION demo_stock_pack_warehouses(ctx a_ctx)
RETURNS void LANGUAGE plpgsql AS $warehouses$
DECLARE
    warehouse demo_warehouse;
    site record;
BEGIN
    warehouse := NULL;
    warehouse.parent$ := predefined_value_$('demo_warehouse.operations$');
    warehouse.is_group$ := false;
    warehouse.public$ := true;
    warehouse.is_deleted$ := false;
    FOR site IN SELECT * FROM (VALUES
        (3, 'Harbour distribution centre', 'HBR'),
        (4, 'West cross-dock', 'WST'),
        (5, 'Riverside fulfilment centre', 'RIV')
    ) sites(id, label, prefix) LOOP
        warehouse.description$ := site.label;
        warehouse.code$ := site.prefix;
        PERFORM demo_stock_pack_save(ctx, 'warehouse/' || site.id, warehouse);
    END LOOP;
END;
$warehouses$;

CREATE OR REPLACE FUNCTION demo_stock_pack_property(ctx a_ctx, kind uuid, label text, prototype uuid)
RETURNS uuid LANGUAGE plpgsql AS $property$
DECLARE
    prop demo_sku_property;
    membership demo_sku_kind_property;
    property_ref uuid;
BEGIN
    IF label IN ('Country of origin', 'Shelf life (days)', 'Certified organic') THEN
        property_ref := prototype;
    ELSE
        prop := NULL;
        SELECT type$ INTO STRICT prop.type$ FROM demo_sku_property
        WHERE ref$ = prototype;
        prop.description$ := label;
        property_ref := demo_stock_pack_save(ctx, 'property/' || label, prop);
    END IF;
    IF NOT EXISTS (SELECT FROM demo_sku_kind_property WHERE owner$ = kind AND property$ = property_ref) THEN
        membership := NULL;
        membership.owner$ := kind;
        membership.property$ := property_ref;
        membership.description$ := label;
        PERFORM demo_stock_pack_save(ctx, 'assignment/' || kind || '/' || property_ref, membership);
    END IF;
    RETURN property_ref;
END;
$property$;

CREATE OR REPLACE FUNCTION demo_stock_pack_catalog(ctx a_ctx, selection integer, is_large boolean)
RETURNS void LANGUAGE plpgsql AS $catalog$
DECLARE
    range record;
    kind demo_sku_kind;
    kind_ref uuid;
    folder demo_sku;
    item demo_sku;
    section_ref uuid;
    family_ref uuid;
    variant_ref uuid;
    size_ref uuid;
    key text;
    sku_number integer;
    sku_ref uuid;
    base_purchase numeric;
BEGIN
    SELECT * INTO STRICT range FROM demo_stock_pack_ranges() WHERE kind_no = selection;
    IF range.existing_kind IS NULL THEN
        kind := NULL;
        kind.description$ := range.section;
        kind_ref := demo_stock_pack_save(ctx, 'kind/' || selection, kind);
    ELSE
        kind_ref := CASE range.existing_kind
            WHEN 'ingredient' THEN predefined_value_$('demo_sku_kind.ingredient$')
            WHEN 'product' THEN predefined_value_$('demo_sku_kind.product$')
            WHEN 'material' THEN predefined_value_$('demo_sku_kind.material$')
            WHEN 'good' THEN predefined_value_$('demo_sku_kind.good$') END;
    END IF;
    family_ref := demo_stock_pack_property(ctx, kind_ref, range.family_property, predefined_value_$('demo_sku_property.origin$'));
    variant_ref := demo_stock_pack_property(ctx, kind_ref, range.variant_property, predefined_value_$('demo_sku_property.origin$'));
    size_ref := demo_stock_pack_property(ctx, kind_ref, range.size_property, predefined_value_$('demo_sku_property.shelf_life$'));
    folder := NULL;
    folder.is_group$ := true;
    folder.is_deleted$ := false;
    SELECT (repeat('0', 28) || right(id, 4))::uuid INTO STRICT folder.parent$ FROM a_type_map WHERE type_name = 'demo_sku' AND t_typ = 't';
    folder.description$ := range.department;
    folder.parent$ := demo_stock_pack_save(ctx, 'department/' || range.department, folder);
    folder.description$ := range.section;
    section_ref := demo_stock_pack_save(ctx, 'section/' || selection, folder);
    item := NULL;
    item.is_group$ := false;
    item.is_deleted$ := false;
    item.kind$ := kind_ref;
    item.uom$ := CASE WHEN selection = 16 THEN predefined_value_$('demo_uom.box$') ELSE predefined_value_$('demo_uom.piece$') END;
    FOR family IN 1..3 LOOP
        folder.parent$ := section_ref;
        folder.description$ := range.families[family];
        item.parent$ := demo_stock_pack_save(ctx, format('family/%s/%s', selection, family), folder);
        FOR variant IN 1..(CASE WHEN is_large THEN 4 ELSE 1 END) LOOP
            FOR size IN 1..(CASE WHEN is_large THEN 5 ELSE 1 END) LOOP
                FOR brand IN 1..(CASE WHEN is_large THEN 3 ELSE 1 END) LOOP
                    -- The first sixty ordinals are identical in both packs.
                    sku_number := family + 3 * (selection - 1) + 60 * (variant - 1 + 4 * (size - 1 + 5 * (brand - 1)));
                    key := 'sku/' || sku_number;
                    IF EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key = key) THEN CONTINUE; END IF;
                    base_purchase := round((4 + (selection * 3 + family * 2 + variant + size * 2 + brand) % 45)::numeric + ((sku_number % 4) * 0.25), 2);
                    item.description$ := format('%s %s · %s · %s %s', range.brands[brand], range.families[family],
                        range.variants[variant], range.sizes[size], range.unit);
                    item.purchase_price$ := base_purchase;
                    item.sales_price$ := round(base_purchase * 1.45, 2);
                    sku_ref := demo_stock_pack_save(ctx, key, item);
                    INSERT INTO demo_sku_value (sku$, property$, value$.s)
                        VALUES (sku_ref, family_ref, range.family_values[family]), (sku_ref, variant_ref, range.variants[variant]);
                    INSERT INTO demo_sku_value (sku$, property$, value$.n) VALUES (sku_ref, size_ref, range.sizes[size]);
                    IF selection = 1 THEN
                        INSERT INTO demo_sku_value (sku$, property$, value$.n) VALUES
                            (sku_ref, predefined_value_$('demo_sku_property.shelf_life$'), (ARRAY[180,180,365,270])[variant]);
                    ELSIF selection = 2 THEN
                        INSERT INTO demo_sku_value (sku$, property$, value$.s) VALUES
                            (sku_ref, predefined_value_$('demo_sku_property.origin$'), (ARRAY['France','United Kingdom','Germany'])[brand]);
                        INSERT INTO demo_sku_value (sku$, property$, value$.b) VALUES
                            (sku_ref, predefined_value_$('demo_sku_property.organic$'), brand = 2);
                    END IF;
                END LOOP;
            END LOOP;
        END LOOP;
    END LOOP;
END;
$catalog$;

-- Five-step trading cycles (receipt -> transfer -> sales invoice -> stock write-off -> audit)
-- plus deterministic full and partial payments at the end of each cycle.
CREATE OR REPLACE FUNCTION demo_stock_pack_documents(ctx a_ctx, first_no integer, last_no integer, start_date timestamp)
RETURNS void LANGUAGE plpgsql AS $documents$
DECLARE
    warehouses uuid[];
    suppliers uuid[];
    customers uuid[];
    expense_cats uuid[] := ARRAY[
        predefined_value_$('demo_expense_category.damaged_goods$')::uuid,
        predefined_value_$('demo_expense_category.customer_samples$')::uuid,
        predefined_value_$('demo_expense_category.internal_consumption$')::uuid,
        predefined_value_$('demo_expense_category.marketing$')::uuid,
        predefined_value_$('demo_expense_category.other_expenses$')::uuid
    ];
    cycle integer;
    step integer;
    pool integer;
    first_sku integer;
    line_count integer;
    source integer;
    destination integer;
    sup_idx integer;
    cus_idx integer;
    doc_date timestamp;
    doc_wh uuid;
    pr demo_purchase_receipt;
    pr_line demo_purchase_receipt_line;
    pr_lines demo_purchase_receipt_line[];
    si demo_sales_invoice;
    si_line demo_sales_invoice_line;
    si_lines demo_sales_invoice_line[];
    tr demo_stock_transfer;
    tr_line demo_stock_transfer_line;
    tr_lines demo_stock_transfer_line[];
    wo demo_stock_write_off;
    wo_line demo_stock_write_off_line;
    wo_lines demo_stock_write_off_line[];
    au demo_warehouse_audit;
    au_line demo_warehouse_audit_line;
    au_lines demo_warehouse_audit_line[];
    pay demo_payment;
    item_rec record;
    unit_price numeric;
    open_bal numeric;
    pay_amt numeric;
    doc_key text;
    pay_key text;
    saved_ref uuid;
    result a_result;
BEGIN
    warehouses := ARRAY[predefined_value_$('demo_warehouse.north$')::uuid, predefined_value_$('demo_warehouse.south$')::uuid]
        || ARRAY(SELECT object_ref FROM demo_stock_pack_object WHERE source_key IN ('warehouse/3','warehouse/4','warehouse/5') ORDER BY source_key);
    suppliers := ARRAY(
        SELECT o.object_ref
        FROM demo_stock_pack_object o
        WHERE o.source_key ~ '^counterparty/[0-9]+$'
          AND (substring(o.source_key FROM 14)::int <= 30 OR substring(o.source_key FROM 14)::int >= 61)
        ORDER BY substring(o.source_key FROM 14)::int
    );
    customers := ARRAY(
        SELECT o.object_ref
        FROM demo_stock_pack_object o
        WHERE o.source_key ~ '^counterparty/[0-9]+$'
          AND substring(o.source_key FROM 14)::int >= 31
        ORDER BY substring(o.source_key FROM 14)::int
    );

    FOR seq IN first_no..last_no LOOP
        doc_key := 'doc/' || seq;
        IF EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key = doc_key) THEN CONTINUE; END IF;
        cycle := (seq - 1) / 5;
        step := (seq - 1) % 5;
        source := 1 + cycle % 5;
        destination := 1 + (cycle + 1 + (cycle / 5) % 4) % 5;
        pool := CASE WHEN seq <= 40 THEN 60 ELSE 3600 END;
        first_sku := cycle * 7;
        line_count := 5 + cycle % 6;
        sup_idx := 1 + (cycle % cardinality(suppliers));
        cus_idx := 1 + ((cycle * 3 + 1) % cardinality(customers));
        doc_date := start_date + (seq - 1) * interval '20 minutes';
        doc_wh := warehouses[CASE WHEN step < 2 THEN source ELSE destination END];

        pr_lines := '{}'; si_lines := '{}'; tr_lines := '{}'; wo_lines := '{}'; au_lines := '{}';
        FOR item_rec IN
            WITH items AS (
                SELECT i, o.object_ref AS sku, s.purchase_price$ AS base_price
                FROM generate_series(0, line_count - 1) i
                JOIN demo_stock_pack_object o ON o.source_key = 'sku/' || (1 + (first_sku + i) % pool)
                JOIN demo_sku s ON s.ref$ = o.object_ref
            )
            SELECT items.i, items.sku, greatest(coalesce(items.base_price, 10), 2) AS base_price,
                   coalesce(stock.plan, 0) AS plan
            FROM items
            LEFT JOIN LATERAL (
                SELECT coalesce(sum(CASE WHEN m.is_debit$ THEN m.quantity$ ELSE -m.quantity$ END), 0) AS plan
                FROM demo_sku_stock m
                WHERE step = 4 AND m.active$ AND m.warehouse$ = doc_wh AND m.sku$ = items.sku
            ) stock ON true
            ORDER BY items.i
        LOOP
            IF step = 0 THEN
                pr_line := NULL;
                pr_line.sku$ := item_rec.sku;
                pr_line.quantity$ := 36 + (cycle + item_rec.i) % 60;
                unit_price := round(item_rec.base_price * (0.90 + ((cycle * 7 + item_rec.i * 3) % 25) * 0.01), 2);
                pr_line.price$ := greatest(unit_price, 1.00);
                pr_line.amount$ := round(pr_line.quantity$ * pr_line.price$, 2);
                pr_lines := array_append(pr_lines, pr_line);
            ELSIF step = 1 THEN
                tr_line := NULL;
                tr_line.sku$ := item_rec.sku;
                tr_line.quantity$ := 12 + item_rec.i;
                tr_lines := array_append(tr_lines, tr_line);
            ELSIF step = 2 THEN
                si_line := NULL;
                si_line.sku$ := item_rec.sku;
                si_line.quantity$ := 4 + item_rec.i;
                unit_price := round(item_rec.base_price * (1.30 + ((cycle * 5 + item_rec.i * 7) % 35) * 0.01), 2);
                si_line.price$ := greatest(unit_price, 2.00);
                si_line.amount$ := round(si_line.quantity$ * si_line.price$, 2);
                si_lines := array_append(si_lines, si_line);
            ELSIF step = 3 THEN
                wo_line := NULL;
                wo_line.sku$ := item_rec.sku;
                wo_line.quantity$ := CASE WHEN item_rec.i = 0 THEN 2 ELSE 1 END;
                wo_line.expense_category$ := expense_cats[1 + (cycle + item_rec.i) % cardinality(expense_cats)];
                wo_lines := array_append(wo_lines, wo_line);
            ELSE
                au_line := NULL;
                au_line.sku$ := item_rec.sku;
                au_line.plan$ := item_rec.plan;
                au_line.actual$ := CASE WHEN item_rec.i = 0 AND item_rec.plan >= 2 THEN item_rec.plan - 1 ELSE item_rec.plan END;
                au_line.surplus_price$ := 0;
                au_lines := array_append(au_lines, au_line);
            END IF;
        END LOOP;

        result.failed := false; result.msg := '{}';
        IF step = 0 THEN
            IF cardinality(pr_lines) IS DISTINCT FROM line_count THEN RAISE EXCEPTION 'Missing pack items for document %', seq; END IF;
            pr := NULL; pr.date$ := doc_date; pr.warehouse$ := doc_wh; pr.supplier$ := suppliers[sup_idx];
            pr.posted$ := true; pr.is_deleted$ := false; pr.lines$ := pr_lines;
            CALL a_call_save_obj(ctx, result, pr);
            saved_ref := pr.ref$;
        ELSIF step = 1 THEN
            IF cardinality(tr_lines) IS DISTINCT FROM line_count THEN RAISE EXCEPTION 'Missing pack items for document %', seq; END IF;
            tr := NULL; tr.date$ := doc_date; tr.warehouse$ := doc_wh; tr.destination$ := warehouses[destination];
            tr.posted$ := true; tr.is_deleted$ := false; tr.lines$ := tr_lines;
            CALL a_call_save_obj(ctx, result, tr);
            saved_ref := tr.ref$;
        ELSIF step = 2 THEN
            IF cardinality(si_lines) IS DISTINCT FROM line_count THEN RAISE EXCEPTION 'Missing pack items for document %', seq; END IF;
            si := NULL; si.date$ := doc_date; si.warehouse$ := doc_wh; si.customer$ := customers[cus_idx];
            si.posted$ := true; si.is_deleted$ := false; si.lines$ := si_lines;
            CALL a_call_save_obj(ctx, result, si);
            saved_ref := si.ref$;
        ELSIF step = 3 THEN
            IF cardinality(wo_lines) IS DISTINCT FROM line_count THEN RAISE EXCEPTION 'Missing pack items for document %', seq; END IF;
            wo := NULL; wo.date$ := doc_date; wo.warehouse$ := doc_wh;
            wo.posted$ := true; wo.is_deleted$ := false; wo.lines$ := wo_lines;
            CALL a_call_save_obj(ctx, result, wo);
            saved_ref := wo.ref$;
        ELSE
            IF cardinality(au_lines) IS DISTINCT FROM line_count THEN RAISE EXCEPTION 'Missing pack items for document %', seq; END IF;
            au := NULL; au.date$ := doc_date; au.warehouse$ := doc_wh;
            au.posted$ := true; au.is_deleted$ := false; au.lines$ := au_lines;
            CALL a_call_save_obj(ctx, result, au);
            saved_ref := au.ref$;
        END IF;
        IF result.failed THEN RAISE EXCEPTION 'Warehouse pack document %: %', seq, result.msg; END IF;
        INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES (doc_key, saved_ref);

        -- At the end of each 5-step trading cycle, post deterministic full/partial payments while leaving some debts open.
        IF step = 4 THEN
            IF cycle % 4 <> 3 THEN
                pay_key := 'pay-sup/' || cycle;
                IF NOT EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key = pay_key) THEN
                    SELECT coalesce(sum(CASE WHEN is_debit$ THEN amount$ ELSE -amount$ END), 0) INTO open_bal
                    FROM demo_settlement
                    WHERE active$ AND counterparty$ = suppliers[sup_idx]
                      AND debt_kind$ = predefined_value_$('demo_debt_kind.payable$');
                    pay_amt := CASE WHEN cycle % 4 = 0 THEN open_bal
                                    WHEN cycle % 4 = 1 THEN round(open_bal * 0.65, 2)
                                    ELSE round(open_bal * 0.40, 2) END;
                    IF pay_amt > 0 THEN
                        pay := NULL;
                        pay.date$ := doc_date + interval '5 minutes';
                        pay.operation$ := predefined_value_$('demo_payment_kind.supplier_payment$');
                        pay.counterparty$ := suppliers[sup_idx];
                        pay.amount$ := pay_amt;
                        pay.comment$ := CASE WHEN pay_amt = open_bal THEN 'Full supplier payment' ELSE 'Partial supplier payment' END;
                        pay.posted$ := true; pay.is_deleted$ := false;
                        result.failed := false; result.msg := '{}';
                        CALL a_call_save_obj(ctx, result, pay);
                        IF result.failed THEN RAISE EXCEPTION 'Warehouse pack supplier payment %: %', cycle, result.msg; END IF;
                        INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES (pay_key, pay.ref$);
                        UPDATE demo_stock_pack_progress SET payments = payments + 1 WHERE singleton;
                    END IF;
                END IF;
            END IF;

            IF cycle % 5 <> 4 THEN
                pay_key := 'pay-cus/' || cycle;
                IF NOT EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key = pay_key) THEN
                    SELECT coalesce(sum(CASE WHEN is_debit$ THEN amount$ ELSE -amount$ END), 0) INTO open_bal
                    FROM demo_settlement
                    WHERE active$ AND counterparty$ = customers[cus_idx]
                      AND debt_kind$ = predefined_value_$('demo_debt_kind.receivable$');
                    pay_amt := CASE WHEN cycle % 5 IN (0, 2) THEN open_bal
                                    ELSE round(open_bal * 0.55, 2) END;
                    IF pay_amt > 0 THEN
                        pay := NULL;
                        pay.date$ := doc_date + interval '10 minutes';
                        pay.operation$ := predefined_value_$('demo_payment_kind.customer_payment$');
                        pay.counterparty$ := customers[cus_idx];
                        pay.amount$ := pay_amt;
                        pay.comment$ := CASE WHEN pay_amt = open_bal THEN 'Full customer payment' ELSE 'Partial customer payment' END;
                        pay.posted$ := true; pay.is_deleted$ := false;
                        result.failed := false; result.msg := '{}';
                        CALL a_call_save_obj(ctx, result, pay);
                        IF result.failed THEN RAISE EXCEPTION 'Warehouse pack customer payment %: %', cycle, result.msg; END IF;
                        INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES (pay_key, pay.ref$);
                        UPDATE demo_stock_pack_progress SET payments = payments + 1 WHERE singleton;
                    END IF;
                END IF;
            END IF;
        END IF;
    END LOOP;
END;
$documents$;

-- Each block of 60 SKUs has 5 sheets of 9 items per warehouse, reviewed three times.
-- The small pack is exactly the first block of the large pack.
CREATE OR REPLACE FUNCTION demo_stock_pack_minimums(ctx a_ctx, first_no integer, last_no integer, start_date timestamp)
RETURNS void LANGUAGE plpgsql AS $minimums$
DECLARE
    warehouses uuid[] := ARRAY[predefined_value_$('demo_warehouse.north$')::uuid, predefined_value_$('demo_warehouse.south$')::uuid]
        || ARRAY(SELECT object_ref FROM demo_stock_pack_object WHERE source_key IN ('warehouse/3','warehouse/4','warehouse/5') ORDER BY source_key)
        || ARRAY[predefined_value_$('demo_warehouse.west$')::uuid, predefined_value_$('demo_warehouse.east$')::uuid];
    site_no integer;
    sheet integer;
    revision integer;
    block_no integer;
    source text;
    doc demo_minimum_stock;
    min_line demo_minimum_stock_line;
    min_lines demo_minimum_stock_line[];
    row_rec record;
    result a_result;
BEGIN
    IF cardinality(warehouses) <> 7 THEN RAISE EXCEPTION 'The minimum stock pack requires seven warehouses'; END IF;
    FOR seq IN first_no..last_no LOOP
        site_no := 1 + (seq - 1) % 7;
        sheet := (seq - 1) / 7 % 5;
        revision := (seq - 1) / 35 % 3;
        block_no := (seq - 1) / 105;
        source := 'minimum/' || seq;
        doc := NULL;
        -- Reposting a bookmarked document preserves its identity and document number.
        SELECT d.* INTO doc FROM demo_stock_pack_object o JOIN demo_minimum_stock d ON d.ref$ = o.object_ref
            WHERE o.source_key = source;
        doc.warehouse$ := warehouses[site_no];
        doc.date$ := start_date + make_interval(days => block_no % 21 + sheet + site_no + revision * 35, hours => sheet);
        doc.posted$ := true;
        doc.is_deleted$ := false;
        min_lines := '{}';
        FOR row_rec IN
            SELECT n, o.object_ref AS sku, (n / 4 + n % 4 + site_no) % 5 AS policy
            FROM generate_series(block_no * 60 + sheet * 12 + 1, block_no * 60 + sheet * 12 + 12) n
            JOIN demo_stock_pack_object o ON o.source_key = 'sku/' || n
            WHERE (n + site_no) % 4 <> 0
            ORDER BY n
        LOOP
            min_line := NULL;
            min_line.sku$ := row_rec.sku;
            min_line.minimum$ := CASE
                WHEN row_rec.policy = 0 OR (site_no >= 6 AND row_rec.policy >= 3) THEN 0
                ELSE 2 + row_rec.policy * 3 + (row_rec.n * 7 + site_no * 3 + revision * 5) % 19 END;
            min_lines := array_append(min_lines, min_line);
        END LOOP;
        doc.lines$ := min_lines;
        IF cardinality(doc.lines$) IS DISTINCT FROM 9 THEN RAISE EXCEPTION 'Missing pack items for minimum sheet %', seq; END IF;
        result.failed := false; result.msg := '{}';
        CALL a_call_save_obj(ctx, result, doc);
        IF result.failed THEN RAISE EXCEPTION 'Warehouse minimum sheet %: %', seq, result.msg; END IF;
        INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES (source, doc.ref$)
            ON CONFLICT (source_key) DO UPDATE SET object_ref = excluded.object_ref WHERE demo_stock_pack_object.object_ref <> excluded.object_ref;
    END LOOP;
END;
$minimums$;

REVOKE ALL ON FUNCTION demo_stock_pack_save(a_ctx, text, anyelement), demo_stock_pack_counterparties(a_ctx),
    demo_stock_pack_warehouses(a_ctx), demo_stock_pack_property(a_ctx, uuid, text, uuid),
    demo_stock_pack_catalog(a_ctx, integer, boolean), demo_stock_pack_minimums(a_ctx, integer, integer, timestamp),
    demo_stock_pack_documents(a_ctx, integer, integer, timestamp) FROM PUBLIC, r1_runtime;
