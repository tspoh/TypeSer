--<<MD
-- Trigger type: rls_insert_permissive
DROP POLICY IF EXISTS a_rls_40 ON test_calendar;
CREATE POLICY a_rls_40
ON test_calendar
AS PERMISSIVE
FOR INSERT
TO r1_runtime
--MD>>
WITH CHECK (a_current_user_ref() IS NOT NULL);
