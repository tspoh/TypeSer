--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_6 ON skd_accounts;
CREATE POLICY a_rls_6
ON skd_accounts
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (true);
