--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_57 ON demo_feat_entry_kind;
CREATE POLICY a_rls_57
ON demo_feat_entry_kind
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (demo_workspace_member());
