--<<MD
-- Trigger type: rls_delete_permissive
DROP POLICY IF EXISTS a_rls_33 ON assignments;
CREATE POLICY a_rls_33
ON assignments
AS PERMISSIVE
FOR DELETE
TO r1_runtime
--MD>>
USING (a_current_user_ref() IS NOT NULL);
