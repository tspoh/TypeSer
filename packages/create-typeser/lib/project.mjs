import {execFileSync, spawn} from 'node:child_process';
import {createHash, randomBytes} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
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
export function platformVersion(version) {
    if (!/^(?:latest|next|\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.test(version))
        throw new Error('Expected an exact TypeSer version, latest or next.');
    return version;
}

export function registryPlatform(version) {
    return fromRegistry('typeser', platformVersion(version), inspectArchive);
}

function fromRegistry(name, version, inspect, keep = false) {
    if (!process.env.npm_execpath) throw new Error('Start the initializer with npm create typeser.');
    const stage = mkdtempSync(path.join(realpathSync(tmpdir()), 'typeser-manifest-'));
    const cleanup = () => rmSync(stage, {recursive: true, force: true});
    try {
        const spec = name + '@' + version;
        let info;
        try {
            [info] = JSON.parse(execFileSync(process.execPath, [process.env.npm_execpath, 'pack', spec,
                '--ignore-scripts', '--json', '--pack-destination', stage], {encoding: 'utf8', windowsHide: true,
                stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024}));
        } catch (cause) {
            throw new Error('Cannot resolve ' + spec + '. Check the npm registry and package version.', {cause});
        }
        if (!info || path.basename(info.filename) !== info.filename) throw new Error('Unexpected npm archive name');
        const release = inspect(path.join(stage, info.filename));
        if (release.name !== name || (parseSemver(version) && version !== release.version))
            throw new Error('The registry archive does not match ' + spec);
        if (keep) return {...release, cleanup};
        cleanup();
        return {...release, tgz: null};
    } catch (error) {
        cleanup();
        throw error;
    }
}

export function archiveHash(file) {
    return createHash('sha512').update(readFileSync(file)).digest('hex');
}

export function inspectHost(file, version) {
    const tgz = physicalPath(file);
    if (!statSync(tgz, {throwIfNoEntry: false})?.isFile())
        throw new Error('Place the matching host archive beside the platform archive: ' + tgz);
    const options = {encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']};
    const host = JSON.parse(execFileSync('tar', ['-xOf', tgz, 'package/package.json'], options));
    if (host.name !== '@typeser/java-host' || host.version !== version)
        throw new Error('Incorrect Java host archive. Expected @typeser/java-host@' + version + ' in ' + tgz);
    if (!execFileSync('tar', ['-tf', tgz], options).split(/\r?\n/).includes('package/typeser-host.jar'))
        throw new Error('Missing typeser-host.jar in ' + tgz);
    return {name: host.name, version, archive: tgz, sha512: archiveHash(tgz)};
}

export function inspectArchive(file) {
    const tgz = physicalPath(file);
    if (!tgz.endsWith('.tgz') || !statSync(tgz, {throwIfNoEntry: false})?.isFile()) throw new Error('Select a local typeser-<version>.tgz file');
    const entries = new Set(execFileSync('tar', ['-tf', tgz], {encoding: 'utf8', windowsHide: true})
        .split(/\r?\n/).map(line => line.trim()).filter(Boolean));
    const manifest = member => JSON.parse(execFileSync('tar', ['-xOf', tgz, 'package/' + member], {encoding: 'utf8', windowsHide: true}));
    const platform = manifest('package.json');
    if (platform.name !== 'typeser' || !platform.bin?.typeser || !parseSemver(platform.version)) throw new Error('The selected archive must contain the TypeSer platform');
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
    return {tgz, name: platform.name, defaults: registry, supportsPackages: Boolean(platform.exports?.['./configuration-packages']),
        version: platform.version, typeserHost: platform.typeserHost, template, optionalModules: platform.peerDependencies, supportsOptionalMcp};
}

export function assertOptionalMcpSupport(archive, withDemo, withMcp) {
    if (withDemo && !withMcp && !archive.supportsOptionalMcp) {
        throw new Error('TypeSer ' + archive.version + ' does not support demo_typeser without MCP dependencies. Select a newer TypeSer release or install with MCP enabled (--with-mcp).');
    }
}

// Accept registry names, dist-tags and exact versions only. In particular, a
// misspelled package must never become a path, URL, npm alias or Git checkout.
const PACKAGE_SPEC = /^((?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*)(?:@([a-zA-Z][a-zA-Z0-9._-]*|\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?))?$/;
const DISALLOWED_PACKAGES = new Set(['node_modules', 'favicon.ico', 'typeser', 'create-typeser', '@typeser/java-host']);

export function configurationPackages(specs) {
    const packages = {};
    for (const spec of specs) {
        const match = PACKAGE_SPEC.exec(spec);
        if (!match || match[1].length > 214 || DISALLOWED_PACKAGES.has(match[1]))
            throw new Error('Expected --with=<npm package>[@<version or tag>].');
        const [, name, version = 'latest'] = match;
        if (Object.hasOwn(packages, name)) throw new Error('Duplicate configuration package: ' + name);
        packages[name] = version;
    }
    return packages;
}

export function configurationTemplate(spec) {
    const match = PACKAGE_SPEC.exec(spec);
    if (!match || match[1].length > 214 || DISALLOWED_PACKAGES.has(match[1]))
        throw new Error('Expected --template=<npm package>[@<version or tag>].');
    const [, name, version = 'latest'] = match;
    return {name, version};
}

function parseSemver(value) {
    const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([\w.-]+))?(?:\+([\w.-]+))?$/.exec(String(value).trim());
    if (!match || !match.slice(1, 4).every(n => Number.isSafeInteger(Number(n)))) return null;
    for (const part of [match[4], match[5]]) {
        if (part && part.split('.').some(id => !/^[0-9A-Za-z-]+$/.test(id))) return null;
    }
    if (match[4]?.split('.').some(id => /^0\d+$/.test(id))) return null;
    return {major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), pre: match[4] ?? ''};
}

function compareSemver(a, b) {
    if (a.major !== b.major) return a.major - b.major;
    if (a.minor !== b.minor) return a.minor - b.minor;
    if (a.patch !== b.patch) return a.patch - b.patch;
    if (a.pre === b.pre) return 0;
    if (!a.pre) return 1;
    if (!b.pre) return -1;
    const left = a.pre.split('.'), right = b.pre.split('.');
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
        if (left[i] === right[i]) continue;
        if (!left[i] || !right[i]) return left[i] ? 1 : -1;
        const x = /^\d+$/.test(left[i]), y = /^\d+$/.test(right[i]);
        if (x && y && left[i].length !== right[i].length) return left[i].length - right[i].length;
        if (x !== y) return x ? -1 : 1;
        return left[i] < right[i] ? -1 : 1;
    }
    return 0;
}

