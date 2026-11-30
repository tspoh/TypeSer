--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_103 ON demo_sku;
CREATE POLICY a_rls_103
ON demo_sku
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (true);
