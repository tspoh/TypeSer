--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_105 ON demo_stock_document;
CREATE POLICY a_rls_105
ON demo_stock_document
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (warehouse$::uuid = ANY((SELECT demo_visible_warehouses())::uuid[]) AND (destination$ IS NULL OR destination$ = (repeat('0', 28) || right(warehouse$::text, 4))::uuid OR destination$::uuid = ANY((SELECT demo_visible_warehouses())::uuid[])));
