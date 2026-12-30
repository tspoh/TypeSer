import assert from 'node:assert/strict';
import {session} from './register-test-session.mjs';
import {setTimeout as delay} from 'node:timers/promises';

const setup = `
SET search_path=demo_typeser,pg_temp;
SET statement_timeout='15s';
DO $$ BEGIN IF current_database()<>'register_auxiliary_verification' THEN RAISE EXCEPTION 'Expected a disposable database'; END IF; END $$;
CREATE PROCEDURE pg_temp.post_pair(doc uuid, warehouse text, reversed boolean, amount numeric) LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx; result a_result; rows demo_sku_stock[] := '{}'; movement demo_sku_stock;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    ctx.real_user_ref := ctx.current_user_ref; ctx.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(ctx);
    movement.recorder$:=doc; movement.active$:=true; movement.is_debit$:=true; movement.period$:=timestamp '2036-02-01';
    SELECT ref$ INTO STRICT movement.warehouse$ FROM demo_warehouse WHERE predefined_name$=warehouse;
    IF amount IS NOT NULL THEN
        FOR movement.sku$ IN SELECT ref$ FROM demo_sku WHERE predefined_name$ IN ('carton$','tea$')
            ORDER BY CASE WHEN reversed THEN -code$ ELSE code$ END LOOP
            movement.rn$:=cardinality(rows)+1; movement.quantity$:=amount; rows:=array_append(rows,movement);
        END LOOP;
    END IF;
    result.failed:=false;
    CALL a_call_save_register_set(ctx,result,doc,rows,'replace');
    IF result.failed THEN RAISE EXCEPTION 'Recorder write failed: %',result.msg; END IF;
END $$;`;
const connections = [session(),session(),session()];
const [first, second, observer] = connections;
const recorders = [];
const balances = `SELECT string_agg(total::text, ',' ORDER BY sku, warehouse) FROM (
    SELECT s.predefined_name$ AS sku, w.predefined_name$ AS warehouse, coalesce(b.quantity$,0)::numeric AS total
    FROM demo_sku s CROSS JOIN demo_warehouse w LEFT JOIN demo_sku_stock$balance b ON b.sku$=s.ref$ AND b.warehouse$=w.ref$
    WHERE s.predefined_name$ IN ('carton$','tea$') AND w.predefined_name$ IN ('north$','south$')) amounts;`;

