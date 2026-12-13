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
    EXISTS (SELECT FROM demo_purchase_receipt d WHERE d.ref$ = demo_attachment.owner$::uuid)
    OR EXISTS (SELECT FROM demo_sales_invoice d WHERE d.ref$ = demo_attachment.owner$::uuid)
    OR EXISTS (SELECT FROM demo_stock_transfer d WHERE d.ref$ = demo_attachment.owner$::uuid)
    OR EXISTS (SELECT FROM demo_stock_write_off d WHERE d.ref$ = demo_attachment.owner$::uuid)
    OR EXISTS (SELECT FROM demo_warehouse_audit d WHERE d.ref$ = demo_attachment.owner$::uuid)
    OR EXISTS (SELECT FROM demo_minimum_stock d WHERE d.ref$ = demo_attachment.owner$::uuid)
    OR EXISTS (SELECT FROM demo_payment d WHERE d.ref$ = demo_attachment.owner$::uuid)
    OR EXISTS (SELECT FROM demo_sku s WHERE s.ref$ = demo_attachment.owner$::uuid)
);
