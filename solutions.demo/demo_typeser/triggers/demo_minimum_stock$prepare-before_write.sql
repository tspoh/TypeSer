--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_demo_minimum_stock$prepare CASCADE;
CREATE PROCEDURE event_demo_minimum_stock$prepare(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_before_write_ctx
) AS
--MD>>
$body$
DECLARE
    doc demo_minimum_stock := a_write_temp_row(write_ctx.candidate_data_rel, NULL::demo_minimum_stock);
    previous demo_minimum_stock;
    writable uuid[];
    warehouse_prefix text;
    doc_label text;
    line demo_minimum_stock_line;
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
        previous := a_write_temp_row(write_ctx.old_data_rel, NULL::demo_minimum_stock);
    END IF;

    writable := demo_granted_warehouse_nodes(ctx.current_user_ref, true);
    SELECT code$ INTO warehouse_prefix FROM demo_warehouse WHERE ref$ = doc.warehouse$ AND NOT is_group$ AND ref$ = ANY(writable);
    IF NOT FOUND THEN
        CALL a_log_error(result.msg, result.failed, 'Choose an accessible warehouse, not a department.'); RETURN;
    END IF;
    IF write_ctx.operation = 'update' AND NOT (previous.warehouse$ = ANY(writable)) THEN
        CALL a_log_error(result.msg, result.failed, 'This minimum stock document is unavailable.'); RETURN;
    END IF;

    IF doc.is_deleted$ THEN doc.posted$ := false; END IF;

    IF btrim(coalesce(doc.code$, '')) = '' OR
       (previous.ref$ IS NOT NULL AND doc.code$ = previous.code$ AND doc.warehouse$ <> previous.warehouse$) THEN
        doc.code$ := a_next_document_number(write_ctx.type_id, doc.date$, 'MN-' || warehouse_prefix, 6);
    END IF;
    doc_label := coalesce(nullif(btrim(doc.code$), ''), 'draft minimum stock');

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
        IF line.minimum$ IS NULL OR line.minimum$ < 0 THEN
            CALL a_log_error(result.msg, result.failed, format('Document %s, line %s: minimum stock must be zero or greater.', doc_label, i)); RETURN;
        END IF;
    END LOOP;

    IF EXISTS (SELECT FROM unnest(doc.lines$) GROUP BY sku$ HAVING count(*) > 1) THEN
        CALL a_log_error(result.msg, result.failed, format('Document %s: enter each SKU once per minimum stock document.', doc_label)); RETURN;
    END IF;

    doc.comment$ := coalesce(doc.comment$, '');

    EXECUTE format('UPDATE %s SET code$ = $1, posted$ = $2, comment$ = $3', write_ctx.candidate_data_rel)
        USING doc.code$, doc.posted$, doc.comment$;
END;
$body$ LANGUAGE plpgsql;
