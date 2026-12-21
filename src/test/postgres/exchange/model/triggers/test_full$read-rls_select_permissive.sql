--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_19 ON test_full;
CREATE POLICY a_rls_19
ON test_full
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (EXISTS (SELECT FROM app_user u WHERE u.ref$::uuid = a_current_user_ref()::uuid AND u.description$ <> 'Hidden'));
