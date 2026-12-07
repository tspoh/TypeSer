import {devClassSourcePlugin} from '../../../tooling/vite-dev-class-source.ts';
import {readFileSync} from "node:fs";
import {dirname, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {build} from 'vite';

function decimalUnits(value, scale) {
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
    if (!match || (match[3]?.length ?? 0) > scale) throw new Error(`Invalid scale-${scale} decimal: ${value}`);
    const whole = BigInt(match[2]);
    const fraction = BigInt((match[3] ?? "").padEnd(scale, "0") || "0");
    const units = whole * 10n ** BigInt(scale) + fraction;
    return match[1] ? -units : units;
}

function decimalText(units, scale) {
    const sign = units < 0n ? "-" : "";
    const absolute = units < 0n ? -units : units;
    const divisor = 10n ** BigInt(scale);
    return `${sign}${absolute / divisor}.${String(absolute % divisor).padStart(scale, "0")}`;
}

function assertEqual(actual, expected, label, passed) {
    if (actual !== expected) throw new Error(`${label}: expected ${expected}, got ${actual}`);
    passed.push(label);
}

function stockRows(manifest) {
    return manifest.documents.flatMap(document => {
        const fields = document.fields;
        if (!fields["register_stock_enabled$"]) return [];
        const rows = [{
            document: document.id, period: fields["register_period$"], posted: fields["posted$"],
            active: fields["register_active$"], receipt: fields["register_is_debit$"],
            product: fields["register_product$"], warehouse: fields["register_warehouse$"],
            quantity: fields["register_quantity$"], amount: fields["total$"],
        }];
        if (fields["register_second_enabled$"]) rows.push({
            document: document.id, period: fields["register_period$"], posted: fields["posted$"],
            active: fields["register_second_active$"], receipt: fields["register_second_is_debit$"],
            product: fields["register_second_product$"], warehouse: fields["register_second_warehouse$"],
            quantity: fields["register_second_quantity$"], amount: fields["register_second_amount$"],
        });
        return rows;
    });
}

function stockBalance(rows, product, warehouse, at, inclusive = true) {
    let quantity = 0n;
    let amount = 0n;
    for (const row of rows) {
        if (!row.posted || !row.active || row.product !== product || row.warehouse !== warehouse) continue;
        if (at && (row.period > at || (row.period === at && !inclusive))) continue;
        const sign = row.receipt ? 1n : -1n;
        quantity += sign * decimalUnits(row.quantity, 3);
        amount += sign * decimalUnits(row.amount, 2);
    }
    return {quantity: decimalText(quantity, 3), amount: decimalText(amount, 2)};
}

function salesRows(manifest) {
    return manifest.documents.flatMap(document => {
        const fields = document.fields;
        if (!fields["register_sales_enabled$"]) return [];
        const rows = [{
            period: fields["register_period$"], posted: fields["posted$"], active: fields["register_active$"],
            product: fields["register_product$"], customer: fields["register_customer$"],
            quantity: fields["register_quantity$"], amount: fields["total$"],
        }];
        if (fields["register_second_enabled$"]) rows.push({
            period: fields["register_period$"], posted: fields["posted$"], active: fields["register_second_active$"],
            product: fields["register_second_product$"], customer: fields["register_second_customer$"],
            quantity: fields["register_second_quantity$"], amount: fields["register_second_amount$"],
        });
        return rows;
    });
}

function turnover(rows, product, customer, begin, end, grouping) {
    const groups = new Map();
    for (const row of rows) {
        if (!row.posted || !row.active || row.product !== product || row.customer !== customer ||
            row.period < begin || row.period > end) continue;
        const key = grouping === "month" ? row.period.slice(0, 7)
            : grouping === "day" ? row.period.slice(0, 10) : "all";
        const value = groups.get(key) ?? {quantity: 0n, amount: 0n};
        value.quantity += decimalUnits(row.quantity, 3);
        value.amount += decimalUnits(row.amount, 2);
        groups.set(key, value);
    }
    return [...groups].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
        .map(([period, value]) => ({period, quantity: decimalText(value.quantity, 3),
            amount: decimalText(value.amount, 2)}));
}

function checkBalance(actual, expected, label, passed) {
    assertEqual(actual.quantity, expected["quantity$"], `${label} quantity`, passed);
    assertEqual(actual.amount, expected["amount$"], `${label} amount`, passed);
}

async function main() {
    const manifestPath = resolve(dirname(fileURLToPath(import.meta.url)),
        "../../fixtures/register-expected-vectors.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const browserManifestPath = resolve(dirname(fileURLToPath(import.meta.url)),
        "../../fixtures/register-observation-vectors.json");
    const browserManifest = JSON.parse(readFileSync(browserManifestPath, "utf8"));
    if (JSON.stringify(manifest) !== JSON.stringify(browserManifest)) {
        throw new Error("Browser fixture and documented manifest differ");
    }
    const passed = [];
    const unique = (values, label) => {
        assertEqual(new Set(values).size, values.length, label, passed);
    };
    unique(manifest.documents.map(document => document.fields["number$"]), "Unique fixture document numbers");
    const posted = manifest.documents.filter(document => document.fields["posted$"]);
    const infoKeys = posted.filter(document => document.fields["register_info_enabled$"])
        .flatMap(document => [document.fields["number$"],
            ...(document.fields["register_second_enabled$"] ? [document.fields["register_second_info_key$"]] : [])]);
    unique(infoKeys, "No initial nonperiodic information key collision");
    const prices = posted.flatMap(document => {
        const fields = document.fields;
        return [{document, row: 1, product: fields["register_product$"], kind: fields["register_price_kind$"]},
            ...(fields["register_second_enabled$"] ? [{document, row: 2,
                product: fields["register_second_product$"], kind: fields["register_second_price_kind$"]}] : [])];
    });
    unique(prices.filter(price => price.document.fields["register_price_second_enabled$"])
        .map(price => `${price.document.fields["register_period$"]}|${price.product}|${price.kind}`),
    "No initial second-period price collision");
    unique(prices.filter(price => price.document.fields["register_price_day_enabled$"])
        .map(price => `${price.document.fields["register_period$"].slice(0, 10)}|${price.product}`),
    "No initial day-period price collision");
    const positionTie = prices.filter(price => price.document.fields["register_price_position_enabled$"] &&
        price.product === manifest.symbols.product_a && price.document.fields["register_period$"] === "2026-02-01T09:00:00.000Z");
    assertEqual(positionTie.length, 2, "Two recorder-position rows share time and dimension", passed);
    const stock = stockRows(manifest);
    const sales = salesRows(manifest);
    const expected = manifest.expected;
    const product = manifest.symbols.product_a;
    const warehouse1 = manifest.symbols.warehouse_1;
    const warehouse2 = manifest.symbols.warehouse_2;
    const customer = manifest.symbols.customer_1;

    checkBalance(stockBalance(stock, product, warehouse1), expected.stock_a_w1_current,
        "Current balance", passed);
    checkBalance(stockBalance(stock, product, warehouse1, expected.stock_a_w1_after_r1_before_r2.at),
        expected.stock_a_w1_after_r1_before_r2, "Historical balance", passed);
    const changedR1 = stock.map(row => row.document === "R1" && row.product === product
        ? {...row, quantity: "12.000", amount: "120.00"} : row);
    checkBalance(stockBalance(changedR1, product, warehouse1), expected.after_r1_repost_12_120,
        "R1 replace", passed);
    const unpostedE1 = changedR1.map(row => row.document === "E1" ? {...row, posted: false} : row);
    checkBalance(stockBalance(unpostedE1, product, warehouse1), expected.after_e1_unpost,
        "E1 unpost", passed);
    checkBalance(stockBalance(changedR1, product, warehouse1), expected.after_r1_repost_12_120,
        "E1 repost", passed);
    const movedR2 = changedR1.map(row => row.document === "R2" ? {...row, warehouse: warehouse2} : row);
    checkBalance(stockBalance(movedR2, product, warehouse1), expected.after_r2_warehouse_move.warehouse_1,
        "R2 move old analysis", passed);
    checkBalance(stockBalance(movedR2, product, warehouse2), expected.after_r2_warehouse_move.warehouse_2,
        "R2 move new analysis", passed);

    const begin = "2026-01-01T00:00:00.000Z";
    const end = "2026-02-28T23:59:59.999Z";
    const monthly = turnover(sales, product, customer, begin, end, "month");
    assertEqual(monthly.length, 2, "Monthly turnover row count", passed);
    checkBalance(monthly[0], expected.sales_a_c1_january, "January turnover", passed);
    checkBalance(monthly[1], expected.sales_a_c1_february, "February turnover", passed);
    const daily = turnover(sales, product, customer, begin, end, "day");
    assertEqual(daily.length, 2, "Daily turnover row count", passed);
    checkBalance(daily[0], expected.sales_a_c1_january, "January day turnover", passed);
    checkBalance(daily[1], expected.sales_a_c1_february, "February day turnover", passed);
    const all = turnover(sales, product, customer, begin, end, "none");
    assertEqual(all.length, 1, "Ungrouped turnover row count", passed);
    checkBalance(all[0], expected.sales_a_c1_both, "Ungrouped turnover", passed);
    assertEqual(stock.filter(row => row.document === "R1").length, 2,
        "Two stock rows under R1", passed);
    assertEqual(stockBalance(stock, product, warehouse2).quantity, "0.000",
        "Control analysis does not affect product A", passed);
    const arithmetic = {status: 'PASS', level: 'ISOLATED_REPRO', checks: passed};
    const root = await fs.realpath(resolve(dirname(fileURLToPath(import.meta.url)), '../../../..'));
    assert.equal(await fs.realpath(process.cwd()), root, 'Run from this explicit checkout');
    const args = process.argv.slice(2), before = args[0] === '--capture-before';
    assert.ok(args.length === 0 || args.length === 1 && (before || args[0].startsWith('--baseline=')), 'Only source-check evidence options accepted');
    const hash = bytes => createHash('sha256').update(bytes).digest('hex');
    async function physical(file, exists = true) {
        assert.ok(path.resolve(file).startsWith(root + path.sep));
        let at = exists ? file : path.dirname(file);
        while (at !== root) {
            assert.ok(!(await fs.lstat(at)).isSymbolicLink(), 'No linked input/output');
            assert.equal(await fs.realpath(at), at); at = path.dirname(at);
        }
        return file;
    }
    const base = path.join(root, '.local/verification');
    await fs.mkdir(base, {recursive: true}); await physical(base);
    const directory = await fs.mkdtemp(path.join(base, 'register-compiler spaces-'));
    const phase = before ? 'before' : 'after';
    const report = {status: 'RUNNING', phase, directory, arithmetic, checks: [], compilerExecuted: false,
        builderExecuted: false, sqlExecuted: false, networkAttempts: 0, liveOperations: false};
    async function write(relative, value) {
        const file = path.resolve(directory, relative); assert.ok(file.startsWith(directory + path.sep));
        await fs.mkdir(path.dirname(file), {recursive: true}); await physical(file, false);
        await fs.writeFile(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n', {flag: 'wx'});
    }
    function check(value, label) {assert.ok(value, label);report.checks.push(label);}
    function same(a, b, label) {assert.deepEqual(a, b, label);report.checks.push(label);}
    function quoted(value) {return '"' + value.replaceAll('"', '""') + '"';}
    function fnv(sql) {
        let result = 14695981039346656037n;
        for (let i = 0; i < sql.length; i++) result = BigInt.asUintN(64, (result ^ BigInt(sql.charCodeAt(i))) * 1099511628211n);
        return 'a_rq_shape_' + result.toString(16).padStart(16, '0');
    }
    function context() {
        const document = {nodeType: 9, addEventListener() {}, removeEventListener() {}};
        function element(tag = 'div') {return {nodeType: 1, tagName: tag.toUpperCase(), nodeName: tag.toUpperCase(), ownerDocument: document,
            style: {}, setAttribute() {}, removeAttribute() {}, addEventListener() {}, removeEventListener() {}, appendChild() {}, removeChild() {},
            classList: {add() {}, remove() {}, contains() {return false;}, toggle() {}}};}
        const rootElement = element();document.body = element('body');document.documentElement = element('html');document.createElement = element;
        document.getElementById = id => {assert.equal(id, 'root');return rootElement;};
        const window = {document, location: new URL('http://fixture.invalid/'), addEventListener() {}, removeEventListener() {}, open() {}, close() {},
            getComputedStyle() {return {};}, navigator: {userAgent: 'source-only'}, matchMedia() {return {matches: false, addEventListener() {}, removeEventListener() {}};}};
        document.defaultView = window;
        const storage = {getItem() {return null;}, setItem() {}, removeItem() {}};
        const module = {exports: {}};
        const sandbox = vm.createContext({window, self: window, document, navigator: window.navigator, module, exports: module.exports,
            sessionStorage: storage, localStorage: storage, console, URL, URLSearchParams, TextEncoder, TextDecoder, AbortController,
            Blob, performance, crypto: globalThis.crypto, setTimeout, clearTimeout, queueMicrotask, Response,
            fetch() {report.networkAttempts++;throw new Error('Network forbidden in register compiler fixture');}});
        return {sandbox, module};
    }
    const inputs = {};
    try {
        for (const relative of ['src/test/runtime/query/check-register-oracle.mjs', 'src/test/fixtures/register-compiler-metadata.ts',
            'src/platform/configurator/register-query-compiler.ts', 'src/test/fixtures/register-expected-vectors.json',
            'src/test/fixtures/register-observation-vectors.json', 'package.json', 'package-lock.json', 'tsconfig.json']) {
            inputs[relative] = hash(await fs.readFile(await physical(path.join(root, relative))));
        }
        await write('input-manifest.json', inputs);
        if (before) assert.equal(inputs['src/platform/configurator/register-query-compiler.ts'],
            '906e771f92cfe3e42d55e82fceb8a891776e57fb4bf00b148b2cd4511b128050', 'Before capture uses the reviewed old compiler');
        const built = await build({root, configFile: false, envFile: false, plugins: [], logLevel: 'error',
            plugins: [devClassSourcePlugin({sourceRoot:root,ideaProject:'register-oracle'}).plugin],
            resolve: {alias: [{find: 'src', replacement: path.join(root, 'src')}]},
            define: {__IS_DEV__: '1', __DEV_TOKEN__: '"register-compiler-fixture"', 'import.meta.env.TYPESER_ENVIRONMENT': '"dev"', 'process.env.NODE_ENV': '"production"'},
            build: {write: false, minify: false, target: 'esnext', rolldownOptions: {output: {codeSplitting: false}}, lib: {entry: path.join(root, 'src/test/fixtures/register-compiler-metadata.ts'), formats: ['cjs']}}});
        const chunks = [built].flat().flatMap(item => item.output).filter(item => item.type === 'chunk' && item.isEntry);
        assert.equal(chunks.length, 1);const code = chunks[0].code;
        await write('bundle-evidence.json', {sha256: hash(code), bytes: Buffer.byteLength(code), mode: 'CJS in-memory; no bundle output file'});
        function execute(schema, variant = 'positive') {
            const {sandbox, module} = context();vm.runInContext(code, sandbox, {timeout: 30000});
            return JSON.parse(JSON.stringify(module.exports.runRegisterCompilerFixture$(schema, variant)));
        }
        function shapeInput(fn, schema) {
            const local = name => before ? quoted(schema) + '.' + quoted(name) : quoted(name);
            const marker = ', shape ' + local(fn.discriminatorName);
            const end = fn.sql.indexOf(') RETURNS SETOF '), at = fn.sql.indexOf(marker);
            check(at > 0 && at < end && at + marker.length === end, 'Exactly trailing discriminator header argument');
            check(fn.sql.indexOf(marker, at + marker.length) === -1, 'Unique header discriminator insertion');
            const input = fn.sql.slice(0, at) + fn.sql.slice(at + marker.length);
            same(fnv(input), fn.discriminatorName, 'Actual discriminator hashes exact raw input');return input;
        }
        function inspectFunction(fn, source, schema, parameters = []) {
            const local = name => before ? quoted(schema) + '.' + quoted(name) : quoted(name);
            const qualified = name => quoted(schema) + '.' + quoted(name);
            const input = source.types.find(type => type.id === fn.sourceTypeId), result = source.types.find(type => type.id === fn.resultTypeId);
            check(input && result, 'Actual source/result descriptors');
            check(fn.sql.startsWith('CREATE OR REPLACE FUNCTION ' + local(fn.name) + '(register_type ' + local(input.name)), 'Exact executable declaration/source context');
            if (!before && input.kind === 'md_accumulation_register' && ['turnovers','balance_and_turnovers'].includes(fn.name)) {
                check(fn.sql.includes('RETURNS TABLE (') && fn.sql.includes('LANGUAGE sql STABLE SECURITY INVOKER BEGIN ATOMIC'), 'Published table function with exact domains');
                for (const suffix of ['receipt','expense','turnover',...(fn.name==='turnovers'?[]:['opening_balance','closing_balance'])])
                    check(fn.sql.includes('"quantity_' + suffix + '$" "rq_quantity"'), 'Published stock amount '+suffix);
                same(fn.signature, qualified(fn.name)+'('+qualified(input.name)+')','Qualified stock base overload');
                return;
            }
            check(fn.sql.includes('RETURNS SETOF ' + local(result.name) + ' LANGUAGE sql STABLE SECURITY INVOKER BEGIN ATOMIC '), 'Return type and SQL security/atomic body unchanged');
            check(fn.sql.includes(' FROM ' + local(input.name) + ' AS source WHERE source."active$" AND ('), 'Exact executable relation and active predicate');
            const expectedSignature = qualified(fn.name) + '(' + [qualified(input.name), ...parameters.map(parameter => qualified(parameter.typeName)),
                ...(fn.discriminatorName ? [qualified(fn.discriminatorName)] : [])].join(', ') + ')';
            same(fn.signature, expectedSignature, 'Qualified publication identity');
            if (fn.name.startsWith('slice_')) {
                const direction = fn.name === 'slice_first' ? 'ASC' : 'DESC';
                check(fn.sql.includes('DISTINCT ON (source."item$")'), 'Slice dimension identity');
                check(fn.sql.includes('ORDER BY source."item$", source."period$" ' + direction + ', source."recorder$" ' + direction + ', source."rn$" ' + direction), 'Slice complete tie ordering');
            } else {
                if (before) check(fn.sql.includes('jsonb_populate_record(NULL::' + local(result.name)), 'Actual result record cast');
                else check(!fn.sql.includes('jsonb_populate_record') && fn.sql.includes('/*result_columns*/'), 'Direct typed result projection without jsonb_populate_record');
                check(fn.sql.includes('::' + local('rq_quantity')), 'Actual signed resource type cast');
                check(fn.sql.includes(' HAVING '), 'Nonzero result HAVING preserved');
                if (fn.name === 'balance') {
                    if (before) {
                        check(fn.sql.includes('sum(CASE WHEN source."is_debit$" THEN source."quantity$" ELSE -source."quantity$" END)'), 'Signed balance aggregate');
                    } else {
                        check(fn.sql.includes('sum(CASE WHEN source."is_debit$" THEN source."quantity$"::numeric ELSE -(source."quantity$"::numeric) END)'),
                            'Signed balance aggregate widens operand to numeric before negation');
                        check(fn.sql.includes('a_register_balance_totals_eligible(') && fn.sql.includes('SELECT source.* FROM ' + local(result.name)),
                            'Compiled balance can read the maintained totals under equivalent policies');
                        if (parameters.some(p => ['sys_timestamp','sys_register_boundary','sys_register_document_position'].includes(p.typeName))) {
                            check(fn.sql.includes('WITH balance_eligible AS MATERIALIZED (')
                                && fn.sql.includes('a_register_balance_prefer_tail(')
                                && fn.sql.includes('at_ts IS NULL FROM balance_source) AND source."period$" = timestamp \'3999-11-01\'')
                                && fn.sql.includes('THEN -(source."quantity$"::numeric) ELSE source."quantity$"::numeric END')
                                && fn.sql.includes('FROM balance_source AS bs JOIN ')
                                && fn.sql.includes('WHERE bs.at_ts IS NOT NULL AND NOT bs.use_tail'),
                                'A dated balance chooses between totals-minus-tail and indexed forward movements via materialized eligibility and balance_source');
                            if (parameters.some(p => p.typeName === 'sys_register_boundary')) {
                                check(fn.sql.includes('(source."period$", source."recorder$") > (bs.at_ts, bs.rec_incl)')
                                    && fn.sql.includes('(source."period$", source."recorder$") < (bs.at_ts, bs.rec_excl)'),
                                    'A sys_register_boundary balance pushes strict > and < tuple comparisons into Index Cond');
                            }
                        }
                    }
                }
                else check(fn.sql.includes('sum(source."quantity$")'), 'Turnover aggregate');
            }
            return fn.discriminatorName ? {name: fn.discriminatorName, input: shapeInput(fn, schema)} : undefined;
        }
        const outputs = [];
        for (const schema of ['fixture_rq_alpha', 'fixture_rq_beta']) {
            const result = execute(schema);outputs.push(result);report.compilerExecuted = true;report.builderExecuted = true;
            same(result.sources.length, 4, 'Four actual owning Views');
            for (const item of result.sources) same(item.keys, [[1], [2]], 'Ordered actual View item/period keys');
            await write(phase + '/' + schema + '/publication-payload.json', result.payload);
            await write(phase + '/' + schema + '/query-view-sources.json', result.sources);
            await write(phase + '/' + schema + '/actual-results.json', result);
            for (const fn of result.base) inspectFunction(fn, result, schema);
            await write(phase + '/' + schema + '/base/functions.json', result.base);
            for (const item of result.cases) {
                same(item.functions.length, 1, 'Single actual virtual call ' + item.id);
                const shapes = item.functions.map(fn => inspectFunction(fn, result, schema, item.parameters));
                const local = name => before ? quoted(schema) + '.' + quoted(name) : quoted(name);
                const fn = item.functions[0], source = result.types.find(type => type.id === fn.sourceTypeId);
                check(item.query.includes(local(fn.name) + '(NULL::' + local(source.name)), 'Exact executable function call ' + item.id);
                check(item.query.includes('TRUE::' + local(fn.discriminatorName)), 'Exact executable discriminator cast ' + item.id);
                for (const parameter of item.parameters) check(item.query.includes('::' + local(parameter.typeName)), 'Exact executable parameter cast ' + item.id + ':' + parameter.name);
                for (const [name, ids] of item.boundarySources) same(ids, [source.id], 'Boundary binds source identity ' + item.id + ':' + name);
                const sql = fn.sql;
                if (item.id.includes('sys_register_boundary') || item.id === 'owner-balance' || item.id === 'owner-turnovers' || item.id === 'owner-last' || item.id === 'different-condition' || item.id === 'turnovers-open-end') {
                    check(sql.includes('."inclusive$", FALSE)'), 'Explicit boundary inclusivity ' + item.id);
                }
                if (item.id.includes('sys_register_document_position') || item.id === 'owner-first') {
                    const recorder = source.attributes.find(field => field.name === 'recorder$');
                    if (before) check(sql.includes("'00000000-0000-0000-0000-000000000000'::uuid"), 'Historical zero normalization ' + item.id);
                    else check(sql.includes('a_register_recorder_value(') && sql.includes('NULL::' + local(recorder.typeName) + ', TRUE)'),
                        'Document position requires a nonempty recorder of the published type ' + item.id);
                    check(sql.includes('::' + local(recorder.typeName)), 'Typed concrete recorder cast ' + item.id);
                }
                if (item.id.endsWith('-day') || item.id === 'turnovers-open-begin') check(sql.includes("date_trunc('day', source.\"period$\")") && sql.includes('THEN '), 'Day bucket and start clipping ' + item.id);
                if (item.id.endsWith('-month') || item.id === 'owner-turnovers' || item.id === 'turnovers-open-end') check(sql.includes("date_trunc('month', source.\"period$\")"), 'Month bucket ' + item.id);
                if (item.id === 'owner-balance') {
                    check(item.query.includes('JOIN ' + local('rq_item') + ' AS c'), 'Catalog relation compiler site');
                    for (const literal of ["'fixture_rq_alpha'", "'fixture_rq_beta'", "'\"fixture_rq_alpha\".\"rq_stock\"'", "'\"fixture_rq_beta\".\"rq_stock\"'", "'a''b'"]) check(sql.includes(literal), 'Preserve complete SQL literal ' + literal);
                }
                await write(phase + '/' + schema + '/' + item.id + '/query.sql', item.query + '\n');
                await write(phase + '/' + schema + '/' + item.id + '/functions.json', item.functions);
                await write(phase + '/' + schema + '/' + item.id + '/shape-inputs.json', shapes);
            }
            const stock = result.types.find(type => type.name === 'rq_stock');
            const balance = result.types.find(type => type.id === '5' + stock.id.slice(1));
            const sales = result.types.find(type => type.name === 'rq_sales');
            const turnover = result.types.find(type => type.id === '6' + sales.id.slice(1));
            check(balance.attributes.some(field => field.name === 'period$') && turnover.attributes.some(field => field.name === 'period$'), 'Actual auxiliary period fields exist');
            const day = result.cases.find(item => item.id === 'turnovers-sys_timestamp-day').functions[0];
            const month = result.cases.find(item => item.id === 'turnovers-sys_timestamp-month').functions[0];
            check(day.discriminatorName !== month.discriminatorName, 'Different periodicities retain distinct shapes');
            const changed = result.cases.find(item => item.id === 'different-condition').functions[0];
            check(changed.discriminatorName !== result.cases.find(item => item.id === 'balance-sys_register_boundary').functions[0].discriminatorName, 'Different conditions retain distinct shapes');
        }
        if (!before) {
            const union = execute('fixture_rq_alpha', 'polymorphic');
            check(union.checks.includes('Four joined virtual tables validate the recorder domain'), 'Polymorphic metadata, Save, document positions, navigation and joined virtual tables');
            same(outputs[0].base.map(fn => fn.sql), outputs[1].base.map(fn => fn.sql), 'Raw base SQL equal across selected schemas');
            same(outputs[0].cases.map(item => ({query:item.query,functions:item.functions.map(fn=>({sql:fn.sql,shape:fn.discriminatorName,source:fn.sourceTypeId,result:fn.resultTypeId}))})),
                outputs[1].cases.map(item => ({query:item.query,functions:item.functions.map(fn=>({sql:fn.sql,shape:fn.discriminatorName,source:fn.sourceTypeId,result:fn.resultTypeId}))})), 'Raw query/function/shape output equal across schemas');
        }
        const owningRefusals = [];
        for (const [schema, variant, expected] of [['fixture_rq_alpha', 'invalid-query', /Invalid boundary parameter/],
            ['fixture_rq_alpha', 'invalid-parameter', /unsupported or duplicate custom-query parameter/],
            ['bad.schema', 'positive', /^Invalid PostgreSQL schema name: bad\.schema$/], ['app', 'positive', /cannot contain a configuration/]]) {
            let error;try {execute(schema, variant);}catch(caught) {error=caught;}
            check(error && expected.test(String(error.message)), 'Actual owning builder refusal ' + schema + ':' + variant + ': ' + error?.message);
            owningRefusals.push({schema,variant,message:error.message});
        }
        await write(phase + '/refusals.json', {owning:owningRefusals,direct:outputs.map(result=>({schema:result.schema,refusals:result.refusals}))});
        const baselineArgument = args[0]?.startsWith('--baseline=') ? args[0].slice('--baseline='.length) : undefined;
        if (baselineArgument) {
            const baseline = path.resolve(baselineArgument);await physical(baseline);
            const oldInputs = JSON.parse(await fs.readFile(await physical(path.join(baseline,'input-manifest.json')), 'utf8'));
            for (const [name, value] of Object.entries(inputs)) if (name !== 'src/platform/configurator/register-query-compiler.ts') same(oldInputs[name],value,'Frozen baseline input '+name);
            same(oldInputs['src/platform/configurator/register-query-compiler.ts'],'906e771f92cfe3e42d55e82fceb8a891776e57fb4bf00b148b2cd4511b128050','Actual old compiler baseline');
            const deltas=[];
            function compare(a,b,parts=[]) {
                if(JSON.stringify(a)===JSON.stringify(b)) return;
                const location=parts.join('.');
                const allowed=/^register_functions\.\d+\.sql$/.test(location) || /^dynamic_views\.\d+\.query_text$/.test(location) ||
                    /^dynamic_views\.\d+\.register_functions\.\d+\.(sql|signature|discriminatorName)$/.test(location);
                if(allowed) {deltas.push({path:location,before:a,after:b});return;}
                check(a!==null&&b!==null&&typeof a==='object'&&typeof b==='object','No unrelated payload delta '+location);
                same(Object.keys(a),Object.keys(b),'Payload keys/order preserved '+location);
                for(const key of Object.keys(a)) compare(a[key],b[key],[...parts,key]);
            }
            for(const result of outputs) {
                const old=JSON.parse(await fs.readFile(await physical(path.join(baseline,'before',result.schema,'actual-results.json')),'utf8'));
                same(old.metadata,result.metadata,'All metadata identities preserved '+result.schema);same(old.types,result.types,'Actual type descriptors preserved '+result.schema);
                same(old.sources,result.sources,'Actual owning source/parameter identities preserved '+result.schema);
                same(old.cases.map(item=>({id:item.id,source:item.source,parameters:item.parameters,boundarySources:item.boundarySources})),
                    result.cases.map(item=>({id:item.id,source:item.source,parameters:item.parameters,boundarySources:item.boundarySources})),'Exact semantic case inputs preserved '+result.schema);
                compare(old.payload,result.payload);
                for(let i=0;i<result.cases.length;i++) check(old.cases[i].functions[0].discriminatorName!==result.cases[i].functions[0].discriminatorName,'Derived shape change explicit '+result.schema+':'+result.cases[i].id);
            }
            await write('before-after-payload-deltas.json',deltas);report.baseline=baseline;report.payloadDeltas=deltas.length;
        }
        same(report.networkAttempts,0,'No network attempts');
        report.status=before?'CHARACTERIZATION_COMPLETE':'PASS';report.schemas=outputs.length;report.queryCases=outputs.map(result=>result.cases.length);
        report.directRefusals=outputs.map(result=>result.refusals.length);report.owningRefusals=owningRefusals.length;
    } catch(error) {
        report.status='FAIL';report.error={message:error.message,stack:error.stack};throw error;
    } finally {
        const outputFiles=[];
        async function list(relative='') {for(const entry of await fs.readdir(path.join(directory,relative),{withFileTypes:true})) {
            const name=relative?relative+'/'+entry.name:entry.name;
            if(entry.isDirectory()) await list(name);else outputFiles.push({path:name,sha256:hash(await fs.readFile(path.join(directory,name)))});
        }}
        await list();await write('output-manifest.json',outputFiles.sort((a,b)=>a.path.localeCompare(b.path)));
        await write('report.json',report);process.stdout.write(JSON.stringify({status:report.status,directory,arithmeticChecks:passed.length,compilerChecks:report.checks.length,error:report.error?.message})+'\n');
    }
}

main().catch(error => {console.error(error);process.exitCode=1;});
