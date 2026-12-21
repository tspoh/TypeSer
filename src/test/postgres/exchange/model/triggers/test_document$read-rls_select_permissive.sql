--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_10 ON test_document;
CREATE POLICY a_rls_10
ON test_document
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (EXISTS (SELECT FROM app_user u WHERE u.ref$::uuid = a_current_user_ref()::uuid AND u.description$ <> 'Hidden'));
