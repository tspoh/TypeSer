--<<MD
-- Trigger type: rls_delete_permissive
DROP POLICY IF EXISTS a_rls_39 ON test_full;
CREATE POLICY a_rls_39
ON test_full
AS PERMISSIVE
FOR DELETE
TO r1_runtime
--MD>>
USING (a_current_user_ref() IS NOT NULL);
