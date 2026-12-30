--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_173 ON demo_ledger;
CREATE POLICY a_rls_173
ON demo_ledger
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
-- A transfer is one pair. Never disclose a private warehouse through its opposite leg.
USING (
    (a_accounting_is_empty_ref(warehouse_dr$) OR warehouse_dr$::uuid = ANY((SELECT demo_visible_finance_warehouses())::uuid[]))
    AND (a_accounting_is_empty_ref(warehouse_cr$) OR warehouse_cr$::uuid = ANY((SELECT demo_visible_finance_warehouses())::uuid[]))
    AND (a_accounting_is_empty_ref(counterparty$) OR counterparty$::uuid = ANY((SELECT demo_visible_finance_counterparties())::uuid[]))
    AND NOT (a_accounting_is_empty_ref(warehouse_dr$) AND a_accounting_is_empty_ref(counterparty$))
);
