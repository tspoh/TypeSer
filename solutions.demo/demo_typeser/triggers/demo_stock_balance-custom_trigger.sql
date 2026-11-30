--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_demo_stock_balance CASCADE;
CREATE PROCEDURE event_demo_stock_balance(
    IN ctx a_ctx,
    IN input_value demo_stock_balance_input,
    INOUT result a_result,
    OUT output_value demo_stock_balance_result
) AS
--MD>>
$body$
DECLARE
    balances demo_sku_stock$balance[] := '{}';
    warehouse_field text;
    at_date timestamp := nullif(input_value.as_of$, timestamp '0001-01-01');
BEGIN
    IF NOT a_execute_rls_register_array_query('SELECT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = $1::uuid AND NOT is_group$)', current_schema(), ARRAY[input_value.warehouse$::text])::boolean THEN
        CALL a_log_error(result.msg, result.failed, 'Select a warehouse to read stock.'); RETURN;
    END IF;
    SELECT f.field_id INTO STRICT warehouse_field FROM a_type_field_map f JOIN a_type_map t ON t.id = f.owner_id
    WHERE t.type_name = 'demo_sku_stock' AND t.t_typ = 't' AND f.field_name = 'warehouse$';
    CALL a_call_read_register_balance(ctx, result, at_date, true,
        jsonb_build_object(warehouse_field, input_value.warehouse$), balances);
    IF result.failed THEN RETURN; END IF;
    -- Exclude this recorder's correction while refilling an existing audit.
    output_value.rows$ := a_execute_rls_register_array_query($visible$
    WITH own AS (
        SELECT sku$, sum(CASE WHEN is_debit$ THEN quantity$ ELSE -quantity$ END) AS qty
        FROM demo_sku_stock WHERE recorder$ = $1::uuid AND warehouse$ = $2::uuid AND active$
            AND ($3::timestamp IS NULL OR period$ <= $3::timestamp)
        GROUP BY sku$
    ), minimums AS (
        SELECT DISTINCT ON (sku$) sku$, minimum$ FROM demo_sku_minimum
        WHERE warehouse$ = $2::uuid AND active$ AND ($3::timestamp IS NULL OR period$ <= $3::timestamp)
        ORDER BY sku$, period$ DESC, recorder$ DESC, rn$ DESC
    )
    SELECT coalesce(array_agg(ROW(s.ref$, s.code$, s.uom$, coalesce(b.quantity$, 0) - coalesce(o.qty, 0), s.parent$, s.is_group$, coalesce(m.minimum$, 0), m.sku$ IS NOT NULL)::demo_stock_balance_row
        ORDER BY s.is_group$ DESC, coalesce(b.quantity$, 0) - coalesce(o.qty, 0) DESC, s.description$, s.ref$), ARRAY[]::demo_stock_balance_row[])
        FROM demo_sku s LEFT JOIN unnest($4::demo_sku_stock$balance[]) b ON b.sku$ = s.ref$
        LEFT JOIN minimums m ON m.sku$ = s.ref$
        LEFT JOIN own o ON o.sku$ = s.ref$
    $visible$, current_schema(), ARRAY[input_value.audit$::text, input_value.warehouse$::text, at_date::text, balances::text])::demo_stock_balance_row[];
END;
$body$ LANGUAGE plpgsql;
