--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_144 ON demo_settlement;
CREATE POLICY a_rls_144
ON demo_settlement
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (counterparty$::uuid = ANY((SELECT demo_visible_finance_counterparties())::uuid[]));
