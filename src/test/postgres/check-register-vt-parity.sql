-- Run from the checkout root on p1 (or the published recorder-register fixture).
\set ON_ERROR_STOP on
BEGIN;
\if :{?test_schema}
SET LOCAL search_path=:"test_schema",pg_temp;
\else
SET LOCAL search_path=dev_p1,pg_temp;
\endif
SET LOCAL plpgsql.check_asserts=on;
SELECT current_schema() AS test_schema,jsonb_agg(jsonb_build_object('id',t.id,'name',t.type_name,'kind',t.typ,
    'periodicity',t.register_periodicity,'attributes',(SELECT jsonb_agg(jsonb_build_object('name',field_name,'kind',field_typ,
    'typeId',field_type_id,'typeName',field_type_name) ORDER BY attnum) FROM a_type_field_map WHERE owner_id=t.id)))::text AS descriptors
FROM a_type_map t WHERE t.type_name IN ('rrw_stock','rrw_turnover','rrw_turnover$turnover','rrw_daily') AND t.t_typ='t'
\gset
\setenv TYPESER_VT_TEST_TYPES :descriptors
\setenv TYPESER_VT_SCHEMA :test_schema
\set generated `node src/test/runtime/query/check-register-vt-compiler.mjs --sql`
:generated
;
CREATE TEMP TABLE vt_input(doc int,rn int,p timestamp,w text,n int,debit boolean);
INSERT INTO vt_input VALUES
    (0,1,'2026-01-05 10:00','VT210-A',10,true),(0,2,'2026-01-05 10:00','VT210-B',5,true),(0,3,'2026-01-05 10:00','VT210-ZERO',4,true),
    (1,1,'2026-01-15 12:00','VT210-A',6,true),(1,2,'2026-01-15 12:00','VT210-A',6,false),(1,3,'2026-01-15 12:00','VT210-ZERO',4,false),
    (2,1,'2026-01-15 12:00','VT210-A',3,false),(3,1,'2026-03-22 14:30:15','VT210-A',8,true),(4,1,'2026-07-02 09:00','VT210-A',2,false),
    (5,1,'2026-04-01 10:00','VT210-M',1,true),(5,2,'2026-04-02 10:00','VT210-M',1,true),
    (6,1,'2025-12-31 09:00','REV03',2,true),(7,1,'2026-01-01 12:00','REV03',4,true),
    (9,1,'2026-03-31 14:00','REV03',5,true),(8,1,'2026-04-02 09:00','REV03',3,false),
    (10,1,'2026-03-20','REV03-ten',1,true),(11,1,'2026-03-21','REV03-ten',2,true),
    (12,1,'2026-01-14','alias-A',3,true),(13,1,'2026-02-14','alias-A',5,true);
CREATE FUNCTION pg_temp.vt_doc(i integer) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT ('00000000-0000-4000-8000-'||lpad(i::text,8,'0')||right(id,4))::uuid FROM a_type_map WHERE type_name='rrw_document' AND t_typ='t'
$$;
DO $data$
DECLARE ctx a_ctx; r a_result; doc_no int; s rrw_stock[]; t rrw_turnover[]; daily rrw_daily[]; reply jsonb;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    ctx.site:=a_runtime_site_ref(1::smallint); ctx.real_user_ref:=ctx.current_user_ref; CALL a_set_user_context(ctx);
    FOR doc_no IN SELECT DISTINCT doc FROM vt_input ORDER BY doc LOOP
        INSERT INTO rrw_document("ref$","code$","date$","version$","is_deleted$")
            VALUES (pg_temp.vt_doc(doc_no), 80000 + doc_no, timestamp '2026-01-01', 1, false)
            ON CONFLICT ("ref$") DO NOTHING;
        SELECT array_agg(jsonb_populate_record(NULL::rrw_stock,jsonb_build_object('period$',p,'recorder$',pg_temp.vt_doc(doc),
            'rn$',rn,'active$',true,'is_debit$',debit,'warehouse$',w,'quantity$',vt_input.n)) ORDER BY rn),
            array_agg(jsonb_populate_record(NULL::rrw_turnover,jsonb_build_object('period$',p,'recorder$',pg_temp.vt_doc(doc),
            'rn$',rn,'active$',true,'warehouse$',w,'quantity$',vt_input.n)) ORDER BY rn)
            INTO s,t FROM vt_input WHERE doc=doc_no;
        CALL a_call_save_register_set(ctx,r,pg_temp.vt_doc(doc_no),s,'replace');
        ASSERT NOT coalesce(r.failed,false),r.msg::text;
        CALL a_call_save_register_set(ctx,r,pg_temp.vt_doc(doc_no),t,'replace');
        ASSERT NOT coalesce(r.failed,false),r.msg::text;
    END LOOP;
    daily:=ARRAY[jsonb_populate_record(NULL::rrw_daily,'{"period$":"2026-01-01","rn$":1,"active$":true,"warehouse$":"VT210-A","quantity$":1}')];
    daily[1].recorder$:=pg_temp.vt_doc(0);
    CALL a_call_save_register_set(ctx,r,pg_temp.vt_doc(0),daily,'replace');
    ASSERT NOT coalesce(r.failed,false),r.msg::text;
