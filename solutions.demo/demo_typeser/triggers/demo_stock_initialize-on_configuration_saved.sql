--<<MD
-- Trigger type: on_configuration_saved
-- Trigger OnConfigurationSaved: demo_stock_initialize
--MD>>
DO $seed$
DECLARE
    ctx a_ctx;
    result a_result;
    pr demo_purchase_receipt;
    pr_line demo_purchase_receipt_line;
    si demo_sales_invoice;
    si_line demo_sales_invoice_line;
    tr demo_stock_transfer;
    tr_line demo_stock_transfer_line;
    au demo_warehouse_audit;
    au_line demo_warehouse_audit_line;
    wo demo_stock_write_off;
    wo_line demo_stock_write_off_line;
    pay demo_payment;
    north uuid := predefined_value_$('demo_warehouse.north$');
    south uuid := predefined_value_$('demo_warehouse.south$');
    oats uuid := predefined_value_$('demo_sku.oats$');
    tea uuid := predefined_value_$('demo_sku.tea$');
    meadow uuid := predefined_value_$('demo_counterparty.meadow_foods$');
    northside uuid := predefined_value_$('demo_counterparty.northside_bakery$');
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email = '1@localhost';
    IF EXISTS (SELECT FROM demo_stock_access WHERE account$ = ctx.current_user_ref) THEN
        RETURN;
    END IF;

    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := predefined_value_$('app_site.app$');
    result.failed := false;

    INSERT INTO demo_stock_access (ref$, version$, description$, account$, catalogs$, documents$, finance$, group$, members$, all_warehouses$, warehouses$)
    SELECT a_uuid_v7(right(id, 4)::a_table_id_domain), 0, '1@localhost', ctx.current_user_ref, true, true, true, false, '{}', true, '{}'
    FROM a_type_map WHERE type_name = 'demo_stock_access' AND t_typ = 't';

    INSERT INTO demo_sku_value (sku$, property$, value$.n)
    VALUES (oats, predefined_value_$('demo_sku_property.shelf_life$'), 180);
    INSERT INTO demo_sku_value (sku$, property$, value$.s)
    VALUES (tea, predefined_value_$('demo_sku_property.origin$'), 'India');
    INSERT INTO demo_sku_value (sku$, property$, value$.b)
    VALUES (tea, predefined_value_$('demo_sku_property.organic$'), true);

    -- Nine deterministic control operations in January 2025 starting from zero balances.
    -- Step 1: Purchase receipt NTH000001 at North from Meadow Foods (100 kg oats @ $10, 24 box tea @ $25 -> $1,600).
    pr := NULL;
    pr.date$ := timestamp '2025-01-06 09:00';
    pr.warehouse$ := north;
    pr.supplier$ := meadow;
    pr.comment$ := 'Opening pantry delivery from Meadow Foods';
    pr.posted$ := true;
    pr.is_deleted$ := false;
    pr_line := NULL; pr_line.sku$ := oats; pr_line.quantity$ := 100; pr_line.price$ := 10; pr_line.amount$ := 1000;
    pr.lines$ := ARRAY[pr_line];
    pr_line := NULL; pr_line.sku$ := tea; pr_line.quantity$ := 24; pr_line.price$ := 25; pr_line.amount$ := 600;
    pr.lines$ := array_append(pr.lines$, pr_line);
    CALL a_call_save_obj(ctx, result, pr);
    IF result.failed THEN RAISE EXCEPTION 'Warehouse walkthrough step 1: %', result.msg; END IF;
    INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('walkthrough/1', pr.ref$);

    -- Step 2: Sales invoice SI-NTH000001 at North to Northside Bakery (8 kg oats @ $20 -> rev $160, COGS $80, GP $80).
    si := NULL;
    si.date$ := timestamp '2025-01-07 09:00';
    si.warehouse$ := north;
    si.customer$ := northside;
    si.comment$ := 'First bakery shipment from North';
    si.posted$ := true;
    si.is_deleted$ := false;
    si_line := NULL; si_line.sku$ := oats; si_line.quantity$ := 8; si_line.price$ := 20; si_line.amount$ := 160;
    si.lines$ := ARRAY[si_line];
    CALL a_call_save_obj(ctx, result, si);
    IF result.failed THEN RAISE EXCEPTION 'Warehouse walkthrough step 2: %', result.msg; END IF;
    INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('walkthrough/2', si.ref$);

    -- Step 3: Stock transfer TBW000001 North -> South (20 kg oats -> cost $200 moved).
    tr := NULL;
    tr.date$ := timestamp '2025-01-08 09:00';
    tr.warehouse$ := north;
    tr.destination$ := south;
    tr.comment$ := 'Replenishment transfer to South warehouse';
    tr.posted$ := true;
    tr.is_deleted$ := false;
    tr_line := NULL; tr_line.sku$ := oats; tr_line.quantity$ := 20;
    tr.lines$ := ARRAY[tr_line];
    CALL a_call_save_obj(ctx, result, tr);
    IF result.failed THEN RAISE EXCEPTION 'Warehouse walkthrough step 3: %', result.msg; END IF;
    INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('walkthrough/3', tr.ref$);

    -- Step 4: Warehouse audit AU-NTH000001 at North (oats plan 72, fact 71 -> 1 kg shortage, $10 to Inventory shortages).
    au := NULL;
    au.date$ := timestamp '2025-01-09 09:00';
    au.warehouse$ := north;
    au.comment$ := 'January stock count at North warehouse';
    au.posted$ := true;
    au.is_deleted$ := false;
    au_line := NULL; au_line.sku$ := oats; au_line.plan$ := 72; au_line.actual$ := 71; au_line.surplus_price$ := 0;
    au.lines$ := ARRAY[au_line];
    CALL a_call_save_obj(ctx, result, au);
    IF result.failed THEN RAISE EXCEPTION 'Warehouse walkthrough step 4: %', result.msg; END IF;
    INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('walkthrough/4', au.ref$);

    -- Step 5: Purchase receipt STH000001 at South from Meadow Foods (10 kg oats @ $16 -> $160; South avg becomes $12/kg).
    pr := NULL;
    pr.date$ := timestamp '2025-01-10 10:00';
    pr.warehouse$ := south;
    pr.supplier$ := meadow;
    pr.comment$ := 'Second oats purchase at higher price on South';
    pr.posted$ := true;
    pr.is_deleted$ := false;
    pr_line := NULL; pr_line.sku$ := oats; pr_line.quantity$ := 10; pr_line.price$ := 16; pr_line.amount$ := 160;
    pr.lines$ := ARRAY[pr_line];
    CALL a_call_save_obj(ctx, result, pr);
    IF result.failed THEN RAISE EXCEPTION 'Warehouse walkthrough step 5: %', result.msg; END IF;
    INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('walkthrough/5', pr.ref$);

    -- Step 6: Sales invoice SI-STH000001 at South to Northside Bakery (7 kg oats @ $20 -> rev $140, COGS $84, GP $56).
    si := NULL;
    si.date$ := timestamp '2025-01-11 09:00';
    si.warehouse$ := south;
    si.customer$ := northside;
    si.comment$ := 'Second bakery shipment from South at $12/kg average cost';
    si.posted$ := true;
    si.is_deleted$ := false;
    si_line := NULL; si_line.sku$ := oats; si_line.quantity$ := 7; si_line.price$ := 20; si_line.amount$ := 140;
    si.lines$ := ARRAY[si_line];
    CALL a_call_save_obj(ctx, result, si);
    IF result.failed THEN RAISE EXCEPTION 'Warehouse walkthrough step 6: %', result.msg; END IF;
    INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('walkthrough/6', si.ref$);

    -- Step 7: Stock write-off WO-STH000001 at South (1 kg Customer samples $12, 2 kg Internal consumption $24).
    wo := NULL;
    wo.date$ := timestamp '2025-01-12 09:00';
    wo.warehouse$ := south;
    wo.comment$ := 'Bakery samples and internal tasting write-off';
    wo.posted$ := true;
    wo.is_deleted$ := false;
    wo_line := NULL; wo_line.sku$ := oats; wo_line.quantity$ := 1;
    wo_line.expense_category$ := predefined_value_$('demo_expense_category.customer_samples$');
    wo.lines$ := ARRAY[wo_line];
    wo_line := NULL; wo_line.sku$ := oats; wo_line.quantity$ := 2;
    wo_line.expense_category$ := predefined_value_$('demo_expense_category.internal_consumption$');
    wo.lines$ := array_append(wo.lines$, wo_line);
    CALL a_call_save_obj(ctx, result, wo);
    IF result.failed THEN RAISE EXCEPTION 'Warehouse walkthrough step 7: %', result.msg; END IF;
    INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('walkthrough/7', wo.ref$);

    -- Step 8: Partial supplier payment PAY000001 to Meadow Foods ($1,000 -> Payable $760).
    pay := NULL;
    pay.date$ := timestamp '2025-01-13 09:00';
    pay.operation$ := predefined_value_$('demo_payment_kind.supplier_payment$');
    pay.counterparty$ := meadow;
    pay.amount$ := 1000;
    pay.comment$ := 'Partial bank transfer to Meadow Foods';
    pay.posted$ := true;
    pay.is_deleted$ := false;
    CALL a_call_save_obj(ctx, result, pay);
    IF result.failed THEN RAISE EXCEPTION 'Warehouse walkthrough step 8: %', result.msg; END IF;
    INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('walkthrough/8', pay.ref$);

    -- Step 9: Partial customer payment PAY000002 from Northside Bakery ($200 -> Receivable $100).
    pay := NULL;
    pay.date$ := timestamp '2025-01-14 09:00';
    pay.operation$ := predefined_value_$('demo_payment_kind.customer_payment$');
    pay.counterparty$ := northside;
    pay.amount$ := 200;
    pay.comment$ := 'Partial payment received from Northside Bakery';
    pay.posted$ := true;
    pay.is_deleted$ := false;
    CALL a_call_save_obj(ctx, result, pay);
    IF result.failed THEN RAISE EXCEPTION 'Warehouse walkthrough step 9: %', result.msg; END IF;
    INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('walkthrough/9', pay.ref$);
