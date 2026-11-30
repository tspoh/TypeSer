--<<MD
-- Trigger type: api
DROP PROCEDURE IF EXISTS event_get_request CASCADE;
CREATE PROCEDURE event_get_request(
    IN ctx a_ctx,
    IN input_value mcp_get_request_input,
    INOUT result a_result,
    OUT output_value mcp_request_result
) AS
--MD>>
$$
DECLARE
    found_count integer;
    found_rows jsonb;
    accessible_request demo_request;
BEGIN
    IF result.failed THEN RETURN; END IF;
    SELECT query.row_count, query.rows INTO STRICT found_count, found_rows
    FROM a_execute_rls_list_query(
        $read_request$SELECT count(*)::integer, COALESCE(jsonb_agg(to_jsonb(accessible)), '[]'::jsonb)
          FROM (SELECT ref$, description$, state$, requested_by$
                FROM demo_request WHERE ref$::uuid = $1) AS accessible$read_request$,
        input_value.request$::uuid,
        current_schema()
    ) AS query;
    IF found_count = 0 THEN
        CALL a_log_error(result.msg, result.failed, 'Request is unavailable.');
        RETURN;
    END IF;
    IF found_count IS DISTINCT FROM 1 OR jsonb_typeof(found_rows) IS DISTINCT FROM 'array'
        OR jsonb_array_length(found_rows) IS DISTINCT FROM 1 THEN
        RAISE EXCEPTION 'Unexpected typed request read result';
    END IF;
    SELECT item.* INTO STRICT accessible_request
    FROM jsonb_populate_record(NULL::demo_request, found_rows -> 0) AS item;
    output_value.request$ := accessible_request.ref$;
    output_value.title$ := accessible_request.description$;
    output_value.status$ := accessible_request.state$;
    output_value.requester$ := accessible_request.requested_by$;
END;
$$ LANGUAGE plpgsql;
