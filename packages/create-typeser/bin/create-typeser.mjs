#!/usr/bin/env node
import {execFileSync} from 'node:child_process';
import {randomBytes, randomUUID} from 'node:crypto';
import {existsSync, lstatSync, readdirSync, renameSync, statSync} from 'node:fs';
import {createServer} from 'node:net';
import {createRequire} from 'node:module';
import {userInfo} from 'node:os';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {allocateAuxiliaryPort, assertOptionalMcpSupport, assignedOffsets, configurationPackages, registryPlatform, assertAvailable, freePort, inspectArchive, inspectExistingProject, inspectExistingSecrets, inspectLocalEntry, physicalPath, portBase, prepareExistingProject, publishSchema, readJson, scaffold, writeJson} from '../lib/project.mjs';
import {chooseArtifact} from '../lib/install-versions.mjs';
import {questions} from '../lib/questions.mjs';
import {detectedBin, resolveTool, selectedBin} from '../lib/tools.mjs';
import {prepareDatabase} from '../lib/prepare-database.mjs';

function dbName(value) {
    if (!/^[a-z][a-z0-9_]{0,62}$/.test(value) || ['postgres', 'template0', 'template1'].includes(value))
        throw new Error('Use a lowercase application database name with letters, digits and underscores.');
    return value;
}

function dbPassword(value) {
    if (!value.trim() || /[\0\r\n]/.test(value) || /^<[^>]+>$/.test(value))
        throw new Error('Enter a nonblank database password on one line.');
    return value;
}

function askPostgresPassword(ui, user = 'postgres') {
    return ui.ask('Password for ' + user + ' (hidden, Enter for trust)', '', {secret: true, allowEmpty: true, check: value => {
        if (/[\0\r\n]/.test(value)) throw new Error('Enter the postgres password on one line.');
        return value;
    }});
}

async function askToolSelections(ui, plan) {
    for (const [tool, label] of [['java', 'JDK 21–26 directory'], ['postgresql', 'PostgreSQL 18+ bin directory']]) {
        const mac = process.platform === 'darwin';
        plan[tool] = await ui.ask(label + (mac ? ' (Homebrew or existing installation)' : ' (or install)'), detectedBin(tool) || (mac ? '' : 'install'), {check: value => selectedBin(tool, value, tool === 'postgresql')});
        if (plan[tool] === 'install') {
            plan.toolArtifacts ??= {};
            plan.toolArtifacts[tool] = await chooseArtifact(ui, tool);
        }
    }
}