END;
$seed$;

-- Minimum stock sample for North warehouse (Rolled oats 80 kg, Black tea 24 box).
DO $minimum_sample$
DECLARE
    ctx a_ctx;
    result a_result;
    doc demo_minimum_stock;
    item demo_minimum_stock_line;
BEGIN
    IF EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key = 'example:minimum-stock') THEN RETURN; END IF;
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email = '1@localhost';
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := predefined_value_$('app_site.app$');
    ctx.is_debug := true;
    CALL a_set_user_context(ctx);
    result.failed := false;
    doc := NULL;
    doc.date$ := timestamp '2025-01-10 09:00';
    doc.warehouse$ := predefined_value_$('demo_warehouse.north$');
    doc.posted$ := true;
    doc.is_deleted$ := false;
    item := NULL; item.sku$ := predefined_value_$('demo_sku.oats$'); item.minimum$ := 80;
    doc.lines$ := ARRAY[item];
    item := NULL; item.sku$ := predefined_value_$('demo_sku.tea$'); item.minimum$ := 24;
    doc.lines$ := array_append(doc.lines$, item);
    CALL a_call_save_obj(ctx, result, doc);
    IF result.failed THEN RAISE EXCEPTION 'Minimum stock sample: %', result.msg; END IF;
    INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('example:minimum-stock', doc.ref$);
