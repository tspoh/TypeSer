--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_159 ON demo_stock_write_off;
CREATE POLICY a_rls_159
ON demo_stock_write_off
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (warehouse$::uuid = ANY((SELECT demo_visible_warehouses())::uuid[]));