// The installed fixture redirects the warehouse in its published BeforeWrite and
// checks the resulting balance in OnWrite. Each run owns these UUIDs and warehouse names.
async function checkRecorderTriggers(commitWhileBlocked) {
    const ids = await observer.sql("SELECT a_uuid_v7(right(id,4)) FROM a_type_map CROSS JOIN generate_series(1,5) WHERE type_name='rrw_document' AND t_typ='t';");
    const [seed, winner, loser, unchanged, moved] = ids.split('\n');
    for (const id of [seed,winner,loser,unchanged,moved]) assert.match(id,/^[0-9a-f-]{36}$/);
    const rrwDocs = [seed,winner,loser,unchanged,moved];
    await observer.sql(`INSERT INTO rrw_document("ref$","code$","date$","version$","is_deleted$")
        SELECT id, 73000 + ord, timestamp '2041-05-01', 1, false
        FROM unnest(ARRAY[${rrwDocs.map(id=>`'${id}'`).join(',')}]::uuid[]) WITH ORDINALITY AS t(id, ord);`);
    const a = 'RRW-'+seed, b = 'RRW-'+winner;
    const setupTrigger = `CREATE PROCEDURE pg_temp.rrw_post(doc uuid, original text, destination text, qty integer, debit boolean,
        expected text DEFAULT NULL) LANGUAGE plpgsql AS $body$
    DECLARE ctx a_ctx; result a_result; movement rrw_stock; rows rrw_stock[]:='{}'; messages text[];
    BEGIN
        SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
        ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(1::smallint); CALL a_set_user_context(ctx);
        IF qty IS NOT NULL THEN
            movement.recorder$:=doc; movement.rn$:=1; movement.active$:=true; movement.is_debit$:=debit; movement.period$:=timestamp '2041-05-01';
            movement.warehouse$:=original; movement.quantity$:=qty; rows:=ARRAY[movement];
        END IF;
        CALL a_call_save_register_set(ctx,result,doc,rows,'replace',jsonb_build_object('warehouse',destination));
        SELECT array_agg(substr(m,3)::jsonb->>'text') INTO messages FROM unnest(result.msg) m WHERE left(m,2)='e:';
        IF expected IS NULL AND result.failed OR expected IS NOT NULL AND
            (result.failed IS NOT TRUE OR messages IS DISTINCT FROM ARRAY[expected]) THEN RAISE EXCEPTION 'Unexpected write result: %', result.msg; END IF;
    END $body$;`;
    await Promise.all(connections.map(connection=>connection.sql(setupTrigger)));
    const post = (doc, origin, dest, qty, debit=true, expectNegative=false) =>
        `CALL pg_temp.rrw_post('${doc}','${origin}','${dest}',${qty ?? 'NULL'},${debit},${expectNegative ? "'Negative stock'" : 'NULL'});`;
    const balance = dest => observer.sql(`SELECT coalesce((SELECT quantity$ FROM rrw_stock$balance WHERE warehouse$='${dest}'),0);`);
    try {
        await observer.sql(post(seed, 'input', a, 10));
        await first.sql('BEGIN; '+post(winner, 'different-input', a, 7, false));
        await Promise.all([second.sql(post(loser, 'other-input', a, 5, false, true)),
            commitWhileBlocked(post(unchanged,'input',b,3))]);
        assert.equal(await balance(a),'3');
        assert.equal(await balance(b),'3');
        assert.equal(await observer.sql(`SELECT count(*) FROM rrw_stock WHERE recorder$='${loser}';`),'0');
        // Replacing two sets in opposite directions takes both old and final dimension locks in the same order.
        await observer.sql(post(winner,'input',a,null));
        await observer.sql(post(moved,'input',a,4));
        await first.sql('BEGIN; '+post(moved,'input',b,4));
        await Promise.all([second.sql(post(unchanged,'input',a,3)),commitWhileBlocked()]);
        assert.equal(await balance(a),'13');
        assert.equal(await balance(b),'4');
        // Both connections keep using the published dispatcher. Restore the original
        // handler before committing so no other session ever sees the test procedure.
        await first.sql(`BEGIN;
            ALTER PROCEDURE event_rrw_stock$balance(a_ctx,a_result,a_register_on_write_ctx,anyarray,anyarray,anyarray) RENAME TO rrw_commit_balance;
            CREATE PROCEDURE event_rrw_stock$balance(ctx a_ctx, INOUT result a_result, INOUT w a_register_on_write_ctx, IN old_rows anyarray, IN stored_rows anyarray, INOUT memory_rows anyarray)
            LANGUAGE plpgsql AS $hook$
            DECLARE movements rrw_turnover[];
            BEGIN
                CALL rrw_commit_balance(ctx,result,w,old_rows,stored_rows,memory_rows);
                IF result.failed THEN RETURN; END IF;
                SELECT array_agg(jsonb_populate_record(NULL::rrw_turnover,to_jsonb(s))) FROM unnest(stored_rows) s
                    INTO movements;
                CALL a_call_save_register_set(ctx,result,w.recorder,movements,'replace');
            END $hook$;
            ${post(loser,'input',a,2)}`);
        const nestedState = `SELECT (SELECT count(*) FROM rrw_stock WHERE recorder$='${loser}'),
            (SELECT count(*) FROM rrw_turnover WHERE recorder$='${loser}');`;
        assert.equal(await observer.sql(nestedState),'0|0');
        await first.sql(`DROP PROCEDURE event_rrw_stock$balance(a_ctx,a_result,a_register_on_write_ctx,anyarray,anyarray,anyarray);
            ALTER PROCEDURE rrw_commit_balance(a_ctx,a_result,a_register_on_write_ctx,anyarray,anyarray,anyarray) RENAME TO event_rrw_stock$balance;
            COMMIT;`);
        assert.equal(await observer.sql(nestedState),'1|1');
        assert.equal(await observer.sql(`SELECT quantity$ FROM rrw_turnover$turnover WHERE warehouse$='${a}';`),'2');
    } finally {
        await Promise.allSettled([first.sql('ROLLBACK;'),second.sql('ROLLBACK;')]);
        await observer.sql(`DO $cleanup$ DECLARE ctx a_ctx; r a_result; rows rrw_turnover[]:='{}'; BEGIN
            SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
            ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(1::smallint); CALL a_set_user_context(ctx);
            CALL a_call_save_register_set(ctx,r,'${loser}',rows,'replace');
            IF r.failed THEN RAISE EXCEPTION 'Cannot clean up nested record set: %',r.msg; END IF;
        END $cleanup$;`);
        for (const doc of [winner,loser,moved,unchanged,seed]) await observer.sql(post(doc,'input',a,null));
        await observer.sql(`DELETE FROM rrw_document WHERE "ref$" IN (${rrwDocs.map(id=>`'${id}'`).join(',')});`);
    }
}

