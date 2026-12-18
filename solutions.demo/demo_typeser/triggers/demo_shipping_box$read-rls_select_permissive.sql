--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_171 ON demo_shipping_box;
CREATE POLICY a_rls_171
ON demo_shipping_box
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (
    (demo_workspace_member() AND left(replace(warehouse$::text, '-', ''), 28) = repeat('0', 28))
    OR (warehouse$::uuid = ANY((SELECT demo_visible_warehouse_nodes())::uuid[])
        AND (demo_workspace_member() OR ref$::uuid IN (SELECT object_ref FROM demo_sample_shipping_boxes)))
);