async function askDatabaseAccess(ui, plan, {reservedPorts, defaultNewPort, fixedDatabase}) {
    const mode = await ui.ask('Database mode (new = project cluster / server = create a database on running PostgreSQL / existing = attach a prepared database)', 'new', {check: value => {
        if (!['new', 'server', 'existing'].includes(value)) throw new Error('Enter new, server or existing.');
        return value;
    }});
    // The installed application treats a provisioned database as externally managed, also on 2.0.0.
    plan.mode = mode === 'server' ? 'existing' : mode;
    if (mode === 'new') selectedBin('postgresql', plan.postgresql);
    plan.host = plan.mode === 'new' ? '127.0.0.1' : await ui.ask('Local database host', '127.0.0.1', {check: value => {
        if (!['localhost', '127.0.0.1', '::1'].includes(value)) throw new Error('Use a loopback address for local development.');
        return value;
    }});
    plan.port = await ui.ask('PostgreSQL port', String(plan.mode === 'new' ? defaultNewPort : 5432), {check: value => {
        if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535) throw new Error('Enter a TCP port from 1 to 65535.');
        const port = Number(value);
        if (reservedPorts.has(port)) throw new Error('This port is reserved for TypeSer.');
        return port;
    }});
    if (plan.mode === 'new' && !await freePort(plan.port)) throw new Error('The PostgreSQL port is already in use: ' + plan.port);
    if (plan.mode === 'new' && process.getuid?.() === 0) throw new Error('Run as the desktop user. PostgreSQL cannot initialize a cluster as root.');
    if (fixedDatabase) {
        plan.database = fixedDatabase;
        console.log('Database name (from typeser-apps.json): ' + fixedDatabase);
    } else {
        plan.database = await ui.ask('Database name', ['postgres', 'template0', 'template1'].includes(plan.schema) ? 'typeser_app' : plan.schema, {check: dbName});
    }
    if (mode === 'server') {
        plan.provisionId = randomUUID();
        plan.user = 'ts_' + plan.database.slice(0, 32) + '_' + plan.provisionId.slice(0, 8);
        plan.adminUser = await ui.ask('PostgreSQL administrator', process.platform === 'darwin' ? userInfo().username : 'postgres', {check: value => {
            if (/[\0\r\n]/.test(value) || Buffer.byteLength(value) > 63) throw new Error('Enter a PostgreSQL login role.');
            return value;
        }});
        const adminPassword = await askPostgresPassword(ui, plan.adminUser);
        return {password: randomBytes(32).toString('hex'), adminPassword};
    }
    plan.user = await ui.ask('Database user', plan.mode === 'new' ? 'typeser_owner' : 'postgres', {check: value => {
        if (value.includes('\0') || value.length > 63 || value === 'r1_runtime' || value.startsWith('pg_'))
            throw new Error('Enter a PostgreSQL login role.');
        return value;
    }});
    const password = await ui.ask(plan.mode === 'new' ? 'Set the password for the new database user (hidden)' : 'Existing database password (hidden)',
        '', {secret: true, check: dbPassword});
    return {password, adminPassword: undefined};
}

async function newProject(ui, root, archive, options) {
    const slug = path.basename(root).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    const name = slug && slug !== 'typeser' ? slug : 'typeser-app';
    const reserved = new Set(["app", "public", "information_schema", "demo_typeser", "empty_template"]);
    let schema = name.replaceAll('-', '_');
    if (!/^[a-z]/.test(schema) || reserved.has(schema) || schema.startsWith('pg_')) schema = 'ts_' + schema;
    schema = await ui.ask('Configuration name (also the PostgreSQL schema)', schema.slice(0, 63), {check: value => {
        if (!/^[a-z][a-z0-9_]{0,62}$/.test(value) || reserved.has(value) || value.startsWith('pg_'))
            throw new Error('Use a unique lowercase identifier of 1–63 letters, digits and underscores, starting with a letter.');
        return value;
    }});
    const withDemo = options['with-demo'] || (!options['no-demo'] && !options.with && await ui.confirm('the TypeSer demo (demo_typeser)'));
    const plan = {format: 1, name, schema, withDemo, base: await portBase(root, withDemo)};
    if (options.with) plan.configurationPackages = options.with;
    const hostMode = value => {
        if (!['binary', 'source'].includes(value)) throw new Error('Choose binary or source for the Java host.');
        return value;
    };
    plan.javaHost = options['java-host'] ? hostMode(options['java-host']) : archive.typeserHost && process.stdin.isTTY
        ? await ui.ask('Java host (binary = prebuilt / source = compile with Maven Wrapper)', 'binary', {check: hostMode}) : 'binary';
    if (plan.javaHost === 'source' && !archive.typeserHost) throw new Error('Source mode requires a platform release with typeserHost.');
    plan['with-qr'] = withDemo || (options['with-qr'] ?? (process.stdin.isTTY ? await ui.confirm('QR codes in printed documents') : false));
    plan['with-mcp'] = options['with-mcp'] ?? (process.stdin.isTTY ? await ui.yesNo('Add MCP dependencies (@modelcontextprotocol)? (y/N)') : false);
    assertOptionalMcpSupport(archive, withDemo, plan['with-mcp']);
    await askToolSelections(ui, plan);
    const reservedPorts = new Set(assignedOffsets(withDemo).map(offset => plan.base + offset));
    const {password, adminPassword} = await askDatabaseAccess(ui, plan, {reservedPorts, defaultNewPort: plan.base + 40});
    ui.close();
    await scaffold(root, archive, plan, password);
    return adminPassword;
}

