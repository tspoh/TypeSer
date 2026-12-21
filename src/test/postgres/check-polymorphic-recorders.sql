-- Run after installing the pair fixture and publishing the disposable demo.
-- Pass -v keep_fixture=1 to keep the two document sets for browser and shadow tests.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = demo_typeser, pg_temp;
SET LOCAL client_min_messages = warning;
SET LOCAL typeser.environment = 'dev';
DO $$ BEGIN
    IF current_database() <> 'prr_verification' THEN RAISE EXCEPTION 'Expected the disposable prr_verification database'; END IF;
END $$;

CREATE FUNCTION pg_temp.fixture_context() RETURNS a_ctx LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email = '1@localhost';
    ctx.real_user_ref := ctx.current_user_ref; ctx.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(ctx);
    RETURN ctx;
END $$;
CREATE FUNCTION pg_temp.fixture_doc(table_name text) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT ((CASE table_name WHEN 'prr_document_a' THEN '12000000' ELSE '11000000' END)
        || '-0000-4000-8000-00000000' || right(id,4))::uuid FROM a_type_map WHERE type_name = table_name;
$$;
CREATE FUNCTION pg_temp.fixture_set(reg text, mode text, scope uuid, entries jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE result a_result; reply jsonb; tid text; ctx a_ctx := pg_temp.fixture_context();
BEGIN
    SELECT id INTO STRICT tid FROM a_type_map WHERE type_name = reg AND t_typ='t';
    CALL a_call_json_register_set(ctx,result,tid,mode,scope,entries,reply);
    IF result.failed THEN RAISE EXCEPTION 'Fixture record set failed: %', result.msg; END IF;
    RETURN reply;
END $$;

DO $writes$
DECLARE a uuid := pg_temp.fixture_doc('prr_document_a'); b uuid := pg_temp.fixture_doc('prr_document_b');
    foreign_doc uuid := pg_temp.fixture_doc('demo_purchase_receipt'); warehouse uuid;
    ctx a_ctx := pg_temp.fixture_context(); result a_result:=(false,'{}',false)::a_result; reg text; bad uuid; mode text;
    movement jsonb; extra jsonb; reply jsonb; typed prr_stock[]; at_time timestamp := '2040-01-02 12:00:00.123';
BEGIN
    ASSERT a > b AND right(a::text,4) < right(b::text,4), 'UUID order must oppose the fixture type suffix order';
    INSERT INTO prr_document_a ("code$","date$","is_deleted$","version$","ref$") VALUES (101,at_time,true,1,a)
        ON CONFLICT ("ref$") DO UPDATE SET "is_deleted$"=true;
    INSERT INTO prr_document_b ("code$","date$","is_deleted$","version$","ref$") VALUES (202,at_time,true,1,b)
        ON CONFLICT ("ref$") DO UPDATE SET "is_deleted$"=true;
    SELECT ref$ INTO STRICT warehouse FROM demo_warehouse WHERE predefined_name$='north$';
    FOREACH reg IN ARRAY ARRAY['prr_stock','prr_sales','prr_prices'] LOOP
        movement := jsonb_build_object('-14',a,'-12',1,'-13',at_time,'-19',true,'1',warehouse,'2',12);
        IF reg='prr_stock' THEN movement:=movement||'{"-11":true}'; END IF;
        PERFORM pg_temp.fixture_set(reg,'replace',a,jsonb_build_array(movement));
        PERFORM pg_temp.fixture_set(reg,'replace',b,jsonb_build_array(movement||jsonb_build_object('-14',b,'2',5)));
        extra:=movement||'{"-12":2,"2":8}';
        PERFORM pg_temp.fixture_set(reg,'append',a,jsonb_build_array(extra));
        reply:=pg_temp.fixture_set(reg,'read',a,'[]');
        ASSERT jsonb_array_length(reply)=2 AND (reply->1->>'-12')::int=2, 'Ordered append/read '||reg;
        PERFORM pg_temp.fixture_set(reg,'delete',a,jsonb_build_array(jsonb_build_object('-14',a,'-12',2)));
        FOREACH bad IN ARRAY ARRAY[NULL::uuid,'00000000-0000-0000-0000-000000000000'::uuid,
            ('00000000-0000-0000-0000-00000000'||right(a::text,4))::uuid,foreign_doc] LOOP
            FOREACH mode IN ARRAY ARRAY['read','replace','append','delete'] LOOP
                BEGIN
                    PERFORM pg_temp.fixture_set(reg,mode,bad,'[]');
                    RAISE EXCEPTION 'Invalid recorder accepted' USING ERRCODE='XX000';
                EXCEPTION WHEN check_violation OR raise_exception THEN
                    IF SQLERRM NOT ILIKE '%recorder%' THEN RAISE; END IF;
                END;
            END LOOP;
        END LOOP;
        -- An untyped null still has no document type. Both branches of
        -- the published union, including a typed empty UUID, are valid.
        BEGIN
            PERFORM pg_temp.fixture_set(reg,'replace',a,jsonb_build_array(movement,extra||'{"-14":null}'));
            RAISE EXCEPTION 'Untyped null accepted' USING ERRCODE='XX000';
        EXCEPTION WHEN raise_exception THEN
            IF SQLERRM NOT LIKE '%outside the requested scope%' THEN RAISE; END IF;
        END;
        FOREACH bad IN ARRAY ARRAY[b,('00000000-0000-0000-0000-00000000'||right(b::text,4))::uuid] LOOP
            reply:=pg_temp.fixture_set(reg,'replace',a,jsonb_build_array(movement,extra||jsonb_build_object('-14',bad)));
            ASSERT jsonb_array_length(reply)=2 AND reply->0->>'-14'=a::text AND reply->1->>'-14'=a::text;
            ASSERT (pg_temp.fixture_set(reg,'read',b,'[]')->0->>'2')::numeric=5;
            PERFORM pg_temp.fixture_set(reg,'replace',a,jsonb_build_array(movement));
        END LOOP;
        ASSERT jsonb_array_length(pg_temp.fixture_set(reg,'read',a,'[]'))=1 AND
            (pg_temp.fixture_set(reg,'read',b,'[]')->0->>'2')::numeric=5, 'Atomic scoped writes '||reg;
    END LOOP;
    SELECT array_agg(s) INTO typed FROM prr_stock s WHERE recorder$=a;
    CALL a_call_save_register_set(ctx,result,a,typed,'replace');
    ASSERT NOT coalesce(result.failed,false) AND cardinality(typed)=1 AND typed[1].recorder$=a, 'Typed register set';
    ASSERT (SELECT quantity$=17 FROM prr_stock$balance WHERE warehouse$=warehouse), 'Stored balance';
    ASSERT (SELECT quantity$=17 FROM prr_sales$turnover WHERE warehouse$=warehouse), 'Stored turnover';
    ASSERT (SELECT recorder$=b AND quantity$=5 FROM prr_prices$slice_first WHERE warehouse$=warehouse), 'Stored first';
    ASSERT (SELECT recorder$=a AND quantity$=12 FROM prr_prices$slice_last WHERE warehouse$=warehouse), 'Stored last';
END $writes$;

SAVEPOINT populated;
DO $queries$
DECLARE a uuid := pg_temp.fixture_doc('prr_document_a'); b uuid := pg_temp.fixture_doc('prr_document_b');
    t timestamp := '2040-01-02 12:00:00.123'; ctx a_ctx := pg_temp.fixture_context(); result a_result:=(false,'{}',false)::a_result;
    tid text; doc uuid; kind text; raw jsonb; decoded record; blocked uuid; reg text;
    balance prr_stock$balance[]; turnovers prr_sales$turnover[]; prices prr_prices[]; preview jsonb;
BEGIN
    SELECT id INTO STRICT tid FROM a_type_map WHERE type_name='prr_stock';
    FOREACH kind IN ARRAY ARRAY['position','boundary'] LOOP
        FOREACH doc IN ARRAY ARRAY[a,b] LOOP
            raw:=jsonb_build_object('1',t,'2',doc);
            IF kind='boundary' THEN raw:=raw||'{"3":true}'; END IF;
            SELECT * INTO STRICT decoded FROM a_register_decode_query_boundary(tid,'balance',kind,raw);
            ASSERT decoded.out_recorder=doc AND decoded.out_period=t AND decoded.out_inclusive=(kind='boundary'), 'Decoded boundary';
        END LOOP;
        FOREACH doc IN ARRAY ARRAY[pg_temp.fixture_doc('demo_purchase_receipt'),'00000000-0000-0000-0000-000000000000'::uuid,
            ('00000000-0000-0000-0000-00000000'||right(b::text,4))::uuid] LOOP
            BEGIN
                PERFORM a_register_decode_query_boundary(tid,'balance',kind,raw||jsonb_build_object('2',doc));
                RAISE EXCEPTION 'Invalid boundary accepted' USING ERRCODE='XX000';
            EXCEPTION WHEN check_violation OR raise_exception THEN IF SQLERRM NOT ILIKE '%recorder%' THEN RAISE; END IF;
            END;
        END LOOP;
    END LOOP;
    balance:='{}'; CALL a_call_read_register_balance_boundary(ctx,result,t,b,true,'{}',balance);
    ASSERT cardinality(balance)=1 AND balance[1].quantity$=5, 'Balance at B';
    balance:='{}'; CALL a_call_read_register_balance_boundary(ctx,result,t,a,false,'{}',balance);
    ASSERT cardinality(balance)=1 AND balance[1].quantity$=5, 'Balance strictly before A';
    balance:='{}'; CALL a_call_read_register_balance_boundary(ctx,result,t,NULL,true,'{}',balance);
    ASSERT cardinality(balance)=1 AND balance[1].quantity$=17, 'Time-only balance';
    turnovers:='{}'; CALL a_call_read_register_turnovers_boundary(ctx,result,t,b,t,a,true,true,'none','{}',turnovers);
    ASSERT cardinality(turnovers)=1 AND turnovers[1].quantity$=17, 'Turnovers from B through A';
    prices:='{}'; CALL a_call_read_register_slice_boundary(ctx,result,'last',t,b,NULL,true,'{}',prices);
    ASSERT cardinality(prices)=1 AND prices[1].quantity$=5, 'Last at B';
    prices:='{}'; CALL a_call_read_register_slice_boundary(ctx,result,'first',t,a,NULL,true,'{}',prices);
    ASSERT cardinality(prices)=1 AND prices[1].quantity$=12, 'First at A';
    SELECT ref$ INTO STRICT blocked FROM demo_warehouse WHERE predefined_name$='north$';
    ASSERT (SELECT count(*)=6 FROM a_find_references(ARRAY[a,b],ctx.site) h
        WHERE h.source_type IN ('prr_stock','prr_sales','prr_prices') AND NOT h.blocks_deletion AND h.recorder_ref=h.target_ref), 'Owned movements';
    ASSERT (SELECT count(*)=6 FROM a_find_references(ARRAY[blocked],ctx.site) h
        WHERE h.source_type IN ('prr_stock','prr_sales','prr_prices') AND h.blocks_deletion AND h.recorder_ref IN (a,b)), 'Catalog references';
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[a,b],true,preview);
    ASSERT jsonb_array_length(preview)=2 AND NOT EXISTS (SELECT FROM jsonb_array_elements(preview) r WHERE r->>'status' IS DISTINCT FROM 'ready'), 'Marked deletion preview '||preview::text;
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[a],false,preview);
    ASSERT NOT EXISTS (SELECT FROM prr_document_a WHERE ref$=a) AND EXISTS (SELECT FROM prr_document_b WHERE ref$=b), 'Selective document deletion '||preview::text;
    FOREACH reg IN ARRAY ARRAY['prr_stock','prr_sales','prr_prices'] LOOP
        ASSERT jsonb_array_length(pg_temp.fixture_set(reg,'read',a,'[]'))=0 AND
            jsonb_array_length(pg_temp.fixture_set(reg,'read',b,'[]'))=1, 'Selective cascade '||reg;
    END LOOP;
    ASSERT (SELECT quantity$=5 FROM prr_stock$balance WHERE warehouse$=blocked) AND
        (SELECT quantity$=5 FROM prr_sales$turnover WHERE warehouse$=blocked) AND
        (SELECT recorder$=b FROM prr_prices$slice_last WHERE warehouse$=blocked), 'Rebuilt totals after deletion';
END $queries$;
ROLLBACK TO populated;
\if :{?keep_fixture}
COMMIT;
\else
ROLLBACK;
\endif
\echo PASS polymorphic recorder writes, totals, boundaries, reference search and cascade
