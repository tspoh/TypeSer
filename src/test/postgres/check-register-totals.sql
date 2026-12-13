-- Published Warehouse fixture. All changes, including test policy overrides,
-- roll back. Exercise the same request dispatch as the application.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path=demo_typeser,pg_temp;
SET LOCAL typeser.environment='dev';
SET LOCAL plpgsql.check_asserts=on;
DO $$ BEGIN
    IF current_database()<>'typeser_post208_verification' THEN RAISE EXCEPTION 'Expected disposable Warehouse'; END IF;
END $$;

CREATE FUNCTION pg_temp.totals_request(actor a_ctx, request jsonb, allowed boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE result a_result; reply jsonb;
BEGIN
    actor.proc := 'register_totals';
    actor.request_mode := 'www';
    result.failed := false;
    CALL a_set_user_context(actor);
    CALL a_prepare_request_dispatch(actor,result,request);
    ASSERT actor.dispatch_target='register_totals.'||(request->>'action');
    CALL a_proc_mapping(actor,result,request,reply);
    ASSERT result.failed = (NOT allowed),format('Unexpected totals response to %s, %s',request,result.msg);
    ASSERT allowed=((reply ? 'data') IS TRUE);
    RETURN reply->'data';
END $$;

DO $totals$
DECLARE
    actor a_ctx; other a_ctx; guest uuid; stock text; cost text; turnover text;
    options a_register_balance_options; cutoff timestamp;
    selected jsonb; response jsonb; unavailable jsonb; request jsonb;
    recorder uuid; ending timestamp; discriminator regtype;
BEGIN
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    SELECT id INTO STRICT guest FROM a_auth_user WHERE email='<undefined>';
    actor.real_user_ref:=actor.current_user_ref;
    actor.site:=a_runtime_site_ref(2::smallint);
    SELECT id INTO STRICT stock FROM a_type_map WHERE class_oid='demo_sku_stock'::regclass AND t_typ='t';
    SELECT id INTO STRICT cost FROM a_type_map WHERE class_oid='demo_sku_cost'::regclass AND t_typ='t';
    SELECT id INTO STRICT turnover FROM a_type_map WHERE class_oid='demo_feat_time'::regclass AND t_typ='t';
    ASSERT NOT has_function_privilege('r1_runtime','a_call_www_register_totals(a_ctx,a_result,jsonb,jsonb)','EXECUTE');
    ASSERT NOT has_function_privilege('r1_runtime','a_recalculate_balance_periods(text)','EXECUTE');
    response:=a_www_capabilities(actor);
    ASSERT (response->>'system')::int=7 AND (response->>'system_ext')::int=8;
    ASSERT a_www_capabilities(actor,response->>'epoch')=jsonb_build_object('epoch',response->>'epoch');
    ASSERT response->'types'=a_capabilities(actor)->'types';
    SELECT recorder$::uuid INTO STRICT recorder FROM demo_sku_stock WHERE active$ LIMIT 1;
    SELECT proargtypes[2]::regtype INTO STRICT discriminator FROM pg_proc WHERE proname='balance'
        AND proargtypes[0]='demo_sku_stock'::regtype AND proargtypes[1]='sys_register_boundary'::regtype AND pronargs=3;
    BEGIN
        EXECUTE format('SELECT * FROM balance(NULL::demo_sku_stock,ROW(NULL,$1,true)::sys_register_boundary,TRUE::%s)',discriminator)
            USING recorder;
        RAISE EXCEPTION 'The compiled boundary ignored its recorder';
    EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Balance document position requires a period' THEN RAISE; END IF;
    END;
    BEGIN
        PERFORM * FROM a_register_balance_relational_plan('5'||right(stock,4),NULL,recorder,true,'{}',NULL);
        RAISE EXCEPTION 'The relational boundary ignored its recorder';
    EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Balance document position requires a period' THEN RAISE; END IF;
    END;
    response:=pg_temp.totals_request(actor,'{"action":"list"}');
    ASSERT response @> jsonb_build_array(jsonb_build_object('id',stock,'present',true,'through',NULL),
                                       jsonb_build_object('id',cost));
    ASSERT NOT response @> jsonb_build_array(jsonb_build_object('id',turnover));
    selected:=jsonb_build_object('action','recalculate','registers',jsonb_build_array(cost,stock));

    other:=actor; other.site:=a_runtime_site_ref(4::smallint);
    response:=pg_temp.totals_request(other,'{"action":"list"}');
    ASSERT NOT response @> jsonb_build_array(jsonb_build_object('id',cost));
    PERFORM pg_temp.totals_request(other,selected,false);
    other:=actor; other.real_user_ref:=guest;
    PERFORM pg_temp.totals_request(other,selected,false);
    other:=actor; other.current_user_ref:=guest;
    PERFORM pg_temp.totals_request(other,'{"action":"list"}',false);
    other.real_user_ref:=guest;
    PERFORM pg_temp.totals_request(other,selected,false);
    CALL a_set_user_context(actor);

    SELECT date_trunc('month',max(period$)) INTO cutoff FROM demo_sku_stock WHERE active$;
    ASSERT cutoff IS NOT NULL;
    FOREACH ending IN ARRAY ARRAY[NULL::timestamp,cutoff-interval '2 months'] LOOP
        BEGIN
            CALL a_set_register_balance_totals(stock,ending,cutoff);
            RAISE EXCEPTION 'Invalid minimum was accepted';
        EXCEPTION WHEN raise_exception THEN
            IF SQLERRM <> 'The minimum period of calculated totals must be less than the maximum period!' THEN RAISE; END IF;
        END;
    END LOOP;
    CALL a_set_register_balance_totals(stock,cutoff-interval '1 month',cutoff);
    response:=pg_temp.totals_request(actor,'{"action":"list"}');
    ASSERT response @> jsonb_build_array(jsonb_build_object('id',stock,'present',true,
        'first',to_char(cutoff,'YYYY-MM'),'last',to_char(cutoff,'YYYY-MM')));
    ASSERT NOT EXISTS (SELECT FROM demo_sku_stock$balance WHERE period$ NOT IN (cutoff,timestamp '3999-11-01'));
    CALL a_set_register_balance_totals(stock,cutoff,cutoff);
    SELECT * INTO STRICT options FROM a_register_balance_options WHERE type_id=stock;
    response:=pg_temp.totals_request(actor,'{"action":"list"}');
    ASSERT response @> jsonb_build_array(jsonb_build_object('id',stock,'present',true,
        'first',to_char(cutoff,'YYYY-MM'),'last',to_char(cutoff+interval '1 month','YYYY-MM'),
        'through',to_char(cutoff,'YYYY-MM')));
    CREATE TEMP TABLE expected_stock AS TABLE demo_sku_stock$balance;
    -- The published current balance can include zero rows left by posting.
    -- A complete rebuild has only nonzero sums, independent of posting order.
    CREATE TEMP TABLE expected_cost AS
        SELECT timestamp '3999-11-01' AS period$,warehouse$,sku$,
               sum(CASE WHEN is_debit$ THEN cost$::numeric ELSE -cost$::numeric END) AS cost$
        FROM demo_sku_cost WHERE active$ GROUP BY warehouse$,sku$
        HAVING sum(CASE WHEN is_debit$ THEN cost$::numeric ELSE -cost$::numeric END)<>0;
    ASSERT EXISTS (SELECT FROM expected_stock WHERE period$=cutoff+interval '1 month');
    ASSERT EXISTS (SELECT FROM expected_stock WHERE period$='3999-11-01');
    ASSERT EXISTS (SELECT FROM expected_cost);
    -- Deliberately stale projections only in this disposable transaction.
    UPDATE demo_sku_stock$balance SET quantity$=0;
    UPDATE demo_sku_cost$balance SET cost$=0;
    FOREACH unavailable IN ARRAY ARRAY['[]'::jsonb,jsonb_build_array(stock,stock),jsonb_build_array(stock,turnover),
        jsonb_build_array('not-a-register'),jsonb_build_array(NULL),to_jsonb(stock)] LOOP
        PERFORM pg_temp.totals_request(actor,jsonb_build_object('action','recalculate','registers',unavailable),false);
    END LOOP;
    ASSERT NOT EXISTS (SELECT FROM demo_sku_stock$balance WHERE quantity$<>0);
    BEGIN
        -- A failure rebuilding the second register must undo the first one.
        ALTER TABLE demo_sku_cost$balance ADD CONSTRAINT refuse_rebuild CHECK (false) NOT VALID;
        PERFORM pg_temp.totals_request(actor,selected);
        RAISE EXCEPTION 'Expected cost rebuild failure';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    ASSERT NOT EXISTS (SELECT FROM demo_sku_stock$balance WHERE quantity$<>0);
    ASSERT NOT EXISTS (SELECT FROM demo_sku_cost$balance WHERE cost$<>0);
    request:=jsonb_build_object('action','recalculate','registers',jsonb_build_array(stock));
    ASSERT pg_temp.totals_request(actor,request)=jsonb_build_array(stock);
    ASSERT NOT EXISTS ((TABLE expected_stock EXCEPT ALL TABLE demo_sku_stock$balance)
                       UNION ALL (TABLE demo_sku_stock$balance EXCEPT ALL TABLE expected_stock));
    ASSERT NOT EXISTS (SELECT FROM demo_sku_cost$balance WHERE cost$<>0);
    ASSERT pg_temp.totals_request(actor,selected)=jsonb_build_array(stock,cost);
    ASSERT NOT EXISTS ((TABLE expected_cost EXCEPT ALL SELECT period$,warehouse$,sku$,cost$ FROM demo_sku_cost$balance)
                       UNION ALL (SELECT period$,warehouse$,sku$,cost$ FROM demo_sku_cost$balance EXCEPT ALL TABLE expected_cost));
    ASSERT (SELECT o IS NOT DISTINCT FROM options FROM a_register_balance_options o WHERE o.type_id=stock);
    CALL a_set_register_balance_totals(stock,cutoff,cutoff,true,false);
    ASSERT NOT pg_temp.totals_request(actor,'{"action":"list"}') @> jsonb_build_array(jsonb_build_object('id',stock));
    PERFORM pg_temp.totals_request(actor,selected,false);
    CALL a_set_register_balance_totals(stock,cutoff,cutoff);
END $totals$;

-- Recheck live policy changes on the server even for an already open form.
CREATE OR REPLACE FUNCTION on_resolve_capabilities(ctx a_ctx, defaults jsonb)
RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT CASE current_setting('typeser.test_revoke')
        WHEN 'system' THEN jsonb_set(defaults,'{system}','7')
        ELSE jsonb_set(defaults,'{types,3457}','0') END
$$;
DO $revoke$
DECLARE actor a_ctx; stock text; request jsonb;
BEGIN
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    actor.real_user_ref:=actor.current_user_ref;
    actor.site:=a_runtime_site_ref(2::smallint);
    SELECT id INTO STRICT stock FROM a_type_map WHERE class_oid='demo_sku_stock'::regclass AND t_typ='t';
    request:=jsonb_build_object('action','recalculate','registers',jsonb_build_array(stock));
    SET LOCAL typeser.test_revoke='type';
    ASSERT NOT pg_temp.totals_request(actor,'{"action":"list"}') @> jsonb_build_array(jsonb_build_object('id',stock));
    PERFORM pg_temp.totals_request(actor,request,false);
    SET LOCAL typeser.test_revoke='system';
    PERFORM pg_temp.totals_request(actor,request,false);
END $revoke$;
REVOKE SELECT ON demo_sku_stock,demo_sku_stock$balance FROM r1_runtime;
SET LOCAL ROLE r1_runtime;
DO $denied$
BEGIN
    BEGIN
        PERFORM * FROM a_register_balance_limits('demo_sku_stock'::regclass);
        RAISE EXCEPTION 'Balance limits disclosed without register access';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END $denied$;
RESET ROLE;
ROLLBACK;
\echo PASS register totals dispatch, site and live grants, selection, rollback, monthly and current recovery
