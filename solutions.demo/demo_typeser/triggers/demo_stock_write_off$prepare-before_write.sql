--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_demo_stock_write_off$prepare CASCADE;
CREATE PROCEDURE event_demo_stock_write_off$prepare(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_before_write_ctx
) AS
--MD>>
$body$
DECLARE
    doc demo_stock_write_off := a_write_temp_row(write_ctx.candidate_data_rel, NULL::demo_stock_write_off);
    previous demo_stock_write_off;
    writable uuid[];
    warehouse_prefix text;
    doc_label text;
    line demo_stock_write_off_line;
    wh uuid;
    i integer;
    invalid_sku integer;
    invalid_category integer;
BEGIN
    IF NOT demo_stock_can_edit(ctx.current_user_ref, true) THEN
        CALL a_log_error(result.msg, result.failed, 'Warehouse document permission is required.'); RETURN;
    END IF;
    IF doc.date$ IS NULL OR doc.date$ <= timestamp '0001-01-01' THEN
        CALL a_log_error(result.msg, result.failed, 'Choose a document date.'); RETURN;
    END IF;

    IF write_ctx.operation = 'update' THEN
        previous := a_write_temp_row(write_ctx.old_data_rel, NULL::demo_stock_write_off);
    END IF;

    FOR wh IN
        SELECT DISTINCT w FROM unnest(ARRAY[doc.warehouse$::uuid, previous.warehouse$::uuid]) w
        WHERE w IS NOT NULL AND left(replace(w::text, '-', ''), 28) <> repeat('0', 28)
        ORDER BY w
    LOOP
        PERFORM pg_advisory_xact_lock(hashtext(current_schema() || ':wh-period'), hashtext(wh::text));
    END LOOP;

    writable := demo_granted_warehouse_nodes(ctx.current_user_ref, true);
    SELECT code$ INTO warehouse_prefix FROM demo_warehouse WHERE ref$ = doc.warehouse$ AND NOT is_group$ AND ref$ = ANY(writable);
    IF NOT FOUND THEN
        CALL a_log_error(result.msg, result.failed, 'Choose an accessible warehouse, not a department.'); RETURN;
    END IF;
    IF write_ctx.operation = 'update' AND NOT (previous.warehouse$ = ANY(writable)) THEN
        CALL a_log_error(result.msg, result.failed, 'This stock write-off is unavailable.'); RETURN;
    END IF;

    IF doc.is_deleted$ THEN doc.posted$ := false; END IF;

    IF btrim(coalesce(doc.code$, '')) = '' OR
       (previous.ref$ IS NOT NULL AND doc.code$ = previous.code$ AND doc.warehouse$ <> previous.warehouse$) THEN
        doc.code$ := a_next_document_number(write_ctx.type_id, doc.date$, 'WO-' || warehouse_prefix, 6);
    END IF;
    doc_label := coalesce(nullif(btrim(doc.code$), ''), 'draft write-off');

    IF (previous.posted$ AND demo_stock_period_closed(previous.ref$, previous.date$, previous.warehouse$, NULL))
       OR (doc.posted$ AND demo_stock_period_closed(doc.ref$, doc.date$, doc.warehouse$, NULL)) THEN
        CALL a_log_error(result.msg, result.failed, format('Document %s: a later posted audit has closed this warehouse for that date.', doc_label)); RETURN;
    END IF;

    IF coalesce(cardinality(doc.lines$), 0) = 0 THEN
        CALL a_log_error(result.msg, result.failed, format('Document %s: add at least one SKU line.', doc_label)); RETURN;
    END IF;

    invalid_sku := demo_stock_first_invalid_sku(ARRAY(
        SELECT l.sku$::uuid FROM unnest(doc.lines$) WITH ORDINALITY l ORDER BY l.ordinality
    ));
    invalid_category := a_execute_rls_register_array_query($visible$
        SELECT min(ordinality) FROM unnest($1::uuid[]) WITH ORDINALITY AS l(category, ordinality)
        WHERE NOT EXISTS (SELECT FROM demo_expense_category c WHERE c.ref$ = l.category AND NOT c.is_deleted$)
    $visible$, current_schema(), ARRAY[ARRAY(
        SELECT l.expense_category$::uuid FROM unnest(doc.lines$) WITH ORDINALITY l ORDER BY l.ordinality
    )::text])::integer;
    FOR i IN 1..cardinality(doc.lines$) LOOP
        line := doc.lines$[i];
        IF i = invalid_sku THEN
            CALL a_log_error(result.msg, result.failed, format('Document %s, line %s: choose an item.', doc_label, i)); RETURN;
        END IF;
        IF line.quantity$ IS NULL OR line.quantity$ <= 0 THEN
            CALL a_log_error(result.msg, result.failed, format('Document %s, line %s: quantity must be positive.', doc_label, i)); RETURN;
        END IF;
        IF i = invalid_category THEN
            CALL a_log_error(result.msg, result.failed, format('Document %s, line %s: choose an expense category.', doc_label, i)); RETURN;
        END IF;
    END LOOP;

    doc.comment$ := coalesce(doc.comment$, '');

    EXECUTE format('UPDATE %s SET code$ = $1, posted$ = $2, comment$ = $3', write_ctx.candidate_data_rel)
        USING doc.code$, doc.posted$, doc.comment$;
END;
$body$ LANGUAGE plpgsql;
