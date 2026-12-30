-- A configuration save must preserve explicit finance permissions and the seeded journal.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = demo_typeser, pg_temp;
SET LOCAL typeser.environment = 'dev';
SET LOCAL plpgsql.check_asserts = on;

DO $revoke$
DECLARE
    ctx a_ctx;
    res a_result;
    access_row demo_stock_access;
    initial_version integer;
BEGIN
    IF current_database() <> 'typeser_post208_verification' THEN
        RAISE EXCEPTION 'Expected disposable Warehouse';
    END IF;
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email = '1@localhost';
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := a_runtime_site_ref(2::smallint);
    ctx.request_mode := 'dev';
    CALL a_set_user_context(ctx);
    SELECT * INTO STRICT access_row FROM demo_stock_access WHERE account$ = ctx.current_user_ref;
    ASSERT access_row.finance$ AND demo_has_all_finance_for(ctx.current_user_ref);
    initial_version := access_row.version$;
    access_row.finance$ := false;
    res.failed := false;
    CALL a_call_save_obj(ctx, res, access_row);
    IF res.failed THEN RAISE EXCEPTION 'Cannot revoke finance: %', res.msg; END IF;
    SELECT * INTO STRICT access_row FROM demo_stock_access WHERE account$ = ctx.current_user_ref;
    ASSERT access_row.version$ = initial_version + 1 AND NOT access_row.finance$;
    ASSERT NOT demo_has_all_finance_for(ctx.current_user_ref);
    CREATE TEMP TABLE saved_access AS
        SELECT ref$, account$, version$, finance$ FROM demo_stock_access WHERE account$ = ctx.current_user_ref;
    CREATE TEMP TABLE saved_entries AS
        SELECT recorder$, rn$, account_dr$, account_cr$, amount$
          FROM demo_ledger WHERE active$ AND period$ < date '2025-02-01';
    ASSERT (SELECT count(*) = 14 AND count(DISTINCT recorder$) = 10 FROM saved_entries);
END $revoke$;

\i :reinstall_file
\i :publish_file

DO $verify$
DECLARE
    saved saved_access;
    current_access demo_stock_access;
BEGIN
    SELECT * INTO STRICT saved FROM saved_access;
    SELECT * INTO STRICT current_access FROM demo_stock_access WHERE account$ = saved.account$;
    ASSERT current_access.ref$ = saved.ref$ AND current_access.version$ = saved.version$;
    ASSERT current_access.finance$ = saved.finance$, 'Save to PG changed the saved finance grant';
    ASSERT NOT demo_has_all_finance_for(saved.account$), 'Save to PG restored finance access';
    ASSERT (SELECT count(*) = 1 AND sum(p.amount$) = 5000 FROM demo_payment p
             JOIN demo_payment_kind k ON k.ref$ = p.operation$
             WHERE k.predefined_name$ = 'owner_contribution$' AND p.posted$),
        'Save to PG changed the opening deposit';
    ASSERT (SELECT count(*) = 14 FROM demo_ledger WHERE active$ AND period$ < date '2025-02-01')
       AND NOT EXISTS (TABLE saved_entries EXCEPT ALL
           SELECT recorder$, rn$, account_dr$, account_cr$, amount$
             FROM demo_ledger WHERE active$ AND period$ < date '2025-02-01'),
        'Save to PG changed or duplicated the opening journal';
END $verify$;
ROLLBACK;
\echo PASS Warehouse administrator finance grant, version, effective access and opening journal preserved across republication
