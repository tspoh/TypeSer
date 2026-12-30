--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_demo_stock_transfer$prepare CASCADE;
CREATE PROCEDURE event_demo_stock_transfer$prepare(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_before_write_ctx,
    INOUT object_row anyelement
) AS
--MD>>
$body$
DECLARE
    doc demo_stock_transfer := object_row;
    previous demo_stock_transfer;
    writable uuid[];
    doc_label text;
    line demo_stock_transfer_line;
    wh uuid;
    i integer;
    invalid_sku integer;
BEGIN
    IF NOT demo_stock_can_edit(ctx.current_user_ref, true) THEN
        CALL a_log_error(result.msg, result.failed, 'Warehouse document permission is required.'); RETURN;
    END IF;
    IF doc.date$ IS NULL OR doc.date$ <= timestamp '0001-01-01' THEN
        CALL a_log_error(result.msg, result.failed, 'Choose a document date.'); RETURN;
    END IF;

    IF write_ctx.operation = 'update' THEN
        SELECT p.* INTO STRICT previous FROM demo_stock_transfer AS p WHERE p.ref$ = write_ctx.ref;
        write_ctx.write_state := write_ctx.write_state || jsonb_build_object('stock_period',
            jsonb_build_object('ref$', previous.ref$, 'date$', previous.date$, 'posted$', previous.posted$, 'warehouse$', previous.warehouse$, 'destination$', previous.destination$));
    END IF;

    FOR wh IN
        SELECT DISTINCT w FROM unnest(ARRAY[doc.warehouse$::uuid, doc.destination$::uuid, previous.warehouse$::uuid, previous.destination$::uuid]) w
        WHERE w IS NOT NULL AND left(replace(w::text, '-', ''), 28) <> repeat('0', 28)
        ORDER BY w
    LOOP
        PERFORM pg_advisory_xact_lock(hashtext(current_schema() || ':wh-period'), hashtext(wh::text));
    END LOOP;

    writable := demo_granted_warehouse_nodes(ctx.current_user_ref, true);
    IF NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = doc.warehouse$ AND NOT is_group$ AND ref$ = ANY(writable)) THEN
        CALL a_log_error(result.msg, result.failed, 'Choose an accessible source warehouse, not a department.'); RETURN;
    END IF;
    IF doc.destination$ = doc.warehouse$ OR NOT EXISTS (
        SELECT FROM demo_warehouse WHERE ref$ = doc.destination$ AND NOT is_group$ AND ref$ = ANY(writable)
    ) THEN
        CALL a_log_error(result.msg, result.failed, 'Choose a different accessible destination warehouse.'); RETURN;
    END IF;
    IF write_ctx.operation = 'update' AND (NOT (previous.warehouse$ = ANY(writable)) OR NOT (previous.destination$ = ANY(writable))) THEN
        CALL a_log_error(result.msg, result.failed, 'This stock transfer is unavailable.'); RETURN;
    END IF;

    IF doc.is_deleted$ THEN doc.posted$ := false; END IF;

    IF btrim(coalesce(doc.code$, '')) = '' THEN
        doc.code$ := a_next_document_number(write_ctx.type_id, doc.date$, 'TBW', 6);
    END IF;
    doc_label := coalesce(nullif(btrim(doc.code$), ''), 'draft transfer');

    IF (previous.posted$ AND demo_stock_period_closed(previous.ref$, previous.date$, previous.warehouse$, previous.destination$))
       OR ((write_ctx.document_mode = 'post' OR (write_ctx.document_mode = 'save' AND doc.posted$))
           AND demo_stock_period_closed(doc.ref$, doc.date$, doc.warehouse$, doc.destination$)) THEN
        CALL a_log_error(result.msg, result.failed, format('Document %s: a later posted audit has closed this warehouse for that date.', doc_label)); RETURN;
    END IF;

    IF coalesce(cardinality(doc.lines$), 0) = 0 THEN
        CALL a_log_error(result.msg, result.failed, format('Document %s: add at least one SKU line.', doc_label)); RETURN;
    END IF;

    invalid_sku := demo_stock_first_invalid_sku(ARRAY(
        SELECT l.sku$::uuid FROM unnest(doc.lines$) WITH ORDINALITY l ORDER BY l.ordinality
    ));
    FOR i IN 1..cardinality(doc.lines$) LOOP
        line := doc.lines$[i];
        IF i = invalid_sku THEN
            CALL a_log_error(result.msg, result.failed, format('Document %s, line %s: choose an item.', doc_label, i)); RETURN;
        END IF;
        IF line.quantity$ IS NULL OR line.quantity$ <= 0 THEN
            CALL a_log_error(result.msg, result.failed, format('Document %s, line %s: quantity must be positive.', doc_label, i)); RETURN;
        END IF;
    END LOOP;

    doc.comment$ := coalesce(doc.comment$, '');

    object_row := doc;
END;
$body$ LANGUAGE plpgsql;
