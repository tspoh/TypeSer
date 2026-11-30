--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_100 ON demo_sku_kind;
CREATE POLICY a_rls_100
ON demo_sku_kind
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (true);
