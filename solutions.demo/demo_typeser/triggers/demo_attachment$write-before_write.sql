--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_demo_attachment$write CASCADE;
CREATE PROCEDURE event_demo_attachment$write(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_before_write_ctx
) AS
--MD>>
$body$
DECLARE
    candidate record;
    previous record;
    reason text;
    required_owner uuid;
    previous_owner uuid;
    added_by uuid := ctx.current_user_ref;
    changed_by uuid := ctx.current_user_ref;
    added_at demo_attachment.created_at$%TYPE;
    changed_at demo_attachment.updated_at$%TYPE;
BEGIN
    IF result.failed THEN RETURN; END IF;
    EXECUTE format('SELECT owner$::uuid AS owner, file_name$ AS name, file$ AS version FROM %s', write_ctx.candidate_data_rel)
        INTO STRICT candidate;
    IF nullif(btrim(candidate.name), '') IS NULL OR candidate.owner IS NULL THEN
        CALL a_log_error(result.msg, result.failed, 'Choose an owner and a file name.');
        RETURN;
    END IF;

    changed_at := statement_timestamp() AT TIME ZONE 'UTC';
    added_at := changed_at;
    IF write_ctx.operation = 'update' THEN
        EXECUTE format('SELECT owner$::uuid AS owner, file_name$ AS name, file$ AS version, created_by$, created_at$, updated_by$, updated_at$ FROM %s', write_ctx.old_data_rel)
            INTO STRICT previous;
        previous_owner := previous.owner;
        added_by := previous.created_by$;
        added_at := previous.created_at$;
        IF (candidate.owner, candidate.name, candidate.version) IS NOT DISTINCT FROM (previous.owner, previous.name, previous.version) THEN
            changed_by := previous.updated_by$;
            changed_at := previous.updated_at$;
        END IF;
    END IF;

    FOR required_owner IN SELECT DISTINCT owner FROM unnest(ARRAY[candidate.owner, previous_owner]) AS owners(owner) WHERE owner IS NOT NULL ORDER BY owner LOOP
        -- Serialize a file write against physical deletion of its document owner.
        PERFORM 1 FROM demo_purchase_receipt WHERE ref$ = required_owner FOR KEY SHARE;
        PERFORM 1 FROM demo_sales_invoice WHERE ref$ = required_owner FOR KEY SHARE;
        PERFORM 1 FROM demo_stock_transfer WHERE ref$ = required_owner FOR KEY SHARE;
        PERFORM 1 FROM demo_stock_write_off WHERE ref$ = required_owner FOR KEY SHARE;
        PERFORM 1 FROM demo_warehouse_audit WHERE ref$ = required_owner FOR KEY SHARE;
        PERFORM 1 FROM demo_minimum_stock WHERE ref$ = required_owner FOR KEY SHARE;
        PERFORM 1 FROM demo_payment WHERE ref$ = required_owner FOR KEY SHARE;
        reason := demo_attachment_owner_write_error(ctx.current_user_ref, required_owner);
        IF reason IS NOT NULL THEN
            CALL a_log_error(result.msg, result.failed, reason);
            RETURN;
        END IF;
    END LOOP;

    EXECUTE format('UPDATE %s SET description$ = left(file_name$, 100), created_by$ = $1, created_at$ = $2, updated_by$ = $3, updated_at$ = $4', write_ctx.candidate_data_rel)
        USING added_by, added_at, changed_by, changed_at;
END;
$body$ LANGUAGE plpgsql;
