--<<MD
-- Trigger type: rls_delete_permissive
DROP POLICY IF EXISTS a_rls_48 ON test_nodes;
CREATE POLICY a_rls_48
ON test_nodes
AS PERMISSIVE
FOR DELETE
TO r1_runtime
--MD>>
USING (a_current_user_ref() IS NOT NULL);
