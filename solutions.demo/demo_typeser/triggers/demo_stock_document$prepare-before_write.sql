--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_demo_stock_document$prepare CASCADE;
CREATE PROCEDURE event_demo_stock_document$prepare(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_before_write_ctx
) AS
--MD>>
$body$
DECLARE
    doc demo_stock_document := a_write_temp_row(write_ctx.candidate_data_rel, NULL::demo_stock_document);
    previous demo_stock_document;
    writable uuid[];
    line demo_stock_line;
    warehouse_prefix text;
    minimum_kind uuid := predefined_value_$('demo_stock_kind.minimum$');
    receipt uuid := predefined_value_$('demo_stock_kind.receipt$');
    expense uuid := predefined_value_$('demo_stock_kind.expense$');
    transfer uuid := predefined_value_$('demo_stock_kind.transfer$');
    audit uuid := predefined_value_$('demo_stock_kind.audit$');
BEGIN
    IF NOT demo_stock_can_edit(ctx.current_user_ref, true) THEN
        CALL a_log_error(result.msg, result.failed, 'Warehouse document permission is required.'); RETURN;
    END IF;
    IF doc.kind$ IS NULL OR doc.kind$ NOT IN (receipt, expense, transfer, audit, minimum_kind)
       OR doc.date$ IS NULL OR doc.date$ <= timestamp '0001-01-01' THEN
        CALL a_log_error(result.msg, result.failed, 'Choose a document type and date.'); RETURN;
    END IF;
    -- Number allocation, audit cutoffs and changes to either end of a transfer share the transaction.
    PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || ':stock-documents', 0));
    writable := demo_granted_warehouse_nodes(ctx.current_user_ref, true);
    SELECT code$ INTO warehouse_prefix FROM demo_warehouse WHERE ref$ = doc.warehouse$ AND NOT is_group$ AND ref$ = ANY(writable);
    IF NOT FOUND THEN
        CALL a_log_error(result.msg, result.failed, 'Choose a warehouse, not a department.'); RETURN;
    END IF;
    IF doc.kind$ = transfer THEN
        IF doc.destination$ = doc.warehouse$ OR NOT EXISTS (
            SELECT FROM demo_warehouse WHERE ref$ = doc.destination$ AND NOT is_group$ AND ref$ = ANY(writable)
        ) THEN
            CALL a_log_error(result.msg, result.failed, 'Choose a different destination warehouse.'); RETURN;
        END IF;
        warehouse_prefix := 'TBW';
    ELSE
        doc.destination$ := (SELECT (repeat('0', 28) || right(id, 4))::uuid FROM a_type_map WHERE type_name = 'demo_warehouse' AND t_typ = 't');
    END IF;
    IF write_ctx.operation = 'update' THEN
        previous := a_write_temp_row(write_ctx.old_data_rel, NULL::demo_stock_document);
        IF NOT (previous.warehouse$ = ANY(writable))
           OR (previous.kind$ = transfer AND NOT (previous.destination$ = ANY(writable))) THEN
            CALL a_log_error(result.msg, result.failed, 'This warehouse document is unavailable.'); RETURN;
        END IF;
        IF previous.kind$ IS DISTINCT FROM doc.kind$ THEN
            CALL a_log_error(result.msg, result.failed, 'The document type is fixed when it is created.'); RETURN;
        END IF;
    END IF;
    IF doc.is_deleted$ THEN doc.posted$ := false; END IF;
    IF doc.kind$ <> minimum_kind AND ((previous.posted$ AND demo_stock_period_closed(previous.ref$, previous.date$, previous.warehouse$, previous.destination$))
        OR (doc.posted$ AND demo_stock_period_closed(doc.ref$, doc.date$, doc.warehouse$, doc.destination$))) THEN
        CALL a_log_error(result.msg, result.failed, 'A later posted audit has closed this warehouse for that date.'); RETURN;
    END IF;
    IF coalesce(cardinality(doc.lines$), 0) = 0 THEN
        CALL a_log_error(result.msg, result.failed, 'Add at least one SKU.'); RETURN;
    END IF;
    FOREACH line IN ARRAY doc.lines$ LOOP
        IF NOT EXISTS (SELECT FROM demo_sku WHERE ref$ = line.sku$ AND NOT is_group$) THEN
            CALL a_log_error(result.msg, result.failed, 'Choose an item on every line.'); RETURN;
        END IF;
        IF doc.kind$ = audit THEN
            IF line.plan$ IS NULL OR line.actual$ IS NULL OR line.actual$ < 0 THEN
                CALL a_log_error(result.msg, result.failed, 'Enter the planned and counted quantity for each item.'); RETURN;
            END IF;
        ELSIF doc.kind$ = minimum_kind THEN
            IF line.quantity$ IS NULL OR line.quantity$ < 0 THEN
                CALL a_log_error(result.msg, result.failed, 'Minimum stock must be zero or greater.'); RETURN;
            END IF;
        ELSIF line.quantity$ IS NULL OR line.quantity$ <= 0 THEN
            CALL a_log_error(result.msg, result.failed, 'Each quantity must be positive.'); RETURN;
        END IF;
    END LOOP;
    IF doc.kind$ = minimum_kind AND EXISTS (SELECT FROM unnest(doc.lines$) GROUP BY sku$ HAVING count(*) > 1) THEN
        CALL a_log_error(result.msg, result.failed, 'Enter each SKU once per minimum stock document.'); RETURN;
    END IF;
    IF doc.kind$ = audit AND EXISTS (SELECT FROM unnest(doc.lines$) GROUP BY sku$ HAVING count(*) > 1) THEN
        CALL a_log_error(result.msg, result.failed, 'Count each SKU once per audit.'); RETURN;
    END IF;
    IF btrim(coalesce(doc.code$, '')) = '' OR
       (previous.ref$ IS NOT NULL AND doc.code$ = previous.code$ AND doc.warehouse$ <> previous.warehouse$ AND doc.kind$ <> transfer) THEN
        doc.code$ := a_next_document_number(write_ctx.type_id, doc.date$, warehouse_prefix, 6);
    END IF;
    EXECUTE format('UPDATE %s SET code$ = $1, destination$ = $2, posted$ = $3', write_ctx.candidate_data_rel)
        USING doc.code$, doc.destination$, doc.posted$;
END;
$body$ LANGUAGE plpgsql;
