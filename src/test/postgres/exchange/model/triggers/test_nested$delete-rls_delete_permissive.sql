--<<MD
-- Trigger type: rls_delete_permissive
DROP POLICY IF EXISTS a_rls_57 ON test_nested;
CREATE POLICY a_rls_57
ON test_nested
AS PERMISSIVE
FOR DELETE
TO r1_runtime
--MD>>
USING (a_current_user_ref() IS NOT NULL);
