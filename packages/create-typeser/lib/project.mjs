import {execFileSync} from 'node:child_process';
import {createHash, randomBytes} from 'node:crypto';
import {chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
    readdirSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import path from 'node:path';
import {tmpdir} from 'node:os';

export function readJson(file) { return JSON.parse(readFileSync(file, 'utf8')); }
export function writeJson(file, value) { writeFileSync(file, JSON.stringify(value, null, 2) + '\n', {mode: 0o600}); }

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

function protectSecrets(directory) {
    mkdirSync(directory, {mode: 0o700});
    if (process.platform !== 'win32') return;
    const system = path.join(process.env.SystemRoot, 'System32');
    const identity = execFileSync(path.join(system, 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], {windowsHide: true}).toString('latin1');
    const sid = identity.match(/"(S-1-[\d-]+)"\s*$/i)?.[1];
    if (!sid) throw new Error('Could not identify the current Windows account for the secrets directory');
    execFileSync(path.join(system, 'icacls.exe'), [directory, '/inheritance:r', '/grant:r', '*' + sid + ':(OI)(CI)F', '/q'], {windowsHide: true});
}

export function assertAvailable(root) {
    if (root === path.parse(root).root || path.basename(root).toLowerCase() === 'node_modules')
        throw new Error('Choose a new application directory');
    if (existsSync(root) && (!statSync(root).isDirectory() || readdirSync(root).length))
        throw new Error('Directory already contains files. Choose a new or empty application directory: ' + root);
}

export function scaffold(root, archive, plan, password) {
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
        delete manifest.imports; // These package-local aliases belong to the bundled configurator.
        manifest.scripts.dev = 'typeser dev';
        manifest.scripts.build = 'typeser build ' + plan.schema + '.app';
        manifest.scripts['save:ts'] = 'typeser save-to-ts dev ' + plan.schema;
        manifest.scripts['save:sites'] = 'typeser save-sites dev ' + plan.schema;
        manifest.scripts['save:pg'] = 'typeser save-to-pg dev ' + plan.schema;
        writeJson(path.join(stage, 'package.json'), manifest);
        if (!process.env.npm_execpath) throw new Error('Start this installer with npm create typeser');
        console.log('Installing typeser ' + archive.version + ' and the application dependencies...');
        execFileSync(process.execPath, [process.env.npm_execpath, 'install', '--include=dev', '--workspaces=false', '--no-fund', '--no-audit'],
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
        writeJson(path.join(stage, 'typeser-apps.json'), makeRegistry(platform, plan));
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
