--<<MD
-- Trigger type: rls_delete_permissive
DROP POLICY IF EXISTS a_rls_42 ON test_calendar;
CREATE POLICY a_rls_42
ON test_calendar
AS PERMISSIVE
FOR DELETE
TO r1_runtime
--MD>>
USING (a_current_user_ref() IS NOT NULL);
