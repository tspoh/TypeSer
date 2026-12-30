--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_demo_purchase_receipt$prepare CASCADE;
CREATE PROCEDURE event_demo_purchase_receipt$prepare(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_before_write_ctx,
    INOUT object_row anyelement
) AS
--MD>>
$body$
DECLARE
    doc demo_purchase_receipt := object_row;
    previous demo_purchase_receipt;
    writable uuid[];
    unrestricted_docs boolean;
    cp demo_counterparty;
    warehouse_prefix text;
    doc_label text;
    line demo_purchase_receipt_line;
    normalized_lines demo_purchase_receipt_line[] := '{}';
    wh uuid;
    i integer;
    invalid_sku integer;
    total_amt numeric := 0;
BEGIN
    IF NOT demo_stock_can_edit(ctx.current_user_ref, true) THEN
        CALL a_log_error(result.msg, result.failed, 'Warehouse document permission is required.'); RETURN;
    END IF;
    IF doc.date$ IS NULL OR doc.date$ <= timestamp '0001-01-01' THEN
        CALL a_log_error(result.msg, result.failed, 'Choose a document date.'); RETURN;
    END IF;

    IF write_ctx.operation = 'update' THEN
        SELECT p.* INTO STRICT previous FROM demo_purchase_receipt AS p WHERE p.ref$ = write_ctx.ref;
        write_ctx.write_state := write_ctx.write_state || jsonb_build_object('stock_period',
            jsonb_build_object('ref$', previous.ref$, 'date$', previous.date$, 'posted$', previous.posted$, 'warehouse$', previous.warehouse$));
    END IF;

    FOR wh IN
        SELECT DISTINCT w FROM unnest(ARRAY[doc.warehouse$::uuid, previous.warehouse$::uuid]) w
        WHERE w IS NOT NULL AND left(replace(w::text, '-', ''), 28) <> repeat('0', 28)
        ORDER BY w
    LOOP
        PERFORM pg_advisory_xact_lock(hashtext(current_schema() || ':wh-period'), hashtext(wh::text));
    END LOOP;

    writable := demo_granted_warehouse_nodes(ctx.current_user_ref, true);
    SELECT EXISTS (
        SELECT FROM demo_stock_access g
        WHERE g.documents$ AND g.all_warehouses$
          AND ((NOT g.group$ AND g.account$ = ctx.current_user_ref) OR (g.group$ AND ctx.current_user_ref = ANY(g.members$)))
    ) INTO unrestricted_docs;

    SELECT code$ INTO warehouse_prefix FROM demo_warehouse WHERE ref$ = doc.warehouse$ AND NOT is_group$ AND ref$ = ANY(writable);
    IF NOT FOUND THEN
        CALL a_log_error(result.msg, result.failed, 'Choose an accessible warehouse, not a department.'); RETURN;
    END IF;
    IF write_ctx.operation = 'update' AND NOT (previous.warehouse$ = ANY(writable)) THEN
        CALL a_log_error(result.msg, result.failed, 'This purchase receipt is unavailable.'); RETURN;
    END IF;

    SELECT * INTO cp FROM demo_counterparty WHERE ref$ = doc.supplier$ AND NOT is_deleted$;
    IF NOT FOUND OR (
        NOT cp.public$ AND NOT unrestricted_docs AND NOT (
            cp.scope_warehouse$ IS NOT NULL
            AND left(replace(cp.scope_warehouse$::text, '-', ''), 28) <> repeat('0', 28)
            AND cp.scope_warehouse$ = ANY(writable)
        )
    ) THEN
        CALL a_log_error(result.msg, result.failed, 'Choose an accessible supplier.'); RETURN;
    END IF;
    IF NOT cp.is_supplier$ THEN
        CALL a_log_error(result.msg, result.failed, format('Counterparty %s is not marked as a supplier.', cp.description$)); RETURN;
    END IF;

    IF doc.is_deleted$ THEN doc.posted$ := false; END IF;

    IF btrim(coalesce(doc.code$, '')) = '' OR
       (previous.ref$ IS NOT NULL AND doc.code$ = previous.code$ AND doc.warehouse$ <> previous.warehouse$) THEN
        doc.code$ := a_next_document_number(write_ctx.type_id, doc.date$, warehouse_prefix, 6);
    END IF;
    doc_label := coalesce(nullif(btrim(doc.code$), ''), 'draft receipt');

    IF (previous.posted$ AND demo_stock_period_closed(previous.ref$, previous.date$, previous.warehouse$, NULL))
       OR ((write_ctx.document_mode = 'post' OR (write_ctx.document_mode = 'save' AND doc.posted$))
           AND demo_stock_period_closed(doc.ref$, doc.date$, doc.warehouse$, NULL)) THEN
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
        IF line.price$ IS NULL OR line.price$ <= 0 THEN
            CALL a_log_error(result.msg, result.failed, format('Document %s, line %s: unit price must be positive.', doc_label, i)); RETURN;
        END IF;
        line.price$ := round(line.price$, 2);
        line.amount$ := round(line.quantity$ * line.price$, 2);
        total_amt := total_amt + line.amount$;
        normalized_lines := array_append(normalized_lines, line);
    END LOOP;

    doc.total_amount$ := round(total_amt, 2);
    doc.comment$ := coalesce(doc.comment$, '');

    doc.lines$ := normalized_lines;
    object_row := doc;
END;
$body$ LANGUAGE plpgsql;