END $data$;
CREATE FUNCTION pg_temp.bind(b timestamp DEFAULT NULL,e timestamp DEFAULT NULL,bi boolean DEFAULT true,ei boolean DEFAULT true,
    bd uuid DEFAULT NULL,ed uuid DEFAULT NULL,items text[] DEFAULT ARRAY['VT210-A','VT210-B']) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('vt.bindings',jsonb_build_object(
        'b',CASE WHEN b IS NOT NULL THEN ROW(b,bd,bi)::sys_register_boundary::text END,
        'e',CASE WHEN e IS NOT NULL THEN ROW(e,ed,ei)::sys_register_boundary::text END,
        'list',items::text,'x','VT210-A','y','VT210-B')::text,true);
END $$;
SELECT pg_temp.vt_doc(1)::text AS d1,pg_temp.vt_doc(2)::text AS d2 \gset
SELECT set_config('vt.d1',:'d1',true),set_config('vt.d2',:'d2',true);
SET LOCAL ROLE r1_runtime;
DO $parity$
DECLARE b timestamp:='2026-01-15 12:00'; e timestamp:='2026-03-22 14:30:15'; p text; v text; first_p timestamp; last_p timestamp;
    begin_doc uuid:=current_setting('vt.d1')::uuid; next_doc uuid:=current_setting('vt.d2')::uuid; count_rows integer;
