--<<MD
-- Trigger type: rls_update_permissive
DROP POLICY IF EXISTS a_rls_53 ON test_sort;
CREATE POLICY a_rls_53
ON test_sort
AS PERMISSIVE
FOR UPDATE
TO r1_runtime
--MD>>
USING (a_current_user_ref() IS NOT NULL)
WITH CHECK (a_current_user_ref() IS NOT NULL);
