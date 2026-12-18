import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
import {gunzipSync, gzipSync} from 'node:zlib';
import {candidateSet, compareCopy, serveCandidates} from './candidate-packages.mjs';
import {withDev} from './create-dev-session.mjs';
import {archiveHash, assertValidGeneratedRegistry, inspectArchive, physicalPath, projectSites, readJson, writeJson} from '../../../packages/create-typeser/lib/project.mjs';

async function command(cwd, args, {env, input = '', expected = 0, program = process.execPath, control} = {}) {
    const child = spawn(program, args, {cwd, windowsHide: true, timeout: 600000, stdio: 'pipe', env: {...process.env, ...env}});
    let out = '', err = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { out += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { err += chunk; });
    // Fast commands such as git check-ignore can exit before a zero-byte write.
    if (input.length) child.stdin.end(input);
    else child.stdin.end();
    const [status] = await once(child, 'close');
    if (control) assert.ok(!(out + err).includes(control), 'Leaked private test input');
    if (status !== expected) {
        const summary = out.trim().startsWith('{') ? out.slice(-650) : '';
        throw new Error(path.basename(cwd) + ' ' + args.slice(1, 4).join(' ') + ' exited ' + status + ' ' +
            (summary + err.slice(-900)).replace(/[^\s]*(?:password|token|:\/\/[^\s]+@)[^\n]*/ig, '[redacted]'));
    }
    return {out, err};
}

async function checkDatabase(app, registry, own, schema, npm, kind, options, isFixture) {
    const state = readJson(path.join(app, '.local/create-typeser.json'));
    assert.equal(state.ready, true);
    assert.equal(state.mode, 'new');
    assert.equal(state.host, '127.0.0.1');
    assert.equal(state.schema, schema);
    const published = {};
    await withDev(app, npm, async () => {
        const health = await (await fetch('http://localhost:' + registry.environments.dev.authoringPort + '/api/health-status')).json();
        for (const [key, site] of Object.entries(registry.applications)) {
            const port = site.targets.dev.entryPointId;
            assert.ok(Number(health.apps[port].pg) > 0, key);
            if (site.requestMode === 'dba') published[site.schema] = Number(health.apps[port].pg);
        }
        const site = registry.applications[own.primaryApplication ?? schema + '.app'];
        const origin = 'http://localhost:' + (site.targets.dev.entryPointId + 1);
        const response = await fetch(origin + '/');
        assert.equal(response.status, 200);
        assert.match(await response.text(), /main\.tsx/);
        const auth = await fetch(origin + '/api/auth/init', {method: 'POST', headers: {Origin: origin, 'Content-Type': 'application/json'},
            body: JSON.stringify({devUser: '1'})});
        assert.equal((await auth.json()).ok, 1, 'First DBA1 sign-in');
        if (!['sample', 'clean', 'resume'].includes(kind) || !isFixture && !(kind === 'clean' && options['clean-check'])) return;
        // Credentials belong only to this newly created, disposable consumer.
        const password = readJson(path.join(app, 'secrets/dev-secrets.json')).TYPESER_DATABASE_PASSWORD;
        const sql = async input => (await command(app, ['-X', '-qwAt', '-v', 'ON_ERROR_STOP=1', '-h', state.host, '-p', String(state.port),
            '-U', state.user, '-d', state.database], {program: path.resolve(app, state.pgBin, process.platform === 'win32' ? 'psql.exe' : 'psql'),
            input, control: password, env: {PGPASSWORD: password, PGHOSTADDR: state.host, PGSERVICE: undefined, PGOPTIONS: undefined}})).out.trim();
        assert.equal(realpathSync(await sql('SHOW data_directory;')), realpathSync(path.join(app, '.local/pgdata')));
        assert.match(schema, /^[a-z][a-z_0-9]*$/);
        const prefix = 'SET search_path TO "' + schema + '", pg_temp; SET typeser.environment = \'dev\';\n';
        assert.equal(await sql(prefix + "SELECT count(*) FROM a_auth_user WHERE email='1@localhost' AND dba;"), '1');
        if (isFixture) {
            assert.equal(await sql(prefix + "SELECT count(*) FROM app_user WHERE description$ = 'Sample user';"), kind === 'clean' ? '0' : '1');
            if (kind === 'clean') assert.equal(await sql(prefix +
                "INSERT INTO app_user(ref$,description$,version$) VALUES (a_uuid_v7('0001')::app_user$_ref,'Own entry',0) RETURNING description$;"), 'Own entry');
        } else {
            assert.equal(await sql(prefix + readFileSync(physicalPath(options['clean-check']), 'utf8')), 'PASS');
        }
    });
    return published;
}

