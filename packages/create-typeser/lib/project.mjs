import {execFileSync, spawn} from 'node:child_process';
import {createHash, randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {text} from 'node:stream/consumers';
import {chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
    readdirSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {createRequire} from 'node:module';
import path from 'node:path';
import {tmpdir} from 'node:os';

export function readJson(file) { return JSON.parse(readFileSync(file, 'utf8')); }
export function writeJson(file, value, options = {}) { writeFileSync(file, JSON.stringify(value, null, 2) + '\n', {mode: 0o600, ...options}); }

export function physicalPath(value) {
    const target = path.resolve(value);
    const root = path.parse(target).root;
    let cursor = root;
    for (const part of target.slice(root.length).split(path.sep).filter(Boolean)) {
        cursor = path.join(cursor, part);
        const info = lstatSync(cursor, {throwIfNoEntry: false});
        if (info && (info.isSymbolicLink() || path.relative(cursor, realpathSync(cursor)) !== ''))
            throw new Error('Choose a physical path without links or junctions: ' + cursor);
    }
    return target;
}

// npm uses the caller's configured registry and integrity-checked cache.
export function registryPlatform(version) {
    if (!/^(?:latest|next|\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.test(version))
        throw new Error('Expected an exact TypeSer version, latest or next.');
    if (!process.env.npm_execpath) throw new Error('Start the initializer with npm create typeser.');
    const stage = mkdtempSync(path.join(realpathSync(tmpdir()), 'typeser-manifest-'));
    try {
        const info = JSON.parse(execFileSync(process.execPath, [process.env.npm_execpath, 'pack', 'typeser@' + version,
            '--ignore-scripts', '--json', '--pack-destination', stage], {encoding: 'utf8', windowsHide: true}))[0];
        if (!info || path.basename(info.filename) !== info.filename) throw new Error('Unexpected npm archive name');
        const release = inspectArchive(path.join(stage, info.filename));
        return {...release, tgz: null};
    } finally { rmSync(stage, {recursive: true, force: true}); }
}

export function inspectArchive(file) {
    const tgz = physicalPath(file);
    if (!tgz.endsWith('.tgz') || !statSync(tgz, {throwIfNoEntry: false})?.isFile()) throw new Error('Select a local typeser-<version>.tgz file');
    const entries = new Set(execFileSync('tar', ['-tf', tgz], {encoding: 'utf8', windowsHide: true})
        .split(/\r?\n/).map(line => line.trim()).filter(Boolean));
    const manifest = member => JSON.parse(execFileSync('tar', ['-xOf', tgz, 'package/' + member], {encoding: 'utf8', windowsHide: true}));
    const platform = manifest('package.json');
    if (platform.name !== 'typeser' || !platform.bin?.typeser) throw new Error('The selected archive must contain the TypeSer platform');
    if (!platform.exports?.['./local-runtime']) throw new Error('This initializer needs the platform-managed launcher from TypeSer 2.0. Select a compatible platform archive.');
    const template = manifest('solutions.demo/empty_template/package.json');
    if (!template.dependencies?.typeser || !template.devDependencies?.vite) throw new Error('The archive is missing the standalone blank application');
    if (platform.typeserHost !== undefined && !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(platform.typeserHost))
        throw new Error('Expected an exact typeserHost version in the platform manifest');
    const registry = entries.has('package/common-resources/typeser-demo-apps.json')
        ? manifest('common-resources/typeser-demo-apps.json') : null;
    const supportsOptionalMcp = entries.has('package/src/tooling/application/mcp.mjs')
        && entries.has('package/src/platform/integrations/mcp/mcp-availability.ts')
        && registry?.applications?.['demo_typeser.integration']?.mcp === true;
    return {tgz, version: platform.version, typeserHost: platform.typeserHost, template, optionalModules: platform.peerDependencies, supportsOptionalMcp};
}

export function assertOptionalMcpSupport(archive, withDemo, withMcp) {
    if (withDemo && !withMcp && !archive.supportsOptionalMcp) {
        throw new Error('TypeSer ' + archive.version + ' does not support demo_typeser without MCP dependencies. Select a newer TypeSer release or install with MCP enabled (--with-mcp).');
    }
}

// Accept registry names, dist-tags and exact versions only. In particular, a
// misspelled package must never become a path, URL, npm alias or Git checkout.
export function configurationPackages(specs) {
    const packages = {};
    for (const spec of specs) {
        const match = /^((?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*)(?:@([a-zA-Z][a-zA-Z0-9._-]*|\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?))?$/.exec(spec);
        if (!match || match[1].length > 214 || ['node_modules', 'favicon.ico', 'typeser', 'create-typeser', '@typeser/java-host'].includes(match[1]))
            throw new Error('Expected --with=<npm package>[@<version or tag>], received ' + spec);
        const [, name, version = 'latest'] = match;
        if (Object.hasOwn(packages, name)) throw new Error('Duplicate configuration package: ' + name);
        packages[name] = version;
    }
    return packages;
}

// A successful publication can return more than execFileSync's 1 MiB limit.
// Read the complete report and check the exit status before publishing the next schema.
export async function publishSchema(root, cli, schema, flags) {
    const child = spawn(process.execPath, [cli, 'save-to-pg', 'dev', schema, ...flags],
        {cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit']});
    const [[code, signal], report] = await Promise.all([once(child, 'close'), text(child.stdout)]);
    if (code !== 0) throw new Error('First Save to PG failed for ' + schema + ' (' + (signal ?? code) + ')');
    return JSON.parse(report);
}

export async function freePort(port) {
    return await new Promise(resolve => {
        const server = createServer();
        server.once('error', () => resolve(false));
        server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
    });
}

export function assignedOffsets(withDemo) {
    const offsets = [0, 1, 10, 11, 12, 20, 21, 22, 32, 39];
    if (withDemo) for (const base of [50, 60, 70, 80, 90, 100]) offsets.push(base, base + 1, base + 2);
    return offsets;
}

export async function portBase(root, withDemo = false) {
    const seed = createHash('sha256').update(root).digest().readUInt16BE();
    for (let attempt = 0; attempt < 220; attempt++) {
        const base = 18000 + ((seed + attempt) % 220) * 150;
        if ((await Promise.all([...assignedOffsets(withDemo), 40].map(n => freePort(base + n)))).every(Boolean)) return base;
    }
    throw new Error('Could not allocate local TypeSer ports');
}

export function makeRegistry(platform, plan) {
    const {schema, database, base} = plan;
    const defaults = readJson(path.join(platform, 'common-resources/typeser-demo-apps.json'));
    const applications = {};
    for (const [site, offset] of [['dba', 0], ['auth', 10], ['app', 20]]) {
        const original = defaults.applications['empty_template.' + site];
        const sourcePath = site === 'app' ? 'solutions/' + schema + '/app' : 'node_modules/typeser/' + original.sourcePath;
        const name = site === 'app' ? plan.name : plan.name + (site === 'dba' ? ' Configurator' : ' Authentication');
        applications[schema + '.' + site] = {...original, name, schema, sourcePath, groups: [schema],
            assets: {...original.assets, publicDir: sourcePath + '/public'},
            targets: {dev: {...original.targets.dev, entryPointId: base + offset}}};
    }
    const schemas = {[schema]: {...defaults.schemas.empty_template, name: plan.name, sourcePath: 'solutions/' + schema,
        targets: {dev: {authOrigin: 'http://localhost:' + (base + 11)}}}};
    if (plan.withDemo) {
        const demo = defaults.schemas.demo_typeser;
        schemas.demo_typeser = {...demo, sourcePath: 'node_modules/typeser/' + demo.sourcePath,
            targets: {dev: {authOrigin: 'http://localhost:' + (base + 61)}}};
        const offsets = {dba: 50, auth: 60, app: 70, integration: 80, warehouse: 90, public: 100};
        for (const [site, offset] of Object.entries(offsets)) {
            const key = 'demo_typeser.' + site;
            const app = defaults.applications[key];
            applications[key] = {...app, sourcePath: 'node_modules/typeser/' + app.sourcePath,
                assets: {...app.assets, publicDir: 'node_modules/typeser/' + app.assets.publicDir},
                targets: {dev: {...app.targets.dev, entryPointId: base + offset}}};
        }
    }
    return {version: 1, environments: {dev: {...defaults.environments.dev, database, authoringPort: base + 32}},
        schemas, assets: {}, applications};
}

export function configurationSitePorts(registry, plan) {
    const reserved = reservedRegistryPorts(registry);
    reserved.add(plan.port);
    reserved.add(plan.base + 39);
    let cursor = plan.base + (plan.withDemo ? 110 : 50);
    // A package can have more sites than fit in the initial 150-port block.
    return async () => {
        while (cursor <= 65530) {
            const base = cursor;
            cursor += 10;
            const ports = [base, base + 1, base + 2];
            if (ports.some(port => reserved.has(port))) continue;
            if ((await Promise.all(ports.map(freePort))).every(Boolean)) return base;
        }
        throw new Error('No free dev site ports for the selected packages');
    };
}

async function registerPackages(stage, registry, plan) {
    const require = createRequire(path.join(stage, 'package.json'));
    if (!readJson(path.join(stage, 'node_modules/typeser/package.json')).exports?.['./configuration-packages'])
        throw new Error('The selected TypeSer release does not support --with. Select a newer platform.');
    const {addConfigurationPackages} = require('typeser/configuration-packages');
    return addConfigurationPackages(stage, registry, Object.keys(plan.configurationPackages), configurationSitePorts(registry, plan));
}

export function protectSecrets(directory) {
    if (!existsSync(directory)) mkdirSync(directory, {mode: 0o700});
    else {
        const info = lstatSync(directory);
        if (info.isSymbolicLink() || !info.isDirectory() || path.relative(directory, realpathSync(directory)) !== '')
            throw new Error('Expected secrets to be a physical directory without links or junctions: ' + directory);
        if (process.platform !== 'win32') chmodSync(directory, 0o700);
    }
    if (process.platform !== 'win32') return;
    const system = path.join(process.env.SystemRoot, 'System32');
    const identity = execFileSync(path.join(system, 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], {windowsHide: true}).toString('latin1');
    const sid = identity.match(/"(S-1-[\d-]+)"\s*$/i)?.[1];
    if (!sid) throw new Error('Could not identify the current Windows account for the secrets directory');
    execFileSync(path.join(system, 'icacls.exe'), [directory, '/inheritance:r', '/grant:r', '*' + sid + ':(OI)(CI)F', '/q'], {windowsHide: true});
}

export function inspectLocalEntry(root) {
    const rootInfo = lstatSync(root, {throwIfNoEntry: false});
    if (!rootInfo || !rootInfo.isDirectory()) return 'absent';
    const localPath = path.join(root, '.local');
    const info = lstatSync(localPath, {throwIfNoEntry: false});
    if (!info) return 'absent';
    if (info.isSymbolicLink() || !info.isDirectory() || path.relative(localPath, realpathSync(localPath)) !== '')
        throw new Error('Expected .local to be a physical directory without links or junctions: ' + localPath);
    return 'directory';
}

function physicalFileInRoot(root, relative, label) {
    const target = path.resolve(root, relative);
    const rel = path.relative(root, target);
    if (!rel || rel.startsWith('..' + path.sep) || rel === '..' || path.isAbsolute(rel))
        throw new Error('Expected ' + label + ' inside the application directory: ' + relative);
    let cursor = root;
    for (const part of rel.split(path.sep)) {
        cursor = path.join(cursor, part);
        const info = lstatSync(cursor, {throwIfNoEntry: false});
        if (!info) return null;
        if (info.isSymbolicLink() || path.relative(cursor, realpathSync(cursor)) !== '')
            throw new Error('Expected ' + label + ' to be a physical path without links or junctions: ' + cursor);
    }
    const stat = lstatSync(target);
    if (!stat.isFile()) throw new Error('Expected ' + label + ' to be a regular file: ' + target);
    return target;
}

export function reservedRegistryPorts(registry) {
    const used = new Set();
    const authoringPort = registry?.environments?.dev?.authoringPort;
    if (Number.isInteger(authoringPort) && authoringPort >= 1 && authoringPort <= 65535) used.add(authoringPort);
    for (const app of Object.values(registry?.applications ?? {})) {
        const port = app?.targets?.dev?.entryPointId;
        if (!Number.isInteger(port) || port < 1 || port > 65535) continue;
        used.add(port);
        if (port + 1 <= 65535) used.add(port + 1);
        if (app.requestMode !== 'dba' && port + 2 <= 65535) used.add(port + 2);
    }
    return used;
}

export async function allocateAuxiliaryPort(preferred, reserved) {
    const start = Number.isInteger(preferred) && preferred >= 1024 && preferred <= 65000 ? preferred : 18040;
    for (let offset = 0; offset < 4000; offset++) {
        const candidate = start + offset <= 65535 ? start + offset : 18040 + ((start + offset) % 40000);
        if (candidate < 1024 || candidate > 65535 || reserved.has(candidate)) continue;
        if (await freePort(candidate)) return candidate;
    }
    throw new Error('Could not allocate a free local TCP port');
}

export function validateJavaModules(root, manifest) {
    const groups = manifest.typeser?.javaModules;
    if (groups === undefined || groups === null) return [];
    if (typeof groups !== 'object' || Array.isArray(groups))
        throw new Error('Expected package.json typeser.javaModules keyed by environment');
    const modules = Object.hasOwn(groups, 'dev') ? groups.dev : [];
    if (!Array.isArray(modules))
        throw new Error('Expected a list of Java module JARs in package.json typeser.javaModules.dev');
    const resolved = [];
    for (const name of modules) {
        if (typeof name !== 'string' || !/\.jar$/i.test(name) || path.isAbsolute(name) || name.includes(':') ||
            name.split(/[/\\]/).some(part => !part || part === '..')) {
            throw new Error('Expected an application-relative Java module JAR in package.json typeser.javaModules.dev: ' + name);
        }
        const normalized = name.replaceAll('\\', '/');
        const target = physicalFileInRoot(root, name, 'Java module ' + name);
        if (!target) {
            if (normalized.startsWith('java/')) {
                throw new Error(
                    'Missing Java module JAR declared in package.json typeser.javaModules.dev: ' + name + '. ' +
                    'Install project dependencies, build the module with a JDK 21–26 using "mvn package" in java/, and then run --setup.'
                );
            }
            throw new Error(
                'Missing Java module JAR declared in package.json typeser.javaModules.dev: ' + name + '. ' +
                'Build or provide this JAR before running --setup.'
            );
        }
        resolved.push(target);
    }
    return resolved;
}

function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isValidDatabaseName(value) {
    return typeof value === 'string' && /^[a-z][a-z0-9_]{0,62}$/.test(value) && !['postgres', 'template0', 'template1'].includes(value);
}

// Mirror the binary launcher's nearest-package lookup. A partial local install
// shadows a hoisted one, and global Node search paths are not project installs.
function hasInstalledJavaHost(root) {
    const name = '@typeser/java-host';
    const require = createRequire(path.resolve(root, 'package.json'));
    for (const modules of require.resolve.paths(name)) {
        const relative = path.relative(path.dirname(modules), root);
        if (!path.isAbsolute(modules) || path.basename(modules) !== 'node_modules' ||
            path.isAbsolute(relative) || relative === '..' || relative.startsWith('..' + path.sep)) continue;
        const directory = path.join(modules, name);
        if (!lstatSync(directory, {throwIfNoEntry: false})) continue;
        const complete = ['package.json', 'typeser-host.jar'].every(file => {
            const target = path.join(directory, file);
            return lstatSync(target, {throwIfNoEntry: false})?.isFile() && realpathSync(target) === target;
        });
        const platform = path.join(root, 'node_modules/typeser/package.json');
        if (!complete || !existsSync(platform)) return false;
        const expected = readJson(platform).typeserHost;
        const installed = readJson(path.join(directory, 'package.json'));
        return installed.name === name && (!expected || installed.version === expected);
    }
    return false;
}

export function inspectExistingProject(root, {strict = true} = {}) {
    const fail = message => {
        if (strict) throw new Error(message);
        return null;
    };
    try {
        if (!existsSync(root)) return fail('Directory does not exist. --setup requires an existing TypeSer application directory with package.json and typeser-apps.json: ' + root);
        if (!statSync(root).isDirectory()) return fail('Expected an existing TypeSer application directory: ' + root);
        const manifestFile = physicalFileInRoot(root, 'package.json', 'package.json');
        const registryFile = physicalFileInRoot(root, 'typeser-apps.json', 'typeser-apps.json');
        if (!manifestFile || !registryFile)
            return fail('Directory is not an existing TypeSer application (expected package.json with a typeser dependency and typeser-apps.json): ' + root);
        const manifest = readJson(manifestFile);
        const registry = readJson(registryFile);
        if (!isPlainObject(manifest) || !isPlainObject(manifest.dependencies) || typeof manifest.dependencies.typeser !== 'string' || !manifest.dependencies.typeser.trim())
            return fail('package.json does not declare a typeser dependency: ' + manifestFile);
        const javaHost = manifest.typeser?.javaHost ?? 'binary';
        if (!['binary', 'source'].includes(javaHost))
            return fail('Expected typeser.javaHost to be "binary" or "source" in package.json');
        const withMcp = manifest.typeser?.mcp;
        if (withMcp !== undefined && withMcp !== null && typeof withMcp !== 'boolean')
            return fail('Expected boolean typeser.mcp in package.json');
        if (!isPlainObject(registry) || registry.version !== 1)
            return fail('Expected version 1 in typeser-apps.json');
        const dev = registry.environments?.dev;
        if (!isPlainObject(dev) || !isValidDatabaseName(dev.database))
            return fail('Expected a valid environments.dev.database in typeser-apps.json');
        if (!Number.isInteger(dev.authoringPort) || dev.authoringPort < 1 || dev.authoringPort > 65535)
            return fail('Expected a valid environments.dev.authoringPort in typeser-apps.json');
        if (!isPlainObject(registry.schemas) || !isPlainObject(registry.applications))
            return fail('Expected schemas and applications in typeser-apps.json');
        const dbaApps = Object.values(registry.applications).filter(app => isPlainObject(app) && app.requestMode === 'dba' && isPlainObject(app.targets?.dev));
        if (!dbaApps.length)
            return fail('Expected at least one dev configurator application (requestMode: "dba") in typeser-apps.json');
        const schemas = [];
        for (const app of dbaApps) {
            if (typeof app.schema !== 'string' || !Object.hasOwn(registry.schemas, app.schema))
                return fail('Configurator application references an unknown schema in typeser-apps.json: ' + app.schema);
            if (!schemas.includes(app.schema)) schemas.push(app.schema);
        }
        const primarySchema = schemas.find(name => name !== 'demo_typeser') ?? schemas[0];
        const withDemo = Object.hasOwn(registry.schemas, 'demo_typeser');
        const reservedPorts = reservedRegistryPorts(registry);
        if (strict) {
            validateJavaModules(root, manifest);
            const missingTypeser = !existsSync(path.join(root, 'node_modules/typeser/bin/typeser.mjs'));
            const needsBinaryHost = javaHost === 'binary' && typeof manifest.dependencies['@typeser/java-host'] === 'string';
            const missingHost = needsBinaryHost && !hasInstalledJavaHost(root);
            if (missingTypeser || missingHost) {
                for (const dep of ['typeser', ...(needsBinaryHost ? ['@typeser/java-host'] : [])]) {
                    const spec = manifest.dependencies[dep];
                    if (typeof spec === 'string' && spec.startsWith('file:')) {
                        const target = path.resolve(root, spec.slice(5));
                        if (!existsSync(target)) {
                            throw new Error('Dependency "' + dep + '" in package.json points to a missing local path: ' + spec + '. Update package.json or provide the local archive before running --setup.');
                        }
                    }
                }
            }
        }
        const gitignoreWarnings = [];
        const gitignoreFile = physicalFileInRoot(root, '.gitignore', '.gitignore');
        if (!gitignoreFile) {
            gitignoreWarnings.push('.gitignore is missing; ensure /.local/ and /secrets/ are ignored before committing.');
        } else {
            const lines = readFileSync(gitignoreFile, 'utf8').split(/\r?\n/).map(line => line.trim());
            const ignoresLocal = lines.some(line => /^\/?\.local\/?$/.test(line));
            const ignoresSecrets = lines.some(line => /^\/?secrets\/?$/.test(line));
            if (!ignoresLocal || !ignoresSecrets) {
                const missing = [!ignoresLocal && '/.local/', !ignoresSecrets && '/secrets/'].filter(Boolean).join(' and ');
                gitignoreWarnings.push('.gitignore does not list ' + missing + '; add them so local setup files and secrets are not committed.');
            }
        }
        return {
            name: typeof manifest.name === 'string' && manifest.name.trim() ? manifest.name.trim() : path.basename(root),
            manifest,
            registry,
            database: dev.database,
            authoringPort: dev.authoringPort,
            schemas,
            primarySchema,
            withDemo,
            javaHost,
            withMcp: typeof withMcp === 'boolean' ? withMcp : undefined,
            reservedPorts,
            gitignoreWarnings,
        };
    } catch (error) {
        if (strict) throw error;
        return null;
    }
}

function parseJdbcPostgresUrl(url) {
    if (typeof url !== 'string' || !url.trim() || /[\0\r\n]/.test(url))
        throw new Error('Expected a single-line TYPESER_DATABASE_URL in secrets/dev-secrets.json');
    const match = /^jdbc:postgresql:\/\/(\[[^\]]+\]|[^/?#:@]+)(?::(\d+))?\/([^/?#]+)(?:\?[^#]*)?$/.exec(url);
    if (!match)
        throw new Error('Expected a valid PostgreSQL JDBC URL (jdbc:postgresql://<host>[:<port>]/<database>) in secrets/dev-secrets.json');
    const rawHost = match[1];
    const host = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
    if (!['localhost', '127.0.0.1', '::1'].includes(host))
        throw new Error('Existing secrets/dev-secrets.json must use a loopback database host (127.0.0.1, localhost or ::1): ' + host);
    const port = match[2] ? Number(match[2]) : 5432;
    if (!Number.isInteger(port) || port < 1 || port > 65535)
        throw new Error('Expected a valid PostgreSQL port in secrets/dev-secrets.json');
    const database = decodeURIComponent(match[3]);
    return {host, port, database};
}

function isPlaceholder(value) {
    return /^<[^>]+>$/.test(value.trim());
}

export function inspectExistingSecrets(root, expectedDatabase) {
    const secretsDir = path.join(root, 'secrets');
    const dirInfo = lstatSync(secretsDir, {throwIfNoEntry: false});
    if (!dirInfo) return null;
    if (dirInfo.isSymbolicLink() || !dirInfo.isDirectory() || path.relative(secretsDir, realpathSync(secretsDir)) !== '')
        throw new Error('Expected secrets to be a physical directory without links or junctions: ' + secretsDir);
    const secretFile = path.join(secretsDir, 'dev-secrets.json');
    const fileInfo = lstatSync(secretFile, {throwIfNoEntry: false});
    if (!fileInfo) return null;
    if (fileInfo.isSymbolicLink() || !fileInfo.isFile() || path.relative(secretFile, realpathSync(secretFile)) !== '')
        throw new Error('Expected secrets/dev-secrets.json to be a physical file without links or junctions: ' + secretFile);
    const secret = readJson(secretFile);
    if (!isPlainObject(secret)) throw new Error('Expected a JSON object in secrets/dev-secrets.json');
    const {host, port, database} = parseJdbcPostgresUrl(secret.TYPESER_DATABASE_URL);
    if (database !== expectedDatabase) {
        throw new Error(
            'Database "' + database + '" in secrets/dev-secrets.json does not match environments.dev.database ("' + expectedDatabase + '") in typeser-apps.json.'
        );
    }
    const user = secret.TYPESER_DATABASE_USER;
    if (typeof user !== 'string' || !user.trim() || /[\0\r\n]/.test(user) || Buffer.byteLength(user) > 63 ||
        user === 'r1_runtime' || user.startsWith('pg_') || isPlaceholder(user)) {
        throw new Error('Expected a valid PostgreSQL login role in TYPESER_DATABASE_USER in secrets/dev-secrets.json');
    }
    const password = secret.TYPESER_DATABASE_PASSWORD;
    if (typeof password !== 'string' || !password.trim() || /[\0\r\n]/.test(password) || isPlaceholder(password)) {
        throw new Error('Expected a nonblank, non-placeholder TYPESER_DATABASE_PASSWORD in secrets/dev-secrets.json');
    }
    const token = secret.TYPESER_DEPLOY_TOKEN;
    if (typeof token !== 'string' || !token.trim() || /[\0\r\n]/.test(token) || isPlaceholder(token)) {
        throw new Error('Expected a nonblank, non-placeholder TYPESER_DEPLOY_TOKEN in secrets/dev-secrets.json');
    }
    return {file: secretFile, host, port, database, user};
}

export function prepareExistingProject(root, project, plan, password, {reuseSecrets = false, onStep, onLocalCreated} = {}) {
    const localDir = path.join(root, '.local');
    try {
        mkdirSync(localDir, {mode: 0o700});
    } catch (error) {
        if (error?.code === 'EEXIST') {
            if (inspectLocalEntry(root) === 'directory') return {skipped: true};
        }
        throw error;
    }
    onLocalCreated?.();
    const hasTypeser = existsSync(path.join(root, 'node_modules/typeser/bin/typeser.mjs'));
    const needsBinaryHost = project.javaHost === 'binary' && typeof project.manifest.dependencies?.['@typeser/java-host'] === 'string';
    const hasBinaryHost = !needsBinaryHost || hasInstalledJavaHost(root);
    if (!hasTypeser || !hasBinaryHost) {
        if (!process.env.npm_execpath) throw new Error('Start this installer with npm create typeser');
        onStep?.('installing project dependencies');
        console.log('Installing project dependencies...');
        execFileSync(process.execPath, [process.env.npm_execpath, 'install', '--include=dev', '--workspaces=false', '--no-fund', '--no-audit'],
            {cwd: root, windowsHide: true, stdio: 'inherit'});
    }
    onStep?.('verifying installed typeser dependency');
    const platformManifest = path.join(root, 'node_modules/typeser/package.json');
    if (!existsSync(path.join(root, 'node_modules/typeser/bin/typeser.mjs')) || !existsSync(platformManifest))
        throw new Error('The installed typeser dependency is missing bin/typeser.mjs.');
    const platform = readJson(platformManifest);
    if (!platform.exports?.['./local-runtime'])
        throw new Error('This initializer needs the platform-managed launcher from TypeSer 2.0. Upgrade typeser in package.json.');
    if (needsBinaryHost && !hasInstalledJavaHost(root))
        throw new Error('The installed @typeser/java-host dependency is missing or incompatible with typeser.');
    if (!reuseSecrets) {
        onStep?.('writing secrets/dev-secrets.json');
        protectSecrets(path.join(root, 'secrets'));
        const host = plan.host === '::1' ? '[::1]' : plan.host;
        writeJson(path.join(root, 'secrets/dev-secrets.json'), {
            TYPESER_DATABASE_URL: 'jdbc:postgresql://' + host + ':' + plan.port + '/' + plan.database,
            TYPESER_DATABASE_USER: plan.user,
            TYPESER_DATABASE_PASSWORD: password,
            TYPESER_DEPLOY_TOKEN: randomBytes(32).toString('hex'),
        }, {flag: 'wx'});
    }
    onStep?.('writing .local/create-typeser.json');
    const state = path.join(localDir, 'create-typeser.json');
    writeJson(state + '.next', plan);
    renameSync(state + '.next', state);
    return {skipped: false};
}

export function assertAvailable(root) {
    if (root === path.parse(root).root || path.basename(root).toLowerCase() === 'node_modules')
        throw new Error('Choose a new application directory');
    if (existsSync(root) && (!statSync(root).isDirectory() || readdirSync(root).length))
        throw new Error('Directory already contains files. Choose a new or empty application directory: ' + root);
}

export async function scaffold(root, archive, plan, password) {
    assertOptionalMcpSupport(archive, plan.withDemo, plan['with-mcp']);
    const parent = path.dirname(root);
    mkdirSync(parent, {recursive: true});
    const stage = mkdtempSync(path.join(parent, '.typeser-create-'));
    try {
        const manifest = archive.template;
        manifest.name = plan.name;
        manifest.dependencies.typeser = archive.tgz ? 'file:' + path.relative(root, archive.tgz).split(path.sep).join('/') : archive.version;
        if (archive.typeserHost) {
            manifest.typeser = {...manifest.typeser, javaHost: plan.javaHost};
            if (plan.javaHost === 'binary') {
                const version = archive.typeserHost;
                if (archive.tgz) {
                    const file = physicalPath(path.join(path.dirname(archive.tgz), 'typeser-java-host-' + version + '.tgz'));
                    if (!statSync(file, {throwIfNoEntry: false})?.isFile()) throw new Error('Place the matching host archive beside the platform archive: ' + file);
                    const host = JSON.parse(execFileSync('tar', ['-xOf', file, 'package/package.json'], {encoding: 'utf8', windowsHide: true}));
                    execFileSync('tar', ['-tf', file, 'package/typeser-host.jar'], {windowsHide: true, stdio: 'ignore'});
                    if (host.name !== '@typeser/java-host' || host.version !== version) throw new Error('Incorrect Java host archive: ' + file);
                    manifest.dependencies['@typeser/java-host'] = 'file:' + path.relative(root, file).split(path.sep).join('/');
                } else manifest.dependencies['@typeser/java-host'] = version;
            }
        }
        manifest.typeser = {...manifest.typeser, mcp: Boolean(plan['with-mcp'])};
        for (const id of [...((plan.withDemo || plan['with-qr']) ? ['qrcode'] : []),
            ...(plan['with-mcp'] ? ['@modelcontextprotocol/client', '@modelcontextprotocol/core', '@modelcontextprotocol/ext-apps'] : [])]) {
            const version = archive.optionalModules?.[id];
            if (!version) throw new Error('This platform archive does not declare the optional module ' + id);
            manifest.dependencies[id] = version;
        }
        for (const [name, version] of Object.entries(plan.configurationPackages ?? {})) {
            if (name === manifest.name || Object.hasOwn(manifest.dependencies, name) || Object.hasOwn(manifest.devDependencies, name))
                throw new Error('Configuration package conflicts with this project or its dependencies: ' + name);
            manifest.dependencies[name] = version;
        }
        delete manifest.imports; // These package-local aliases belong to the bundled configurator.
        manifest.scripts.dev = 'typeser dev';
        manifest.scripts.build = 'typeser build ' + plan.schema + '.app';
        manifest.scripts['save:ts'] = 'typeser save-to-ts dev ' + plan.schema;
        manifest.scripts['save:sites'] = 'typeser save-sites dev ' + plan.schema;
        manifest.scripts['save:pg'] = 'typeser save-to-pg dev ' + plan.schema;
        writeJson(path.join(stage, 'package.json'), manifest);
        if (!process.env.npm_execpath) throw new Error('Start this installer with npm create typeser');
        console.log('Installing typeser ' + archive.version + ' and the application dependencies...');
        execFileSync(process.execPath, [process.env.npm_execpath, 'install', '--include=dev', '--workspaces=false', '--no-fund', '--no-audit',
            ...(plan.configurationPackages ? ['--strict-peer-deps', '--no-legacy-peer-deps', '--package-lock'] : [])],
            {cwd: stage, windowsHide: true, stdio: 'inherit'});
        const platform = path.join(stage, 'node_modules/typeser');
        const source = path.join(platform, 'solutions.demo/empty_template');
        const configuration = path.join(stage, 'solutions', plan.schema);
        mkdirSync(configuration, {recursive: true});
        for (const name of ['app', 'forms', 'triggers', 'md.tsx', 'md-forms.tsx']) {
            cpSync(path.join(source, name), path.join(configuration, name), {recursive: true,
                filter: entry => physicalPath(entry) !== path.join(source, 'app', 'launcher.tsx')});
        }
        const tsconfig = readJson(path.join(source, 'tsconfig.json'));
        tsconfig.include = tsconfig.include.filter(directory => directory !== 'dba').map(directory => 'solutions/' + plan.schema + '/' + directory);
        writeJson(path.join(stage, 'tsconfig.json'), tsconfig);
        for (const [name, placeholder] of [['md.tsx', 'Blank application'], ['forms/empty_home.tsx', 'Blank application'], ['app/index.html', 'TypeSer blank app']]) {
            const file = path.join(configuration, name);
            writeFileSync(file, readFileSync(file, 'utf8').replaceAll(placeholder, plan.name));
        }
        writeFileSync(path.join(stage, 'AGENTS.md'), '# Application development\n\nRead the [TypeSer guide](node_modules/typeser/docs/README.md). Edit this application in `solutions/' + plan.schema + '/`. Use `npm run typecheck` and the configuration save scripts in package.json.\n');
        mkdirSync(path.join(stage, 'java'));
        const maven = path.join(platform, 'src/maven');
        const pom = readFileSync(path.join(maven, plan.javaHost === 'source' ? 'source-pom.xml' : 'application-pom.xml'), 'utf8');
        if (plan.javaHost === 'source') {
            const java = path.join(stage, 'java');
            mkdirSync(path.join(java, '.mvn/wrapper'), {recursive: true});
            for (const file of ['mvnw', 'mvnw.cmd']) cpSync(path.join(maven, 'wrapper', file), path.join(java, file));
            chmodSync(path.join(java, 'mvnw'), 0o755);
            cpSync(path.join(maven, 'wrapper/maven-wrapper.properties'), path.join(java, '.mvn/wrapper/maven-wrapper.properties'));
            cpSync(path.join(maven, 'wrapper/NOTICE'), path.join(java, '.mvn/wrapper/NOTICE'));
            cpSync(path.join(platform, 'LICENSE'), path.join(java, '.mvn/wrapper/LICENSE'));
        }
        writeFileSync(path.join(stage, 'java/pom.xml'), pom.replace('<groupId>example</groupId>', '<groupId>local</groupId>')
            .replace('<artifactId>application-module</artifactId>', '<artifactId>' + plan.name + '-module</artifactId>')
            .replace('>HOST_VERSION<', '>' + archive.typeserHost + '<'));
        let registry = makeRegistry(platform, plan);
        if (plan.configurationPackages) {
            registry = await registerPackages(stage, registry, plan);
            plan.schemas = Object.keys(registry.schemas);
        }
        writeJson(path.join(stage, 'typeser-apps.json'), registry);
        writeFileSync(path.join(stage, '.gitignore'), 'node_modules/\n/secrets/\n/.local/\ndist/\ntarget/\n*.log\n');
        mkdirSync(path.join(stage, '.local'), {mode: 0o700});
        writeJson(path.join(stage, '.local/create-typeser.json'), plan);
        protectSecrets(path.join(stage, 'secrets'));
        const host = plan.host === '::1' ? '[::1]' : plan.host;
        writeJson(path.join(stage, 'secrets/dev-secrets.json'), {
            TYPESER_DATABASE_URL: 'jdbc:postgresql://' + host + ':' + plan.port + '/' + plan.database,
            TYPESER_DATABASE_USER: plan.user, TYPESER_DATABASE_PASSWORD: password, TYPESER_DEPLOY_TOKEN: randomBytes(32).toString('hex'),
        });
        assertAvailable(root);
        if (existsSync(root)) rmdirSync(root); // Only an empty directory can be replaced.
        renameSync(stage, root);
    } finally {
        if (existsSync(stage) && path.dirname(realpathSync(stage)) === realpathSync(parent)) rmSync(stage, {recursive: true, force: true});
    }
}
