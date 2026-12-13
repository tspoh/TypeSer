--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_138 ON demo_expense_category;
CREATE POLICY a_rls_138
ON demo_expense_category
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (true);
