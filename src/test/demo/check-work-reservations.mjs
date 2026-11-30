// Test two concurrent saves against an isolated, freshly published work_ledger_verification database.
// Set PGHOST=127.0.0.1 and PGPORT to its dedicated port. Standard libpq variables supply credentials.
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {setTimeout as pause} from 'node:timers/promises';

async function main() {
    const host = process.env.PGHOST;
    const port = Number(process.env.PGPORT);
    assert.equal(host, '127.0.0.1', 'Use a dedicated loopback PostgreSQL instance');
    assert.ok(Number.isInteger(port) && port > 1024 && port < 65536 && port !== 5432, 'Specify the isolated cluster port');
    const args = ['-X', '-qAtw', '-v', 'ON_ERROR_STOP=1', '-h', host, '-p', String(port), '-d', 'work_ledger_verification'];
    function query(sql) {
        const result = spawnSync('psql', [...args, '-c', sql], {windowsHide: true, encoding: 'utf8'});
        assert.equal(result.status, 0, result.error?.message || result.stderr);
        return result.stdout.trim();
    }
    const setup = 'SET search_path=demo_typeser, pg_temp;';
    assert.equal(query(setup + 'SELECT count(*) FROM demo_feat_work_entry'), '0', 'Use a clean feature fixture');
    function post(kind, hours) {
        const selectIssue = kind === 'work$'
            ? "SELECT ref$ INTO STRICT line.sku$ FROM demo_sku WHERE predefined_name$='oats$';" : '';
        return `${setup}
DO $test$
DECLARE
    actor a_ctx;
    result a_result;
    entry demo_feat_work_entry;
    line demo_feat_work_line;
BEGIN
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    actor.real_user_ref := actor.current_user_ref;
    actor.site := a_runtime_site_ref(2::smallint);
    actor.is_debug := true;
    CALL a_set_user_context(actor);
    result.failed := false;
    SELECT ref$ INTO STRICT entry.warehouse$ FROM demo_warehouse WHERE predefined_name$='north$';
    SELECT ref$ INTO STRICT entry.kind$ FROM demo_feat_entry_kind WHERE predefined_name$='${kind}';
    ${selectIssue}
    entry.date$ := timestamp '2032-01-05';
    entry.posted$ := true;
    entry.target$ := 0; entry.total_hours$ := 0; entry.total_amount$ := 0;
    line.hours$ := ${hours}; line.rate$ := 0; line.amount$ := 0;
    entry.lines$ := ARRAY[line];
    CALL a_call_save_obj(actor, result, entry);
    IF result.failed THEN RAISE EXCEPTION 'Reservation refused: %', result.msg; END IF;
END $test$;`;
    }
    function openSession(name) {
        const processHandle = spawn('psql', args, {env: {...process.env, PGAPPNAME: name}, windowsHide: true, stdio: 'pipe'});
        const session = {processHandle, stdout: '', stderr: ''};
        processHandle.stdout.on('data', chunk => { session.stdout += chunk; });
        processHandle.stderr.on('data', chunk => { session.stderr += chunk; });
        session.done = new Promise((resolve, reject) => {
            processHandle.once('error', reject);
            processHandle.once('close', resolve);
        });
        return session;
    }
    async function waitFor(predicate, message) {
        const deadline = Date.now() + 10000;
        while (!predicate()) {
            if (Date.now() > deadline) throw new Error(message());
            await pause(50);
        }
    }
    query(post('allocation$', 3));
    const first = openSession('work_reservation_holder');
    let second;
    try {
        first.processHandle.stdin.write('BEGIN;\n' + post('work$', 2) + '\n\\echo SAVED\n');
        await waitFor(() => first.stdout.includes('SAVED'), () => 'First write did not finish: ' + first.stderr);
        second = openSession('work_reservation_waiter');
        second.processHandle.stdin.end('BEGIN;\n' + post('work$', 2) + '\nCOMMIT;\n');
        await waitFor(() => query(`SELECT EXISTS (SELECT FROM pg_stat_activity
            WHERE application_name = 'work_reservation_waiter' AND cardinality(pg_blocking_pids(pid)) > 0)`) === 't',
            () => 'Second writer did not wait for the first transaction: ' + second.stderr);
        first.processHandle.stdin.end('COMMIT;\n');
        assert.equal(await first.done, 0, first.stderr);
        assert.notEqual(await second.done, 0);
        assert.match(second.stderr, /Not enough allocated capacity/);
        const remaining = query(setup + `SELECT sum(CASE WHEN is_debit$ THEN hours$ ELSE -hours$ END),
            (SELECT count(*) FROM demo_feat_time) FROM demo_feat_capacity`);
        assert.match(remaining, /^1(?:\.0+)?\|1$/);
        console.log('PASS: 3 hours allocated, two concurrent 2-hour reservations, one accepted, one hour remaining');
    } finally {
        if (first.processHandle.exitCode === null) first.processHandle.kill();
        if (second && second.processHandle.exitCode === null) second.processHandle.kill();
    }
}
await main();
