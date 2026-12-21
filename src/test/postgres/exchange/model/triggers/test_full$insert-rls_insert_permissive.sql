--<<MD
-- Trigger type: rls_insert_permissive
DROP POLICY IF EXISTS a_rls_37 ON test_full;
CREATE POLICY a_rls_37
ON test_full
AS PERMISSIVE
FOR INSERT
TO r1_runtime
--MD>>
WITH CHECK (a_current_user_ref() IS NOT NULL);
