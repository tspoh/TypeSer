--<<MD
-- Trigger type: rls_update_permissive
DROP POLICY IF EXISTS a_rls_130 ON demo_feat_tariff;
CREATE POLICY a_rls_130
ON demo_feat_tariff
AS PERMISSIVE
FOR UPDATE
TO r1_runtime
--MD>>
USING (warehouse$::uuid = ANY((SELECT demo_writable_warehouses())::uuid[]))
WITH CHECK (warehouse$::uuid = ANY((SELECT demo_writable_warehouses())::uuid[]));
