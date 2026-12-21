--<<MD
-- Trigger type: rls_insert_permissive
DROP POLICY IF EXISTS a_rls_49 ON test_links;
CREATE POLICY a_rls_49
ON test_links
AS PERMISSIVE
FOR INSERT
TO r1_runtime
--MD>>
WITH CHECK (a_current_user_ref() IS NOT NULL);
