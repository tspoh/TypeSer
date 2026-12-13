-- Included by check-b1p1-04-05-06.sql. The surrounding transaction restores
-- the original fixture and its options. These are the reference calendar
-- boundaries, independent of the size or skew of the movement table.
CREATE FUNCTION pg_temp.period_write(doc uuid, moment timestamp, location text, amount numeric, enabled boolean DEFAULT true,
                                     second_amount numeric DEFAULT NULL, second_moment timestamp DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    ctx a_ctx; r a_result; entries bt_compare_stock[]; movement bt_compare_stock;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    ctx.real_user_ref:=ctx.current_user_ref;
    ctx.site:=a_runtime_site_ref(1::smallint);
    CALL a_set_user_context(ctx);
    entries := ARRAY[]::bt_compare_stock[];
    IF amount IS NOT NULL THEN
        SELECT ref$ INTO STRICT movement.warehouse$ FROM bt_compare_warehouse WHERE code$=location;
        SELECT ref$ INTO STRICT movement.sku$ FROM bt_compare_sku WHERE code$='101';
        movement.period$:=moment; movement.recorder$:=doc; movement.rn$:=1;
        movement.is_debit$:=amount>=0; movement.quantity$:=abs(amount); movement.active$:=enabled;
        entries:=ARRAY[movement];
        IF second_amount IS NOT NULL THEN
            -- The reference record set uses a negative receipt for the
            -- second row. Expenses are exercised by the separate document.
            movement.rn$:=2; movement.period$:=coalesce(second_moment,moment);
            movement.is_debit$:=true; movement.quantity$:=second_amount;
            entries:=array_append(entries,movement);
        END IF;
    END IF;
    CALL a_call_save_register_set(ctx,r,doc,entries,'replace');
    IF r.failed THEN RAISE EXCEPTION 'Posting failed %',r.msg; END IF;
END $$;

CREATE FUNCTION pg_temp.check_period_rows(expected_zeros integer DEFAULT 0) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    expected timestamp;
    mismatch bigint;
BEGIN
    FOREACH expected IN ARRAY ARRAY[timestamp '2025-01-01',timestamp '2025-02-01',timestamp '2025-03-01',
        timestamp '2025-04-01',timestamp '2025-05-01',timestamp '3999-11-01'] LOOP
        WITH raw AS (
            SELECT warehouse$,sku$,sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -quantity$::numeric END) AS n
              FROM bt_compare_stock WHERE active$ AND period$ < expected GROUP BY warehouse$,sku$
        ), stored AS (
            SELECT warehouse$,sku$,quantity$ AS n FROM bt_compare_stock$balance WHERE period$=expected
        )
        SELECT count(*) INTO mismatch FROM raw FULL JOIN stored USING(warehouse$,sku$)
         WHERE coalesce(raw.n,0) <> coalesce(stored.n,0);
        ASSERT mismatch=0,format('Incorrect period %s, %s differing keys',expected,mismatch);
    END LOOP;
    SELECT count(*) INTO mismatch FROM bt_compare_stock$balance WHERE quantity$=0;
    ASSERT mismatch=expected_zeros,format('Expected %s stored zero balances, found %s',expected_zeros,mismatch);
END $$;

-- A missing row is different from a physical zero. The test key has no
-- original movements or balances in any of these periods.
CREATE FUNCTION pg_temp.check_dist(expected numeric[]) RETURNS void LANGUAGE plpgsql AS $$
DECLARE actual numeric[]; stored integer;
BEGIN
    WITH physical AS (
        SELECT b.period$,b.quantity$ FROM bt_compare_stock$balance b
        JOIN bt_compare_warehouse w ON w.ref$=b.warehouse$ JOIN bt_compare_sku s ON s.ref$=b.sku$
        WHERE w.code$='DIST' AND s.code$='101'
    )
    SELECT array_agg(quantity$::numeric ORDER BY period$),count(physical.period$) INTO actual,stored
    FROM (VALUES (timestamp '2025-03-01'),('2025-04-01'),('2025-05-01'),('3999-11-01')) periods(period$)
    FULL JOIN physical USING(period$);
    ASSERT stored=cardinality(array_remove(expected,NULL)),'Unexpected physical row count for DIST/101';
    ASSERT actual IS NOT DISTINCT FROM expected,format('Stored DIST/101 %s, expected %s',actual,expected);
