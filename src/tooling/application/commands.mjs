import {readFileSync, realpathSync} from 'node:fs';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {build, createServer} from 'vite';
import {staticFrontPage, typeSerSources} from '../package-sources.mjs';
import {devClassSourcePlugin} from '../../../dist/vite-class-source.mjs';
import {settings, startDatabase, stopDatabase} from './database.mjs';
import {startHost} from './host.mjs';

function registryFor(root) {
    return JSON.parse(readFileSync(path.join(root, 'typeser-apps.json'), 'utf8'));
}

function siteConfig(root, registry, app) {
    const sources = typeSerSources({configurator: app.requestMode === 'dba'});
    const configuration = path.resolve(root, registry.schemas[app.schema].sourcePath);
    return {...sources, plugins: [...sources.plugins, staticFrontPage(app.requestMode)], configFile: false, envDir: false, root: path.resolve(root, app.sourcePath),
        publicDir: path.resolve(root, app.assets.publicDir),
        cacheDir: path.join(root, 'node_modules/.vite', String(app.targets.dev.entryPointId)),
        resolve: {...sources.resolve, alias: {...sources.resolve.alias,
            '#typeser/configuration': path.join(configuration, 'md.tsx'), '#typeser/forms': path.join(configuration, 'md-forms.tsx')}},
    };
}

export async function buildApplication(project, key) {
    const root = realpathSync.native(project);
    const registry = registryFor(root);
    const apps = Object.entries(registry.applications).filter(([id, app]) =>
        (!key || id === key) && app.targets.dev && !['auth', 'dba'].includes(app.requestMode));
    if (apps.length !== 1) throw new Error('Select a registered application with typeser build <application-key>.');
    const config = siteConfig(root, registry, apps[0][1]);
    await build({...config, build: {...config.build, outDir: path.join(root, 'dist')}});
}

export async function developApplication(project) {
    const root = realpathSync.native(project);
    const plan = settings(root);
    if (!plan.ready) throw new Error('Finish npm create typeser for this directory before running the development application.');
    const registry = registryFor(root);
    const platformRoot = realpathSync.native(fileURLToPath(new URL('../../../', import.meta.url)));
    const sites = [];
    const databaseOwner = {};
    let host;
    let started;
    let input;
    let finish;
    let stopping = false;
    const stopped = new Promise(resolve => { finish = () => { stopping = true; resolve(); }; });
    process.once('SIGINT', finish);
    process.once('SIGTERM', finish);
    process.once('SIGHUP', finish);
    try {
        started = startDatabase(root, plan, databaseOwner);
        host = await startHost(root, plan, registry);
        for (const app of Object.values(registry.applications).filter(app => app.targets.dev)) {
            const port = app.targets.dev.entryPointId;
            const config = siteConfig(root, registry, app);
            const token = app.requestMode === 'dba' ? JSON.parse(readFileSync(path.join(root, 'secrets/dev-secrets.json'), 'utf8')).TYPESER_DEPLOY_TOKEN : '';
            const locations = devClassSourcePlugin({sourceRoot: root, ideaProject: path.basename(root), platformRoot});
            const site = await createServer({...config, plugins: [...config.plugins, locations.plugin],
                css: {modules: {generateScopedName: locations.generateScopedName}},
                define: {...config.define, __IS_DEV__: 1, __DEV_TOKEN__: JSON.stringify(token),
                    'import.meta.env.TYPESER_ENVIRONMENT': '"dev"',
                    'import.meta.env.TYPESER_PACKAGE_IMPORTS': '"true"'},
                server: {host: '127.0.0.1', port, strictPort: true, fs: {allow: [root],
                    deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/secrets/**',
                        root.split(path.sep).join('/').replace(/([*?()[\]{}!])/g, '\\$1') + '/.local/**']}}});
            sites.push(site);
            await site.listen();
            console.log(app.name + '  http://localhost:' + (port + 1) + (app.requestMode === 'auth' ? '/' : '/?token=1'));
        }
        console.log('Press q and Enter, or Ctrl+C, to stop.');
        input = createInterface({input: process.stdin, terminal: false});
        input.on('line', line => { if (line.trim().toLowerCase() === 'q') finish(); });
        await Promise.race([
            stopped,
            host.done.then(async () => {
                if (stopping) return;
                // On Windows Ctrl+C, the console signal can reach the shared-console Java child milliseconds before SIGINT runs here.
                await delay(100);
                if (!stopping) throw new Error('The Java host stopped. See .local/host.log');
            }),
        ]);
    } finally {
        input?.close();
        process.off('SIGINT', finish);
        process.off('SIGTERM', finish);
        process.off('SIGHUP', finish);
        try { await Promise.all(sites.map(site => site.close())); }
        finally { try { await host?.stop(); } finally { if (started) stopDatabase(root, plan, databaseOwner); } }
    }
}
