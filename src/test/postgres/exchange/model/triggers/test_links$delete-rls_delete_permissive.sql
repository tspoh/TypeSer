--<<MD
-- Trigger type: rls_delete_permissive
DROP POLICY IF EXISTS a_rls_51 ON test_links;
CREATE POLICY a_rls_51
ON test_links
AS PERMISSIVE
FOR DELETE
TO r1_runtime
--MD>>
USING (EXISTS (SELECT FROM app_user u WHERE u.ref$=a_current_user_ref() AND u.description$<>'NoLinks'));