function projectSnapshot(app) {
    const files = {};
    function visit(relative) {
        for (const item of readdirSync(path.join(app, relative), {withFileTypes: true})) {
            const name = path.posix.join(relative, item.name);
            if (['node_modules', '.local', 'secrets'].includes(name)) continue;
            if (item.isDirectory()) visit(name);
            else files[name] = archiveHash(path.join(app, name));
        }
    }
    visit('');
    const manifest = '.local/typeser-dist-files.json';
    if (existsSync(path.join(app, manifest))) files[manifest] = archiveHash(path.join(app, manifest));
    return files;
}

async function checkInstalledModel(app, schema) {
    const cli = path.join(app, 'node_modules/typeser/bin/typeser.mjs');
    const args = ['check-model', 'dev', schema];
    const file = path.join(app, 'solutions', schema, 'md.tsx');
    const original = readFileSync(file, 'utf8');
    assert.match(original, /code\$: 102/);
    const probe = 'import {writeFileSync} from "node:fs";\nwriteFileSync("executed", "unexpected");\n';
    const verify = async (status, expected) => {
        const before = projectSnapshot(app);
        const run = async json => {
            const invoke = async () => {
                const reply = await command(app, [cli, ...args, ...(json ? ['--json'] : [])], {expected});
                assert.equal(reply.err, '');
                return reply.out;
            };
            const out = await invoke();
            assert.equal(await invoke(), out);
            return out;
        };
        const result = JSON.parse(await run(true));
        assert.equal(result.format, 1);
        assert.equal(result.status, status);
        assert.ok((await run(false)).includes(status));
        assert.deepEqual(projectSnapshot(app), before);
        for (const name of ['executed', '.local', 'dist', 'secrets']) assert.ok(!existsSync(path.join(app, name)));
        return result;
    };
    await verify('ok', 0);
    const checkDamage = async (changed, typescriptExit, check) => {
        assert.notEqual(changed, original);
        try {
            writeFileSync(file, changed);
            const issue = (await verify('invalid', 1)).diagnostics[0];
            assert.equal(issue.file, 'solutions/' + schema + '/md.tsx');
            assert.ok(issue.message && issue.next);
            check(issue);
            const types = await command(app, [process.env.npm_execpath, 'run', 'typecheck'], {expected: typescriptExit});
            if (typescriptExit) assert.match(types.out + types.err, /TS2307.*order\.fields/);
        } finally {
            writeFileSync(file, original);
        }
        await verify('ok', 0);
    };
    await checkDamage(original.replace('spec_$:', 'spce_$:'), 0, issue => {
        assert.equal(issue.code, 'INVALID_DECLARATION');
        assert.equal(issue.entity, 'configuration');
        assert.equal(issue.line, original.split(/\r?\n/).findIndex(line => line.includes('class configuration ')) + 1);
        assert.match(issue.message, /static spec_\$/);
    });
    const missing = original + '\nimport {Order} from "./order.fields";';
    // The template's TypeScript 7.1.2 exits with 2 for TS2307 under --noEmit.
    await checkDamage(missing, 2, issue => {
        assert.equal(issue.code, 'MISSING_SOURCE');
        assert.equal(issue.line, missing.split('\n').length);
        assert.equal(issue.target, 'solutions/' + schema + '/order.fields');
    });
    try {
        writeFileSync(file, original.replace('code$: 102', 'code$: 101') + probe);
        const conflict = (await verify('invalid', 1)).diagnostics[0];
        assert.equal(conflict.code, 'DUPLICATE_CODE');
        assert.equal(conflict.entity, 'app_site');
        assert.equal(conflict.related.entity, 'configuration');
        assert.equal(conflict.value, 101);
        assert.equal(JSON.parse((await command(app, [cli, 'save-to-pg', 'dev', schema, '--dry-run'])).out).schema, schema);
        writeFileSync(file, original.replace('code$: 102', 'code$: 0') + probe);
        assert.equal((await verify('needs_completion', 1)).diagnostics[0].code, 'DRAFT_CODE');
        writeFileSync(file, original + 'import "./missing";\n');
        assert.equal((await verify('invalid', 1)).diagnostics[0].code, 'MISSING_SOURCE');
    } finally {
        writeFileSync(file, original);
    }
    await verify('ok', 0);
}

