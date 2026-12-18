#!/usr/bin/env node
import {execFileSync, fork} from 'node:child_process';
import {randomBytes, randomUUID} from 'node:crypto';
import {existsSync, lstatSync, readdirSync, renameSync, statSync} from 'node:fs';
import {createServer} from 'node:net';
import {createRequire} from 'node:module';
import {userInfo} from 'node:os';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {allocateAuxiliaryPort, assertMatchingExistingPlan, attachedProjectPlan, configurationPackages, configurationTemplate, inspectTemplateArchive,
    registryPlatform, registryTemplate, assertAvailable, freePort, inspectArchive, inspectExistingProject, inspectExistingSecrets,
    setupState, physicalPath, platformVersion, prepareExistingProject, publishSchema, readJson, scaffold, writeJson} from '../lib/project.mjs';
import {describeProject, planProject} from '../lib/plan.mjs';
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

async function newProject(ui, root, archive, options, result) {
    const template = options['template-archive']
        ? inspectTemplateArchive(options['template-archive'], archive.version)
        : options.template ? registryTemplate(options.template, archive.version) : null;
    try {
        const prepared = await planProject(root, archive, template, options, ui);
        const {plan, layout} = prepared;
        let password, adminPassword;
        if (!plan.sourcesOnly && !ui) {
            plan.java = detectedBin('java', {preview: options['dry-run']});
            plan.postgresql = detectedBin('postgresql');
        }
        describeProject(result, root, plan, layout);
        if (options['dry-run']) return;
        if (!plan.sourcesOnly) {
            result.step = 'tools';
            if (ui) {
                await askToolSelections(ui, plan);
                const reservedPorts = new Set([plan.base + 32, plan.base + 39]);
                for (const {port, mode} of Object.values(layout.sites)) {
                    reservedPorts.add(port);
                    reservedPorts.add(port + 1);
                    if (mode !== 'dba') reservedPorts.add(port + 2);
                }
                ({password, adminPassword} = await askDatabaseAccess(ui, plan, {reservedPorts, defaultNewPort: plan.base + 40}));
            } else {
                if (!plan.java || !plan.postgresql)
                    throw new Error('Missing ' + [!plan.java && 'JDK 21–26', !plan.postgresql && 'PostgreSQL 18+'].filter(Boolean).join(' and ') +
                        '. Install the missing tools or choose --sources-only.');
                if (process.getuid?.() === 0) throw new Error('Run as the desktop user. PostgreSQL cannot initialize a cluster as root.');
                password = randomBytes(32).toString('hex');
            }
        }
        ui?.close();
        result.step = 'install';
        await scaffold(root, archive, prepared, password);
        for (const item of result.actions.slice(0, 2)) item.state = 'done';
        return adminPassword;
    } finally {
        template?.cleanup?.();
    }
}