END;
$minimum_sample$;

-- Shipping box examples belong to the catalog only. They do not post stock movements.
DO $shipping_boxes$
DECLARE
    ctx a_ctx;
    result a_result;
    sample record;
    saved_ref uuid;
    box demo_shipping_box;
    size demo_box_dimensions;
    item demo_box_line;
    north uuid := predefined_value_$('demo_warehouse.north$');
    south uuid := predefined_value_$('demo_warehouse.south$');
    oats uuid := predefined_value_$('demo_sku.oats$');
    tea uuid := predefined_value_$('demo_sku.tea$');
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email = '1@localhost';
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := predefined_value_$('app_site.app$');
    ctx.is_debug := true;
    CALL a_set_user_context(ctx);
    result.failed := false;

    FOR sample IN SELECT * FROM (VALUES
        ('shipping-box/tea',       'Tea sampler',       north, 'NTH-101', true,  false, false, 0.755,  2, 50, 24, 16, 10, 0, 2,
         '2125550101', '**Fragile.** Keep the tea tins upright.'),
        ('shipping-box/breakfast', 'Breakfast hamper',  south, 'STH-102', true,  true,  true,  3.250,  5, 95, 36, 24, 18, 2, 3,
         '2125550102', E'**Delivery instructions**\n\n- Call before delivery.\n- Collect a signature at reception.'),
        ('shipping-box/oats',      'Bakery oat supply', north, 'NTH-103', false, true,  false, 8.400, 10, 80, 45, 30, 25, 8, 0,
         '2125550103', 'Use the *bakery entrance* on the east side.')
    ) AS s(bookmark, name, warehouse, label, fragile, signature, insured, weight, capacity, amount, length, width, height, kg_oats, boxes_tea, phone, notes)
    LOOP
        SELECT object_ref INTO saved_ref FROM demo_stock_pack_object WHERE source_key = sample.bookmark;
        IF FOUND THEN
            -- Only enrich unedited samples created before the phone and notes fields existed.
            SELECT * INTO box FROM demo_shipping_box
            WHERE ref$ = saved_ref AND version$ = 0 AND label$ = sample.label AND phone$ = '' AND notes$ = '';
            IF NOT FOUND THEN CONTINUE; END IF;
        ELSE
            box := NULL;
            box.description$ := sample.name;
            box.warehouse$ := sample.warehouse;
            box.label$ := sample.label;
            box.fragile$ := sample.fragile;
            box.signature_required$ := sample.signature;
            box.insured$ := sample.insured;
            box.max_weight$ := sample.capacity;
            box.declared_value$ := sample.amount;
            size.length$ := sample.length;
            size.width$ := sample.width;
            size.height$ := sample.height;
            box.dimensions$ := size;
            box.contents$ := ARRAY[]::demo_box_line[];
            IF sample.kg_oats > 0 THEN
                item.sku$ := oats; item.quantity$ := sample.kg_oats;
                box.contents$ := array_append(box.contents$, item);
            END IF;
            IF sample.boxes_tea > 0 THEN
                item.sku$ := tea; item.quantity$ := sample.boxes_tea;
                box.contents$ := array_append(box.contents$, item);
            END IF;
        END IF;
        box.weight$ := sample.weight;
        box.phone$ := sample.phone;
        box.notes$ := sample.notes;
        CALL a_call_save_obj(ctx, result, box);
        IF result.failed THEN RAISE EXCEPTION 'Shipping box %: %', sample.bookmark, result.msg; END IF;
        IF saved_ref IS NULL THEN
            INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES (sample.bookmark, box.ref$);
        END IF;
    END LOOP;
