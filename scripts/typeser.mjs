// Manage registered applications and run development tools from the platform checkout.
import {spawn, spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import * as path from 'node:path';
import {fileURLToPath} from 'node:url';
import {AppCatalog} from '../src/tooling/app-catalog.ts';
import {runCheckModel} from '../src/tooling/check-model.mjs';
import {readLocalDevSettingsSnapshot} from '../src/tooling/local-settings.ts';
import {LauncherPaths} from '../src/tooling/launcher-paths.ts';
import {configurationPublicationTargets} from '../src/tooling/app-publication-targets.ts';
import {assertPublishSourcesCommitted} from '../src/tooling/publish-git-guard.ts';
import {managedCommand, selectedBuildCommand, safeFailure} from '../src/tooling/quick-start.ts';

function toolCommand(name, args, root) {
    const tools = {
        'tsc-check': [[process.execPath, ['src/tooling/check-asset-imports.mjs']], [process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit']]],
        'complete-metadata-source': [[process.execPath, ['src/tooling/complete-metadata-source.mjs', ...args]]],
        'check-public-deployment': [[process.execPath, ['src/tooling/check-public-deployment.cjs', ...args]]],
        'run-parallel': [[process.execPath, ['src/tooling/run-parallel.mjs', ...args]]],
        'audit': [developmentCommand('npm', ['audit', ...args])],
    };
    if (Object.hasOwn(tools, name)) return tools[name].map(([command, argv]) => ({command, args: argv, cwd: root}));
    if (/^check-[a-z0-9-]+$/.test(name)) {
        const suites = ['launcher', 'authoring', 'runtime', 'runtime/forms', 'runtime/auth', 'runtime/query', 'postgres', 'demo'];
        const files = suites.flatMap(suite => ['mjs', 'cjs', 'ts'].map(extension =>
            path.join(root, 'src', 'test', suite, `${name}.${extension}`))).filter(existsSync);
        if (files.length === 1) return [{command: process.execPath, args: [files[0], ...args], cwd: root}];
        if (files.length > 1) throw new Error(`Ambiguous check ${name}`);
    }
    throw new Error(`Unknown tool ${name}`);
}

function developmentCommand(name, args) {
    if (process.platform !== 'win32') return [name, args];
    // The shell is used only for this fixed package-manager command, never application settings.
    if (args.some(arg => !/^[a-zA-Z0-9_.:/=-]+$/.test(arg))) throw new Error('Invalid package-manager argument');
    return ['cmd.exe', ['/d', '/s', '/c', `${name} ${args.join(' ')}`]];
}

export async function run(jobs, parallel = false, restart = false, restartDelayMs = 3000) {
    const children = new Set();
    const pendingRetries = new Set();
    let stopped = false;
    function stop() {
        stopped = true;
        for (const cancel of pendingRetries) cancel();
        for (const child of children) {
            if (!child.pid) continue;
            if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {stdio: 'ignore', windowsHide: true});
            else child.kill('SIGTERM');
        }
    }
    const interrupt = () => {process.exitCode = 130; stop();};
    process.on('SIGINT', interrupt);
    process.on('SIGTERM', interrupt);
    async function start(job) {
        while (!stopped) {
            try {
                await new Promise((resolve, reject) => {
                    const child = spawn(job.command, job.args, {cwd: job.cwd, env: job.env ?? process.env, stdio: 'inherit', windowsHide: true});
                    children.add(child);
                    child.once('error', error => {children.delete(child); reject(error);});
                    child.once('close', (code, signal) => {
                        children.delete(child);
                        if (code === 0 || stopped) resolve();
                        else reject(new Error(`Exited with ${signal ?? code}`));
                    });
                });
            } catch (error) {
                if (stopped) return;
                if (!restart) {stop(); throw error;}
                console.error(`[${job.label ?? job.args[0]}] ${error.message}`);
            }
            if (!restart || stopped) return;
            console.error(`[${job.label ?? job.args[0]}] Process stopped; retrying in ${restartDelayMs / 1000}s. Other applications keep running.`);
            await new Promise(resolve => {
                const cancel = () => {clearTimeout(timer); pendingRetries.delete(cancel); resolve();};
                const timer = setTimeout(cancel, restartDelayMs);
                pendingRetries.add(cancel);
            });
        }
    }
    try {
        if (parallel) await Promise.all(jobs.map(start));
        else for (const job of jobs) await start(job);
    } finally {
        process.off('SIGINT', interrupt);
        process.off('SIGTERM', interrupt);
    }
}

async function main() {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const args = process.argv.slice(2);
    if (args[0] === 'check-model' || (args[0]?.startsWith('-') && args.includes('check-model'))) {
        runCheckModel(root, args);
        return;
    }
    const dryRun = args.includes('--dry-run');
    if (dryRun) args.splice(args.indexOf('--dry-run'), 1);
    const configurationSaves = ['save-to-ts', 'save-sites', 'save-to-pg'];
    let solution;
    if (args.includes('--solution')) {
        if (args[0] !== '--solution' || !/^[a-z0-9][a-z0-9_-]*$/.test(args[1] ?? '')
            || args.lastIndexOf('--solution') !== 0 || !['check','inspect','start','build','publish','java-refresh', ...configurationSaves].includes(args[2])) {
            throw new Error('Use --solution <name> before an application or configuration command');
        }
        solution = args[1];
        args.splice(0, 2);
    }
    const [action, environment, ...selection] = args;
    if (configurationSaves.includes(action)) {
        if (!environment || selection.length !== 1 || selection[0].startsWith('-'))
            throw new Error(`Use ${action} <environment> <registered schema> [--dry-run]`);
        await run([{command: process.execPath, cwd: root, args: ['src/tooling/configuration-authoring.mjs',
            action, environment, selection[0], ...(solution ? ['--solution', solution] : []), ...(dryRun ? ['--dry-run'] : [])]}]);
        return;
    }
    if (action === 'selected-build') {
        if (dryRun || args.length !== 1) throw new Error('selected_build_usage');
        process.stdin.setEncoding('utf8');
        let text = '';
        for await (const chunk of process.stdin) {text += chunk; if (text.length > 16384) throw new Error('selected_envelope_invalid');}
        let input;
        try {input = JSON.parse(text);} catch {throw new Error('selected_envelope_invalid');}
        try {console.log(JSON.stringify(await selectedBuildCommand(root,input)));}
        catch (error) {console.log(JSON.stringify({phase:'failed',code:safeFailure(error),root,quickStartReady:false}));process.exitCode=1;}
        return;
    }
    if (action === 'managed') {
        if (dryRun || selection.length || !['start','status','stop','build'].includes(environment)) throw new Error('Use scripts/toolchains/checkout.ps1 start|status|stop|build');
        let text = '';
        for await (const chunk of process.stdin) {
            text += chunk;
            if (text.length > 1024) throw new Error('managed_input_invalid');
        }
        let input;
        try { input = JSON.parse(text); } catch { throw new Error('managed_input_invalid'); }
        if (!['capability','capability,preparedTarget'].includes(Object.keys(input).sort().join(',')) || !/^[a-f0-9]{64}$/.test(input.capability)
            || input.preparedTarget !== undefined && typeof input.preparedTarget !== 'boolean') throw new Error('managed_input_invalid');
        try {
            const result = await managedCommand(root, environment, input.capability, input.preparedTarget === true,
                value=>process.stderr.write('TYPESER_PROGRESS '+JSON.stringify(value)+'\n'));
            console.log(JSON.stringify(result));
            if (['blocked','prepared_attention','start_outcome_unknown','failed','incomplete','stop_incomplete'].includes(result?.phase)
                || environment==='start' && ['stopping','stopped'].includes(result?.phase) || result?.ok === false) process.exitCode = 2;
        } catch (error) {
            console.log(JSON.stringify({phase:'failed', code:safeFailure(error), root, quickStartReady:false}));
            process.exitCode = 1;
        }
        return;
    }
    if (!action || (action === '--help' && args.length === 1)) {
        console.log('typeser [--solution <name>] check | inspect | start | build | publish');
        console.log('typeser [--solution <name>] check-model <environment> <registered schema> [--json]');
        console.log('typeser [--solution <name>] save-to-ts|save-sites|save-to-pg <environment> <registered schema> [--dry-run]');
        console.log('typeser inspect <env> [app] | start <env> --all | start|build|publish <env> <app|--group name> | publish <env> --configuration <schema> | java-refresh <env> | recreate <env> <schema> | tool <name>');
        return;
    }
    if (action === 'tool') {
        const jobs = toolCommand(environment, selection, root);
        if (dryRun) console.log(JSON.stringify(jobs, null, 2)); else await run(jobs);
        return;
    }
    if (!['check', 'inspect', 'start', 'build', 'publish', 'java-refresh', 'delete-schema', 'recreate'].includes(action)) {
        throw new Error(`Unknown checkout command "${action}". Run node scripts/typeser.mjs to list commands.`);
    }
    const paths = new LauncherPaths(root);
    const catalog = new AppCatalog(paths);
    const explicit = process.env.TYPESER_APPS_FILE;
    const sources = solution ? [catalog.solution(solution)] : explicit ? [catalog.sourceFor(explicit)] : catalog.sources;
    if (action === 'check') {
        for (const {file, registry} of sources) {
            for (const [key, app] of Object.entries(registry.applications)) {
                if (!existsSync(paths.file(app.sourcePath + '/index.html'))) throw new Error(`${key}: missing source index.html`);
            }
            console.log(`Registry OK: ${file}, ${Object.keys(registry.schemas).join(', ')}, ${Object.keys(registry.applications).length} applications.`);
        }
        return;
    }
    if (!sources.some(({registry}) => registry.environments[environment])) throw new Error(`Unknown environment ${environment}`);
    const startAll = action === 'start' && selection.length === 1 && selection[0] === '--all';
    const eligibleForAll = app => app.targets[environment] && app.actions.includes('start');
    const groupAction = action === 'inspect' ? 'start' : action === 'build' ? 'publish' : action;
    const inGroup = app => app.targets[environment] && app.groups.includes(selection[1]) && app.actions.includes(groupAction);
    const matches = sources.filter(({registry}) => {
        if (!registry.environments[environment]) return false;
        if (startAll) return Object.values(registry.applications).some(eligibleForAll);
        if (selection[0] === '--group') return Object.values(registry.applications).some(inGroup);
        if (selection[0] === '--configuration') return registry.schemas[selection[1]]?.targets[environment];
        if (['delete-schema','recreate'].includes(action)) return registry.schemas[selection[0]]?.targets[environment];
        return !selection.length || registry.applications[selection[0]]?.targets[environment];
    });
    if (!matches.length) throw new Error('No registered application or configuration matches this selection');
    const [{file: selectedFile, registry}] = matches;
    const file = path.resolve(root, selectedFile);
    if (['java-refresh', 'delete-schema', 'recreate'].includes(action)) {
        if (action !== 'java-refresh' && (selection.length !== 1 || !registry.schemas[selection[0]]?.targets[environment])) throw new Error('Name one registered configuration schema');
        if (action !== 'java-refresh' && environment === 'prod') throw new Error('Production reset is not supported');
        const actions = action === 'recreate' ? ['delete-schema', 'java-refresh'] : [action];
        const jobs = actions.map(operation => ({command: process.execPath, args: ['src/tooling/java-refresh.mjs', operation, environment, ...selection], cwd: root,
            env: {...process.env, TYPESER_APPS_FILE: file}}));
        if (dryRun) console.log(JSON.stringify(jobs.map(({env, ...job}) => job), null, 2)); else await run(jobs);
        return;
    }
    const applications = matches.flatMap(source => {
        const {registry, file: registryFile} = source;
        let keys;
        if (startAll) {
            keys = Object.keys(registry.applications).filter(key => eligibleForAll(registry.applications[key]));
        } else if (action === 'publish' && selection[0] === '--configuration' && selection.length === 2) {
            keys = configurationPublicationTargets(registry, environment, selection[1]);
        } else if (selection[0] === '--group' && selection.length === 2) {
            keys = Object.keys(registry.applications).filter(key => inGroup(registry.applications[key]));
        } else if (action === 'inspect' && selection.length === 0) keys = Object.keys(registry.applications).filter(key => registry.applications[key].targets[environment]);
        else if (selection.length === 1) keys = selection;
        else throw new Error('Name one application, --group <name>, or publish --configuration <schema>');
        if (!keys.length) throw new Error('No applications match this group/environment/action');
        return keys.map(key => ({...catalog.resolve(source, environment, key), registryFile: path.resolve(root, registryFile)}));
    });
    for (const resolved of applications) if (action !== 'inspect' && !resolved.app.actions.includes(action === 'build' ? 'publish' : action)) throw new Error(`${resolved.key} does not support ${action}`);
    const plan = applications.map(resolved => ({application: resolved.key, name: resolved.app.name, environment, database: resolved.env.database,
        ...(startAll ? {registry: path.relative(root, resolved.registryFile).split(path.sep).join('/')} : {}),
        schema: resolved.app.schema, siteId: resolved.app.siteId, requestMode: resolved.app.requestMode, profiles: resolved.target.profiles,
        sourcePath: resolved.app.sourcePath, publicDir: resolved.app.assets.publicDir, authoring: resolved.app.authoring,
        entryPointId: resolved.target.entryPointId, deployOrigin: resolved.deployOrigin,
        proxyOrigin: resolved.proxyOrigin, bundleOrigin: resolved.bundleOrigin, origin: resolved.target.origin, assetsOrigin: resolved.assetsOrigin,
        prepare: resolved.app.prepare, action}));
    if (action === 'inspect' || dryRun) {console.log(JSON.stringify(plan, null, 2)); return;}
    if (startAll && environment === 'dev') {
        readLocalDevSettingsSnapshot(root);
    }
    if (action === 'publish' && applications.some(resolved => resolved.app.requestMode === 'auth')) {
        await run(toolCommand('tsc-check', [], root));
    }
    if (applications.some(resolved => resolved.app.prepare.length)) throw new Error('No preparation actions are registered for this TypeSer transfer');
    if (action === 'publish') assertPublishSourcesCommitted(root, matches.length === 1 ? registry : catalog.combined.registry,
        applications.map(resolved => resolved.app.schema));
    const jobs = applications.map(resolved => {
        const env = {...process.env, TYPESER_PUBLISH: action === 'publish' ? '1' : '0', TYPESER_APPS_FILE: resolved.registryFile, TYPESER_ENVIRONMENT: environment, TYPESER_APPLICATION: resolved.key};
        return {command: process.execPath, args: [path.join(root, 'node_modules/vite/bin/vite.js'), ...(['build', 'publish'].includes(action) ? ['build'] : []), '--config', path.join(root, 'vite.config.ts')],
            cwd: path.join(root, resolved.app.sourcePath), env, label: resolved.key};
    });
    await run(jobs, action === 'start', startAll || action === 'start' && selection[0] === '--group');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch(error => {console.error(error.message); process.exitCode = 1;});
}
