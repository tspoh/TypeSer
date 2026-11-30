--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_56 ON demo_feat_service_policy;
CREATE POLICY a_rls_56
ON demo_feat_service_policy
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (author$ = a_current_user_ref()
    OR (author$ = demo_work_sample_author() AND warehouse$ = ANY((SELECT demo_visible_warehouses())::uuid[])));
