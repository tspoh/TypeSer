--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_5 ON demo_request;
CREATE POLICY a_rls_5
ON demo_request
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (requested_by$::uuid = a_current_user_ref()::uuid);
