import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {existsSync, readdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {parse} from '@babel/parser';
import path from 'node:path';
import {minify} from 'terser';

import {configurationSqlBoundary} from './configuration-sql-boundary.mjs';
import {MCP_DISABLED_MESSAGE, isMcpPackageInstalled, isProjectMcpEnabled, mcpDisabledHtml, mcpPackageName} from './application/mcp.mjs';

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

/** Every chunk must avoid public keys used anywhere in the same build. */
export function runtimePropertyNames() {
    const reserved = new Set(['$']);
    const uses = new Map();
    let options;
    function record(key, rank, computed = false) {
        const name = key.type === 'Identifier' && !computed ? key.name : key.type === 'Literal' ? key.value : undefined;
        if (typeof name !== 'string') return;
        if (!name.endsWith('$')) reserved.add(name);
        else if (rank && /^[a-zA-Z_]\w*\$$/.test(name)) uses.set(name, (uses.get(name) ?? 0) + 1);
    }
    // Use the running Vite instance's AST. Importing another Vite here locks its native binding on Windows.
    function visit(node, rank) {
        if (!node?.type) return;
        switch (node.type) {
            case 'MemberExpression': record(node.property, rank, node.computed); break;
            case 'Property':
            case 'MethodDefinition':
            case 'PropertyDefinition': record(node.key, rank, node.computed); break;
            case 'BinaryExpression':
                if (node.operator === 'in') record(node.left, rank, true);
                break;
            case 'CallExpression':
                if (node.callee.type === 'MemberExpression' && node.callee.property.name === 'defineProperty' && node.arguments[1])
                    record(node.arguments[1], rank, true);
                break;
        }
        for (const child of Object.values(node)) {
            if (Array.isArray(child)) {
                for (const item of child) visit(item, rank);
            } else if (child?.type) visit(child, rank);
        }
    }
    return {
        name: 'typeser-runtime-property-names', apply: 'build', enforce: 'post',
        configResolved({build}) {
            const config = build.terserOptions;
            if (build.minify === 'terser' && config.nameCache && config.mangle?.properties?.regex) options = config;
        },
        transform(code, id, {moduleType}) {
            if (!options || (!/^[jt]sx?$/.test(moduleType) && !/\.[cm]?[jt]sx?(?:\?|$)/.test(id))) return;
            // Only rank application and platform fields, but reserve ordinary keys even in dependencies.
            const vendor = /[\\/]node_modules[\\/](?!typeser[\\/])/.test(id);
            visit(this.parse(code), !vendor);
        },
        async buildEnd(error) {
            if (error || !options) return;
            const properties = options.mangle.properties;
            for (const key of properties.reserved ?? []) reserved.add(key);
            properties.reserved = [...reserved].sort();
            if (!uses.size) return;
            // Prioritize frequent fields for compression. Reservations apply to every field, including the rest.
            const common = [...uses.keys()].sort((a, b) => uses.get(b) - uses.get(a) || (a < b ? -1 : a > b ? 1 : 0))
                .slice(0, 256);
            await minify('fields({' + common.join(',') + '})', {
                compress: false, nameCache: options.nameCache, mangle: {properties},
            });
        },
    };
}

/** One property dictionary is shared by all chunks in this build. */
export function runtimeBuild() {
    return {
        target: 'esnext', assetsDir: '', assetsInlineLimit: 0, modulePreload: false,
        minify: 'terser', terserOptions: {
            nameCache: {},
            compress: {passes: 2, reduce_funcs: false, collapse_vars: false, sequences: false, join_vars: false,
                arrows: false, typeofs: false, comparisons: false},
            mangle: {properties: {regex: /\$$/}},
        },
        rolldownOptions: {output: {entryFileNames: '[name]-[hash].mjs',
            // Rolldown minifies the linked chunks first. Terser then mangles $ properties with the shared name cache.
            minify: true,
            plugins: [checkLauncherImports()],
            codeSplitting: {groups: [
                // Keep application SVGs out of the shared React chunk loaded by the launcher.
                {name: 'icons', test: /[\\/]node_modules[\\/]@iconify-icons[\\/]/, priority: 4},
                {name: 'qr', test: /[\\/]node_modules[\\/](?:qrcode|dijkstrajs)[\\/]/, priority: 4},
                {name: 'vendor', test: /[\\/]node_modules[\\/](?!typeser[\\/])/, priority: 3},
                {name: 'pre-auth', test: /[\\/]platform[\\/]auth[\\/]pre-auth\.tsx$/, priority: 2},
                {name: 'form-runtime', test: /[\\/]platform[\\/](?:ui[\\/]group[\\/]group-usual[\\/]group-layout\.ts|runtime[\\/](?:configuration-commands\.ts|app-manager\.tsx))$/, priority: 1},
            ]}}},
    };
}

function parseModule(code) {
    return parse(code, {sourceType: 'module', plugins: ['typescript', 'jsx']}).program;
}

async function siteMetadata(context, entry) {
    async function readModule(file) {
        context.addWatchFile(file);
        return parseModule(await readFile(file, 'utf8'));
    }
    // Only a statically bound site can prove what it needs. Never execute metadata in the builder.
    if (!existsSync(entry)) return;
    const imports = (await readModule(entry)).body.filter(node => node.type === 'ImportDeclaration' &&
        (node.source.value === '#typeser/configuration' || /\/md(?:\.tsx)?$/.test(node.source.value)));
    if (imports.length !== 1) return;
    const metadata = await context.resolve(imports[0].source.value, entry);
    if (metadata && !metadata.external) return readModule(metadata.id);
}

// Restrict the optimization to a closed list of local metadata classes with known platform bases.
// Imported children, custom base classes and computed specs may provide reports.
function excludesReports(program) {
    if (!program) return false;
    function unwrap(node) {
        while (node?.type === 'TSAsExpression' || node?.type === 'TSSatisfiesExpression') node = node.expression;
        return node;
    }
    const bases = new Map();
    const classes = new Map();
    for (const node of program.body) {
        if (node.type === 'ImportDeclaration' && ['typeser', 'src/platform/metadata/metadata'].includes(node.source.value)) {
            for (const item of node.specifiers) if (item.type === 'ImportSpecifier') bases.set(item.local.name, item.imported.name);
        }
        const declaration = node.type === 'ExportNamedDeclaration' ? node.declaration : node;
        if (declaration?.type === 'ClassDeclaration' && declaration.id) classes.set(declaration.id.name, declaration);
    }
    const base = name => bases.get(classes.get(name)?.superClass?.name);
    if (base('configuration') !== 'md_metadata') return false;
    const fields = classes.get('configuration').body.body.filter(field => field.static);
    if (fields.length !== 1 || fields[0].computed || fields[0].key?.name !== 'spec_$') return false;
    const spec = unwrap(fields[0].value);
    if (spec?.type !== 'ObjectExpression' || !spec.properties.every(item => item.type === 'ObjectProperty' && !item.computed)) return false;
    const children = spec.properties.filter(item => (item.key.name ?? item.key.value) === 'children$');
    if (children.length !== 1 || children[0].value.type !== 'ArrowFunctionExpression') return false;
    const list = unwrap(children[0].value.body);
    return list.type === 'ArrayExpression' && list.elements.every(child => {
        const type = child?.type === 'Identifier' && base(child.name);
        return type && type.startsWith('md_') && type !== 'md_report';
    });
}

/** Limit the default report form and the offline palette to the metadata imported by this site. */
export function siteFeatures() {
    const noReportForm = '\0typeser-no-default-report-form';
    let entry;
    return {
        name: 'typeser-site-features', apply: 'build', enforce: 'pre',
        configResolved(config) {entry = path.join(config.root, 'main.tsx');},
        async resolveId(id, importer) {
            // Explicit imports by forms and configuration code always keep the full report API.
            if (id === '../skd/report-form' && /[\\/]platform[\\/]runtime[\\/]app-manager\.tsx$/.test(importer)
                && excludesReports(await siteMetadata(this, entry))) return noReportForm;
        },
        load(id) {
            if (id === noReportForm) return 'export default undefined;';
        },
        async transform(source, id) {
            if (!/[\\/]platform[\\/]metadata[\\/]subsystem-pictures\.ts$/.test(id)) return;
            const metadata = await siteMetadata(this, entry);
            if (!metadata) return;
            const names = new Set();
            function collect(node) {
                if (node.type === 'ObjectProperty' && (node.key.name ?? node.key.value) === 'picture$') {
                    if (node.value.type !== 'StringLiteral') return false;
                    names.add(node.value.value);
                }
                for (const child of Object.values(node)) {
                    if (Array.isArray(child)) {
                        for (const item of child) if (item?.type && !collect(item)) return false;
                    } else if (child?.type && !collect(child)) return false;
                }
                return true;
            }
            if (!collect(metadata)) return;
            const factory = parseModule(source).body.find(node => node.type === 'ExportNamedDeclaration' &&
                node.declaration?.id?.name === 'subsystemPictures$')?.declaration;
            const palette = factory?.body.body.find(node => node.type === 'ReturnStatement')?.argument;
            if (palette?.type !== 'ObjectExpression') this.error('Expected the subsystem picture catalogue');
            const entries = palette.properties.filter(entry => names.has(entry.key.name ?? entry.key.value))
                .map(entry => source.slice(entry.start, entry.end));
            // TypeScript removes the unused icon imports before bundling.
            return {code: source.slice(0, palette.start) + '{' + entries.join(',') + '}' + source.slice(palette.end), map: null};
        },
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
            // Both the public browser entry and its matrix encoder use CommonJS.
            if (command === 'serve' && installed(path.resolve(config.root ?? '.', 'package.json')))
                return {optimizeDeps: {include: ['qrcode', 'qrcode/lib/core/qrcode.js']}};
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

function resolveMcpProjectRoot(explicitRoot, viteRoot) {
    if (explicitRoot) return path.resolve(explicitRoot);
    const candidate = viteRoot ? path.resolve(viteRoot) : process.cwd();
    if (existsSync(path.join(candidate, 'package.json'))) return candidate;
    return process.cwd();
}

const NON_SCRIPT_ASSET_RE = /\.(?:css|scss|sass|less|styl|ico|png|svg|jpe?g|gif|webp|avif|woff2?|ttf|eot|otf|json|webmanifest|xml|txt|pdf|map)$/i;

function isHtmlImporter(importer) {
    if (typeof importer !== 'string' || !importer) return false;
    return /\.html?$/i.test(importer.split(/[?#]/, 1)[0]);
}

function shouldReplaceDisabledMcpEntry(id, requestImporter, options) {
    if (!id || id.startsWith('\0')) return false;
    const clean = id.split(/[?#]/, 1)[0];
    if (!clean || clean.startsWith('/@') || clean === 'vite/preload-helper' || clean.startsWith('vite/')) return false;
    if (/\.html?$/i.test(clean) && !/[?&]html-proxy\b/.test(id)) return false;
    if (NON_SCRIPT_ASSET_RE.test(clean)) return false;
    return Boolean(options?.isEntry) || isHtmlImporter(requestImporter);
}

function disabledMcpEntrySource() {
    return [
        `const message = ${JSON.stringify(MCP_DISABLED_MESSAGE)};`,
        `if (typeof document !== 'undefined') {`,
        `    document.title = 'MCP disabled';`,
        `    const container = document.getElementById('root') ?? document.body;`,
        `    if (container) {`,
        `        const main = document.createElement('main');`,
        `        const alert = document.createElement('p');`,
        `        alert.setAttribute('role', 'alert');`,
        `        alert.textContent = message;`,
        `        main.appendChild(alert);`,
        `        container.replaceChildren(main);`,
        `    }`,
        `}`,
        `throw new Error(message);`,
        '',
    ].join('\n');
}

export function optionalMcp({projectRoot, mcpEnabled, mcpSite = false, profile} = {}) {
    const disabledEntryPrefix = '\0typeser-mcp-disabled-entry:';
    let importer;
    let enabled;
    function computeEnabled(rootDir) {
        return typeof mcpEnabled === 'boolean' ? mcpEnabled : isProjectMcpEnabled(rootDir, process.env, {profile});
    }
    return {
        name: 'typeser-optional-mcp', enforce: 'pre',
        config(config, env) {
            const rootDir = resolveMcpProjectRoot(projectRoot, config.root);
            enabled = computeEnabled(rootDir);
            const result = {define: {'import.meta.env.TYPESER_MCP_ENABLED': JSON.stringify(enabled)}};
            // A disabled MCP site must never publish static public assets such as landing.html.
            if (env?.command === 'build' && !enabled && mcpSite) result.publicDir = false;
            return result;
        },
        configResolved(config) {
            const rootDir = resolveMcpProjectRoot(projectRoot, config.root);
            importer = path.join(rootDir, 'package.json');
            enabled = computeEnabled(rootDir);
        },
        configureServer(server) {
            if (enabled || !mcpSite) return;
            const html = mcpDisabledHtml();
            const length = Buffer.byteLength(html);
            server.middlewares.use((req, res, next) => {
                if (req.method !== 'GET' && req.method !== 'HEAD') return next();
                res.statusCode = 503;
                res.setHeader('Content-Type', 'text/html; charset=utf-8');
                res.setHeader('Cache-Control', 'no-store');
                res.setHeader('Content-Length', length);
                res.end(req.method === 'HEAD' ? undefined : html);
            });
        },
        transformIndexHtml(html) {
            if (enabled || !mcpSite) return html;
            const moduleScripts = html.match(/<script\b[^>]*\btype\s*=\s*(?:"module"|'module'|module)[^>]*>[\s\S]*?<\/script>/gi) ?? [];
            if (!moduleScripts.length) return mcpDisabledHtml();
            return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>MCP disabled</title></head>'
                + `<body><div id="root"></div><noscript><main><p role="alert">${MCP_DISABLED_MESSAGE}</p></main></noscript>`
                + moduleScripts.join('') + '</body></html>\n';
        },
        async resolveId(id, requestImporter, options) {
            if (!enabled && mcpSite && shouldReplaceDisabledMcpEntry(id, requestImporter, options)) {
                return disabledEntryPrefix + encodeURIComponent(id);
            }
            const pkg = mcpPackageName(id);
            if (!pkg) return;
            if (!enabled) {
                this.error(`${MCP_DISABLED_MESSAGE} Enable MCP dependencies (@modelcontextprotocol) to import "${pkg}".`);
            }
            if (!isMcpPackageInstalled(importer, pkg)) {
                this.error(`MCP is enabled for this project, but the optional package "${pkg}" is not installed. Install "${pkg}" or set typeser.mcp to false in package.json.`);
            }
            return this.resolve(id, importer, {...options, skipSelf: true});
        },
        load(id) {
            if (id.startsWith(disabledEntryPrefix)) return disabledMcpEntrySource();
        },
        generateBundle(_options, bundle) {
            if (enabled || !mcpSite) return;
            for (const item of Object.values(bundle)) {
                if (item.type === 'asset' && /\.html?$/i.test(item.fileName) && item.fileName !== 'index.html') {
                    item.source = mcpDisabledHtml();
                }
            }
        },
    };
}

// Vite copies public/ verbatim. A top-level *.static.css opts in to a content
// URL shared by the static pages. Only touch copies in the build directory.
function versionPageStyles(dir, bundle) {
    const copied = new Set(readdirSync(dir, {withFileTypes: true})
        .filter(entry => entry.isFile() && !Object.hasOwn(bundle, entry.name)).map(entry => entry.name));
    const styles = new Map();
    const pages = new Map();
    for (const file of copied) {
        if (!file.endsWith('.html')) continue;
        const html = readFileSync(path.join(dir, file), 'utf8');
        const updated = html.replace(/(<link\b[^>]*?\shref\s*=\s*["'](?:\.\/|\/)?)([\w.-]+\.static\.css)(?=["'?#])/gi,
            (_, prefix, name) => {
                if (!copied.has(name)) throw new Error(file + ': missing public stylesheet ' + name);
                if (!styles.has(name)) {
                    const bytes = readFileSync(path.join(dir, name));
                    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
                    const target = name.slice(0, -'.static.css'.length) + '-' + hash + '.css';
                    if (existsSync(path.join(dir, target))) throw new Error('Duplicate public asset ' + target);
                    styles.set(name, target);
                }
                return prefix + styles.get(name);
            });
        if (updated !== html) pages.set(file, updated);
    }
    for (const [name, target] of styles) renameSync(path.join(dir, name), path.join(dir, target));
    for (const [file, html] of pages) writeFileSync(path.join(dir, file), html);
}

/** A site may place its static front page at / and keep the application at /home. */
export function staticFrontPage(requestMode) {
    const frontPage = ['corp', 'www'].includes(requestMode);
    return {
        name: 'typeser-static-front-page',
        writeBundle: {
            order: 'pre', sequential: true,
            handler({dir}, bundle) {
                if (frontPage && dir && existsSync(path.join(dir, 'landing.html'))) versionPageStyles(dir, bundle);
            },
        },
        configureServer(server) {
            const dir = server.config.publicDir;
            if (!dir || !frontPage) return;
            server.middlewares.use((req, _res, next) => {
                if ((req.method === 'GET' || req.method === 'HEAD') && req.url === '/' &&
                    existsSync(path.join(dir, 'landing.html'))) req.url = '/landing.html';
                next();
            });
        },
    };
}

export function configuratorSourceDefines(sourcePath) {
    // The platform may be installed in node_modules while the user's configuration is editable.
    return {'import.meta.env.TYPESER_CONFIG_IN_NODE_MODULES': sourcePath.split('/').includes('node_modules')};
}

/** Browser runtime defaults and source resolution for a TypeSer application. */
export function typeSerSources({configurator = false, projectRoot, mcpEnabled, mcpSite = false, profile} = {}) {
    return {
        define: {__IS_DEV__: 0, __DEV_TOKEN__: '""'},
        build: runtimeBuild(),
        plugins: [runtimePropertyNames(), configurationSqlBoundary(configurator), ...(configurator ? [] : [siteFeatures()]),
            optionalQr(), optionalMcp({projectRoot, mcpEnabled, mcpSite, profile})],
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