BEGIN
    ASSERT (SELECT array_agg(quantity_turnover$)::int[]=ARRAY[8] FROM vt_order_alias WHERE MonthPeriod='alias-A');
    ASSERT (SELECT array_agg(quantity_turnover$)::int[]=ARRAY[8] FROM vt_order_ordinal WHERE MonthPeriod='alias-A');
    ASSERT (SELECT array_agg(quantity_turnover$)::int[]=ARRAY[8] FROM vt_order_parenthesized WHERE MonthPeriod='alias-A');
    ASSERT (SELECT array_agg(quantity_turnover$)::int[]=ARRAY[8] FROM vt_order_wrapped WHERE MonthPeriod='alias-A');
    ASSERT (SELECT array_agg(quantity_turnover$)::int[]=ARRAY[8,8] FROM vt_union_alias WHERE MonthPeriod='alias-A')
       AND (SELECT array_agg(quantity_turnover$)::int[]=ARRAY[8,8] FROM vt_nested_union WHERE MonthPeriod='alias-A')
       AND (SELECT array_agg(quantity_turnover$)::int[]=ARRAY[8,8] FROM vt_union_ordinal WHERE MonthPeriod='alias-A');
    ASSERT (SELECT count(*)=3 AND count(DISTINCT fields)=1 AND min(cardinality(fields))=16
            FROM (SELECT array_agg(attname ORDER BY attnum) AS fields FROM pg_attribute WHERE attnum>0 AND NOT attisdropped
                  AND attrelid IN ('vt_star'::regclass,'vt_all_star'::regclass,'vt_all_qualified'::regclass)
                  GROUP BY attrelid) layouts), 'Star projections must publish all 16 columns in the same order';
    ASSERT (SELECT array_agg(quantity_turnover$ ORDER BY quantity_turnover$)::int[]=ARRAY[3,5] FROM vt_star WHERE warehouse$='alias-A')
       AND (SELECT jsonb_agg(to_jsonb(s) ORDER BY quantity_turnover$) FROM vt_star s WHERE warehouse$='alias-A') =
           (SELECT jsonb_agg(to_jsonb(s) ORDER BY quantity_turnover$) FROM vt_all_star s WHERE warehouse$='alias-A')
       AND (SELECT jsonb_agg(to_jsonb(s) ORDER BY quantity_turnover$) FROM vt_star s WHERE warehouse$='alias-A') =
           (SELECT jsonb_agg(to_jsonb(s) ORDER BY quantity_turnover$) FROM vt_all_qualified s WHERE warehouse$='alias-A'),
       'Star projections must return the same records with the same columns';
    ASSERT (SELECT array_agg(quantity_turnover$)::int[]=ARRAY[8] FROM vt_order_recorder WHERE Recorder='alias-A');
    ASSERT (SELECT array_agg(quantity_turnover$ ORDER BY quantity_turnover$)::int[]=ARRAY[3,5] FROM vt_order_month WHERE MonthPeriod='alias-A');
    ASSERT EXISTS (SELECT FROM vt_w1r05_sub_plain WHERE month_period$=timestamp '2026-04-01')
       AND NOT EXISTS (SELECT month_period$ FROM vt_w1r05_sub_plain EXCEPT ALL SELECT monthperiod FROM vt_w1r05_sub_alias)
       AND NOT EXISTS (SELECT monthperiod FROM vt_w1r05_sub_alias EXCEPT ALL SELECT month_period$ FROM vt_w1r05_sub_plain),
       'W1R-05 subquery MonthPeriod must match explicit AS MonthPeriod';
    ASSERT (SELECT bool_and(monthperiod='other') AND count(*)>0 FROM vt_w1r05_other_col),
       'W1R-05 ordinary MonthPeriod from another source must preserve its value';
    ASSERT EXISTS (SELECT FROM vt_w1r06_corr_unqual WHERE warehouse$='alias-A')
       AND NOT EXISTS (TABLE vt_w1r06_corr_unqual EXCEPT ALL TABLE vt_w1r06_corr_qual)
       AND NOT EXISTS (TABLE vt_w1r06_corr_qual EXCEPT ALL TABLE vt_w1r06_corr_unqual),
       'W1R-06 correlated unqualified MonthPeriod must match qualified r.MonthPeriod';
    ASSERT NOT EXISTS (TABLE vt_w1r06_corr_shadow),
       'W1R-06 locally shadowed NULL AS MonthPeriod must check local value and yield zero rows';
    ASSERT EXISTS (SELECT FROM vt_w1r07_partial_alias WHERE month_period$=timestamp '2026-04-01')
       AND NOT EXISTS (SELECT month_period$ FROM vt_w1r07_partial_alias EXCEPT ALL SELECT monthperiod FROM vt_w1r07_full_alias)
       AND NOT EXISTS (SELECT monthperiod FROM vt_w1r07_full_alias EXCEPT ALL SELECT month_period$ FROM vt_w1r07_partial_alias),
       'W1R-07 partial column alias list AS d(wh) must preserve remaining calendar column';
    ASSERT NOT EXISTS (TABLE vt_w1r07_partial_shadow),
       'W1R-07 partial alias list AS s(k) must preserve second column NULL AS MonthPeriod';
    ASSERT EXISTS (SELECT FROM vt_w1r08_scalar_plain WHERE month_period$=timestamp '2026-04-01')
       AND NOT EXISTS (SELECT month_period$ FROM vt_w1r08_scalar_plain EXCEPT ALL SELECT monthperiod FROM vt_w1r08_scalar_alias)
       AND NOT EXISTS (SELECT monthperiod FROM vt_w1r08_scalar_alias EXCEPT ALL SELECT month_period$ FROM vt_w1r08_scalar_plain),
       'W1R-08 scalar subquery (SELECT r.MonthPeriod) must propagate column name';
    ASSERT NOT EXISTS (TABLE vt_w1r08_scalar_shadow),
       'W1R-08 scalar subquery (SELECT NULL AS MonthPeriod) must shadow outer Auto period';
    ASSERT EXISTS (SELECT FROM vt_w1r09_fixed_month_unqual WHERE warehouse$='alias-A')
       AND NOT EXISTS (TABLE vt_w1r09_fixed_month_unqual EXCEPT ALL TABLE vt_w1r09_fixed_month_qual)
       AND NOT EXISTS (TABLE vt_w1r09_fixed_month_qual EXCEPT ALL TABLE vt_w1r09_fixed_month_unqual),
       'W1R-09 fixed-period Turnovers(,,Month) must not shadow outer Auto MonthPeriod';
    ASSERT EXISTS (SELECT FROM vt_w1r09_inner_auto_prio WHERE warehouse$='alias-A'),
       'W1R-09 inner Auto Turnovers(,,Auto) must take priority over outer Auto for MonthPeriod';
    PERFORM pg_temp.bind(b,b,true,true,begin_doc,begin_doc);
    ASSERT (SELECT ROW(quantity_receipt$,quantity_expense$,quantity_turnover$)=ROW(6,6,0) FROM vt_stock_none WHERE warehouse$='VT210-A'),'T1 zero net';
    PERFORM pg_temp.bind(b,e);
    FOREACH v IN ARRAY ARRAY['stock','sales'] LOOP
        FOREACH p IN ARRAY ARRAY['second','minute','hour','day','week','ten_days','month','quarter','half_year','year'] LOOP
            EXECUTE format('SELECT min(period$),max(period$) FROM vt_%I WHERE warehouse$=''VT210-A''',v||'_'||p) INTO first_p,last_p;
            ASSERT first_p=b, 'T2 start boundary '||v||p;
            IF p='week' THEN ASSERT last_p=timestamp '2026-03-16','ISO week'; END IF;
            IF p='ten_days' THEN ASSERT last_p=timestamp '2026-03-21','March decade'; END IF;
            IF p='month' THEN ASSERT last_p=timestamp '2026-03-01','T2 March'; END IF;
        END LOOP;
    END LOOP;
    ASSERT (SELECT count(*)=3 FROM vt_stock_recorder WHERE warehouse$='VT210-A'),'T3 recorder';
    ASSERT (SELECT count(*)=2 FROM vt_auto_month WHERE warehouse$='VT210-A') AND
        (SELECT count(*)=3 FROM vt_auto_doc WHERE warehouse$='VT210-A') AND
        (SELECT count(*)=1 FROM vt_auto_none WHERE warehouse$='VT210-A') AND
        (SELECT count(*)=4 FROM vt_auto_line WHERE warehouse$='VT210-A') AND
        (SELECT count(*)=4 FROM vt_stock_auto WHERE warehouse$='VT210-A'),'T4 Auto';
    ASSERT (SELECT ROW(quantity_opening_balance$,quantity_receipt$,quantity_expense$,quantity_turnover$,quantity_closing_balance$)=ROW(10,14,9,5,15)
        FROM vt_bt_none_records WHERE warehouse$='VT210-A'),'B1 included dates';
    ASSERT (SELECT quantity_opening_balance$=5 AND quantity_closing_balance$=5 FROM vt_bt_none_records WHERE warehouse$='VT210-B');
    ASSERT (SELECT quantity_closing_balance$=0 FROM vt_bt_none_records WHERE warehouse$='VT210-ZERO');
    ASSERT NOT EXISTS (TABLE vt_bt_none_records EXCEPT ALL TABLE vt_bt_none_bounds),'B5c flat boundaries';
    PERFORM pg_temp.bind(b,e,false,false);
    ASSERT (SELECT quantity_opening_balance$=7 AND quantity_turnover$=0 FROM vt_bt_none_records WHERE warehouse$='VT210-A')
        AND NOT EXISTS (SELECT FROM vt_bt_none_records WHERE warehouse$='VT210-ZERO'),'B2 excluding';
    PERFORM pg_temp.bind(b,e,true,true,next_doc);
    ASSERT (SELECT ROW(quantity_opening_balance$,quantity_receipt$,quantity_expense$,quantity_closing_balance$)=ROW(10,8,3,15)
        FROM vt_bt_none_records WHERE warehouse$='VT210-A'),'B3 document position';
    PERFORM pg_temp.bind(b,e,false,true,next_doc);
    ASSERT (SELECT quantity_opening_balance$=7 AND quantity_turnover$=8 FROM vt_bt_none_records WHERE warehouse$='VT210-A'),'B4 excluding position';
    PERFORM pg_temp.bind(b,e);
    ASSERT NOT EXISTS(SELECT FROM vt_bt_month_records WHERE warehouse$='VT210-B') AND
        (SELECT count(*)=2 AND min(period$)=b AND max(period$)='2026-03-01' FROM vt_bt_month_bounds WHERE warehouse$='VT210-B'),'B5a/b boundaries only';
    ASSERT (SELECT array_agg(quantity_closing_balance$ ORDER BY period$,recorder$)::integer[]=ARRAY[10,7,15] FROM vt_bt_recorder_records WHERE warehouse$='VT210-A');
    ASSERT (SELECT count(*)=1 AND max(quantity_closing_balance$)=10 FROM vt_bt_recorder_bounds WHERE warehouse$='VT210-A' AND recorder$ IS NULL AND period$=b),'B6 recorder boundary';
    PERFORM pg_temp.bind(b,timestamp '2026-01-17');
    ASSERT (SELECT count(*)=2 FROM vt_bt_day_bounds WHERE warehouse$='VT210-B') AND
        NOT EXISTS(SELECT FROM vt_bt_day_bounds WHERE period$='2026-01-16' OR period$='2026-01-17' AND warehouse$='VT210-ZERO'),'B5d no fill';
    PERFORM pg_temp.bind(e,b);
    ASSERT NOT EXISTS(TABLE vt_bt_none_records) AND NOT EXISTS(TABLE vt_bt_recorder_bounds)
        AND NOT EXISTS(TABLE vt_bt_month_bounds),'Reversed dates have no balance rows';
    PERFORM pg_temp.bind(b,b,false,true);
    ASSERT NOT EXISTS(TABLE vt_bt_recorder_bounds),'Equal endpoints excluding the timestamp have no rows';
    PERFORM pg_temp.bind(b,b,true,true);
    ASSERT EXISTS(TABLE vt_bt_recorder_bounds),'Inclusive equal timestamps retain their balance';
    PERFORM pg_temp.bind();
    ASSERT NOT EXISTS(TABLE vt_bt_recorder_bounds EXCEPT ALL TABLE vt_bt_recorder_records) AND
        NOT EXISTS(TABLE vt_bt_recorder_records EXCEPT ALL TABLE vt_bt_recorder_bounds),'B7 unbounded';
    ASSERT (SELECT count(*)=2 FROM vt_stock_recorder WHERE warehouse$='VT210-M') AND
        (SELECT count(*)=1 FROM vt_auto_doc WHERE warehouse$='VT210-M'),'T5 one recorder, two instants';
    ASSERT (SELECT max(period$)='2026-07-01' FROM vt_stock_half_year WHERE warehouse$='VT210-A');
    ASSERT (SELECT count(*)=2 FROM vt_filter_in) AND (SELECT count(*)=2 FROM vt_filter_scalar) AND
        (SELECT count(*)=2 FROM vt_filter_literal) AND (SELECT count(*)=1 FROM vt_filter_sub),'C1/C4 membership';
    PERFORM pg_temp.bind(b,e,true,true,NULL,NULL,'{}');
    ASSERT NOT EXISTS(TABLE vt_filter_in) AND NOT EXISTS(TABLE vt_filter_sub) AND
        (SELECT count(*)=3 FROM vt_filter_not WHERE warehouse$ LIKE 'VT210-%') AND
        (SELECT count(*)=3 FROM vt_filter_prefix_not WHERE warehouse$ LIKE 'VT210-%'),'C2/C3 empty list';
    ASSERT (SELECT array_agg(warehouse$ ORDER BY warehouse$)::text[]=ARRAY['VT210-A'] FROM vt_filter_or_branch),
        'OR independent true branch survives empty IN';
    PERFORM pg_temp.bind(b,e,true,true,NULL,NULL,ARRAY['VT210-B']);
    ASSERT (SELECT array_agg(warehouse$ ORDER BY warehouse$)::text[]=ARRAY['VT210-B'] FROM vt_filter_in),
        'Single-element IN list';
    ASSERT (SELECT array_agg(warehouse$ ORDER BY warehouse$)::text[]=ARRAY['VT210-A','VT210-B'] FROM vt_filter_or_branch),
        'OR combines non-empty IN and scalar predicate';
    PERFORM pg_temp.bind(b,e,true,true,NULL,NULL,NULL);
    ASSERT NOT EXISTS(TABLE vt_filter_in) AND NOT EXISTS(TABLE vt_filter_not) AND
        NOT EXISTS(TABLE vt_filter_prefix_not) AND
        (SELECT array_agg(warehouse$ ORDER BY warehouse$)::text[]=ARRAY['VT210-A'] FROM vt_filter_or_branch),
        'NULL list parameter preserves SQL unknown semantics';
    PERFORM pg_temp.bind(b,e);
    ASSERT (SELECT array_agg(ARRAY[quantity_opening_balance$::int, quantity_receipt$::int, quantity_expense$::int, quantity_closing_balance$::int]
            ORDER BY second_period$, recorder$, rn$)
            FROM vt_bt_auto_line_records WHERE warehouse$='VT210-A')
        = ARRAY[ARRAY[10,6,0,16], ARRAY[16,0,6,10], ARRAY[10,0,3,7], ARRAY[7,8,0,15]],
        'Running balance follows strict Period -> Recorder -> LineNumber order';
    ASSERT (SELECT count(*)=5 AND bool_and(CASE WHEN recorder$ IS NULL THEN quantity_opening_balance$=10 AND quantity_closing_balance$=10 ELSE true END)
            FROM vt_bt_auto_line_bounds WHERE warehouse$='VT210-A'),
        'Auto LineNumber with boundaries prepends NULL recorder/line opening row without duplicating end movement';
    PERFORM pg_temp.bind(b,b);
    ASSERT (SELECT count(*)=1 AND min(quantity_opening_balance$)=10 AND min(quantity_receipt$)=6 AND min(quantity_expense$)=9 AND min(quantity_closing_balance$)=7
            FROM vt_bt_month_bounds WHERE warehouse$='VT210-A'),
        'Coincident begin=end boundary merges with movements in the same bucket without duplicate rows';
    PERFORM pg_temp.bind(b,timestamp '2026-01-20');
    ASSERT (SELECT count(*)=1 AND min(quantity_opening_balance$)=5 AND min(quantity_closing_balance$)=5
            FROM vt_bt_month_bounds WHERE warehouse$='VT210-B'),
        'Same-month begin and end without movements emit one boundary row';
