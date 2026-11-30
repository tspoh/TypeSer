--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_101 ON demo_sku_property;
CREATE POLICY a_rls_101
ON demo_sku_property
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (true);
