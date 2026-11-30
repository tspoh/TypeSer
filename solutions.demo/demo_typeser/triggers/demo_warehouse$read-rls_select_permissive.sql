--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_98 ON demo_warehouse;
CREATE POLICY a_rls_98
ON demo_warehouse
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (ref$::uuid = ANY((SELECT demo_visible_warehouse_nodes())::uuid[]));
