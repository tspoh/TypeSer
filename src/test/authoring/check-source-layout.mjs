import assert from 'node:assert/strict';
import {existsSync, readFileSync, readdirSync, realpathSync} from 'node:fs';
import * as path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parse} from '@babel/parser';
import {readRegistry} from '../../tooling/app-registry.ts';

function check() {
    const root = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));
    const registry = readRegistry(path.join(root, 'common-resources/typeser-demo-apps.json'));
    assert.deepEqual(Object.keys(registry.schemas).sort(), ['demo_typeser', 'empty_template']);
    const entryPaths = {
        'demo_typeser.app': 'solutions.demo/demo_typeser/app', 'demo_typeser.auth': 'src/auth', 'demo_typeser.dba': 'solutions.demo/demo_typeser/dba',
        'demo_typeser.integration': 'solutions.demo/demo_typeser/shared-ui/integration',
        'demo_typeser.public': 'solutions.demo/demo_typeser/app', 'demo_typeser.warehouse': 'solutions.demo/demo_typeser/warehouse',
        'empty_template.app': 'solutions.demo/empty_template/app', 'empty_template.auth': 'src/auth', 'empty_template.dba': 'solutions.demo/empty_template/dba',
    };
    assert.deepEqual(Object.keys(registry.applications).sort(), Object.keys(entryPaths).sort());
    assert.ok(!existsSync(path.join(root, 'src', 'test', 'platform')), 'Consumer laboratory must be absent');
    assert.deepEqual(registry.assets, {});
    for (const [key, app] of Object.entries(registry.applications)) {
        assert.equal(app.schema, key.split('.')[0]);
        assert.ok(existsSync(path.join(root, app.sourcePath, 'index.html')), `${key}: missing entry`);
        assert.equal(app.sourcePath, entryPaths[key]);
    }
    assert.notEqual(registry.schemas.empty_template.localNumber, registry.schemas.demo_typeser.localNumber);
    const platform = path.join(root, 'src/platform');
    let checked = 0;
    const templateSchemas = Object.keys(registry.schemas);
    const fixedSqlSchema = new RegExp('(?<![@\\w])(?:' + templateSchemas.join('|') + '|empty|demo)"?\\s*\\.', 'i');
    function inspect(directory, template = false) {
        for (const entry of readdirSync(directory, {withFileTypes: true})) {
            if (entry.name.startsWith('.')) continue;
            const file = path.join(directory, entry.name);
            assert.ok(!entry.isSymbolicLink() && realpathSync(file) === file, 'Sources must be physical');
            if (entry.isDirectory()) { inspect(file, template); continue; }
            if (template && entry.name.endsWith('.sql')) {
                // The journal's event-name argument is text and can contain a dotted name.
                const sql = readFileSync(file, 'utf8').replace(
                    /(\ba_event_log_emit\s*\(\s*[\w$]+\s*,\s*)'(?:''|[^'])*'/gi, "$1''");
                assert.doesNotMatch(sql, fixedSqlSchema, path.relative(root, file) + ' qualifies SQL with a template schema');
            }
            if (!/\.tsx?$/.test(entry.name)) continue;
            const source = readFileSync(file, 'utf8');
            if (template) assert.doesNotMatch(source, /\bschema_name\$\s*:/, path.relative(root, file) + ' declares a deployment schema');
            const ast = parse(source, {sourceType: 'module', plugins: ['typescript', ...(entry.name.endsWith('.tsx') ? ['jsx'] : [])]});
            for (const node of ast.program.body) {
                if (node.type !== 'ImportDeclaration' && node.type !== 'ExportNamedDeclaration' && node.type !== 'ExportAllDeclaration') continue;
                if (!node.source) continue;
                const specifier = node.source.value;
                if (template) {
                    assert.doesNotMatch(specifier, /^solutions(?:\.demo)?\//, path.relative(root, file) + ' imports a fixed solution directory');
                    continue;
                }
                const target = /^(?:src|solutions(?:\.demo)?)\//.test(specifier) ? path.join(root, specifier) :
                    specifier.startsWith('.') ? path.resolve(path.dirname(file), specifier) : undefined;
                if (!target) continue;
                for (const consumer of ['solutions.demo', 'solutions', 'src/test']) {
                    const boundary = path.join(root, consumer);
                    assert.ok(target !== boundary && !target.startsWith(boundary + path.sep),
                        `${path.relative(root, file)} imports consumer source ${specifier}`);
                }
            }
            if (!template) checked++;
        }
    }
    inspect(platform);
    for (const schema of Object.values(registry.schemas)) inspect(path.join(root, schema.sourcePath), true);
    console.log(`Source layout PASS: ${templateSchemas.length} configurations, ${Object.keys(entryPaths).length} entries, ${checked} platform modules without consumer imports, portable template SQL and source imports`);
}

check();
