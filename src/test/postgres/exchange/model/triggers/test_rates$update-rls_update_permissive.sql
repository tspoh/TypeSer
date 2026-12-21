--<<MD
-- Trigger type: rls_update_permissive
DROP POLICY IF EXISTS a_rls_35 ON test_rates;
CREATE POLICY a_rls_35
ON test_rates
AS PERMISSIVE
FOR UPDATE
TO r1_runtime
--MD>>
USING (EXISTS (SELECT FROM app_user u WHERE u.ref$::uuid = a_current_user_ref()::uuid AND (u.description$ <> 'KeepX' OR key_code$ <> 'X')))
WITH CHECK (EXISTS (SELECT FROM app_user u WHERE u.ref$::uuid = a_current_user_ref()::uuid AND (u.description$ <> 'KeepX' OR key_code$ <> 'X')));
