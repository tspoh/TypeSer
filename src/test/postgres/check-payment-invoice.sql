-- Install install-document-posting.mjs on a disposable app with the recorder fixture.
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL search_path = :"test_schema", pg_temp;
SET LOCAL plpgsql.check_asserts = on;
DO $invoice$
DECLARE
    ctx a_ctx; res a_result:=(false,'{}',false)::a_result;
    d wp_invoice; manual wp_manual; ordinary wp_ordinary; movement wp_due; movements wp_due[];
    mode text; n integer:=0; totals integer[]; saved wp_invoice; before_version bigint;
BEGIN
    IF current_database()<>'register_auxiliary_verification' THEN RAISE EXCEPTION 'Disposable database required'; END IF;
    SELECT id,id INTO STRICT ctx.current_user_ref,ctx.real_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    ctx.site:=a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(ctx);
    ASSERT NOT EXISTS(SELECT FROM a_accounting_register_binding);
    ASSERT (SELECT rules->'registers' FROM a_accounting_document_binding b JOIN a_type_map m ON b.type_id=m.id
        WHERE type_name='wp_invoice') = (SELECT jsonb_agg(id ORDER BY type_name DESC)
            FROM a_type_map WHERE type_name IN ('wp_due','wp_reserved') AND t_typ='t');
    d.code$:=73101; d.version$:=0; d.posted$:=false; d.is_deleted$:=false;
    d.date$:='2025-03-15 18:23:21.123'; d.item$:='appliance'; d.quantity$:=7; d.reserve$:=true;
    FOREACH mode IN ARRAY ARRAY['save','post','post','undo','post','save'] LOOP
        n:=n+1;
        IF n=3 THEN
            saved:=d; d.reserve$:=false; d.quantity$:=5;
            CALL a_call_save_obj(ctx,res,d,in_document_write_mode=>'save');
            ASSERT res.failed AND EXISTS(SELECT FROM wp_invoice WHERE ref$=saved.ref$ AND version$=saved.version$ AND reserve$);
            res:=(false,'{}',false)::a_result; d:=saved; d.reserve$:=false; d.quantity$:=5;
        ELSIF n=5 THEN d.reserve$:=true;
        ELSIF n=6 THEN d.is_deleted$:=true; END IF;
        CALL a_call_save_obj(ctx,res,d,in_document_write_mode=>mode);
        IF res.failed THEN RAISE EXCEPTION 'Invoice %: %',n,res.msg; END IF;
        ASSERT d.version$=n-1 AND d.posted$=(mode='post') AND d.is_deleted$=(n=6);
        ASSERT (SELECT count(*) FROM wp_links WHERE recorder$=d.ref$ AND item$=d.item$ AND period$=d.date$)=1;
        totals:=ARRAY[CASE WHEN d.posted$ THEN d.quantity$ ELSE 0 END,
                      CASE WHEN d.posted$ AND d.reserve$ THEN d.quantity$ ELSE 0 END];
        ASSERT ARRAY[(SELECT coalesce(sum(quantity$),0)::int FROM wp_due WHERE recorder$=d.ref$),
                     (SELECT coalesce(sum(quantity$),0)::int FROM wp_reserved WHERE recorder$=d.ref$)]=totals;
        ASSERT ARRAY[(SELECT coalesce(sum(quantity$),0)::int FROM wp_due$balance WHERE item$=d.item$),
                     (SELECT coalesce(sum(quantity$),0)::int FROM wp_reserved$balance WHERE item$=d.item$)]=totals;
        ASSERT (SELECT count(*) FROM wp_reserved WHERE recorder$=d.ref$)=(d.posted$ AND d.reserve$)::integer;
    END LOOP;
    manual.code$:=73102; manual.version$:=0; manual.posted$:=false; manual.is_deleted$:=false;
    manual.date$:=d.date$; manual.item$:='manual'; manual.quantity$:=2; manual.reserve$:=false;
    CALL a_call_save_obj(ctx,res,manual,in_document_write_mode=>'post');
    ASSERT NOT res.failed AND manual.posted$;
    movement.recorder$:=manual.ref$; movement.period$:=manual.date$; movement.active$:=true; movement.is_debit$:=true;
    movement.rn$:=1; movement.item$:=manual.item$; movement.quantity$:=manual.quantity$; movements:=ARRAY[movement];
    CALL a_call_save_register_set(ctx,res,manual.ref$,movements,'replace');
    ASSERT NOT res.failed;
    CALL a_call_save_obj(ctx,res,manual,in_document_write_mode=>'undo');
    ASSERT NOT res.failed AND NOT manual.posted$ AND EXISTS(SELECT FROM wp_due WHERE recorder$=manual.ref$);
    ordinary.code$:=73103; ordinary.version$:=0; ordinary.posted$:=false; ordinary.is_deleted$:=false;
    ordinary.date$:=d.date$; ordinary.item$:='ordinary'; ordinary.quantity$:=0; ordinary.reserve$:=false;
    FOREACH mode IN ARRAY ARRAY['post','save','post','undo'] LOOP
        CALL a_call_save_obj(ctx,res,ordinary,jsonb_build_object('expect_mode',mode),false,mode);
        IF res.failed THEN RAISE EXCEPTION 'Ordinary %: %',mode,res.msg; END IF;
        ASSERT ordinary.posted$=(mode<>'undo');
    END LOOP;
    ordinary.posted$:=true;
    CALL a_call_save_obj(ctx,res,ordinary);
    ASSERT NOT res.failed AND ordinary.posted$;
END $invoice$;
ROLLBACK;
\echo PASS payment invoice, two accumulation registers, local item, explicit empty and legacy OnWrite
