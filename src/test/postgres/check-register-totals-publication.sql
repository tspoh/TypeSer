-- Run with the actual publication input of the disposable demo suite.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path=demo_typeser,pg_temp;
SET LOCAL typeser.environment='dev';
SET LOCAL plpgsql.check_asserts=on;
SELECT set_config('typeser.test_payload', :'payload_file',true);
DO $prepare$
DECLARE
    stock text; cost text; cutoff timestamp; violated text;
BEGIN
    IF current_database()<>'typeser_post208_verification' THEN RAISE EXCEPTION 'Expected disposable Warehouse'; END IF;
    SELECT id INTO STRICT stock FROM a_type_map WHERE class_oid='demo_sku_stock'::regclass AND t_typ='t';
    SELECT id INTO STRICT cost FROM a_type_map WHERE class_oid='demo_sku_cost'::regclass AND t_typ='t';
    SELECT date_trunc('month',max(period$)) + interval '1 month' INTO cutoff FROM demo_sku_stock WHERE active$;
    ASSERT cutoff IS NOT NULL;
    -- Fresh installs must enforce both invariants in storage even without the options API.
    BEGIN
        UPDATE a_register_balance_options SET first_period=cutoff,last_period=NULL WHERE type_id=stock;
        RAISE EXCEPTION 'Stored a minimum period without a maximum';
    EXCEPTION WHEN check_violation THEN
        GET STACKED DIAGNOSTICS violated=CONSTRAINT_NAME;
        ASSERT violated='balance_minimum_requires_maximum';
    END;
    BEGIN
        UPDATE a_register_balance_options SET use_totals=true,needs_full_rebuild=true WHERE type_id=stock;
        RAISE EXCEPTION 'Enabled a register with an outstanding full rebuild';
    EXCEPTION WHEN check_violation THEN
        GET STACKED DIAGNOSTICS violated=TABLE_NAME;
        ASSERT violated='a_register_balance_options';
    END;
    CALL a_set_register_balance_totals(stock,cutoff);
    CALL a_set_register_balance_totals(cost,cutoff);
    -- Compare two full calculations. Posting can retain physical zero rows.
    CALL a_recalculate_balance_periods(stock);
    CALL a_recalculate_balance_periods(cost);
    CREATE TEMP TABLE prior_stock AS TABLE demo_sku_stock$balance;
    CREATE TEMP TABLE prior_cost AS TABLE demo_sku_cost$balance;
    ASSERT EXISTS (SELECT FROM prior_stock WHERE period$ < cutoff);
    ASSERT EXISTS (SELECT FROM prior_cost WHERE period$ < cutoff);
    CALL a_set_register_balance_totals(stock,cutoff,NULL,true,false);
    CALL a_set_register_balance_totals(cost,cutoff,NULL,true,false);
    -- The stock register is clean. For cost, simulate a late pending month.
    UPDATE a_register_balance_options SET changed_from=cutoff WHERE type_id=cost;
    CREATE TEMP TABLE previous_settings AS SELECT stock,cost,cutoff;
    CREATE TEMP TABLE saved_options AS TABLE a_register_balance_options;
    INSERT INTO demo_stock_pack_progress(singleton,start_date,minimum_documents,counterparties,payments)
        VALUES (true,cutoff,8,66,12);
    CREATE TEMP TABLE saved_progress AS TABLE demo_stock_pack_progress;
END $prepare$;

\i :reinstall_file
-- These registers have no forward row-type dependencies. Their replacement
-- tables must be created with all columns, without an ALTER TABLE rewrite.
CREATE TEMP TABLE shadow_rewrites (table_oid oid);
CREATE FUNCTION pg_temp.observe_shadow_rewrite() RETURNS event_trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO pg_temp.shadow_rewrites VALUES (pg_event_trigger_table_rewrite_oid());
END $$;
CREATE EVENT TRIGGER observe_shadow_rewrite ON table_rewrite
    WHEN TAG IN ('ALTER TABLE') EXECUTE FUNCTION pg_temp.observe_shadow_rewrite();

DO $publication$
DECLARE
    ctx a_ctx; res a_result; response jsonb; payload jsonb; pos int;
    stock text; cost text; item text; cutoff timestamp;
