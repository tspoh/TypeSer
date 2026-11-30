import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';

// The standard libpq environment selects the server. Only this disposable database is accepted.
function session() {
    const child = spawn('psql', ['-X', '-qAtw', '-v', 'ON_ERROR_STOP=1', '-d', 'register_auxiliary_verification'],
        {stdio: ['pipe','pipe','pipe'], windowsHide: true});
    let pending;
    let errors = '';
    let ended;
    child.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk; });
    function fail(error) {
        ended = error;
        pending?.reject(error);
        pending = undefined;
    }
    child.on('error', fail);
    child.on('close', code => fail(new Error(errors || 'psql closed with ' + code)));
    createInterface({input: child.stdout}).on('line', line => {
        if (!pending) return;
        if (line === 'register_command_end') {
            const command = pending;
            pending = undefined;
            command.resolve(command.lines.join('\n'));
        } else pending.lines.push(line);
    });
    return {
        sql(statement) {
            if (ended) return Promise.reject(ended);
            assert.ok(!pending, 'One command at a time per connection');
            return new Promise((resolve, reject) => {
                pending = {lines: [], resolve, reject};
                child.stdin.write(statement + '\n\\echo register_command_end\n');
            });
        },
        close() { child.stdin.end(); },
    };
}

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

try {
    await Promise.all(connections.map(c => c.sql(setup)));
    for (let i=0; i<3; i++) {
        const id = await observer.sql("SELECT a_uuid_v7(right(id,4)) FROM a_type_map WHERE type_name='demo_stock_document' AND t_typ='t';");
        assert.match(id, /^[a-f0-9-]{36}$/);
        recorders.push(id);
    }
    const [a,b,c] = recorders;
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
    console.log('PASS overlapping keys, independent warehouse, opposite key order, rollback and concurrent replacements of one recorder');
} finally {
    first.close();
    second.close();
    try {
        for (const id of recorders) await observer.sql(`CALL pg_temp.post_pair('${id}','north$',false,NULL);`);
    } finally { observer.close(); }
}
