// Executes current source bodies without importing UI/bootstrap or running authoring actions.
async function checkMetadataSourceContext() {
    const fs = require('node:fs');
    const assert = require('node:assert/strict');
    const vm = require('node:vm');
    const parser = require('@babel/parser');
    const {transformWithOxc} = require('vite');
    function parse(file) {
        const source = fs.readFileSync(file, 'utf8');
        return {source, ast: parser.parse(source, {sourceType: 'module', plugins: ['typescript']})};
    }
    function declaration(node) { return node.type === 'ExportNamedDeclaration' ? node.declaration : node; }
    function extract(file, names) {
        const {source, ast} = parse(file);
        return names.map(name => {
            const node = ast.program.body.map(declaration).find(node => node?.type === 'FunctionDeclaration' && node.id?.name === name);
            assert.ok(node, `Current function ${name} must exist`);
            return source.slice(node.start, node.end);
        }).join('\n');
    }
    for (const file of ['src/platform/metadata/metadata.ts', 'src/platform/metadata/impl-attr.ts']) {
        const {ast} = parse(file);
        assert.ok(!ast.program.body.some(node => node.type === 'ImportDeclaration' && node.importKind !== 'type' && node.source.value.includes('/configurator/')));
        assert.ok(!ast.program.body.map(declaration).some(node => node?.type === 'FunctionDeclaration' && ['valueToTs$', 'metadataClassSourceName$'].includes(node.id?.name)));
        console.log(`PASS selected runtime source boundary: ${file}`);
    }
    const ids = extract('src/platform/metadata/metadata.ts', ['metadataFieldId$']);
    const modes = extract('src/platform/types/types.ts', ['assertMdJsonModeAvailable$', 'isMdTsJsonMode$', 'isMdTsSourceMode$', 'requireMdTsSourceContext$']);
    const generator = extract('src/platform/configurator/save-to-ts.ts', ['toTsDeep']);
    const library = extract('src/platform/configurator/class-source.ts', ['createMdTsSourceContext$', 'metadataClassSourceName$', 'metadataClassToken$', 'sourceKey$', 'valueToTs$']);
    const {source, ast} = parse('src/platform/metadata/metadata.ts');
    const root = ast.program.body.map(declaration).find(node => node?.type === 'ClassDeclaration' && node.id.name === 'md_root');
    const methods = root.body.body.filter(node => node.type === 'ClassMethod' && node.key.name === 'toJSON').map(node => source.slice(node.start, node.end)).join('\n');
    const executable = (await transformWithOxc(`${ids}\n${modes}\n${generator}\n${library}\nclass md_root {${methods}}\nglobalThis.checked = {isMdTsJsonMode$, toTsDeep, valueToTs$, createMdTsSourceContext$, md_root}`, 'metadata-source-context.ts')).code;
    for (const dev of [false, true]) {
        const store = Symbol('isolated source store');
        const host = {__IS_DEV__: dev, STORE_PATH: store, standardAttributeIds: {amount$: -7}, attr_standard: class {}, isRef$: () => false, md_persistent: class {}, Date, Map, Set};
        vm.runInNewContext(executable, host);
        const checked = host.checked;
        assert.equal(checked.isMdTsJsonMode$('TS'), dev);
        if (!dev) assert.throws(() => checked.isMdTsJsonMode$('TS_demo'), /available only in development/);
        const poison = {metadataClassSourceName$() {throw Error('JSON called class renderer');}, valueToTs$() {throw Error('JSON called value renderer');}};
        const object = Object.create(checked.md_root.prototype);
        object[store] = {amount$: 7};
        object.metadata_$ = {fields_$: {amount$: {name$: 'amount$', code$: -7, valueToJSON$(value, mode, context) {assert.equal(context, poison); return value;}}}};
        for (const mode of [undefined, '0', ...!dev ? ['TS'] : []]) {
            assert.deepEqual(JSON.parse(JSON.stringify(object.toJSON(mode, poison))), mode === '0' ? {'-7': 7} : {amount$: 7});
        }
        if (!dev) assert.throws(() => object.toJSON('TS_demo', poison), /available only in development/);
        console.log(`PASS actual mode/root bodies: ${dev ? 'development' : 'non-development TS fallback and TS_demo rejection'}`);
    }
    const store = Symbol('isolated owner');
    const host = {__IS_DEV__: true, STORE_PATH: store, Date, Map, Set};
    vm.runInNewContext(executable, host);
    const checked = host.checked;
    const context = checked.createMdTsSourceContext$();
    const value = new Map([['simple', new Date('2026-10-02T00:00:00.000Z')], ['quoted-key', 3]]);
    assert.equal(checked.toTsDeep(context, value), '{"simple": "2026-10-02T00:00:00.000Z", "quoted-key": 3}');
    assert.equal(checked.valueToTs$(value, context), '{simple: "2026-10-02T00:00:00.000Z", "quoted-key": 3}');
    function Owner() {}
    function Child() {}
    Child.adjust_value$ = () => {};
    Child[store] = {conf_owner_$: Owner};
    assert.equal(checked.toTsDeep(context, Child), 'Child');
    assert.equal(checked.valueToTs$(Child, context), 'Owner$Child');
    const observed = [];
    const nested = {toJSON(mode, active) {observed.push([mode, active]); return {x: 1};}};
    assert.equal(checked.toTsDeep(context, [nested, nested]), '[{x: 1}, {x: 1}]');
    assert.ok(observed.every(([mode, active]) => mode === 'TS' && active === context));
    console.log('PASS distinct toTsDeep/valueToTs exact Map/Date/class outputs and nested context reuse');
}
checkMetadataSourceContext().catch(error => {console.error(error); process.exitCode = 1;});
