--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_106 ON demo_sku_stock;
CREATE POLICY a_rls_106
ON demo_sku_stock
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (warehouse$::uuid = ANY((SELECT demo_visible_warehouses())::uuid[]));
