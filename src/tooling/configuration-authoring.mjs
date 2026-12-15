import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFileSync, realpathSync} from 'node:fs';
import {compileFunction} from 'node:vm';
import {debuglog} from 'node:util';
import {build} from 'vite';
import {AppCatalog} from './app-catalog.ts';
import {resolveApplication, validateRegistry} from './app-registry.ts';
import {readConfigurationPackage} from './configuration-packages.ts';
import {LauncherPaths} from './launcher-paths.ts';
import {localDeployToken} from './local-settings.ts';
import {localHttpFetch} from './application/local-http.mjs';
import {devClassSourcePlugin} from './vite-dev-class-source.ts';

function projectFile(root, relative) {
    if (relative.toLowerCase().split(/[/\\]/).some(part => ['.', '..', '.git', 'node_modules'].includes(part))) throw new Error('Expected an application source');
    const file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep) || realpathSync(file) !== file) throw new Error('Expected a physical file in the application: ' + relative);
    return file;
}

function authoringTarget(root, environment, schema, solution, packaged) {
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
    const installed = packaged && sourcePath.startsWith('node_modules/') && !bundledDemo
        ? readConfigurationPackage(root, sourcePath) : null;
    const file = name => paths ? paths.file(sourcePath + '/' + name) : bundledDemo
        ? projectFile(realpathSync(path.join(root, sourcePath)), name) : projectFile(root, path.join(sourcePath, name));
    return {schema, environment, application: app.key, database: app.env.database, origin: app.proxyOrigin,
        siteId: app.app.siteId, sourcePath, assetsOrigin: app.assetsOrigin, registryFile: path.resolve(root, source.file),
        md: installed ? installed.md : file('md.tsx'), forms: installed ? installed.forms : file('md-forms.tsx')};
}

async function compileAuthoring(root, target, platform) {
    const entry = 'virtual:typeser-configuration-authoring';
    const classSources = devClassSourcePlugin({sourceRoot: root, ideaProject: path.basename(path.resolve(root)), platformRoot: platform});
    const result = await build({root, mode: 'development', configFile: false, envDir: false, publicDir: false, logLevel: 'error',
        css: {modules: {generateScopedName: classSources.generateScopedName}},
        plugins: [classSources.plugin, {
            name: 'selected-configuration-authoring',
            resolveId(id) { if (id === entry) return '\0' + entry; },
            load(id) {
                if (id === '\0' + entry) return [
                    'export * as metadata from "typeser-selected-configuration";',
                    'export {forms} from "typeser-selected-forms";',
                    'export {runConfigurationSave$} from "src/platform/configurator/authoring-command";',
                ].join('\n');
            },
        }],
        resolve: {dedupe: ['react', 'react-dom'], alias: {'src/platform': path.join(platform ?? root, 'src/platform'),
            'src/auth': path.join(platform ?? root, 'src/auth'), src: path.join(root, 'src'),
            ...(target.sourcePath === '.' ? {} : {[target.sourcePath]: path.resolve(root, target.sourcePath)}),
            'typeser-selected-configuration': target.md, 'typeser-selected-forms': target.forms, 'typeser-apps.json': target.registryFile}},
        define: {__IS_DEV__: '1', 'import.meta.env.DEV': 'true', 'import.meta.env.PROD': 'false',
            'process.env.NODE_ENV': '"development"', 'import.meta.env.TYPESER_ENVIRONMENT': JSON.stringify(target.environment),
            'import.meta.env.TYPESER_PACKAGE_IMPORTS': JSON.stringify(platform ? 'true' : 'false'),
            'import.meta.env.TYPESER_ASSETS_ORIGIN': JSON.stringify(target.assetsOrigin)},
        build: {write: false, minify: false, target: 'esnext', modulePreload: false,
            rolldownOptions: {input: entry, preserveEntrySignatures: 'strict',
                output: {format: 'cjs', exports: 'named', keepNames: true, codeSplitting: false}}},
    });
    const chunks = [result].flat().flatMap(bundle => bundle.output).filter(item => item.type === 'chunk');
    if (chunks.length !== 1 || !chunks[0].isEntry) throw new Error('Expected one executable configuration authoring module');
    if (!['metadata', 'forms', 'runConfigurationSave$'].every(name => chunks[0].exports.includes(name)))
        throw new Error('The configuration authoring module is missing a required export');
    // The ordinary generators receive the same relative fetch API and token as the browser.
    // Both bindings belong to this invocation. No global is replaced and no bundle contains a credential.
    return compileFunction(chunks[0].code, ['module', 'exports', 'fetch', '__DEV_TOKEN__', 'console'], {filename: 'typeser-configuration-authoring.cjs'});
}

