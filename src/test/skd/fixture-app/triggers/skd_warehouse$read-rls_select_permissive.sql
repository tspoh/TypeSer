--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_4 ON skd_warehouse;
CREATE POLICY a_rls_4
ON skd_warehouse
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (
    (SELECT a_current_user_ref()) IS NOT NULL
    AND (SELECT a_current_user_ref()) <> '00000000-0000-0000-0001-000000000001'::uuid
    AND (
        (SELECT a_current_user_ref()) <> '00000000-0000-0000-0002-000000000001'::uuid
        OR description$ = 'B'
    )
);