async function setupExistingProject(ui, root, project, existingSecrets, {onStep, onLocalCreated}) {
    console.log('Configuring local environment for "' + project.name + '" (database: ' + project.database + ', schemas: ' + project.schemas.join(', ') + ').');
    const lockReserved = new Set([...project.reservedPorts, ...(existingSecrets ? [existingSecrets.port] : [])]);
    const lockPort = await allocateAuxiliaryPort(project.authoringPort + 7, lockReserved);
    const base = project.authoringPort > 32 ? project.authoringPort - 32 : Math.max(1024, lockPort - 39);
    const plan = {
        format: 1,
        attached: true,
        name: project.name,
        schema: project.primarySchema,
        schemas: project.schemas,
        withDemo: project.withDemo,
        base,
        lockPort,
        javaHost: project.javaHost,
        ...(project.withMcp !== undefined ? {'with-mcp': project.withMcp} : {}),
    };
    await askToolSelections(ui, plan);
    const reservedPorts = new Set([...project.reservedPorts, lockPort]);
    let password = null;
    let adminPassword;
    let reuseSecrets = false;
    if (existingSecrets) {
        reuseSecrets = true;
        console.log('Reusing secrets/dev-secrets.json (' + existingSecrets.host + ':' + existingSecrets.port + '/' + existingSecrets.database + ' as ' + existingSecrets.user + ').');
        const mode = await ui.ask('Database mode (existing = attach a prepared database / new = project cluster using secrets/dev-secrets.json)', 'existing', {check: value => {
            if (value === 'server') {
                throw new Error('Database mode "server" provisions a new login and password and cannot reuse an existing secrets/dev-secrets.json. Choose existing or new, or remove secrets/dev-secrets.json first.');
            }
            if (!['existing', 'new'].includes(value)) throw new Error('Enter existing or new.');
            if (value === 'new') {
                if (existingSecrets.host !== '127.0.0.1') {
                    throw new Error('Database mode "new" requires host 127.0.0.1 in secrets/dev-secrets.json (found ' + existingSecrets.host + ').');
                }
                if (reservedPorts.has(existingSecrets.port)) {
                    throw new Error('PostgreSQL port ' + existingSecrets.port + ' in secrets/dev-secrets.json is reserved for TypeSer.');
                }
                selectedBin('postgresql', plan.postgresql);
            }
            return value;
        }});
        if (mode === 'new' && !await freePort(existingSecrets.port))
            throw new Error('The PostgreSQL port in secrets/dev-secrets.json is already in use: ' + existingSecrets.port);
        if (mode === 'new' && process.getuid?.() === 0)
            throw new Error('Run as the desktop user. PostgreSQL cannot initialize a cluster as root.');
        plan.mode = mode;
        plan.host = existingSecrets.host;
        plan.port = existingSecrets.port;
        plan.database = existingSecrets.database;
        plan.user = existingSecrets.user;
    } else {
        const defaultNewPort = await allocateAuxiliaryPort(project.authoringPort + 8, reservedPorts);
        ({password, adminPassword} = await askDatabaseAccess(ui, plan, {
            reservedPorts,
            defaultNewPort,
            fixedDatabase: project.database,
        }));
    }
    ui.close();
    const prepared = prepareExistingProject(root, project, plan, password, {reuseSecrets, onStep, onLocalCreated});
    return {skipped: prepared.skipped, setupPassword: adminPassword, plan};
}

