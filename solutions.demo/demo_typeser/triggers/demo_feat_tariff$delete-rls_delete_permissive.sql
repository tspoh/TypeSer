--<<MD
-- Trigger type: rls_delete_permissive
DROP POLICY IF EXISTS a_rls_131 ON demo_feat_tariff;
CREATE POLICY a_rls_131
ON demo_feat_tariff
AS PERMISSIVE
FOR DELETE
TO r1_runtime
--MD>>
USING (warehouse$::uuid = ANY((SELECT demo_writable_warehouses())::uuid[]));