END $$;

DO $periods$
DECLARE
    reg text; bal text; actor uuid;
    ts_shape text; boundary_shape text; turn_shape text; position_shape text;
    reg_oid oid:='bt_compare_stock'::regclass;
    bal_oid oid:='bt_compare_stock$balance'::regclass;
    p record; q text; statement text; binding jsonb; compiled text;
    mismatch bigint; explain_plan jsonb; reads bigint; selected record;
    d1 uuid; d2 uuid; d3 uuid; n numeric;
    feb timestamp:='2025-02-15 10:00'; mar timestamp:='2025-03-15 10:00';
    absent numeric[]:='{NULL,NULL,NULL,NULL}';
    zeros numeric[]:='{0,0,0,0}';
BEGIN
    SELECT id INTO STRICT reg FROM a_type_map WHERE class_oid=reg_oid AND t_typ='t';
    SELECT id INTO STRICT bal FROM a_type_map WHERE class_oid=bal_oid AND t_typ='t';
    SELECT id INTO STRICT actor FROM a_auth_user WHERE dba AND email='1@localhost';
    PERFORM set_config('r1.current_user_ref',actor::text,true);
    SELECT discriminator INTO STRICT ts_shape FROM pg_temp.w2_compiled WHERE tag='bt_period_ts';
    SELECT discriminator INTO STRICT boundary_shape FROM pg_temp.w2_compiled WHERE tag='bt_bal_boundary_all';
    SELECT discriminator INTO STRICT turn_shape FROM pg_temp.w2_compiled WHERE tag='bt_period_turn';
    SELECT discriminator INTO STRICT position_shape FROM pg_temp.w2_compiled WHERE tag='bt_bal_pos_all';
    SELECT recorder$ INTO STRICT d1 FROM bt_compare_stock WHERE active$ LIMIT 1;
    BEGIN
        EXECUTE format('SELECT * FROM balance(NULL::bt_compare_stock, ROW(NULL,$1)::sys_register_document_position, TRUE::%I)',position_shape)
            USING d1;
        RAISE EXCEPTION 'Balance ignored a recorder with a missing period';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'Balance document position requires a period' THEN RAISE; END IF;
    END;
    ASSERT NOT has_table_privilege('r1_runtime','a_register_balance_options','SELECT');
    ASSERT NOT has_function_privilege('r1_runtime','a_set_register_balance_totals(text,timestamp,timestamp,boolean,boolean)','EXECUTE');
    CALL a_set_register_balance_totals(reg,NULL);
    ASSERT (a_register_balance_period(reg_oid,bal_oid,'2025-01-01',NULL,false)).anchor=timestamp '3999-11-01';
    CALL a_set_register_balance_totals(reg,'2025-04-15');
    PERFORM pg_temp.check_period_rows();
    FOR p IN SELECT * FROM (VALUES
        (NULL::timestamp,false,timestamp '3999-11-01',false),
        ('2025-01-01',false,'2025-01-01',false),
        ('2025-01-06 09:00',false,'2025-02-01',true),
        ('2025-01-06 09:00',true,'2025-02-01',true),
        ('2025-03-31 23:59:59',false,'2025-04-01',true),
        ('2025-03-31 23:59:59.999',true,'2025-04-01',false),
        ('2025-04-01',false,'2025-04-01',false),
        ('2025-04-01',true,'2025-05-01',true),
        ('2025-04-02',false,'2025-05-01',true),
        ('2025-04-15',false,'2025-05-01',true),
        ('2025-04-28',false,'2025-05-01',true),
        ('2025-05-01',false,'2025-05-01',false),
        ('2025-05-17 17:45',false,'3999-11-01',true),
        ('2025-06-01',false,'3999-11-01',true)
    ) c(t,inc,at_month,tail) LOOP
        SELECT * INTO selected FROM a_register_balance_period(reg_oid,bal_oid,p.t,NULL,p.inc);
        ASSERT selected.anchor=p.at_month AND selected.use_tail=p.tail AND NOT selected.use_forward,p::text;
        SELECT out_sql,out_bindings INTO STRICT statement,binding FROM a_register_balance_relational_plan(
            bal,p.t,NULL,p.inc,'{}',NULL);
        statement:=replace(statement,'$2',quote_literal(binding::text)||'::jsonb');
        compiled:=CASE WHEN p.inc THEN format('SELECT * FROM balance(NULL::bt_compare_stock,ROW(%L,NULL,true)::sys_register_boundary,TRUE::%I)',p.t,boundary_shape)
                       ELSE format('SELECT * FROM balance(NULL::bt_compare_stock,%L::sys_timestamp,TRUE::%I)',p.t,ts_shape) END;
        SET LOCAL ROLE r1_runtime;
        FOREACH q IN ARRAY ARRAY[compiled,format('SELECT (record_value).* FROM (%s) b',statement)] LOOP
            EXECUTE format($sql$
                WITH actual AS (%s), expected AS (
                    SELECT warehouse$,sku$,sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -quantity$::numeric END) AS n
                      FROM bt_compare_stock
                     WHERE active$ AND ($1 IS NULL OR period$ < $1 OR ($2 AND period$=$1)) GROUP BY 1,2
                ), wanted AS (SELECT warehouse$,sku$,n FROM expected WHERE n<>0)
                SELECT count(*) FROM actual FULL JOIN wanted USING(warehouse$,sku$)
                 WHERE quantity$ IS DISTINCT FROM n OR period$ IS DISTINCT FROM coalesce($1,timestamp '3999-11-01')
            $sql$,q) INTO mismatch USING p.t,p.inc;
            ASSERT mismatch=0,format('Boundary %s has %s differing keys',p,mismatch);
            EXECUTE 'EXPLAIN (ANALYZE,BUFFERS,TIMING OFF,FORMAT JSON) '||q INTO explain_plan;
            SELECT coalesce(sum((v->>'Actual Loops')::bigint),0) INTO reads FROM
                jsonb_path_query(explain_plan,'strict $.** ? (@."Relation Name" == "bt_compare_stock")') node(v);
            ASSERT (reads>0)=p.tail,format('Boundary %s movement loops %s',p,reads);
        END LOOP;
        RESET ROLE;
    END LOOP;

    -- The same compiled opening feeds the closing balance. No second scan
    -- for an opening at the beginning of a calculated month.
    compiled:=format('SELECT * FROM balance_and_turnovers(NULL::bt_compare_stock,
        timestamp ''2025-04-01''::sys_timestamp,timestamp ''2025-04-28''::sys_timestamp,TRUE::%I)',turn_shape);
    SET LOCAL ROLE r1_runtime;
    EXECUTE format($sql$
        WITH actual AS (%s), raw AS (
            SELECT warehouse$,sku$,sum(delta) FILTER (WHERE period$ < '2025-04-01') AS opening,sum(delta) AS closing
            FROM (SELECT *,CASE WHEN is_debit$ THEN quantity$::numeric ELSE -quantity$::numeric END AS delta
                  FROM bt_compare_stock WHERE active$ AND period$ <= '2025-04-28') s GROUP BY 1,2)
        SELECT count(*) FROM raw FULL JOIN actual USING(warehouse$,sku$)
        WHERE coalesce(opening,0)<>coalesce(quantity_opening_balance$,0)
           OR coalesce(closing,0)<>coalesce(quantity_closing_balance$,0)
    $sql$,compiled) INTO mismatch;
    ASSERT mismatch=0,'Opening or closing mismatch';
    EXECUTE 'EXPLAIN (ANALYZE,BUFFERS,TIMING OFF,FORMAT JSON) '||compiled INTO explain_plan;
    SELECT sum((v->>'Actual Loops')::bigint) INTO reads FROM
        jsonb_path_query(explain_plan,'strict $.** ? (@."Relation Name" == "bt_compare_stock")') node(v);
    ASSERT reads=1,format('Turnover movement loops %s',reads);
    ASSERT NOT EXISTS (
        SELECT FROM jsonb_path_query(explain_plan,'strict $.** ? (@."Relation Name" == "bt_compare_stock")') node(v)
        WHERE (v->>'Actual Loops')::int>0 AND (v->>'Node Type'='Seq Scan' OR (v->>'Rows Removed by Filter')::numeric>0)
    ),'Turnover should use the period index';
    q:=replace(replace(compiled,'2025-04-01','2025-04-02'),'2025-04-28','2025-04-15');
    EXECUTE 'EXPLAIN (ANALYZE,BUFFERS,TIMING OFF,FORMAT JSON) '||q INTO explain_plan;
    SELECT sum((v->>'Actual Loops')::bigint),sum((v->>'Actual Rows')::numeric * (v->>'Actual Loops')::bigint)
      INTO reads,n FROM jsonb_path_query(explain_plan,'strict $.** ? (@."Relation Name" == "bt_compare_stock")') node(v);
    ASSERT reads=2 AND n=21576+9681 AND NOT EXISTS (
        SELECT FROM jsonb_path_query(explain_plan,'strict $.** ? (@."Relation Name" == "bt_compare_stock")') node(v)
        WHERE (v->>'Actual Loops')::int>0 AND (v->>'Node Type'='Seq Scan' OR (v->>'Rows Removed by Filter')::numeric>0)
    ),format('Unexpected mid-month scans %s, rows %s',reads,n);
    RESET ROLE;

    -- An extra movement-only restriction invalidates the cached policy
    -- projection. Even an exact opening must be computed under that policy.
    CREATE POLICY period_debits ON bt_compare_stock AS RESTRICTIVE FOR SELECT TO r1_runtime USING (is_debit$);
    SELECT out_sql,out_bindings INTO STRICT statement,binding FROM a_register_balance_relational_plan(
        bal,'2025-04-01',NULL,false,'{}',NULL);
    statement:=replace(statement,'$2',quote_literal(binding::text)||'::jsonb');
    SET LOCAL ROLE r1_runtime;
    ASSERT (a_register_balance_period(reg_oid,bal_oid,'2025-04-01',NULL,false)).anchor IS NULL;
    FOREACH q IN ARRAY ARRAY[
        format('SELECT * FROM balance(NULL::bt_compare_stock,''2025-04-01''::sys_timestamp,TRUE::%I)',ts_shape),
        format('SELECT (record_value).* FROM (%s) b',statement),
        format('SELECT warehouse$,sku$,quantity_opening_balance$ AS quantity$ FROM (%s) b',compiled)
    ] LOOP
        EXECUTE format($sql$
            WITH actual AS (%s), expected AS (
                SELECT warehouse$,sku$,sum(quantity$) AS n FROM bt_compare_stock
                 WHERE active$ AND is_debit$ AND period$ < '2025-04-01' GROUP BY 1,2
            )
            SELECT count(*) FROM actual FULL JOIN expected USING(warehouse$,sku$)
             WHERE coalesce(quantity$,0)<>coalesce(n,0)
        $sql$,q) INTO mismatch;
        ASSERT mismatch=0,'Movement policy bypassed';
        EXECUTE 'EXPLAIN (ANALYZE,BUFFERS,TIMING OFF,FORMAT JSON) '||q INTO explain_plan;
        SELECT coalesce(sum((v->>'Actual Loops')::bigint),0) INTO reads FROM
            jsonb_path_query(explain_plan,'strict $.** ? (@."Relation Name" == "bt_compare_stock$balance")') node(v);
        ASSERT reads=0,'An unprojectable policy must suppress all totals reads';
    END LOOP;
    RESET ROLE;
    DROP POLICY period_debits ON bt_compare_stock;

    d1:=('a1510001-1111-4222-9111-00000000'||right((SELECT id FROM a_type_map WHERE type_name='bt_compare_doc' AND t_typ='t'),4))::uuid;
    d2:=('a1510002-1111-4222-9111-00000000'||right(d1::text,4))::uuid;
    d3:=('a1510003-1111-4222-9111-00000000'||right(d1::text,4))::uuid;
    INSERT INTO bt_compare_doc(ref$,code$,date$,version$,is_deleted$)
        VALUES (d1,15100001,'2025-04-01',1,false),(d2,15100002,'2025-04-01',1,false),(d3,15100003,'2025-04-01',1,false);
    PERFORM pg_temp.period_write(d1,'2025-04-01','NTH',11);
    PERFORM pg_temp.period_write(d2,'2025-04-01','NTH',7);
    PERFORM pg_temp.period_write(d1,'2025-04-01','NTH',11);
    PERFORM pg_temp.check_period_rows();
    FOR p IN SELECT * FROM (VALUES (NULL::uuid,false,71),(d1,false,71),(d1,true,82),(d2,false,82),(NULL,true,89)) c(doc,inc,expected) LOOP
        SELECT out_sql,out_bindings INTO STRICT statement,binding FROM a_register_balance_relational_plan(
            bal,'2025-04-01',p.doc,p.inc,'{}',NULL);
        statement:=replace(statement,'$2',quote_literal(binding::text)||'::jsonb');
        compiled:=format('SELECT * FROM balance(NULL::bt_compare_stock, ROW(''2025-04-01'',%L,%L)::sys_register_boundary, TRUE::%I)',p.doc,p.inc,boundary_shape);
        SET LOCAL ROLE r1_runtime;
        FOREACH q IN ARRAY ARRAY[compiled,format('SELECT (record_value).* FROM (%s) b',statement)] LOOP
            EXECUTE format('SELECT quantity$ FROM (%s) b JOIN bt_compare_warehouse w ON w.ref$=b.warehouse$
                JOIN bt_compare_sku s ON s.ref$=b.sku$ WHERE w.code$=''NTH'' AND s.code$=''101''',q) INTO STRICT n;
            ASSERT n=p.expected,format('Recorder %s gave %s',p,n);
        END LOOP;
        RESET ROLE;
    END LOOP;
    PERFORM pg_temp.period_write(d1,'2025-04-01','STH',22);
    PERFORM pg_temp.check_period_rows();
    PERFORM pg_temp.period_write(d1,'2025-02-15 10:00','STH',33);
    PERFORM pg_temp.check_period_rows();
    PERFORM pg_temp.period_write(d2,'2025-03-31 23:59:59.999','NTH',-7);
    PERFORM pg_temp.check_period_rows();
    PERFORM pg_temp.period_write(d2,'2025-03-31 23:59:59.999','NTH',-7,false);
    PERFORM pg_temp.check_period_rows();
    BEGIN
        PERFORM pg_temp.period_write(d1,'2025-01-31','COLD',99);
        RAISE EXCEPTION USING ERRCODE='P1515', MESSAGE='rollback';
    EXCEPTION WHEN SQLSTATE 'P1515' THEN NULL;
    END;
    ASSERT EXISTS(SELECT FROM bt_compare_stock WHERE recorder$=d1 AND quantity$=33);
    PERFORM pg_temp.check_period_rows();
    -- COLD has no April opening for this SKU. Reversing the February
    -- receipt must leave an empty result even before a full rebuild.
    PERFORM pg_temp.period_write(d2,'2025-02-15 10:00','COLD',8);
    PERFORM pg_temp.check_period_rows();
    PERFORM pg_temp.period_write(d2,NULL,NULL,NULL);
    PERFORM pg_temp.check_period_rows(3);
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('SELECT count(*) FROM balance(NULL::bt_compare_stock,''2025-04-01''::sys_timestamp,TRUE::%I) b
        JOIN bt_compare_warehouse w ON w.ref$=b.warehouse$ JOIN bt_compare_sku s ON s.ref$=b.sku$
        WHERE w.code$=''COLD'' AND s.code$=''101''',ts_shape) INTO mismatch;
    ASSERT mismatch=0,'Cancelled receipt visible in the April opening';
    RESET ROLE;
    CALL a_recalculate_balance_periods(reg);
    PERFORM pg_temp.check_period_rows();
    PERFORM pg_temp.check_dist(absent);
    PERFORM pg_temp.period_write(d2,'2025-05-21','DIST',8);
    PERFORM pg_temp.period_write(d2,NULL,NULL,NULL);
    PERFORM pg_temp.check_dist('{NULL,NULL,NULL,0}');
    CALL a_recalculate_balance_periods(reg);
    PERFORM pg_temp.check_dist(absent);
    PERFORM pg_temp.period_write(d2,feb,'DIST',8);
    PERFORM pg_temp.check_dist('{8,8,8,8}');
    PERFORM pg_temp.period_write(d3,mar,'DIST',-8);
    PERFORM pg_temp.check_dist('{8,0,0,0}');
    PERFORM pg_temp.check_period_rows(3);

    -- Zero openings are invisible, but reversing a later expense can still
    -- produce a nonzero balance. Verify both paths as the runtime role.
    FOR p IN SELECT * FROM (VALUES
        (NULL::timestamp,NULL::numeric,false),('2025-04-01',NULL,false),
        ('2025-03-02',8,true),('2025-03-16',NULL,true)
    ) c(t,expected,tail) LOOP
        SELECT out_sql,out_bindings INTO STRICT statement,binding FROM a_register_balance_relational_plan(
            bal,p.t,NULL,false,'{}',NULL);
        statement:=replace(statement,'$2',quote_literal(binding::text)||'::jsonb');
        compiled:=format('SELECT * FROM balance(NULL::bt_compare_stock,%L::sys_timestamp,TRUE::%I)',p.t,ts_shape);
        SET LOCAL ROLE r1_runtime;
        FOREACH q IN ARRAY ARRAY[compiled,format('SELECT (record_value).* FROM (%s) b',statement)] LOOP
            EXECUTE format('SELECT count(*),max(quantity$) FROM (%s) b
                JOIN bt_compare_warehouse w ON w.ref$=b.warehouse$ JOIN bt_compare_sku s ON s.ref$=b.sku$
                WHERE w.code$=''DIST'' AND s.code$=''101''',q) INTO mismatch,n;
            ASSERT n IS NOT DISTINCT FROM p.expected AND mismatch=(p.expected IS NOT NULL)::int,p::text;
            EXECUTE 'EXPLAIN (ANALYZE,BUFFERS,TIMING OFF,FORMAT JSON) '||q INTO explain_plan;
            SELECT coalesce(sum((v->>'Actual Loops')::bigint),0) INTO reads FROM
                jsonb_path_query(explain_plan,'strict $.** ? (@."Relation Name" == "bt_compare_stock")') node(v);
            ASSERT reads=p.tail::int,format('Zero anchor %s, movement loops %s',p,reads);
        END LOOP;
        RESET ROLE;
    END LOOP;
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('SELECT count(*) FROM balance_and_turnovers(NULL::bt_compare_stock,
        timestamp ''2025-04-01''::sys_timestamp,timestamp ''2025-04-28''::sys_timestamp,TRUE::%I) b
        JOIN bt_compare_warehouse w ON w.ref$=b.warehouse$ JOIN bt_compare_sku s ON s.ref$=b.sku$
        WHERE w.code$=''DIST'' AND s.code$=''101''',turn_shape) INTO mismatch;
    ASSERT mismatch=0,'Empty opening appeared in balance and turnovers';
    RESET ROLE;
    -- A physical zero can include an expense the caller cannot see.
    CREATE POLICY period_receipts ON bt_compare_stock AS RESTRICTIVE FOR SELECT TO r1_runtime USING (is_debit$);
    SELECT out_sql,out_bindings INTO STRICT statement,binding FROM a_register_balance_relational_plan(
        bal,'2025-04-01',NULL,false,'{}',NULL);
    statement:=replace(statement,'$2',quote_literal(binding::text)||'::jsonb');
    SET LOCAL ROLE r1_runtime;
    FOREACH q IN ARRAY ARRAY[
        format('SELECT * FROM balance(NULL::bt_compare_stock,''2025-04-01''::sys_timestamp,TRUE::%I)',ts_shape),
        format('SELECT (record_value).* FROM (%s) b',statement)
    ] LOOP
        EXECUTE format('SELECT quantity$ FROM (%s) b
            JOIN bt_compare_warehouse w ON w.ref$=b.warehouse$ JOIN bt_compare_sku s ON s.ref$=b.sku$
            WHERE w.code$=''DIST'' AND s.code$=''101''',q) INTO STRICT n;
        ASSERT n=8,'A hidden expense changed the visible balance';
    END LOOP;
    RESET ROLE;
    DROP POLICY period_receipts ON bt_compare_stock;
    BEGIN
        PERFORM pg_temp.period_write(d3,NULL,NULL,NULL);
        PERFORM pg_temp.check_dist('{8,8,8,8}');
        RAISE EXCEPTION USING ERRCODE='P1515', MESSAGE='rollback cancellation';
    EXCEPTION WHEN SQLSTATE 'P1515' THEN NULL;
    END;
    PERFORM pg_temp.check_dist('{8,0,0,0}');
    PERFORM pg_temp.period_write(d3,mar,'DIST',-8);
    PERFORM pg_temp.check_dist('{8,0,0,0}');
    CALL a_recalculate_balance_periods(reg);
    PERFORM pg_temp.check_dist('{8,NULL,NULL,NULL}');
    PERFORM pg_temp.period_write(d3,mar,'DIST',-8);
    PERFORM pg_temp.check_dist('{8,NULL,NULL,NULL}');
    PERFORM pg_temp.period_write(d3,NULL,NULL,NULL);
    PERFORM pg_temp.check_dist('{8,8,8,8}');
    PERFORM pg_temp.period_write(d2,NULL,NULL,NULL);
    PERFORM pg_temp.check_dist(zeros);
    PERFORM pg_temp.period_write(d2,feb,'DIST',9);
    PERFORM pg_temp.check_dist('{9,9,9,9}');
    PERFORM pg_temp.period_write(d2,feb,'NTH',9);
    PERFORM pg_temp.check_dist(zeros);
    PERFORM pg_temp.period_write(d2,NULL,NULL,NULL);
    CALL a_recalculate_balance_periods(reg);
    PERFORM pg_temp.check_dist(absent);

    -- Presence of old and new sets matters even when both sum to zero.
    PERFORM pg_temp.period_write(d2,feb,'DIST',13,false);
    PERFORM pg_temp.check_dist(absent);
    PERFORM pg_temp.period_write(d2,NULL,NULL,NULL);
    PERFORM pg_temp.check_dist(absent);
    PERFORM pg_temp.period_write(d2,feb,'DIST',5,false);
    PERFORM pg_temp.check_dist(absent);
    PERFORM pg_temp.period_write(d2,feb,'DIST',0);
    PERFORM pg_temp.check_dist(absent);
    PERFORM pg_temp.period_write(d2,NULL,NULL,NULL);
    PERFORM pg_temp.check_dist(zeros);
    CALL a_recalculate_balance_periods(reg);
    PERFORM pg_temp.period_write(d2,feb,'DIST',0);
    PERFORM pg_temp.check_dist(zeros);
    PERFORM pg_temp.period_write(d2,NULL,NULL,NULL);
    CALL a_recalculate_balance_periods(reg);
    PERFORM pg_temp.period_write(d2,feb,'DIST',11,true,-11);
    PERFORM pg_temp.check_dist(zeros);
    CALL a_recalculate_balance_periods(reg);
    PERFORM pg_temp.period_write(d2,feb,'DIST',11,true,-11);
    PERFORM pg_temp.check_dist(absent);
    PERFORM pg_temp.period_write(d2,feb,'DIST',13,true,-13);
    PERFORM pg_temp.check_dist(absent);
    PERFORM pg_temp.period_write(d2,NULL,NULL,NULL);
    PERFORM pg_temp.check_dist(zeros);
    CALL a_recalculate_balance_periods(reg);
    PERFORM pg_temp.period_write(d2,feb,'DIST',11,true,-11);
    PERFORM pg_temp.check_dist(zeros);
    CALL a_recalculate_balance_periods(reg);
    PERFORM pg_temp.period_write(d2,feb+interval '1 second','DIST',11,true,-11,feb);
    PERFORM pg_temp.check_dist(zeros);
    CALL a_recalculate_balance_periods(reg);
    PERFORM pg_temp.period_write(d2,NULL,NULL,NULL);
    PERFORM pg_temp.check_dist(zeros);
    CALL a_recalculate_balance_periods(reg);
    PERFORM pg_temp.period_write(d2,feb,'DIST',11,true,-11,mar);
    PERFORM pg_temp.check_dist('{11,0,0,0}');
    CALL a_recalculate_balance_periods(reg);
    PERFORM pg_temp.check_dist('{11,NULL,NULL,NULL}');
    PERFORM pg_temp.period_write(d2,NULL,NULL,NULL);
    PERFORM pg_temp.check_dist(zeros);
    CALL a_recalculate_balance_periods(reg);
    PERFORM pg_temp.check_dist(absent);
    PERFORM pg_temp.check_period_rows();
    -- Plan before the change. Reuse the same statement after disabling the
    -- current period, then after removing all stored periods.
    SELECT out_sql,out_bindings INTO STRICT statement,binding FROM a_register_balance_relational_plan(
        bal,NULL,NULL,false,'{}',NULL);
    statement:=replace(statement,'$2',quote_literal(binding::text)||'::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE format($sql$
        PREPARE check_current AS
        WITH actual AS (SELECT (record_value).* FROM (%s) b), expected AS (
            SELECT warehouse$,sku$,sum(CASE WHEN is_debit$ THEN quantity$ ELSE -quantity$ END) AS n
              FROM bt_compare_stock WHERE active$ GROUP BY 1,2
        ), wanted AS (SELECT * FROM expected WHERE n<>0)
        SELECT count(*) FROM actual FULL JOIN wanted USING(warehouse$,sku$) WHERE quantity$ IS DISTINCT FROM n
    $sql$,statement);
    EXECUTE 'EXECUTE check_current' INTO mismatch;
    ASSERT mismatch=0;
    RESET ROLE;
    CALL a_set_register_balance_totals(reg,'2025-04-15',NULL,false);
    ASSERT NOT EXISTS(SELECT FROM bt_compare_stock$balance WHERE period$='3999-11-01');
    ASSERT (a_register_balance_period(reg_oid,bal_oid,NULL,NULL,false)).use_forward;
    ASSERT (a_register_balance_period(reg_oid,bal_oid,'2025-05-15',NULL,false)).anchor='2025-05-01';
    SET LOCAL ROLE r1_runtime;
    EXECUTE 'EXECUTE check_current' INTO mismatch;
    ASSERT mismatch=0,'Stale prepared current balance';
    RESET ROLE;
    CALL a_set_register_balance_totals(reg,NULL,NULL,false);
    ASSERT NOT EXISTS(SELECT FROM bt_compare_stock$balance);
    SET LOCAL ROLE r1_runtime;
    EXECUTE 'EXECUTE check_current' INTO mismatch;
    ASSERT mismatch=0,'Prepared current balance without stored totals';
    RESET ROLE;
    CALL a_set_register_balance_totals(reg,'2025-04-15',NULL,false);
    CALL a_set_register_balance_totals(reg,'2025-04-15',NULL,false,false);
    SET LOCAL ROLE r1_runtime;
    FOREACH q IN ARRAY ARRAY['EXECUTE check_current',
        format('SELECT * FROM balance(NULL::bt_compare_stock,''2025-04-01''::sys_timestamp,TRUE::%I)',ts_shape)
    ] LOOP
        BEGIN
            EXECUTE q;
            RAISE EXCEPTION 'Disabled totals accepted';
        EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Use of totals disabled' THEN RAISE; END IF;
        END;
    END LOOP;
    DEALLOCATE check_current;
    RESET ROLE;
    PERFORM pg_temp.period_write(d1,NULL,NULL,NULL);
    ASSERT (SELECT changed_from='2025-02-01' FROM a_register_balance_options WHERE type_id=reg);
    CALL a_set_register_balance_totals(reg,'2025-04-15');
    PERFORM pg_temp.check_period_rows();
    CALL a_set_register_balance_totals(reg,'2025-04-15','2025-03-15');
    ASSERT NOT EXISTS(SELECT FROM bt_compare_stock$balance WHERE period$ < '2025-03-01');
    CALL a_set_register_balance_totals(reg,'2025-04-15');
    PERFORM pg_temp.check_period_rows();
    CALL a_set_register_balance_totals(reg,'2025-03-01','2025-03-15');
    ASSERT (a_register_balance_period(reg_oid,bal_oid,'2025-02-01',NULL,false)).anchor IS NULL;
    ASSERT (a_register_balance_period(reg_oid,bal_oid,'2025-02-15',NULL,false)).anchor='2025-03-01';
    ASSERT NOT EXISTS(SELECT FROM bt_compare_stock$balance WHERE period$ IN ('2025-02-01','2025-05-01'));
    CALL a_set_register_balance_totals(reg,'2025-04-15');
    CALL a_recalculate_balance_periods(reg);
    PERFORM pg_temp.check_period_rows();
    -- The earliest inactive movement can extend the calendar, but cannot
    -- contribute to an opening or to the current balance.
    PERFORM pg_temp.period_write(d1,'1900-01-15 10:00','DIST',11,false);
    CALL a_recalculate_balance_periods(reg);
    ASSERT NOT EXISTS (SELECT FROM bt_compare_stock$balance WHERE period$<'2025-01-01');
    PERFORM pg_temp.check_period_rows();
    PERFORM pg_temp.period_write(d1,NULL,NULL,NULL);
    RAISE NOTICE 'Periodic balances PASS: 14 boundaries x 2 paths, physical zeros, openings, closings, positions, posting, rollback, settings and recalculation';
END $periods$;
