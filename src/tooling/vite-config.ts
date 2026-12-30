/// <reference types="node" />

import type {CSSOptions, Plugin, UserConfig} from 'vite';
import {parse} from '@babel/parser'
import type {SelectedVitePolicy} from './selected-vite-policy.ts';
import * as crypto from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import * as zlib from 'zlib'
import {Readable} from 'node:stream'
import {localHttpFetch, openHttpRequest} from "./application/local-http.mjs"
import {isMcpApplication, isProjectMcpEnabled} from "./application/mcp.mjs"
import {devClassSourcePlugin} from "./vite-dev-class-source.ts"
import {configurationSqlBoundary} from "./configuration-sql-boundary.mjs"
import {configuratorSourceDefines, optionalMcp, runtimeBuild, runtimePropertyNames, staticFrontPage, siteFeatures} from "./package-sources.mjs"
import {assertDeploymentTarget} from "./app-registry.ts"
import {AppCatalog} from "./app-catalog.ts"
import {LauncherPaths} from "./launcher-paths.ts"
import {assertPublishSourcesCommitted, publicationRevision} from "./publish-git-guard.ts"
// import react from '@vitejs/plugin-react'
import {localDeployToken} from "./local-settings.ts";


export interface TypeSerViteOptions {
    projectRoot: string;
    mode: string;
    environment?: string;
    application?: string;
    selected?: {policy: SelectedVitePolicy; deployToken: string};
}

// The versioned application loader belongs only to protected launchers.
export function platformAliases(projectRoot: string, protectedMain: boolean) {
    return {
        ...(protectedMain && {'src/platform/auth/pre-auth': path.resolve(projectRoot, 'src/platform/auth/protected-main.ts')}),
        src: path.resolve(projectRoot, "src"),
    }
}

// Assign short prefixes before Vite starts requesting modules in parallel.
// Keep platform files first, followed by styles in the selected schema.
export function productionCssNames(projectRoot: string, schemaPath: string) {
    const roots = ["src/platform"]
    if (/^solutions(?:\.demo)?\/[a-z0-9][a-z0-9_-]*$/.test(schemaPath)) roots.push(schemaPath)
    const files = roots.flatMap(root => fs.globSync("**/*.module.css", {
        cwd: path.resolve(projectRoot, root), exclude: ["**/node_modules/**", "**/.*/**"],
    }).map(file => root + "/" + file.split(path.sep).join("/")).sort())
    const width = Math.max(0, files.length - 1).toString(36).length
    const modules = new Map(files.map((file, index) => [file, {
        prefix: "_" + index.toString(36).padStart(width, "0"),
        locals: new Map<string, string>(),
    }]))
    const owners = new Map<string, string>()
    return (local: string, file: string, css: string) => {
        const relative = path.relative(projectRoot, file).split(path.sep).join("/")
        const sheet = modules.get(relative)
        if (sheet) {
            // Index common class spellings from the source, never from callback order.
            // This is only a size optimization. PostCSS decides which names are local.
            if (!sheet.locals.size) {
                for (const [, name] of css.matchAll(/\.([A-Za-z_][\w-]*)/g)) {
                    if (!sheet.locals.has(name)) sheet.locals.set(name, sheet.prefix + sheet.locals.size.toString(36))
                }
            }
            const short = sheet.locals.get(local)
            if (short) return short
        }
        // Escaped selectors, keyframes and external modules use a separate namespace.
        const key = relative + "\0" + local
        const name = "__" + crypto.createHash("sha256").update(key).digest("base64url").slice(0, 8)
        const previous = owners.get(name)
        if (previous && previous !== key) throw new Error(`CSS module name collision: ${previous} and ${key}`)
        owners.set(name, key)
        return name
    }
}

