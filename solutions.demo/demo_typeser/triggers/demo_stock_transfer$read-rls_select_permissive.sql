--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_155 ON demo_stock_transfer;
CREATE POLICY a_rls_155
ON demo_stock_transfer
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (
    warehouse$::uuid = ANY((SELECT demo_visible_warehouses())::uuid[])
    AND destination$::uuid = ANY((SELECT demo_visible_warehouses())::uuid[])
);
