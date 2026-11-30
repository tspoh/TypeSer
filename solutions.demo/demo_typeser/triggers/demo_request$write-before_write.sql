--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_demo_request$write CASCADE;
CREATE PROCEDURE event_demo_request$write(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_before_write_ctx
) AS
--MD>>
$$
DECLARE
    candidate_title text;
    candidate_state uuid;
    candidate_owner uuid;
    previous_owner uuid;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF NOT demo_can_edit_requests(ctx.current_user_ref) THEN
        CALL a_log_error(result.msg, result.failed, 'Permission to edit requests is required.');
        RETURN;
    END IF;

    EXECUTE format('SELECT description$, state$::uuid, requested_by$::uuid FROM %s', write_ctx.candidate_data_rel)
        INTO STRICT candidate_title, candidate_state, candidate_owner;
    IF candidate_title IS NULL OR btrim(candidate_title) = '' THEN
        CALL a_log_error(result.msg, result.failed, 'A request title is required.');
        RETURN;
    END IF;
    IF NOT EXISTS (SELECT FROM demo_request_state WHERE ref$::uuid = candidate_state) THEN
        CALL a_log_error(result.msg, result.failed, 'Choose a request status.');
        RETURN;
    END IF;

    IF write_ctx.operation = 'insert' THEN
        -- Ownership is a server assignment, never a client-selected identity.
        EXECUTE format('UPDATE %s SET requested_by$ = $1::app_user$_ref', write_ctx.candidate_data_rel)
            USING ctx.current_user_ref::uuid;
    ELSIF write_ctx.operation = 'update' THEN
        EXECUTE format('SELECT requested_by$::uuid FROM %s', write_ctx.old_data_rel) INTO STRICT previous_owner;
        IF previous_owner IS DISTINCT FROM ctx.current_user_ref::uuid
            OR candidate_owner IS DISTINCT FROM previous_owner THEN
            CALL a_log_error(result.msg, result.failed, 'Only the requester may edit a request; its owner cannot change.');
            RETURN;
        END IF;
    ELSE
        CALL a_log_error(result.msg, result.failed, 'Unsupported request write operation.');
    END IF;
END;
$$ LANGUAGE plpgsql;