async function finishSetup(root, setupPassword, onStep) {
    const state = path.join(root, '.local/create-typeser.json');
    const plan = readJson(state);
    if (plan.format !== 1 || !existsSync(path.join(root, 'node_modules/typeser/bin/typeser.mjs')))
        throw new Error('This directory is not an initialized TypeSer application.');
    if (plan.ready) return;
    const require = createRequire(path.join(root, 'package.json'));
    // A setup interrupted with the previous initializer already has these helpers in the application.
    const platform = readJson(path.join(root, 'node_modules/typeser/package.json'));
    const runtime = platform.exports?.['./local-runtime'] ? require('typeser/local-runtime') :
        {...require('./scripts/database.mjs'), ...require('./scripts/host.mjs')};
    const schemas = Array.isArray(plan.schemas) && plan.schemas.length
        ? plan.schemas
        : (plan.withDemo ? [plan.schema, 'demo_typeser'] : [plan.schema]);
    const cli = path.join(root, 'node_modules/typeser/bin/typeser.mjs');
    const publicationFlags = schema => plan.attached || (plan.configurationPackages && schema !== plan.schema)
        ? ['--first-publication-only'] : [];
    const shouldPublish = plan.mode === 'new' || plan.provisionId;
    if ((plan.attached || plan.configurationPackages) && shouldPublish) {
        onStep?.('validating first Save to PG');
        for (const schema of schemas) {
            try {
                execFileSync(process.execPath, [cli, 'save-to-pg', 'dev', schema, ...publicationFlags(schema), '--dry-run'],
                    {cwd: root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
            } catch (error) {
                throw new Error('Cannot prepare a source-preserving first Save to PG for ' + schema +
                    '. Modes new and server require a typeser version that supports save-to-pg --first-publication-only.\n' +
                    (error.stderr?.trim() || error.message), {cause: error});
            }
        }
    }
    // The OS releases the setup lock even if an npm process is interrupted.
    const lockPort = plan.lockPort ?? (plan.base + 39);
    const lock = createServer(socket => socket.destroy());
    onStep?.('acquiring local setup lock');
    await new Promise((resolve, reject) => {
        lock.once('error', error => reject(error.code === 'EADDRINUSE'
            ? new Error(plan.attached ? 'The project setup port is busy: ' + lockPort
                : 'The project setup port is busy. Close the other setup and try again.') : error));
        lock.listen(lockPort, '127.0.0.1', resolve);
    });
    let started, host;
    const databaseOwner = {};
    let cancelled = false;
    const cancel = () => { cancelled = true; };
    const checkCancelled = () => {
        if (cancelled) {
            throw new Error(plan.attached
                ? 'Setup interrupted.'
                : 'Setup interrupted. Run the same command to continue.');
        }
    };
    process.once('SIGINT', cancel);
    process.once('SIGTERM', cancel);
    try {
        if (setupPassword && plan.mode === 'existing' && !plan.provisionId) {
            const file = physicalPath(path.join(root, 'secrets/dev-secrets.json'));
            const secret = readJson(file);
            secret.TYPESER_DATABASE_PASSWORD = setupPassword;
            writeJson(file + '.next', secret);
            renameSync(file + '.next', file);
        }
        onStep?.('resolving JDK');
        const javaBin = await resolveTool(root, 'java', plan.java, false, plan.toolArtifacts?.java);
        onStep?.('resolving PostgreSQL');
        const pgBin = await resolveTool(root, 'postgresql', plan.postgresql, plan.mode !== 'new', plan.toolArtifacts?.postgresql);
        plan.javaHome = plan.java === 'install' && process.platform !== 'darwin' ? path.relative(root, path.dirname(javaBin)) : path.dirname(javaBin);
        plan.pgBin = plan.postgresql === 'install' && process.platform !== 'darwin' ? path.relative(root, pgBin) : pgBin;
        checkCancelled();
        onStep?.('preparing database');
        console.log('Checking PostgreSQL at ' + plan.host + ':' + plan.port + '/' + plan.database + '...');
        started = prepareDatabase(root, plan, runtime, setupPassword, databaseOwner);
        if (shouldPublish) {
            onStep?.('starting Java host');
            console.log('Starting the Java host for the first Save to PG...');
            host = await runtime.startHost(root, plan, readJson(path.join(root, 'typeser-apps.json')));
            checkCancelled();
            for (const schema of schemas) {
                if ((host.pgBySchema ? host.pgBySchema[schema] : host.pg) > 0) continue;
                onStep?.('running first Save to PG for ' + schema);
                const outcome = await publishSchema(root, cli, schema, publicationFlags(schema));
                if (outcome.publication_outcome !== 'committed') throw new Error('First Save to PG returned ' + outcome.publication_outcome);
                const synced = outcome.synchronized_dynamic_views > 0
                    ? ' (synchronized ' + outcome.synchronized_dynamic_views + ' Dynamic View form source(s))'
                    : '';
                console.log('First Save to PG committed for ' + schema + '.' + synced);
            }
        }
        onStep?.('saving local setup state');
        plan.ready = true;
        writeJson(state + '.next', plan);
        renameSync(state + '.next', state);
    } finally {
        process.off('SIGINT', cancel);
        process.off('SIGTERM', cancel);
        try { await host?.stop(); } finally { try { if (started) runtime.stopDatabase(root, plan, databaseOwner); } finally { lock.close(); } }
    }
}

async function main() {
    const {values, positionals} = parseArgs({allowPositionals: true, options: {
        help: {type: 'boolean', short: 'h'},
        setup: {type: 'boolean'},
        platform: {type: 'string'},
        'platform-version': {type: 'string'},
        'java-host': {type: 'string'},
        with: {type: 'string', multiple: true},
        'with-demo': {type: 'boolean'},
        'no-demo': {type: 'boolean'},
        'with-qr': {type: 'boolean'},
        'with-mcp': {type: 'boolean'},
    }});
    if (values.help) {
        console.log(
            'npm create typeser [directory] -- [--platform <local-typeser.tgz> | --platform-version <version>] [--java-host binary|source] [--with-demo | --no-demo] [--with=<package> ...] [--with-qr] [--with-mcp]\n' +
            '  Repeat --with=@scope/name@latest to install configuration packages. Add --with-demo for Warehouse too.\n' +
            'npm create typeser [directory] -- --setup\n' +
            '  Configure a cloned TypeSer application (default: current directory). An existing .local directory skips setup with exit code 0.\n' +
            '  Setup preserves project files. npm install may create or update package-lock.json.\n' +
            '  On Windows PowerShell use npm.cmd to preserve arguments after --.'
        );
        return;
    }
    const scaffoldFlags = ['platform', 'platform-version', 'java-host', 'with', 'with-demo', 'no-demo', 'with-qr', 'with-mcp'].filter(flag => values[flag]);
    if (values.setup && scaffoldFlags.length) {
        throw new Error('Cannot combine --setup with project creation flags (' + scaffoldFlags.map(flag => '--' + flag).join(', ') + '). The application package.json and typeser-apps.json define those settings.');
    }
    if ((values['with-demo'] && values['no-demo']) || (values.platform && values['platform-version'])) throw new Error('Choose one source and one demo option.');
    if (positionals.length > 1) throw new Error('Expected one application directory. Use --help for the command.');
    if (values.with) values.with = configurationPackages(values.with);
    const setupMode = Boolean(values.setup);
    let ui;
    let root, setupPassword, attachedPlan;
    let currentStep = 'preparing local setup';
    let createdLocal = false;
    try {
        if (!positionals[0] && !setupMode) ui = questions();
        root = physicalPath(positionals[0] || (setupMode ? '.' : await ui.ask('Application directory', 'my-typeser-app')));
        if (setupMode) {
            if (inspectLocalEntry(root) === 'directory') {
                console.log('Setup skipped because .local already exists.');
                return;
            }
            const project = inspectExistingProject(root, {strict: true});
            const existingSecrets = inspectExistingSecrets(root, project.database);
            if (project.gitignoreWarnings.length) {
                console.warn('Warning: ' + project.gitignoreWarnings.join(' '));
            }
            ui ??= questions();
            const prepared = await setupExistingProject(ui, root, project, existingSecrets, {
                onStep: step => { currentStep = step; },
                onLocalCreated: () => { createdLocal = true; },
            });
            if (prepared.skipped) {
                console.log('Setup skipped because .local already exists.');
                return;
            }
            setupPassword = prepared.setupPassword;
            attachedPlan = prepared.plan;
        } else {
            const state = path.join(root, '.local/create-typeser.json');
            if (existsSync(state)) {
                const plan = readJson(physicalPath(state));
                if (values.with && (JSON.stringify(values.with) !== JSON.stringify(plan.configurationPackages) ||
                    (values['with-demo'] && !plan.withDemo) || (values['no-demo'] && plan.withDemo))) {
                    throw new Error('--with selects configurations for a new project. Manage dependencies and typeser-apps.json yourself in an existing project.');
                }
                if (plan.attached) {
                    if (plan.ready) {
                        console.log('\nApplication ready at ' + root + '\nOpen a terminal there and run npm run dev.');
                        return;
                    }
                    throw new Error('Local setup in ' + root + ' did not finish (.local/create-typeser.json). Inspect .local before continuing; create-typeser does not resume --setup automatically.');
                }
                if (plan.format === 1 && !plan.ready && plan.mode === 'existing') {
                    ui ??= questions();
                    setupPassword = plan.provisionId ? await askPostgresPassword(ui, plan.adminUser) :
                        await ui.ask('Existing database password (hidden)', '', {secret: true, check: dbPassword});
                }
            } else {
                const localInfo = existsSync(root) && statSync(root).isDirectory()
                    ? lstatSync(path.join(root, '.local'), {throwIfNoEntry: false}) : null;
                if (!localInfo && existsSync(root) && statSync(root).isDirectory() && readdirSync(root).length) {
                    const existing = inspectExistingProject(root, {strict: false});
                    if (existing) {
                        const targetArg = positionals[0] || path.relative(process.cwd(), root) || '.';
                        throw new Error(
                            'Found an existing TypeSer application in ' + root + '. ' +
                            'Run "npm create typeser ' + targetArg + ' -- --setup" (on Windows PowerShell use npm.cmd) ' +
                            'to configure local tools and the database. npm install may create or update package-lock.json.'
                        );
                    }
                }
                assertAvailable(root);
                ui ??= questions();
                const archive = values.platform ? inspectArchive(values.platform) :
                    registryPlatform(values['platform-version'] ?? readJson(new URL('../package.json', import.meta.url)).version);
                setupPassword = await newProject(ui, root, archive, values);
            }
        }
    } catch (error) {
        if (setupMode && createdLocal) {
            console.error('Setup failed during ' + currentStep + '. Local files created so far were kept under ' + root + '.');
        }
        throw error;
    } finally { ui?.close(); }
    try {
        await finishSetup(root, setupPassword, step => { currentStep = step; });
    } catch (error) {
        if (setupMode) {
            console.error('Setup failed during ' + currentStep + '. Local files created so far were kept under ' + root + '.');
        } else {
            console.error('After correcting the issue, run npm create typeser again with the same directory: ' + root);
        }
        throw error;
    }
    if (attachedPlan && attachedPlan.mode === 'existing' && !attachedPlan.provisionId) {
        console.log('\nAttached to existing database ' + attachedPlan.database + '. If this schema is not published yet, start npm run dev and run npm run save:pg.');
    }
    console.log('\nApplication ready at ' + root + '\nOpen a terminal there and run npm run dev.');
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
