--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_demo_payment$prepare CASCADE;
CREATE PROCEDURE event_demo_payment$prepare(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_before_write_ctx,
    INOUT object_row anyelement
) AS
--MD>>
$body$
DECLARE
    pay demo_payment := object_row;
    previous demo_payment;
    cp demo_counterparty;
    customer_op uuid := predefined_value_$('demo_payment_kind.customer_payment$');
    supplier_op uuid := predefined_value_$('demo_payment_kind.supplier_payment$');
    contribution_op uuid := predefined_value_$('demo_payment_kind.owner_contribution$');
BEGIN
    IF NOT demo_can_edit_finance(ctx.current_user_ref) THEN
        CALL a_log_error(result.msg, result.failed, 'Document and finance write permissions are required for payments.'); RETURN;
    END IF;
    IF pay.date$ IS NULL OR pay.date$ <= timestamp '0001-01-01' THEN
        CALL a_log_error(result.msg, result.failed, 'Enter a valid payment date and time.'); RETURN;
    END IF;
    IF pay.operation$ IS NULL OR pay.operation$ NOT IN (customer_op, supplier_op, contribution_op) THEN
        CALL a_log_error(result.msg, result.failed, 'Choose a payment operation.'); RETURN;
    END IF;
    IF pay.operation$ = contribution_op AND pay.counterparty$ IS DISTINCT FROM predefined_value_$('demo_counterparty.owner$') THEN
        CALL a_log_error(result.msg, result.failed, 'Choose the business owner for a capital contribution.'); RETURN;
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
        SELECT p.* INTO STRICT previous FROM demo_payment AS p WHERE p.ref$ = write_ctx.ref;
        IF NOT demo_finance_counterparty_writable(ctx.current_user_ref, previous.counterparty$::uuid) THEN
            CALL a_log_error(result.msg, result.failed, 'This payment is outside your accessible scope.'); RETURN;
        END IF;
    END IF;
    IF pay.is_deleted$ THEN pay.posted$ := false; END IF;
    IF btrim(coalesce(pay.code$, '')) = '' THEN
        pay.code$ := a_next_document_number(write_ctx.type_id, pay.date$,
            CASE WHEN pay.operation$ = contribution_op THEN 'CAP' ELSE 'PAY' END, 6);
    END IF;
    pay.comment$ := coalesce(pay.comment$, '');
    object_row := pay;
END;
$body$ LANGUAGE plpgsql;
