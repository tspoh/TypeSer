--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_143 ON demo_sku_cost;
CREATE POLICY a_rls_143
ON demo_sku_cost
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (warehouse$::uuid = ANY((SELECT demo_visible_finance_warehouses())::uuid[]));
