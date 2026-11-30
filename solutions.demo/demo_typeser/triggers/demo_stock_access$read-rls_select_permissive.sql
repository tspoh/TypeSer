--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_107 ON demo_stock_access;
CREATE POLICY a_rls_107
ON demo_stock_access
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING ((NOT group$ AND account$ = a_current_user_ref()) OR (group$ AND a_current_user_ref() = ANY(members$))
    OR (SELECT demo_stock_access_admin()));
