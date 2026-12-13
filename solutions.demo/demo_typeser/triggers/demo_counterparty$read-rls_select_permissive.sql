--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_137 ON demo_counterparty;
CREATE POLICY a_rls_137
ON demo_counterparty
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (ref$::uuid = ANY((SELECT demo_visible_counterparties())::uuid[]));
