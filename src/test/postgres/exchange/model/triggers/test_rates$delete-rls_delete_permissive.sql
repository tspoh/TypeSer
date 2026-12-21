--<<MD
-- Trigger type: rls_delete_permissive
DROP POLICY IF EXISTS a_rls_36 ON test_rates;
CREATE POLICY a_rls_36
ON test_rates
AS PERMISSIVE
FOR DELETE
TO r1_runtime
--MD>>
USING (EXISTS (SELECT FROM app_user u WHERE u.ref$::uuid = a_current_user_ref()::uuid AND (u.description$ <> 'KeepX' OR key_code$ <> 'X')));