async function executeAuthoring(compiled, target, operation, token, firstPublicationOnly) {
    let cookie;
    const openResponses = new Set();
    async function request(route, options) {
        const url = new URL(route, target.origin);
        if (url.origin !== target.origin || !url.pathname.startsWith('/api/')) throw new Error('Expected an API on the selected DBA origin');
        const headers = new Headers(options.headers);
        headers.set('Origin', target.origin);
        if (cookie) headers.set('Cookie', cookie);
        // Java binds IPv4 127.0.0.1; connect directly over IPv4 without proxy while preserving logical Host and Origin.
        try {
            const response = await localHttpFetch(url, {...options, headers, redirect: 'error'});
            const release = () => { openResponses.delete(tracked); };
            const tracked = {
                get status() { return response.status; },
                get statusText() { return response.statusText; },
                get ok() { return response.ok; },
                get headers() { return response.headers; },
                get url() { return response.url; },
                get bodyUsed() { return response.bodyUsed; },
                body: response.body ? {
                    async cancel(...args) {
                        release();
                        return await response.body.cancel(...args);
                    },
                } : null,
                async arrayBuffer() {
                    try { return await response.arrayBuffer(); }
                    finally { release(); }
                },
                async text() {
                    try { return await response.text(); }
                    finally { release(); }
                },
                async json() {
                    try { return await response.json(); }
                    finally { release(); }
                },
            };
            openResponses.add(tracked);
            return tracked;
        } catch (error) {
            throw new Error(`Cannot reach ${url.pathname} on ${target.origin}: ${error.cause?.code ?? error.code ?? error.message}`);
        }
    }
    const jsonPost = body => ({method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    try {
        const response = await request('/api/auth/init', jsonPost({devUser: '1'}));
        if (!response.ok) { try { await response.body?.cancel(); } catch { /* Already closed or errored. */ } throw new Error(`DBA sign-in failed (HTTP ${response.status}) on ${target.origin}`); }
        const init = await response.json();
        if (init.ok !== 1) throw new Error('DBA sign-in refused: ' + (init.msg?.join('\n') || init.er || 'unknown response'));
        const sessions = response.headers.getSetCookie().map(value => value.split(';', 1)[0]).filter(pair => pair.startsWith('R1_SESSION_'));
        if (sessions.length !== 1) throw new Error('DBA sign-in did not issue exactly one local session cookie');
        [cookie] = sessions;
        if (init.configuration_schema !== target.schema || init.originMode !== target.siteId ||
                init.email !== '1@localhost' || init.debug_auth_allowed !== true)
            throw new Error('DBA sign-in did not confirm the selected configuration, site and local administrator');
        if (operation !== 'save-to-pg' && init.source_authoring_allowed !== true)
            throw new Error('The Java host has disabled configuration source authoring');
        const module = {exports: {}};
        compiled(module, module.exports, request, token, {...console, log: debuglog('typeser-authoring')});
        const {runConfigurationSave$, metadata, forms} = module.exports;
        return await runConfigurationSave$(operation, metadata, forms, init.configuration_schema, firstPublicationOnly,
            target.sourcePath.startsWith('node_modules/'));
    } finally {
        if (cookie) {
            try {
                const response = await request('/api/auth/logout', jsonPost({}));
                if (!response.ok) {
                    try { await response.body?.cancel(); } catch { /* Already closed or errored. */ }
                    throw new Error();
                }
                if ((await response.json()).ok !== 1) throw new Error();
            } catch { console.error('Could not confirm logout of the ephemeral DBA session.'); }
        }
        for (const response of openResponses) {
            try { await response.body?.cancel(); } catch { /* Already consumed or closed. */ }
        }
        openResponses.clear();
    }
}

async function main() {
    const packaged = process.argv[2] === '--package';
    const [operation, environment, schema, ...flags] = process.argv.slice(packaged ? 3 : 2);
    const dryRun = flags.includes('--dry-run');
    if (dryRun) flags.splice(flags.indexOf('--dry-run'), 1);
    const firstPublicationOnly = operation === 'save-to-pg' && flags.includes('--first-publication-only');
    if (firstPublicationOnly) flags.splice(flags.indexOf('--first-publication-only'), 1);
    if (!['save-to-ts','save-sites','save-to-pg'].includes(operation) || !environment || !schema ||
        (flags.length && (packaged || flags.length !== 2 || flags[0] !== '--solution')))
        throw new Error('Use save-to-ts|save-sites|save-to-pg <environment> <registered schema> [--dry-run]. ' +
            'Use --first-publication-only with save-to-pg for first publication without source synchronization.');
    const platform = packaged ? realpathSync(fileURLToPath(new URL('../', import.meta.url))) : undefined;
    const root = packaged ? realpathSync(process.cwd()) : fileURLToPath(new URL('../../', import.meta.url));
    const target = authoringTarget(root, environment, schema, flags[1], packaged);
    if (packaged && target.sourcePath.startsWith('node_modules/') && operation !== 'save-to-pg')
        throw new Error('Installed configurations are read-only. Save TypeScript or site sources in your own configuration.');
    const identity = {operation, environment, database: target.database, schema, application: target.application,
        origin: target.origin, sourcePath: target.sourcePath};
    if (dryRun) { console.log(JSON.stringify(identity, null, 2)); return; }
    const compiled = await compileAuthoring(root, target, platform);
    const token = localDeployToken(environment, root);
    const result = await executeAuthoring(compiled, target, operation, token, firstPublicationOnly);
    console.log(JSON.stringify({...identity, ...result}, null, 2));
}

main().catch(error => {
    console.error((error.publication_outcome$ ? '[' + error.publication_outcome$ + '] ' : '') + error.message);
    process.exitCode = 1;
});
