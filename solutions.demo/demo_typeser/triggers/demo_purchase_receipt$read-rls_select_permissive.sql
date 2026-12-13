--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_147 ON demo_purchase_receipt;
CREATE POLICY a_rls_147
ON demo_purchase_receipt
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (warehouse$::uuid = ANY((SELECT demo_visible_warehouses())::uuid[]));