// Evaluate a single npm comparator without installing or executing the prospective package.
// A missing component denotes a whole interval, so e.g. <=2.1 ends just before 2.2.0.
function peerComparator(term, actual) {
    const [, operator, value] = /^(>=|<=|>|<|=|\^|~>?)?v?(.+)$/.exec(term) ?? [];
    if (!value) return;
    let base = parseSemver(value);
    let precision = 3;
    if (!base) {
        const parts = value.split('.');
        if (parts.length > 3 || parts.some(p => !/^(?:0|[1-9]\d*|[xX*])$/.test(p))) return;
        const wildcard = parts.findIndex(p => /[xX*]/.test(p));
        if (wildcard >= 0 && parts.slice(wildcard + 1).some(part => /^\d/.test(part))) return;
        precision = wildcard < 0 ? parts.length : wildcard;
        if (!precision) return ['<', '>'].includes(operator) ? {matches: false} : {matches: true, any: true};
        base = parseSemver([...parts.slice(0, precision), ...Array(3 - precision).fill('0')].join('.'));
        if (!base) return;
    }
    const comparison = compareSemver(actual, base);
    const sameMajor = actual.major === base.major;
    const sameMinor = sameMajor && actual.minor === base.minor;
    const samePatch = sameMinor && actual.patch === base.patch;
    const inInterval = precision === 1 ? sameMajor : sameMinor;
    // npm drops >=0.0.0 after expanding partials, before stripping v from full comparators.
    const zeroFloor = !(base.major || base.minor || base.patch || base.pre) && (precision < 3 || !term.startsWith('>=v'));
    const atLeast = comparison >= 0 || zeroFloor;
    let matches;
    switch (operator) {
        case '>=': matches = atLeast; break;
        case '<': matches = comparison < 0 && (precision === 3 || !inInterval); break;
        case '>': {
            const next = precision === 1 ? {major: base.major + 1, minor: 0} : {major: base.major, minor: base.minor + 1};
            matches = precision === 3 ? comparison > 0 : compareSemver(actual, {...next, patch: 0, pre: ''}) >= 0;
            break;
        }
        case '<=': matches = comparison <= 0 || (precision < 3 && inInterval); break;
        case '~': case '~>': matches = atLeast && inInterval; break;
        case '^':
            matches = atLeast && (base.major || precision === 1 ? sameMajor :
                base.minor || precision === 2 ? sameMinor : samePatch);
            break;
        default: matches = precision === 3 ? comparison === 0 : atLeast && inInterval;
    }
    return {matches, prerelease: Boolean(base.pre && samePatch), any: operator === '>=' && zeroFloor};
}

export function peerVersionMatches(range, actualVersion) {
    const actual = parseSemver(actualVersion);
    if (!actual || typeof range !== 'string' || !range.trim()) return undefined;
    let accepted = false;
    let unrestricted = false;
    for (const alternative of range.trim().split('||')) {
        const terms = alternative.trim().replace(/^(\S+)\s+-\s+(\S+)$/, '>=$1 <=$2')
            .replace(/([<>]=?|=|\^|~>?)\s+/g, '$1').split(/\s+/);
        const checks = terms.map(term => peerComparator(term, actual));
        if (checks.some(check => !check)) return undefined;
        // npm collapses the entire range to * if one alternative has no constraints.
        // Still validate the remaining alternatives before reporting a match or a conflict.
        if (checks.every(check => check.any)) unrestricted = true;
        // npm admits a prerelease only if the same comparator set names its major.minor.patch.
        else if (checks.every(check => check.matches) && (!actual.pre || checks.some(check => check.prerelease))) accepted = true;
    }
    return unrestricted ? !actual.pre : accepted;
}

function safeRelativePath(value, label) {
    if (typeof value !== 'string' || !value || value.startsWith('/') || /[\\:]/.test(value) ||
        value.split('/').some(part => !part || part === '.' || part === '..' || part.startsWith('.') || part.toLowerCase() === 'node_modules'))
        throw new Error('Expected a package-relative path for ' + label + ': ' + value);
    return value;
}

export function inspectTemplateArchive(file, platformVersion, {copy = true} = {}) {
    const tgz = physicalPath(file);
    if (!tgz.endsWith('.tgz') || !statSync(tgz, {throwIfNoEntry: false})?.isFile())
        throw new Error('Select a local configuration archive (.tgz): ' + file);
    const rawEntries = execFileSync('tar', ['-tf', tgz], {encoding: 'utf8', windowsHide: true})
        .split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const entries = new Set();
    for (const entry of rawEntries) {
        const normalized = entry.replace(/\/+$/, '');
        if (!normalized || normalized === 'package') continue;
        if (!normalized.startsWith('package/') || normalized.includes('\\') ||
            normalized.split('/').some(part => part === '' || part === '.' || part === '..'))
            throw new Error('Unsafe archive entry in template package: ' + entry);
        entries.add(normalized);
    }
    const readMember = member => execFileSync('tar', ['-xOf', tgz, 'package/' + member], {encoding: 'utf8', windowsHide: true});
    const manifest = JSON.parse(readMember('package.json'));
    if (typeof manifest.name !== 'string' || PACKAGE_SPEC.exec(manifest.name)?.[1] !== manifest.name || DISALLOWED_PACKAGES.has(manifest.name) || !parseSemver(manifest.version))
        throw new Error('Invalid template package name: ' + manifest.name);
    if (!manifest.peerDependencies?.typeser || manifest.dependencies?.typeser)
        throw new Error(manifest.name + ' must depend on typeser through peerDependencies.typeser');
    const match = peerVersionMatches(manifest.peerDependencies.typeser, platformVersion);
    if (platformVersion && match === undefined)
        throw new Error('Cannot verify peerDependencies.typeser for ' + manifest.name +
            '. Select a package with a valid, supported npm peer range.');
    if (platformVersion && !match)
        throw new Error(manifest.name + '@' + manifest.version + ' requires typeser ' + manifest.peerDependencies.typeser +
            ', but this setup uses typeser ' + platformVersion + '. Select a matching --platform-version or template version.');
    if (!entries.has('package/md.tsx') || !entries.has('package/md-forms.tsx') || !entries.has('package/typeser-apps.json'))
        throw new Error(manifest.name + ' is missing md.tsx, md-forms.tsx or typeser-apps.json');
    const registry = JSON.parse(readMember('typeser-apps.json'));
    const schemas = Object.keys(registry.schemas ?? {});
    const schema = schemas[0];
    const definition = schema ? registry.schemas[schema] : null;
    if (schemas.length !== 1 || !/^[a-z][a-z0-9_]{0,62}$/.test(schema) ||
        !definition?.targets?.dev || definition.sourcePath !== '.' || definition.declareStorage)
        throw new Error(manifest.name + ' must declare one dev configuration at "." without a separate storage root');
    const devApps = Object.entries(registry.applications ?? {}).filter(([, app]) => app?.schema === schema && app?.targets?.dev);
    const dbaEntry = devApps.filter(([, app]) => app.requestMode === 'dba');
    const authEntry = devApps.filter(([, app]) => app.requestMode === 'auth');
    if (dbaEntry.length !== 1 || authEntry.length !== 1)
        throw new Error(manifest.name + ' must declare one dev dba site and one dev auth site');
    const primaryKey = definition.primaryApplication ?? schema + '.app';
    if (!devApps.some(([key, app]) => key === primaryKey && !['auth', 'dba'].includes(app.requestMode)))
        throw new Error(manifest.name + ' is missing primary application ' + primaryKey);
    for (const [key, app] of devApps) {
        if (!/^[a-z][a-z0-9_.-]*$/.test(key)) throw new Error('Invalid application key in ' + manifest.name);
        if (!app.actions?.includes('start') || !app.authoring?.start) throw new Error(manifest.name + ' requires a startable dev site: ' + key);
        if (key === authEntry[0][0] && ['src/auth', 'node_modules/typeser/src/auth'].includes(app.sourcePath)) continue;
        const sitePath = safeRelativePath(app.sourcePath, key + '.sourcePath');
        if (app.assets?.publicDir) safeRelativePath(app.assets.publicDir, key + '.assets.publicDir');
        if (!entries.has('package/' + sitePath + '/index.html'))
            throw new Error(manifest.name + ' is missing ' + sitePath + '/index.html');
    }
    const keys = [dbaEntry[0][0], authEntry[0][0], primaryKey];
    keys.push(...devApps.map(([key]) => key).filter(key => !keys.includes(key)));
    const config = {tgz, name: manifest.name, version: manifest.version, schema, registry, keys, peer: manifest.peerDependencies.typeser};
    if (!copy) return config;
    let typeserTemplate;
    if (manifest.typeserTemplate !== undefined) {
        if (!isPlainObject(manifest.typeserTemplate)) throw new Error('Invalid typeserTemplate metadata in ' + manifest.name);
        typeserTemplate = {};
        for (const key of ['initializer', 'cleanInitializer', 'verifyScript']) {
            if (manifest.typeserTemplate[key] === undefined) continue;
            const rel = safeRelativePath(manifest.typeserTemplate[key], 'typeserTemplate.' + key);
            if (!entries.has('package/' + rel))
                throw new Error(manifest.name + ' is missing ' + rel + ' declared by typeserTemplate.' + key);
            typeserTemplate[key] = rel;
        }
        if (typeserTemplate.cleanInitializer && !typeserTemplate.initializer)
            throw new Error(manifest.name + ' declares cleanInitializer without initializer');
    }
    let tsconfigInclude;
    if (entries.has('package/tsconfig.json')) {
        const parsed = JSON.parse(readMember('tsconfig.json'));
        if (Array.isArray(parsed.include)) {
            tsconfigInclude = parsed.include.filter(item => typeof item === 'string').map(item => safeRelativePath(item, 'tsconfig.include'));
        }
    }
    const dependencies = isPlainObject(manifest.dependencies) ? {...manifest.dependencies} : {};
    delete dependencies.typeser;
    return {
        ...config,
        license: typeof manifest.license === 'string' ? manifest.license : undefined,
        hasLicense: entries.has('package/LICENSE'),
        dependencies,
        tsconfigInclude,
        typeserTemplate,
        cleanup: () => {},
    };
}

