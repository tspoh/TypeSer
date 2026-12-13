--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_145 ON demo_sales;
CREATE POLICY a_rls_145
ON demo_sales
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (
    warehouse$::uuid = ANY((SELECT demo_visible_finance_warehouses())::uuid[])
    AND customer$::uuid = ANY((SELECT demo_visible_finance_counterparties())::uuid[])
);