BEGIN
    SELECT * INTO STRICT stock,cost,cutoff FROM previous_settings;
    ASSERT NOT EXISTS ((TABLE saved_options EXCEPT ALL TABLE a_register_balance_options)
                       UNION ALL (TABLE a_register_balance_options EXCEPT ALL TABLE saved_options));
    payload:=pg_read_file(current_setting('typeser.test_payload'))::jsonb;
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref:=ctx.current_user_ref;
    ctx.site:=a_runtime_site_ref(0::smallint);
    ctx.request_mode:='dba';
    ctx.proc:='conf-save';
    res.failed:=false;
    CALL a_set_user_context(ctx);

    FOREACH item IN ARRAY ARRAY['demo_sku_stock','demo_sku_cost','demo_settlement'] LOOP
        SELECT (ord-1)::int INTO STRICT pos FROM jsonb_array_elements(payload->'types') WITH ORDINALITY t(value,ord)
        WHERE value->>'new_name'=item;
        payload:=jsonb_insert(payload, ARRAY['types',pos::text,'attributes','-1'],
            '{"typ":"a","id":301,"new_name":"probe_quantity$","new_type":"1ffd8"}',true);
    END LOOP;
    CALL a_call_conf(ctx,res,payload,response);
    IF res.failed THEN RAISE EXCEPTION 'Suspended totals blocked publication: %',res.msg; END IF;
    ASSERT NOT EXISTS ((TABLE saved_progress EXCEPT ALL TABLE demo_stock_pack_progress)
                       UNION ALL (TABLE demo_stock_pack_progress EXCEPT ALL TABLE saved_progress));
    ASSERT (SELECT count(*)=3 FROM pg_temp.tmp_conf_restructure_plan WHERE action='SHADOW_REBUILD'
        AND final_name IN ('demo_sku_stock','demo_sku_cost','demo_settlement'));
    ASSERT (SELECT count(*)=3 FROM pg_attribute
        WHERE attrelid IN ('demo_sku_stock'::regclass,'demo_sku_cost'::regclass,'demo_settlement'::regclass)
          AND attname='probe_quantity$' AND NOT attisdropped),
        'Each replacement register must contain the new domain column';
    ASSERT NOT EXISTS (SELECT FROM pg_temp.shadow_rewrites
        WHERE table_oid IN ('demo_sku_stock'::regclass,'demo_sku_cost'::regclass,'demo_settlement'::regclass)),
        'Creating replacement registers with domain columns must not rewrite their heaps';
    ASSERT (SELECT count(*)=2 FROM a_register_balance_options WHERE type_id IN (stock,cost)
        AND NOT use_totals AND needs_full_rebuild);
    ASSERT NOT EXISTS (TABLE demo_sku_stock$balance);
    ASSERT NOT EXISTS (TABLE demo_sku_cost$balance);
    CALL a_set_register_balance_totals(stock,cutoff,NULL,true,false);
    CALL a_set_register_balance_totals(stock,cutoff);
    CALL a_set_register_balance_totals(cost,cutoff);
    ASSERT NOT EXISTS ((TABLE prior_stock EXCEPT ALL TABLE demo_sku_stock$balance)
                       UNION ALL (TABLE demo_sku_stock$balance EXCEPT ALL TABLE prior_stock));
    ASSERT NOT EXISTS ((TABLE prior_cost EXCEPT ALL TABLE demo_sku_cost$balance)
                       UNION ALL (TABLE demo_sku_cost$balance EXCEPT ALL TABLE prior_cost));
    ASSERT (SELECT count(*)=2 FROM a_register_balance_options WHERE type_id IN (stock,cost)
        AND use_totals AND NOT needs_full_rebuild AND changed_from IS NULL);
END $publication$;
ROLLBACK;

-- An upgrade can post thousands of missing recorder sets in one transaction.
-- Exercise the same entry point as OnConfigurationSaved, then write outside it.
BEGIN;
SET LOCAL search_path=demo_typeser,pg_temp;
SET LOCAL typeser.environment='dev';
SET LOCAL plpgsql.check_asserts=on;
DO $publication_locks$
DECLARE
    ctx a_ctx;
    res a_result;
    reply jsonb;
    target text;
    ref uuid := gen_random_uuid();
    n integer;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref:=ctx.current_user_ref;
    ctx.site:=a_runtime_site_ref(0::smallint);
    ctx.request_mode:='dba';
    ctx.proc:='conf-save-finalize';
    res.failed:=false;
    CALL a_set_user_context(ctx);
    CALL a_call_conf_finalize(ctx,res,jsonb_build_object('configuration_saved',jsonb_build_array(jsonb_build_object(
        'file_name','test-on_configuration_saved.sql',
        'sql',$script$DO $seed$
        DECLARE
            target text;
            ref uuid;
            n integer;
        BEGIN
            SELECT id INTO STRICT target FROM a_type_map WHERE class_oid='demo_ledger'::regclass AND t_typ='t';
            ASSERT a_tx_publication_exclusive();
            SELECT count(*) INTO n FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory';
            FOR i IN 1..128 LOOP
                ref:=gen_random_uuid();
                CALL a_exchange_write_keys(target,ARRAY[jsonb_build_object('-14',ref)]);
                CALL a_lock_register_recorder(target,'demo_ledger',ref,true);
            END LOOP;
            ASSERT (SELECT count(*)=n FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory');
            ASSERT EXISTS(SELECT FROM pg_locks WHERE pid=pg_backend_pid() AND granted
                AND relation='demo_ledger'::regclass AND mode='AccessExclusiveLock');
            ASSERT EXISTS(SELECT FROM a_register_recorder_guard WHERE register_id=target AND recorder=ref);
            ASSERT EXISTS(SELECT FROM a_change_witness
                WHERE resource=a_exchange_data_key(target,jsonb_build_object('-14',ref)) AND writer=pg_current_xact_id());
        END $seed$;$script$))),reply);
    IF res.failed THEN RAISE EXCEPTION 'Recorder publication: %',res.msg; END IF;
    ASSERT NOT a_tx_publication_exclusive();
    SELECT id INTO STRICT target FROM a_type_map WHERE class_oid='demo_ledger'::regclass AND t_typ='t';
    SELECT count(*) INTO n FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory';
    CALL a_exchange_write_keys(target,ARRAY[jsonb_build_object('-14',ref)]);
    CALL a_lock_register_recorder(target,'demo_ledger',ref,true);
    ASSERT (SELECT count(*)=n+3 FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory');
END $publication_locks$;
ROLLBACK;
\echo PASS suspended stock and cost registers after shadow publication and full reactivation
