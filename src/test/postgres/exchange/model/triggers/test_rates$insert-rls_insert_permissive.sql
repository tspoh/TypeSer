--<<MD
-- Trigger type: rls_insert_permissive
DROP POLICY IF EXISTS a_rls_34 ON test_rates;
CREATE POLICY a_rls_34
ON test_rates
AS PERMISSIVE
FOR INSERT
TO r1_runtime
--MD>>
WITH CHECK (EXISTS (SELECT FROM app_user u WHERE u.ref$::uuid = a_current_user_ref()::uuid AND (u.description$ <> 'KeepX' OR key_code$ <> 'X')));
