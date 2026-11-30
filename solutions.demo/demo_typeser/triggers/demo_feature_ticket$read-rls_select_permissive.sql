--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_38 ON demo_feature_ticket;
CREATE POLICY a_rls_38
ON demo_feature_ticket
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (EXISTS (SELECT FROM demo_warehouse AS warehouse WHERE warehouse.ref$ = demo_feature_ticket.owner$));
