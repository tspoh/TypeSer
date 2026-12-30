import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {session} from './register-test-session.mjs';

const connections = [session(), session(), session()];
const [first, second, observer] = connections;
const setup = `
    SET search_path=demo_typeser,pg_temp;
    SET typeser.environment='dev';
    SET statement_timeout='15s';
    CREATE FUNCTION pg_temp.actor(s uuid DEFAULT NULL) RETURNS a_ctx LANGUAGE plpgsql AS $$
    DECLARE ctx a_ctx;
    BEGIN
        SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
        ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(1::smallint); ctx.session_id:=s;
        CALL a_set_user_context(ctx); RETURN ctx;
    END $$;
    CREATE FUNCTION pg_temp.tid(n text) RETURNS text LANGUAGE sql AS $$
        SELECT id FROM a_type_map WHERE type_name=n AND t_typ='t' $$;
    CREATE FUNCTION pg_temp.request(n text,mode text,rows jsonb,timeout_ms integer DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$
    DECLARE tid text:=pg_temp.tid(n); r a_result; mapped jsonb;
    BEGIN
        SELECT coalesce(jsonb_agg(coalesce(fields,'{}') ORDER BY ord),'[]') INTO mapped FROM jsonb_array_elements(rows)
            WITH ORDINALITY x(row_,ord) LEFT JOIN LATERAL (SELECT jsonb_object_agg(f.field_id,row_->f.field_name) AS fields
            FROM a_type_field_map f WHERE owner_id=tid AND row_ ? f.field_name) field_map ON true;
        CALL a_call_data_lock(pg_temp.actor(),r,jsonb_build_array(jsonb_build_object('type_id',tid,'mode',mode,'rows',mapped)),timeout_ms);
        RETURN CASE WHEN r.failed THEN r.msg::text ELSE 'acquired' END;
    END $$;
    CREATE FUNCTION pg_temp.write_stock(doc uuid,warehouse text,quantity integer,debit boolean) RETURNS void LANGUAGE plpgsql AS $$
    DECLARE m rrw_stock; rows rrw_stock[]:='{}'; r a_result;
    BEGIN
        IF quantity IS NOT NULL THEN
            m.recorder$:=doc; m.rn$:=1; m.active$:=true; m.is_debit$:=debit;
            m.period$:='2041-05-01'; m.warehouse$:=warehouse; m.quantity$:=quantity; rows:=ARRAY[m];
        END IF;
        CALL a_call_save_register_set(pg_temp.actor(),r,doc,rows,'replace');
        IF r.failed THEN RAISE EXCEPTION '%',r.msg; END IF;
    END $$;
    CREATE FUNCTION pg_temp.change_property(op text, sku uuid, property uuid, saved_sku uuid DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$
    DECLARE ctx a_ctx:=pg_temp.actor(); r a_result; tid text:=pg_temp.tid('demo_sku_value'); reply jsonb; expected jsonb;
        k jsonb:=jsonb_build_object('1',sku,'2',property); value jsonb:='{"3":[3,"DLK probe"]}'; rows demo_sku_value[];
    BEGIN
        SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE demo_stock_can_edit(id,false) ORDER BY id LIMIT 1;
        ctx.real_user_ref:=ctx.current_user_ref; ctx.is_debug:=true; CALL a_set_user_context(ctx); r.failed:=false;
        IF op='typed' THEN
            rows:=ARRAY[ROW(sku,property,ROW(NULL,NULL,'DLK probe')::demo_sku_property_value)::demo_sku_value];
            CALL a_call_save_info_register(ctx,r,rows);
        ELSIF op IN ('write','delete') THEN
            CALL a_call_json_info_register(ctx,r,tid,op,jsonb_build_array(CASE op WHEN 'write' THEN k||value ELSE k END),'{}',reply);
        ELSE
            IF op<>'editor-create' THEN
                CALL a_call_json_info_register_editor(ctx,r,tid,'load',k,NULL,NULL,reply);
                expected:=reply->'expected';
            END IF;
            CALL a_call_json_info_register_editor(ctx,r,tid,substr(op,8),k,expected,
                CASE op WHEN 'editor-create' THEN k||value WHEN 'editor-update' THEN value END,reply);
        END IF;
        IF r.failed THEN RAISE EXCEPTION '%: %',op,r.msg; END IF;
        IF op IN ('delete','editor-delete') THEN
            ASSERT NOT EXISTS(SELECT FROM demo_sku_value WHERE sku$=sku AND property$=property),op;
        ELSE
            ASSERT EXISTS(SELECT FROM demo_sku_value WHERE sku$=coalesce(saved_sku,sku) AND property$=property AND (value$).s='DLK probe'),op;
        END IF;
        RETURN op;
    END $$;
    CREATE FUNCTION pg_temp.spend(doc uuid,warehouse text) RETURNS text LANGUAGE plpgsql AS $$
    DECLARE available numeric; locked text;
    BEGIN
        locked:=pg_temp.request('rrw_stock','exclusive',jsonb_build_array(jsonb_build_object('warehouse$',warehouse)));
        IF locked<>'acquired' THEN RAISE EXCEPTION '%',locked; END IF;
        SELECT quantity$ INTO available FROM rrw_stock$balance WHERE warehouse$=warehouse;
        IF available<7 THEN RETURN 'refused '||available; END IF;
        PERFORM pg_temp.write_stock(doc,warehouse,7,false); RETURN 'spent 7';
    END $$;
    CREATE FUNCTION pg_temp.edit(s uuid,form uuid,doc uuid,version bigint) RETURNS text LANGUAGE plpgsql AS $$
    DECLARE r a_result; info jsonb;
    BEGIN
        CALL a_call_lock_data_for_edit(pg_temp.actor(s),r,pg_temp.tid('rrw_document'),to_jsonb(doc),version,form,900,info);
        RETURN CASE WHEN r.failed THEN r.msg::text ELSE 'acquired' END;
    END $$;`;

