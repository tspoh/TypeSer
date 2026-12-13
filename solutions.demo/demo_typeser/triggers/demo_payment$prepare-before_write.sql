--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_demo_payment$prepare CASCADE;
CREATE PROCEDURE event_demo_payment$prepare(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_before_write_ctx
) AS
--MD>>
$body$
DECLARE
    pay demo_payment := a_write_temp_row(write_ctx.candidate_data_rel, NULL::demo_payment);
    previous demo_payment;
    cp demo_counterparty;
    customer_op uuid := predefined_value_$('demo_payment_kind.customer_payment$');
    supplier_op uuid := predefined_value_$('demo_payment_kind.supplier_payment$');
BEGIN
    IF NOT demo_can_edit_finance(ctx.current_user_ref) THEN
        CALL a_log_error(result.msg, result.failed, 'Document and finance write permissions are required for payments.'); RETURN;
    END IF;
    IF pay.date$ IS NULL OR pay.date$ <= timestamp '0001-01-01' THEN
        CALL a_log_error(result.msg, result.failed, 'Enter a valid payment date and time.'); RETURN;
    END IF;
    IF pay.operation$ IS NULL OR pay.operation$ NOT IN (customer_op, supplier_op) THEN
        CALL a_log_error(result.msg, result.failed, 'Choose Customer payment or Supplier payment.'); RETURN;
    END IF;
    SELECT * INTO cp FROM demo_counterparty WHERE ref$ = pay.counterparty$ AND NOT is_deleted$;
    IF NOT FOUND OR NOT demo_finance_counterparty_writable(ctx.current_user_ref, cp.ref$::uuid) THEN
        CALL a_log_error(result.msg, result.failed, 'Choose an accessible counterparty.'); RETURN;
    END IF;
    IF pay.operation$ = customer_op AND NOT cp.is_customer$ THEN
        CALL a_log_error(result.msg, result.failed, format('Counterparty %s is not marked as a customer.', cp.description$)); RETURN;
    END IF;
    IF pay.operation$ = supplier_op AND NOT cp.is_supplier$ THEN
        CALL a_log_error(result.msg, result.failed, format('Counterparty %s is not marked as a supplier.', cp.description$)); RETURN;
    END IF;
    IF pay.amount$ IS NULL OR pay.amount$ <= 0 THEN
        CALL a_log_error(result.msg, result.failed, 'Payment amount must be positive.'); RETURN;
    END IF;
    pay.amount$ := round(pay.amount$, 2);
    IF write_ctx.operation = 'update' THEN
        previous := a_write_temp_row(write_ctx.old_data_rel, NULL::demo_payment);
        IF NOT demo_finance_counterparty_writable(ctx.current_user_ref, previous.counterparty$::uuid) THEN
            CALL a_log_error(result.msg, result.failed, 'This payment is outside your accessible scope.'); RETURN;
        END IF;
    END IF;
    IF pay.is_deleted$ THEN pay.posted$ := false; END IF;
    IF btrim(coalesce(pay.code$, '')) = '' THEN
        pay.code$ := a_next_document_number(write_ctx.type_id, pay.date$, 'PAY', 6);
    END IF;
    pay.comment$ := coalesce(pay.comment$, '');
    EXECUTE format('UPDATE %s SET code$ = $1, amount$ = $2, posted$ = $3, comment$ = $4', write_ctx.candidate_data_rel)
        USING pay.code$, pay.amount$, pay.posted$, pay.comment$;
END;
$body$ LANGUAGE plpgsql;
