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
        CALL a_log_error(result.msg, result.failed, 'Loading requires catalog and document edit rights for all warehouses.'); RETURN;
    END IF;
    IF input_value.pack$ = predefined_value_$('demo_stock_pack_size.large$') THEN is_large := true;
    ELSIF input_value.pack$ = predefined_value_$('demo_stock_pack_size.small$') THEN is_large := false;
    ELSE CALL a_log_error(result.msg, result.failed, 'Select the small or large warehouse pack.'); RETURN;
    END IF;
    -- The bookmark and its rows commit together. Concurrent loaders share the same series.
    PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || ':warehouse-demo-pack', 0));
    SELECT * INTO progress FROM demo_stock_pack_progress WHERE singleton;
    IF NOT FOUND THEN
        INSERT INTO demo_stock_pack_progress (singleton, start_date)
            SELECT true, greatest(timestamp '2025-02-01 08:00', date_trunc('day', max(date$)) + interval '1 day 8 hours')
            FROM demo_stock_document RETURNING * INTO progress;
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
    IF kind_no <= 20 THEN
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

CREATE OR REPLACE FUNCTION demo_stock_pack_warehouses(ctx a_ctx)
RETURNS void LANGUAGE plpgsql AS $warehouses$
DECLARE
    warehouse demo_warehouse;
    site record;
BEGIN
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
        SELECT type$ INTO STRICT prop.type$ FROM demo_sku_property
        WHERE ref$ = prototype;
        prop.description$ := label;
        property_ref := demo_stock_pack_save(ctx, 'property/' || label, prop);
    END IF;
    IF NOT EXISTS (SELECT FROM demo_sku_kind_property WHERE owner$ = kind AND property$ = property_ref) THEN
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
BEGIN
    SELECT * INTO STRICT range FROM demo_stock_pack_ranges() WHERE kind_no = selection;
    IF range.existing_kind IS NULL THEN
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
    folder.is_group$ := true;
    folder.is_deleted$ := false;
    SELECT (repeat('0', 28) || right(id, 4))::uuid INTO STRICT folder.parent$ FROM a_type_map WHERE type_name = 'demo_sku' AND t_typ = 't';
    folder.description$ := range.department;
    folder.parent$ := demo_stock_pack_save(ctx, 'department/' || range.department, folder);
    folder.description$ := range.section;
    section_ref := demo_stock_pack_save(ctx, 'section/' || selection, folder);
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
                    item.description$ := format('%s %s · %s · %s %s', range.brands[brand], range.families[family],
                        range.variants[variant], range.sizes[size], range.unit);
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

CREATE OR REPLACE FUNCTION demo_stock_pack_documents(ctx a_ctx, first_no integer, last_no integer, start_date timestamp)
RETURNS void LANGUAGE plpgsql AS $documents$
DECLARE
    warehouses uuid[];
    kinds uuid[] := ARRAY[predefined_value_$('demo_stock_kind.receipt$')::uuid, predefined_value_$('demo_stock_kind.transfer$')::uuid,
                          predefined_value_$('demo_stock_kind.expense$')::uuid, predefined_value_$('demo_stock_kind.audit$')::uuid];
    cycle integer;
    step integer;
    pool integer;
    first_sku integer;
    line_count integer;
    source integer;
    destination integer;
    document demo_stock_document;
    result a_result;
