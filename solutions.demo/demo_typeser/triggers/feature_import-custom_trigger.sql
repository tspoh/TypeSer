--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_feature_import CASCADE;
CREATE PROCEDURE event_feature_import(
    IN ctx a_ctx,
    IN input_value demo_link_input,
    INOUT result a_result,
    OUT output_value demo_link_result
) AS
--MD>>
$body$
DECLARE
    receipt demo_import_receipt%ROWTYPE;
    request demo_request;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF length(btrim(input_value.key$)) NOT BETWEEN 1 AND 100 OR length(btrim(input_value.text$)) NOT BETWEEN 1 AND 100 THEN
        CALL a_log_error(result.msg, result.failed, 'Enter an external key and title of up to 100 characters each.'); RETURN;
    END IF;
    IF NOT demo_workspace_member(ctx.current_user_ref) THEN
        CALL a_log_error(result.msg, result.failed, 'An application account is required.'); RETURN;
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || '/' || ctx.current_user_ref::text || '/' || btrim(input_value.key$), 0));
    SELECT * INTO receipt FROM demo_import_receipt WHERE user$ = ctx.current_user_ref AND external_key$ = btrim(input_value.key$);
    IF FOUND THEN
        IF receipt.original_title$ IS DISTINCT FROM btrim(input_value.text$) THEN
            CALL a_log_error(result.msg, result.failed, 'This delivery key already identifies a different title.'); RETURN;
        END IF;
        output_value.message$ := 'Already accepted: ' || receipt.request$::text;
        RETURN;
    END IF;
    request.description$ := btrim(input_value.text$);
    request.state$ := predefined_value_$('demo_request_state.new')::demo_request_state$_ref;
    CALL a_call_save_obj(ctx, result, request);
    IF result.failed THEN RETURN; END IF;
    INSERT INTO demo_import_receipt (user$, external_key$, original_title$, request$)
        VALUES (ctx.current_user_ref, btrim(input_value.key$), request.description$, request.ref$);
    output_value.message$ := 'Accepted: ' || request.ref$::text;
END;
$body$ LANGUAGE plpgsql;
