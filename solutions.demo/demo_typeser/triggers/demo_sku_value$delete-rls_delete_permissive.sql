--<<MD
-- Trigger type: rls_delete_permissive
DROP POLICY IF EXISTS a_rls_110 ON demo_sku_value;
CREATE POLICY a_rls_110
ON demo_sku_value
AS PERMISSIVE
FOR DELETE
TO r1_runtime
--MD>>
USING (demo_stock_can_edit(a_current_user_ref(), false));
