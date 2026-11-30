--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_127 ON demo_feat_tariff;
CREATE POLICY a_rls_127
ON demo_feat_tariff
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (warehouse$::uuid = ANY((SELECT demo_visible_warehouses())::uuid[]));