async function matrix(work, set, options, report, save) {
    const {config, second, example, external, platformFile, initializer, platformPkg, host, previous} = set;
    const npm = process.env.npm_execpath;
    const client = path.join(work, 'client');
    mkdirSync(client);
    writeJson(path.join(client, 'package.json'), {name: 'isolated-client', private: true});
    await command(client, [npm, 'install', '--ignore-scripts', '--no-audit', '--no-fund', initializer.file]);
    const bin = path.join(client, 'node_modules/create-typeser/bin/create-typeser.mjs');
    assert.equal(realpathSync(bin), bin);
    assert.equal(readJson(path.join(client, 'package-lock.json')).packages['node_modules/create-typeser'].integrity, initializer.integrity);
    const registry = await serveCandidates(work, [...new Set([config, second, example])]);
    const env = {npm_config_userconfig: registry.config, npm_config_yes: 'false', npm_config_fetch_retries: '0',
        npm_config_prefer_offline: 'true', npm_execpath: npm};
    const create = (app, args, opts) => command(client, [npm, '--silent', 'create', 'typeser', path.relative(client, app), '--', ...args], {env, ...opts});
    const control = randomBytes(24).toString('hex');
    const json = async (app, args, expected = 0) => {
        // On Windows the host tools are in separate PATH entries. Leave only Node, tar and the system shell.
        const nodeOnly = args.includes('--sources-only') && process.platform === 'win32'
            ? {Path: [path.dirname(process.execPath), path.join(process.env.SystemRoot, 'System32')].join(path.delimiter),
                JAVA_HOME: undefined, ProgramFiles: undefined} : {};
        const {out} = await create(app, [...args, '--json'], {expected, control, env: {...env, ...nodeOnly}});
        const result = JSON.parse(out);
        assert.equal(result.format, 1);
        return result;
    };
    const database = options.database;
    async function checkSourcePaths() {
        const flags = ['--platform', platformFile, '--no-demo', '--sources-only'];
        const rejected = path.join(work, 'invalid-schema');
        for (const extra of [[], ['--dry-run']]) {
            const result = await json(rejected, [...flags, '--schema=node_modules', ...extra], 1);
            assert.match(result.error.reason, /node_modules.*--schema=node_modules_app/);
            assert.ok(!existsSync(rejected));
        }
        report.sourcePaths = [];
        for (const [folder, schema, extra] of [['node-modules', 'node_modules_app', []], ['dist', 'dist', []],
            ['target-project', 'target', ['--schema=target']]]) {
            const app = path.join(work, folder);
            const preview = await json(app, [...flags, ...extra, '--dry-run']);
            assert.equal(preview.project.schema, schema);
            assert.ok(!existsSync(app));
            const result = await json(app, [...flags, ...extra]);
            assert.equal(result.status, 'sources-ready');
            assert.deepEqual(result.project, preview.project);
            const target = JSON.parse((await command(app, [npm, '--silent', 'run', 'save:pg', '--', '--dry-run'])).out);
            assert.equal(target.schema, schema);
            assert.equal(target.sourcePath, 'solutions/' + schema);
            const paths = ['md.tsx', 'md-forms.tsx', 'forms/empty_home.tsx'].map(p => target.sourcePath + '/' + p);
            for (const file of paths) assert.ok(existsSync(path.join(app, file)));
            await command(app, ['init', '--quiet'], {program: 'git'});
            await command(app, ['check-ignore', '--no-index', '--', ...paths], {program: 'git', expected: 1});
            const outputs = ['node_modules/typeser/package.json', 'dist/index.html', 'target/out', 'java/target/out.jar',
                'java/module/target/out.jar', '.local/build', 'secrets/example'];
            const ignored = await command(app, ['check-ignore', '--no-index', '--', ...outputs], {program: 'git'});
            assert.deepEqual(ignored.out.trim().split(/\r?\n/), outputs);
            report.sourcePaths.push({folder, schema, target: target.application, visible: paths});
            save();
        }
        console.log('PASS publish targets and Git visibility for editable sources');
    }
    async function checkPlatformRepeats(app, flags, preview, entry, source, tagRegistry) {
        const state = path.join(app, '.local/create-typeser.json');
        const before = readFileSync(state);
        const version = platformPkg.manifest.version;
        const check = async (args, pattern) => {
            for (const previewOnly of [true, false]) {
                const result = await json(app, [...args, ...(previewOnly ? ['--dry-run'] : [])], pattern ? 1 : 0);
                if (pattern) {
                    assert.equal(result.error.code, 'CREATE_RESUME');
                    assert.match(result.error.reason, pattern);
                } else {
                    assert.equal(result.status, previewOnly ? 'planned' : 'ready');
                    assert.deepEqual(result.packages.platform, preview.packages.platform);
                }
                assert.ok(readFileSync(state).equals(before), 'Repeat changed local state');
            }
        };
        if (tagRegistry) {
            const {tag, tags, hits} = tagRegistry;
            assert.ok(hits.has('typeser'));
            hits.clear();
            if (previous) tags[tag] = previous.manifest.version;
            else delete tags[tag];
            const other = tag === 'latest' ? 'next' : 'latest';
            await check([]);
            for (const spec of [tag, version]) await check(['--platform-version=' + spec, ...flags]);
            for (const spec of [other, previous?.manifest.version ?? '0.0.0'])
                await check(['--platform-version=' + spec, ...flags], /does not match --platform-version/);
            assert.equal(hits.size, 0, 'Repeat requested a registry package');
            entry.platformRepeat = {tag, version, changedTo: tags[tag] ?? 'removed', requests: hits.size};
            return;
        }
        const args = ['--platform', source, ...flags];
        // This path is dedicated to one temporary project, never the supplied platform or the shared copy.
        assert.equal(source, path.join(path.dirname(platformFile), 'repeat.tgz'));
        await check(args);
        if (previous) {
            copyFileSync(previous.file, source);
            await check(args, /different SHA-512/);
        }
        const repacked = gzipSync(gunzipSync(readFileSync(platformFile)), {level: 1});
        writeFileSync(source, repacked);
        assert.equal(inspectArchive(source).version, version);
        assert.notEqual(archiveHash(source), platformPkg.record.sha512);
        await check(args, /different SHA-512/);
        rmSync(source);
        await check(args, /missing archive/);
        await check([]);
        copyFileSync(platformFile, source);
        entry.platformRepeat = {version, previous: previous?.manifest.version ?? 'SKIPPED (no --previous-platform)',
            sameVersionReplacement: 'rejected', missing: 'rejected', unchanged: 'accepted'};
    }
    async function scenario(label, dir, flags, {kind, packages = [], demo = false, template, setup = false, swap = false, tagRegistry} = {}) {
        const app = path.join(work, dir);
        const entry = {scenario: label, status: 'running'};
        report.scenarios.push(entry);
        save();
        console.log('Running ' + label);
        const interrupted = kind === 'resume';
        const sources = setup || !database;
        const source = swap ? path.join(path.dirname(platformFile), 'repeat.tgz') : platformFile;
        if (swap) copyFileSync(platformFile, source);
        const platformArgs = tagRegistry ? ['--platform-version=' + tagRegistry.tag] : ['--platform', source];
        const args = [...platformArgs, ...flags, sources ? '--sources-only' : '--db-mode=new'];
        const preview = await json(app, [...args, '--dry-run']);
        assert.equal(preview.status, 'planned');
        assert.ok(!existsSync(app));
        if (interrupted) {
            // The signal is raised synchronously in the initializer after the real committed response.
            const preload = path.join(work, 'interrupt.mjs');
            writeFileSync(preload, [
                "if (/create-typeser(?:\\.mjs)?$/.test(process.argv[1])) {",
                "  const log = console.log;",
                "  console.log = (...args) => { log(...args); if (String(args[0]).startsWith('First Save to PG committed for ')) process.emit('SIGINT'); };",
                "}",
            ].join('\n'));
            const first = await create(app, args, {expected: 1, env: {...env, NODE_OPTIONS: '--import=' + pathToFileURL(preload).href}});
            assert.match(first.err, /interrupted/i);
            assert.equal(first.out.match(/Save to PG committed for/g)?.length, 1);
            assert.ok(!readJson(path.join(app, '.local/create-typeser.json')).ready);
            const again = await create(app, args);
            assert.doesNotMatch(again.out, /committed for resume\./);
            assert.match(again.out, /committed for catalogs\./);
        } else {
            const result = await json(app, args);
            assert.equal(result.status, sources ? 'sources-ready' : 'ready');
            for (const key of ['project', 'packages', 'tools', 'database']) assert.deepEqual(result[key], preview[key], key);
            assert.deepEqual(result.actions.map(a => a.action), preview.actions.map(a => a.action));
            if (sources) {
                assert.equal(result.next, 'npm create typeser . -- --setup');
                for (const name of ['secrets', '.local']) assert.ok(!existsSync(path.join(app, name)));
                entry.nodeOnlyPath = process.platform === 'win32';
            }
        }
        const schema = preview.project.schema;
        const read = file => readJson(path.join(app, file));
        const manifest = read('package.json'), apps = read('typeser-apps.json'), lock = read('package-lock.json').packages;
        const own = apps.schemas[schema];
        assert.equal(schema, dir === config.info.schema && packages.includes(config) ? dir + '_app' : dir.replaceAll('-', '_'));
        assert.equal(own.sourcePath, 'solutions/' + schema);
        assert.deepEqual(Object.keys(apps.schemas), [schema, ...(demo ? ['demo_typeser'] : []), ...packages.map(pkg => pkg.info.schema)]);
        assert.deepEqual(projectSites(apps), preview.project.applications);
        assertValidGeneratedRegistry(app, apps, {port: preview.database.port});
        assert.equal(manifest.scripts.build, 'typeser build ' + (own.primaryApplication ?? schema + '.app'));
        assert.equal(manifest.scripts.dev, 'typeser dev');
        assert.equal(Boolean(manifest.dependencies.qrcode), demo);
        assert.equal(manifest.typeser.mcp, false);
        assert.equal(Object.keys(lock).filter(key => key.endsWith('/node_modules/typeser') || key === 'node_modules/typeser').length, 1);
        for (const pkg of [platformPkg, host, ...packages]) {
            const dep = 'node_modules/' + pkg.manifest.name;
            assert.equal(lock[dep].version, pkg.manifest.version);
            assert.equal(lock[dep].integrity, pkg.integrity, 'Archive integrity ' + dep);
            assert.equal(realpathSync(path.join(app, dep)), path.join(app, dep));
        }
        if (demo) assert.equal(apps.schemas.demo_typeser.sourcePath, 'node_modules/typeser/solutions.demo/demo_typeser');
        const run = async (...args) => (await command(app, [npm, '--silent', ...args])).out;
        const target = JSON.parse(await run('run', 'save:pg', '--', '--dry-run'));
        assert.equal(target.schema, schema);
        assert.equal(target.database, apps.environments.dev.database);
        assert.equal(target.sourcePath, own.sourcePath);
        assert.equal(target.environment, 'dev');
        assert.equal(apps.applications[target.application].requestMode, 'dba');
        for (const pkg of packages) {
            assert.equal(lock['node_modules/' + pkg.record.name].peerDependencies.typeser, pkg.manifest.peerDependencies.typeser);
            assert.equal(apps.schemas[pkg.info.schema].sourcePath, 'node_modules/' + pkg.record.name);
            for (const op of ['save-to-ts', 'save-sites']) {
                const result = await command(app, [path.join(app, 'node_modules/typeser/bin/typeser.mjs'), op, 'dev', pkg.info.schema, '--dry-run'], {expected: 1});
                assert.match(result.err, /read-only/);
            }
        }
        const edit = path.join(app, own.sourcePath);
        const instructions = readFileSync(path.join(app, 'AGENTS.md'), 'utf8');
        assert.ok(instructions.includes('node_modules/typeser/skills/typeser-erp/SKILL.md'));
        assert.ok(instructions.includes('check-model dev ' + schema + ' --json') && instructions.includes('needs_completion'));
        if (sources) assert.match(instructions, /build.+before setup/);
        if (kind === 'blank-setup') await checkInstalledModel(app, schema);
        if (!external && (setup || packages.length || demo)) {
            for (const [name, definition] of Object.entries(apps.schemas)) {
                const checked = JSON.parse(await run('exec', '--offline', '--', 'typeser', 'check-model', 'dev', name, '--json'));
                assert.equal(checked.status, 'ok');
                assert.equal(checked.sourcePath, definition.sourcePath);
                assert.equal(checked.readOnly, name !== schema);
            }
        }
        if (template) {
            if (template.info.hasLicense) assert.ok(instructions.includes(own.sourcePath + '/LICENSE'));
            entry.comparedForms = compareCopy(edit, template, kind === 'clean');
            assert.ok(!manifest.dependencies[template.record.name] && !lock['node_modules/' + template.record.name]);
            if (kind === 'clean') assert.ok(!manifest.scripts.verify);
            else if (template.info.typeserTemplate.verifyScript) {
                assert.ok(manifest.scripts.verify);
                if (template === example) await run('run', 'verify');
                else if (database && !setup) {
                    await run('run', 'verify', '--', '--stage', 'dataset,server');
                    entry.verify = 'dataset,server';
                }
            }
        }
        const form = path.join(edit, 'forms', readdirSync(path.join(edit, 'forms'), {recursive: true}).sort().find(name => name.endsWith('.tsx')));
        const text = readFileSync(form, 'utf8') + '\n// Consumer form edit\n';
        writeFileSync(form, text);
        await run('run', 'typecheck');
        if (setup) {
            for (const name of ['.local', 'secrets']) assert.ok(!existsSync(path.join(app, name)));
            const origin = manifest.typeser.origin;
            assert.equal(origin.format, 1);
            assert.equal(origin.schema, schema);
            assert.deepEqual(origin.platform, {version: platformPkg.manifest.version,
                ...(tagRegistry ? {spec: tagRegistry.tag} : {sha512: platformPkg.record.sha512})});
            if (tagRegistry) assert.equal(manifest.dependencies.typeser, platformPkg.manifest.version);
            if (template) {
                assert.deepEqual(origin.template, {name: template.record.name, version: template.record.version,
                    schema: template.info.schema, clean: kind === 'clean', cleanSource: kind === 'clean' ? 'flag' : 'default',
                    ...(flags.includes('--template-archive') ? {sha512: template.record.sha512}
                        : {spec: flags.find(flag => flag.startsWith('--template=')).slice('--template='.length)})});
            } else assert.equal(origin.template, null);
            const conflict = await json(app, args, 1);
            assert.match(conflict.error.reason, /--setup/);
            assert.equal(readFileSync(form, 'utf8'), text);
            const buildFirst = kind === 'blank-setup' || dir === 'archive';
            let before;
            if (buildFirst) {
                writeFileSync(path.join(app, 'user.txt'), 'user edit');
                await run('run', 'build');
                await run('run', 'build');
                assert.deepEqual(readdirSync(path.join(app, '.local')), ['typeser-dist-files.json']);
                assert.ok(!existsSync(path.join(app, 'secrets')));
                writeFileSync(path.join(app, 'dist/foreign.txt'), 'keep');
                before = projectSnapshot(app);
                const missing = await json(app, ['--setup'], 1);
                assert.equal(missing.error.kind, 'SETUP_REQUIRED');
                assert.match(missing.error.fix, /npm create typeser \. -- --setup/);
                const automatic = await create(app, ['--setup', '--non-interactive'], {expected: 1});
                assert.match(automatic.err, /npm create typeser \. -- --setup/);
                assert.deepEqual(projectSnapshot(app), before);
                assert.deepEqual(readdirSync(path.join(app, '.local')), ['typeser-dist-files.json']);
                assert.ok(!existsSync(path.join(app, 'secrets')));
            }
            if (database) {
                const output = await create(app, ['--setup'], {control, input: ['', '', 'new', '', '', control, ''].join('\n')});
                assert.match(output.out, /First Save to PG committed/);
                assert.doesNotMatch(output.out, /Installing project dependencies/);
                if (buildFirst) {
                    assert.deepEqual(projectSnapshot(app), before);
                    assert.equal(output.out.match(/First Save to PG committed/g)?.length, 1);
                    entry.preservedAfterBuild = Object.keys(before).length;
                }
                assert.ok(!JSON.stringify(read('.local/create-typeser.json')).includes(control));
                const localHashes = () => ['.local/create-typeser.json', 'secrets/dev-secrets.json'].map(file => archiveHash(path.join(app, file)));
                const completed = localHashes();
                assert.match((await create(app, ['--setup'])).out, /Setup skipped/);
                assert.equal((await json(app, ['--setup'])).status, 'skipped');
                assert.deepEqual(localHashes(), completed);
                const state = read('.local/create-typeser.json');
                assert.ok(state.attached && state.ready);
                assert.equal(state.packages.platform.version, origin.platform.version);
                if (tagRegistry) assert.equal(state.packages.platform.spec, tagRegistry.tag);
                else assert.equal(state.packages.platform.sha512, origin.platform.sha512);
                const after = await json(app, ['--dry-run']);
                assert.equal(after.status, 'planned');
                assert.deepEqual(after.project, preview.project);
                assert.deepEqual(after.packages.platform, preview.packages.platform);
                assert.deepEqual(after.packages.with, preview.packages.with);
                assert.deepEqual(after.packages.template, flags.includes('--template-archive')
                    ? {...preview.packages.template, source: 'archive'} : preview.packages.template);
                if (swap || tagRegistry) await checkPlatformRepeats(app, flags, preview, entry, source, tagRegistry);
                else assert.equal((await json(app, [...platformArgs, ...flags])).status, 'ready');
                const changed = template ? (kind === 'clean' ? flags.filter(flag => flag !== '--clean') : [...flags, '--clean'])
                    : packages.length ? ['--with=' + packages[0].record.name + '@9.0.0'] : ['--schema=other'];
                const mismatch = await json(app, changed, 1);
                assert.equal(mismatch.error.step, 'resume');
                assert.match(mismatch.error.reason, template ? /--clean/ : packages.length ? /--with/ : /--schema/);
                assert.deepEqual(read('.local/create-typeser.json'), state);
                entry.restored = {data: after.project.data, platform: after.packages.platform,
                    template: after.packages.template, with: after.packages.with};
            }
        } else if (database) {
            assert.equal((await json(app, args)).status, 'ready');
        }
        await run('run', 'build');
        assert.ok(existsSync(path.join(app, 'dist/index.html')));
        if (kind === 'blank-setup' || dir === 'archive') assert.equal(readFileSync(path.join(app, 'dist/foreign.txt'), 'utf8'), 'keep');
        if (database) {
            entry.published = await checkDatabase(app, apps, own, schema, npm, kind, options, template === example);
            if (entry.platformRepeat || setup) assert.ok(Object.values(entry.published).every(version => version === 1), 'Repeat republished a schema');
            if (kind === 'clean') entry.catalog = template === example || options['clean-check'] ? 'passed' : 'SKIPPED (no --clean-check)';
        }
        assert.equal(readFileSync(form, 'utf8'), text);
        entry.formPreserved = path.relative(app, form);
        entry.editable = target.sourcePath;
        entry.schema = schema;
        entry.build = manifest.scripts.build;
        entry.target = target.application;
        entry.status = database ? 'passed' : 'sources-only';
        console.log('PASS ' + label + ' (' + entry.status + ')');
        save();
    }
    try {
        const invalid = await json(path.join(work, 'invalid'), ['--typo'], 1);
        assert.equal(invalid.error.code, 'CREATE_ARGUMENTS');
        const direct = await command(client, [bin, '--json', '--typo'], {env, expected: 1});
        assert.deepEqual(JSON.parse(direct.out), invalid);
        if (!external) {
            await checkSourcePaths();
            await scenario('Blank after build', 'probe', ['--no-demo'], {setup: true, kind: 'blank-setup'});
            if (database) {
                for (const tag of ['latest', 'next']) {
                    const tags = {latest: platformPkg.manifest.version, next: platformPkg.manifest.version};
                    const local = await serveCandidates(mkdtempSync(path.join(work, 'tags-')), [
                        {...platformPkg, tags, alternatives: previous ? [previous] : []}, host, config, second]);
                    try {
                        env.npm_config_userconfig = local.config;
                        env.npm_config_registry = local.url;
                        await scenario('Platform tag ' + tag, 'tag-' + tag,
                            ['--template=' + config.record.name + '@latest', '--clean', '--with=' + second.record.name + '@latest'],
                            {template: config, kind: 'clean', packages: [second], setup: true, tagRegistry: {tag, tags, hits: local.hits}});
                    } finally {
                        env.npm_config_userconfig = registry.config;
                        delete env.npm_config_registry;
                        local.close();
                    }
                }
            }
            await scenario('Blank', 'blank', ['--no-demo']);
            await scenario('Warehouse', 'training', ['--with-demo'], {demo: true});
        }
        if (external) await scenario('Clean', 'clean', ['--template=' + config.spec, '--clean'], {template: config, kind: 'clean'});
        await scenario('Installed packages', config.info.schema, ['--with=' + config.spec, '--with=' + second.spec, '--with-demo'],
            {packages: [config, second], demo: true});
        await scenario('Sample', 'sample', ['--template=' + config.spec], {template: config, kind: 'sample'});
        await scenario('Archive and setup', 'archive', ['--template-archive', config.file], {template: config, setup: true, swap: database});
        if (!external) {
            await scenario('Clean', 'clean', ['--template=' + config.spec, '--clean'], {template: config, kind: 'clean'});
            if (database) {
                await scenario('Setup with clean template', 'starter', ['--template=' + config.spec, '--clean'],
                    {template: config, kind: 'clean', setup: true});
                await scenario('Setup with installed package', 'store', ['--with=' + second.record.name + '@latest'],
                    {packages: [second], setup: true});
            }
            await scenario('Additional sites', 'multi', ['--template=' + example.spec, '--with-demo', '--with=' + second.spec],
                {template: example, packages: [second], demo: true});
            if (database) await scenario('Interrupted publication', 'resume', ['--template=' + example.spec, '--with=' + second.spec],
                {template: example, kind: 'resume', packages: [second]});
            else report.scenarios.push({scenario: 'Interrupted publication', status: 'SKIPPED', reason: 'Requires --database'});
        }
        for (const item of [config, second]) assert.ok(registry.hits.has(item.record.name), 'Missing registry request for ' + item.record.name);
    } finally { registry.close(); }
}

