-- Run against a published Tasks fixture with posted warehouse documents.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = demo_typeser, pg_temp;
DO $$ BEGIN
    IF current_database() <> 'register_auxiliary_verification' THEN RAISE EXCEPTION 'Expected register_auxiliary_verification'; END IF;
END $$;

-- Exercise the filtered overload installed for the actual SKU stock form.
SELECT format('CREATE TEMP VIEW observed_balance WITH (security_invoker=true) AS
    SELECT b.sku$, b.quantity$ FROM balance(NULL::demo_sku_stock, %L::"demo_warehouse$_ref", true::%s) b',
    (SELECT ref$ FROM demo_warehouse WHERE predefined_name$='north$'), format_type(p.proargtypes[2], NULL))
FROM a_generated_register_function_map m JOIN pg_proc p ON p.oid=m.function_oid
WHERE m.view_ref='00000000-0000-0000-0000-00020d89ffec' AND p.proname='balance' AND p.pronargs=3
\gexec
GRANT SELECT ON observed_balance TO r1_runtime;

CREATE FUNCTION pg_temp.check_stock(expect_totals boolean) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    plan jsonb;
    reads_totals boolean;
    reads_movements boolean;
BEGIN
    EXECUTE 'EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON) SELECT * FROM pg_temp.observed_balance' INTO plan;
    SELECT coalesce(bool_or(n->>'Relation Name'='demo_sku_stock$balance'),false),
           coalesce(bool_or(n->>'Relation Name'='demo_sku_stock'),false)
    INTO reads_totals, reads_movements
    FROM jsonb_path_query(plan, 'strict $.** ? (@."Actual Loops" > 0)') nodes(n);
    IF reads_totals IS DISTINCT FROM expect_totals OR reads_movements IS DISTINCT FROM (NOT expect_totals) THEN
        RAISE EXCEPTION 'Wrong source for compiled balance. Totals %, movements %, expected totals %', reads_totals, reads_movements, expect_totals;
    END IF;
    IF EXISTS (
        WITH expected AS (
            SELECT sku$, sum(CASE WHEN is_debit$ THEN quantity$ ELSE -quantity$ END) AS quantity$
            FROM demo_sku_stock WHERE active$ AND warehouse$=(SELECT ref$ FROM demo_warehouse WHERE predefined_name$='north$')
            GROUP BY sku$ HAVING sum(CASE WHEN is_debit$ THEN quantity$ ELSE -quantity$ END)<>0
        )
        (SELECT * FROM expected EXCEPT ALL SELECT * FROM pg_temp.observed_balance)
        UNION ALL (SELECT * FROM pg_temp.observed_balance EXCEPT ALL SELECT * FROM expected)
    ) THEN RAISE EXCEPTION 'Compiled balance differs from visible movements'; END IF;
END $$;

SET LOCAL ROLE r1_runtime;
SELECT pg_temp.check_stock(true);
RESET ROLE;
-- Even an unpublished change of a dimension-only policy must invalidate the old projection.
CREATE POLICY stock_test_warehouse ON demo_sku_stock AS RESTRICTIVE FOR SELECT TO r1_runtime USING (
    warehouse$=(SELECT ref$ FROM demo_warehouse WHERE predefined_name$='north$'));
SET LOCAL ROLE r1_runtime;
SELECT pg_temp.check_stock(false);
RESET ROLE;
CALL a_call_conf_publish_balance_policies();
SET LOCAL ROLE r1_runtime;
SELECT pg_temp.check_stock(true);
RESET ROLE;
-- This policy hides outflows within the same warehouse and SKU.
CREATE POLICY stock_test_movements ON demo_sku_stock AS RESTRICTIVE FOR SELECT TO r1_runtime USING (is_debit$);
CALL a_call_conf_publish_balance_policies();
SET LOCAL ROLE r1_runtime;
SELECT pg_temp.check_stock(false);
ROLLBACK;
