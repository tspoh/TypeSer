--<<MD
-- Trigger type: on_configuration_saved
-- Trigger OnConfigurationSaved: initialize
--MD>>

-- The ordinary combined Save to PG transaction runs this before its publication marker advances.
DO $initialize_empty$
DECLARE
    administrator_ref uuid;
BEGIN
    IF a_configuration_is_published() THEN
        RETURN;
    END IF;
    SELECT id::uuid INTO STRICT administrator_ref
    FROM a_auth_user
    WHERE email = '1@localhost' AND dba IS TRUE;

    INSERT INTO app_user (ref$, description$, version$)
    VALUES (administrator_ref::app_user$_ref, '1@localhost', 0)
    ON CONFLICT (ref$) DO NOTHING;

    INSERT INTO demo_request_permission (user$, can_edit_requests$)
    VALUES (administrator_ref::app_user$_ref, true)
    ON CONFLICT (user$) DO NOTHING;
    IF FOUND THEN PERFORM a_invalidate_capabilities(); END IF;

END;
$initialize_empty$;
