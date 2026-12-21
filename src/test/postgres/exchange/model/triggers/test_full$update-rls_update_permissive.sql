--<<MD
-- Trigger type: rls_update_permissive
DROP POLICY IF EXISTS a_rls_38 ON test_full;
CREATE POLICY a_rls_38
ON test_full
AS PERMISSIVE
FOR UPDATE
TO r1_runtime
--MD>>
USING (a_current_user_ref() IS NOT NULL)
WITH CHECK (a_current_user_ref() IS NOT NULL);
