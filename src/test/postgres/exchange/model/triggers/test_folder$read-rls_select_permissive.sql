--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_11 ON test_folder;
CREATE POLICY a_rls_11
ON test_folder
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (EXISTS (SELECT FROM app_user u WHERE u.ref$::uuid = a_current_user_ref()::uuid AND u.description$ <> 'Hidden'));
