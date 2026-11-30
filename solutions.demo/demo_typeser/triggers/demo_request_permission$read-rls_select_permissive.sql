--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_7 ON demo_request_permission;
CREATE POLICY a_rls_7
ON demo_request_permission
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>

USING (user$::uuid = a_current_user_ref()::uuid);
