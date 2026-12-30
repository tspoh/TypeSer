--<<MD
-- Trigger type: on_user_request
DROP PROCEDURE IF EXISTS event_allow_local_substitution CASCADE;
CREATE PROCEDURE event_allow_local_substitution(
    IN ctx a_ctx,
    INOUT result a_result
) AS
--MD>>
$$
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF ctx.request_mode IN ('www', 'corp', 'dev') AND EXISTS (
        SELECT FROM a_auth_user auth_user
        WHERE auth_user.id = ctx.real_user_ref
          AND auth_user.email = '1@localhost'
          AND auth_user.dba IS TRUE
    ) THEN
        result.user_substitution_allowed := true;
    END IF;
END;
$$ LANGUAGE plpgsql;
