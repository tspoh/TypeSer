import assert from 'node:assert/strict';
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {parse} from '@babel/parser';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';
import {build} from 'vite';
import {devClassSourcePlugin} from '../../tooling/vite-dev-class-source.ts';
import {createFixtureBrowserContext} from '../fixtures/browser-context.mjs';
import {cellStyleDeclarations, readCellStyle} from '../../platform/styles/cell-style.ts';

async function main() {
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    const styleSource = '/* .low_stock { color: blue; } */ .low_stock { color: /* warning */ red; border-image: initial; }';
    assert.equal(readCellStyle(styleSource,'low_stock'),'color: red; border-image: initial');
    assert.throws(() => cellStyleDeclarations('border-image: inherit'), /Invalid cell style/);
    for (const [file, expected] of [
        ['ui/form/all-functions.tsx', ['Functions$']],
        ['configurator/root-layout.tsx', ['MetadataTree', 'SysTree', 'SysSpecTree']],
        ['ui/form/system-forms.tsx', ['Types$', 'CollectionView$']],
    ]) {
        const source = await readFile(path.join(root,'src/platform',file),'utf8');
        const ast = parse(source,{sourceType:'module',plugins:['jsx','typescript']});
        const found = new Set();
        function visit(node) {
            if (!node || typeof node !== 'object') return;
            if (node.type === 'JSXOpeningElement' && expected.includes(node.name.name)) {
                const name = node.name.name;
                const props = new Map(node.attributes.filter(a=>a.type==='JSXAttribute')
                    .map(a=>[a.name.name,a.value ? source.slice(a.value.start,a.value.end) : '{true}']));
                const chooser = name === 'Types$' || name === 'CollectionView$';
                assert.equal(props.get('read_only$'),chooser ? undefined : '{true}',name);
                assert.equal(props.get('row_actions_show_type$'),'{ui_enum_row_actions_show_type.dont_show$}',name);
                if (chooser) assert.equal(props.get('change_row_set$'),name === 'Types$' ? '{false}' : '{!check_mode$}',name);
                found.add(name);
            }
            for (const child of Object.values(node)) if (Array.isArray(child)) child.forEach(visit); else if (child?.type) visit(child);
        }
        visit(ast.program);
        assert.deepEqual([...found].sort(),expected.sort());
    }
    const result = await build({
        configFile: false, envFile: false, root, logLevel: 'error',
        plugins: [devClassSourcePlugin({sourceRoot: root, ideaProject: 'fixture'}).plugin],
        resolve: {alias: {src: path.join(root, 'src'), 'solutions.demo': path.join(root, 'solutions.demo'),
            'typeser-apps.json': path.join(root, 'common-resources/typeser-demo-apps.json')}},
        define: {__IS_DEV__: '1', __DEV_TOKEN__: '"fixture"', 'process.env.NODE_ENV': '"production"'},
        build: {write: false, minify: false, target: 'esnext', lib: {
            entry: path.join(root, 'src/test/runtime/runtime-fixtures.ts'), name: 'RuntimeFixtures', formats: ['iife'],
        }},
    });
    const entry = [result].flat().flatMap(output => output.output).find(chunk => chunk.type === 'chunk' && chunk.isEntry);
    const script = new Script(entry.code);
    function loadChecks() {
        const context = createFixtureBrowserContext();
        script.runInContext(context, {timeout: 20000});
        const {initializeFixtures, ...checks} = context.RuntimeFixtures;
        initializeFixtures();
        return checks;
    }
    // Each suite initializes its own metadata and references. Compile once and isolate their registries.
    const first = loadChecks();
    const names = Object.keys(first);
    assert.ok(names.length > 0, 'The runtime fixture bundle must export checks');
    let total = 0;
    for (const [index, name] of names.entries()) {
        const checks = index === 0 ? first : loadChecks();
        const passed = await checks[name]();
        assert.ok(passed.length > 0, name);
        total += passed.length;
        console.log(`PASS ${name}: ${passed.length} checks`);
    }
    console.log(`PASS ${total} assertions across ${names.length} runtime fixtures`);
}

await main();
