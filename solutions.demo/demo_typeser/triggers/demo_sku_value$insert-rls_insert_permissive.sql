--<<MD
-- Trigger type: rls_insert_permissive
DROP POLICY IF EXISTS a_rls_108 ON demo_sku_value;
CREATE POLICY a_rls_108
ON demo_sku_value
AS PERMISSIVE
FOR INSERT
TO r1_runtime
--MD>>
WITH CHECK (demo_stock_can_edit(a_current_user_ref(), false));
