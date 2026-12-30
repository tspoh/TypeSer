--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_7 ON skd_ledger;
CREATE POLICY a_rls_7
ON skd_ledger
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (true);