async function check() {
    const {positionals, values} = parseArgs({allowPositionals: true, options: {
        database: {type: 'boolean'}, 'built-here': {type: 'boolean'}, 'configuration-source': {type: 'string'}, 'clean-check': {type: 'string'},
        'previous-platform': {type: 'string'},
    }});
    const root = realpathSync(path.resolve(import.meta.dirname, '../../..'));
    const base = realpathSync.native(tmpdir());
    assert.ok(!base.startsWith(root + path.sep) && base !== root, 'Use a temporary directory outside the checkout');
    const local = physicalPath(path.join(root, '.local'));
    mkdirSync(local, {recursive: true});
    const file = path.join(mkdtempSync(path.join(local, 'candidate-')), 'report.json');
    const work = mkdtempSync(path.join(base, 'typeser-candidate-'));
    const report = {status: 'running', database: Boolean(values.database), scenarios: [], manualUI: 'SKIPPED (manual)',
        configuration: positionals[3] ? 'external' : 'fixture only, external SKIPPED (no archive supplied)'};
    console.log('Report ' + file);
    const save = () => writeJson(file, report);
    try {
        const set = candidateSet(root, work, positionals, values, report);
        save();
        await matrix(work, set, values, report, save);
        for (const pkg of report.inputs) assert.equal(archiveHash(pkg.archive), pkg.sha512, 'Input archive changed');
        report.status = values.database ? 'passed' : 'sources-only';
    } catch (error) {
        report.status = 'failed';
        const current = report.scenarios.find(entry => entry.status === 'running');
        if (current) current.status = 'failed';
        throw error;
    } finally {
        save();
        assert.equal(path.dirname(realpathSync(work)), base);
        rmSync(work, {recursive: true, force: true});
    }
}

check().catch(error => { console.error(error.message); process.exitCode = 1; });
