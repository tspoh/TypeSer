--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_163 ON demo_warehouse_audit;
CREATE POLICY a_rls_163
ON demo_warehouse_audit
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (warehouse$::uuid = ANY((SELECT demo_visible_warehouses())::uuid[]));