export function registryTemplate(spec, platformVersion) {
    const {name, version} = typeof spec === 'string' ? configurationTemplate(spec) : spec;
    return fromRegistry(name, version, file => inspectTemplateArchive(file, platformVersion), true);
}

export function registryConfiguration(name, version, platformVersion) {
    return fromRegistry(name, version, file => inspectTemplateArchive(file, platformVersion, {copy: false}));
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

export function renameTemplateApplicationKey(key, sourceSchema, targetSchema) {
    return key.startsWith(sourceSchema + '.') ? targetSchema + key.slice(sourceSchema.length) : targetSchema + '.' + key;
}

export function templatePrimaryApplicationKey(template, targetSchema) {
    if (!template) return targetSchema + '.app';
    const primary = template.registry.schemas[template.schema]?.primaryApplication ?? template.schema + '.app';
    return renameTemplateApplicationKey(primary, template.schema, targetSchema);
}

export function templateExtraSiteCount(template) {
    if (!template) return 0;
    const sourceSchema = template.schema;
    const devApps = Object.entries(template.registry.applications ?? {})
        .filter(([, app]) => app?.schema === sourceSchema && app?.targets?.dev);
    return Math.max(0, devApps.length - 3);
}

function savedPlanSummary(plan) {
    if (plan.template) {
        const mode = (plan.template.clean ?? plan.clean) ? 'clean' : 'sample';
        const source = plan.template.archive ? ' from ' + plan.template.archive : '';
        return 'template ' + plan.template.name + '@' + plan.template.version + ' (' + mode + ' mode' + source + ')';
    }
    if (plan.attached && plan.template === undefined) return 'an unknown template origin (cannot verify)';
    return 'blank template' + (plan.withDemo ? ' with demo_typeser' : '');
}

// Only portable creation choices belong in the tracked manifest. Local archives are identified by content.
function projectOrigin(plan) {
    const platform = plan.packages.platform;
    const origin = {format: 1, schema: plan.schema, template: null, platform: {version: platform.version,
        ...(platform.archive ? {sha512: platform.sha512} : {spec: platform.spec})}};
    if (plan.template) {
        const {name, version, schema, clean, cleanSource, spec, sha512} = plan.template;
        origin.template = {name, version, schema, clean, cleanSource, ...(sha512 ? {sha512} : {spec})};
    }
    const tags = plan.packages.with.filter(pkg => pkg.spec !== pkg.version);
    if (tags.length) origin.with = tags.map(({name, version, spec}) => ({name, version, spec}));
    return origin;
}

function recordedOrigin(plan, manifest) {
    const origin = manifest?.typeser?.origin;
    return origin?.format === 1 && origin.schema === plan.schema ? origin : undefined;
}

function recordedTemplate(origin) {
    const template = origin?.template;
    if (template === null) return null; // Explicitly created from the bundled blank application.
    if (!isPlainObject(template)) return;
    const {name, version, schema, clean, cleanSource, spec, sha512} = template;
    if (typeof name !== 'string' || PACKAGE_SPEC.exec(name)?.[1] !== name || !parseSemver(version) ||
        typeof schema !== 'string' || !/^[a-z][a-z0-9_]{0,62}$/.test(schema) || typeof clean !== 'boolean' ||
        !['prompt', 'flag', 'default'].includes(cleanSource)) return;
    const result = {name, version, schema, clean, cleanSource};
    if (typeof sha512 === 'string' && /^[a-f0-9]{128}$/.test(sha512)) return {...result, sha512, source: 'archive'};
    if (typeof spec === 'string' && PACKAGE_SPEC.exec(spec)?.[1] === name) return {...result, spec};
}

export function attachedProjectPlan(root, plan, project) {
    if (!plan.attached || plan.packages) return plan;
    project ??= inspectExistingProject(root, {strict: false});
    if (!project) return plan;
    const {manifest, registry} = project;
    const origin = recordedOrigin(plan, manifest);
    const template = plan.template === undefined ? recordedTemplate(origin) : plan.template;
    const packages = savedPackages(plan, root, manifest);
    packages.with = [];
    for (const [schema, definition] of Object.entries(registry.schemas)) {
        const source = definition.sourcePath;
        if (typeof source !== 'string' || !source.startsWith('node_modules/')) continue;
        const name = source.slice('node_modules/'.length);
        if (PACKAGE_SPEC.exec(name)?.[1] !== name || !Object.hasOwn(manifest.dependencies, name)) continue;
        const installed = installedManifest(root, name);
        const dependency = manifest.dependencies[name];
        const version = installed?.name === name && parseSemver(installed.version) ? installed.version :
            parseSemver(dependency) ? dependency : undefined;
        const tag = Array.isArray(origin?.with) && origin.with.find(pkg => pkg?.name === name && pkg.version === version);
        const requested = tag ? tag.spec : dependency;
        const spec = typeof requested === 'string' && /^[a-zA-Z][a-zA-Z0-9._-]*$/.test(requested) ? requested : version;
        packages.with.push({name, version, schema, spec});
    }
    return {...plan, template, ...(template ? {clean: template.clean} : {}), packages,
        'with-qr': Object.hasOwn(manifest.dependencies, 'qrcode'),
        'with-mcp': project.withMcp ?? Object.hasOwn(manifest.dependencies, '@modelcontextprotocol/core')};
}

function installedManifest(root, name) {
    const file = physicalPath(path.join(root, 'node_modules', name, 'package.json'));
    return existsSync(file) ? readJson(file) : undefined;
}

// Older attached plans may have only a file: reference. Never derive the expected hash from
// the archive being checked. Use the installed package and the matching npm lock entry.
function lockedPlatformHash(root, archive, version) {
    const file = physicalFileInRoot(root, 'package-lock.json', 'package-lock.json');
    if (!file) return;
    let lock;
    try { lock = readJson(file); } catch (error) {
        if (error instanceof SyntaxError) return;
        throw error;
    }
    const entry = lock?.packages?.['node_modules/typeser'];
    if (!entry || entry.link || (entry.name && entry.name !== 'typeser') || entry.version !== version) return;
    const local = value => typeof value === 'string' && value.startsWith('file:') &&
        path.resolve(root, value.slice(5)) === archive;
    const declared = lock.packages['']?.dependencies?.typeser;
    if (!local(entry.resolved) || (declared !== undefined && !local(declared))) return;
    const digest = /^sha512-([A-Za-z0-9+/]{86}==)$/.exec(entry.integrity)?.[1];
    if (digest && Buffer.from(digest, 'base64').toString('base64') === digest)
        return Buffer.from(digest, 'base64').toString('hex');
}

function installedPlatform(plan, root, manifest, installed) {
    const dependency = manifest?.dependencies?.typeser;
    const version = installed?.version ?? (parseSemver(dependency) ? dependency : undefined);
    const verified = installed?.name === 'typeser' && Boolean(parseSemver(installed.version));
    const recorded = recordedOrigin(plan, manifest)?.platform;
    const origin = verified && recorded?.version === version ? recorded : undefined;
    if (dependency?.startsWith('file:')) {
        const archive = path.resolve(root, dependency.slice(5));
        const sha512 = typeof origin?.sha512 === 'string' && /^[a-f0-9]{128}$/.test(origin.sha512)
            ? origin.sha512 : verified ? lockedPlatformHash(root, archive, version) : undefined;
        return {name: 'typeser', version, archive, sha512};
    }
    const tag = value => value === 'latest' || value === 'next';
    const spec = dependency === version && tag(origin?.spec) ? origin.spec :
        tag(dependency) || (parseSemver(dependency) && dependency === version) ? dependency : undefined;
    return {name: 'typeser', version, spec};
}

export function savedPackages(plan, root, manifest) {
    const saved = plan.packages?.platform;
    if (plan.packages && (!saved?.archive || saved.sha512)) return plan.packages;
    const installed = installedManifest(root, 'typeser');
    const platform = installedPlatform(plan, root, manifest, installed);
    if (saved) {
        if (saved.archive !== platform.archive || saved.version !== platform.version) return plan.packages;
        return {...plan.packages, platform};
    }
    const host = installed?.typeserHost ? {name: '@typeser/java-host', version: installed.typeserHost} : null;
    const packages = Object.entries(plan.configurationPackages ?? {}).map(([name, spec]) => ({
        name, spec, version: installedManifest(root, name)?.version ?? (parseSemver(spec) ? spec : undefined),
    }));
    return {platform, host, with: packages};
}

function matchesArchive(saved, requested) {
    const file = physicalPath(requested);
    if (saved?.source === 'archive') return statSync(file, {throwIfNoEntry: false})?.isFile() && archiveHash(file) === saved.sha512;
    return saved?.archive === file &&
        (!saved.sha512 || !existsSync(requested) || archiveHash(requested) === saved.sha512);
}

export function assertMatchingExistingPlan(plan, values, root) {
    const summary = savedPlanSummary(plan);
    const mismatch = (key, saved, requested = values[key]) => {
        throw new Error('Existing setup in ' + root + ' uses ' + (saved ?? 'an unrecorded value (cannot verify)') +
            ', which does not match --' + key + '=' + requested +
            '. Omit the option to resume or choose a new directory to change it.');
    };
    const file = physicalPath(path.join(root, 'package.json'));
    const manifest = existsSync(file) ? readJson(file) : undefined;
    const deps = manifest?.dependencies;
    const flags = {
        'java-host': plan.javaHost ?? manifest?.typeser?.javaHost ?? (deps?.['@typeser/java-host'] ? 'binary' : undefined),
        'with-mcp': plan['with-mcp'] ?? manifest?.typeser?.mcp ?? (deps && Object.hasOwn(deps, '@modelcontextprotocol/core')),
        'with-qr': plan['with-qr'] ?? (deps && Object.hasOwn(deps, 'qrcode')),
        schema: plan.schema, 'db-mode': plan.provisionId ? 'server' : plan.mode,
        'with-demo': plan.withDemo, 'no-demo': plan.withDemo === undefined ? undefined : !plan.withDemo,
        'sources-only': false,
    };
    for (const [key, saved] of Object.entries(flags)) {
        if (values[key] !== undefined && saved !== values[key]) mismatch(key, saved);
    }
    if (values.platform || values['platform-version'] || values.with) {
        const {platform, with: packages} = savedPackages(plan, root, manifest);
        const saved = platform.archive ?? platform.spec ?? platform.version;
        if (values.platform) {
            const file = physicalPath(values.platform);
            if (platform.archive !== file) mismatch('platform', saved);
            if (!statSync(file, {throwIfNoEntry: false})?.isFile())
                mismatch('platform', saved + ' (cannot verify a missing archive)');
            if (!platform.sha512) mismatch('platform', saved + ' (cannot verify the installed archive without SHA-512)');
            if (archiveHash(file) !== platform.sha512) mismatch('platform', saved + ' (different SHA-512)');
        }
        if (values['platform-version'] && (platform.archive ||
            ![platform.spec, platform.version].includes(values['platform-version']))) mismatch('platform-version', saved);
        if (values.with) {
            const wanted = Object.entries(values.with);
            if (wanted.length !== packages.length || packages.some(({name, spec, version}) =>
                !Object.hasOwn(values.with, name) || ![spec, version].includes(values.with[name]))) {
                mismatch('with', packages.map(p => p.name + '@' + p.spec).join(', ') || 'no configuration packages',
                    wanted.map(([name, spec]) => name + '@' + spec).join(', '));
            }
        }
    }
    const wantsTemplate = Boolean(values.template || values['template-archive'] || values.clean);
    if (!wantsTemplate) return;
    if (!plan.template) {
        if (values.template) mismatch('template', summary, values.template.name + '@' + values.template.version);
        mismatch('template-archive', summary);
    }
    const savedClean = Boolean(plan.template.clean ?? plan.clean);
    const requestedClean = Boolean(values.clean);
    const interactiveCleanResume = savedClean && !requestedClean && plan.template.cleanSource === 'prompt';
    if (requestedClean !== savedClean && !interactiveCleanResume) {
        const requested = requestedClean ? '--clean' : 'sample mode (without --clean)';
        throw new Error('Existing setup in ' + root + ' uses ' + summary + ', which does not match ' + requested +
            '. Omit template flags to resume or choose a new directory instead of changing the template initialization mode.');
    }
    if (values.template) {
        if (plan.template.archive || plan.template.source === 'archive') {
            throw new Error('Existing setup in ' + root + ' uses ' + summary + ', which does not match --template=' +
                values.template.name + '@' + values.template.version + '. Omit template flags to resume or choose a new directory for a different template source.');
        }
        const reqSpec = values.template.name + '@' + values.template.version;
        const versionOk = values.template.version === plan.template.version
            || reqSpec === plan.template.spec;
        if (values.template.name !== plan.template.name || !versionOk) {
            throw new Error('Existing setup in ' + root + ' uses ' + summary + ', which does not match --template=' +
                reqSpec + '. Omit template flags to resume or choose a new directory for a different template.');
        }
    }
    if (values['template-archive']) {
        const requestedArchive = physicalPath(values['template-archive']);
        if (!matchesArchive(plan.template, requestedArchive)) {
            throw new Error('Existing setup in ' + root + ' uses ' + summary + ', which does not match --template-archive ' +
                requestedArchive + '. Omit template flags to resume or choose a new directory for a different template archive.');
        }
    }
}

export function assignedOffsets(withDemo, extraTemplateSites = 0) {
    const offsets = [0, 1, 10, 11, 12, 20, 21, 22, 32, 39];
    if (withDemo) for (const base of [50, 60, 70, 80, 90, 100]) offsets.push(base, base + 1, base + 2);
    const extraStart = withDemo ? 110 : 50;
    for (let i = 0; i < extraTemplateSites; i++) {
        const base = extraStart + i * 10;
        offsets.push(base, base + 1, base + 2);
    }
    return offsets;
}

export async function portBase(root, withDemo = false, extraTemplateSites = 0) {
    const seed = createHash('sha256').update(root).digest().readUInt16BE();
    for (let attempt = 0; attempt < 220; attempt++) {
        const base = 18000 + ((seed + attempt) % 220) * 150;
        if ((await Promise.all([...assignedOffsets(withDemo, extraTemplateSites), 40].map(n => freePort(base + n)))).every(Boolean)) return base;
    }
    throw new Error('Could not allocate local TypeSer ports');
}

function buildDemoApps(defaults, base, schemas, applications) {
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

export function makeRegistry(platform, plan, template = null, options = {}) {
    const {schema, database, base} = plan;
    const defaults = typeof platform === 'string' ? readJson(path.join(platform, 'common-resources/typeser-demo-apps.json')) : platform;
    const applications = {};
    const assets = {};
    let schemas;
    let extraTemplateApps = [];
    if (template) {
        const sourceSchema = template.schema;
        const sourceDef = template.registry.schemas[sourceSchema];
        const sourceApps = Object.entries(template.registry.applications).filter(([, app]) => app.schema === sourceSchema && app.targets?.dev);
        const dbaKey = sourceApps.find(([, app]) => app.requestMode === 'dba')[0];
        const authKey = sourceApps.find(([, app]) => app.requestMode === 'auth')[0];
        const primaryKey = sourceDef.primaryApplication ?? sourceSchema + '.app';
        const ordered = [dbaKey, authKey, primaryKey, ...sourceApps.map(([k]) => k).filter(k => k !== dbaKey && k !== authKey && k !== primaryKey)];
        const keyMap = new Map();
        const usedMapped = new Set();
        for (const key of ordered) {
            const mapped = renameTemplateApplicationKey(key, sourceSchema, schema);
            if (usedMapped.has(mapped)) throw new Error('Duplicate mapped application key in template: ' + mapped);
            usedMapped.add(mapped);
            keyMap.set(key, mapped);
        }
        const emptyDba = defaults.applications['empty_template.dba'];
        const platformAuth = ['src/auth', 'node_modules/typeser/src/auth'].includes(template.registry.applications[authKey].sourcePath);
        const buildTemplateApp = (key, entryPointId) => {
            const app = template.registry.applications[key];
            const isDba = key === dbaKey;
            const isPlatformAuth = key === authKey && platformAuth;
            const sourcePath = isDba ? 'node_modules/typeser/' + emptyDba.sourcePath
                : isPlatformAuth ? 'node_modules/typeser/src/auth'
                : 'solutions/' + schema + '/' + app.sourcePath;
            const publicDir = isDba ? sourcePath + '/public'
                : isPlatformAuth ? sourcePath + '/public'
                : 'solutions/' + schema + '/' + app.assets.publicDir;
            const name = isDba ? plan.name + ' Configurator'
                : key === authKey ? plan.name + ' Authentication'
                : key === primaryKey ? plan.name : app.name;
            return {
                ...app,
                name,
                schema,
                sourcePath,
                groups: [schema],
                assets: {...app.assets, publicDir},
                targets: {dev: {entryPointId, origin: null, profiles: [defaults.environments.dev.authoringProfile]}},
            };
        };
        for (const [index, key] of ordered.slice(0, 3).entries()) {
            applications[keyMap.get(key)] = buildTemplateApp(key, base + index * 10);
        }
        extraTemplateApps = ordered.slice(3).map(key => ({key, mapped: keyMap.get(key), build: port => buildTemplateApp(key, port)}));
        for (const [assetKey, asset] of Object.entries(template.registry.assets ?? {})) {
            if (!asset.access?.dev) continue;
            const targetApp = keyMap.get(asset.application);
            if (targetApp) assets[assetKey] = {application: targetApp, access: {dev: 'proxy'}};
        }
        const authOrigin = 'http://localhost:' + (applications[keyMap.get(authKey)].targets.dev.entryPointId + 1);
        const renamedPrimary = templatePrimaryApplicationKey(template, schema);
        schemas = {
            [schema]: {
                ...defaults.schemas.empty_template,
                name: plan.name,
                sourcePath: 'solutions/' + schema,
                ...(renamedPrimary !== schema + '.app' ? {primaryApplication: renamedPrimary} : {}),
                targets: {dev: {authOrigin}},
            },
        };
    } else {
        for (const [site, offset] of [['dba', 0], ['auth', 10], ['app', 20]]) {
            const original = defaults.applications['empty_template.' + site];
            const sourcePath = site === 'app' ? 'solutions/' + schema + '/app' : 'node_modules/typeser/' + original.sourcePath;
            const name = site === 'app' ? plan.name : plan.name + (site === 'dba' ? ' Configurator' : ' Authentication');
            applications[schema + '.' + site] = {...original, name, schema, sourcePath, groups: [schema],
                assets: {...original.assets, publicDir: sourcePath + '/public'},
                targets: {dev: {...original.targets.dev, entryPointId: base + offset}}};
        }
        schemas = {[schema]: {...defaults.schemas.empty_template, name: plan.name, sourcePath: 'solutions/' + schema,
            targets: {dev: {authOrigin: 'http://localhost:' + (base + 11)}}}};
    }
    if (plan.withDemo) buildDemoApps(defaults, base, schemas, applications);
    if (extraTemplateApps.length) {
        const reserved = reservedRegistryPorts({environments: {dev: {authoringPort: base + 32}}, applications});
        reserved.add(base + 39);
        if (Number.isInteger(plan.port)) reserved.add(plan.port);
        for (const port of options.busyPorts ?? []) if (Number.isInteger(port)) reserved.add(port);
        let cursor = base + (plan.withDemo ? 110 : 50);
        for (const [index, entry] of extraTemplateApps.entries()) {
            let port;
            if (Array.isArray(options.extraPorts) && Number.isInteger(options.extraPorts[index])) {
                port = options.extraPorts[index];
                if ([port, port + 1, port + 2].some(p => reserved.has(p))) {
                    throw new Error('Allocated template site port conflicts with reserved port: ' + port);
                }
            } else {
                while (cursor <= 65530 && [cursor, cursor + 1, cursor + 2].some(p => reserved.has(p))) cursor += 10;
                if (cursor > 65530) throw new Error('No free dev site ports for the template applications');
                port = cursor;
                cursor += 10;
            }
            reserved.add(port); reserved.add(port + 1); reserved.add(port + 2);
            applications[entry.mapped] = entry.build(port);
        }
    }
    return {version: 1, environments: {dev: {...defaults.environments.dev, database, authoringPort: base + 32}},
        schemas, assets, applications};
}

export async function allocateTemplateExtraPorts(platform, plan, template, isFree = freePort) {
    const count = templateExtraSiteCount(template);
    if (count === 0) return [];
    const baseRegistry = makeRegistry(platform, plan, null);
    const nextPort = configurationSitePorts(baseRegistry, plan, isFree);
    const ports = [];
    for (let i = 0; i < count; i++) ports.push(await nextPort());
    return ports;
}

export function assertValidGeneratedRegistry(stage, registry, plan) {
    const seenPorts = new Map();
    const reserve = (port, owner) => {
        if (!Number.isInteger(port)) return;
        if (seenPorts.has(port)) throw new Error(`Port ${port} conflicts: ${seenPorts.get(port)} / ${owner}`);
        seenPorts.set(port, owner);
    };
    reserve(registry?.environments?.dev?.authoringPort, 'dev authoring ROOT');
    if (Number.isInteger(plan?.port)) reserve(plan.port, 'PostgreSQL');
    for (const [key, app] of Object.entries(registry?.applications ?? {})) {
        const port = app?.targets?.dev?.entryPointId;
        if (!Number.isInteger(port)) continue;
        reserve(port, key + '/dev');
        reserve(port + 1, key + '/dev');
        if (app.requestMode !== 'dba') reserve(port + 2, key + '/dev');
    }
    for (const [schema, def] of Object.entries(registry?.schemas ?? {})) {
        const primary = def.primaryApplication ?? schema + '.app';
        if (!registry.applications?.[primary]) {
            throw new Error(`Primary application ${primary} is missing from the generated registry`);
        }
    }
    if (stage && existsSync(path.join(stage, 'node_modules/typeser/package.json'))) {
        const pkg = readJson(path.join(stage, 'node_modules/typeser/package.json'));
        if (pkg.exports?.['./configuration-packages']) {
            const require = createRequire(path.join(stage, 'package.json'));
            const mod = require('typeser/configuration-packages');
            if (typeof mod.validateRegistry === 'function') mod.validateRegistry(registry, undefined, false);
        }
    }
}

export function configurationSitePorts(registry, plan, isFree = freePort) {
    const reserved = reservedRegistryPorts(registry);
    if (Number.isInteger(plan.port)) reserved.add(plan.port);
    reserved.add(plan.base + 39);
    let cursor = plan.base + (plan.withDemo ? 110 : 50);
    // A package can have more sites than fit in the initial 150-port block.
    return async () => {
        while (cursor <= 65530) {
            const base = cursor;
            cursor += 10;
            const ports = [base, base + 1, base + 2];
            if (ports.some(port => reserved.has(port))) continue;
            if ((await Promise.all(ports.map(isFree))).every(Boolean)) {
                for (const port of ports) reserved.add(port);
                return base;
            }
        }
        throw new Error('No free dev site ports for the selected packages');
    };
}

async function registerPackages(stage, registry, plan, ports) {
    const require = createRequire(path.join(stage, 'package.json'));
    if (!readJson(path.join(stage, 'node_modules/typeser/package.json')).exports?.['./configuration-packages'])
        throw new Error('The selected TypeSer release does not support --with. Select a newer platform.');
    const {addConfigurationPackages} = require('typeser/configuration-packages');
    let index = 0;
    return addConfigurationPackages(stage, registry, Object.keys(plan.configurationPackages), async () => ports[index++]);
}

export function projectSites(registry) {
    return Object.fromEntries(Object.entries(registry.applications).map(([key, app]) =>
        [key, {schema: app.schema, path: app.sourcePath, port: app.targets.dev.entryPointId, mode: app.requestMode}]));
}

export async function checkPorts(layout, plan, isFree = freePort) {
    const ports = [plan.base + 32, plan.base + 39];
    if (plan.mode === 'new') ports.push(plan.port);
    for (const {port, mode} of Object.values(layout.sites)) {
        ports.push(port, port + 1);
        if (mode !== 'dba') ports.push(port + 2);
    }
    const available = await Promise.all(ports.map(isFree));
    const busy = ports.find((_, i) => !available[i]);
    if (busy) throw new Error('Planned port ' + busy + ' is now busy. Run the command again to select available ports.');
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

// The initializer also runs against older projects and before npm install. Read data only,
// never import a project's build tools to decide whether it is safe to start setup.
function buildManifest(root) {
    const file = physicalFileInRoot(root, '.local/typeser-dist-files.json', 'dist manifest');
    const registry = physicalFileInRoot(root, 'typeser-apps.json', 'application registry');
    if (!file || !registry || lstatSync(file).nlink !== 1) return;
    const bytes = readFileSync(file);
    const manifest = JSON.parse(bytes.toString('utf8'));
    if (manifest?.version !== 2 || typeof manifest.application !== 'string' ||
        Object.keys(manifest).some(key => !['version', 'application', 'files', 'directories', 'shared'].includes(key))) return;
    const windowsName = /[. ]$|[<>"|?*\x00-\x1f]|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
    const paths = value => Array.isArray(value) && value.every(rel => typeof rel === 'string' && !/[\\:\0]/.test(rel) &&
        rel.split('/').every(part => part && part !== '.' && part !== '..' && (process.platform !== 'win32' || !windowsName.test(part))));
    if (!paths(manifest.files) || !paths(manifest.directories) || ('shared' in manifest && !paths(manifest.shared))) return;
    const apps = readJson(registry);
    if (apps?.version !== 1 || !isPlainObject(apps.applications) || !Object.hasOwn(apps.applications, manifest.application)) return;
    const app = apps.applications[manifest.application];
    if (!isPlainObject(app?.targets?.dev) || !isPlainObject(apps.schemas?.[app.schema]?.targets?.dev) ||
        !['dev', 'corp', 'www'].includes(app.requestMode)) return;
    return createHash('sha256').update(bytes).digest('hex');
}

export function setupState(root, {automatic = false, ownsLock = false} = {}) {
    if (inspectLocalEntry(root) === 'absent') return {kind: 'absent'};
    const entries = readdirSync(path.join(root, '.local')).filter(name => !ownsLock || name !== 'typeser-dist-publish.lock');
    if (entries.some(name => /^(?:typeser-(?:dist-publish|setup)\.lock$|vite-(?:build|backup)-|create-typeser\.json\.next$)/.test(name)))
        return {kind: 'busy'};
    if (ownsLock && !entries.length) return {kind: 'absent'};
    try {
        if (entries.length === 1 && entries[0] === 'typeser-dist-files.json') {
            const digest = buildManifest(root);
            if (digest) return {kind: 'build', digest};
        }
        if (automatic && entries.includes('create-typeser.json')) {
            const file = physicalFileInRoot(root, '.local/create-typeser.json', 'local setup plan');
            if (file && lstatSync(file).nlink === 1) {
                const plan = readJson(file);
                // Check the saved plan's structure only. Relative tool paths need not exist on this machine.
                const nonempty = value => typeof value === 'string' && value.trim().length > 0;
                if (plan?.format === 1 && plan.ready === true && ['existing', 'new'].includes(plan.mode) &&
                    nonempty(plan.schema) && nonempty(plan.javaHome) && (plan.mode !== 'new' || nonempty(plan.pgBin)))
                    return {kind: 'ready'};
            }
        }
    } catch {
        // A missing, linked or unreadable file cannot establish ownership or readiness.
        return {kind: 'protected'};
    }
    return {kind: 'protected'};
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

export function prepareExistingProject(root, project, plan, password, {reuseSecrets = false, onStep, onLocalCreated, initial = setupState(root)} = {}) {
    const localDir = path.join(root, '.local');
    if (!['absent', 'build'].includes(initial.kind) || !isDeepStrictEqual(initial, setupState(root))) return {skipped: true};
    if (initial.kind === 'absent') {
        try { mkdirSync(localDir, {mode: 0o700}); }
        catch (error) {
            if (error.code === 'EEXIST' && inspectLocalEntry(root) === 'directory') return {skipped: true};
            throw error;
        }
    }
    // Use the publisher's atomic lock, including with 2.0.14. Only its owner may
    // remove it. Recheck the manifest and all other entries after the dialog.
    const lock = path.join(localDir, 'typeser-dist-publish.lock');
    try { mkdirSync(lock); }
    catch (error) {
        if (error.code === 'EEXIST') return {skipped: true};
        throw error;
    }
    try {
        if (!isDeepStrictEqual(initial, setupState(root, {ownsLock: true}))) return {skipped: true};
        const marker = path.join(localDir, 'typeser-setup.lock');
        mkdirSync(marker);
        onLocalCreated?.();
        // A failed installation must not look like a pristine build on the next run.
        installExistingProject(root, project, plan, password, reuseSecrets, onStep);
        rmdirSync(marker);
        return {skipped: false};
    } finally {
        rmdirSync(lock);
    }
}

function installExistingProject(root, project, plan, password, reuseSecrets, onStep) {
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
    plan = attachedProjectPlan(root, plan, project);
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
    const state = path.join(root, '.local/create-typeser.json');
    writeJson(state, plan, {flag: 'wx'});
}

export function assertAvailable(root) {
    if (root === path.parse(root).root || path.basename(root).toLowerCase() === 'node_modules')
        throw new Error('Choose a new application directory');
    if (existsSync(root) && (!statSync(root).isDirectory() || readdirSync(root).length))
        throw new Error('Directory already contains files. Choose a new or empty application directory: ' + root);
}

function assertNoLinks(dir) {
    for (const entry of readdirSync(dir, {withFileTypes: true})) {
        const target = path.join(dir, entry.name);
        const info = lstatSync(target);
        if (info.isSymbolicLink()) throw new Error('Template archive must not contain symbolic links: ' + entry.name);
        if (info.isDirectory()) assertNoLinks(target);
    }
}

export function applicationManifest(root, archive, plan, template) {
    const manifest = structuredClone(archive.template);
    manifest.name = plan.name;
    manifest.dependencies.typeser = archive.tgz ? 'file:' + path.relative(root, archive.tgz).split(path.sep).join('/') : archive.version;
    if (archive.typeserHost) {
        manifest.typeser = {...manifest.typeser, javaHost: plan.javaHost};
        if (plan.javaHost === 'binary') {
            const version = archive.typeserHost;
            if (archive.tgz) {
                const file = plan.packages.host.archive;
                manifest.dependencies['@typeser/java-host'] = 'file:' + path.relative(root, file).split(path.sep).join('/');
            } else manifest.dependencies['@typeser/java-host'] = version;
        }
    }
    manifest.typeser = {...manifest.typeser, mcp: Boolean(plan['with-mcp']), origin: projectOrigin(plan)};
    for (const id of [...((plan.withDemo || plan['with-qr']) ? ['qrcode'] : []),
        ...(plan['with-mcp'] ? ['@modelcontextprotocol/client', '@modelcontextprotocol/core', '@modelcontextprotocol/ext-apps'] : [])]) {
        const supported = archive.optionalModules?.[id];
        if (!supported) throw new Error('This platform archive does not declare the optional module ' + id);
        // The first exact version is pinned for new projects. Existing projects may keep a listed SDK.
        const versions = supported.split('||').map(v => v.trim());
        if (!versions.every(v => parseSemver(v))) throw new Error('Expected exact versions for optional module ' + id);
        manifest.dependencies[id] = versions[0];
    }
    if (template) {
        for (const [dep, version] of Object.entries(template.dependencies ?? {})) {
            if (dep === 'typeser' || Object.hasOwn(manifest.dependencies, dep) || Object.hasOwn(manifest.devDependencies ?? {}, dep)) continue;
            manifest.dependencies[dep] = version;
        }
    }
    for (const {name, version} of plan.packages.with) {
        if (name === manifest.name || Object.hasOwn(manifest.dependencies, name) || Object.hasOwn(manifest.devDependencies, name))
            throw new Error('Configuration package conflicts with this project or its dependencies: ' + name);
        manifest.dependencies[name] = version;
    }
    delete manifest.imports; // These package-local aliases belong to the bundled configurator.
    const primarySiteKey = templatePrimaryApplicationKey(template, plan.schema);
    manifest.scripts.dev = 'typeser dev';
    manifest.scripts.build = 'typeser build ' + primarySiteKey;
    manifest.scripts['save:ts'] = 'typeser save-to-ts dev ' + plan.schema;
    manifest.scripts['save:sites'] = 'typeser save-sites dev ' + plan.schema;
    manifest.scripts['save:pg'] = 'typeser save-to-pg dev ' + plan.schema;
    if (template?.typeserTemplate?.verifyScript && !plan.clean) {
        manifest.scripts.verify = 'node solutions/' + plan.schema + '/' + template.typeserTemplate.verifyScript;
    }
    return manifest;
}

function checkInstallation(stage, plan, configurations) {
    const {platform, host} = plan.packages;
    for (const pkg of [platform, ...(host && plan.javaHost === 'binary' ? [host] : []), ...configurations]) {
        const manifest = installedManifest(stage, pkg.name);
        if (manifest?.name !== pkg.name || manifest.version !== pkg.version ||
            (pkg === platform && manifest.typeserHost !== host?.version))
            throw new Error('Installed package differs from the plan for ' + pkg.name + '@' + pkg.version);
        if (!pkg.registry) continue;
        const file = physicalPath(path.join(stage, 'node_modules', pkg.name, 'typeser-apps.json'));
        if (manifest.peerDependencies?.typeser !== pkg.peer || !isDeepStrictEqual(readJson(file), pkg.registry))
            throw new Error('Installed configuration differs from the plan for ' + pkg.name + ' (schema ' + pkg.schema + ')');
    }
    if (host && plan.javaHost === 'binary' && !hasInstalledJavaHost(stage))
        throw new Error('The installed @typeser/java-host dependency is missing or incompatible with typeser.');
}

export async function scaffold(root, archive, {plan, template, configurations, manifest, layout}, password) {
    const parent = path.dirname(root);
    mkdirSync(parent, {recursive: true});
    const stage = mkdtempSync(path.join(parent, '.typeser-create-'));
    try {
        writeJson(path.join(stage, 'package.json'), manifest);
        if (!process.env.npm_execpath) throw new Error('Start this installer with npm create typeser');
        console.log('Installing typeser ' + archive.version + ' and the application dependencies...');
        execFileSync(process.execPath, [process.env.npm_execpath, 'install', '--include=dev', '--workspaces=false', '--no-fund', '--no-audit',
            ...(plan.configurationPackages ? ['--strict-peer-deps', '--no-legacy-peer-deps', '--package-lock'] : [])],
            {cwd: stage, windowsHide: true, stdio: 'inherit'});
        checkInstallation(stage, plan, configurations);
        for (const pkg of [plan.packages.platform, plan.packages.host, plan.template]) {
            if (pkg?.archive && archiveHash(pkg.archive) !== pkg.sha512) throw new Error('Archive changed during setup: ' + pkg.name);
        }
        const platform = path.join(stage, 'node_modules/typeser');
        const source = path.join(platform, 'solutions.demo/empty_template');
        const configuration = path.join(stage, 'solutions', plan.schema);
        mkdirSync(configuration, {recursive: true});
        const templateSkills = [];
        if (template) {
            const unpacked = mkdtempSync(path.join(stage, '.template-'));
            try {
                execFileSync('tar', ['-xzf', template.tgz, '-C', unpacked, '--strip-components=1'], {windowsHide: true});
                assertNoLinks(unpacked);
                const skipTop = new Set(['package.json', 'typeser-apps.json', 'dba', 'tsconfig.json', 'vite.config.mjs', 'node_modules', '.git', 'secrets', 'package-lock.json']);
                for (const name of readdirSync(unpacked)) {
                    if (name.startsWith('.') || skipTop.has(name.toLowerCase())) continue;
                    cpSync(path.join(unpacked, name), path.join(configuration, name), {
                        recursive: true,
                        filter: entry => physicalPath(entry) !== path.join(unpacked, 'app', 'launcher.tsx'),
                    });
                }
                if (plan.clean) {
                    if (!template.typeserTemplate?.cleanInitializer || !template.typeserTemplate?.initializer)
                        throw new Error(template.name + ' does not declare a clean initializer for --clean.');
                    const cleanSql = readFileSync(path.join(configuration, template.typeserTemplate.cleanInitializer), 'utf8');
                    writeFileSync(path.join(configuration, template.typeserTemplate.initializer), cleanSql);
                }
                const skillsDir = path.join(configuration, 'skills');
                if (existsSync(skillsDir) && statSync(skillsDir).isDirectory()) {
                    for (const entry of readdirSync(skillsDir)) {
                        const skillFile = path.join(skillsDir, entry, 'SKILL.md');
                        if (existsSync(skillFile)) templateSkills.push('solutions/' + plan.schema + '/skills/' + entry + '/SKILL.md');
                    }
                }
            } finally {
                rmSync(unpacked, {recursive: true, force: true});
            }
            const tsconfig = readJson(path.join(source, 'tsconfig.json'));
            const includes = new Set((template.tsconfigInclude ?? ['md.tsx', 'md-forms.tsx', 'forms', 'app', 'sites']).filter(dir => dir !== 'dba'));
            if (existsSync(path.join(configuration, 'shared-ui'))) includes.add('shared-ui');
            tsconfig.include = [...includes].map(directory => 'solutions/' + plan.schema + '/' + directory);
            writeJson(path.join(stage, 'tsconfig.json'), tsconfig);
        } else {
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
        }
        const instructions = [
            '# TypeSer application development',
            '',
            'Read the [TypeSer guide](node_modules/typeser/docs/README.md) for the installed platform version.',
            'Edit this application in `solutions/' + plan.schema + '/`. Check `typeser-apps.json` for the registered sites.',
            'Edit the model in `md.tsx`, forms in `forms/` and SQL handlers in `triggers/`. Leave generated `sites/` and installed packages untouched.',
            'Run `npm run typecheck`. If `npm exec -- typeser --help` lists `check-model`, run `npm exec -- typeser check-model dev ' + plan.schema + ' --json` to check identities and managed imports offline. On older platforms continue with typecheck and source review.',
            'Fix invalid declarations first. For `needs_completion`, complete the sources with `npm run save:ts` on the running authoring host. Run `npm run save:sites` when site sources need updating.',
            'After source saves, repeat the available model check and `npm run typecheck`, then review the changes. `npm run save:pg -- --dry-run` only shows the target. Run `npm run save:pg` only with publication approval. Check the outcome and review any synchronized sources before further work.',
        ];
        if (existsSync(path.join(platform, 'skills/typeser-erp/SKILL.md'))) {
            instructions.push('See the installed [TypeSer agent skill](node_modules/typeser/skills/typeser-erp/SKILL.md).');
        }
        if (plan.sourcesOnly) instructions.push('', 'Sources were prepared without a database. You can run `npm run build` before setup. Before `npm run dev`, run `npm create typeser . -- --setup` interactively and choose database access. Use `npm.cmd` in PowerShell. Setup accepts a missing `.local` or a verified build manifest alone. A skip preserves existing state. Inspect it before proceeding.');
        if (plan.withDemo || configurations.length) instructions.push('Warehouse and configuration packages under `node_modules/` are read-only. Check the source paths before changing a form.');
        if (template) {
            instructions.push('', 'This editable configuration was copied from `' + template.name + '@' + template.version + '`' +
                (plan.clean ? ' in clean mode (without sample data or preview accounts).' : ' with sample data for learning and verification.'));
            if (template.hasLicense) {
                instructions.push('Preserve the license notice in `solutions/' + plan.schema + '/LICENSE`' + (template.license ? ' (' + template.license + ')' : '') + '.');
            }
            if (manifest.scripts.verify) {
                instructions.push('After setup, run `npm run verify` as described in the template documentation.');
            }
            for (const skill of templateSkills) {
                instructions.push('Read the template skill at [' + skill + '](' + skill + ').');
            }
        }
        if (existsSync(path.join(platform, 'docs/application-examples.md'))) {
            instructions.push('', 'For request tracking, access policies, stock corrections and recipe costing, see the [TypeSer application examples](node_modules/typeser/docs/application-examples.md).');
        }
        writeFileSync(path.join(stage, 'AGENTS.md'), instructions.join('\n') + '\n');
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
        await checkPorts(layout, plan);
        const extraPorts = layout.extraPorts;
        let registry = makeRegistry(platform, plan, template, {extraPorts});
        if (plan.configurationPackages) {
            registry = await registerPackages(stage, registry, plan, layout.packagePorts);
            plan.schemas = Object.keys(registry.schemas);
        }
        assertValidGeneratedRegistry(stage, registry, plan);
        if (!isDeepStrictEqual(projectSites(registry), layout.sites))
            throw new Error('The installed site paths or ports differ from the project plan.');
        writeJson(path.join(stage, 'typeser-apps.json'), registry);
        writeFileSync(path.join(stage, '.gitignore'), 'node_modules/\n/secrets/\n/.local/\n/dist/\n/target/\n/java/**/target/\n*.log\n');
        if (!plan.sourcesOnly) {
            mkdirSync(path.join(stage, '.local'), {mode: 0o700});
            writeJson(path.join(stage, '.local/create-typeser.json'), plan);
            protectSecrets(path.join(stage, 'secrets'));
            const host = plan.host === '::1' ? '[::1]' : plan.host;
            writeJson(path.join(stage, 'secrets/dev-secrets.json'), {
                TYPESER_DATABASE_URL: 'jdbc:postgresql://' + host + ':' + plan.port + '/' + plan.database,
                TYPESER_DATABASE_USER: plan.user, TYPESER_DATABASE_PASSWORD: password, TYPESER_DEPLOY_TOKEN: randomBytes(32).toString('hex'),
            });
        }
        assertAvailable(root);
        if (existsSync(root)) rmdirSync(root); // Only an empty directory can be replaced.
        renameSync(stage, root);
    } finally {
        if (existsSync(stage) && path.dirname(realpathSync(stage)) === realpathSync(parent)) rmSync(stage, {recursive: true, force: true});
    }
}