END $parity$;
DO $week$
BEGIN
    PERFORM pg_temp.bind();
    ASSERT (SELECT array_agg(quantity_turnover$ ORDER BY week_period$)::int[]=ARRAY[6,2]
        FROM vt_stock_auto_week WHERE warehouse$='REV03'), 'Week alone keeps both weeks whole';
    ASSERT (SELECT array_agg(quantity_turnover$ ORDER BY week_period$,year_period$)::int[]=ARRAY[2,4,2]
        FROM vt_stock_auto_week_year WHERE warehouse$='REV03'), 'Week + year splits January 1 only';
    ASSERT (SELECT array_agg(quantity_turnover$ ORDER BY week_period$,half_year_period$)::int[]=ARRAY[2,4,2]
        FROM vt_stock_auto_week_half_year WHERE warehouse$='REV03'), 'Week + half year';
    ASSERT (SELECT array_agg(quantity_turnover$ ORDER BY ten_days_period$)::int[]=ARRAY[1,2]
        AND array_agg(ten_days_period$::date ORDER BY ten_days_period$)=ARRAY[date '2026-03-11',date '2026-03-21']
        FROM vt_stock_auto_week_ten_days WHERE warehouse$='REV03-ten'), 'Week + ten days splits March 20/21';
    ASSERT (SELECT array_agg(quantity_turnover$ ORDER BY week_period$,month_period$)::int[]=ARRAY[2,4,5,-3]
        AND array_agg(week_period$::date ORDER BY week_period$,month_period$)=
            ARRAY[date '2025-12-29', date '2025-12-29', date '2026-03-30', date '2026-03-30']
        AND array_agg(month_period$::date ORDER BY week_period$,month_period$)=
            ARRAY[date '2025-12-01', date '2026-01-01', date '2026-03-01', date '2026-04-01']
        AND bool_and(quarter_period$=date_trunc('quarter',month_period$) AND year_period$=date_trunc('year',month_period$))
        AND array_agg(half_year_period$::date ORDER BY week_period$,month_period$)=
            ARRAY[date '2025-07-01',date '2026-01-01',date '2026-01-01',date '2026-01-01']
        FROM vt_stock_auto_week_month WHERE warehouse$='REV03'), 'Week, month, quarter and year use the movement date';
    ASSERT (SELECT array_agg(quantity$ ORDER BY week_period$,month_period$)::int[]=ARRAY[2,4,5,3]
        FROM vt_sales_auto_week_month WHERE warehouse$='REV03'), 'Turnover register preserves both parts of the week';
    ASSERT NOT EXISTS(WITH actual AS (
        SELECT week_period$,month_period$,quarter_period$,half_year_period$,year_period$,quantity_opening_balance$,quantity_closing_balance$
        FROM vt_bt_auto_week_month WHERE warehouse$='REV03')
        (TABLE actual EXCEPT ALL TABLE vt_expected_week_balances) UNION ALL (TABLE vt_expected_week_balances EXCEPT ALL TABLE actual)),
        'Running balances and all five calendar columns agree with the movement dates';
    ASSERT (SELECT array_agg(quantity_closing_balance$ ORDER BY week_period$,quarter_period$,recorder$)::int[]=ARRAY[2,6,11,8]
        FROM vt_bt_auto_week_quarter_recorder WHERE warehouse$='REV03'), 'Calendar precedes recorder in the balance window';
    PERFORM pg_temp.bind('2026-03-31 12:00','2026-04-01 23:00');
    ASSERT (SELECT array_agg(month_period$ ORDER BY month_period$)::timestamp[]=
            ARRAY[timestamp '2026-03-31 12:00',timestamp '2026-04-01']
        AND array_agg(quantity_opening_balance$ ORDER BY month_period$)::int[]=ARRAY[6,11]
        AND array_agg(quantity_closing_balance$ ORDER BY month_period$)::int[]=ARRAY[11,11]
        FROM vt_bounds_auto_week_month WHERE warehouse$='REV03'), 'Closing point in April even with a March movement in the same week';