BEGIN
    warehouses := ARRAY[predefined_value_$('demo_warehouse.north$')::uuid, predefined_value_$('demo_warehouse.south$')::uuid]
        || ARRAY(SELECT object_ref FROM demo_stock_pack_object WHERE source_key IN ('warehouse/3','warehouse/4','warehouse/5') ORDER BY source_key);
    FOR seq IN first_no..last_no LOOP
        cycle := (seq - 1) / 4;
        step := (seq - 1) % 4;
        source := 1 + cycle % 5;
        destination := 1 + (cycle + 1 + (cycle / 5) % 4) % 5;
        pool := CASE WHEN seq <= 40 THEN 60 ELSE 3600 END;
        first_sku := cycle * 7;
        line_count := 5 + cycle % 6;
        document := NULL;
        document.kind$ := kinds[step + 1];
        document.date$ := start_date + (seq - 1) * interval '15 minutes';
        document.is_deleted$ := false;
        document.posted$ := true;
        document.warehouse$ := warehouses[CASE WHEN step < 2 THEN source ELSE destination END];
        IF step = 1 THEN document.destination$ := warehouses[destination]; END IF;
        WITH items AS (
            SELECT i, o.object_ref AS sku FROM generate_series(0, line_count - 1) i
            JOIN demo_stock_pack_object o ON o.source_key = 'sku/' || (1 + (first_sku + i) % pool)
        )
        SELECT array_agg(ROW(sku, CASE step WHEN 0 THEN 36 + (cycle + i) % 60 WHEN 1 THEN 12 + i WHEN 2 THEN 4 + i ELSE 0 END,
            stock.plan, CASE WHEN step = 3 AND i = 0 THEN stock.plan - 1 ELSE stock.plan END)::demo_stock_line ORDER BY i)
        INTO document.lines$
        FROM items LEFT JOIN LATERAL (
            SELECT coalesce(sum(CASE WHEN m.is_debit$ THEN m.quantity$ ELSE -m.quantity$ END), 0) AS plan
            FROM demo_sku_stock m WHERE step = 3 AND m.active$ AND m.warehouse$ = document.warehouse$ AND m.sku$ = items.sku
        ) stock ON true;
        IF cardinality(document.lines$) IS DISTINCT FROM line_count THEN RAISE EXCEPTION 'Missing pack items for document %', seq; END IF;
        result.failed := false;
        CALL a_call_save_obj(ctx, result, document);
        IF result.failed THEN RAISE EXCEPTION 'Warehouse pack document %: %', seq, result.msg; END IF;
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
    doc demo_stock_document;
    result a_result;
BEGIN
    IF cardinality(warehouses) <> 7 THEN RAISE EXCEPTION 'The minimum stock pack requires seven warehouses'; END IF;
    FOR seq IN first_no..last_no LOOP
        site_no := 1 + (seq - 1) % 7;
        sheet := (seq - 1) / 7 % 5;
        revision := (seq - 1) / 35 % 3;
        block_no := (seq - 1) / 105;
        source := 'minimum/' || seq;
        -- Reposting a bookmarked document preserves its identity and document number.
        SELECT d.* INTO doc FROM demo_stock_pack_object o JOIN demo_stock_document d ON d.ref$ = o.object_ref
            WHERE o.source_key = source;
        doc.kind$ := predefined_value_$('demo_stock_kind.minimum$');
        doc.warehouse$ := warehouses[site_no];
        doc.date$ := start_date + make_interval(days => block_no % 21 + sheet + site_no + revision * 35, hours => sheet);
        doc.posted$ := true;
        doc.is_deleted$ := false;
        WITH assortment AS (
            SELECT n, o.object_ref AS sku, (n / 4 + n % 4 + site_no) % 5 AS policy
            FROM generate_series(block_no * 60 + sheet * 12 + 1, block_no * 60 + sheet * 12 + 12) n
            JOIN demo_stock_pack_object o ON o.source_key = 'sku/' || n
            WHERE (n + site_no) % 4 <> 0
        )
        SELECT array_agg(ROW(sku, CASE
            WHEN policy = 0 OR (site_no >= 6 AND policy >= 3) THEN 0
            ELSE 2 + policy * 3 + (n * 7 + site_no * 3 + revision * 5) % 19 END, 0, 0)::demo_stock_line ORDER BY n)
            INTO doc.lines$ FROM assortment;
        IF cardinality(doc.lines$) IS DISTINCT FROM 9 THEN RAISE EXCEPTION 'Missing pack items for minimum sheet %', seq; END IF;
        result.failed := false;
        CALL a_call_save_obj(ctx, result, doc);
        IF result.failed THEN RAISE EXCEPTION 'Warehouse minimum sheet %: %', seq, result.msg; END IF;
        INSERT INTO demo_stock_pack_object(source_key, object_ref) VALUES (source, doc.ref$)
            ON CONFLICT (source_key) DO UPDATE SET object_ref = excluded.object_ref WHERE demo_stock_pack_object.object_ref <> excluded.object_ref;
    END LOOP;
END;
$minimums$;

REVOKE ALL ON FUNCTION demo_stock_pack_save(a_ctx, text, anyelement), demo_stock_pack_warehouses(a_ctx),
    demo_stock_pack_property(a_ctx, uuid, text, uuid), demo_stock_pack_catalog(a_ctx, integer, boolean),
    demo_stock_pack_minimums(a_ctx, integer, integer, timestamp), demo_stock_pack_documents(a_ctx, integer, integer, timestamp) FROM PUBLIC, r1_runtime;
