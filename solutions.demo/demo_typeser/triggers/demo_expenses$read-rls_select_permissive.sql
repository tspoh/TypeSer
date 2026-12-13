--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_146 ON demo_expenses;
CREATE POLICY a_rls_146
ON demo_expenses
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (warehouse$::uuid = ANY((SELECT demo_visible_finance_warehouses())::uuid[]));
