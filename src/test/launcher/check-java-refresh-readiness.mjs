import assert from 'node:assert/strict';
import {javaRefresh} from '../../tooling/java-refresh.mjs';

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return {promise, resolve, reject};
}

async function flush() {
    for (let index = 0; index < 8; index++) await Promise.resolve();
}

function fixture() {
    const registry = {
        environments: {
            dev: {database: 'fixture_dev', authoringProfile: 'dev', authoringPort: 5002},
            qa: {database: 'fixture_qa', authoringProfile: 'local_qa', authoringPort: 5022},
            prod: {database: 'fixture_prod', authoringProfile: 'local_prod', authoringPort: 5012},
        },
        schemas: {empty: {targets: {dev: {}, qa: {}, prod: {}}}},
    };
    const calls = [];
    const responses = [];
    const timers = new Map();
    const delays = [];
    const cleared = [];
    let now = 0;
    let nextTimer = 0;
    let tokenCalls = 0;
    const io = {
        fetch(url, options) {
            calls.push({url, options});
            assert.ok(responses.length, 'Unexpected request/retry: fake fetch has no queued response');
            return responses.shift()(url, options);
        },
        setTimeout(callback, delay) {
            const id = ++nextTimer;
            delays.push(delay);
            timers.set(id, {callback, at: now + delay});
            return id;
        },
        clearTimeout(id) { cleared.push(id); timers.delete(id); },
    };
    function advance(ms) {
        now += ms;
        for (const [id, timer] of [...timers]) {
            if (timer.at <= now) { timers.delete(id); timer.callback(); }
        }
    }
    function identity(environment = 'dev') {
        const target = registry.environments[environment];
        return {environment, database: target.database, profile: target.authoringProfile, port: target.authoringPort};
    }
    function ready(value = identity()) {
        return {ok: true, status: 200, json: async () => value};
    }
    function run(args = ['java-refresh', 'dev'], getToken = () => 'fixture-token') {
        return javaRefresh(args, registry, () => { tokenCalls++; return getToken(); }, io);
    }
    function checkedGet() {
        assert.equal(calls.length, 1, 'No POST or retry before successful preflight');
        assert.equal(calls[0].url, 'http://localhost:5002/api/root/environment');
        assert.deepEqual(calls[0].options.headers, {'X-Deploy-Token': 'fixture-token'});
        assert.equal(calls[0].options.method, undefined); // Preserve implicit GET.
        assert.ok(calls[0].options.signal instanceof AbortSignal);
        assert.deepEqual(delays, [30_000]);
        assert.equal(timers.size, 0);
        assert.deepEqual(cleared, [1]);
        return calls[0].options.signal;
    }
    return {registry, calls, responses, timers, delays, cleared, advance, identity, ready, run, checkedGet,
        tokenCalls: () => tokenCalls};
}

