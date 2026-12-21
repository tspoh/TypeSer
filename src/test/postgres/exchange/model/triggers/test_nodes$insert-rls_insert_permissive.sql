--<<MD
-- Trigger type: rls_insert_permissive
DROP POLICY IF EXISTS a_rls_46 ON test_nodes;
CREATE POLICY a_rls_46
ON test_nodes
AS PERMISSIVE
FOR INSERT
TO r1_runtime
--MD>>
WITH CHECK (a_current_user_ref() IS NOT NULL);
