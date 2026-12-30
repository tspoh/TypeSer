--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_5 ON skd_stock_reg;
CREATE POLICY a_rls_5
ON skd_stock_reg
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (true);