const request = (type, mode, rows, timeout) => `SELECT pg_temp.request('${type}','${mode}','${JSON.stringify(rows)}',${timeout ?? 'NULL'});`;
const cleanup = [];
async function together(commands) {
    try { return await Promise.all(commands); }
    catch (error) {
        await Promise.allSettled(commands);
        throw error;
    }
}
async function checkLocks() {
    await together(connections.map(c => c.sql(setup)));
    const pids = await together(connections.map(c => c.sql('SELECT pg_backend_pid();')));
    assert.equal(new Set(pids).size, 3);
    const [firstPid, secondPid] = pids;
    console.log('PostgreSQL backend PIDs (holder, writer, observer):', pids.join(' '));
    let confirmedWaits = 0;
    async function blocked(sql, release = 'COMMIT') {
        const [, reply] = await together([(async () => {
            const deadline = Date.now() + 7000;
            while (await observer.sql(`SELECT ${firstPid}=ANY(pg_blocking_pids(${secondPid}));`) !== 't') {
                assert.ok(Date.now() < deadline, 'Expected PostgreSQL to report the first connection blocking the second');
                await delay(20);
            }
            confirmedWaits++;
            await first.sql(release + ';');
        })(), second.sql(sql)]);
        return reply;
    }

    const [north,south,sku] = (await observer.sql(`SELECT (SELECT ref$ FROM demo_warehouse WHERE predefined_name$='north$'),
        (SELECT ref$ FROM demo_warehouse WHERE predefined_name$='south$'),(SELECT ref$ FROM demo_sku WHERE predefined_name$='tea$');`)).split('|');
    const full = [{warehouse$:north,sku$:sku}], other = [{warehouse$:south,sku$:sku}], partial = [{warehouse$:north}];
    const item = (mode,rows,timeout) => request('demo_sku_stock',mode,rows,timeout);
    for (const rows of [full,partial]) {
        assert.equal(await first.sql('BEGIN; ' + item('shared',rows)), 'acquired');
        assert.equal(await second.sql(item('shared',rows,600)), 'acquired');
        assert.match(await second.sql(item('exclusive',full,200)), /55P03/);
        assert.equal(await second.sql(item('exclusive',other,600)), 'acquired');
        assert.equal(await blocked(item('exclusive',full),'ROLLBACK'), 'acquired');
    }
    for (const [held,wanted] of [[full,full],[partial,full],[[...full,...other],[...other,...full]],[[{}],full]]) {
        assert.equal(await first.sql('BEGIN; ' + item('exclusive',held)), 'acquired');
        assert.equal(await blocked(item('exclusive',wanted)), 'acquired');
    }
    await first.sql('BEGIN; ' + item('shared',partial));
    assert.equal(await second.sql(item('shared',[{sku$:sku}],500)), 'acquired');
    assert.equal(await blocked(item('exclusive',[{sku$:sku}])), 'acquired');
    await first.sql('BEGIN; ' + item('exclusive',full));
    assert.equal(await blocked(item('shared',partial)), 'acquired');
    await first.sql('BEGIN; ' + item('shared',[{}]));
    assert.equal(await blocked(item('exclusive',full)), 'acquired');
    await first.sql('BEGIN; ' + item('exclusive',[{}]));
    assert.match(await second.sql('SELECT count(*) FROM demo_sku_stock;'), /^\d+$/);
    await first.sql('ROLLBACK;');

    // This nonperiodic register has two dimensions and no BeforeWrite handler.
    assert.equal(await observer.sql(`SELECT register_periodicity IS NULL AND cardinality(before_write)=0
        FROM a_type_map WHERE id=pg_temp.tid('demo_sku_value');`), 't');
    const origin = await observer.sql("SELECT ref$ FROM demo_sku_property WHERE predefined_name$='origin$';");
    for (const op of ['typed','write','delete','editor-create','editor-update','editor-delete']) {
        await second.sql('BEGIN;');
        // Create needs an absent, applicable property. Restore the original row with the same rollback as the writer.
        if (op === 'editor-create') await second.sql(`DELETE FROM demo_sku_value WHERE sku$='${sku}' AND property$='${origin}';`);
        assert.equal(await first.sql('BEGIN; ' + request('demo_sku_value','exclusive',[{sku$:sku,property$:origin}])), 'acquired');
        assert.equal(await blocked(`SELECT pg_temp.change_property('${op}','${sku}','${origin}'); ROLLBACK;`), op);
    }

    // Install a key-changing BeforeWrite only in the writer's transaction. Hold the
    // destination key in the first session while the writer starts on a different SKU.
    const carton = await observer.sql("SELECT ref$ FROM demo_sku WHERE predefined_name$='carton$';");
    await second.sql(`BEGIN;
        ALTER PROCEDURE event_rrw_validate(a_ctx,a_result,a_register_before_write_ctx,anyarray,anyarray) RENAME TO dlk_original_validate;
        CREATE PROCEDURE event_rrw_validate(IN ctx a_ctx, INOUT result a_result, INOUT w a_register_before_write_ctx, IN old_rows anyarray, INOUT new_rows anyarray)
        LANGUAGE plpgsql AS $$ BEGIN
            CALL dlk_original_validate(ctx,result,w,old_rows,new_rows);
            new_rows:=ARRAY(SELECT jsonb_populate_record(r,jsonb_build_object('sku$','${sku}')) FROM unnest(new_rows) r);
        END $$;
        UPDATE a_type_map SET before_write=ARRAY['event_rrw_validate'] WHERE id=pg_temp.tid('demo_sku_value');
        DELETE FROM demo_sku_value WHERE sku$='${sku}' AND property$='${origin}';`);
    for (const op of ['write','editor-create']) {
        await second.sql('SAVEPOINT before_move;');
        assert.equal(await first.sql('BEGIN; ' + request('demo_sku_value','exclusive',[{sku$:sku,property$:origin}])), 'acquired');
        assert.equal(await blocked(`SELECT pg_temp.change_property('${op}','${carton}','${origin}','${sku}'); ROLLBACK TO before_move;`), op);
    }
    await second.sql('ROLLBACK;');

    const ids = (await observer.sql("SELECT a_uuid_v7(right(pg_temp.tid('rrw_document'),4)) FROM generate_series(1,4);")).split('\n');
    const [seed,a,b,writer] = ids, warehouse = 'DLK-' + seed.slice(15,28);
    await observer.sql(`INSERT INTO rrw_document("ref$","code$","date$","version$","is_deleted$")
        SELECT id, 74000 + ord, timestamp '2041-05-01', 1, false
        FROM unnest(ARRAY[${ids.map(id=>`'${id}'`).join(',')}]::uuid[]) WITH ORDINALITY AS t(id, ord);`);
    const write = (id,qty) => `SELECT pg_temp.write_stock('${id}','${warehouse}',${qty},true);`;
    cleanup.push(async () => {
        for (const id of [a,b,writer,seed]) await observer.sql(write(id,'NULL'));
        await observer.sql(`DELETE FROM rrw_document WHERE "ref$" IN (${ids.map(id=>`'${id}'`).join(',')});`);
    });
    await observer.sql(write(seed,10));
    assert.equal(await first.sql(`BEGIN; SELECT pg_temp.spend('${a}','${warehouse}');`),'spent 7');
    assert.equal(await blocked(`SELECT pg_temp.spend('${b}','${warehouse}');`),'refused 3');
    assert.equal(await observer.sql(`SELECT quantity$ FROM rrw_stock$balance WHERE warehouse$='${warehouse}';`),'3');
    await first.sql('BEGIN; '+request('rrw_stock','exclusive',[{warehouse$:warehouse}]));
    await blocked(write(writer,1));
    assert.equal(await observer.sql(`SELECT quantity$ FROM rrw_stock$balance WHERE warehouse$='${warehouse}';`),'4');

    const [s1,s2,form1,form2] = (await observer.sql("SELECT a_uuid_v7('0002'),a_uuid_v7('0002'),gen_random_uuid(),gen_random_uuid();")).split('|');
    await observer.sql(`INSERT INTO a_auth_session(id,owner,site_id,token_hash,expire,version)
        SELECT id,(pg_temp.actor()).real_user_ref,1,sha256(uuid_send(id)),now()+interval '1 hour',0 FROM unnest(ARRAY['${s1}','${s2}']::uuid[]) id;`);
    cleanup.push(() => observer.sql(`DELETE FROM a_auth_session WHERE id IN ('${s1}','${s2}');`));
    const [doc,version] = (await observer.sql(`CREATE FUNCTION pg_temp.new_doc() RETURNS rrw_document LANGUAGE plpgsql AS $$
        DECLARE d rrw_document; r a_result; BEGIN r.failed:=false;
        d.is_deleted$:=false; d.date$:='2041-05-01'; CALL a_call_save_obj(pg_temp.actor(),r,d);
        IF r.failed THEN RAISE EXCEPTION '%',r.msg; END IF; RETURN d; END $$;
        SELECT ref$,version$ FROM pg_temp.new_doc();`)).split('|');
    cleanup.push(() => observer.sql(`DO $$ DECLARE d rrw_document; r a_result; removed boolean; BEGIN
        SELECT * INTO STRICT d FROM rrw_document WHERE ref$='${doc}';
        r.failed:=false; CALL a_call_delete_obj(pg_temp.actor(),r,d,removed);
        IF r.failed OR NOT removed THEN RAISE EXCEPTION 'Fixture cleanup: %',r.msg; END IF; END $$;`));
    const edit = (s,form) => `SELECT pg_temp.edit('${s}','${form}','${doc}',${version});`;
    const update = `DO $$ DECLARE d rrw_document; r a_result; BEGIN SELECT * INTO STRICT d FROM rrw_document WHERE ref$='${doc}';
        d.date$:=d.date$+interval '1 day'; CALL a_call_save_obj(pg_temp.actor('${s2}'),r,d);
        IF r.failed THEN RAISE EXCEPTION '%',r.msg; END IF; END $$;`;
    await first.sql('BEGIN; '+request('rrw_document','exclusive',[{ref$:doc}]));
    await blocked('BEGIN; '+update+' ROLLBACK;');
    assert.equal(await first.sql(edit(s1,form1)),'acquired');
    assert.match(await second.sql(edit(s2,form2)),/locked for editing/);
    await second.sql(update);
    assert.match(await first.sql(edit(s1,form1)),/modified or deleted/);
    console.log('Waits confirmed by pg_blocking_pids:', confirmedWaits);
    console.log('PASS shared and exclusive keys, partial and whole locks, reverse batches, pre-read 10 → 3, recorder and nonperiodic writers (typed, JSON, editor and BeforeWrite key changes), and edit lease across sessions');
}

async function finish(failure) {
    const steps = [() => first.sql('ROLLBACK;'), () => second.sql('ROLLBACK;'), ...cleanup.reverse(),
        ...connections.map(connection => () => connection.close())];
    for (const step of steps) {
        try { await step(); }
        catch (error) { failure ??= error; }
    }
    if (failure) throw failure;
}
await checkLocks().then(() => finish(), error => finish(error));
