--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_ordinary CASCADE;
CREATE PROCEDURE event_ordinary(
    IN ctx a_ctx,
    IN input_value exch_import_in,
    INOUT result a_result,
    OUT output_value exch_import_out
) AS
--MD>>
$body$
BEGIN
    INSERT INTO fixture_events VALUES ('ordinary','{}');
    IF coalesce((ctx.hook).step,0)=0 THEN CALL fixture_boundary(ctx,fixture_flag('ordinary')#>>'{}'); END IF;
    output_value.result_json$ := 'ordinary';
END;
$body$ LANGUAGE plpgsql;
