--<<MD
-- Trigger type: on_write
DROP PROCEDURE IF EXISTS event_demo_payment$post CASCADE;
CREATE PROCEDURE event_demo_payment$post(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_on_write_ctx
) AS
--MD>>
$body$
DECLARE
    pay demo_payment := a_write_temp_row(write_ctx.stored_data_rel, NULL::demo_payment);
    debt_kind uuid;
    settlement_row demo_settlement;
    movements demo_settlement[] := '{}';
    lock_rows demo_settlement[] := '{}';
    lock_item demo_settlement;
    k record;
    err text;
BEGIN
    IF result.failed THEN RETURN; END IF;
    debt_kind := CASE WHEN pay.operation$ = predefined_value_$('demo_payment_kind.customer_payment$')
                      THEN predefined_value_$('demo_debt_kind.receivable$')
                      ELSE predefined_value_$('demo_debt_kind.payable$') END;

    -- Lock every old and new (counterparty, debt_kind) pair in deterministic order before reading balances.
    FOR k IN
        SELECT DISTINCT counterparty$::uuid AS cp, debt_kind$::uuid AS dk
        FROM (
            SELECT counterparty$, debt_kind$ FROM demo_settlement WHERE recorder$ = pay.ref$::uuid AND active$
            UNION ALL
            SELECT pay.counterparty$, debt_kind WHERE pay.posted$
        ) touched
        ORDER BY 1, 2
    LOOP
        lock_item := NULL;
        lock_item.counterparty$ := k.cp;
        lock_item.debt_kind$ := k.dk;
        lock_rows := array_append(lock_rows, lock_item);
    END LOOP;

    IF cardinality(lock_rows) > 0 THEN
        CALL a_call_lock_register_dimensions(ctx, result, 'exclusive', lock_rows);
        IF result.failed THEN RETURN; END IF;
    END IF;

    IF pay.posted$ THEN
        settlement_row := NULL;
        settlement_row.active$ := true;
        settlement_row.is_debit$ := false;
        settlement_row.rn$ := 1;
        settlement_row.period$ := pay.date$;
        settlement_row.recorder$ := pay.ref$::uuid;
        settlement_row.counterparty$ := pay.counterparty$;
        settlement_row.debt_kind$ := debt_kind;
        settlement_row.amount$ := pay.amount$;
        movements := ARRAY[settlement_row];
    END IF;

    -- Verify running settlement balance stays >= 0 at every point in time for all touched keys.
    err := demo_settlement_validate_history(ctx, pay.ref$::uuid, movements);
    IF err IS NOT NULL THEN
        CALL a_log_error(result.msg, result.failed, err); RETURN;
    END IF;

    CALL a_call_save_register_set(ctx, result, pay.ref$::uuid, movements, 'replace');
END;
$body$ LANGUAGE plpgsql;