END;
$shipping_boxes$;

-- Fixed read-only perspectives (February 2025, outside the January 2025 control period).
DO $warehouse_examples$
DECLARE
    ctx a_ctx;
    result a_result;
    manager record;
    actor uuid;
    pr demo_purchase_receipt;
    pr_line demo_purchase_receipt_line;
    si demo_sales_invoice;
    si_line demo_sales_invoice_line;
    tr demo_stock_transfer;
    tr_line demo_stock_transfer_line;
    au demo_warehouse_audit;
    au_line demo_warehouse_audit_line;
    mn demo_minimum_stock;
    mn_line demo_minimum_stock_line;
    pay demo_payment;
    base_time timestamp;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := predefined_value_$('app_site.app$');
    result.failed := false;
    FOR manager IN SELECT * FROM (VALUES
        ('warehouse.west@demo.typeser.com','West warehouse manager',predefined_value_$('demo_warehouse.west$')),
        ('warehouse.east@demo.typeser.com','East warehouse manager',predefined_value_$('demo_warehouse.east$'))
    ) AS m(email, label, warehouse) LOOP
        INSERT INTO a_auth_user(id,email,name_from_vendor,dba,corp,dev)
            VALUES (a_uuid_v7('0001'),manager.email,manager.label,false,false,false)
            ON CONFLICT (email) DO NOTHING;
        SELECT id INTO STRICT actor FROM a_auth_user WHERE email=manager.email AND dba IS FALSE AND corp IS FALSE AND dev IS FALSE;
        INSERT INTO app_user(ref$,description$,version$) VALUES (actor,manager.label,0) ON CONFLICT (ref$) DO NOTHING;
        IF NOT EXISTS (SELECT FROM demo_stock_access WHERE account$=actor) THEN
            INSERT INTO demo_stock_access(ref$,version$,description$,account$,group$,members$,catalogs$,documents$,finance$,all_warehouses$,warehouses$)
            SELECT a_uuid_v7(right(id,4)::a_table_id_domain),0,manager.email,actor,false,'{}',false,false,false,false,
                   ARRAY[manager.warehouse]
            FROM a_type_map WHERE type_name='demo_stock_access' AND t_typ='t';
        END IF;
    END LOOP;

    SELECT greatest(timestamp '2025-02-10 09:00', coalesce(max(date$) + interval '1 day', timestamp '2025-02-10 09:00'))
    INTO base_time FROM demo_warehouse_audit WHERE posted$;

    -- Supply 4 cartons on North and pay in full before portal/3 transfers them North -> West.
    IF NOT EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key='portal/0')
       AND NOT EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key='portal/3') THEN
        pr := NULL; pr_line := NULL;
        pr.warehouse$ := predefined_value_$('demo_warehouse.north$');
        pr.supplier$ := predefined_value_$('demo_counterparty.packworks_supply$');
        pr.date$ := base_time - interval '1 hour';
        pr.comment$ := 'Carton delivery for West cold storage transfer';
        pr.posted$ := true; pr.is_deleted$ := false;
        pr_line.sku$ := predefined_value_$('demo_sku.carton$');
        pr_line.quantity$ := 4; pr_line.price$ := 2; pr_line.amount$ := 8;
        pr.lines$ := ARRAY[pr_line];
        CALL a_call_save_obj(ctx, result, pr);
        IF result.failed THEN RAISE EXCEPTION 'Warehouse portal sample 0: %', result.msg; END IF;
        INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('portal/0', pr.ref$);

        pay := NULL;
        pay.date$ := base_time - interval '30 minutes';
        pay.operation$ := predefined_value_$('demo_payment_kind.supplier_payment$');
        pay.counterparty$ := predefined_value_$('demo_counterparty.packworks_supply$');
        pay.amount$ := 8;
        pay.comment$ := 'Settled carton purchase in full';
        pay.posted$ := true; pay.is_deleted$ := false;
        CALL a_call_save_obj(ctx, result, pay);
        IF result.failed THEN RAISE EXCEPTION 'Warehouse portal sample 0 payment: %', result.msg; END IF;
        INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('portal/0-pay', pay.ref$);
    END IF;

    -- portal/1: West purchase receipt (24 oats @ $11)
    IF NOT EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key='portal/1') THEN
        pr := NULL; pr_line := NULL;
        pr.warehouse$ := predefined_value_$('demo_warehouse.west$');
        pr.supplier$ := predefined_value_$('demo_counterparty.west_supplier$');
        pr.date$ := base_time + interval '1 hour';
        pr.posted$ := true; pr.is_deleted$ := false;
        pr_line.sku$ := predefined_value_$('demo_sku.oats$'); pr_line.quantity$ := 24; pr_line.price$ := 11; pr_line.amount$ := 264;
        pr.lines$ := ARRAY[pr_line];
        CALL a_call_save_obj(ctx, result, pr);
        IF result.failed THEN RAISE EXCEPTION 'Warehouse portal sample 1: %', result.msg; END IF;
        INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('portal/1', pr.ref$);
    END IF;

    -- portal/2: West sales invoice (6 oats @ $21)
    IF NOT EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key='portal/2') THEN
        si := NULL; si_line := NULL;
        si.warehouse$ := predefined_value_$('demo_warehouse.west$');
        si.customer$ := predefined_value_$('demo_counterparty.west_customer$');
        si.date$ := base_time + interval '2 hours';
        si.posted$ := true; si.is_deleted$ := false;
        si_line.sku$ := predefined_value_$('demo_sku.oats$'); si_line.quantity$ := 6; si_line.price$ := 21; si_line.amount$ := 126;
        si.lines$ := ARRAY[si_line];
        CALL a_call_save_obj(ctx, result, si);
        IF result.failed THEN RAISE EXCEPTION 'Warehouse portal sample 2: %', result.msg; END IF;
        INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('portal/2', si.ref$);
    END IF;

    -- portal/3: Transfer North -> West (4 cartons)
    IF NOT EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key='portal/3') THEN
        tr := NULL; tr_line := NULL;
        tr.warehouse$ := predefined_value_$('demo_warehouse.north$');
        tr.destination$ := predefined_value_$('demo_warehouse.west$');
        tr.date$ := base_time + interval '3 hours';
        tr.posted$ := true; tr.is_deleted$ := false;
        tr_line.sku$ := predefined_value_$('demo_sku.carton$'); tr_line.quantity$ := 4;
        tr.lines$ := ARRAY[tr_line];
        CALL a_call_save_obj(ctx, result, tr);
        IF result.failed THEN RAISE EXCEPTION 'Warehouse portal sample 3: %', result.msg; END IF;
        INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('portal/3', tr.ref$);
    END IF;

    -- portal/4: West minimum stock (30 oats)
    IF NOT EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key='portal/4') THEN
        mn := NULL; mn_line := NULL;
        mn.warehouse$ := predefined_value_$('demo_warehouse.west$');
        mn.date$ := base_time + interval '4 hours';
        mn.posted$ := true; mn.is_deleted$ := false;
        mn_line.sku$ := predefined_value_$('demo_sku.oats$'); mn_line.minimum$ := 30;
        mn.lines$ := ARRAY[mn_line];
        CALL a_call_save_obj(ctx, result, mn);
        IF result.failed THEN RAISE EXCEPTION 'Warehouse portal sample 4: %', result.msg; END IF;
        INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('portal/4', mn.ref$);
    END IF;

    -- portal/5: East purchase receipt (65 tea @ $26)
    IF NOT EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key='portal/5') THEN
        pr := NULL; pr_line := NULL;
        pr.warehouse$ := predefined_value_$('demo_warehouse.east$');
        pr.supplier$ := predefined_value_$('demo_counterparty.east_supplier$');
        pr.date$ := base_time + interval '5 hours';
        pr.posted$ := true; pr.is_deleted$ := false;
        pr_line.sku$ := predefined_value_$('demo_sku.tea$'); pr_line.quantity$ := 65; pr_line.price$ := 26; pr_line.amount$ := 1690;
        pr.lines$ := ARRAY[pr_line];
        CALL a_call_save_obj(ctx, result, pr);
        IF result.failed THEN RAISE EXCEPTION 'Warehouse portal sample 5: %', result.msg; END IF;
        INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('portal/5', pr.ref$);
    END IF;

    -- portal/6: East sales invoice (12 tea @ $42)
    IF NOT EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key='portal/6') THEN
        si := NULL; si_line := NULL;
        si.warehouse$ := predefined_value_$('demo_warehouse.east$');
        si.customer$ := predefined_value_$('demo_counterparty.east_customer$');
        si.date$ := base_time + interval '6 hours';
        si.posted$ := true; si.is_deleted$ := false;
        si_line.sku$ := predefined_value_$('demo_sku.tea$'); si_line.quantity$ := 12; si_line.price$ := 42; si_line.amount$ := 504;
        si.lines$ := ARRAY[si_line];
        CALL a_call_save_obj(ctx, result, si);
        IF result.failed THEN RAISE EXCEPTION 'Warehouse portal sample 6: %', result.msg; END IF;
        INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('portal/6', si.ref$);
    END IF;

    -- portal/7: East audit (51 tea vs plan 53)
    IF NOT EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key='portal/7') THEN
        au := NULL; au_line := NULL;
        au.warehouse$ := predefined_value_$('demo_warehouse.east$');
        au.date$ := base_time + interval '7 hours';
        au.posted$ := true; au.is_deleted$ := false;
        au_line.sku$ := predefined_value_$('demo_sku.tea$'); au_line.plan$ := 53; au_line.actual$ := 51; au_line.surplus_price$ := 0;
        au.lines$ := ARRAY[au_line];
        CALL a_call_save_obj(ctx, result, au);
        IF result.failed THEN RAISE EXCEPTION 'Warehouse portal sample 7: %', result.msg; END IF;
        INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('portal/7', au.ref$);
    END IF;
