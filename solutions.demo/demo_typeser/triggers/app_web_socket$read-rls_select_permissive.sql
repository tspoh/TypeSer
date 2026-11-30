--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_84 ON app_web_socket;
CREATE POLICY a_rls_84
ON app_web_socket
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (user$ = a_current_user_ref());
