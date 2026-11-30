--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_mcp CASCADE;
CREATE PROCEDURE event_mcp(
    IN ctx a_ctx,
    IN input_value site_http_request,
    INOUT result a_result,
    OUT output_value site_http_response
) AS
--MD>>
$$
BEGIN
    IF result.failed THEN RETURN; END IF;
    CALL a_mcp_exchange(ctx, input_value, output_value);
END;
$$ LANGUAGE plpgsql;