// Vite types CSS modules as default exports. Its bundler also exports each
// class, so static reads can omit the default class-name dictionary.
export function platformCssImports(projectRoot: string): Plugin {
    const platform = path.resolve(projectRoot, "src/platform") + path.sep
    // Keep default and strict-mode reserved words on the CSS dictionary.
    const reserved = new Set(("arguments await break case catch class const continue debugger default delete do else enum eval " +
        "export extends false finally for function if implements import in instanceof interface let new null package " +
        "private protected public return static super switch this throw true try typeof var void while with yield").split(" "))
    return {
        name: "typeser-platform-css-imports", apply: "build", enforce: "pre",
        transform(code, id) {
            if (!id.endsWith(".tsx") || !code.includes(".module.css") || !path.resolve(id).startsWith(platform)) return
            const ast = parse(code, {sourceType: "module", plugins: ["typescript", "jsx"], tokens: true})
            const tokens = ast.tokens!.map(token => code.slice(token.start, token.end))
            const insertions: number[] = []
            for (const item of ast.program.body) {
                if (item.type !== "ImportDeclaration" || !item.source.value.endsWith(".module.css") ||
                    item.specifiers.length !== 1 || item.importKind === "type") continue
                const binding = item.specifiers[0]
                if (binding.type !== "ImportDefaultSpecifier") continue
                // Keep computed lookups, destructuring and whole-object uses on the default export.
                const name = binding.local.name
                if (tokens.every((token,i) => token !== name || ast.tokens![i].start === binding.start ||
                    tokens[i+1] === "." && /^[a-zA-Z_]\w*$/.test(tokens[i+2]) && !reserved.has(tokens[i+2]))) {
                    insertions.push(binding.start!)
                }
            }
            if (!insertions.length) return
            for (const pos of insertions.reverse()) code = code.slice(0,pos) + "* as " + code.slice(pos)
            return {code, map: null}
        },
    }
}

