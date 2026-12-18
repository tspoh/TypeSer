import path from 'node:path';
import {readFileSync, realpathSync} from 'node:fs';
import {AppCatalog} from './app-catalog.ts';
import {resolveApplication, validateRegistry} from './app-registry.ts';
import {readConfigurationPackage} from './configuration-packages.ts';
import {LauncherPaths} from './launcher-paths.ts';

function projectFile(root, relative) {
    if (relative.toLowerCase().split(/[/\\]/).some(part => ['.', '..', '.git', 'node_modules'].includes(part))) throw new Error('Expected an application source');
    const file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep) || realpathSync(file) !== file) throw new Error('Expected a physical file in the application: ' + relative);
    return file;
}

export function configurationTarget(root, environment, schema, solution, packaged) {
    const paths = packaged ? null : new LauncherPaths(root);
    const catalog = paths && new AppCatalog(paths);
    let source;
    if (packaged) {
        const file = projectFile(root, 'typeser-apps.json');
        source = {file, registry: validateRegistry(JSON.parse(readFileSync(file, 'utf8')), undefined, true)};
    } else {
        source = solution ? catalog.solution(solution) : process.env.TYPESER_APPS_FILE
            ? catalog.sourceFor(process.env.TYPESER_APPS_FILE) : catalog.configurations.get(schema);
    }
    if (!source || !Object.hasOwn(source.registry.environments, environment) ||
            !Object.hasOwn(source.registry.schemas, schema) || !Object.hasOwn(source.registry.schemas[schema].targets, environment))
        throw new Error(`No registered configuration ${schema} in ${environment}`);
    const dbas = Object.entries(source.registry.applications).filter(([, app]) => app.schema === schema &&
        app.requestMode === 'dba' && app.authoring.start && app.actions.includes('start') && app.targets[environment]);
    if (dbas.length !== 1) throw new Error(`Expected one registered authoring DBA for ${schema} in ${environment}, found ${dbas.length}`);
    const app = catalog ? catalog.resolve(source, environment, dbas[0][0]) : resolveApplication(source.registry, environment, dbas[0][0]);
    const sourcePath = source.registry.schemas[schema].sourcePath;
    // Only registered, direct configuration packages and the bundled example can supply read-only metadata.
    const bundledDemo = packaged && schema === 'demo_typeser' && sourcePath === 'node_modules/typeser/solutions.demo/demo_typeser';
    return {paths, source, app, sourcePath, bundledDemo};
}

export function authoringTarget(root, environment, schema, solution, packaged) {
    const {paths, source, app, sourcePath, bundledDemo} = configurationTarget(root, environment, schema, solution, packaged);
    const installed = packaged && sourcePath.startsWith('node_modules/') && !bundledDemo
        ? readConfigurationPackage(root, sourcePath) : null;
    const file = name => paths ? paths.file(sourcePath + '/' + name) : bundledDemo
        ? projectFile(realpathSync(path.join(root, sourcePath)), name) : projectFile(root, path.join(sourcePath, name));
    return {schema, environment, application: app.key, database: app.env.database, origin: app.proxyOrigin,
        siteId: app.app.siteId, sourcePath, assetsOrigin: app.assetsOrigin, registryFile: path.resolve(root, source.file),
        md: installed ? installed.md : file('md.tsx'), forms: installed ? installed.forms : file('md-forms.tsx')};
}
