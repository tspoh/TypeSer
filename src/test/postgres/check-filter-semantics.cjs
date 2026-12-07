// Execute actual browser predicate bodies and installed SQL compiler/evaluator.
// All harness bindings/state are local. No SQL writes, DDL, role switching or UI.
async function checkFilterSemantics() {
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const path = require('node:path');
    const vm = require('node:vm');
    const {spawnSync} = require('node:child_process');
    const parser = require('@babel/parser');
    const {transformWithOxc} = require('vite');
    const vectors = require('../fixtures/filter-semantics-vectors.cjs')();
    function read(file) {return fs.readFileSync(path.resolve(__dirname, '../../../', file), 'utf8');}
    function extract(file, names) {
        const source = read(file);
        const ast = parser.parse(source, {sourceType: 'module', plugins: ['typescript']});
        return names.map(name => {
            const declaration = ast.program.body.map(node => node.type === 'ExportNamedDeclaration' ? node.declaration : node)
                .find(node => node?.type === 'FunctionDeclaration' && node.id?.name === name);
            assert.ok(declaration, `Missing actual production function ${name}`);
            return source.slice(declaration.start, declaration.end);
        }).join('\n');
    }
    function enumValues(name) {
        const source = read('src/platform/query/query-metadata.tsx');
        const ast = parser.parse(source, {sourceType: 'module', plugins: ['typescript', 'jsx']});
        const declaration = ast.program.body.map(node => node.declaration).find(node => node?.type === 'ClassDeclaration' && node.id.name === name);
        assert.ok(declaration, `Missing actual enum ${name}`);
        const text = source.slice(declaration.start, declaration.end);
        const code = Number(text.match(/code\$: (-?\d+)/)?.[1]);
        assert.ok(Number.isInteger(code));
        return Object.fromEntries([...text.matchAll(/(\w+\$): \{ref\$: (\d+),/g)].map(match =>
            [match[1], {ref_guid_$: `00000000-0000-0000-0000-${Number(match[2]).toString(16).padStart(8, '0')}${(code & 65535).toString(16).padStart(4, '0')}`} ]));
    }
    class md_boolean {}
    class md_number {}
    class md_temporal {}
    class md_string {}
    class md_persistent {}
    class md_union {}
    class union extends md_union {}
    Object.assign(union, {types_$: [md_boolean, md_number, md_temporal, md_string, md_persistent]});
    class q_filter_item {}
    class q_filter_item_group {}
    class Tree {}
    class sys_uuid extends md_string {}
    sys_uuid.empty_value_$ = '00000000-0000-0000-0000-000000000000';
    const context = {Date, Intl, RegExp, Error, sys_uuid, md_scalar_ref_union: class extends md_union {}, STORE_PATH: Symbol('filter-fixture-storage'), hasOwn: Object.hasOwn,
        md_boolean, md_number, md_temporal, md_string, md_persistent, md_union, q_filter_item, q_filter_item_group, Tree,
        q_comparison: enumValues('q_comparison'), q_filter_items_group_type: enumValues('q_filter_items_group_type')};
    vm.createContext(context);
    const source = extract('src/platform/metadata/metadata.ts', ['isEmptyUuidValue$']) + '\n' +
        extract('src/platform/query/dynamic-view-appearance.ts', ['normalized$', 'likePattern$', 'compare$', 'filled$', 'families$', 'filterPredicate$']) + '\n' +
        extract('src/platform/runtime/impl-ref.ts', ['isRef$']) + '\n' +
        extract('src/platform/query/dynamic-view-settings-context.ts', ['qFieldPathIds$']);
    vm.runInContext((await transformWithOxc(source, 'filter-semantics.ts')).code, context);
    assert.equal(context.filled$(sys_uuid.empty_value_$, sys_uuid), false);
    assert.equal(context.filled$(sys_uuid.empty_value_$, md_string), true);
    function decoded(wire) {
        if (wire === null || wire?.empty_union) return null;
        assert.ok(Array.isArray(wire) && wire.length === 2, 'Fixture value must use full-union wire');
        switch (wire[0]) {
            case 0: return Object.assign(new md_persistent(), {ref_guid_$: wire[1]});
            case 1: return wire[1] === 1;
            case 2: return Number(wire[1]);
            case 3: return wire[1];
            case 4: return new Date(wire[1]);
            default: throw new Error('Unknown fixture wire tag');
        }
    }
    function browserResult(vector) {
        const classes = {sys_string: md_string, sys_bool: md_boolean, sys_any_number: md_number,
            sys_timestamp: md_temporal, sys_any_scalar_ref_union: union, app_user: md_persistent};
        const fields = new Map(vector.fields.map(field => [field.id, {name$: `field_${field.id}$`, value_type$: classes[field.type]}]));
        const values = new Map(vector.fields.map(field => [`field_${field.id}$`, decoded(field.value)]));
        const roots = [], rows = [];
        for (const node of vector.filter['5']) {
            const raw = node['1'] ?? node['2'];
            const item = Object.assign(node['1'] ? new q_filter_item() : new q_filter_item_group(), {use$: raw['4']});
            if (node['2']) item.group_type$ = {ref_guid_$: raw['1']};
            else {
                item.comparison_type$ = {ref_guid_$: raw['1']}; item.left_value$ = {path$: raw['8']['1']};
                const right = raw['9'] ?? {}, storage = {};
                item.right_value$ = {[context.STORE_PATH]: storage};
                if (Object.hasOwn(right, '1')) storage.value$ = item.right_value$.value$ = decoded(right['1']);
                if (Object.hasOwn(right, '2')) storage.field$ = item.right_value$.field$ = {path$: right['2']['1']};
                if (Object.hasOwn(right, '3')) storage.values$ = item.right_value$.values$ = {iterate: () => right['3'].map(value => ({value$: decoded(value)}))};
            }
            const row = {[context.STORE_PATH]: {item}, children: []}; rows.push(row);
            if (node['-17']) rows[node['-17'] - 1].children.push(row); else roots.push(row);
        }
        const predicate = context.filterPredicate$({items$: roots}, ids => ids.length === 1 ? fields.get(ids[0]) : undefined);
        if (!predicate) return 'skip';
        const result = predicate(name => values.get(name));
        return result === undefined ? 'unknown' : result;
    }
    assert.equal(new Set(vectors.map(vector => vector.name)).size, vectors.length, 'Vector names must be unique');
    assert.ok(vectors.length >= 20 && vectors.length <= 44, 'Keep the matrix bounded, including empty-class and literal-caret controls');
    const browserResults = new Map(vectors.map(vector => {
        const actual = browserResult(vector);
        assert.equal(actual, vector.expected.browser, `${vector.name}: actual browser evaluator`);
        return [vector.name, actual];
    }));
    if (process.argv.length === 3 && process.argv[2] === '--browser-only') {
        console.log(`PASS ${browserResults.size} browser filter vectors`);
        return;
    }
    assert.equal(process.argv.length, 2, 'Use --browser-only or run the connected comparison without arguments');
    const {TYPESER_ALLOW_DATABASE_TESTS, TYPESER_TEST_DATABASE_URL, TYPESER_TEST_SCHEMA, TYPESER_TEST_DATABASE_ROLE} = process.env;
    if (TYPESER_ALLOW_DATABASE_TESTS !== '1' || !TYPESER_TEST_DATABASE_URL)
        throw new Error('Database tests require an explicitly authorized isolated TypeSer database');
    if (!TYPESER_TEST_SCHEMA || !TYPESER_TEST_DATABASE_ROLE)
        throw new Error('Set TYPESER_TEST_SCHEMA and TYPESER_TEST_DATABASE_ROLE for the read-only comparison');
    function psql(sql) {
        const result = spawnSync('psql', [TYPESER_TEST_DATABASE_URL, '-X', '-w', '-A', '-t', '-v', 'ON_ERROR_STOP=1',
            '-v', `test_schema=${TYPESER_TEST_SCHEMA}`, '-f', '-'],
            {input: sql, encoding: 'utf8', env: {...process.env, PGCLIENTENCODING: 'UTF8'}, maxBuffer: 4 * 1024 * 1024});
        assert.equal(result.status, 0, `Read-only PostgreSQL failed: ${result.error || result.stderr}`);
        return result;
    }
    const names = ['a_list_text_expr', 'a_list_settings_field_path', 'a_list_resolve_path', 'a_list_value', 'a_list_enum', 'a_list_object', 'a_list_literal',
        'a_list_compare', 'a_list_filled', 'a_list_like', 'a_list_filter_item', 'a_list_compile_filter'];
    const installed = JSON.parse(psql(`SELECT jsonb_build_object('user', current_user, 'read_only', current_setting('transaction_read_only'),
        'version', version(), 'functions', (SELECT jsonb_object_agg(p.proname, p.prosrc) FROM pg_proc p
        JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=:'test_schema' AND p.proname IN (${names.map(name => `'${name}'`).join(',')})));`).stdout.trim());
    assert.equal(installed.read_only, 'on', 'Probe requires the read-only service');
    assert.equal(installed.user, TYPESER_TEST_DATABASE_ROLE, 'Connected as the selected read-only role');
    const sqlSource = read('src/sql/runtime/3200-mode-www-list.sql');
    for (const name of names) {
        const body = sqlSource.match(new RegExp(`CREATE OR REPLACE (?:FUNCTION|PROCEDURE) ${name}\\([\\s\\S]*?\\bAS\\s+\\$\\$([\\s\\S]*?)\\$\\$`))?.[1];
        assert.ok(body, `Missing SQL source ${name}`);
        assert.equal(installed.functions?.[name]?.replaceAll('\r\n', '\n').trim(), body.replaceAll('\r\n', '\n').trim(),
            `Installed ${name} differs from source; publish separately before claiming source parity`);
    }
    const fixture = JSON.stringify(vectors);
    assert.ok(!fixture.includes('$vectors$'));
    assert.ok(!fixture.includes('$checks$'));
    const result = psql(`BEGIN READ ONLY;
SET LOCAL search_path = :"test_schema", pg_temp;
DO $checks$
DECLARE
    vector jsonb; field jsonb; descriptor record; plan jsonb; expression text;
    value_sql text; result boolean; payload jsonb; role a_attr_typ; output jsonb;
BEGIN
    FOR vector IN SELECT value FROM jsonb_array_elements($vectors$${fixture}$vectors$::jsonb) LOOP
        BEGIN
            plan := '{"paths":{}}'::jsonb;
            FOR field IN SELECT value FROM jsonb_array_elements(vector -> 'fields') LOOP
                SELECT * INTO STRICT descriptor FROM a_type_map WHERE type_name = CASE
                    WHEN field ->> 'type' = 'app_user' THEN 'app_user$_ref' ELSE field ->> 'type' END;
                role := CASE WHEN descriptor.t_typ IN ('f','u') THEN 'r' ELSE 's' END;
                IF field -> 'value' = 'null'::jsonb THEN value_sql := format('NULL::%s', descriptor.type_oid::regtype);
                ELSE
                    payload := CASE WHEN field -> 'value' ->> 'empty_union' = 'true' THEN 'null'::jsonb
                        WHEN descriptor.t_typ = 'c' THEN field -> 'value' ELSE field -> 'value' -> 1 END;
                    value_sql := a_conf_json_value_sql('field', descriptor.id, role, payload);
                END IF;
                plan := jsonb_set(plan, ARRAY['paths', jsonb_build_array((field ->> 'id')::integer)::text],
                    jsonb_build_object('expr', value_sql, 'name', 'fixture', 'type', descriptor.id, 'role', role, 'storage', descriptor.t_typ));
            END LOOP;
            CALL a_list_compile_filter('{}'::jsonb, vector -> 'filter', plan, expression);
            EXECUTE 'SELECT (' || expression || ')' INTO result;
            output := jsonb_build_object('name', vector ->> 'name', 'sql', CASE WHEN result IS NULL THEN '"unknown"'::jsonb ELSE to_jsonb(result) END, 'expression', expression);
        EXCEPTION WHEN OTHERS THEN
            output := jsonb_build_object('name', vector ->> 'name', 'sql', 'error', 'error', SQLERRM, 'sqlstate', SQLSTATE, 'expression', expression);
        END;
        RAISE NOTICE 'D05_VECTOR %', output;
    END LOOP;
END;
$checks$;
ROLLBACK;`);
    const sqlResults = result.stderr.split('\n').filter(line => line.includes('D05_VECTOR '))
        .map(line => JSON.parse(line.slice(line.indexOf('D05_VECTOR ') + 11)));
    assert.equal(sqlResults.length, vectors.length, 'SQL must return every named vector');
    let characterized = 0;
    for (const vector of vectors) {
        const browser = browserResults.get(vector.name), sql = sqlResults.find(value => value.name === vector.name);
        const xfail = vector.expectedFailure;
        if (xfail) assert.notEqual(browser, sql.sql, 'XPASS: remove the D05 expected failure after fixing both execution boundaries');
        assert.equal(sql.sql, vector.expected.sql, `${vector.name}: actual SQL compiler/evaluator (${sql.error || sql.expression})`);
        if (xfail) {
            characterized++;
            assert.equal(sql.sqlstate, xfail.sqlstate, 'Characterization must be the regex defect, not metadata/permission failure');
        } else if (sql.sql === 'error') {
            assert.ok(vector.expectedSqlError, 'Every ordinary invalid-pattern vector must declare its SQL failure');
            assert.equal(sql.sqlstate, vector.expectedSqlError.sqlstate, 'Expected invalid-pattern SQLSTATE');
            assert.ok(sql.error.endsWith(vector.expectedSqlError.message), 'Expected invalid-pattern error independent of server message locale');
        }
        console.log(`${xfail ? 'XFAIL' : 'PASS'} ${vector.name}: browser=${browser}, SQL=${sql.sql}${sql.error ? ` (${sql.sqlstate}: ${sql.error})` : ''}${vector.note ? `; ${vector.note}` : ''}`);
    }
    console.log(JSON.stringify({vectors: vectors.length, passedVectors: vectors.length - characterized,
        expectedFailures: vectors.filter(vector => vector.expectedFailure).map(vector => ({name: vector.name, ...vector.expectedFailure,
            expression: sqlResults.find(result => result.name === vector.name).expression})), sourceParityFunctions: names.length,
        sqlUser: installed.user, readOnly: installed.read_only, postgres: installed.version,
        node: process.version, icu: process.versions.icu, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        boundaries: 'Actual TS predicate bodies in Node VM with metadata/row/Ref shells and explicit wire adapters; installed SQL compiler on pre-resolved plans. No browser CSS/materialization, path discovery, authorization/RLS, HTTP or list ORDER BY validation.'}, null, 2));
}
checkFilterSemantics().catch(error => {console.error(error); process.exitCode = 1;});
