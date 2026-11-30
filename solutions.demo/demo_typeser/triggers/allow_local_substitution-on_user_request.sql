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
        SELECT FROM a_auth_user actor JOIN a_auth_user target ON target.id = ctx.current_user_ref
        WHERE actor.id = ctx.real_user_ref AND actor.email <> '<undefined>'
          AND ((actor.email = '1@localhost' AND actor.dba IS TRUE AND current_setting('typeser.environment') IN ('dev','local_prod'))
            OR (target.email IN ('warehouse.west@demo.typeser.com','warehouse.east@demo.typeser.com')
                AND target.dba IS FALSE AND target.corp IS FALSE AND target.dev IS FALSE))
    ) THEN
        result.user_substitution_allowed := true;
    END IF;
END;
$$ LANGUAGE plpgsql;
