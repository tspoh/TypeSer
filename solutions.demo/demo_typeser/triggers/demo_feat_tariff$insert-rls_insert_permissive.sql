--<<MD
-- Trigger type: rls_insert_permissive
DROP POLICY IF EXISTS a_rls_129 ON demo_feat_tariff;
CREATE POLICY a_rls_129
ON demo_feat_tariff
AS PERMISSIVE
FOR INSERT
TO r1_runtime
--MD>>
WITH CHECK (warehouse$::uuid = ANY((SELECT demo_writable_warehouses())::uuid[]));