async function setupExistingProject(ui, root, project, existingSecrets, {initial, onStep, onLocalCreated}) {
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
        console.log('Reusing secrets/dev-secrets.json.');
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
    const prepared = prepareExistingProject(root, project, plan, password, {initial, reuseSecrets, onStep, onLocalCreated});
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
    const publicationFlags = schema => plan.attached || plan.template || (plan.configurationPackages && schema !== plan.schema)
        ? ['--first-publication-only'] : [];
    const shouldPublish = plan.mode === 'new' || plan.provisionId;
    if ((plan.attached || plan.template || plan.configurationPackages) && shouldPublish) {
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
                checkCancelled();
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

export function parseOptions(args) {
    const {values, positionals} = parseArgs({args, allowPositionals: true, options: {
        'dry-run': {type: 'boolean'}, 'non-interactive': {type: 'boolean'}, json: {type: 'boolean'},
        'db-mode': {type: 'string'}, 'sources-only': {type: 'boolean'}, schema: {type: 'string'},
        help: {type: 'boolean', short: 'h'},
        setup: {type: 'boolean'},
        platform: {type: 'string'},
        'platform-version': {type: 'string'},
        'java-host': {type: 'string'},
        template: {type: 'string'},
        'template-archive': {type: 'string'},
        clean: {type: 'boolean'},
        with: {type: 'string', multiple: true},
        'with-demo': {type: 'boolean'},
        'no-demo': {type: 'boolean'},
        'with-qr': {type: 'boolean'},
        'with-mcp': {type: 'boolean'},
    }});
    const scaffoldFlags = ['platform', 'platform-version', 'java-host', 'template', 'template-archive', 'clean', 'with', 'with-demo', 'no-demo', 'with-qr', 'with-mcp', 'schema', 'db-mode', 'sources-only', 'dry-run'].filter(flag => values[flag] !== undefined);
    if (values.setup && scaffoldFlags.length) {
        throw new Error('Cannot combine --setup with project creation flags (' + scaffoldFlags.map(flag => '--' + flag).join(', ') + '). The application package.json and typeser-apps.json define those settings.');
    }
    for (const [key, value] of Object.entries(values)) if (value === '') throw new Error('Missing value for --' + key);
    if (values['db-mode'] && values['db-mode'] !== 'new') throw new Error('Use --db-mode=new. For server or existing, run the interactive wizard.');
    if (values['java-host'] && !['binary', 'source'].includes(values['java-host'])) throw new Error('Choose binary or source for --java-host.');
    if (values['sources-only'] && values['db-mode']) throw new Error('Cannot combine --sources-only with --db-mode.');
    if ((values['with-demo'] && values['no-demo']) || (values.platform && values['platform-version']) || (values.template && values['template-archive']))
        throw new Error('Choose one source, one template and one demo option.');
    if (values.clean && !values.template && !values['template-archive'])
        throw new Error('--clean requires --template or --template-archive.');
    if (positionals.length > 1) throw new Error('Expected one application directory. Use --help for the command.');
    if (values['platform-version']) platformVersion(values['platform-version']);
    if (values.schema && !/^[a-z][a-z0-9_]{0,62}$/.test(values.schema))
        throw new Error('Use a lowercase --schema identifier of 1–63 letters, digits and underscores, starting with a letter.');
    if (values.template) values.template = configurationTemplate(values.template);
    if (values.with) values.with = configurationPackages(values.with);
    return {values, positionals};
}

function help() {
    return [
        'npm create typeser [directory] -- [--platform <local-typeser.tgz> | --platform-version <version>] [--java-host binary|source]',
        '  [--schema=<name>] [--template=<package> | --template-archive <config.tgz>] [--clean] [--with-demo | --no-demo] [--with=<package> ...] [--with-qr] [--with-mcp]',
        '  [--dry-run] [--non-interactive] [--json] [--db-mode=new | --sources-only]',
        '  --template copies an editable configuration. Use --clean only with a declared clean initializer.',
        '  Repeat --with for read-only configurations. Add --with-demo for Warehouse.',
        '  --dry-run previews versions, sites and provisional ports without installing or writing a project.',
        '  --json implies --non-interactive. A new automated setup requires a directory and --db-mode=new or --sources-only.',
        '  --sources-only installs npm dependencies and prepares editable files without JDK, PostgreSQL or local setup state.',
        'npm create typeser [directory] -- --setup',
        '  Choose tools and database access interactively before npm run dev. You may run npm run build first.',
        '  Setup accepts a missing .local or only a verified build manifest. Other directories are preserved and skipped.',
        '  With --json or --non-interactive only a completed plan skips with exit code 0. Otherwise inspect the error (exit 1).',
        '  Setup preserves project files. npm install may create or update package-lock.json.',
        '  On Windows PowerShell use npm.cmd to preserve arguments after --.',
    ].join('\n');
}

function skipSetup(result) {
    result.status = 'skipped';
    console.log('Setup skipped because .local already exists.');
}

function automaticSetup(state, result) {
    if (state.kind === 'ready') {
        result.status = 'skipped';
        result.reason = 'A completed local setup plan already exists. Server availability was not checked.';
        console.log(result.reason);
        return;
    }
    const inspect = 'Inspect .local and confirm the previous operation has finished before making changes.';
    const [kind, reason, fix] = state.kind === 'busy'
        ? ['SETUP_BUSY', 'A local setup or build is in progress or was interrupted.', inspect]
        : state.kind === 'protected'
            ? ['SETUP_PROTECTED', 'The existing .local directory has unknown contents or an incomplete setup plan.', inspect]
            : ['SETUP_REQUIRED', 'Local setup requires interactive selection of tools and database access.',
                'From the application root run npm create typeser . -- --setup (PowerShell: npm.cmd create typeser . -- --setup).'];
    throw Object.assign(new Error(reason), {kind, fix});
}

async function main(args, result) {
    const {values, positionals} = parseOptions(args);
    if (values.help) {
        result.help = help();
        result.status = 'help';
        console.log(result.help);
        return;
    }
    const automatic = values.json || values['non-interactive'] || values['dry-run'] || values['db-mode'] ||
        (values['sources-only'] && !process.stdin.isTTY);
    const setupMode = Boolean(values.setup);
    if (automatic && !setupMode && !positionals[0]) throw new Error('Specify the application directory for --non-interactive.');
    result.step = 'project';
    let ui;
    let root, setupPassword, attachedPlan;
    let currentStep = 'preparing local setup';
    let createdLocal = false;
    try {
        if (!positionals[0] && !setupMode) ui = questions();
        root = physicalPath(positionals[0] || (setupMode ? '.' : await ui.ask('Application directory', 'my-typeser-app')));
        result.project = {directory: root};
        if (setupMode) {
            const initial = setupState(root, {automatic});
            if (automatic) return automaticSetup(initial, result);
            if (!['absent', 'build'].includes(initial.kind)) return skipSetup(result);
            const project = inspectExistingProject(root, {strict: true});
            const existingSecrets = inspectExistingSecrets(root, project.database);
            if (project.gitignoreWarnings.length) {
                console.warn('Warning: ' + project.gitignoreWarnings.join(' '));
            }
            ui ??= questions();
            const prepared = await setupExistingProject(ui, root, project, existingSecrets, {
                initial,
                onStep: step => { currentStep = step; },
                onLocalCreated: () => { createdLocal = true; },
            });
            if (prepared.skipped) return skipSetup(result);
            setupPassword = prepared.setupPassword;
            attachedPlan = prepared.plan;
        } else {
            const state = path.join(root, '.local/create-typeser.json');
            if (existsSync(state)) {
                const plan = attachedProjectPlan(root, readJson(physicalPath(state)));
                result.step = 'resume';
                assertMatchingExistingPlan(plan, values, root);
                if (values.json || values['dry-run']) {
                    describeProject(result, root, plan);
                    for (const item of result.actions.slice(0, 2)) item.state = 'done';
                }
                if (values['dry-run']) return showPlan(result);
                if (automatic && !plan.ready && (plan.java === 'install' || plan.postgresql === 'install'))
                    throw new Error('The saved setup requires tool downloads. Continue interactively with the same directory.');
                if (plan.attached) {
                    if (plan.ready) {
                        result.status = 'ready';
                        console.log('\nApplication ready at ' + root + '\nOpen a terminal there and run npm run dev.');
                        return;
                    }
                    throw new Error('Local setup in ' + root + ' did not finish (.local/create-typeser.json). Inspect .local before continuing; create-typeser does not resume --setup automatically.');
                }
                if (plan.format === 1 && !plan.ready && plan.mode === 'existing') {
                    if (automatic) throw new Error('The saved database mode needs a password. Continue interactively with the same directory.');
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
                if (automatic && !values['dry-run'] && !values['sources-only'] && !values['db-mode'])
                    throw new Error('Specify --db-mode=new for a new project cluster or use --sources-only.');
                if (!automatic) ui ??= questions();
                result.step = 'resolve';
                const archive = values.platform ? inspectArchive(values.platform) :
                    registryPlatform(values['platform-version'] ?? readJson(new URL('../package.json', import.meta.url)).version);
                setupPassword = await newProject(ui, root, archive, values, result);
                if (values['dry-run']) return showPlan(result);
                if (values['sources-only']) {
                    result.status = 'sources-ready';
                    console.log('Sources ready at ' + root + '\nRun ' + result.next + ' there to configure the local environment.');
                    return;
                }
            }
        }
    } catch (error) {
        if (setupMode && createdLocal) {
            console.error('Setup failed during ' + currentStep + '. Local files created so far were kept under ' + root + '.');
        }
        throw error;
    } finally { ui?.close(); }
    try {
        result.step = 'setup';
        await finishSetup(root, setupPassword, step => {
            currentStep = step;
            if (step === 'preparing database') result.step = 'database';
            if (step === 'starting Java host') {
                result.step = 'publish';
                const database = result.actions.find(item => item.action === 'database');
                if (database) database.state = 'done';
            }
        });
        result.status = 'ready';
        for (const item of result.actions) if (item.state === 'planned') item.state = 'done';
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

function showPlan(result) {
    result.status = 'planned';
    result.next = 'Review the plan and run again without --dry-run' + (result.database.mode === 'choose' ? ' after choosing the database mode.' : '.');
    delete result.step;
    console.log(JSON.stringify(result, null, 2));
}

function failure(step, error) {
    const hints = {
        arguments: 'Check --help for supported arguments.',
        project: 'Use an empty directory for creation or --setup for an existing application.',
        resolve: 'Check package versions, schema names and registry access.',
        resume: 'Omit changed options to resume, or choose a new directory.',
        tools: 'Install the required tools or use --sources-only.',
        install: 'Check the package sources, dependencies and available ports.',
        setup: 'Check the installed platform and local tools before resuming.',
        database: 'Check the project cluster and its port before resuming.',
        publish: 'Check the first publication outcome before resuming.',
    };
    let reason = error.message.split('\n')[0];
    if (error instanceof SyntaxError || error.cmd || error.stderr || reason.startsWith('Command failed') ||
        /(?:password|token)\s*[:=]|:\/\/\S+@/i.test(reason))
        reason = 'Could not complete ' + step + '.';
    if (error.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION') reason = 'Unknown option ' + (reason.match(/--?[a-z0-9-]+/i)?.[0] ?? '');
    return {code: 'CREATE_' + step.toUpperCase(), step, reason, fix: error.fix ?? hints[step], kind: error.kind};
}

// Isolate inherited stdout (npm, initdb, Java and older platform launchers) from the single JSON reply.
// Only the public projection travels over IPC. No prompts, transcripts or raw process errors are forwarded.
async function run(args) {
    const json = args.includes('--json');
    if (json && !process.send) {
        const worker = fork(new URL(import.meta.url), args, {execArgv: [], windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc']});
        let reply;
        worker.on('message', message => { reply = message; });
        worker.once('close', code => {
            if (!reply) reply = {format: 1, status: 'failed', error: failure('setup', new Error('Initializer stopped before reporting a result.'))};
            console.log(JSON.stringify(reply));
            process.exitCode = code === 0 && reply.status !== 'failed' ? 0 : 1;
        });
        return;
    }
    const result = {format: 1, actions: [], step: 'arguments'};
    try {
        await main(args, result);
    } catch (error) {
        result.status = 'failed';
        result.error = failure(result.step, error);
        const action = result.actions.find(item => item.action === result.step);
        if (action) action.state = 'failed';
        if (!json) console.error(error.fix ? error.message + ' ' + error.fix : error.message);
        process.exitCode = 1;
    }
    delete result.step;
    if (json) process.send(result);
}

if (import.meta.main) await run(process.argv.slice(2));
