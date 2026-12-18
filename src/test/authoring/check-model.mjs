import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {planModelSources} from '../../tooling/model-sources.mjs';

function snapshot(root) {
    const entries = readdirSync(root, {recursive: true, withFileTypes: true});
    return entries.map(entry => {
        const file = path.join(entry.parentPath, entry.name);
        return path.relative(root, file) + (entry.isFile() ? ':' + createHash('sha256').update(readFileSync(file)).digest('hex') : '');
    }).sort();
}

export function checkModel() {
    const root = realpathSync(path.resolve(import.meta.dirname, '../../..'));
    const checkout = path.join(root, 'scripts/typeser.mjs');
    const cli = path.join(root, 'src/tooling/check-model.mjs');
    const work = mkdtempSync(path.join(realpathSync(tmpdir()), 'model-check-'));
    const project = path.join(work, 'app');
    const dir = 'solutions/fixture';
    const put = (file, text) => writeFileSync(path.join(project, file), text);
    const source = file => readFileSync(path.join(root, 'solutions.demo/empty_template', file), 'utf8');
    const md = source('md.tsx'), form = source('forms/empty_home.tsx'), registrySource = source('md-forms.tsx');
    const model = text => put(dir + '/md.tsx', text);
    const home = text => put(dir + '/forms/empty_home.tsx', text);
    const forms = text => put(dir + '/md-forms.tsx', text);
    const complete = flag => spawnSync(process.execPath, [path.join(root, 'src/tooling/complete-metadata-source.mjs'),
        dir + '/md.tsx', flag], {cwd: project, windowsHide: true, encoding: 'utf8'});
    const alreadyComplete = files => {
        const before = snapshot(project);
        const check = complete('--check');
        assert.equal(check.status, 0, check.stderr);
        const write = complete('--write');
        assert.equal(write.status, 0, write.stderr);
        assert.ok(write.stdout.includes('Completed 0 files from ' + files + ' current'), write.stdout);
        assert.deepEqual(snapshot(project), before);
    };
    const completionFails = message => {
        const before = snapshot(project);
        for (const flag of ['--check', '--write']) {
            const result = complete(flag);
            assert.equal(result.status, 1, result.stdout);
            assert.match(result.stderr, message);
            assert.deepEqual(snapshot(project), before);
        }
    };
    const args = ['check-model', 'dev', 'empty_template'];
    const run = (script, argv, expected = 0, cwd = project) => {
        const result = spawnSync(process.execPath, ['--permission', '--allow-fs-read=*', script, ...argv], {
            cwd, env: {...process.env, TYPESER_APPS_FILE: undefined}, windowsHide: true, encoding: 'utf8', timeout: 60000,
        });
        assert.equal(result.status, expected, result.stderr + result.stdout);
        assert.equal(result.stderr, '');
        assert.doesNotMatch(result.stdout, /SENSITIVE_FIXTURE|\x1b/);
        return result.stdout;
    };
    const verify = (status, code, argv = args, script = cli, cwd = project) => {
        const before = snapshot(project);
        const result = JSON.parse(run(script, [...argv, '--json'], status === 'ok' ? 0 : 1, cwd));
        assert.equal(result.format, 1);
        assert.equal(result.operation, 'check-model');
        assert.equal(result.status, status, JSON.stringify(result));
        assert.deepEqual(result.checks, ['metadata-identities', 'managed-imports']);
        if (status === 'ok') assert.deepEqual(result.diagnostics, []);
        else {
            assert.equal(result.diagnostics[0].code, code, JSON.stringify(result));
            for (const item of result.diagnostics) assert.ok(item.message && item.next);
        }
        assert.deepEqual(snapshot(project), before);
        return result;
    };
    try {
        mkdirSync(path.join(project, dir, 'forms'), {recursive: true});
        const registry = JSON.parse(readFileSync(path.join(root, 'common-resources/typeser-demo-apps.json')));
        registry.schemas.empty_template.sourcePath = dir;
        const saveRegistry = () => put('typeser-apps.json', JSON.stringify(registry));
        saveRegistry();
        forms(registrySource);
        home(form);
        model(md);
        assert.equal(run(checkout, []), run(checkout, ['--help']));
        assert.match(run(checkout, []), /check-model/);
        assert.equal(run(checkout, args), run(checkout, args));
        assert.deepEqual(verify('ok', null, args, checkout), verify('ok', null, ['--solution', 'empty_template', ...args], checkout));
        for (const extra of [['--dry-run'], ['--json'], ['--write'], ['--first-publication-only'], ['extra'], ['--solution', 'other']])
            verify('failed', 'ARGUMENTS', [...args, ...extra], checkout);
        verify('failed', 'ARGUMENTS', ['--dry-run', ...args], checkout);
        verify('failed', 'ARGUMENTS', ['--solution', 'empty_template', '--solution', 'empty_template', ...args], checkout);
        verify('failed', 'TARGET', ['--solution', 'unknown', ...args], checkout);
        verify('failed', 'ARGUMENTS', ['check-model', 'dev', 'solutions/fixture/md.tsx']);
        verify('failed', 'ARGUMENTS', ['check-model', 'dev']);
        verify('failed', 'TARGET', ['check-model', 'wrong', 'empty_template']);
        verify('failed', 'TARGET', ['check-model', 'dev', 'unknown']);
        verify('failed', 'TARGET', args, cli, work);
        assert.equal(verify('ok').sourcePath, dir);
        verify('invalid', 'MISSING_SOURCE', ['check-model', 'dev', 'demo_typeser']);
        const brokenClass = (file, text, entity, line, instance = false) => {
            const original = readFileSync(path.join(project, dir, file), 'utf8');
            try {
                put(dir + '/' + file, text);
                const result = verify('invalid', 'INVALID_DECLARATION');
                const issue = result.diagnostics[0];
                assert.deepEqual([issue.file, issue.line, issue.entity], [dir + '/' + file, line, entity]);
                assert.match(issue.message, instance ? /not static/ : /missing/i);
                assert.match(issue.message, /spec_\$/);
                assert.match(issue.next, /static spec_\$/);
                return result;
            } finally {
                put(dir + '/' + file, original);
            }
        };
        const typo = text => text.replace('spec_$:', 'spce_$:');
        const instance = text => text.replace('static spec_$:', 'spec_$:');
        const missingRoot = brokenClass('md.tsx', typo(md), 'configuration', 8);
        assert.deepEqual(brokenClass('md.tsx', typo(md), 'configuration', 8), missingRoot);
        brokenClass('md.tsx', instance(md), 'configuration', 9, true);
        brokenClass('md.tsx', md.replace('spec_$: MdModelClassSpec<App_site>', 'spce_$: MdModelClassSpec<App_site>'), 'app_site', 16);
        const formFile = 'forms/empty_home.tsx';
        brokenClass(formFile, typo(form), 'empty_home', 10);
        brokenClass(formFile, instance(form), 'empty_home', 12, true);
        const inherited = form.slice(0, form.indexOf('    static spec_$:')) + form.slice(form.indexOf('\n}'));
        brokenClass(formFile, inherited, 'empty_home', 10);
        const renamed = md.replace('md_metadata,', 'md_metadata as Root,').replace('extends md_metadata', 'extends Root');
        model(renamed);
        verify('ok');
        brokenClass('md.tsx', typo(renamed), 'configuration', 8);
        const namespaced = md.replace('md_metadata, ', '').replace('extends md_metadata', 'extends Core.md_metadata') +
            '\nimport * as Core from "typeser";\n';
        brokenClass('md.tsx', typo(namespaced), 'configuration', 8);
        model(md.replace('static spec_$: MdModelClassSpec<Configuration> = {', 'static spec_$ = () => ({')
            .replace('} as const satisfies MdModelClassSpec<Configuration>;', '});'));
        assert.equal(verify('invalid', 'INVALID_DECLARATION').diagnostics[0].entity, 'configuration');
        model(md);
        forms(registrySource.replace('{empty_home}', '{empty_home as Start}').replace('[empty_home]', '[Start]'));
        verify('ok');
        brokenClass(formFile, inherited, 'empty_home', 10);
        const start = registrySource.replace('{empty_home}', '{Start}').replace('[empty_home]', '[Start]');
        const viaIndex = start.replace('./forms/empty_home', './form-index');
        const checkStart = (registryText, original) => {
            forms(registryText);
            home(original);
            verify('ok');
            brokenClass(formFile, typo(original), 'empty_home', 10);
        };
        put(dir + '/form-index.ts', 'export {empty_home as Start} from "./forms/empty_home";\n');
        checkStart(viaIndex, form);
        checkStart(start, form.replace('export class empty_home', 'class empty_home') + '\nexport {empty_home as Start};\n');
        put(dir + '/form-index.ts', 'export {empty_home} from "./forms/empty_home";\n');
        const alias = viaIndex.replace('{Start}', '{empty_home as Start}');
        checkStart(alias, form);
        alreadyComplete(4);
        // A genuine second binding for Start must still prevent every planned edit.
        put(dir + '/other.ts', 'export class Other {}\n');
        forms(alias.replace('/*<<MD*/', '/*<<MD*/\nimport {Other as Start} from "./other";'));
        model(md.replace('code$: 102', 'code$: 0'));
        assert.equal(verify('invalid', 'INVALID_DECLARATION').diagnostics[0].file, dir + '/md-forms.tsx');
        completionFails(/md-forms\.tsx: incompatible generated import Start/);
        model(md);
        put(dir + '/other.ts', 'export class Start {enabled = true}\n');
        put(dir + '/form-index.ts', 'import type {Start as Helper} from "./other";\nexport {empty_home as Start} from "./forms/empty_home";\n');
        checkStart(viaIndex, form);
        // A local helper with the public name must not be mistaken for the exported form.
        put(dir + '/form-index.ts', 'class Start {}\nexport {First as Start} from "./forward";\n');
        put(dir + '/forward.ts', 'import {empty_home as Home} from "./forms/empty_home";\nexport {Home as First};\n');
        checkStart(viaIndex, form);
        put(dir + '/form-index.ts', 'export * from "./loop";\nexport * from "./forward";\n');
        put(dir + '/loop.ts', 'export * from "./form-index";\nexport type {empty_home as Start} from "./helper-types";\n');
        put(dir + '/helper-types.ts', 'export class empty_home {enabled = true}\n');
        put(dir + '/forward.ts', 'export {type Form, empty_home as Start} from "./forms/empty_home";\n');
        checkStart(viaIndex, form);
        // Two independent paths to the same class are unambiguous.
        put(dir + '/loop.ts', 'export {empty_home as Start} from "./forms/empty_home";\n');
        checkStart(viaIndex, form);
        const completeSite = (registryText, formPath, ...modules) => {
            const files = new Set(['md.tsx', 'md-forms.tsx', formPath, ...modules].map(file => dir + '/' + file));
            const expected = md.replace('code$: 102', 'code$: 105');
            model(md.replace('code$: 102', 'code$: 0'));
            assert.equal(verify('needs_completion', 'DRAFT_CODE').files, files.size);
            const before = snapshot(project);
            for (const strict of [true, false]) {
                const plan = planModelSources(project, dir, {strict});
                assert.deepEqual(new Set(plan.sources.keys()), files);
                assert.deepEqual(plan.changed, [[dir + '/md.tsx', expected]]);
            }
            assert.deepEqual(snapshot(project), before);
            const assigned = complete('--write');
            assert.equal(assigned.status, 0, assigned.stderr);
            assert.ok(assigned.stdout.includes('Completed 1 files from ' + files.size + ' current'), assigned.stdout);
            assert.equal(readFileSync(path.join(project, dir, 'md.tsx'), 'utf8'), expected);
            assert.equal(readFileSync(path.join(project, dir, formPath), 'utf8'), form);
            assert.equal(readFileSync(path.join(project, dir, 'md-forms.tsx'), 'utf8'), registryText);
            alreadyComplete(files.size);
            assert.equal(verify('ok').files, files.size);
        };
        // Only the .ts entry reaches the registered form and reserves its code 104.
        for (const [name, entry, from] of [
            ['form-index', 'form-index', './forms/empty_home'],
            ['form-list', 'form-list/index', '../forms/empty_home'],
        ]) {
            const registryText = registrySource.replace('./forms/empty_home', './' + name);
            mkdirSync(path.dirname(path.join(project, dir, entry)), {recursive: true});
            put(dir + '/' + entry + '.ts', 'export {empty_home} from "' + from + '";\n');
            put(dir + '/' + entry + '.tsx', 'export const info = "auxiliary";\n');
            forms(registryText);
            assert.equal(verify('ok').files, 4);
            brokenClass(formFile, typo(form), 'empty_home', 10);
            completeSite(registryText, formFile, entry + '.ts');
            model(md);
        }
        forms(registrySource);
        model(md + '\nclass SimpleHelper {enabled = true}\n');
        verify('ok');
        model(md.replace('code$: 102', 'code$: 0'));
        brokenClass(formFile, typo(form), 'empty_home', 10);
        verify('needs_completion', 'DRAFT_CODE');
        model(md);
        model(md.replace('code$: 102', 'code$: 101'));
        const issue = verify('invalid', 'DUPLICATE_CODE').diagnostics[0];
        assert.deepEqual([issue.file, issue.line, issue.entity, issue.value], [dir + '/md.tsx', 20, 'app_site', 101]);
        assert.deepEqual(issue.related, {file: dir + '/md.tsx', line: 10, entity: 'configuration'});
        model(md);
        home(form.replace('code$: 104', 'code$: 101'));
        const across = verify('invalid', 'DUPLICATE_CODE').diagnostics[0];
        assert.deepEqual([across.file, across.line, across.entity], [dir + '/forms/empty_home.tsx', 14, 'empty_home']);
        assert.deepEqual(across.related, issue.related);
        home(form);
        const type = (name, code, fields = '') => '\nexport class ' + name + ' extends md_memory_object {\n' +
            'static spec_$ = {staticFieldValues$: () => ({code$: ' + code + '}), instanceFields$: () => ({' + fields + '})}}\n';
        // Only the imported child is registered, not the same-named helper in a different module.
        put(dir + '/child.ts', type('detail', 200));
        put(dir + '/other.ts', 'export class detail {enabled = true}\n');
        model('import "./other";\n' + md.replace('/*<<MD*/', '/*<<MD*/\nimport {detail as Child} from "./child";')
            .replace('[app_site, app_user, trigger]', '([app_site, app_user, trigger, Child] as const)'));
        verify('ok');
        brokenClass('child.ts', type('CustomBase', 201) + 'export class detail extends CustomBase {}\n', 'detail', 4);
        model(md);
        const field = 'title$: {role: attr_scalar, type: sys_string100, code$: 1}';
        model(md + type('first', 200, field) + type('second', 201, field));
        verify('ok');
        model(md + type('first', 200, field + ',' + field.replace('title$', 'name$')));
        const collision = verify('invalid', 'DUPLICATE_CODE').diagnostics[0];
        assert.deepEqual([collision.entity, collision.related.entity], ['first.name$', 'first.title$']);
        model(md + type('first', 0));
        verify('needs_completion', 'DRAFT_CODE');
        model(md + type('first', 0) + type('second', 0));
        assert.deepEqual(verify('needs_completion', 'DRAFT_CODE').diagnostics.map(item => item.entity), ['first', 'second']);
        assert.equal(complete('--check').status, 1);
        assert.equal(complete('--write').status, 0);
        assert.equal(complete('--check').status, 0);
        assert.equal(readFileSync(path.join(project, dir, 'md.tsx'), 'utf8'), md + type('first', 105) + type('second', 106));
        alreadyComplete(3);
        assert.equal(complete('--check').status, 0);
        verify('ok');
        // An asset-like suffix can name a TypeScript module that owns a metadata identity.
        model(md);
        const invoice = 'forms/invoice.pdf.tsx';
        const invoicePath = dir + '/' + invoice;
        const invoiceRegistry = registrySource.replace('./forms/empty_home', './forms/invoice.pdf');
        forms(invoiceRegistry);
        put(invoicePath, form);
        assert.equal(verify('ok').files, 3);
        brokenClass(invoice, typo(form), 'empty_home', 10);
        put(invoicePath, form.replace('code$: 104', 'code$: 101'));
        const conflict = verify('invalid', 'DUPLICATE_CODE').diagnostics[0];
        assert.deepEqual([conflict.file, conflict.line, conflict.entity, conflict.value], [invoicePath, 14, 'empty_home', 101]);
        assert.deepEqual(conflict.related, issue.related);
        put(invoicePath, form);
        completeSite(invoiceRegistry, invoice);
        forms(registrySource);
        unlinkSync(path.join(project, invoicePath));
        model(md + type('first', 0) + type('second', 0));
        home(form.replace('code$: 104', 'code$: 102'));
        verify('invalid', 'DUPLICATE_CODE');
        home(form);
        for (const code of [1, 0xff00, 1.5, 'compute()', -20]) {
            model(md + type('first', code));
            verify('invalid', code === 'compute()' || code < 0 ? 'INVALID_DECLARATION' : 'INVALID_CODE');
        }
        model(md + '\nimport {registerType as retain} from "typeser";\n' +
            'export class shared extends md_scalars {static readonly shared_domain_$ = true; ' +
            'static spec_$ = retain(this, {staticFieldValues$: () => ({code$: -2110})})}\n');
        verify('ok');
        model(md);
        home(form.replace('import {app_site} from "../md";', ''));
        assert.equal(verify('needs_completion', 'MANAGED_IMPORTS').diagnostics[0].file, dir + '/forms/empty_home.tsx');
        for (const [extension, template] of [['ico', 'empty_template'], ['svg', 'demo_typeser']]) {
            const name = 'badge.' + extension;
            put(dir + '/forms/' + name, readFileSync(path.join(root, 'solutions.demo', template, 'app/public/favicon.' + extension)));
            home('import icon from "./' + name + '";\n' + form + '\nexport const badgeUrl = icon;\n');
            assert.equal(verify('ok').files, 3);
        }
        // TypeScript and the asset loader can choose different files for this import.
        put(dir + '/forms/badge.svg.ts', 'export default "module";\n');
        model(md.replace('code$: 102', 'code$: 0'));
        const ambiguous = verify('invalid', 'AMBIGUOUS_SOURCE').diagnostics[0];
        assert.deepEqual([ambiguous.file, ambiguous.line, ambiguous.target],
            [dir + '/' + formFile, 1, dir + '/forms/badge.svg']);
        completionFails(/empty_home\.tsx:1.*badge\.svg/);
        model(md);
        home('import icon from "./badge.svg?url";\n' + form + '\nexport const badgeUrl = icon;\n');
        assert.equal(verify('ok').files, 3);
        home('import icon from "./badge.svg.ts";\n' + form + '\nexport const badgeUrl = icon;\n');
        assert.equal(verify('ok').files, 4);
        home(form.replace(/\r?\n/g, '\r\n'));
        model(md.replace(/\r?\n/g, '\r\n') + 'import "./helper";\n');
        put(dir + '/trigger.sql.ts', type('ignoredRaw', 101));
        put(dir + '/helper.ts', 'import "./md"; import "./file.css"; import "./logo.svg"; import "external"; import "./trigger.sql?raw";\n' +
            'import "./font.woff2"; import "./clip.webm"; import "./poster.avif"; import "./manual.pdf"; throw Error("SENSITIVE_FIXTURE");');
        assert.equal(verify('ok').files, 4);
        const missing = (file, line, target) => {
            const result = verify('invalid', 'MISSING_SOURCE');
            const issue = result.diagnostics[0];
            assert.deepEqual([issue.file, issue.line, issue.target], [dir + '/' + file, line, dir + '/' + target]);
            assert.match(issue.next, /restore.*file.*import/i);
            return result;
        };
        put(dir + '/helper.ts', 'export {x} from "./missing";');
        missing('helper.ts', 1, 'missing');
        put(dir + '/helper.ts', 'import "./md";\nexport {Tax} from "./domain.v2";');
        missing('helper.ts', 2, 'domain.v2');
        model(md);
        for (const name of ['empty.home', 'empty_new']) {
            forms(registrySource.replace('./forms/empty_home', './forms/' + name));
            missing('md-forms.tsx', 2, 'forms/' + name);
        }
        forms(registrySource);
        model(md + '\nconst SENSITIVE_FIXTURE = ;');
        assert.ok(verify('invalid', 'SYNTAX_ERROR').diagnostics[0].line);
        const order = md + '\nimport {Order} from "./order.fields";';
        model(order);
        const line = order.split('\n').length;
        assert.deepEqual(missing('md.tsx', line, 'order.fields'), missing('md.tsx', line, 'order.fields'));
        assert.match(run(cli, args, 1), /MISSING_SOURCE .*md\.tsx:\d+ .*order\.fields/);
        assert.equal(complete('--check').status, 0);
        const suffixes = ['.ts', '.tsx', '/index.ts', '/index.tsx'];
        for (const name of ['order.fields', 'order.pdf']) {
            model(name === 'order.fields' ? order : md + '\nexport {Order} from "./order.pdf";');
            for (const suffix of suffixes) {
                const target = dir + '/' + name + suffix;
                mkdirSync(path.dirname(path.join(project, target)), {recursive: true});
                put(target, 'export const Order = 1;\n');
                try {
                    assert.equal(verify('ok').files, 4);
                    assert.match(complete('--check').stdout, /PASS: 4 current/);
                } finally {
                    unlinkSync(path.join(project, target));
                }
            }
        }
        // An explicit extension wins. Otherwise files precede directory indexes.
        const orderFile = dir + '/order.fields';
        const resolvesOrder = (specifier, expected) => {
            model(order.replace('./order.fields', './order.fields' + specifier));
            const {sources} = planModelSources(project, dir);
            assert.equal(sources.size, 4);
            assert.ok(sources.has(orderFile + expected), expected);
        };
        mkdirSync(path.join(project, orderFile), {recursive: true});
        for (const suffix of suffixes) put(orderFile + suffix, 'export const Order = 1;\n');
        for (const suffix of suffixes) resolvesOrder(suffix, suffix);
        for (const suffix of suffixes) {
            resolvesOrder('', suffix);
            unlinkSync(path.join(project, orderFile + suffix));
        }
        model(order);
        put(dir + '/order.fields.ts', type('conflict', 101));
        const duplicate = verify('invalid', 'DUPLICATE_CODE').diagnostics[0];
        assert.deepEqual([duplicate.file, duplicate.line, duplicate.entity, duplicate.value], [dir + '/order.fields.ts', 3, 'conflict', 101]);
        assert.deepEqual(duplicate.related, issue.related);
        model(md + '\nimport "../outside";');
        verify('failed', 'SOURCE_PATH');
        model(md + '\nimport "./sites/bad";');
        verify('failed', 'SOURCE_PATH');
        const outside = path.join(work, 'other');
        mkdirSync(outside);
        writeFileSync(path.join(outside, 'other.ts'), 'throw Error("SENSITIVE_FIXTURE")');
        symlinkSync(outside, path.join(project, dir, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
        model(md + '\nimport "./linked/other";');
        verify('failed', 'SOURCE_PATH');
        model(md + '\nimport "./linked/order.fields";');
        verify('failed', 'SOURCE_PATH');
        model(md + '\nimport "./linked/invoice.pdf";');
        verify('failed', 'SOURCE_PATH');
        completionFails(/Source links are not allowed/);
        model(md);
        unlinkSync(path.join(project, dir, 'forms/empty_home.tsx'));
        assert.equal(verify('invalid', 'MISSING_SOURCE').diagnostics[0].target, dir + '/forms/empty_home');
        home(form);
        unlinkSync(path.join(project, dir, 'md.tsx'));
        assert.equal(verify('invalid', 'MISSING_SOURCE').diagnostics[0].file, dir + '/md.tsx');
        const dependency = 'node_modules/typeser/solutions.demo/demo_typeser';
        registry.schemas.demo_typeser.sourcePath = dependency;
        saveRegistry();
        mkdirSync(path.join(project, dependency, 'forms'), {recursive: true});
        put(dependency + '/md.tsx', md.replace('code$: 102', 'code$: 0'));
        put(dependency + '/md-forms.tsx', source('md-forms.tsx'));
        put(dependency + '/forms/empty_home.tsx', form);
        const installed = verify('needs_completion', 'DRAFT_CODE', ['check-model', 'dev', 'demo_typeser']);
        assert.equal(installed.readOnly, true);
        assert.match(installed.diagnostics[0].next, /source project/);
        assert.doesNotMatch(installed.diagnostics[0].next, /save:ts|save-to-ts/);
        put(dependency + '/forms/empty_home.tsx', inherited);
        assert.match(verify('invalid', 'INVALID_DECLARATION', ['check-model', 'dev', 'demo_typeser']).diagnostics[0].next, /source project/);
        put(dependency + '/forms/empty_home.tsx', form);
        registry.schemas.empty_template.sourcePath = '../other';
        saveRegistry();
        verify('failed', 'TARGET');
        put('typeser-apps.json', '{"SENSITIVE_FIXTURE"');
        verify('failed', 'TARGET');
        assert.equal(path.dirname(realpathSync(work)), realpathSync(tmpdir()));
        console.log('PASS: offline model checks, positions, import planning, scoped identities, targets, paths and file integrity');
    } finally {
        rmSync(work, {recursive: true, force: true});
    }
}

if (import.meta.main) checkModel();
