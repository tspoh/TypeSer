--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_13 ON exchange_nodes;
CREATE POLICY a_rls_13
ON exchange_nodes
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (EXISTS (SELECT FROM app_user u WHERE u.ref$::uuid = a_current_user_ref()::uuid AND u.description$ <> 'Hidden'));
