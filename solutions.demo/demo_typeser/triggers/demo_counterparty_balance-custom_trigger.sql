--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_demo_counterparty_balance CASCADE;
CREATE PROCEDURE event_demo_counterparty_balance(
    IN ctx a_ctx,
    IN input_value demo_counterparty_balance_input,
    INOUT result a_result,
    OUT output_value demo_counterparty_balance_result
) AS
--MD>>
$body$
DECLARE
    at_ts timestamp := nullif(input_value.as_of$, timestamp '0001-01-01');
    excl uuid := CASE WHEN input_value.exclude_payment$ IS NULL
                           OR left(replace(input_value.exclude_payment$::text, '-', ''), 28) = repeat('0', 28)
                      THEN NULL ELSE input_value.exclude_payment$::uuid END;
    can_view boolean := false;
    bal numeric := 0;
BEGIN
    output_value := NULL;
    output_value.visible$ := false;
    output_value.balance$ := 0;

    IF input_value.counterparty$ IS NULL
       OR left(replace(input_value.counterparty$::text, '-', ''), 28) = repeat('0', 28)
       OR input_value.debt_kind$ IS NULL
       OR left(replace(input_value.debt_kind$::text, '-', ''), 28) = repeat('0', 28) THEN
        RETURN;
    END IF;

    can_view := a_execute_rls_register_array_query(
        'SELECT EXISTS (SELECT FROM demo_counterparty WHERE ref$ = $1::uuid) AND demo_finance_counterparty_visible($1::uuid)',
        current_schema(), ARRAY[input_value.counterparty$::text])::boolean;
    IF NOT can_view THEN
        RETURN;
    END IF;

    output_value.visible$ := true;
    bal := a_execute_rls_register_array_query($bal$
        SELECT coalesce(sum(CASE WHEN is_debit$ THEN amount$ ELSE -amount$ END), 0)
        FROM demo_settlement
        WHERE active$
          AND counterparty$ = $1::uuid
          AND debt_kind$ = $2::uuid
          AND ($3::uuid IS NULL OR recorder$::uuid <> $3::uuid)
          AND ($4::timestamp IS NULL OR period$ < $4::timestamp
               OR (period$ = $4::timestamp AND ($3::uuid IS NULL OR recorder$::uuid < $3::uuid)))
    $bal$, current_schema(), ARRAY[
        input_value.counterparty$::text,
        input_value.debt_kind$::text,
        excl::text,
        at_ts::text
    ])::numeric;
    output_value.balance$ := greatest(coalesce(bal, 0), 0);
END;
$body$ LANGUAGE plpgsql;
