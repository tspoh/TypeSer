-- Run with psql "<authorized-test-database-url>" -v schema=<schema> -X -v ON_ERROR_STOP=1 -f src/test/postgres/check-operation-message-debug.sql
-- Read-only checks of the installed configuration runtime. No persistent state is changed.
BEGIN READ ONLY;
SET LOCAL search_path = :"schema", pg_temp;

DO $checks$
DECLARE
    messages text[] := ARRAY[]::text[];
    failed boolean := false;
    plain_error text := 'e:Unknown DB Error';
    raw_messages text[] := ARRAY[
        'd:SQL Error:P0001-private SQL diagnostic',
        'e:Unknown DB Error',
        'd:{"v":1,"text":"private SQL diagnostic"}',
        'w:Warning', 'i:Information', 'm:Message'
    ];
BEGIN
    CALL a_log_exception(messages, failed, false, 'P0001', 'private SQL diagnostic');
    IF NOT failed OR cardinality(messages) <> 1 OR
       (substring(messages[1] FROM 3)::jsonb ->> 'text') <> 'Unknown DB Error' OR
       left(messages[1], 2) <> 'e:' THEN
        RAISE EXCEPTION 'Non-debug SQL failure exposed details or lost its generic error';
    END IF;

    messages := ARRAY[]::text[];
    failed := false;
    CALL a_log_exception(messages, failed, true, 'P0001', 'private SQL diagnostic');
    IF NOT failed OR cardinality(messages) <> 2 OR left(messages[1], 2) <> 'd:' OR
       (substring(messages[1] FROM 3)::jsonb ->> 'text') <> 'SQL Error:P0001-private SQL diagnostic' THEN
        RAISE EXCEPTION 'Authenticated debug SQL diagnostic was not retained';
    END IF;

    IF a_client_messages(raw_messages, false) IS DISTINCT FROM
       ARRAY[plain_error, 'w:Warning', 'i:Information', 'm:Message'] OR
       a_client_messages(raw_messages, NULL) IS DISTINCT FROM a_client_messages(raw_messages, false) OR
       a_client_messages(raw_messages, true) IS DISTINCT FROM raw_messages THEN
        RAISE EXCEPTION 'Client diagnostic filtering changed message order or debug authority';
    END IF;

    messages := ARRAY[]::text[];
    failed := false;
    CALL a_log_exception(messages, failed, false, 'P0001', 'e:Business rule refused');
    IF NOT failed OR messages IS DISTINCT FROM ARRAY['e:Business rule refused'] THEN
        RAISE EXCEPTION 'Explicit business refusal was hidden or rewritten';
    END IF;
END;
$checks$;

ROLLBACK;
