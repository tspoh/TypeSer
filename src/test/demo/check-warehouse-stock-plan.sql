-- Use the published Tasks demo with the large Warehouse pack, under its actual runtime role.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL search_path=demo_typeser,pg_temp;
SET LOCAL client_min_messages=notice;
DO $setup$
DECLARE
    actor a_ctx;
    view_sql text;
    stock record;
    minimums record;
BEGIN
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    actor.real_user_ref := actor.current_user_ref;
    actor.site := a_runtime_site_ref(2::smallint);
    actor.request_mode := 'corp';
    CALL a_set_user_context(actor);
    IF (SELECT count(*) FROM demo_sku_stock$balance) < 10000 THEN
        RAISE EXCEPTION 'This plan check requires the large Warehouse data pack';
    END IF;
    IF (SELECT count(*) FROM demo_sku_minimum$slice_last) < 18000 THEN
        RAISE EXCEPTION 'Load the large minimum stock pack before checking query plans';
    END IF;
    IF NOT a_register_balance_totals_eligible('demo_sku_stock'::regclass,'demo_sku_stock$balance'::regclass) THEN
        RAISE EXCEPTION 'Warehouse RLS must allow maintained balance totals';
    END IF;
    IF NOT a_register_balance_totals_eligible('demo_sku_minimum'::regclass,'demo_sku_minimum$slice_last'::regclass) THEN
        RAISE EXCEPTION 'Warehouse RLS must allow the maintained minimum slice';
    END IF;
    SELECT source_sql INTO STRICT view_sql FROM a_dynamic_view_map WHERE view_ref='00000000-0000-0000-0000-00020d89ffec';
    PERFORM set_config('typeser_test.stock_source',view_sql,true);
    PERFORM set_config('typeser_test.folder',(SELECT object_ref::text FROM demo_stock_pack_object WHERE source_key='section/1'),true);
    PERFORM set_config('typeser_test.family',(SELECT object_ref::text FROM demo_stock_pack_object WHERE source_key='family/1/1'),true);
    SELECT * INTO STRICT stock FROM a_register_balance_relational_plan(
        (SELECT id FROM a_type_map WHERE class_oid='demo_sku_stock$balance'::regclass AND t_typ='t'),
        NULL::timestamp,NULL::uuid,true,'{}'::jsonb,'stock');
    SELECT * INTO STRICT minimums FROM a_register_slice_relational_plan(
        (SELECT id FROM a_type_map WHERE class_oid='demo_sku_minimum'::regclass AND t_typ='t'),
        'last',NULL::timestamp,NULL::uuid,NULL::bigint,true,'{}'::jsonb,'minimums');
    PERFORM set_config('typeser_test.cards', format(split_part(pg_get_functiondef(
        'event_demo_warehouse_overview(a_ctx,demo_stock_balance_input,a_result)'::regprocedure),'$cards$',2),
        stock.out_sql,minimums.out_sql),true);
    PERFORM set_config('typeser_test.card_args',(stock.out_bindings || minimums.out_bindings)::text,true);
    PERFORM set_config('typeser_test.sku',(SELECT ref$::text FROM demo_sku WHERE predefined_name$='oats$'),true);
    PERFORM set_config('typeser_test.sparse',(SELECT ref$::text FROM demo_warehouse WHERE predefined_name$='west$'),true);
    PERFORM set_config('typeser_test.warehouse',(SELECT ref$::text FROM demo_warehouse WHERE predefined_name$='north$'),true);
END;
$setup$;
SET LOCAL ROLE r1_runtime;
DO $verify$
DECLARE
    warehouse uuid := current_setting('typeser_test.warehouse')::uuid;
    sku uuid := current_setting('typeser_test.sku')::uuid;
    folder uuid := current_setting('typeser_test.folder')::uuid;
    plan jsonb;
    root jsonb;
    buffers int;
