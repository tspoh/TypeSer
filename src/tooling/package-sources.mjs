import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import path from 'node:path';

import {configurationSqlBoundary} from './configuration-sql-boundary.mjs';

function checkLauncherImports() {
    return {
        name: 'typeser-launcher-imports',
        generateBundle(_options, bundle) {
            const launcher = Object.values(bundle).find(chunk => chunk.type === 'chunk' && chunk.isEntry && chunk.name === 'launcher');
            if (!launcher) return;
            const visited = new Set();
            const visit = chunk => {
                if (visited.has(chunk.fileName)) return;
                visited.add(chunk.fileName);
                const core = chunk.moduleIds.find(id => /(?:^|[\\/])src[\\/]platform[\\/]core[\\/]/.test(id));
                if (core) this.error(`Public launcher chunk ${chunk.fileName} contains ${core}`);
                for (const name of chunk.imports) {
                    if (bundle[name]?.type === 'chunk') visit(bundle[name]);
                }
            };
            visit(launcher);
        },
    };
}

/** One property dictionary is shared by all chunks in this build. */
export function runtimeBuild() {
    return {
        target: 'esnext', assetsDir: '', assetsInlineLimit: 0, modulePreload: false,
        minify: 'terser', terserOptions: {nameCache: {}, compress: {passes: 2}, mangle: {properties: {regex: /\$$/}}},
        rolldownOptions: {output: {entryFileNames: '[name]-[hash].mjs',
            plugins: [checkLauncherImports()],
            codeSplitting: {groups: [
                // Assign third-party modules before the launcher claims its platform dependencies.
                {name: 'qr', test: /[\\/]node_modules[\\/](?:qrcode|dijkstrajs)[\\/]/, priority: 4},
                {name: 'vendor', test: /[\\/]node_modules[\\/](?!typeser[\\/])/, priority: 3},
                {name: 'pre-auth', test: /[\\/]platform[\\/]auth[\\/]pre-auth\.tsx$/, priority: 2},
                {name: 'form-runtime', test: /[\\/]platform[\\/](?:ui[\\/]group[\\/]group-usual[\\/]group-layout\.ts|runtime[\\/](?:configuration-commands\.ts|app-manager\.tsx))$/, priority: 1},
            ]}}},
    };
}

function optionalQr() {
    const missing = '\0typeser-optional-qrcode';
    let importer;
    function installed(from) {
        try {
            createRequire(from).resolve('qrcode');
            return true;
        } catch (error) {
            if (error.code !== 'MODULE_NOT_FOUND') throw error;
            return false;
        }
    }
    return {
        name: 'typeser-optional-qrcode', enforce: 'pre',
        config(config, {command}) {
            // The browser build of qrcode uses CommonJS even when the consumer imports it lazily.
            if (command === 'serve' && installed(path.resolve(config.root ?? '.', 'package.json')))
                return {optimizeDeps: {include: ['qrcode']}};
        },
        configResolved(config) { importer = path.join(config.root, 'package.json'); },
        async resolveId(id, _importer, options) {
            if (id !== 'qrcode' && !id.startsWith('qrcode/')) return;
            if (!installed(importer)) return missing;
            return this.resolve(id, importer, {...options, skipSelf: true});
        },
        load(id) {
            if (id === missing) return 'export default null;';
        },
    };
}

/** A site may place its static front page at / and keep the application at /home. */
export function staticFrontPage(requestMode) {
    return {
        name: 'typeser-static-front-page',
        apply: 'serve',
        configureServer(server) {
            const dir = server.config.publicDir;
            if (!dir || !['corp', 'www'].includes(requestMode)) return;
            server.middlewares.use((req, _res, next) => {
                if ((req.method === 'GET' || req.method === 'HEAD') && req.url === '/' &&
                    existsSync(path.join(dir, 'landing.html'))) req.url = '/landing.html';
                next();
            });
        },
    };
}

/** Browser runtime defaults and source resolution for a TypeSer application. */
export function typeSerSources({configurator = false} = {}) {
    return {
        define: {__IS_DEV__: 0, __DEV_TOKEN__: '""'},
        build: runtimeBuild(),
        plugins: [configurationSqlBoundary(configurator), optionalQr()],
        resolve: {
            alias: {
                'src/platform': fileURLToPath(new URL('../platform', import.meta.url)),
                'src/auth': fileURLToPath(new URL('../auth', import.meta.url)),
            },
            dedupe: ['react', 'react-dom'],
            preserveSymlinks: false,
        },
        // Generated configurations also import the same package through this prefix.
        optimizeDeps: {
            // Platform modules live inside node_modules/typeser; pre-bundle CommonJS React entries explicitly.
            include: ['react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom', 'react-dom/client'],
            exclude: ['typeser', 'src/platform'],
        },
    };
}
