--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_18 ON test_rates;
CREATE POLICY a_rls_18
ON test_rates
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (EXISTS (SELECT FROM app_user u WHERE u.ref$::uuid = a_current_user_ref()::uuid AND u.description$ NOT IN ('Hidden','NoneRates') AND (u.description$ <> 'Partial' OR key_code$ <> 'Y')
    AND (u.description$ <> 'OldX' OR org$ <> 'G' OR key_code$ <> 'X')));
