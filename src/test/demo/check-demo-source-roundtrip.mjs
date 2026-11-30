import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {build} from 'vite';
import {parse} from '@babel/parser';
import {devClassSourcePlugin} from '../../tooling/vite-dev-class-source.ts';
import {sourceReferences$, sourceModulePaths$, sourceOutsideMdBlocks$} from '../../platform/configurator/source-authoring.ts';

async function main() {
    assert.equal(process.argv.length, 2, 'Source round-trip takes no arguments or live targets');
    const root = await fs.realpath(process.cwd());
    assert.equal(root, await fs.realpath(fileURLToPath(new URL('../../../', import.meta.url))), 'Use this physical checkout as working directory');
    const base = path.join(root, '.local/verification');
    await fs.mkdir(base, {recursive: true});
    assert.equal(await fs.realpath(base), base);
    const fixture = await fs.mkdtemp(path.join(base, 'os03-demo-roundtrip spaces-'));
    const canonical = 'solutions.demo/demo_typeser';
    const copied = new Map(), initialHashes = new Map(), operations = [];
    const report = {status: 'RUNNING', fixtureRoot: fixture, nodeVersion: process.version, phases: [], liveOperations: false};
    function hash(value) {return createHash('sha256').update(value).digest('hex');}
    function customCode(source) {
        const outside = sourceOutsideMdBlocks$(source);
        let code = outside;
        const imports = parse(outside, {sourceType: 'module', plugins: ['typescript', 'jsx']}).program.body.filter(node => node.type === 'ImportDeclaration');
        for (const node of imports.reverse()) code = code.slice(0, node.start) + code.slice(node.end);
        return code.replaceAll('\r\n', '\n').split('\n').filter(line => line.trim()).join('\n');
    }
    function importBindings(source) {
        return parse(source, {sourceType: 'module', plugins: ['typescript', 'jsx']}).program.body.filter(node => node.type === 'ImportDeclaration').flatMap(node =>
            node.specifiers.map(item => ({module: node.source.value, local: item.local.name,
                imported: item.type === 'ImportSpecifier' ? item.imported.name ?? item.imported.value : item.type,
                type: node.importKind === 'type' || item.importKind === 'type'})));
    }
    function sideEffectImports(source) {
        return parse(source, {sourceType: 'module', plugins: ['typescript', 'jsx']}).program.body
            .filter(node => node.type === 'ImportDeclaration' && !node.specifiers.length).map(node => node.source.value);
    }
    function stableJson(value) {
        if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
        if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableJson(value[key])).join(',') + '}';
        return JSON.stringify(value);
    }
    function payloadByIdentity(payload) {
        const result = JSON.parse(JSON.stringify(payload));
        assert.equal(new Set(result.types.map(type => type.id)).size, result.types.length, 'Publication type IDs are unique');
        assert.equal(new Set(result.register_functions.map(fn => fn.signature)).size, result.register_functions.length);
        assert.equal(new Set(result.rls_policies.map(policy => policy.file_name)).size, result.rls_policies.length);
        result.rls_policies.sort((a,b) => a.file_name.localeCompare(b.file_name));
        result.register_functions.sort((a,b) => a.signature.localeCompare(b.signature));
        result.types.sort((left, right) => left.id.localeCompare(right.id));
        for (const type of result.types) if (type.reference_type_ids !== undefined) {
            assert.ok(Array.isArray(type.reference_type_ids)); type.reference_type_ids.sort();
        }
        result.dynamic_query_value_roles = result.dynamic_query_value_roles.map(stableJson).sort().map(value => JSON.parse(value));
        let literals = 0;
        result.trigger_dispatch_sql = result.trigger_dispatch_sql.replace(
            /(CREATE OR REPLACE FUNCTION a_view_field_metadata\(owner_id text, field_id text\)\nRETURNS jsonb LANGUAGE sql IMMUTABLE AS \$body\$\nSELECT )'((?:''|[^'])*)'(::jsonb #> ARRAY\[owner_id,field_id\];)/,
            (whole, prefix, json, suffix) => {literals++; return prefix + "'" + stableJson(JSON.parse(json.replaceAll("''", "'"))).replaceAll("'", "''") + "'" + suffix;});
        assert.equal(literals, 1, 'Only the known JSON object literal can ignore key order; all other SQL stays exact');
        return result;
    }
    function inside(directory, relative) {
        assert.ok(!relative.split(/[\\/]/).some(part => part.startsWith('.')));
        const file = path.resolve(directory, relative);
        assert.ok(file.startsWith(directory + path.sep), 'Path stays in its explicit physical root');
        return file;
    }
    async function sourceFile(relative) {
        const file = inside(root, relative); assert.equal(await fs.realpath(file), file); return file;
    }
    async function physical(relative, mustExist = true) {
        const file = inside(fixture, relative);
        assert.equal(await fs.realpath(mustExist ? file : path.dirname(file)), mustExist ? file : path.dirname(file));
        return file;
    }
    async function writeNew(relative, source) {
        const file = inside(fixture, relative); await fs.mkdir(path.dirname(file), {recursive: true});
        await physical(relative, false); await fs.writeFile(file, source, {flag: 'wx'});
    }
    async function copyCanonicalSources() {
        const pending = [canonical + '/md.tsx', canonical + '/md-forms.tsx'];
        for (let index = 0; index < pending.length; index++) {
            const file = pending[index]; if (copied.has(file)) continue;
            assert.ok(file.startsWith(canonical + '/') && !file.includes('/sites/'));
            const source = await fs.readFile(await sourceFile(file));
            copied.set(file, source); initialHashes.set(file, hash(source)); await writeNew(file, source);
            if (!/\.tsx?$/.test(file)) continue;
            for (const module of sourceModulePaths$(source.toString('utf8'))) {
                const specifier = module.replace(/\?raw$/, '');
                if (!specifier.startsWith('.') && !specifier.startsWith(canonical + '/')) continue;
                const target = specifier.startsWith('.') ? path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier)) : specifier;
                assert.ok(target.startsWith(canonical + '/') && !target.includes('/sites/'), 'Canonical source graph has no generated metadata fallback');
                if (/\.(?:tsx?|sql|css)$/.test(target) || target.endsWith('.json')) {pending.push(target); continue;}
                assert.ok(!path.posix.extname(target), 'Only declared configuration source extensions');
                let selected;
                for (const extension of ['.tsx', '.ts']) {
                    const candidate = inside(root, target + extension);
                    try {if ((await fs.stat(candidate)).isFile()) {selected = target + extension; break;}}
                    catch (error) {if (error.code !== 'ENOENT') throw error;}
                }
                assert.ok(selected, 'Referenced canonical source exists: ' + target); pending.push(selected);
            }
        }
    }
    async function extractActualTree() {
        const source = await fs.readFile(await sourceFile('src/platform/configurator/root-layout.tsx'), 'utf8');
        const ast = parse(source, {sourceType: 'module', plugins: ['typescript', 'jsx']});
        const names = ['isMetadataClassToken', 'configuratorClassStore', 'configuratorClassOwner', 'setConfiguratorClassOwner',
            'standardAttributesFor', 'fillMetadataTree', 'fillMetadataGroup', 'metadataFolderRows', 'addMetadataRow',
            'addMetadataElement', 'standardAttributeValueType', 'metadataDescription', 'addStandardAttributes', 'findMetadataGroup',
            'standardAttributeRules', 'markChangedUpward', 'formFieldRoles', 'memoryObjectFieldRoles', 'persistentFieldRoles', 'registerFieldRoles',
            'standard', 'folder', 'values', 'commands', 'dba_metadata_row'];
        const locals = ['fieldsAutoGroup', 'valuesAutoGroup', 'commandsAutoGroup', 'triggerAutoGroup', 'metadataGroups'];
        const found = new Map();
        function visit(node) {
            if (!node || typeof node !== 'object') return;
            if (['FunctionDeclaration', 'ClassDeclaration', 'VariableDeclarator'].includes(node.type) && node.id?.type === 'Identifier' && [...names, ...locals].includes(node.id.name)) {
                assert.ok(!found.has(node.id.name), 'Each actual tree declaration must be unique: ' + node.id.name);
                found.set(node.id.name, {start: node.start, end: node.end, text: (node.type === 'VariableDeclarator' ? 'const ' : '') + source.slice(node.start, node.end) + (node.type === 'VariableDeclarator' ? ';' : '')});
            }
            for (const value of Object.values(node)) {
                if (Array.isArray(value)) for (const child of value) visit(child);
                else if (value && typeof value === 'object') visit(value);
            }
        }
        visit(ast.program);
        assert.equal(found.size, names.length + locals.length);
        const declarationText = names.map(name => found.get(name).text).join('\n');
        const localText = locals.map(name => found.get(name).text).join('\n');
        const references = sourceReferences$(declarationText + '\n' + localText);
        const imports = [];
        for (const node of ast.program.body) {
            if (node.type !== 'ImportDeclaration') continue;
            const selected = node.specifiers.filter(item => references.has(item.local.name));
            if (!selected.length) continue;
            assert.ok(selected.every(item => ['ImportSpecifier', 'ImportDefaultSpecifier'].includes(item.type)), 'Preserve actual named/default source imports');
            const named = selected.filter(item => item.type === 'ImportSpecifier').map(item => source.slice(item.start, item.end));
            const defaults = selected.filter(item => item.type === 'ImportDefaultSpecifier').map(item => item.local.name);
            const bindings = [...defaults, ...(named.length ? ['{' + named.join(', ') + '}'] : [])];
            imports.push('import ' + bindings.join(', ') + ' from ' + JSON.stringify(node.source.value) + ';');
        }
        const module = imports.join('\n') + '\nimport {initMetadata} from "src/platform/metadata/metadata-init";\n' + declarationText + `
export function makeActualTree$(configuration) {
    for (const class$ of [folder, values, commands, standard, dba_metadata_row]) if (class$.spec_$.children$ !== 1) initMetadata(class$, false);
    let nextId = 0;
    class Rows {
        constructor(parentRow) {this.parentRow = parentRow; this.rows = [];}
        [Symbol.iterator]() {return this.rows[Symbol.iterator]();}
        clear() {this.rows.length = 0;}
        addLast() {const row = {id: ++nextId, parentRow: this.parentRow, marked_deleted$: false, is_new$: false, changed$: false}; row.children = new Rows(row); this.rows.push(row); return row;}
    }
    const form = {metadata_tree$: new Rows(undefined)};
    ${localText}
    fillMetadataTree(form, configuration, metadataGroups);
    return form.metadata_tree$;
}
`;
        await writeNew('actual-configurator-tree.tsx', module);
        return {source: 'src/platform/configurator/root-layout.tsx', sourceSha256: hash(source), declarationNames: names.concat(locals),
            slices: Object.fromEntries([...found].map(([name, item]) => [name, {start: item.start, end: item.end, sha256: hash(source.slice(item.start, item.end))}])),
            fixtureAdapter: 'Row storage only; actual tree selection, standard preparation/projection, owner attachment, changed flags and sync functions are unchanged'};
    }
    async function bundle() {
        const fixtureLocations = devClassSourcePlugin({sourceRoot: fixture, ideaProject: 'source-roundtrip-fixture'});
        const platformLocations = devClassSourcePlugin({sourceRoot: root, ideaProject: 'source-roundtrip-platform'});
        const platformPrefix = path.join(root, 'src/platform') + path.sep;
        const result = await build({root, configFile: false, envFile: false, logLevel: 'error',
            plugins: [fixtureLocations.plugin, {...platformLocations.plugin, name: 'roundtrip-platform-class-source',
                transform(code, id) {
                    if (!path.resolve(id.split('?', 1)[0]).startsWith(platformPrefix)) return;
                    return platformLocations.plugin.transform.call(this, code, id);
                }}],
            resolve: {alias: [{find: /^solutions\.demo\/demo_typeser(?=\/|$)/, replacement: path.join(fixture, canonical)}, {find: 'src', replacement: path.join(root, 'src')}]},
            define: {__IS_DEV__: '1', __DEV_TOKEN__: '"source-roundtrip-fixture"', 'import.meta.env.TYPESER_ENVIRONMENT': '"dev"', 'process.env.NODE_ENV': '"production"'},
            build: {write: false, minify: false, target: 'esnext', lib: {entry: path.join(fixture, 'roundtrip-entry.tsx'), name: 'DemoRoundtrip', formats: ['iife']}}});
        const output = [result].flat().flatMap(item => item.output).find(item => item.type === 'chunk' && item.isEntry);
        assert.ok(output); return output.code;
    }
    function context(fetchAdapter) {
        const document = {nodeType: 9, addEventListener() {}, removeEventListener() {}};
        function element(tag = 'div') {return {nodeType: 1, tagName: tag.toUpperCase(), nodeName: tag.toUpperCase(), ownerDocument: document,
            style: {}, setAttribute() {}, removeAttribute() {}, addEventListener() {}, removeEventListener() {}, appendChild() {}, removeChild() {},
            classList: {add() {}, remove() {}, contains() {return false;}, toggle() {}}};}
        const rootElement = element();
        document.body = element('body'); document.documentElement = element('html'); document.createElement = element;
        document.getElementById = id => {assert.equal(id, 'root'); return rootElement;};
        const window = {document, location: new URL('http://fixture.invalid/'), addEventListener() {}, removeEventListener() {}, open() {}, close() {},
            getComputedStyle() {return {};}, navigator: {userAgent: 'source-only'}, matchMedia() {return {matches: false, addEventListener() {}, removeEventListener() {}};}};
        document.defaultView = window;
        const storage = {getItem() {return null;}, setItem() {}, removeItem() {}};
        return vm.createContext({window, self: window, document, navigator: window.navigator, sessionStorage: storage, localStorage: storage,
            console, URL, URLSearchParams, TextEncoder, TextDecoder, AbortController, Blob, performance, crypto: globalThis.crypto,
            setTimeout, clearTimeout, queueMicrotask, Response, fetch: fetchAdapter});
    }

    async function io(url, options) {
        assert.equal(options.method, 'POST'); assert.equal(options.headers['X-Deploy-Token'], 'source-roundtrip-fixture');
        assert.ok(String(url).startsWith('/api/dev/')); const endpoint = String(url).slice('/api/dev/'.length), request = JSON.parse(options.body);
        operations.push({endpoint});
        if (endpoint === 'get-md') {
            assert.ok(copied.has(request.filePath)); return Response.json({ok: 1, source_protocol: 2, content: await fs.readFile(await physical(request.filePath), 'utf8')});
        }
        if (endpoint === 'complete-save-files') {assert.equal(request.saveId, 'demo-source-roundtrip'); return Response.json({ok: 1});}
        assert.equal(endpoint, 'save-files', 'No Save Sites, publication or other endpoint in canonical round-trip');
        const staged = [];
        for (const operation of request) {
            const file = operation.filePath;
            assert.ok(file === canonical + '/md-styles.module.css' || file === canonical + '/md.tsx' || file === canonical + '/md-forms.tsx' || file.startsWith(canonical + '/forms/') || file.startsWith(canonical + '/triggers/'));
            assert.ok(copied.has(file)); assert.equal(operation.newFilePath, undefined); assert.ok(!operation.createIfAbsent);
            const original = await fs.readFile(await physical(file), 'utf8'); let replacement;
            if (operation.wholeFile) {assert.equal(operation.expectedContent, original); replacement = operation.replacement;}
            else {
                assert.ok(file.endsWith('.sql')); assert.equal(operation.blockStart, '--<<MD'); assert.equal(operation.blockEnd, '--MD>>');
                const start = original.indexOf(operation.blockStart), end = original.indexOf(operation.blockEnd);
                assert.equal(start, 0); assert.ok(end > start);
                const eol = original.startsWith(operation.blockStart + '\r\n') ? '\r\n' : '\n';
                replacement = operation.blockStart + eol + operation.replacement.replace(/\r?\n/g, eol) + eol + original.slice(end);
                assert.equal(hash(replacement), initialHashes.get(file), 'Existing SQL bytes must be preserved: ' + file);
            }
            staged.push({file, original, replacement});
        }
        for (const item of staged) assert.equal(await fs.readFile(await physical(item.file), 'utf8'), item.original);
        for (const item of staged) await fs.writeFile(await physical(item.file), item.replacement);
        operations.push({endpoint: 'fixture-write-summary', files: staged.map(item => ({path: item.file, beforeSha256: hash(item.original), afterSha256: hash(item.replacement)}))});
        return Response.json({ok: 1, save_id: 'demo-source-roundtrip', written: staged.length, created: 0, renamed: 0});
    }
    async function currentHashes() {return Object.fromEntries(await Promise.all([...copied.keys()].map(async file => [file, hash(await fs.readFile(await physical(file)))])));}
    try {
        await copyCanonicalSources(); report.copiedSources = copied.size;
        const completion = spawnSync(process.execPath, [path.join(root, 'src/tooling/complete-metadata-source.mjs'), canonical + '/md.tsx', '--check'], {cwd: fixture, encoding: 'utf8', windowsHide: true});
        report.sourceCompletion = {exitCode: completion.status, stdout: completion.stdout, stderr: completion.stderr};
        assert.equal(completion.status, 0, completion.stdout + completion.stderr);
        report.actualTree = await extractActualTree();
        await writeNew('roundtrip-entry.tsx', "\nimport {initMetadata} from 'src/platform/metadata/metadata-init';\nimport {configuration, app_site, app_user, trigger, demo_request_state, demo_request, demo_request_permission} from 'solutions.demo/demo_typeser/md';\nimport {forms} from 'solutions.demo/demo_typeser/md-forms';\nimport {demo_home} from 'solutions.demo/demo_typeser/forms/demo_home';\nimport {demo_request$form_object} from 'solutions.demo/demo_typeser/forms/demo_request$form_object';\nimport {md_trigger, attr_standard, sys_string100} from 'src/platform/metadata/metadata';\nimport {saveConfigurationToTs} from 'src/platform/configurator/save-to-ts';\nimport {buildPostgresConfigurationPayload$} from 'src/platform/configurator/save-to-pg';\nimport {makeActualTree$} from './actual-configurator-tree';\nexport async function run$(save$) {\n    initMetadata(configuration, true, forms);\n    const tree$ = makeActualTree$(configuration), clean$ = ![...tree$][0].changed$;\n    if (!clean$) throw new Error('Fresh demo tree must already be clean; do not erase changed flags');\n    const classes$ = [configuration, app_site, app_user, trigger, demo_home, demo_request_state, demo_request, demo_request$form_object];\n    if (classes$.map(type$ => type$.code$).join(',') !== '201,202,1,203,204,205,206,209') throw new Error('Retained class identities changed');\n    const containers$ = Object.values(configuration.children).filter(type$ => type$.prototype instanceof md_trigger);\n    if (containers$.length !== 1 || containers$[0] !== trigger) throw new Error('Expected only trigger203');\n    if (Object.values(configuration.children).some(type$ => [207, 208].includes(type$.code$))) throw new Error('Retired container code reused');\n    if (!Object.hasOwn(demo_request_state.fields_$, 'description$') || demo_request_state.fields_$.description$.metadata_$ !== attr_standard || demo_request_state.fields_$.description$.value_type$ !== sys_string100) throw new Error('Own enum description missing');\n    if (demo_request.fields_$.state$.value_type$ !== demo_request_state || demo_request.fields_$.requested_by$.value_type$ !== app_user) throw new Error('Reference class tokens changed');\n    if (demo_request.main_object_form$ !== demo_request$form_object || demo_request$form_object.owner$ !== demo_request) throw new Error('Native editor owner changed');\n    if (demo_request.create_new_$().state$ !== demo_request_state.new$ || demo_request_permission.adjust_value$().can_edit_requests$ !== false) throw new Error('Default status/grant changed');\n    if ('can_edit_requests$' in app_user.fields_$ || demo_request_permission.code$ <= 0 || [207, 208].includes(demo_request_permission.code$)) throw new Error('Private permission ownership/identity changed');\n    const codes$ = Object.values(trigger.values_$).map(value$ => value$.code$).sort((a$, b$) => a$ - b$);\n    const existing$ = ['initialize$', 'allow_local_substitution$', 'app_user$read$', 'app_user$write$', 'demo_request$read$', 'demo_request$write$', 'demo_request_permission$read$', 'demo_request_permission$write$', 'mcp_install$', 'mcp_finalize$', 'mcp$'];\n    if (new Set(codes$).size !== codes$.length || codes$.some(id$ => !Number.isSafeInteger(id$) || id$ <= 0 || id$ === 12 || id$ === 13) || existing$.some((name$, i$) => trigger.values_$[name$]?.code$ !== i$ + 1)) throw new Error('Published operation identities changed or collide');\n    const snapshot$ = {classes: classes$.map(type$ => ({name: type$.name, code: type$.code$})), siteRefs: [app_site.admin$.ref_guid_$, app_site.app$.ref_guid_$],\n        statusRefs: [demo_request_state.new$.ref_guid_$, demo_request_state.in_progress$.ref_guid_$, demo_request_state.resolved$.ref_guid_$],\n        operations: Object.entries(trigger.values_$).map(([name$, value$]) => ({name: name$, code: value$.code$, kind: value$.trigger_type$.id$, sources: [...value$.event_source$].map(row$ => row$.value$.name), sites: [...value$.sites$].map(row$ => row$.value$.ref_guid_$), handler: value$.handler$})).sort((left$, right$) => left$.code - right$.code),\n        hiddenUserSites: [...app_user.sites$].length, permission: {code: demo_request_permission.code$, fields: Object.values(demo_request_permission.fields_$).map(field$ => ({name: field$.name$, code: field$.code$, kind: field$.info_register_kind$.id$})), sites: [...demo_request_permission.sites$].length, defaultGrant: demo_request_permission.adjust_value$().can_edit_requests$}};\n    const payload$ = buildPostgresConfigurationPayload$(configuration, 'demo_typeser', []).payload$;\n    if (save$) {const saved$ = await saveConfigurationToTs(configuration, tree$); await saved$.complete$();}\n    return {clean: clean$, snapshot: snapshot$, payload: payload$};\n}\n");
        const customBefore = new Map([...copied].filter(([file]) => file.startsWith(canonical + '/forms/')).map(([file, source]) => [file, {
            code: customCode(source.toString('utf8')), bindings: importBindings(sourceOutsideMdBlocks$(source.toString('utf8'))), sideEffects: sideEffectImports(source.toString('utf8'))}]));
        let first, firstSavedHashes, firstReloadedPayload;
        for (const phase of [0, 1, 2]) {
            const code = await bundle(), sandbox = context(io);
            vm.runInContext(code, sandbox, {timeout: 20000});
            const result = JSON.parse(JSON.stringify(await sandbox.DemoRoundtrip.run$(phase < 2)));
            const hashes = await currentHashes();
            await writeNew('phase-' + phase + '.json', JSON.stringify({result, hashes}, null, 2) + '\n');
            for (const [file, custom] of customBefore) {
                const source = await fs.readFile(await physical(file), 'utf8'), bindings = importBindings(source);
                assert.equal(customCode(source), custom.code, 'Canonical JSX/custom code/comments preserved: ' + file);
                for (const binding of custom.bindings) assert.ok(bindings.some(item => JSON.stringify(item) === JSON.stringify(binding)), 'Custom import binding preserved: ' + file + '/' + binding.local);
                assert.deepEqual(sideEffectImports(source), custom.sideEffects, 'Side-effect import order preserved: ' + file);
            }
            for (const [file, original] of initialHashes) if (file.includes('/triggers/') || file.includes('/playback/')) assert.equal(hashes[file], original, 'SQL/playback preserved: ' + file);
            if (!first) {first = result; firstSavedHashes = hashes;}
            else {
                assert.deepEqual(result.snapshot, first.snapshot, 'Identity/refs/handlers survive fresh reload');
                assert.equal(hash(stableJson(payloadByIdentity(result.payload))), hash(stableJson(payloadByIdentity(first.payload))), 'Actual publication values/identities/SQL survive canonical round-trip');
                assert.deepEqual(hashes, firstSavedHashes, 'Second generation and inspect-only reload preserve canonical bytes');
                if (phase === 1) firstReloadedPayload = result.payload;
                else assert.equal(hash(JSON.stringify(result.payload)), hash(JSON.stringify(firstReloadedPayload)), 'Entire raw payload is stable after canonical ordering is established');
            }
            report.phases.push({phase, save: phase < 2, freshModuleLoad: true, cleanTree: result.clean, bundleSha256: hash(code)});
        }
        const generatedFiles = [...copied.keys()].filter(file => /\.tsx?$/.test(file)).map(file => inside(fixture, file));
        const generatedTsconfig = {
            extends: path.join(root, 'tsconfig.json'),
            compilerOptions: {noEmit: true, types: ['react', 'node'], typeRoots: [path.join(root, 'node_modules/@types')], paths: {
                'solutions.demo/demo_typeser/*': [path.join(fixture, canonical, '*')],
                'src/*': [path.join(root, 'src', '*')],
                'typeser-apps.json': [path.join(root, 'common-resources/typeser-demo-apps.json')],
            }},
            files: [...generatedFiles, path.join(root, 'node_modules/vite/client.d.ts'), path.join(root, 'src/env.d.ts'), path.join(root, 'css-modules.d.ts')],
            include: [], exclude: [],
        };
        await writeNew('tsconfig.generated-canonical.json', JSON.stringify(generatedTsconfig, null, 2) + '\n');
        const typecheckArgs = [path.join(root, 'node_modules/typescript/bin/tsc'), '--project', path.join(fixture, 'tsconfig.generated-canonical.json'), '--noEmit'];
        const typed = spawnSync(process.execPath, typecheckArgs, {cwd: fixture, encoding: 'utf8', windowsHide: true});
        await writeNew('generated-canonical-typecheck.log', (typed.stdout ?? '') + (typed.stderr ?? ''));
        report.generatedCanonicalTypecheck = {command: [process.execPath, ...typecheckArgs], exitCode: typed.status,
            files: generatedFiles, ambientFiles: generatedTsconfig.files.slice(generatedFiles.length),
            paths: generatedTsconfig.compilerOptions.paths, helperAndDriverIncluded: false};
        assert.equal(typed.status, 0, 'Generated canonical TypeScript must pass; see ' + path.join(fixture, 'generated-canonical-typecheck.log'));
        report.status = 'PASS'; report.identities = first.snapshot; report.operations = operations;
        report.payloadComparison = {initial: 'Identity-keyed types, role rows/reference memberships, JSON object keys in one metadata literal; every other value/SQL/order exact', postSaveFreshReloads: 'Entire raw payload exact'};
        report.savedCanonicalSources = firstSavedHashes; report.saveSitesOrSqlOrJavaOrNetworkExecuted = false;
        await writeNew('result.json', JSON.stringify(report, null, 2) + '\n');
        console.log(JSON.stringify({status: report.status, fixtureRoot: fixture, phases: report.phases.length, canonicalSources: copied.size, report: path.join(fixture, 'result.json')}));
    } catch (error) {
        report.status = 'FAIL'; report.error = {name: error.name, message: error.message, stack: error.stack}; report.operations = operations;
        await writeNew('failed-result.json', JSON.stringify(report, null, 2) + '\n');
        console.error(JSON.stringify({status: report.status, fixtureRoot: fixture, report: path.join(fixture, 'failed-result.json')}));
        throw error;
    }
}
await main();