END $week$;
RESET ROLE;
-- Visible field ordinals deliberately differ from physical attnums. The month
-- must set the Auto grain when it occurs only in a filter, sort or group.
DO $hidden$
DECLARE
    view_ref uuid:='00000000-0000-0000-0000-00017bb1ffec';
    ctx a_ctx; res a_result; reply jsonb; req jsonb; month_item jsonb; warehouse_item jsonb; ordering jsonb;
    settings_field record; settings jsonb; mode text; columns_ jsonb; levels_ jsonb; groups_ jsonb; group_ jsonb;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(1::smallint); CALL a_set_user_context(ctx);
    warehouse_item:=jsonb_build_object('1',jsonb_build_object(
        '1','00000000-0000-0000-0000-00000013'||a_www_type_suffix_from_code(-1186),'4',true,
        '8','{"1":[1]}'::jsonb,'9','{"1":[3,"alias-A"]}'::jsonb));
    month_item:=jsonb_set(jsonb_set(warehouse_item,'{1,8,1}','[3]'),'{1,9,1}','[4,"2026-01-01T00:00:00.000Z"]');
    ordering:=jsonb_build_object('5',jsonb_build_array(jsonb_build_object('1',jsonb_build_object(
        '1','00000000-0000-0000-0000-00000001'||a_www_type_suffix_from_code(-1188),'2',true,'4','{"1":[3]}'::jsonb))));
    SELECT field_typ,field_type_id INTO STRICT settings_field FROM a_type_field_map WHERE owner_id='1ffec' AND field_id='19';
    FOREACH mode IN ARRAY ARRAY['user_filter','fixed_filter','user_order','fixed_order'] LOOP
        req:=jsonb_build_object('1',view_ref,'2','[[1],[2]]'::jsonb,'3',jsonb_build_object('5',jsonb_build_array(warehouse_item)),
            '4','{}'::jsonb,'5','{}'::jsonb,'8','[["periodicity",{"kind":"periodicity","value":"00000000-0000-0000-0000-0000000cfac8"}]]'::jsonb);
        settings:='{}';
        IF mode='user_order' THEN
            UPDATE a_dynamic_view_map m SET key_fields=ARRAY['warehouse$','period$'] WHERE m.view_ref=(req->>'1')::uuid;
        END IF;
        CASE mode WHEN 'user_filter' THEN req:=jsonb_set(req,'{3,5,1}',month_item);
            WHEN 'fixed_filter' THEN settings:=jsonb_build_object('5',jsonb_build_object('5',jsonb_build_array(month_item)));
            WHEN 'user_order' THEN req:=jsonb_set(req,'{4}',ordering);
            WHEN 'fixed_order' THEN settings:=jsonb_build_object('6',ordering);
        END CASE;
        EXECUTE format('UPDATE md_dynamic_view SET fixed_settings$=%s WHERE ref$=$1',
            a_conf_json_value_sql('field',settings_field.field_type_id,settings_field.field_typ,settings)) USING view_ref;
        res.failed:=false;
        CALL a_call_www_view_query(ctx,res,req,reply);
        ASSERT NOT res.failed,format('%s: %s',mode,res.msg);
        IF mode LIKE '%filter' THEN
            ASSERT jsonb_array_length(reply->'1')=1 AND reply#>'{1,0,3}'='3'::jsonb,format('%s: %s',mode,reply);
        ELSE
            ASSERT jsonb_array_length(reply->'1')=2 AND reply#>'{1,0,3}'='3'::jsonb AND reply#>'{1,1,3}'='5'::jsonb,
                format('%s: %s',mode,reply);
        END IF;
    END LOOP;
    EXECUTE format('UPDATE md_dynamic_view SET fixed_settings$=%s WHERE ref$=$1',
        a_conf_json_value_sql('field',settings_field.field_type_id,settings_field.field_typ,'{}')) USING view_ref;
    req:=req || '{"6":{"1":"00000000-0000-0000-0000-00000001fa6a","4":100},"7":{"1":2,"2":[[3]],"3":[]}}'::jsonb;
    FOR columns_ IN SELECT value FROM jsonb_array_elements('[[[1],[2]],[[1],[2],[3]]]'::jsonb) LOOP
        req:=jsonb_set(req,'{2}',columns_);
        FOR levels_ IN SELECT value FROM jsonb_array_elements('[[[3]],[[1],[3]]]'::jsonb) LOOP
            req:=jsonb_set(req,'{7,2}',levels_);
            CALL a_call_www_view_query(ctx,res,req,reply);
            ASSERT NOT res.failed, res.msg::text;
            IF jsonb_array_length(levels_)=2 THEN
                ASSERT jsonb_array_length(reply#>'{4,3}')=1 AND reply#>>'{4,3,0,1,0,2}'='ALIAS-A'
                    AND reply#>>'{4,3,0,4}'='alias-A', reply::text;
                CALL a_call_www_view_query(ctx,res,jsonb_set(req,'{7,3}',reply#>'{4,3,0,1}'),reply);
                ASSERT NOT res.failed, res.msg::text;
            END IF;
            groups_:=reply#>'{4,3}';
            ASSERT (SELECT array_agg(g#>>'{1,-1,2}' ORDER BY g#>>'{1,-1,2}') FROM jsonb_array_elements(groups_) g)
                = ARRAY['2026-01-01T00:00:00','2026-02-01T00:00:00'], format('Month group keys: %s',groups_);
            FOR group_ IN SELECT value FROM jsonb_array_elements(groups_) LOOP
                CALL a_call_www_view_query(ctx,res,jsonb_set(req,'{7,3}',group_->1),reply);
                ASSERT NOT res.failed AND jsonb_array_length(reply#>'{4,3}')=1 AND (reply#>>'{4,3,0,3,1}')::int =
                    (CASE group_#>>'{1,-1,2}' WHEN '2026-01-01T00:00:00' THEN 3 ELSE 5 END),format('Month detail: %s',reply);
            END LOOP;
        END LOOP;
    END LOOP;
END $hidden$;
\echo PASS hidden and visible month at both grouping levels, January turnover 3 and February turnover 5
-- Publication has synchronized the example form's typed descriptors before either list request.
DO $publication$
DECLARE ctx a_ctx; res a_result; answer jsonb; req jsonb; t record; invalid boolean; union_id text; foreign_ref uuid;
    list_view uuid; intervals uuid; num text; bool_id text; uuid_id text; source_filter jsonb; selected_month integer; selected_week integer; selected_year integer;
BEGIN
    SELECT id INTO STRICT num FROM a_type_map WHERE type_name='sys_integer' AND t_typ='d';
    SELECT id INTO STRICT bool_id FROM a_type_map WHERE type_name='sys_bool' AND t_typ='d';
    SELECT id INTO STRICT uuid_id FROM a_type_map WHERE type_name='sys_uuid' AND t_typ='d';
    ASSERT a_view_parameter_value(num,'{"kind":"list","value":[[2,17],[2,-3]]}',true)='{17,-3}';
    ASSERT a_view_parameter_value(bool_id,'{"kind":"list","value":[[1,1],[1,0]]}',true)='{t,f}';
    ASSERT a_view_parameter_value(uuid_id,'{"kind":"list","value":[]}',true)='{}';
    SELECT id INTO num FROM a_type_map WHERE type_name='sys_geometry' AND typ::text='md_shared_scalar';
    IF num IS NOT NULL THEN
        ASSERT lower(a_view_parameter_value(num,'{"kind":"list","value":[[4,"010100000000000000000000000000000000000000"]]}',true))
            ='{010100000000000000000000000000000000000000}','Shared app scalar domain array';
    END IF;
    SELECT id INTO STRICT num FROM a_type_map WHERE type_name='sys_integer' AND t_typ='d';
    ASSERT a_view_parameter_value(uuid_id,'[3,"018ab015-047b-7103-9360-8468ca0b5a8c"]',false)='018ab015-047b-7103-9360-8468ca0b5a8c';
    invalid:=false;
    BEGIN PERFORM a_view_parameter_value(num,'{"kind":"list","value":[[3,"17"]]}',true);
    EXCEPTION WHEN OTHERS THEN invalid:=true; END;
    ASSERT invalid,'Wrong wire marker';
    SELECT id INTO union_id FROM a_type_map mapped WHERE t_typ='u' AND typ='md_ref_union' AND cardinality(reference_type_ids)>0
        AND EXISTS (SELECT FROM pg_constraint WHERE contypid=mapped.type_oid AND contype='c') ORDER BY id LIMIT 1;
    IF union_id IS NOT NULL THEN
        SELECT * INTO STRICT t FROM a_type_map WHERE id=union_id;
        ASSERT a_view_parameter_value(union_id,jsonb_build_array(0,a_uuid_v7(right(t.reference_type_ids[1],4))),false) IS NOT NULL;
        SELECT a_uuid_v7(right(id,4)) INTO foreign_ref FROM a_type_map
            WHERE t_typ='t' AND typ IN ('md_catalog','md_document') AND id ~ '^1[0-9a-f]{4}$' AND NOT right(id,4)=ANY(
                ARRAY(SELECT right(i,4) FROM unnest(t.reference_type_ids) i)) LIMIT 1;
        invalid:=false;
        BEGIN PERFORM a_view_parameter_value(union_id,jsonb_build_array(0,foreign_ref),false);
        EXCEPTION WHEN OTHERS THEN invalid:=true; END;
        ASSERT invalid,'Wrong reference family';
    END IF;
    IF current_schema()<>'dev_p1' THEN RETURN; END IF;
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(1::smallint); CALL a_set_user_context(ctx);
    SELECT view_ref INTO STRICT intervals FROM a_dynamic_view_map WHERE source_relation_oid='vtc_stock_intervals$intervals$'::regclass;
    SELECT view_ref INTO STRICT list_view FROM a_dynamic_view_map WHERE source_relation_oid='vtc_stock_intervals$movements$'::regclass;
    ASSERT (SELECT count(*)=7 AND bool_and(typtype='d') FROM pg_attribute a JOIN pg_type pt ON pt.oid=a.atttypid
        WHERE attrelid='vtc_stock_intervals$intervals$'::regclass AND attnum>0 AND NOT attisdropped);
    req:='{"2":[[1],[2],[4],[7]],"3":{},"4":{},"5":{},"8":[["warehouses",{"kind":"list","value":[[3,"VT210-A"]]}]]}';
    req:=req||jsonb_build_object('1',intervals); res.failed:=false;
    CALL a_call_www_view_query(ctx,res,req,answer);
    ASSERT NOT res.failed AND jsonb_array_length(answer->'1')>=2,coalesce(res.msg::text,answer::text);
    CALL a_call_www_view_query(ctx,res,jsonb_set(req,'{8,0,1,value}','[]'),answer);
    ASSERT NOT res.failed AND answer->'1'='[]',coalesce(res.msg::text,answer::text);
    req:=jsonb_build_object('1',list_view)||'{"2":[[1],[2],[3],[4],[5]],"3":{},"4":{},"5":{},"8":[["periodicity",{"kind":"periodicity","value":"00000000-0000-0000-0000-00000002fac8"}]]}';
    CALL a_call_www_view_query(ctx,res,req,answer);
    ASSERT NOT res.failed AND jsonb_array_length(answer->'1')>=2,coalesce(res.msg::text,answer::text);
    SELECT attnum INTO STRICT selected_month FROM pg_attribute WHERE attrelid='vtc_stock_intervals$movements$'::regclass AND attname='month_period$';
    source_filter:=jsonb_build_object('5',jsonb_build_array(jsonb_build_object('1',jsonb_build_object(
        '1','00000000-0000-0000-0000-00000004'||a_www_type_suffix_from_code(-1186),'4',true,
        '8','{"1":[1]}'::jsonb,'9','{"3":[[3,"VT210-A"]]}'::jsonb))));
    req:=jsonb_set(req,'{8,0,1,value}',to_jsonb('00000000-0000-0000-0000-0000000cfac8'::text));
    req:=jsonb_set(req,'{2}',jsonb_build_array(jsonb_build_array(selected_month),'[2]'::jsonb,'[3]'::jsonb));
    req:=jsonb_set(req,'{8}',(req->'8')||jsonb_build_array(jsonb_build_array('filter',jsonb_build_object('kind','source_filter','value',source_filter))));
    CALL a_call_www_view_query(ctx,res,req,answer);
    ASSERT NOT res.failed AND jsonb_array_length(answer->'1')=3,coalesce(res.msg::text,answer::text);
    CALL a_call_www_view_query(ctx,res,jsonb_set(req,'{8,1,1,value,5,0,1,9,3}','[]'),answer);
    ASSERT NOT res.failed AND answer->'1'='[]',coalesce(res.msg::text,answer::text);
    SELECT attnum INTO STRICT selected_week FROM pg_attribute WHERE attrelid='vtc_stock_intervals$movements$'::regclass AND attname='week_period$';
    SELECT attnum INTO STRICT selected_year FROM pg_attribute WHERE attrelid='vtc_stock_intervals$movements$'::regclass AND attname='year_period$';
    req:=jsonb_set(req,'{8,1,1,value,5,0,1,9,3}','[[3,"REV03"]]');
    req:=jsonb_set(req,'{2}',jsonb_build_array(jsonb_build_array(selected_week),'[5]'::jsonb));
    CALL a_call_www_view_query(ctx,res,req,answer);
    ASSERT NOT res.failed AND jsonb_array_length(answer->'1')=2,'Published Auto week only: '||answer::text;
    req:=jsonb_set(req,'{2,2}',jsonb_build_array(selected_year));
    CALL a_call_www_view_query(ctx,res,req,answer);
    ASSERT NOT res.failed AND jsonb_array_length(answer->'1')=3,'Published Auto week + year: '||answer::text;
    req:=jsonb_set(req,'{2,2}',jsonb_build_array(selected_month));
    CALL a_call_www_view_query(ctx,res,req,answer);
    ASSERT NOT res.failed AND jsonb_array_length(answer->'1')=4 AND
        (SELECT count(DISTINCT row_->1)=4 FROM jsonb_array_elements(answer->'1') row_),
        'Published Auto week + month must expose four distinct row keys: '||answer::text;
END $publication$;
CREATE POLICY vt_pick_hidden ON rrw_daily AS RESTRICTIVE FOR SELECT TO r1_runtime USING (warehouse$ <> 'VT210-A');
SET LOCAL ROLE r1_runtime;
SELECT pg_temp.bind('2026-01-15 12:00','2026-03-22 14:30:15');
DO $$ BEGIN
    ASSERT EXISTS(SELECT FROM vt_bt_none_records WHERE warehouse$='VT210-A') AND NOT EXISTS(TABLE vt_filter_sub),
        'IN SELECT filters the subquery under caller RLS while stock remains visible';
END $$;
RESET ROLE;
CREATE POLICY vt_hidden ON rrw_stock AS RESTRICTIVE FOR SELECT TO r1_runtime USING (warehouse$ <> 'VT210-A');
SET LOCAL ROLE r1_runtime;
DO $$ BEGIN
    ASSERT NOT EXISTS(SELECT FROM vt_bt_none_records WHERE warehouse$='VT210-A'),'Opening and movements respect RLS';
    ASSERT NOT EXISTS(TABLE vt_filter_sub),'IN SELECT respects RLS';
END $$;
RESET ROLE;
ROLLBACK;
\echo PASS O11.1 and O11.2 periods, split calendar weeks, boundaries, turnover signs, running balances, lists and caller RLS
