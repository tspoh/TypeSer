--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_3 ON app_user;
CREATE POLICY a_rls_3
ON app_user
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (ref$::uuid = a_current_user_ref()::uuid);