try {
    await Promise.all(connections.map(c => c.sql(setup)));
    for (let i=0; i<3; i++) {
        const id = await observer.sql("SELECT a_uuid_v7(right(id,4)) FROM a_type_map WHERE type_name='demo_purchase_receipt' AND t_typ='t';");
        assert.match(id, /^[a-f0-9-]{36}$/);
        recorders.push(id);
    }
    const [a,b,c] = recorders;
    await observer.sql(`INSERT INTO demo_purchase_receipt
        SELECT (jsonb_populate_record(d.row, jsonb_build_object('ref$', t.id, 'code$', 'RCONC-' || t.ord,
            'predefined_name$', NULL, 'posted$', false, 'is_deleted$', false, 'version$', 0))).*
        FROM (SELECT d AS row FROM demo_purchase_receipt d LIMIT 1) d
        CROSS JOIN unnest(ARRAY[${recorders.map(id=>`'${id}'`).join(',')}]::uuid[]) WITH ORDINALITY AS t(id, ord);`);
    const firstPid = Number(await first.sql('SELECT pg_backend_pid();'));
    const secondPid = Number(await second.sql('SELECT pg_backend_pid();'));
    async function commitWhileSecondWaits(independentWrite) {
        const deadline = Date.now() + 8000;
        while (await observer.sql(`SELECT ${firstPid}=ANY(pg_blocking_pids(${secondPid}));`) !== 't') {
            assert.ok(Date.now() < deadline, 'Expected the second writer to wait for the first');
            await delay(30);
        }
        if (independentWrite) await observer.sql(independentWrite);
        await first.sql('COMMIT;');
    }
    const initial = (await observer.sql(balances)).split(',').map(Number);
    await first.sql(`BEGIN; CALL pg_temp.post_pair('${a}','north$',false,2);`);
    await Promise.all([
        second.sql(`CALL pg_temp.post_pair('${b}','north$',true,3);`),
        commitWhileSecondWaits(`SET lock_timeout='2s'; CALL pg_temp.post_pair('${c}','south$',true,7);`),
    ]);
    assert.deepEqual((await observer.sql(balances)).split(',').map(Number), initial.map((n,i) => n+(i%2 ? 7 : 5)));
    await first.sql(`BEGIN; CALL pg_temp.post_pair('${a}','south$',true,9); ROLLBACK;`);
    assert.deepEqual((await observer.sql(balances)).split(',').map(Number), initial.map((n,i) => n+(i%2 ? 7 : 5)));
    await first.sql(`BEGIN; CALL pg_temp.post_pair('${a}','south$',false,11);`);
    await Promise.all([
        second.sql(`CALL pg_temp.post_pair('${a}','north$',true,13);`),
        commitWhileSecondWaits(),
    ]);
    assert.deepEqual((await observer.sql(balances)).split(',').map(Number), initial.map((n,i) => n+(i%2 ? 7 : 16)));
    if (process.argv.includes('--recorder-triggers')) {
        // The recorder fixture can also be published separately from the stock demo.
        const schema = process.argv.find(arg => arg.startsWith('--recorder-schema='))?.slice('--recorder-schema='.length) ?? 'demo_typeser';
        assert.match(schema, /^[a-z][a-z0-9_]*$/);
        try {
            await Promise.all(connections.map(c => c.sql(`SET search_path="${schema}",pg_temp;`)));
            await checkRecorderTriggers(commitWhileSecondWaits);
        } finally {
            await Promise.all(connections.map(c => c.sql('SET search_path=demo_typeser,pg_temp;')));
        }
        console.log('PASS redirected dimensions, serialized spending, losing transaction rolled back, opposite warehouse transfers and atomic visibility of nested writes');
    }
    console.log('PASS overlapping keys, independent warehouse, opposite key order, rollback and concurrent replacements of one recorder');
} finally {
    first.close();
    second.close();
    try {
        for (const id of recorders) await observer.sql(`CALL pg_temp.post_pair('${id}','north$',false,NULL);`);
        if (recorders.length) {
            await observer.sql(`DELETE FROM demo_purchase_receipt WHERE "ref$" IN (${recorders.map(id=>`'${id}'`).join(',')});`);
        }
    } finally { observer.close(); }
}