END;
$warehouse_examples$;

-- Keep sample files stable across repeated publication, including after a user deletes a sample.
DO $attachment_samples$
DECLARE sample record; actor uuid; owner_ref uuid; attachment_ref uuid; attachment_type a_table_id_domain;
BEGIN
    SELECT id INTO STRICT actor FROM a_auth_user WHERE dba AND email='1@localhost';
    SELECT right(id,4)::a_table_id_domain INTO STRICT attachment_type FROM a_type_map WHERE type_name='demo_attachment' AND t_typ='t';
    FOR sample IN SELECT * FROM (VALUES
        ('receipt','walkthrough/1','North receiving note.pdf','pdf','JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA2MTIgNzkyXSAvUmVzb3VyY2VzIDw8IC9Gb250IDw8IC9GIDQgMCBSID4+ID4+IC9Db250ZW50cyA1IDAgUiA+PgplbmRvYmoKNCAwIG9iago8PCAvVHlwZSAvRm9udCAvU3VidHlwZSAvVHlwZTEgL0Jhc2VGb250IC9IZWx2ZXRpY2EgPj4KZW5kb2JqCjUgMCBvYmoKPDwgL0xlbmd0aCAyMTUgPj4Kc3RyZWFtCkJUIC9GIDIwIFRmIDQ4IDc0MCBUZCAoTm9ydGggd2FyZWhvdXNlIHwgR29vZHMgcmVjZWl2ZWQpIFRqIC9GIDEyIFRmIDAgLTI4IFRkIChSZWNlaXZpbmcgbm90ZSBOVEgwMDAwMDEpIFRqIDAgLTI4IFRkIChSb2xsZWQgb2F0czogMTAwIGtnKSBUaiAwIC0yOCBUZCAoQmxhY2sgdGVhOiAyNCBrZykgVGogMCAtMjggVGQgKFNhbXBsZSByZWNlaXZpbmcgZG9jdW1lbnQpIFRqIEVUCmVuZHN0cmVhbQplbmRvYmoKeHJlZgowIDYKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDA5IDAwMDAwIG4gCjAwMDAwMDAwNTggMDAwMDAgbiAKMDAwMDAwMDExNSAwMDAwMCBuIAowMDAwMDAwMjQwIDAwMDAwIG4gCjAwMDAwMDAzMTAgMDAwMDAgbiAKdHJhaWxlcgo8PCAvU2l6ZSA2IC9Sb290IDEgMCBSID4+CnN0YXJ0eHJlZgo1NzYKJSVFT0YK'),
        ('audit','walkthrough/4','North stock count.png','png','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'),
        ('transfer','portal/3','West transfer manifest.pdf','pdf','JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA2MTIgNzkyXSAvUmVzb3VyY2VzIDw8IC9Gb250IDw8IC9GIDQgMCBSID4+ID4+IC9Db250ZW50cyA1IDAgUiA+PgplbmRvYmoKNCAwIG9iago8PCAvVHlwZSAvRm9udCAvU3VidHlwZSAvVHlwZTEgL0Jhc2VGb250IC9IZWx2ZXRpY2EgPj4KZW5kb2JqCjUgMCBvYmoKPDwgL0xlbmd0aCAyMDkgPj4Kc3RyZWFtCkJUIC9GIDIwIFRmIDQ4IDc0MCBUZCAoV2FyZWhvdXNlIHRyYW5zZmVyIG1hbmlmZXN0KSBUaiAvRiAxMiBUZiAwIC0yOCBUZCAoVHJhbnNmZXIgVEJXMDAwMDAyKSBUaiAwIC0yOCBUZCAoRnJvbTogTm9ydGggd2FyZWhvdXNlKSBUaiAwIC0yOCBUZCAoVG86IFdlc3QgY3Jvc3MtZG9jaykgVGogMCAtMjggVGQgKFNoaXBwaW5nIGNhcnRvbjogNCBwaWVjZXMpIFRqIEVUCmVuZHN0cmVhbQplbmRvYmoKeHJlZgowIDYKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDA5IDAwMDAwIG4gCjAwMDAwMDAwNTggMDAwMDAgbiAKMDAwMDAwMDExNSAwMDAwMCBuIAowMDAwMDAwMjQwIDAwMDAwIG4gCjAwMDAwMDAzMTAgMDAwMDAgbiAKdHJhaWxlcgo8PCAvU2l6ZSA2IC9Sb290IDEgMCBSID4+CnN0YXJ0eHJlZgo1NzAKJSVFT0YK')
    ) AS f(bookmark,source_key,name,mime,content) LOOP
        SELECT object_ref INTO owner_ref FROM demo_stock_pack_object WHERE source_key = sample.source_key;
        IF owner_ref IS NULL OR EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key='attachment/'||sample.bookmark) THEN CONTINUE; END IF;
        attachment_ref := a_uuid_v7(attachment_type);
        INSERT INTO demo_attachment(ref$,version$,owner$,description$,file_name$,file$,created_by$,updated_by$,created_at$,updated_at$)
            VALUES(attachment_ref,0,owner_ref,sample.name,sample.name,1,actor,actor,timestamp '2025-02-11 10:00',timestamp '2025-02-11 10:00');
        INSERT INTO a_blob(owner,field_id,version,mime,data)
            VALUES(attachment_ref,1,1,CASE sample.mime WHEN 'pdf' THEN predefined_value_$('sys_mime_type.pdf$') ELSE predefined_value_$('sys_mime_type.png$') END,decode(sample.content,'base64'));
        INSERT INTO demo_stock_pack_object(source_key,object_ref) VALUES('attachment/'||sample.bookmark,attachment_ref);
    END LOOP;