export async function createTypeSerViteConfig(options: TypeSerViteOptions): Promise<UserConfig> {
const {projectRoot, mode} = options;
const ideaProject = path.basename(path.resolve(projectRoot))

const deployJS = (options = {} as any): Plugin => {
    const {
        outDir = 'dist',
        moduleId,
        deployServer,
        pgVersion,
        protectedMain,
        checkSources,
        revision,
        deployToken,
    } = options
    const uid = crypto.randomUUID();
    let bundleWritten = false;
    const privateChunks = new Set<string>();
    return {
        name: 'custom-deploy',
        async buildStart() {
            bundleWritten = false;
        },
        writeBundle(_, bundle) {
            bundleWritten = true;
            privateChunks.clear();
            if (!protectedMain) return;
            const publicFiles = new Set<string>();
            function collect(name: string, files: Set<string>) {
                if (files.has(name)) return;
                files.add(name);
                const chunk = bundle[name];
                if (chunk?.type !== 'chunk') return;
                for (const dep of chunk.imports) collect(dep, files);
                for (const css of chunk.viteMetadata?.importedCss ?? []) files.add(css);
            }
            for (const file of Object.values(bundle)) {
                if (/\.(?:m?js|css)$/i.test(file.fileName)) privateChunks.add(file.fileName);
                if (file.type === 'chunk' && file.isEntry && file.name === 'launcher') collect(file.fileName, publicFiles);
            }
            for (const name of publicFiles) privateChunks.delete(name);
        },
        transformIndexHtml: {
            order: "post",
            handler(html, {chunk, bundle}) {
                if (!protectedMain) return html
                const launcher = Object.values(bundle ?? {}).find(file =>
                    file.type === "chunk" && file.isEntry && file.name === "launcher")
                if (!chunk || !launcher) throw new Error("Protected publication requires an HTML entry and a launcher entry")
                const mainSource = `src="/${chunk.fileName}"`
                if (!html.includes(mainSource)) throw new Error("Cannot find the generated main script in the application HTML")
                const publicCss = new Set<string>();
                const visited = new Set<string>();
                const visit = (name: string) => {
                    if (visited.has(name)) return;
                    visited.add(name);
                    const dep = bundle?.[name];
                    if (dep?.type !== 'chunk') return;
                    for (const css of dep.viteMetadata?.importedCss ?? []) publicCss.add(css);
                    dep.imports.forEach(visit);
                };
                visit(launcher.fileName);
                return html.replace(mainSource, `src="/${launcher.fileName}"`)
                    .replace(/<link\b[^>]*rel="stylesheet"[^>]*>/g, tag => {
                        const href = /href="\/([^"]+)"/.exec(tag)?.[1];
                        return href && !publicCss.has(href) ? tag.replace('rel="stylesheet"', 'rel="typeser-stylesheet"') : tag;
                    })
            },
        },
        async closeBundle() {
            if (!bundleWritten) return;
            checkSources();
            if (pgVersion === undefined) throw new Error("The build has no captured PostgreSQL revision");

            console.log("=====================2")
            const distPath = path.resolve(process.cwd(), outDir)
            const url = deployServer + "/api/root/deploy-js?id=" + moduleId;
            console.info('deployment: started to:' + url + "&token=XXX")
            if (!fs.existsSync(distPath)) {
                console.error('deployment: dist folder not found')
                process.exit(1);
            }

            const files = fs.readdirSync(distPath, {recursive: true}).map(String).sort()
            const preparedFiles: Array<{
                name: string,
                secret: boolean,
                size: number,
                sha256: string,
            } & ({data: Buffer} | {fullPath: string})> = []
            for (const file of files) {
                if (file.split(path.sep)[0] === '.vite') continue
                const fullPath = path.join(distPath, file);
                if (!fs.statSync(fullPath).isFile()) continue
                let fileName = file.toString()
                const isMainMjs = protectedMain && fileName.startsWith("main-") && fileName.endsWith(".mjs");
                // AI: Contract with Java ConfigRoot: these extensions are stored gzipped and served with Content-Encoding: gzip.
                // AI: Fonts such as .woff/.woff2 are already compressed enough for this pipeline and are stored as-is.
                const doGZip = fileName.endsWith(".mjs") || fileName.endsWith(".js") || fileName.endsWith(".css") || fileName.endsWith(".html");
                // AI: Runtime contract: protected main module is published under a stable secret URL.
                if (isMainMjs) fileName = "-main.mjs"
                if (doGZip) {
                    const data = zlib.gzipSync(fs.readFileSync(fullPath))
                    preparedFiles.push({
                        name: "/" + fileName.replaceAll("\\", "/"),
                        secret: isMainMjs || privateChunks.has(file.replaceAll("\\", "/")),
                        size: data.length,
                        sha256: crypto.createHash("sha256").update(data).digest("hex"),
                        data,
                    })
                    continue
                }
                const sha256 = await new Promise<string>((resolve, reject) => {
                    const hash = crypto.createHash("sha256")
                    const stream = fs.createReadStream(fullPath)
                    stream.on("data", chunk => hash.update(chunk))
                    stream.on("error", reject)
                    stream.on("end", () => resolve(hash.digest("hex")))
                })
                preparedFiles.push({
                    name: "/" + fileName.replaceAll("\\", "/"),
                    secret: isMainMjs || privateChunks.has(file.replaceAll("\\", "/")),
                    size: fs.statSync(fullPath).size,
                    sha256,
                    fullPath,
                })
            }
            const revisionPath = '/.well-known/typeser-source-revision';
            if (preparedFiles.some(file => file.name === revisionPath)) throw new Error('Reserved publication path: ' + revisionPath);
            const data = Buffer.from(revision, 'ascii');
            preparedFiles.push({name: revisionPath, secret: false, size: data.length,
                sha256: crypto.createHash('sha256').update(data).digest('hex'), data});
            const manifest = Buffer.from(JSON.stringify({
                version: 3,
                pg_version: pgVersion,
                git_sha: revision.split('+')[0],
                files: preparedFiles.map(({name, secret, size, sha256}) => ({name, secret, size, sha256})),
            }), "utf8")
            const header = Buffer.alloc(8)
            header.write("R1B1", 0, "ascii")
            header.writeUInt32BE(manifest.length, 4)
            const contentLength = header.length + manifest.length + preparedFiles.reduce((sum, file) => sum + file.size, 0)
            async function* bodyChunks() {
                yield header
                yield manifest
                for (const file of preparedFiles) {
                    if ("data" in file) {
                        yield file.data
                    } else {
                        for await (const chunk of fs.createReadStream(file.fullPath)) yield chunk
                    }
                }
            }
            const response = await new Promise<{status: number, message: string, body: string}>((resolve, reject) => {
                checkSources();
                const target = new URL(url + "&uid=" + uid)
                const request = openHttpRequest(target, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/octet-stream",
                        "Content-Length": contentLength,
                        "X-Deploy-Token": deployToken,
                    },
                }, result => {
                    const chunks: Buffer[] = []
                    let capturedLength = 0
                    result.on("error", reject)
                    result.on("data", chunk => {
                        if (capturedLength >= 1000) return
                        const captured = Buffer.from(chunk).subarray(0, 1000 - capturedLength)
                        chunks.push(captured)
                        capturedLength += captured.length
                    })
                    result.on("end", () => resolve({
                        status: result.statusCode ?? 0,
                        message: result.statusMessage ?? "",
                        body: Buffer.concat(chunks).toString("utf8", 0, 1000),
                    }))
                })
                request.on("error", reject)
                const body = Readable.from(bodyChunks())
                body.on("error", error => request.destroy(error))
                body.pipe(request)
            })
            if (response.status >= 200 && response.status < 300) {
                console.info("deployment: done")
            } else {
                throw new Error("deployment: ERROR while deployment: " + response.status + " - " +
                    response.message + " " + response.body)
            }
        }
    }
};
        const isDev = mode === 'development';
        const publish = options.selected ? false : process.env.TYPESER_PUBLISH === '1';
        if (publish && isDev) throw new Error('Publication requires a build');
        const devClassSource$ = isDev
            ? devClassSourcePlugin({sourceRoot: path.resolve(projectRoot), ideaProject})
            : undefined
        const key = options.application ?? process.env.TYPESER_APPLICATION ?? '';
        const catalog = new AppCatalog(new LauncherPaths(projectRoot));
        const file = options.selected?.policy.registryFile ?? process.env.TYPESER_APPS_FILE
            ?? catalog.applications.get(key)?.file ?? catalog.combined.file;
        const source = catalog.sourceFor(file);
        const registryFile = path.resolve(projectRoot, source.file);
        const registry = source.registry;
        const application = catalog.resolve(source, options.environment ?? process.env.TYPESER_ENVIRONMENT ?? '', key);
        const schemaPath = registry.schemas[application.app.schema].sourcePath;
        const css: CSSOptions = isDev
            ? {devSourcemap: true, modules: {generateScopedName: devClassSource$!.generateScopedName}}
            : {modules: {generateScopedName: productionCssNames(projectRoot, schemaPath)}}
        const solutionAliases: Record<string, string> = {};
        if (/^solutions\/[a-z0-9][a-z0-9_-]*$/.test(schemaPath)) {
            solutionAliases[schemaPath] = path.resolve(projectRoot,schemaPath);
        }
        if (path.resolve(process.cwd()) !== path.resolve(projectRoot, application.app.sourcePath)) {
            throw new Error('Vite working directory does not match the registered application')
        }
        if (!application.app.actions.includes(isDev ? 'start' : 'publish')) throw new Error('This application does not support this Vite action')
        const local_deploy_token = options.selected ? options.selected.deployToken : publish || isDev ? localDeployToken(application.environment, projectRoot) : '';
        const moduleId = application.target.entryPointId
        const deploymentOrigin = new URL(application.deployOrigin)
        const isConfigurator = application.app.requestMode === 'dba'
        let deploymentState: {pg_version: string, public_main: boolean} | undefined
        const revision = !publish ? undefined : publicationRevision(path.resolve(projectRoot), registry, application.app.schema)
        if (publish) {
            assertPublishSourcesCommitted(path.resolve(projectRoot), registry, [application.app.schema]);
            const response = await localHttpFetch(deploymentOrigin.origin + "/api/root/deploy-state?id=" + moduleId, {
                headers: {"X-Deploy-Token": local_deploy_token},
            })
            if (!response.ok) { try { await response.body?.cancel(); } catch {} throw new Error(`Cannot capture deployment state for this build: HTTP ${response.status}`) }
            const state = await response.json() as {pg_version?: unknown, public_main?: unknown}
            assertDeploymentTarget(state, application)
            if (typeof state.pg_version !== "string" || !/^(0|[1-9][0-9]*)$/.test(state.pg_version)) {
                throw new Error("Invalid PostgreSQL build revision")
            }
            if (typeof state.public_main !== "boolean") throw new Error("Invalid public-main deployment policy")
            deploymentState = {pg_version: state.pg_version, public_main: state.public_main}
        }
        const outDir = path.resolve(projectRoot, '.local/build', String(moduleId))
        const controlledSaveMarker = path.resolve(projectRoot, '.local/vite-cache', 'save-to-ts.marker')
        let pendingControlledSave: string | undefined
        let completedControlledSave: string | undefined
        const readControlledSave = () => {
            options.selected?.policy.assertKnownLocalFile(controlledSaveMarker);
            try {
                const [signature, id, state, expiresAt, ...files] = fs.readFileSync(controlledSaveMarker, 'utf8').split(/\r?\n/)
                if (signature !== 'R1_CONTROLLED_SAVE_V1' || !id || !['active', 'done'].includes(state) ||
                    !Number.isSafeInteger(Number(expiresAt))) return undefined
                const normalize = (file: string) => process.platform === 'win32'
                    ? path.normalize(file).toLowerCase()
                    : path.normalize(file)
                return {id, state, expiresAt: Number(expiresAt), files: new Set(files.filter(Boolean).map(normalize)), normalize}
            } catch {
                return undefined
            }
        }
        const controlledSaveReloadPlugin: Plugin = {
            name: 'controlled-save-full-reload',
            configureServer(server) {
                server.watcher.add(controlledSaveMarker)
                const releaseControlledSave = (file: string) => {
                    if (path.normalize(file) !== path.normalize(controlledSaveMarker)) return
                    const save = readControlledSave()
                    if (!save || save.state !== 'done' || pendingControlledSave !== save.id ||
                        completedControlledSave === save.id) return
                    completedControlledSave = save.id
                    pendingControlledSave = undefined
                    server.ws.send({type: 'full-reload'})
                }
                server.watcher.on('add', releaseControlledSave)
                server.watcher.on('change', releaseControlledSave)
            },
            handleHotUpdate({server, file}) {
                if (path.normalize(file) === path.normalize(controlledSaveMarker)) return []
                const save = readControlledSave()
                if (save && save.files.has(save.normalize(file))) {
                    if (save.state === 'active' && save.expiresAt >= Date.now()) {
                        pendingControlledSave = save.id
                        return []
                    }
                    if (save.state === 'done' && save.expiresAt >= Date.now()) {
                        if (completedControlledSave !== save.id) {
                            completedControlledSave = save.id
                            pendingControlledSave = undefined
                            server.ws.send({type: 'full-reload'})
                        }
                        return []
                    }
                }
                server.ws.send({type: 'full-reload'})
                return []
            },
        }
        const __IS_DEV__ = (isDev ? application.app.authoring.start : application.app.authoring.publish) ? 1 : 0
        const mcpProfile = isDev ? application.env.authoringProfile : (application.env.runtimeProfile ?? application.env.authoringProfile)
        const mcpEnabled = isProjectMcpEnabled(projectRoot, process.env, {profile: mcpProfile})
        const installedPlatform = path.resolve(projectRoot, 'node_modules/typeser')
        const mcpPlatformRoot = fs.existsSync(path.join(installedPlatform, 'common-resources/typeser-demo-apps.json'))
            ? installedPlatform : path.resolve(projectRoot)
        const mcpSite = isMcpApplication(application.key, application.app, mcpPlatformRoot)
        console.log({mode, moduleId, __IS_DEV__, assetsOrigin: application.assetsOrigin})
        const withLauncher = fs.existsSync('launcher.tsx')
        const protectedMain = deploymentState?.public_main === false && application.app.requestMode !== 'auth'
        if (protectedMain && !withLauncher) throw new Error("Protected publication requires launcher.tsx")
        const production = runtimeBuild();

        const config = {
            appType: 'mpa', // The plugin below owns SPA fallback; missing assets must remain 404.
            publicDir: path.resolve(projectRoot, application.app.assets.publicDir),
            cacheDir: isDev && !options.selected
                ? path.resolve(projectRoot, 'node_modules/.vite', key, String(moduleId))
                : path.resolve(projectRoot, '.local/vite-cache', String(moduleId)),
            resolve: {
                // A linked application and the platform can each have their own installation.
                dedupe: ['react', 'react-dom'],
                alias: {
                    ...platformAliases(projectRoot, protectedMain),
                    'typeser-apps.json': registryFile,
                    ...solutionAliases,
                },
            },
            mode,
            css,
            define: {
                __IS_DEV__,
                ...(isConfigurator && configuratorSourceDefines(schemaPath)),
                'import.meta.env.TYPESER_ENVIRONMENT': JSON.stringify(application.environment),
                'import.meta.env.TYPESER_PROTECTED_MAIN': protectedMain,
                'import.meta.env.TYPESER_ASSETS_ORIGIN': JSON.stringify(application.assetsOrigin),
                'import.meta.env.TYPESER_MCP_ENABLED': JSON.stringify(mcpEnabled),
                __DEV_TOKEN__: JSON.stringify(isDev ? local_deploy_token : ''),
            },
            server: {host: "127.0.0.1", port: moduleId, strictPort: true},
            build: {
                outDir,
                ...production,
                manifest: true,
                emptyOutDir: true,
                // AI: Sourcemaps are intentionally deployed for now: there is no production environment yet.
                // sourcemap: true,
                modulePreload: false,
                rolldownOptions: {
                    // Keep CSS module references until Vite attaches the stylesheet.
                    // Early inlining of short class names can drop the entire CSS asset.
                    optimization: {inlineConst: false},
                    // external: ["react", "react-dom", "react-dom/client", "react/jsx-runtime"],
                    input: deploymentState?.public_main
                        ? {main: 'index.html'}
                        : withLauncher ? {main: 'index.html', launcher: 'launcher.tsx'} : {index: 'index.html'} as any,
                    output: production.rolldownOptions.output,
                },
            },
            plugins: [
                platformCssImports(projectRoot),
                runtimePropertyNames(),
                configurationSqlBoundary(isConfigurator),
                !isConfigurator && siteFeatures(),
                optionalMcp({projectRoot, mcpEnabled, mcpSite, profile: mcpProfile}),
                staticFrontPage(application.app.requestMode),
                {
                    name: 'extensionless-spa-fallback',
                    configureServer(server) {
                        return () => server.middlewares.use((req, res, next) => {
                            if (req.method !== 'GET' && req.method !== 'HEAD') return next()
                            let pathname: string
                            try {
                                pathname = decodeURIComponent((req.url ?? '/').split('?')[0]).replace(/\/+$/, '')
                            } catch {
                                res.statusCode = 400
                                res.end('Bad Request')
                                return
                            }
                            if (!pathname.slice(pathname.lastIndexOf('/') + 1).includes('.')) {
                                req.url = '/index.html'
                            }
                            next()
                        })
                    },
                },
                devClassSource$?.plugin,
                !publish ? undefined : deployJS({
                    deployToken: local_deploy_token,
                    moduleId,
                    outDir,
                    deployServer: deploymentOrigin.origin,
                    pgVersion: deploymentState!.pg_version,
                    protectedMain,
                    revision,
                    checkSources: () => {
                        assertPublishSourcesCommitted(path.resolve(projectRoot), registry, [application.app.schema])
                        if (publicationRevision(path.resolve(projectRoot), registry, application.app.schema) !== revision) {
                            throw new Error('Git HEAD changed during the build; publish again from committed sources');
                        }
                    },
                }),
                {
                    name: 'print-runtime-urls',
                    configureServer(server) {
                        const printUrls = server.printUrls.bind(server)
                        server.printUrls = () => {
                            //printUrls()
                            server.config.logger.info(`  ➜  ${application.environment} / ${application.app.name}: ${application.proxyOrigin}/`)
                            if (application.bundleOrigin) server.config.logger.info(`  ➜  bundle: ${application.bundleOrigin}/`)
                        }
                    },
                },
                // isDev ? undefined :inlineConstEnum(
                //     {tsConfig: path.resolve(projectRoot, "tsconfig.json")}
                // ),
                controlledSaveReloadPlugin,
            ],
        } satisfies UserConfig
        return options.selected ? options.selected.policy.configure(config) : config;
}
