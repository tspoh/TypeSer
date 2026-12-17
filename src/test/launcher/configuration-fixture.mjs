import {execFileSync} from 'node:child_process';
import {cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {makeRegistry, writeJson} from '../../../packages/create-typeser/lib/project.mjs';

// Start with the blank model and its genuine DBA1 initializer. A second catalog row distinguishes the sample.
export function configurationFixture(parent, blank, defaults, version, schema, {legacy = false, extra = false, change} = {}) {
    const stage = mkdtempSync(path.join(parent, 'fixture-'));
    const folder = path.join(stage, 'package');
    mkdirSync(folder);
    cpSync(path.resolve(blank, '../../LICENSE'), path.join(folder, 'LICENSE'));
    for (const file of ['app', 'dba', 'forms', 'triggers', 'md.tsx', 'md-forms.tsx', 'tsconfig.json'])
        cpSync(path.join(blank, file), path.join(folder, file), {recursive: true});
    const registry = makeRegistry(defaults, {schema, base: 18000, name: schema, database: schema});
    registry.schemas[schema].sourcePath = '.';
    for (const key of ['dba', 'app']) {
        const site = registry.applications[schema + '.' + key];
        site.sourcePath = key;
        site.assets.publicDir = key + '/public';
    }
    if (extra) {
        const app = registry.applications[schema + '.app'];
        registry.schemas[schema].primaryApplication = schema + '.web';
        registry.applications[schema + '.web'] = app;
        delete registry.applications[schema + '.app'];
        registry.applications[schema + '.second'] = {...app, name: 'Second site', sourcePath: 'second',
            assets: {...app.assets, publicDir: 'second/public'}, targets: {dev: {...app.targets.dev, entryPointId: 18050}}};
        cpSync(path.join(folder, 'app'), path.join(folder, 'second'), {recursive: true});
    }
    const initializer = 'triggers/initialize-on_configuration_saved.sql';
    const meta = {initializer, cleanInitializer: 'setup/clean.sql', verifyScript: 'setup/verify.mjs'};
    const manifest = {name: '@typeser-example/' + schema + '-package', version: '1.0.0', type: 'module',
        imports: {'#typeser/configuration': './md.tsx', '#typeser/forms': './md-forms.tsx'},
        peerDependencies: {typeser: version}, license: 'Apache-2.0', ...(!legacy && {typeserTemplate: meta})};
    if (!legacy) {
        mkdirSync(path.join(folder, 'setup'));
        const sql = readFileSync(path.join(folder, initializer), 'utf8');
        writeFileSync(path.join(folder, meta.cleanInitializer), sql);
        writeFileSync(path.join(folder, initializer), sql.replace(/END;\r?\n\$initialize_empty\$;/,
            "    INSERT INTO app_user (ref$, description$, version$) VALUES (a_uuid_v7('0001')::app_user$_ref, 'Sample user', 0);\nEND;\n$initialize_empty$;"));
        writeFileSync(path.join(folder, meta.verifyScript), [
            "import {readFileSync} from 'node:fs';",
            "const sql = readFileSync(new URL('../" + initializer + "', import.meta.url), 'utf8');",
            "if (!sql.includes('Sample user')) throw new Error('Expected sample initializer');",
        ].join('\n'));
    }
    change?.(manifest, registry);
    writeJson(path.join(folder, 'package.json'), manifest);
    writeJson(path.join(folder, 'typeser-apps.json'), registry);
    const file = path.join(stage, schema + '.tgz');
    execFileSync('tar', ['-czf', file, '-C', stage, 'package'], {windowsHide: true});
    return {file, folder, manifest, registry};
}