END;
$attachment_samples$;

-- Give the read-only warehouse demo dates on either side of its tariff exercise.
DO $rates$
DECLARE register_id text;
BEGIN
    IF NOT EXISTS (SELECT FROM demo_feat_tariff) THEN
        INSERT INTO demo_feat_tariff (period$, warehouse$, rate$) VALUES
            (DATE '2025-01-01', predefined_value_$('demo_warehouse.north$'), 10),
            (DATE '2025-02-01', predefined_value_$('demo_warehouse.north$'), 12.5);
        SELECT id INTO STRICT register_id FROM a_type_map WHERE t_typ = 't' AND type_name = 'demo_feat_tariff';
        CALL a_call_rebuild_register_auxiliary(register_id);
    END IF;
END;
$rates$;

-- Publish through the same document posting path as the interactive form, once per sample.
DO $work_samples$
DECLARE
    ctx a_ctx;
    result a_result;
    doc demo_feat_work_entry;
    line demo_feat_work_line;
    sample record;
BEGIN
    ctx.current_user_ref := demo_work_sample_author();
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := predefined_value_$('app_site.app$');
    result.failed := false;
    INSERT INTO app_user(ref$, description$, version$) VALUES (ctx.current_user_ref, 'Warehouse training examples', 0)
        ON CONFLICT (ref$) DO NOTHING;
    FOR sample IN SELECT * FROM (VALUES
        (1,predefined_value_$('demo_feat_entry_kind.allocation$'),'2025-01-04',predefined_value_$('demo_sku.oats$'),8), (2,predefined_value_$('demo_feat_entry_kind.policy$'),'2025-01-05',NULL,24),
        (3,predefined_value_$('demo_feat_entry_kind.work$'),'2025-01-08',predefined_value_$('demo_sku.oats$'),2), (4,predefined_value_$('demo_feat_entry_kind.work$'),'2025-01-12',predefined_value_$('demo_sku.tea$'),3),
        (5,predefined_value_$('demo_feat_entry_kind.policy$'),'2025-01-20',NULL,12)
    ) AS s(sequence,kind,day,sku,quantity) ORDER BY sequence LOOP
        IF EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key='work-example/'||sample.sequence) THEN CONTINUE; END IF;
        doc := NULL;
        doc.warehouse$ := predefined_value_$('demo_warehouse.north$');
        doc.date$ := sample.day::timestamp + interval '9 hours';
        doc.kind$ := sample.kind;
        doc.posted$ := true;
        doc.target$ := 0;
        IF sample.kind=predefined_value_$('demo_feat_entry_kind.policy$') THEN
            doc.target$ := sample.quantity;
            doc.lines$ := ARRAY[]::demo_feat_work_line[];
        ELSE
            line.sku$ := sample.sku;
            line.hours$ := sample.quantity;
            line.rate$ := 25;
            doc.lines$ := ARRAY[line];
        END IF;
        CALL a_call_save_obj(ctx,result,doc);
        IF result.failed THEN RAISE EXCEPTION 'Work sample %: %',sample.sequence,result.msg; END IF;
        INSERT INTO demo_stock_pack_object(source_key,object_ref) VALUES ('work-example/'||sample.sequence,doc.ref$);
    END LOOP;