async function check() {
    const passed = [];
    async function test(name, body) { await body(); passed.push(name); }

    await test('hanging headers abort after 30s even if fake fetch ignores abort', async () => {
        const f = fixture();
        f.responses.push(() => new Promise(() => {}));
        const result = f.run();
        const failure = assert.rejects(result, /Java environment check timed out after 30000 ms/);
        f.advance(29_999);
        assert.equal(f.calls.length, 1);
        assert.equal(f.calls[0].options.signal.aborted, false);
        f.advance(1);
        await failure;
        const signal = f.checkedGet();
        assert.equal(signal.aborted, true);
        assert.equal(signal.reason.message, 'Java environment check timed out after 30000 ms');
    });

    await test('header time and hanging JSON body share exactly one 30s budget', async () => {
        const f = fixture();
        const headers = deferred();
        let bodyReads = 0;
        f.responses.push(() => headers.promise);
        const result = f.run();
        const failure = assert.rejects(result, /timed out after 30000 ms/);
        f.advance(10_000);
        headers.resolve({ok: true, status: 200, json() { bodyReads++; return new Promise(() => {}); }});
        await flush();
        assert.equal(bodyReads, 1);
        f.advance(19_999);
        assert.equal(f.calls[0].options.signal.aborted, false);
        f.advance(1);
        await failure;
        assert.equal(f.checkedGet().aborted, true);
    });

    await test('late headers after timeout never cause a POST', async () => {
        const f = fixture();
        const headers = deferred();
        f.responses.push(() => headers.promise);
        const result = f.run();
        const failure = assert.rejects(result, /timed out/);
        f.advance(30_000);
        await failure;
        headers.resolve(f.ready());
        await flush();
        assert.equal(f.checkedGet().aborted, true);
    });

    await test('HTTP failure does not read JSON or issue POST', async () => {
        const f = fixture();
        f.responses.push(async () => ({ok: false, status: 503, json() { assert.fail('Do not parse failed readiness'); }}));
        await assert.rejects(f.run(), /Java environment check failed: HTTP 503/);
        assert.equal(f.checkedGet().aborted, false);
    });

    for (const stage of ['fetch', 'json']) await test(`${stage} error identity is preserved without retry`, async () => {
        const f = fixture();
        const error = stage === 'json' ? new SyntaxError('fixture malformed JSON') : new Error('fixture connect failure');
        f.responses.push(async () => {
            if (stage === 'fetch') throw error;
            return {ok: true, status: 200, async json() { throw error; }};
        });
        await assert.rejects(f.run(), value => value === error);
        assert.equal(f.checkedGet().aborted, false);
    });

    for (const key of ['environment', 'database', 'profile', 'port']) await test(`identity ${key} mismatch blocks POST`, async () => {
        const f = fixture();
        const identity = f.identity();
        identity[key] = key === 'port' ? 9999 : 'different';
        f.responses.push(async () => f.ready(identity));
        await assert.rejects(f.run(), /Java target differs from the registered environment: dev \/ fixture_dev \/ dev/);
        assert.equal(f.checkedGet().aborted, false);
    });

    for (const token of ['', undefined, 123]) await test(`invalid token ${String(token)} blocks all IO`, async () => {
        const f = fixture();
        await assert.rejects(f.run(undefined, () => token), /local deployment token is unavailable/);
        assert.equal(f.tokenCalls(), 1);
        assert.deepEqual(f.calls, []);
        assert.deepEqual(f.delays, []);
    });

    await test('token-provider failure remains original and performs no IO', async () => {
        const f = fixture();
        const error = new Error('fixture token unavailable');
        await assert.rejects(f.run(undefined, () => { throw error; }), value => value === error);
        assert.deepEqual(f.calls, []);
        assert.deepEqual(f.delays, []);
    });

    for (const args of [
        ['bad-action', 'dev'], ['java-refresh', 'absent'], ['java-refresh', 'dev', 'empty', 'extra'],
        ['delete-schema', 'prod', 'empty'], ['delete-schema', 'dev', 'unknown'],
    ]) await test(`argument/registry guard ${args.join('/')} precedes token and IO`, async () => {
        const f = fixture();
        await assert.rejects(f.run(args), /Expected java-refresh|Name a registered/);
        assert.equal(f.tokenCalls(), 0);
        assert.deepEqual(f.calls, []);
        assert.deepEqual(f.delays, []);
    });

    for (const [action, environment, operation] of [
        ['java-refresh', 'dev', 'refresh-java'], ['delete-schema', 'dev', 'delete-local-schema'],
        ['delete-schema', 'qa', 'delete-qa-schema'],
    ]) await test(`successful ${operation}: unchanged POST after timer cleanup`, async () => {
        const f = fixture();
        f.responses.push(async () => f.ready(f.identity(environment)));
        f.responses.push(async (url, options) => {
            assert.equal(f.timers.size, 0);
            assert.deepEqual(f.cleared, [1]);
            assert.deepEqual(options, {method: 'POST', headers: {'X-Deploy-Token': 'fixture-token'}});
            const target = f.registry.environments[environment];
            assert.equal(url, `http://localhost:${target.authoringPort}/api/dev/${operation}` + (action === 'delete-schema' ? '?schema=empty' : ''));
            return {ok: true, status: 200, json: async () => ({ok: 1, entry_points: 8, schema: 'empty', database: target.database})};
        });
        const message = await f.run([action, environment, ...(action === 'delete-schema' ? ['empty'] : [])]);
        assert.equal(f.calls.length, 2);
        assert.deepEqual(f.delays, [30_000]);
        assert.equal(f.calls[0].options.signal.aborted, false);
        assert.equal(message, action === 'java-refresh' ? 'Java refreshed on http://localhost:5002; entry points: 8'
            : `Deleted ${f.registry.environments[environment].database}/empty through Java on http://localhost:${f.registry.environments[environment].authoringPort}`);
        f.advance(60_000);
        assert.equal(f.calls[0].options.signal.aborted, false);
    });

    await test('GET deadline never becomes a deadline for pending POST', async () => {
        const f = fixture();
        const post = deferred();
        f.responses.push(async () => f.ready());
        f.responses.push(() => post.promise);
        const result = f.run();
        await flush();
        assert.equal(f.calls.length, 2);
        assert.equal(f.timers.size, 0);
        assert.equal(f.calls[1].options.signal, undefined);
        f.advance(60_000);
        post.resolve({ok: true, status: 200, json: async () => ({ok: 1, entry_points: 8})});
        assert.equal(await result, 'Java refreshed on http://localhost:5002; entry points: 8');
        assert.equal(f.calls[0].options.signal.aborted, false);
    });

    for (const stage of ['fetch', 'json', 'http', 'schema', 'database']) await test(`POST ${stage} failure keeps existing behavior`, async () => {
        const f = fixture();
        const error = new Error('fixture POST failure');
        f.responses.push(async () => f.ready(f.identity('qa')));
        f.responses.push(async () => {
            if (stage === 'fetch') throw error;
            return {ok: stage !== 'http', status: stage === 'http' ? 409 : 200, async json() {
                if (stage === 'json') throw error;
                return {ok: 1, schema: stage === 'schema' ? 'wrong' : 'empty', database: stage === 'database' ? 'wrong' : 'fixture_qa'};
            }};
        });
        await assert.rejects(f.run(['delete-schema', 'qa', 'empty']), value => {
            if (stage === 'fetch' || stage === 'json') return value === error;
            return stage === 'http' ? /Java delete-qa-schema failed: HTTP 409/.test(value.message)
                : /Reset returned an unexpected database\/schema/.test(value.message);
        });
        assert.equal(f.calls.length, 2);
        assert.equal(f.calls[1].options.signal, undefined);
        assert.equal(f.timers.size, 0);
        assert.deepEqual(f.cleared, [1]);
    });

    console.log(JSON.stringify({status: 'PASS', cases: passed.length, names: passed,
        io: 'Fake fetch/abort/timers only; no requests, listeners, subprocesses, database or commands executed'}));
}

await check();
