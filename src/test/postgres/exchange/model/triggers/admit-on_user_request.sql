--<<MD
-- Trigger type: on_user_request
DROP PROCEDURE IF EXISTS event_admit CASCADE;
CREATE PROCEDURE event_admit(
    IN ctx a_ctx,
    INOUT result a_result
) AS
--MD>>
$body$
BEGIN
    PERFORM nextval('fixture_admissions');
    INSERT INTO fixture_events VALUES ('admit', jsonb_build_object('site',ctx.site));
    CALL fixture_boundary(ctx,fixture_flag('during_admission')#>>'{}');
    IF fixture_flag('admission_write')='true' THEN
        DECLARE saved jsonb;
        BEGIN
            CALL a_call_json_save_obj(ctx,result,fixture_type('test_partner'),
                '{"-2":"Admission","-3":"ADMIT"}',saved);
        END;
    END IF;
    IF EXISTS (SELECT FROM fixture_flags WHERE key = 'deny_request') THEN
        CALL a_log_error(result.msg, result.failed, 'Admission denied');
    END IF;
END;
$body$ LANGUAGE plpgsql;