BEGIN
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON)
        SELECT quantity$ FROM demo_sku_stock$balance WHERE period$=timestamp ''3999-11-01''
        AND warehouse$=$1 AND sku$=$2' INTO plan USING warehouse,sku;
    IF EXISTS (SELECT FROM jsonb_path_query(plan,'strict $.** ? (@."Node Type" == "Seq Scan")') n
               WHERE n->>'Relation Name'='demo_sku_stock$balance' AND (n->>'Actual Loops')::numeric>0)
        OR (plan#>>'{0,Plan,Actual Rows}')::numeric <> 1 THEN
        RAISE EXCEPTION 'Single-SKU balance must use an indexed lookup';
    END IF;
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON)
        SELECT q.ref$,q.quantity$,q.minimum$ FROM ('||current_setting('typeser_test.stock_source')||
        ') q WHERE q.parent$=$1 ORDER BY q.is_group$ DESC,q.quantity$ DESC,q.description$,q.ref$'
        INTO plan USING folder,jsonb_build_object('warehouse',warehouse);
    root := plan#>'{0,Plan}';
    buffers := (root->>'Shared Read Blocks')::int + (root->>'Shared Hit Blocks')::int;
    IF (root->>'Actual Rows')::numeric = 0 OR buffers > 2000 OR (plan#>>'{0,Execution Time}')::numeric > 500 THEN
        RAISE EXCEPTION 'Large-pack folder plan exceeded budget: % rows, % buffers, % ms',root->>'Actual Rows',buffers,plan#>>'{0,Execution Time}';
    END IF;
    IF EXISTS (SELECT FROM jsonb_path_query(plan,'strict $.** ? (@."Function Name" == "slice_last" || @."Relation Name" == "demo_sku_minimum$slice_last" || @."Relation Name" == "demo_sku_stock$balance")') n
               WHERE (n->>'Actual Loops')::numeric>0) THEN
        RAISE EXCEPTION 'Folder-only navigation must not read stock totals or minimums';
    END IF;
    RAISE NOTICE 'Warehouse folder: % rows, % buffers, % ms',root->>'Actual Rows',buffers,plan#>>'{0,Execution Time}';
    folder := current_setting('typeser_test.family')::uuid;
    warehouse := current_setting('typeser_test.sparse')::uuid;
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON)
        SELECT q.ref$,q.quantity$,q.minimum$ FROM ('||current_setting('typeser_test.stock_source')||
        ') q WHERE q.parent$=$1 ORDER BY q.is_group$ DESC,q.quantity$ DESC,q.description$,q.ref$'
        INTO plan USING folder,jsonb_build_object('warehouse',warehouse);
    IF NOT EXISTS (SELECT FROM jsonb_path_query(plan,'strict $.** ? (@."Relation Name" == "demo_sku_stock$balance")') n
        WHERE (n->>'Actual Loops')::numeric > 0) THEN
        RAISE EXCEPTION 'The selected warehouse must read the maintained balance';
    END IF;
    -- The warehouse parameter must constrain the totals scan even when the actor can see several other warehouses.
    IF (plan#>>'{0,Plan,Actual Rows}')::numeric = 0 OR EXISTS (
        SELECT FROM jsonb_path_query(plan,'strict $.** ? (@."Relation Name" == "demo_sku_stock$balance")') n
        WHERE (n->>'Actual Loops')::numeric>0 AND coalesce((n->>'Rows Removed by Filter')::numeric,0)>
            greatest(256,4*(n->>'Actual Rows')::numeric)
    ) THEN RAISE EXCEPTION 'The selected warehouse must constrain the totals scan before unrelated balances are visited'; END IF;
    IF EXISTS (SELECT FROM jsonb_path_query(plan,'strict $.** ? (@."Function Name" == "slice_last")') n
        WHERE (n->>'Actual Loops')::numeric > 0)
    THEN RAISE EXCEPTION 'Compiled slice_last must inline instead of executing as a Function Scan'; END IF;
    IF NOT EXISTS (SELECT FROM jsonb_path_query(plan,'strict $.** ? (@."Relation Name" == "demo_sku_minimum$slice_last")') n
        WHERE (n->>'Actual Loops')::numeric=1 AND (n->>'Actual Rows')::numeric >= 2700)
    THEN RAISE EXCEPTION 'Read the selected warehouse minimums once for a page containing SKUs'; END IF;
    RAISE NOTICE 'SKU family: % rows, % ms',plan#>>'{0,Plan,Actual Rows}',plan#>>'{0,Execution Time}';
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) SELECT minimum$ FROM demo_sku_minimum$slice_last WHERE warehouse$=$1 AND sku$=$2'
        INTO plan USING warehouse,sku;
    IF (plan#>>'{0,Plan,Actual Rows}')::numeric <> 1 OR NOT EXISTS (
        SELECT FROM jsonb_path_query(plan,'strict $.** ? (exists(@."Index Name"))') n WHERE (n->>'Actual Loops')::numeric>0
    ) THEN RAISE EXCEPTION 'A single current minimum must use an index'; END IF;
    RAISE NOTICE 'Minimum lookup: % ms',plan#>>'{0,Execution Time}';
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) SELECT code$,date$,warehouse$ FROM demo_minimum_stock
        ORDER BY date$ DESC,ref$ LIMIT 50' INTO plan;
    IF (plan#>>'{0,Plan,Actual Rows}')::numeric <> 50 THEN RAISE EXCEPTION 'Incomplete minimum journal page'; END IF;
    RAISE NOTICE 'Minimum journal: 50 rows, % ms',plan#>>'{0,Execution Time}';
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) '||current_setting('typeser_test.cards')
        INTO plan USING NULL::uuid,current_setting('typeser_test.card_args')::jsonb;
    IF NOT EXISTS (SELECT FROM jsonb_path_query(plan,'strict $.** ? (@."Relation Name" == "demo_sku_minimum$slice_last")') n
        WHERE (n->>'Actual Rows')::numeric > 18000 AND (n->>'Actual Loops')::numeric=1)
    THEN RAISE EXCEPTION 'Portal cards must aggregate the populated latest slice once'; END IF;
    RAISE NOTICE 'Portal cards: % ms',plan#>>'{0,Execution Time}';
END;
$verify$;
ROLLBACK;
