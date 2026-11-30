--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_29 ON demo_attachment;
CREATE POLICY a_rls_29
ON demo_attachment
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (
    EXISTS (SELECT FROM demo_stock_document d WHERE d.ref$ = demo_attachment.owner$::uuid)
    OR EXISTS (SELECT FROM demo_sku s WHERE s.ref$ = demo_attachment.owner$::uuid)
);
