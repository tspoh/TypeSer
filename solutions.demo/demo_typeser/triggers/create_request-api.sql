--<<MD
-- Trigger type: api
DROP PROCEDURE IF EXISTS event_create_request CASCADE;
CREATE PROCEDURE event_create_request(
    IN ctx a_ctx,
    IN input_value mcp_create_request_input,
    INOUT result a_result,
    OUT output_value mcp_request_result
) AS
--MD>>
$$
DECLARE
    saved_request demo_request;
BEGIN
    IF result.failed THEN RETURN; END IF;
    saved_request.description$ := input_value.title$;
    saved_request.state$ := predefined_value_$('demo_request_state.new')::demo_request_state$_ref;
    -- NULL ref/version is the ordinary new-object contract; the save path allocates identity.
    CALL a_call_save_obj(ctx, result, saved_request);
    IF result.failed THEN RETURN; END IF;
    output_value.request$ := saved_request.ref$;
    output_value.title$ := saved_request.description$;
    output_value.status$ := saved_request.state$;
    output_value.requester$ := saved_request.requested_by$;
END;
$$ LANGUAGE plpgsql;
