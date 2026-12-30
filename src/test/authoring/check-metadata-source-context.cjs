// Executes current source bodies without importing UI/bootstrap or running authoring actions.
async function checkMetadataSourceContext() {
    const fs = require('node:fs');
    const assert = require('node:assert/strict');
    const vm = require('node:vm');
    const parser = require('@babel/parser');
    const {transformWithOxc} = require('vite');
    function parse(file) {
        const source = fs.readFileSync(file, 'utf8');
        return {source, ast: parser.parse(source, {sourceType: 'module', plugins: file.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript']})};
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
    const layout = extract('src/platform/configurator/root-layout.tsx',
        ['isMetadataClassToken', 'metadataTypeUsages', 'metadataFieldDefinitionRow']);
    const lookup = (await transformWithOxc(layout, 'metadata-usages.ts')).code;
    class Root {}
    class Field {}
    class Model extends Root {}
    class Detail extends Root {}
    class Target extends Root {}
    const usageContext = {md_root: Root, attr_field: Field, attr_collection_list: class {}, attr_standard: class {},
        standard: Symbol('standard')};
    vm.runInNewContext(lookup, usageContext);
    const definition = Object.assign(new Field(), {name$: 'item$', value_type$: Target});
    Model.children = {Detail};
    Model.fields_$ = {};
    const inheritedName = Object.assign(new Field(), {name$: 'predefined_name$', value_type$: Target});
    Detail.fields_$ = Object.assign(Object.create({predefined_name$: inheritedName}), {item$: definition});
    const owner = {md$: Model, exchange_content$: {entries$: [{type$: Target}]}};
    const field = {md$: definition};
    const detail = {md$: Detail, children: [{md$: Field, children: [field]}]};
    let traversals = 0;
    const rows = {*iterate(deep) {
        assert.equal(deep, true);
        traversals++;
        yield owner;
        yield detail;
        yield {md$: Detail, children: []}; // A later reference must not replace the first definition.
    }};
    const usages = () => usageContext.metadataTypeUsages({children: {Model}}, Target, rows);
    const initial = usages();
    assert.equal(traversals, 1);
    assert.equal(initial.length, 2);
    assert.equal(initial[0].fieldRow$, field);
    assert.equal(initial[1].fieldRow$, owner);
    owner.marked_deleted$ = true;
    const replacement = {md$: definition};
    detail.children[0].children = [replacement];
    const edited = usages();
    assert.equal(traversals, 2);
    assert.equal(edited.length, 1);
    assert.equal(edited[0].fieldRow$, replacement);
    detail.children[0].children = [];
    assert.throws(usages, /Missing configurator field row/);
    console.log('PASS type usages scan owners once, follow declared fields and reflect edited exchange content');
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
