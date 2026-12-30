--<<MD
-- Trigger type: on_configuration_pre_policies
-- Trigger OnConfigurationPrePolicies: demo_stock_rules
--MD>>
-- A folder grant covers its branch. NULL selects read grants, false catalog writes, true document writes.
CREATE OR REPLACE FUNCTION demo_granted_warehouse_nodes(subject uuid, documents_requested boolean)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    WITH RECURSIVE grants AS MATERIALIZED (
        SELECT all_warehouses$, warehouses$ FROM demo_stock_access g
        WHERE ((NOT g.group$ AND g.account$ = subject) OR (g.group$ AND subject = ANY(g.members$)))
          AND (documents_requested IS NULL OR CASE WHEN documents_requested THEN g.documents$ ELSE g.catalogs$ END)
    ), branch(ref) AS (
        SELECT w.ref$ FROM demo_warehouse w WHERE EXISTS (
            SELECT FROM grants g WHERE g.all_warehouses$ OR w.ref$ = ANY(g.warehouses$))
        UNION
        SELECT w.ref$ FROM demo_warehouse w JOIN branch b ON w.parent$ = b.ref
    ) SELECT ARRAY(SELECT ref::uuid FROM branch);
$scope$;

CREATE OR REPLACE FUNCTION demo_granted_finance_warehouse_nodes(subject uuid)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    WITH RECURSIVE grants AS MATERIALIZED (
        SELECT all_warehouses$, warehouses$ FROM demo_stock_access g
        WHERE ((NOT g.group$ AND g.account$ = subject) OR (g.group$ AND subject = ANY(g.members$)))
          AND g.finance$
    ), branch(ref) AS (
        SELECT w.ref$ FROM demo_warehouse w WHERE EXISTS (
            SELECT FROM grants g WHERE g.all_warehouses$ OR w.ref$ = ANY(g.warehouses$))
        UNION
        SELECT w.ref$ FROM demo_warehouse w JOIN branch b ON w.parent$ = b.ref
    ) SELECT ARRAY(SELECT ref::uuid FROM branch);
$scope$;