END;
$work_samples$;

-- An opening deposit makes the original January payments traceable to their source of funds.
-- On an existing installation post the missing journal sets once, without resaving documents
-- or repricing historical inventory. An edited or unposted sample stays edited or unposted.
DO $journal_seed$
DECLARE
    ctx a_ctx;
    result a_result;
    deposit demo_payment;
    source_ref uuid;
BEGIN
    IF EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key = 'journal/owner-deposit') THEN RETURN; END IF;
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email = '1@localhost';
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := predefined_value_$('app_site.app$');
    ctx.is_debug := true;
    CALL a_set_user_context(ctx);
    result.failed := false;

    FOR source_ref IN
        SELECT d.ref$ FROM (
            SELECT ref$::uuid FROM demo_purchase_receipt WHERE posted$
            UNION ALL SELECT ref$::uuid FROM demo_sales_invoice WHERE posted$
            UNION ALL SELECT ref$::uuid FROM demo_stock_transfer WHERE posted$
            UNION ALL SELECT ref$::uuid FROM demo_warehouse_audit WHERE posted$
            UNION ALL SELECT ref$::uuid FROM demo_stock_write_off WHERE posted$
            UNION ALL SELECT ref$::uuid FROM demo_payment WHERE posted$
        ) d WHERE NOT EXISTS (SELECT FROM demo_ledger j WHERE j.recorder$ = d.ref$)
        ORDER BY d.ref$
    LOOP
        CALL demo_replace_journal(ctx, result, source_ref);
        IF result.failed THEN RAISE EXCEPTION 'Journal for %: %', source_ref, result.msg; END IF;
    END LOOP;

    deposit.date$ := timestamp '2025-01-02 09:00';
    deposit.operation$ := predefined_value_$('demo_payment_kind.owner_contribution$');
    deposit.counterparty$ := predefined_value_$('demo_counterparty.owner$');
    deposit.amount$ := 5000;
    deposit.comment$ := 'Initial owner deposit into the operating bank account';
    deposit.posted$ := true;
    deposit.is_deleted$ := false;
    CALL a_call_save_obj(ctx, result, deposit);
    IF result.failed THEN RAISE EXCEPTION 'Opening deposit: %', result.msg; END IF;
    INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES ('journal/owner-deposit', deposit.ref$);
END;
$journal_seed$;