CREATE OR REPLACE FUNCTION demo_has_all_finance_for(subject uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT EXISTS (
        SELECT FROM demo_stock_access g
        WHERE g.finance$ AND g.all_warehouses$
          AND ((NOT g.group$ AND g.account$ = subject) OR (g.group$ AND subject = ANY(g.members$)))
    );
$scope$;

CREATE OR REPLACE FUNCTION demo_writable_warehouses() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT ARRAY(SELECT w.ref$::uuid FROM demo_warehouse w
        WHERE NOT w.is_group$ AND w.ref$::uuid = ANY((SELECT demo_granted_warehouse_nodes(a_current_user_ref(), true))::uuid[]));
$scope$;

CREATE OR REPLACE FUNCTION demo_visible_warehouses_for(subject uuid) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT ARRAY(SELECT w.ref$::uuid FROM demo_warehouse w
        WHERE NOT w.is_group$ AND (w.public$ OR w.ref$::uuid = ANY((SELECT demo_granted_warehouse_nodes(subject,NULL))::uuid[])));
$scope$;

CREATE OR REPLACE FUNCTION demo_visible_warehouses() RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT demo_visible_warehouses_for(a_current_user_ref());
$scope$;

CREATE OR REPLACE FUNCTION demo_visible_warehouse_nodes_for(subject uuid) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    WITH RECURSIVE nodes(ref, parent) AS (
        SELECT ref$, parent$ FROM demo_warehouse
        WHERE public$ OR ref$::uuid = ANY((SELECT demo_granted_warehouse_nodes(subject,NULL))::uuid[])
        UNION
        SELECT w.ref$, w.parent$ FROM demo_warehouse w JOIN nodes n ON w.ref$ = n.parent WHERE w.is_group$
    ) SELECT ARRAY(SELECT ref::uuid FROM nodes);
$scope$;

CREATE OR REPLACE FUNCTION demo_visible_warehouse_nodes() RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT demo_visible_warehouse_nodes_for(a_current_user_ref());
$scope$;

CREATE OR REPLACE FUNCTION demo_warehouse_visible_for(warehouse_ref uuid, subject uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT warehouse_ref = ANY(demo_visible_warehouse_nodes_for(subject));
$scope$;

CREATE OR REPLACE FUNCTION demo_warehouse_visible(warehouse_ref uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT warehouse_ref = ANY(demo_visible_warehouse_nodes());
$scope$;

-- Financial records on public demo warehouses are readable for the public walkthrough.
-- Private warehouses require an explicit finance$ grant covering that warehouse.
CREATE OR REPLACE FUNCTION demo_finance_warehouse_visible_for(warehouse_ref uuid, subject uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT EXISTS (
        SELECT FROM demo_warehouse w
        WHERE w.ref$ = warehouse_ref AND NOT w.is_group$
          AND (w.public$ OR w.ref$::uuid = ANY(demo_granted_finance_warehouse_nodes(subject)))
    );
$scope$;

CREATE OR REPLACE FUNCTION demo_finance_warehouse_visible(warehouse_ref uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT demo_finance_warehouse_visible_for(warehouse_ref, a_current_user_ref());
$scope$;

CREATE OR REPLACE FUNCTION demo_visible_finance_warehouses() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT ARRAY(SELECT w.ref$::uuid FROM demo_warehouse w
        WHERE NOT w.is_group$ AND (w.public$ OR w.ref$::uuid = ANY((SELECT demo_granted_finance_warehouse_nodes(a_current_user_ref()))::uuid[])));
$scope$;

CREATE OR REPLACE FUNCTION demo_visible_counterparties() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT ARRAY(SELECT c.ref$::uuid FROM demo_counterparty c
        WHERE c.public$
           OR demo_has_all_finance_for(a_current_user_ref())
           OR (c.scope_warehouse$ IS NOT NULL
               AND left(replace(c.scope_warehouse$::text, '-', ''), 28) <> repeat('0', 28)
               AND c.scope_warehouse$::uuid = ANY((SELECT demo_granted_warehouse_nodes(a_current_user_ref(), NULL))::uuid[])));
$scope$;

CREATE OR REPLACE FUNCTION demo_visible_finance_counterparties() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT ARRAY(SELECT c.ref$::uuid FROM demo_counterparty c
        WHERE c.public$
           OR demo_has_all_finance_for(a_current_user_ref())
           OR (c.scope_warehouse$ IS NOT NULL
               AND left(replace(c.scope_warehouse$::text, '-', ''), 28) <> repeat('0', 28)
               AND c.scope_warehouse$::uuid = ANY((SELECT demo_granted_finance_warehouse_nodes(a_current_user_ref()))::uuid[])));
$scope$;

-- Counterparties: public counterparties are readable to everyone; private counterparties follow
-- their scoped warehouse (or require unrestricted all-warehouse finance access).
CREATE OR REPLACE FUNCTION demo_counterparty_visible_for(cp_ref uuid, subject uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT EXISTS (
        SELECT FROM demo_counterparty c
        WHERE c.ref$ = cp_ref
          AND (
              c.public$
              OR demo_has_all_finance_for(subject)
              OR (
                  c.scope_warehouse$ IS NOT NULL
                  AND left(replace(c.scope_warehouse$::text, '-', ''), 28) <> repeat('0', 28)
                  AND c.scope_warehouse$::uuid = ANY(demo_granted_warehouse_nodes(subject, NULL))
              )
          )
    );
$scope$;

CREATE OR REPLACE FUNCTION demo_counterparty_visible(cp_ref uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT demo_counterparty_visible_for(cp_ref, a_current_user_ref());
$scope$;

CREATE OR REPLACE FUNCTION demo_finance_counterparty_visible_for(cp_ref uuid, subject uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT EXISTS (
        SELECT FROM demo_counterparty c
        WHERE c.ref$ = cp_ref
          AND (
              c.public$
              OR demo_has_all_finance_for(subject)
              OR (
                  c.scope_warehouse$ IS NOT NULL
                  AND left(replace(c.scope_warehouse$::text, '-', ''), 28) <> repeat('0', 28)
                  AND c.scope_warehouse$::uuid = ANY(demo_granted_finance_warehouse_nodes(subject))
              )
          )
    );
$scope$;

CREATE OR REPLACE FUNCTION demo_finance_counterparty_visible(cp_ref uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT demo_finance_counterparty_visible_for(cp_ref, a_current_user_ref());
$scope$;

CREATE OR REPLACE FUNCTION demo_can_edit_finance(user_ref uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $access$
    SELECT EXISTS (
        SELECT FROM demo_stock_access g
        WHERE ((NOT g.group$ AND g.account$ = user_ref) OR (g.group$ AND user_ref = ANY(g.members$)))
          AND g.documents$ AND g.finance$
    );
$access$;

CREATE OR REPLACE FUNCTION demo_finance_counterparty_writable(subject uuid, cp_ref uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT EXISTS (
        SELECT FROM demo_counterparty c
        WHERE c.ref$ = cp_ref AND NOT c.is_deleted$
          AND (
              (c.public$ AND demo_can_edit_finance(subject))
              OR (
                  EXISTS (
                      SELECT FROM demo_stock_access g
                      WHERE ((NOT g.group$ AND g.account$ = subject) OR (g.group$ AND subject = ANY(g.members$)))
                        AND g.documents$ AND g.finance$ AND g.all_warehouses$
                  )
              )
              OR (
                  c.scope_warehouse$ IS NOT NULL
                  AND left(replace(c.scope_warehouse$::text, '-', ''), 28) <> repeat('0', 28)
                  AND c.scope_warehouse$::uuid = ANY(demo_granted_warehouse_nodes(subject, true))
                  AND c.scope_warehouse$::uuid = ANY(demo_granted_finance_warehouse_nodes(subject))
              )
          )
    );
$scope$;

CREATE OR REPLACE FUNCTION demo_is_warehouse_perspective(subject uuid) RETURNS boolean LANGUAGE sql STABLE AS $scope$
    SELECT EXISTS (SELECT FROM a_auth_user WHERE id = subject
        AND email IN ('warehouse.west@demo.typeser.com','warehouse.east@demo.typeser.com'));
$scope$;
-- This sample author has no sign-in identity. Its posted ledger is shared by warehouse visibility.
CREATE OR REPLACE FUNCTION demo_work_sample_author() RETURNS uuid LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$ SELECT '00000000-0000-4000-8000-000000010001'::uuid $$;
REVOKE ALL ON FUNCTION demo_work_sample_author() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION demo_work_sample_author() TO r1_runtime;

CREATE OR REPLACE FUNCTION demo_workspace_member(subject uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT EXISTS (SELECT FROM app_user WHERE ref$ = subject) AND NOT demo_is_warehouse_perspective(subject);
$scope$;
CREATE OR REPLACE FUNCTION demo_workspace_member() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT demo_workspace_member(a_current_user_ref());
$scope$;

CREATE OR REPLACE FUNCTION demo_stock_access_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT EXISTS (SELECT FROM a_auth_user WHERE id=a_current_user_ref() AND dba AND email='1@localhost');
$scope$;

DO $bind$
DECLARE signature text;
BEGIN
    FOREACH signature IN ARRAY ARRAY[
        'demo_granted_warehouse_nodes(uuid,boolean)',
        'demo_granted_finance_warehouse_nodes(uuid)',
        'demo_has_all_finance_for(uuid)',
        'demo_writable_warehouses()',
        'demo_stock_access_admin()',
        'demo_visible_warehouses_for(uuid)',
        'demo_visible_warehouses()',
        'demo_visible_warehouse_nodes_for(uuid)',
        'demo_visible_warehouse_nodes()',
        'demo_warehouse_visible_for(uuid,uuid)',
        'demo_warehouse_visible(uuid)',
        'demo_finance_warehouse_visible_for(uuid,uuid)',
        'demo_finance_warehouse_visible(uuid)',
        'demo_visible_finance_warehouses()',
        'demo_counterparty_visible_for(uuid,uuid)',
        'demo_counterparty_visible(uuid)',
        'demo_visible_counterparties()',
        'demo_finance_counterparty_visible_for(uuid,uuid)',
        'demo_finance_counterparty_visible(uuid)',
        'demo_visible_finance_counterparties()',
        'demo_can_edit_finance(uuid)',
        'demo_finance_counterparty_writable(uuid,uuid)',
        'demo_is_warehouse_perspective(uuid)',
        'demo_workspace_member(uuid)',
        'demo_workspace_member()'
    ]
    LOOP
        EXECUTE format('ALTER FUNCTION %I.%s SET search_path = pg_catalog, %I, pg_temp',current_schema(),signature,current_schema());
    END LOOP;
END;
$bind$;
REVOKE ALL ON FUNCTION
    demo_writable_warehouses(), demo_granted_warehouse_nodes(uuid,boolean), demo_granted_finance_warehouse_nodes(uuid),
    demo_has_all_finance_for(uuid), demo_stock_access_admin(), demo_visible_warehouses_for(uuid),
    demo_visible_warehouse_nodes_for(uuid), demo_warehouse_visible_for(uuid,uuid),
    demo_finance_warehouse_visible_for(uuid,uuid), demo_counterparty_visible_for(uuid,uuid),
    demo_finance_counterparty_visible_for(uuid,uuid), demo_can_edit_finance(uuid),
    demo_finance_counterparty_writable(uuid,uuid),
    demo_is_warehouse_perspective(uuid), demo_workspace_member(uuid), demo_workspace_member(),
    demo_warehouse_visible(uuid), demo_visible_warehouse_nodes(), demo_visible_warehouses(),
    demo_finance_warehouse_visible(uuid), demo_visible_finance_warehouses(),
    demo_counterparty_visible(uuid), demo_visible_counterparties(),
    demo_finance_counterparty_visible(uuid), demo_visible_finance_counterparties()
    FROM PUBLIC, r1_runtime;
GRANT EXECUTE ON FUNCTION
    demo_writable_warehouses(), demo_visible_warehouses(), demo_visible_warehouse_nodes(),
    demo_visible_finance_warehouses(), demo_visible_counterparties(), demo_visible_finance_counterparties(),
    demo_warehouse_visible(uuid), demo_finance_warehouse_visible(uuid),
    demo_counterparty_visible(uuid), demo_finance_counterparty_visible(uuid),
    demo_workspace_member(), demo_stock_access_admin() TO r1_runtime;

CREATE OR REPLACE FUNCTION demo_stock_can_edit(user_ref uuid, documents_requested boolean)
RETURNS boolean LANGUAGE sql STABLE AS $access$
    SELECT EXISTS (
        SELECT FROM demo_stock_access
        WHERE ((NOT group$ AND account$ = user_ref) OR (group$ AND user_ref = ANY(members$)))
          AND CASE WHEN documents_requested THEN documents$ ELSE catalogs$ END
    );
$access$;

-- Check each distinct reference once under the runtime role. The caller still
-- enforces the original order of SKU, quantity and price checks on each line.
CREATE OR REPLACE FUNCTION demo_stock_first_invalid_sku(skus uuid[])
RETURNS integer LANGUAGE sql AS $check$
    SELECT a_execute_rls_register_array_query($visible$
        WITH requested AS (
            SELECT sku, min(ordinality) AS first_line
            FROM unnest($1::uuid[]) WITH ORDINALITY AS list(sku, ordinality)
            GROUP BY sku
        )
        SELECT min(first_line) FROM requested r
        WHERE NOT EXISTS (SELECT FROM demo_sku s WHERE s.ref$ = r.sku AND NOT s.is_group$)
    $visible$, current_schema(), ARRAY[skus::text])::integer
$check$;
REVOKE ALL ON FUNCTION demo_stock_first_invalid_sku(uuid[]) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION demo_stock_period_closed(document_ref uuid, document_date timestamp, source_ref uuid, destination_ref uuid)
RETURNS boolean LANGUAGE sql STABLE AS $rule$
    SELECT EXISTS (
        SELECT FROM demo_warehouse_audit
        WHERE posted$ AND ref$ <> document_ref
          -- A matching count has no movements, but still closes the warehouse.
          AND (date$, ref$::uuid) > (document_date, document_ref)
          AND warehouse$ IN (source_ref, destination_ref)
    );
$rule$;

CREATE OR REPLACE FUNCTION demo_stock_doc_info(doc_ref uuid)
RETURNS TABLE(
    doc_type text,
    kind_name text,
    kind_label text,
    code text,
    doc_date timestamp,
    posted boolean,
    warehouse_id uuid,
    destination_id uuid,
    counterparty_id uuid,
    comment text,
    total_amount numeric
) LANGUAGE plpgsql STABLE AS $info$
DECLARE
    tname text;
BEGIN
    SELECT tm.type_name INTO tname
    FROM a_type_map tm
    WHERE tm.id = '1' || right(doc_ref::text, 4) AND tm.t_typ = 't';

    IF tname = 'demo_purchase_receipt' THEN
        RETURN QUERY SELECT tname, 'receipt$'::text, 'Purchase receipt'::text, d.code$::text, d.date$::timestamp, d.posted$::boolean,
            d.warehouse$::uuid, NULL::uuid, d.supplier$::uuid, coalesce(d.comment$, '')::text, coalesce(d.total_amount$, 0)::numeric
        FROM demo_purchase_receipt d WHERE d.ref$ = doc_ref;
    ELSIF tname = 'demo_sales_invoice' THEN
        RETURN QUERY SELECT tname, 'expense$'::text, 'Sales invoice'::text, d.code$::text, d.date$::timestamp, d.posted$::boolean,
            d.warehouse$::uuid, NULL::uuid, d.customer$::uuid, coalesce(d.comment$, '')::text, coalesce(d.total_amount$, 0)::numeric
        FROM demo_sales_invoice d WHERE d.ref$ = doc_ref;
    ELSIF tname = 'demo_stock_transfer' THEN
        RETURN QUERY SELECT tname, 'transfer$'::text, 'Stock transfer'::text, d.code$::text, d.date$::timestamp, d.posted$::boolean,
            d.warehouse$::uuid, d.destination$::uuid, NULL::uuid, coalesce(d.comment$, '')::text, 0::numeric
        FROM demo_stock_transfer d WHERE d.ref$ = doc_ref;
    ELSIF tname = 'demo_stock_write_off' THEN
        RETURN QUERY SELECT tname, 'write_off$'::text, 'Stock write-off'::text, d.code$::text, d.date$::timestamp, d.posted$::boolean,
            d.warehouse$::uuid, NULL::uuid, NULL::uuid, coalesce(d.comment$, '')::text, 0::numeric
        FROM demo_stock_write_off d WHERE d.ref$ = doc_ref;
    ELSIF tname = 'demo_warehouse_audit' THEN
        RETURN QUERY SELECT tname, 'audit$'::text, 'Warehouse audit'::text, d.code$::text, d.date$::timestamp, d.posted$::boolean,
            d.warehouse$::uuid, NULL::uuid, NULL::uuid, coalesce(d.comment$, '')::text, 0::numeric
        FROM demo_warehouse_audit d WHERE d.ref$ = doc_ref;
    ELSIF tname = 'demo_minimum_stock' THEN
        RETURN QUERY SELECT tname, 'minimum$'::text, 'Minimum stock level'::text, d.code$::text, d.date$::timestamp, d.posted$::boolean,
            d.warehouse$::uuid, NULL::uuid, NULL::uuid, coalesce(d.comment$, '')::text, 0::numeric
        FROM demo_minimum_stock d WHERE d.ref$ = doc_ref;
    ELSIF tname = 'demo_payment' THEN
        RETURN QUERY SELECT tname, 'payment$'::text, 'Payment'::text, d.code$::text, d.date$::timestamp, d.posted$::boolean,
            NULL::uuid, NULL::uuid, d.counterparty$::uuid, coalesce(d.comment$, '')::text, coalesce(d.amount$, 0)::numeric
        FROM demo_payment d WHERE d.ref$ = doc_ref;
    END IF;
END;
$info$;
REVOKE ALL ON FUNCTION demo_stock_doc_info(uuid) FROM PUBLIC, r1_runtime;

-- Called after the operational sets have been replaced, in the recorder's transaction.
-- The same path initializes an existing demo from its actual posted costs and sales.
CREATE OR REPLACE PROCEDURE demo_replace_journal(IN ctx a_ctx, INOUT result a_result, IN doc_ref uuid)
LANGUAGE plpgsql AS $journal$
DECLARE
    doc record;
    entry demo_ledger;
    entries demo_ledger[] := '{}';
    item record;
    operation uuid;
    inventory uuid := predefined_value_$('demo_accounts.inventory$');
    cash uuid := predefined_value_$('demo_accounts.cash$');
    payable uuid := predefined_value_$('demo_accounts.payable$');
    receivable uuid := predefined_value_$('demo_accounts.receivable$');
    empty_wh uuid;
    empty_cp uuid;
BEGIN
    IF result.failed THEN RETURN; END IF;
    SELECT * INTO STRICT doc FROM demo_stock_doc_info(doc_ref);
    IF doc.posted THEN
        SELECT a_accounting_empty_uuid(id) INTO STRICT empty_wh FROM a_type_map WHERE type_name='demo_warehouse' AND t_typ='t';
        SELECT a_accounting_empty_uuid(id) INTO STRICT empty_cp FROM a_type_map WHERE type_name='demo_counterparty' AND t_typ='t';
        entry.active$ := true;
        entry.period$ := doc.doc_date;
        entry.recorder$ := doc_ref;
        entry.document_no$ := doc.code;
        entry.warehouse_dr$ := coalesce(doc.destination_id, doc.warehouse_id, empty_wh);
        entry.warehouse_cr$ := coalesce(doc.warehouse_id, empty_wh);
        entry.counterparty$ := coalesce(doc.counterparty_id, empty_cp);

        IF doc.doc_type = 'demo_payment' THEN
            SELECT operation$ INTO STRICT operation FROM demo_payment WHERE ref$ = doc_ref;
            CASE operation
                WHEN predefined_value_$('demo_payment_kind.customer_payment$') THEN
                    entry.account_dr$ := cash;
                    entry.account_cr$ := receivable;
                    entry.memo$ := 'Customer payment';
                WHEN predefined_value_$('demo_payment_kind.supplier_payment$') THEN
                    entry.account_dr$ := payable;
                    entry.account_cr$ := cash;
                    entry.memo$ := 'Supplier payment';
                WHEN predefined_value_$('demo_payment_kind.owner_contribution$') THEN
                    entry.account_dr$ := cash;
                    entry.account_cr$ := predefined_value_$('demo_accounts.capital$');
                    entry.memo$ := 'Owner contribution';
            END CASE;
            entry.rn$ := 1;
            entry.amount$ := doc.total_amount;
            entries := ARRAY[entry];
        ELSE
            -- Use the posted line values, including the moving-average rounding on the last unit.
            -- Only the inbound half of a transfer creates the inventory-to-inventory pair.
            FOR item IN
                SELECT c.line_no$, c.is_debit$, c.cost$, s.revenue$, e.category$
                FROM demo_sku_cost c
                LEFT JOIN demo_sales s ON s.recorder$ = c.recorder$ AND s.line_no$ = c.line_no$ AND s.active$
                LEFT JOIN demo_expenses e ON e.recorder$ = c.recorder$ AND e.line_no$ = c.line_no$ AND e.active$
                WHERE c.recorder$ = doc_ref AND c.active$
                    AND (doc.doc_type <> 'demo_stock_transfer' OR c.is_debit$)
                ORDER BY c.rn$
            LOOP
                entry.amount$ := item.cost$;
                entry.memo$ := doc.kind_label || ' · line ' || item.line_no$;
                CASE doc.doc_type
                    WHEN 'demo_purchase_receipt' THEN
                        entry.account_dr$ := inventory;
                        entry.account_cr$ := payable;
                    WHEN 'demo_stock_transfer' THEN
                        entry.account_dr$ := inventory;
                        entry.account_cr$ := inventory;
                    WHEN 'demo_sales_invoice' THEN
                        IF item.revenue$ IS NULL THEN RAISE EXCEPTION 'Missing sales movement for % line %', doc.code, item.line_no$; END IF;
                        IF item.revenue$ <> 0 THEN
                            entry.account_dr$ := receivable;
                            entry.account_cr$ := predefined_value_$('demo_accounts.sales$');
                            entry.amount$ := item.revenue$;
                            entry.rn$ := cardinality(entries) + 1;
                            entries := array_append(entries, entry);
                        END IF;
                        entry.account_dr$ := predefined_value_$('demo_accounts.cogs$');
                        entry.account_cr$ := inventory;
                        entry.amount$ := item.cost$;
                        entry.memo$ := 'Cost of sale · line ' || item.line_no$;
                    WHEN 'demo_warehouse_audit' THEN
                        IF item.is_debit$ THEN
                            entry.account_dr$ := inventory;
                            entry.account_cr$ := predefined_value_$('demo_accounts.overage$');
                        ELSE
                            entry.account_dr$ := predefined_value_$('demo_accounts.shrinkage$');
                            entry.account_cr$ := inventory;
                        END IF;
                    WHEN 'demo_stock_write_off' THEN
                        IF item.category$ IS NULL THEN RAISE EXCEPTION 'Missing expense for % line %', doc.code, item.line_no$; END IF;
                        entry.account_dr$ := CASE item.category$
                            WHEN predefined_value_$('demo_expense_category.inventory_shortages$') THEN predefined_value_$('demo_accounts.shrinkage$')
                            WHEN predefined_value_$('demo_expense_category.customer_samples$') THEN predefined_value_$('demo_accounts.samples$')
                            WHEN predefined_value_$('demo_expense_category.internal_consumption$') THEN predefined_value_$('demo_accounts.supplies$')
                            ELSE predefined_value_$('demo_accounts.write_offs$') END;
                        entry.account_cr$ := inventory;
                END CASE;
                IF entry.amount$ <> 0 THEN
                    entry.rn$ := cardinality(entries) + 1;
                    entries := array_append(entries, entry);
                END IF;
            END LOOP;
        END IF;
    END IF;
    -- A draft, a canceled posting or a count with no variance replaces the set with zero rows.
    CALL a_call_save_register_set(ctx, result, doc_ref, entries, 'replace');
END;
$journal$;
REVOKE ALL ON PROCEDURE demo_replace_journal(a_ctx, a_result, uuid) FROM PUBLIC, r1_runtime;

-- Expand both legs even when an inter-warehouse transfer uses the same account twice.
-- All joins run as the report reader. The paired journal stays the sole accounting source.
CREATE OR REPLACE VIEW demo_gl_lines WITH (security_invoker = true) AS
SELECT j.recorder$::uuid AS ref$, j.rn$, j.period$, j.document_no$, j.memo$,
       a.code$ AS number$, a.code$ || '  ' || a.description$ AS account$,
       other.code$ || '  ' || other.description$ AS offset_account$,
       w.description$ AS warehouse$, c.description$ AS party$,
       leg.debit$, leg.credit$, leg.debit$ - leg.credit$ AS net$,
       CASE left(a.code$, 1)
           WHEN '1' THEN 'Current assets'
           WHEN '2' THEN 'Current liabilities'
           ELSE 'Owner''s equity'
       END AS section$,
       CASE left(a.code$, 1)
           WHEN '4' THEN 'Gross profit'
           WHEN '5' THEN 'Gross profit'
           WHEN '6' THEN 'Operating expenses'
           WHEN '7' THEN 'Other income'
       END AS income_group$
FROM demo_ledger j
CROSS JOIN LATERAL (VALUES
    (j.account_dr$, j.account_cr$, j.warehouse_dr$, j.amount$, 0::numeric),
    (j.account_cr$, j.account_dr$, j.warehouse_cr$, 0::numeric, j.amount$)
) leg(account$, opposite$, location$, debit$, credit$)
JOIN demo_accounts a ON a.ref$ = leg.account$
JOIN demo_accounts other ON other.ref$ = leg.opposite$
LEFT JOIN demo_warehouse w ON w.ref$ = leg.location$
LEFT JOIN demo_counterparty c ON c.ref$ = j.counterparty$
WHERE j.active$;
REVOKE ALL ON demo_gl_lines FROM PUBLIC;
GRANT SELECT ON demo_gl_lines TO r1_runtime;

CREATE OR REPLACE VIEW demo_source_numbers WITH (security_invoker = true) AS
    SELECT ref$::uuid, code$ FROM demo_purchase_receipt
    UNION ALL SELECT ref$::uuid, code$ FROM demo_sales_invoice
    UNION ALL SELECT ref$::uuid, code$ FROM demo_stock_transfer
    UNION ALL SELECT ref$::uuid, code$ FROM demo_stock_write_off
    UNION ALL SELECT ref$::uuid, code$ FROM demo_warehouse_audit
    UNION ALL SELECT ref$::uuid, code$ FROM demo_payment;
REVOKE ALL ON demo_source_numbers FROM PUBLIC;
GRANT SELECT ON demo_source_numbers TO r1_runtime;

-- Reconcile at recorder level so equal and opposite errors can be traced separately.
CREATE OR REPLACE VIEW demo_control_totals WITH (security_invoker = true) AS
SELECT x.ref$, x.period$, x.control$, sum(x.gl$) AS gl$, sum(x.subledger$) AS subledger$
FROM (
    SELECT g.ref$, g.period$, CASE g.number$ WHEN '1100' THEN 'Accounts receivable' WHEN '1200' THEN 'Inventory'
           WHEN '2000' THEN 'Accounts payable' WHEN '4000' THEN 'Sales revenue'
           WHEN '5000' THEN 'Cost of goods sold' ELSE 'Inventory expenses' END AS control$,
           CASE WHEN g.number$ IN ('2000','4000') THEN -g.net$ ELSE g.net$ END AS gl$, 0::numeric AS subledger$
    FROM demo_gl_lines g
    WHERE (g.number$ IN ('1100','1200','2000','4000','5000') OR g.number$ LIKE '6%')
    UNION ALL
    SELECT r.recorder$::uuid, r.period$, 'Inventory', 0, CASE WHEN r.is_debit$ THEN r.cost$ ELSE -r.cost$ END
    FROM demo_sku_cost r WHERE r.active$
    UNION ALL
    SELECT r.recorder$::uuid, r.period$,
           CASE WHEN r.debt_kind$ = predefined_value_$('demo_debt_kind.receivable$') THEN 'Accounts receivable' ELSE 'Accounts payable' END,
           0, CASE WHEN r.is_debit$ THEN r.amount$ ELSE -r.amount$ END
    FROM demo_settlement r WHERE r.active$
    UNION ALL
    SELECT r.recorder$::uuid, r.period$, 'Sales revenue', 0, r.revenue$ FROM demo_sales r WHERE r.active$
    UNION ALL
    SELECT r.recorder$::uuid, r.period$, 'Cost of goods sold', 0, r.cost$ FROM demo_sales r WHERE r.active$
    UNION ALL
    SELECT r.recorder$::uuid, r.period$, 'Inventory expenses', 0, r.amount$ FROM demo_expenses r WHERE r.active$
) x
GROUP BY x.ref$, x.period$, x.control$;
REVOKE ALL ON demo_control_totals FROM PUBLIC;
GRANT SELECT ON demo_control_totals TO r1_runtime;

CREATE OR REPLACE PROCEDURE demo_stock_acquire_locks(
    IN ctx a_ctx,
    INOUT result a_result,
    IN doc_ref uuid,
    IN posted boolean,
    IN wh1 uuid,
    IN wh2 uuid,
    IN skus uuid[],
    IN cp uuid DEFAULT NULL,
    IN dk uuid DEFAULT NULL
) LANGUAGE plpgsql AS $locks$
DECLARE
    lock_items jsonb := '[]'::jsonb;
    stock_type_id text;
    cost_type_id text;
    sett_type_id text;
    stock_wh_fid text;
    stock_sku_fid text;
    cost_wh_fid text;
    cost_sku_fid text;
    sett_cp_fid text;
    sett_dk_fid text;
    stock_lock_rows jsonb;
    cost_lock_rows jsonb;
    sett_lock_rows jsonb;
BEGIN
    SELECT id INTO STRICT stock_type_id FROM a_type_map WHERE type_name = 'demo_sku_stock' AND t_typ = 't';
    SELECT id INTO STRICT cost_type_id FROM a_type_map WHERE type_name = 'demo_sku_cost' AND t_typ = 't';
    SELECT id INTO STRICT sett_type_id FROM a_type_map WHERE type_name = 'demo_settlement' AND t_typ = 't';
    SELECT field_id INTO STRICT stock_wh_fid FROM a_type_field_map WHERE owner_id = stock_type_id AND field_name = 'warehouse$';
    SELECT field_id INTO STRICT stock_sku_fid FROM a_type_field_map WHERE owner_id = stock_type_id AND field_name = 'sku$';
    SELECT field_id INTO STRICT cost_wh_fid FROM a_type_field_map WHERE owner_id = cost_type_id AND field_name = 'warehouse$';
    SELECT field_id INTO STRICT cost_sku_fid FROM a_type_field_map WHERE owner_id = cost_type_id AND field_name = 'sku$';
    SELECT field_id INTO STRICT sett_cp_fid FROM a_type_field_map WHERE owner_id = sett_type_id AND field_name = 'counterparty$';
    SELECT field_id INTO STRICT sett_dk_fid FROM a_type_field_map WHERE owner_id = sett_type_id AND field_name = 'debt_kind$';

    WITH touched_stock AS (
        SELECT DISTINCT warehouse$::uuid AS wh, sku$::uuid AS sku FROM demo_sku_stock WHERE recorder$::uuid = doc_ref AND active$
        UNION
        SELECT DISTINCT warehouse$::uuid AS wh, sku$::uuid AS sku FROM demo_sku_cost WHERE recorder$::uuid = doc_ref AND active$
        UNION
        SELECT DISTINCT wh1, s FROM unnest(coalesce(skus, '{}')) s WHERE posted AND wh1 IS NOT NULL
        UNION
        SELECT DISTINCT wh2, s FROM unnest(coalesce(skus, '{}')) s WHERE posted AND wh2 IS NOT NULL
    )
    SELECT
        coalesce(jsonb_agg(jsonb_build_object(stock_wh_fid, wh, stock_sku_fid, sku) ORDER BY wh, sku), '[]'::jsonb),
        coalesce(jsonb_agg(jsonb_build_object(cost_wh_fid, wh, cost_sku_fid, sku) ORDER BY wh, sku), '[]'::jsonb)
    INTO stock_lock_rows, cost_lock_rows
    FROM touched_stock;

    WITH touched_sett AS (
        SELECT DISTINCT counterparty$::uuid AS c, debt_kind$::uuid AS d FROM demo_settlement WHERE recorder$::uuid = doc_ref AND active$
        UNION
        SELECT cp, dk WHERE posted AND cp IS NOT NULL AND dk IS NOT NULL
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object(sett_cp_fid, c, sett_dk_fid, d) ORDER BY c, d), '[]'::jsonb)
    INTO sett_lock_rows
    FROM touched_sett;

    IF jsonb_array_length(stock_lock_rows) > 0 THEN
        lock_items := lock_items || jsonb_build_array(
            jsonb_build_object('type_id', stock_type_id, 'mode', 'exclusive', 'rows', stock_lock_rows),
            jsonb_build_object('type_id', cost_type_id, 'mode', 'exclusive', 'rows', cost_lock_rows)
        );
    END IF;
    IF jsonb_array_length(sett_lock_rows) > 0 THEN
        lock_items := lock_items || jsonb_build_array(
            jsonb_build_object('type_id', sett_type_id, 'mode', 'exclusive', 'rows', sett_lock_rows)
        );
    END IF;

    IF jsonb_array_length(lock_items) > 0 THEN
        CALL a_call_data_lock(ctx, result, lock_items);
    END IF;
END;
$locks$;
REVOKE ALL ON PROCEDURE demo_stock_acquire_locks(a_ctx, a_result, uuid, boolean, uuid, uuid, uuid[], uuid, uuid) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION demo_stock_compute_outflow(
    doc_code text,
    doc_date timestamp,
    doc_ref uuid,
    wh_ref uuid,
    line_skus uuid[],
    line_qtys numeric[],
    OUT line_costs numeric[],
    OUT err_msg text
) LANGUAGE plpgsql STABLE AS $outflow$
DECLARE
    n integer := coalesce(cardinality(line_skus), 0);
    wh_name text;
    sku_name text;
    sku_grp record;
    prior_q numeric;
    prior_v numeric;
    total_q numeric;
    total_c numeric;
    cum_q numeric;
    prev_cum_c numeric;
    curr_cum_c numeric;
    line_c numeric;
    idx integer;
    k integer;
BEGIN
    line_costs := array_fill(0::numeric, ARRAY[n]);
    err_msg := NULL;
    IF n = 0 THEN RETURN; END IF;

    SELECT description$ INTO wh_name FROM demo_warehouse WHERE ref$ = wh_ref;

    FOR sku_grp IN
        SELECT line_skus[i_ord] AS sku_ref,
               sum(line_qtys[i_ord]) AS req_qty,
               min(i_ord) AS first_line,
               array_agg(i_ord ORDER BY i_ord) AS line_indices,
               array_agg(line_qtys[i_ord] ORDER BY i_ord) AS grp_qtys
        FROM generate_subscripts(line_skus, 1) AS i_ord
        GROUP BY line_skus[i_ord]
        ORDER BY min(i_ord)
    LOOP
        SELECT coalesce(sum(CASE WHEN is_debit$ THEN quantity$ ELSE -quantity$ END), 0)
        INTO prior_q
        FROM demo_sku_stock
        WHERE active$
          AND warehouse$ = wh_ref
          AND sku$ = sku_grp.sku_ref
          AND recorder$::uuid <> doc_ref
          AND (period$ < doc_date OR (period$ = doc_date AND recorder$::uuid < doc_ref));

        SELECT coalesce(sum(CASE WHEN is_debit$ THEN cost$ ELSE -cost$ END), 0)
        INTO prior_v
        FROM demo_sku_cost
        WHERE active$
          AND warehouse$ = wh_ref
          AND sku$ = sku_grp.sku_ref
          AND recorder$::uuid <> doc_ref
          AND (period$ < doc_date OR (period$ = doc_date AND recorder$::uuid < doc_ref));

        total_q := sku_grp.req_qty;
        IF prior_q <= 0 OR total_q > prior_q THEN
            SELECT description$ INTO sku_name FROM demo_sku WHERE ref$ = sku_grp.sku_ref;
            err_msg := format(
                'Document %s, line %s: insufficient stock for %s at %s (required %s, available %s).',
                doc_code, sku_grp.first_line, coalesce(sku_name, 'SKU'), coalesce(wh_name, 'warehouse'),
                trim(trailing '.' FROM trim(trailing '0' FROM to_char(total_q, 'FM999999999990.000'))),
                trim(trailing '.' FROM trim(trailing '0' FROM to_char(prior_q, 'FM999999999990.000')))
            );
            RETURN;
        END IF;

        IF total_q = prior_q THEN
            total_c := prior_v;
        ELSE
            total_c := round(prior_v * total_q / prior_q, 2);
        END IF;

        k := cardinality(sku_grp.line_indices);
        cum_q := 0;
        prev_cum_c := 0;
        FOR idx IN 1..k LOOP
            cum_q := cum_q + sku_grp.grp_qtys[idx];
            IF idx = k THEN
                curr_cum_c := total_c;
            ELSE
                curr_cum_c := round(total_c * cum_q / total_q, 2);
            END IF;
            line_c := curr_cum_c - prev_cum_c;
            prev_cum_c := curr_cum_c;
            line_costs[sku_grp.line_indices[idx]] := line_c;
        END LOOP;
    END LOOP;
END;
$outflow$;
REVOKE ALL ON FUNCTION demo_stock_compute_outflow(text, timestamp, uuid, uuid, uuid[], numeric[]) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION demo_stock_validate_history(
    ctx a_ctx,
    doc_ref uuid,
    doc_code text,
    doc_date timestamp,
    doc_posted boolean,
    stock_moves demo_sku_stock[],
    cost_moves demo_sku_cost[]
) RETURNS text LANGUAGE plpgsql STABLE AS $hist$
DECLARE
    old_min_period timestamp;
    min_pos_date timestamp;
    stock_or_cost_changed boolean;
    audit_suffix text;
    blocker record;
    dep record;
    blocker_visible boolean;
    wh_name text;
    sku_name text;
BEGIN
    SELECT min(period$) INTO old_min_period FROM (
        SELECT period$ FROM demo_sku_stock WHERE recorder$::uuid = doc_ref AND active$
        UNION ALL
        SELECT period$ FROM demo_sku_cost WHERE recorder$::uuid = doc_ref AND active$
    ) old_m;

    SELECT EXISTS (
        (
            SELECT period$, warehouse$::uuid, sku$::uuid, is_debit$, quantity$
            FROM demo_sku_stock WHERE recorder$::uuid = doc_ref AND active$
            EXCEPT ALL
            SELECT period$, warehouse$::uuid, sku$::uuid, is_debit$, quantity$
            FROM unnest(coalesce(stock_moves, '{}')) WHERE active$
        )
        UNION ALL
        (
            SELECT period$, warehouse$::uuid, sku$::uuid, is_debit$, quantity$
            FROM unnest(coalesce(stock_moves, '{}')) WHERE active$
            EXCEPT ALL
            SELECT period$, warehouse$::uuid, sku$::uuid, is_debit$, quantity$
            FROM demo_sku_stock WHERE recorder$::uuid = doc_ref AND active$
        )
        UNION ALL
        (
            SELECT period$, warehouse$::uuid, sku$::uuid, is_debit$, cost$
            FROM demo_sku_cost WHERE recorder$::uuid = doc_ref AND active$
            EXCEPT ALL
            SELECT period$, warehouse$::uuid, sku$::uuid, is_debit$, cost$
            FROM unnest(coalesce(cost_moves, '{}')) WHERE active$
        )
        UNION ALL
        (
            SELECT period$, warehouse$::uuid, sku$::uuid, is_debit$, cost$
            FROM unnest(coalesce(cost_moves, '{}')) WHERE active$
            EXCEPT ALL
            SELECT period$, warehouse$::uuid, sku$::uuid, is_debit$, cost$
            FROM demo_sku_cost WHERE recorder$::uuid = doc_ref AND active$
        )
    ) INTO stock_or_cost_changed;

    IF NOT stock_or_cost_changed THEN RETURN NULL; END IF;

    min_pos_date := CASE
        WHEN old_min_period IS NOT NULL AND doc_posted THEN least(old_min_period, doc_date)
        WHEN old_min_period IS NOT NULL THEN old_min_period
        ELSE doc_date
    END;

    SELECT right(id, 4) INTO STRICT audit_suffix FROM a_type_map WHERE type_name = 'demo_warehouse_audit' AND t_typ = 't';

    WITH touched_keys AS (
        SELECT DISTINCT warehouse$::uuid AS wh, sku$::uuid AS sku FROM demo_sku_stock WHERE recorder$::uuid = doc_ref AND active$
        UNION
        SELECT DISTINCT warehouse$::uuid AS wh, sku$::uuid AS sku FROM demo_sku_cost WHERE recorder$::uuid = doc_ref AND active$
        UNION
        SELECT DISTINCT warehouse$::uuid AS wh, sku$::uuid AS sku FROM unnest(coalesce(stock_moves, '{}')) WHERE active$
        UNION
        SELECT DISTINCT warehouse$::uuid AS wh, sku$::uuid AS sku FROM unnest(coalesce(cost_moves, '{}')) WHERE active$
    )
    SELECT m.period$, m.recorder$::uuid AS dep_ref, m.warehouse$::uuid AS wh, m.sku$::uuid AS sku
    INTO blocker
    FROM demo_sku_stock m
    JOIN touched_keys tk ON tk.wh = m.warehouse$::uuid AND tk.sku = m.sku$::uuid
    WHERE m.active$
      AND m.recorder$::uuid <> doc_ref
      AND (m.period$ > min_pos_date OR (m.period$ = min_pos_date AND m.recorder$::uuid > doc_ref))
      AND (NOT m.is_debit$ OR right(m.recorder$::text, 4) = audit_suffix)
    ORDER BY m.period$, m.recorder$::uuid, m.rn$
    LIMIT 1;

    IF NOT FOUND THEN RETURN NULL; END IF;

    SELECT * INTO dep FROM demo_stock_doc_info(blocker.dep_ref);
    blocker_visible := dep.warehouse_id IS NOT NULL
        AND demo_warehouse_visible_for(dep.warehouse_id, ctx.current_user_ref)
        AND (dep.destination_id IS NULL OR demo_warehouse_visible_for(dep.destination_id, ctx.current_user_ref));

    IF blocker_visible THEN
        SELECT description$ INTO wh_name FROM demo_warehouse WHERE ref$ = blocker.wh;
        SELECT description$ INTO sku_name FROM demo_sku WHERE ref$ = blocker.sku;
        RETURN format(
            'Cannot modify %s because later posted document %s %s (%s) depends on %s at %s. Cancel posting of later dependent documents in reverse chronological order, apply this change, and post them again.',
            doc_code, dep.kind_label, dep.code,
            to_char(dep.doc_date, 'YYYY-MM-DD HH24:MI'),
            coalesce(sku_name, 'SKU'), coalesce(wh_name, 'warehouse')
        );
    END IF;
    RETURN format(
        'Cannot modify %s because a later posted stock operation in a restricted warehouse depends on its balance. Ask an administrator to unpost later dependent documents in reverse chronological order first.',
        doc_code
    );
END;
$hist$;
REVOKE ALL ON FUNCTION demo_stock_validate_history(a_ctx, uuid, text, timestamp, boolean, demo_sku_stock[], demo_sku_cost[]) FROM PUBLIC, r1_runtime;

-- Verify that replacing recorder `doc_ref`'s movements in demo_settlement with `new_movements`
-- never produces a negative running balance at any chronological position.
-- Returns NULL on success, or an actionable, RLS-safe error message naming the first blocking document.
CREATE OR REPLACE FUNCTION demo_settlement_validate_history(
    ctx a_ctx,
    doc_ref uuid,
    new_movements demo_settlement[]
) RETURNS text LANGUAGE plpgsql STABLE AS $check$
DECLARE
    bad record;
    cp_name text;
    dk_name text;
    blocker_code text;
    blocker_date timestamp;
    blocker_visible boolean;
    available numeric;
BEGIN
    WITH touched AS (
        SELECT DISTINCT counterparty$::uuid AS cp, debt_kind$::uuid AS dk
        FROM (
            SELECT counterparty$, debt_kind$ FROM demo_settlement WHERE recorder$ = doc_ref AND active$
            UNION ALL
            SELECT counterparty$, debt_kind$ FROM unnest(coalesce(new_movements, '{}')) WHERE active$
        ) t
    ),
    combined AS (
        SELECT s.counterparty$::uuid AS cp, s.debt_kind$::uuid AS dk,
               s.period$, s.recorder$::uuid AS recorder, s.rn$,
               CASE WHEN s.is_debit$ THEN s.amount$ ELSE -s.amount$ END AS delta,
               s.amount$
        FROM demo_settlement s
        JOIN touched t ON t.cp = s.counterparty$::uuid AND t.dk = s.debt_kind$::uuid
        WHERE s.active$ AND s.recorder$::uuid <> doc_ref
        UNION ALL
        SELECT n.counterparty$::uuid AS cp, n.debt_kind$::uuid AS dk,
               n.period$, n.recorder$::uuid AS recorder, n.rn$,
               CASE WHEN n.is_debit$ THEN n.amount$ ELSE -n.amount$ END AS delta,
               n.amount$
        FROM unnest(coalesce(new_movements, '{}')) n
        WHERE n.active$
    ),
    running AS (
        SELECT cp, dk, period$, recorder, rn$, delta, amount$,
               sum(delta) OVER (PARTITION BY cp, dk ORDER BY period$, recorder, rn$
                                ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS bal
        FROM combined
    )
    SELECT * INTO bad FROM running WHERE bal < 0 ORDER BY period$, recorder, rn$ LIMIT 1;

    IF NOT FOUND THEN RETURN NULL; END IF;

    SELECT description$ INTO cp_name FROM demo_counterparty WHERE ref$ = bad.cp;
    SELECT description$ INTO dk_name FROM demo_debt_kind WHERE ref$ = bad.dk;
    available := greatest(bad.bal - bad.delta, 0);

    IF bad.recorder = doc_ref THEN
        RETURN format(
            'Payment amount $%s exceeds available %s balance $%s for %s as of %s.',
            to_char(bad.amount$, 'FM999,999,999,990.00'),
            coalesce(dk_name, 'debt'),
            to_char(available, 'FM999,999,999,990.00'),
            coalesce(cp_name, 'counterparty'),
            to_char(bad.period$, 'YYYY-MM-DD HH24:MI')
        );
    END IF;

    blocker_visible := demo_finance_counterparty_visible_for(bad.cp, ctx.current_user_ref);
    IF blocker_visible THEN
        SELECT code$, date$ INTO blocker_code, blocker_date FROM demo_payment WHERE ref$ = bad.recorder;
        IF FOUND THEN
            RETURN format(
                'Cannot apply this change because later posted payment %s (%s) for %s would exceed the remaining %s balance ($%s available vs $%s paid). Cancel posting of later payments first, apply this change, and post them again.',
                blocker_code,
                to_char(blocker_date, 'YYYY-MM-DD HH24:MI'),
                coalesce(cp_name, 'counterparty'),
                coalesce(dk_name, 'debt'),
                to_char(available, 'FM999,999,999,990.00'),
                to_char(bad.amount$, 'FM999,999,999,990.00')
            );
        END IF;
    END IF;
    RETURN 'Cannot apply this change because a later posted settlement document depends on this balance. Cancel posting of later dependent payments first, apply this change, and post them again.';
END;
$check$;
REVOKE ALL ON FUNCTION demo_settlement_validate_history(a_ctx, uuid, demo_settlement[]) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION demo_attachment_owner_write_error(subject uuid, owner_ref uuid)
RETURNS text LANGUAGE plpgsql STABLE AS $access$
DECLARE info record; writable uuid[];
BEGIN
    SELECT * INTO info FROM demo_stock_doc_info(owner_ref);
    IF FOUND THEN
        IF info.doc_type = 'demo_payment' THEN
            IF NOT demo_finance_counterparty_writable(subject, info.counterparty_id) THEN
                RETURN 'Document and finance write permissions are required for this payment.';
            END IF;
            RETURN NULL;
        END IF;
        writable := demo_granted_warehouse_nodes(subject, true);
        IF NOT demo_stock_can_edit(subject, true) OR NOT (info.warehouse_id = ANY(writable))
           OR (info.destination_id IS NOT NULL AND NOT (info.destination_id = ANY(writable))) THEN
            RETURN 'Warehouse document write permission is required for the selected warehouses.';
        END IF;
        IF info.posted AND info.doc_type <> 'demo_minimum_stock'
           AND demo_stock_period_closed(owner_ref, info.doc_date, info.warehouse_id, info.destination_id) THEN
            RETURN 'A later posted inventory has closed this warehouse for that date.';
        END IF;
        RETURN NULL;
    END IF;
    IF EXISTS (SELECT FROM demo_sku WHERE ref$ = owner_ref AND NOT is_group$) THEN
        IF demo_stock_can_edit(subject, false) THEN RETURN NULL; END IF;
        RETURN 'Warehouse catalog write permission is required.';
    END IF;
    RETURN 'Choose an existing warehouse document or SKU.';
END;
$access$;
REVOKE ALL ON FUNCTION demo_attachment_owner_write_error(uuid,uuid) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION demo_can_edit_requests(user_ref uuid)
RETURNS boolean LANGUAGE sql STABLE AS $access$
    SELECT EXISTS (SELECT FROM demo_request_permission WHERE user$::uuid = user_ref AND can_edit_requests$);
$access$;

CREATE OR REPLACE FUNCTION demo_can_manage_stock_access(ctx a_ctx) RETURNS boolean LANGUAGE sql STABLE AS $access$
    SELECT ctx.real_user_ref = ctx.current_user_ref AND EXISTS (
        SELECT FROM a_auth_user WHERE id=ctx.current_user_ref AND dba AND email='1@localhost');
$access$;

CREATE OR REPLACE FUNCTION on_resolve_capabilities(ctx a_ctx, defaults jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $policy$
DECLARE
    catalogs boolean := demo_stock_can_edit(ctx.current_user_ref,false);
    documents boolean := demo_stock_can_edit(ctx.current_user_ref,true);
    finance_edit boolean := demo_can_edit_finance(ctx.current_user_ref);
    requests boolean := demo_can_edit_requests(ctx.current_user_ref);
    permissions boolean := demo_can_manage_stock_access(ctx);
    allowed jsonb;
BEGIN
    SELECT coalesce(jsonb_object_agg(t.key, CASE WHEN CASE
        WHEN m.type_name IN ('demo_accounts','demo_ledger') THEN false
        WHEN 'event_demo_stock_catalog_write' = ANY(m.before_write) OR m.type_name='demo_sku_value' THEN catalogs
        WHEN m.type_name IN (
            'demo_purchase_receipt','demo_sales_invoice','demo_stock_transfer',
            'demo_stock_write_off','demo_warehouse_audit','demo_minimum_stock','demo_feat_tariff'
        ) THEN documents
        WHEN m.type_name='demo_payment' THEN finance_edit
        WHEN m.type_name='demo_attachment' THEN documents OR catalogs
        WHEN m.type_name='demo_stock_access' THEN permissions
        WHEN m.type_name='demo_request' THEN requests
        WHEN m.typ='md_enum' OR m.type_name='demo_request_permission' THEN false
        WHEN m.type_name IN ('demo_feature_ticket','demo_shipping_box','demo_practice_settings','demo_feat_work_entry') THEN demo_workspace_member(ctx.current_user_ref)
        ELSE true END THEN t.value::int ELSE t.value::int & 1 END),'{}')
        INTO allowed FROM jsonb_each_text(defaults->'types') t JOIN a_type_map m
        ON m.id='1'||a_www_type_suffix_from_code(t.key::int);
    -- Only these application reports are public. Their SQL runs under the reader's RLS policies.
    SELECT allowed || coalesce(jsonb_object_agg(r.code, 1), '{}') INTO allowed
    FROM a_site_reports(ctx.site) r WHERE r.report_code IN (
        'demo_balance_sheet','demo_trial_balance','demo_income_statement','demo_general_ledger',
        'demo_journal','demo_inventory_activity','demo_settlement_activity','demo_sales_analysis','demo_expense_analysis','demo_reconciliation'
    );
    defaults := jsonb_set(defaults,'{types}',allowed);
    defaults := defaults || jsonb_build_object('object_types',(SELECT jsonb_agg(('x'||right(id,4))::bit(16)::int)
        FROM a_type_map WHERE type_name IN (
            'demo_purchase_receipt','demo_sales_invoice','demo_stock_transfer',
            'demo_stock_write_off','demo_warehouse_audit','demo_minimum_stock',
            'demo_payment','demo_request','demo_attachment','demo_feat_work_entry'
        ) AND t_typ='t'));
    -- The hosted admission policy also restricts the reference-tools endpoint for public visitors.
    IF a_runtime_write_refusal(ctx) IS NOT NULL THEN
        defaults := jsonb_set(defaults,'{system}',to_jsonb((defaults->>'system')::int & ~4));
    END IF;
    RETURN defaults;
END $policy$;

CREATE OR REPLACE FUNCTION on_resolve_object_capabilities(ctx a_ctx, type_name text, object_ref uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $policy$
DECLARE
    info record;
    writable uuid[];
    reason text;
    public_visitor boolean := NOT demo_is_warehouse_perspective(ctx.current_user_ref)
        AND (
            a_runtime_write_refusal(ctx) IS NOT NULL
            OR NOT EXISTS (SELECT FROM a_auth_user WHERE id = ctx.current_user_ref AND email <> '<undefined>')
        );
BEGIN
    IF type_name IN (
        'demo_purchase_receipt','demo_sales_invoice','demo_stock_transfer',
        'demo_stock_write_off','demo_warehouse_audit','demo_minimum_stock'
    ) THEN
        IF public_visitor THEN
            RETURN jsonb_build_object('mask',3,'reason','Public demo · Run locally to edit');
        END IF;
        SELECT * INTO STRICT info FROM demo_stock_doc_info(object_ref);
        writable := demo_granted_warehouse_nodes(ctx.current_user_ref, true);
        IF NOT (info.warehouse_id = ANY(writable))
           OR (info.destination_id IS NOT NULL AND NOT (info.destination_id = ANY(writable))) THEN
            RETURN jsonb_build_object('mask',3,'reason','Warehouse document write permission is required for the selected warehouses.');
        END IF;
        IF type_name <> 'demo_minimum_stock' AND demo_stock_period_closed(object_ref, info.doc_date, info.warehouse_id, info.destination_id) THEN
            IF info.posted THEN RETURN jsonb_build_object('mask',3,'reason','A later posted inventory has closed this warehouse for that date.'); END IF;
            RETURN jsonb_build_object('mask',127 & ~32,'reason','A later posted inventory prevents posting on this date.');
        END IF;
        IF info.posted THEN RETURN jsonb_build_object('mask',127 & ~16,'reason','Cancel posting before deleting this document.'); END IF;
    ELSIF type_name='demo_payment' THEN
        IF public_visitor THEN
            RETURN jsonb_build_object('mask',3,'reason','Public demo · Run locally to edit');
        END IF;
        SELECT * INTO STRICT info FROM demo_stock_doc_info(object_ref);
        IF NOT demo_finance_counterparty_writable(ctx.current_user_ref, info.counterparty_id) THEN
            RETURN jsonb_build_object('mask',3,'reason','Document and finance write permissions are required for this payment.');
        END IF;
        IF info.posted THEN RETURN jsonb_build_object('mask',127 & ~16,'reason','Cancel posting before deleting this payment.'); END IF;
    ELSIF type_name='demo_feat_work_entry' THEN
        IF NOT EXISTS (SELECT FROM demo_feat_work_entry WHERE ref$=object_ref
            AND author$=ctx.current_user_ref AND author$<>demo_work_sample_author()
            AND demo_workspace_member(ctx.current_user_ref)) THEN
            RETURN jsonb_build_object('mask',3,'reason','Only the author may change a work entry. Sample entries are read-only.');
        END IF;
    ELSIF type_name='demo_attachment' THEN
        IF public_visitor THEN
            RETURN jsonb_build_object('mask',3,'reason','Public demo · Run locally to edit');
        END IF;
        SELECT demo_attachment_owner_write_error(ctx.current_user_ref,a.owner$) INTO STRICT reason
            FROM demo_attachment a WHERE a.ref$=object_ref;
        IF reason IS NOT NULL THEN RETURN jsonb_build_object('mask',3,'reason',reason); END IF;
    ELSIF type_name='demo_request' AND EXISTS (SELECT FROM demo_request WHERE ref$=object_ref AND
        requested_by$ IS DISTINCT FROM ctx.current_user_ref) THEN
        RETURN jsonb_build_object('mask',3,'reason','Only the requester may edit this request.');
    END IF;
    IF type_name IN (
        'demo_purchase_receipt','demo_sales_invoice','demo_stock_transfer',
        'demo_stock_write_off','demo_warehouse_audit','demo_minimum_stock',
        'demo_payment','demo_request','demo_attachment','demo_feat_work_entry'
    ) THEN RETURN jsonb_build_object('mask',127); END IF;
    RETURN NULL;
END $policy$;

-- Defaults for new rows whose SQL caller omits optional columns.
ALTER TABLE demo_stock_access ALTER COLUMN finance$ SET DEFAULT false;
ALTER TABLE demo_sku ALTER COLUMN purchase_price$ SET DEFAULT 0, ALTER COLUMN sales_price$ SET DEFAULT 0;
ALTER TABLE demo_purchase_receipt ALTER COLUMN comment$ SET DEFAULT '', ALTER COLUMN total_amount$ SET DEFAULT 0;
ALTER TABLE demo_sales_invoice ALTER COLUMN comment$ SET DEFAULT '', ALTER COLUMN total_amount$ SET DEFAULT 0;
ALTER TABLE demo_stock_transfer ALTER COLUMN comment$ SET DEFAULT '';
ALTER TABLE demo_stock_write_off ALTER COLUMN comment$ SET DEFAULT '';
ALTER TABLE demo_warehouse_audit ALTER COLUMN comment$ SET DEFAULT '';
ALTER TABLE demo_minimum_stock ALTER COLUMN comment$ SET DEFAULT '';
ALTER TABLE demo_payment ALTER COLUMN comment$ SET DEFAULT '';

-- Private bookmarks for the optional loader. Configuration publication preserves them.
CREATE TABLE IF NOT EXISTS demo_stock_pack_progress (
    singleton boolean PRIMARY KEY CHECK (singleton),
    small_kinds integer NOT NULL DEFAULT 0,
    large_kinds integer NOT NULL DEFAULT 0,
    documents integer NOT NULL DEFAULT 0,
    start_date timestamp NOT NULL,
    minimum_documents integer NOT NULL DEFAULT 0,
    counterparties integer NOT NULL DEFAULT 0,
    payments integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS demo_stock_pack_object (
    source_key text PRIMARY KEY,
    object_ref uuid NOT NULL UNIQUE
);
REVOKE ALL ON demo_stock_pack_progress, demo_stock_pack_object FROM PUBLIC, r1_runtime;

-- Only these sample references are public. The rest of the seed registry stays private.
CREATE OR REPLACE VIEW demo_sample_shipping_boxes WITH (security_barrier = true) AS
    SELECT object_ref FROM demo_stock_pack_object WHERE source_key LIKE 'shipping-box/%';
GRANT SELECT ON demo_sample_shipping_boxes TO r1_runtime;

-- Keep the first five sizes in their original slots. Each additional series now
-- has its own sizes, so two items no longer differ only by brand.
-- Recreate the private helper because the label fields change its return type.
DROP FUNCTION IF EXISTS demo_stock_pack_ranges();
CREATE FUNCTION demo_stock_pack_ranges()
RETURNS TABLE(kind_no integer, department text, section text, existing_kind text,
    family_property text, families text[], family_values text[], variant_property text, variants text[],
    size_property text, sizes integer[], unit text, products text[], styles text[], name_pattern text)
LANGUAGE sql IMMUTABLE AS $ranges$
    VALUES
    (1, 'Food & drink', 'Baking ingredients', 'ingredient',
     'Grain', ARRAY['Wheat flour','Rye flour','Spelt flour'], ARRAY['Wheat','Rye','Spelt'],
     'Milling grade', ARRAY['Fine wholemeal','Coarse wholemeal','Stoneground white','Sifted brown'],
     'Net weight (g)', ARRAY[[500,750,1000,2000,5000],[200,250,300,400,450],[100,150,3000,4000,6000]], 'g',
     ARRAY['Wheat','Rye','Spelt'], ARRAY['fine','rough','white','sifted'], '%s %s %s flour'),
    (2, 'Food & drink', 'Fruit preserves', 'product',
     'Fruit', ARRAY['Apricot preserve','Strawberry preserve','Plum preserve'], ARRAY['Apricot','Strawberry','Plum'],
     'Recipe', ARRAY['Classic','Reduced sugar','With vanilla','With ginger'],
     'Net weight (g)', ARRAY[[125,200,250,340,450],[25,40,50,75,100],[300,350,500,700,900]], 'g',
     ARRAY['Apricot','Strawberry','Plum'], ARRAY['jam','light','vanilla','ginger'], '%s %s %s'),
    (3, 'Packaging & dispatch', 'Shipping cartons', 'material',
     'Board construction', ARRAY['Postal carton','Shipping carton','Transit carton'], ARRAY['E-flute corrugated','B-flute corrugated','Double-wall corrugated'],
     'Internal dimensions (mm)', ARRAY['200 × 150 × 100','300 × 200 × 150','400 × 300 × 200','450 × 350 × 250'],
     'Rated payload (kg)', ARRAY[[1,2,3,4,5],[6,7,8,9,10],[11,12,13,14,15]], 'kg',
     ARRAY['Postal','Shipping','Transit'], ARRAY['S','M','L','XL'], '%s %s %s box'),
    (4, 'Home & kitchen', 'Kitchen utensils', 'good',
     'Utensil type', ARRAY['Mixing spoon','Slotted turner','Serving fork'], ARRAY['Spoon','Turner','Fork'],
     'Utensil material', ARRAY['Beech','Olive wood','Bamboo','Acacia'],
     'Utensil length (cm)', ARRAY[[22,25,28,30,32],[12,15,16,18,20],[24,26,35,38,40]], 'cm',
     ARRAY['Spoon','Turner','Fork'], ARRAY['beech','olive','bamboo','acacia'], '%s %s %s'),
    (5, 'Food & drink', 'Roasted coffee', NULL,
     'Country of origin', ARRAY['Colombian coffee beans','Brazilian coffee beans','Guatemalan coffee beans'], ARRAY['Colombia','Brazil','Guatemala'],
     'Roast level', ARRAY['Light','Medium','Medium-dark','Dark'],
     'Net weight (g)', ARRAY[[125,250,340,500,1000],[50,75,100,150,200],[225,300,400,450,750]], 'g',
     ARRAY['Coffee CO','Coffee BR','Coffee GT'], ARRAY['light','med','bold','dark'], '%s %s %s'),
    (6, 'Food & drink', 'Dried pasta', NULL,
     'Pasta shape', ARRAY['Penne','Fusilli','Spaghetti'], ARRAY['Penne','Fusilli','Spaghetti'],
     'Main ingredient', ARRAY['Durum wheat','Whole durum wheat','Red lentil','Brown rice'],
     'Net weight (g)', ARRAY[[250,375,500,750,1000],[100,125,150,200,225],[300,350,400,450,900]], 'g',
     ARRAY['Penne','Fusilli','Spaghetti'], ARRAY['durum','whole','lentil','rice'], '%s %s %s'),
    (7, 'Food & drink', 'Loose-leaf tea', NULL,
     'Tea style', ARRAY['Sencha green tea','Assam black tea','White peony tea'], ARRAY['Green','Black','White'],
     'Tea blend', ARRAY['Unflavoured','With peach','With bergamot','With rose petals'],
     'Net weight (g)', ARRAY[[50,75,100,200,250],[10,15,20,25,40],[60,80,125,150,500]], 'g',
     ARRAY['Sencha','Assam','Peony'], ARRAY['pure','peach','bergamot','rose'], '%s %s %s'),
    (8, 'Home & kitchen', 'Drinkware', NULL,
     'Vessel type', ARRAY['Coffee mug','Tea cup','Tumbler'], ARRAY['Mug','Cup','Tumbler'],
     'Glaze colour', ARRAY['Chalk white','Deep blue','Sage green','Terracotta'],
     'Capacity (ml)', ARRAY[[180,220,250,300,350],[100,120,150,160,200],[275,320,375,400,450]], 'ml',
     ARRAY['Mug','Cup','Tumbler'], ARRAY['white','blue','sage','clay'], '%s %s %s'),
    (9, 'Home & kitchen', 'Food containers', NULL,
     'Container material', ARRAY['Glass food box','Steel food box','Polypropylene food box'], ARRAY['Borosilicate glass','Stainless steel','Polypropylene'],
     'Lid colour', ARRAY['Slate','Sage','Navy','Sand'],
     'Capacity (ml)', ARRAY[[350,500,750,1000,1500],[100,150,200,250,300],[400,600,800,1200,2000]], 'ml',
     ARRAY['Glass','Steel','PP'], ARRAY['slate','sage','navy','sand'], '%s %s %s box'),
    (10, 'Home & kitchen', 'Cotton towels', NULL,
     'Weave', ARRAY['Waffle towel','Terry towel','Herringbone towel'], ARRAY['Waffle','Terry loop','Herringbone'],
     'Textile colour', ARRAY['Natural','Graphite','Sea blue','Moss'],
     'Fabric weight (g/m²)', ARRAY[[300,350,400,450,500],[250,280,320,380,420],[550,600,650,700,800]], '',
     ARRAY['Waffle','Terry','Twill'], ARRAY['cream','grey','blue','moss'], '%s %s %s towel'),
    (11, 'Office & electronics', 'Charging cables', NULL,
     'Connector pair', ARRAY['USB-C charging cable','USB-A charging cable','Lightning charging cable'], ARRAY['USB-C to USB-C','USB-A to USB-C','USB-A to Lightning'],
     'Jacket material', ARRAY['Braided nylon','Soft silicone','Woven PET','Smooth TPE'],
     'Cable length (cm)', ARRAY[[50,100,150,200,300],[15,20,25,30,40],[60,75,90,120,180]], 'cm',
     ARRAY['USB-C','USB-A','Lightning'], ARRAY['nylon','soft','PET','TPE'], '%s %s %s'),
    (12, 'Office & electronics', 'Notebooks', NULL,
     'Page format', ARRAY['A4 notebook','A5 notebook','A6 notebook'], ARRAY['A4','A5','A6'],
     'Ruling', ARRAY['Lined','Squared','Dotted','Plain'],
     'Page count', ARRAY[[48,64,80,96,128],[16,24,32,40,56],[100,120,144,160,192]], 'p',
     ARRAY['A4','A5','A6'], ARRAY['lined','grid','dot','plain'], '%s %s %s notebook'),
    (13, 'Office & electronics', 'Filing supplies', NULL,
     'Binder format', ARRAY['A4 ring binder','A5 ring binder','Letter ring binder'], ARRAY['A4','A5','US Letter'],
     'Cover colour', ARRAY['Black','Burgundy','Forest green','Navy'],
     'Spine width (mm)', ARRAY[[20,25,32,40,50],[10,12,15,16,18],[30,35,45,60,75]], 'mm',
     ARRAY['A4','A5','US'], ARRAY['black','wine','green','navy'], '%s %s %s binder'),
    (14, 'Office & electronics', 'Computer accessories', NULL,
     'Surface material', ARRAY['Felt desk mat','Cork desk mat','Rubber desk mat'], ARRAY['Wool felt','Natural cork','Natural rubber'],
     'Edge finish', ARRAY['Rounded','Straight cut','Bevelled','Contrast stitched'],
     'Mat width (cm)', ARRAY[[35,45,60,70,80],[25,30,40,50,55],[65,75,85,90,95]], 'cm',
     ARRAY['Felt','Cork','Rubber'], ARRAY['arc','cut','bevel','sewn'], '%s %s %s mat'),
    (15, 'Packaging & dispatch', 'Packing tape', NULL,
     'Tape backing', ARRAY['Kraft packing tape','Polypropylene packing tape','PVC packing tape'], ARRAY['Kraft paper','Polypropylene','PVC'],
     'Print', ARRAY['Unprinted','Fragile','Handle with care','This way up'],
     'Tape width (mm)', ARRAY[[25,38,48,50,75],[12,15,18,19,24],[30,36,60,72,96]], 'mm',
     ARRAY['Kraft','PP','PVC'], ARRAY['plain','fragile','care','up'], '%s %s %s tape'),
    (16, 'Packaging & dispatch', 'Mailing envelopes', NULL,
     'Envelope construction', ARRAY['Kraft mailer','Padded mailer','Board-backed mailer'], ARRAY['Kraft paper','Paper cushioning','Rigid board back'],
     'Envelope format', ARRAY['C6','C5','C4','DL'],
     'Units per case', ARRAY[[10,25,50,100,200],[5,15,20,30,40],[75,125,150,250,500]], '',
     ARRAY['Kraft','Padded','Card'], ARRAY['C6','C5','C4','DL'], '%1$s %3$s ×%2$s mailer'),
    (17, 'Workshop & garden', 'Metric fasteners', NULL,
     'Thread diameter', ARRAY['M4 machine screw','M5 machine screw','M6 machine screw'], ARRAY['M4','M5','M6'],
     'Head profile', ARRAY['Pan head','Button head','Socket cap','Countersunk'],
     'Screw length (mm)', ARRAY[[10,16,20,25,30],[4,5,6,8,12],[35,40,45,50,60]], '',
     ARRAY['M4','M5','M6'], ARRAY['pan','button','cap','flat'], '%s×%s %s screw'),
    (18, 'Workshop & garden', 'Abrasives', NULL,
     'Abrasive mineral', ARRAY['Aluminium oxide sheet','Silicon carbide sheet','Garnet sanding sheet'], ARRAY['Aluminium oxide','Silicon carbide','Garnet'],
     'Sheet format (mm)', ARRAY['93 × 230','115 × 140','140 × 230','230 × 280'],
     'FEPA grit (P)', ARRAY[[80,100,120,150,180],[36,40,50,60,240],[220,280,320,400,600]], '',
     ARRAY['AlOx','SiC','Garnet'], ARRAY['93×230','115×140','140×230','230×280'], '%s P%s %s'),
    (19, 'Workshop & garden', 'Plant pots', NULL,
     'Pot material', ARRAY['Terracotta pot','Ceramic pot','Recycled plastic pot'], ARRAY['Terracotta','Glazed ceramic','Recycled polypropylene'],
     'Pot profile', ARRAY['Cylinder','Tapered','Low bowl','Square'],
     'Rim width (cm)', ARRAY[[10,12,15,18,22],[6,7,8,9,14],[16,20,25,30,35]], 'cm',
     ARRAY['Clay','Glazed','PP'], ARRAY['round','taper','bowl','sq.'], '%s %s %s pot'),
    (20, 'Workshop & garden', 'Paint brushes', NULL,
     'Bristle material', ARRAY['Nylon paint brush','Polyester paint brush','Natural bristle brush'], ARRAY['Nylon','Polyester','Hog bristle'],
     'Brush cut', ARRAY['Flat','Angled','Oval','Chisel'],
     'Brush width (mm)', ARRAY[[20,25,38,50,63],[6,10,12,15,18],[30,40,60,75,90]], 'mm',
     ARRAY['PA','PET','Hog'], ARRAY['flat','angle','oval','chisel'], '%s %s %s brush');
$ranges$;

-- The first sixty ordinals are identical in both packs. Use the same measurement
-- for the name and the numeric characteristic, including when grams display as kg.
CREATE OR REPLACE FUNCTION demo_stock_pack_skus(selection integer, is_large boolean)
RETURNS TABLE(family_no integer, variant_no integer, size_no integer, series_no integer,
    sku_number integer, measure integer, item_name text)
LANGUAGE sql IMMUTABLE AS $skus$
    SELECT family, variant, size_index, series,
           family + 3 * (r.kind_no - 1) + 60 * (variant - 1 + 4 * (size_index - 1 + 5 * (series - 1))),
           amount,
           format(r.name_pattern, r.products[family],
                  CASE WHEN r.unit = 'g' AND amount % 1000 = 0 THEN amount / 1000 || 'kg'
                       ELSE amount || r.unit END, r.styles[variant])
    FROM demo_stock_pack_ranges() r
    CROSS JOIN generate_series(1, 3) family
    CROSS JOIN generate_series(1, CASE WHEN is_large THEN 4 ELSE 1 END) variant
    CROSS JOIN generate_series(1, CASE WHEN is_large THEN 5 ELSE 1 END) size_index
    CROSS JOIN generate_series(1, CASE WHEN is_large THEN 3 ELSE 1 END) series
    CROSS JOIN LATERAL (SELECT r.sizes[series][size_index] AS amount) m
    WHERE r.kind_no = selection;
$skus$;
