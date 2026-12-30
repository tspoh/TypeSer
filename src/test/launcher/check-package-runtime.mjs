import assert from 'node:assert/strict';
import {execFile, execFileSync} from 'node:child_process';
import {cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {startAuthoringFixtureServer} from '../authoring/check-configuration-authoring.mjs';

// Opt-in release check. The two archives are built independently by npm pack.
async function main() {
    const [before, after] = await Promise.all(process.argv.slice(2).map(file => realpath(file)));
    assert.ok(before && after && before !== after, 'Pass the previous and current package archives');
    const npm = process.env.npm_execpath;
    assert.ok(npm, 'Run with npm run check:package -- previous.tgz current.tgz');
    const root = await realpath(fileURLToPath(new URL('../../../', import.meta.url)));
    const base = await realpath(tmpdir());
    assert.ok(!base.startsWith(root + path.sep), 'Consumer must resolve packages outside the checkout');
    const work = await mkdtemp(path.join(base, 'npm consumer '));
    const app = path.join(work, 'app'), platform = path.join(app, 'node_modules/typeser');
    await mkdir(app);
    const template = path.join(root, 'solutions.demo/empty_template');
    for (const name of ['package.json', 'tsconfig.json', 'vite.config.mjs', 'md.tsx', 'md-forms.tsx', 'app', 'dba', 'forms', 'triggers']) {
        await cp(path.join(template,name), path.join(app,name), {recursive:true,
            filter: file => {
                const name = path.basename(file).toLowerCase();
                return name !== 'node_modules' && name !== 'dist';
            }});
    }
    const load = async f => JSON.parse(await readFile(f, 'utf8'));
    const localDependency = (await load(path.join(app, 'package.json'))).dependencies.typeser;
    assert.match(localDependency, /^file:/);
    assert.equal(await realpath(path.resolve(template, localDependency.slice('file:'.length))), root);
    const registry = await load(path.join(root, 'common-resources/typeser-demo-apps.json'));
    const dba = registry.applications['empty_template.dba'];
    const environment = {database: 'package_fixture', authoringProfile: 'dev', authoringPort: 32002,
        runtimePort: null, runtimeProfile: null, rootOrigin: null};
    const schema = {name: 'Consumer', sourcePath: '.', localNumber: 2, targets: {dev: {authOrigin: null}}};
    const application = {...dba, schema: 'cli_fixture', sourcePath: 'dba', assets: {publicDir: 'dba', shared: null},
        targets: {dev: {...dba.targets.dev, entryPointId: 32100, profiles: ['dev']}}};
    await writeFile(path.join(app, 'typeser-apps.json'), JSON.stringify({version: 1, environments: {dev: environment},
        assets: {}, schemas: {cli_fixture: schema}, applications: {'fixture.dba': application, 'fixture.app': {...registry.applications['empty_template.app'],
            schema:'cli_fixture',sourcePath:'app',assets:{publicDir:'app/public',shared:null},
            targets:{dev:{...application.targets.dev,entryPointId:32120}}}}}));
    // These settings belong only to this temporary application. No database listens at this address.
    const settings = {TYPESER_DATABASE_URL: 'jdbc:postgresql://127.0.0.1:1/package_fixture',
        TYPESER_DATABASE_USER: 'fixture', TYPESER_DATABASE_PASSWORD: 'fixture', TYPESER_DEPLOY_TOKEN: 'package-test-token'};
    await mkdir(path.join(app, 'secrets'));
    await writeFile(path.join(app, 'secrets/dev-secrets.json'), JSON.stringify(settings));

    function run(file, args, cwd = app, env = {}) {
        return execFileSync(file, args, {cwd, env:{...process.env,...env}, encoding:'utf8', windowsHide:true,
            timeout:180000, maxBuffer:12*1024*1024, stdio:['ignore','pipe','pipe']});
    }
    const cli = (args, env = {}) => run(process.execPath, [npm, 'exec', '--offline', '--', 'typeser', ...args], app, env);
    function jdk(command) {
        return process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME,'bin',command + (process.platform === 'win32' ? '.exe' : '')) : command;
    }
    function install(archive, cwd = app, withMcp = false) {
        const {typeserHost, peerDependencies} = JSON.parse(run('tar', ['-xOf', archive, 'package/package.json']));
        const hosts = typeserHost ? [path.join(path.dirname(archive), 'typeser-java-host-' + typeserHost + '.tgz')] : [];
        const pins = Object.fromEntries(Object.entries(peerDependencies ?? {}).map(([id, spec]) => [id, spec.split(' || ')[0]]));
        const sdk = withMcp ? Object.entries(pins).filter(([id]) => id.startsWith('@modelcontextprotocol/'))
            .map(([id, version]) => id + '@' + version) : [];
        run(process.execPath, [npm, 'install','--prefer-offline','--no-audit','--no-fund','--save-exact',archive, ...hosts, ...sdk], cwd);
        return pins;
    }
    const previousPeers = install(before);
    // Existing MCP applications pin the three SDK packages when scaffolded.
    // An ordinary platform update must resolve without changing those application dependencies.
    if (previousPeers?.['@modelcontextprotocol/client']) {
        const enabled = path.join(work, 'with-mcp');
        await mkdir(enabled);
        await writeFile(path.join(enabled, 'package.json'), JSON.stringify({private:true, typeser:{mcp:true}}));
        install(before, enabled, true);
        install(after, enabled);
        const installed = await load(path.join(enabled, 'package.json'));
        for (const name of ['client', 'core', 'ext-apps']) {
            const id = '@modelcontextprotocol/' + name;
            assert.equal(installed.dependencies[id], previousPeers[id]);
            assert.equal((await load(path.join(enabled, 'node_modules', id, 'package.json'))).version, previousPeers[id]);
        }
        console.log('PASS: npm upgrade with the previous application’s pinned MCP packages.');
    }
    const firstVersion = cli(['--version']).trim();
    assert.equal(JSON.parse(cli(['host', 'dev', '--dry-run'])).modules.length, 0);
    const md = path.join(app,'md.tsx');
    const custom = (await readFile(md,'utf8'))
        .replace('import {attr_standard,', 'import {attr_scalar, attr_standard,')
        .replace('declare description$: string;', 'declare description$: string;\n    declare package_label$: string;')
        .replace('instanceFields$: () => ({description$:','instanceFields$: () => ({package_label$: {role: attr_scalar, type: sys_string100, code$: 17}, description$:');
    assert.match(custom,/package_label\$: \{role: attr_scalar/);
    await writeFile(md,custom);

    // Compile an ordinary external Spring module plus a separate application dependency.
    const libs = path.join(work,'compile'), output = path.join(work,'classes'), modules = path.join(app,'java/target');
    for (const directory of [libs,path.join(output,'META-INF/spring'),modules]) await mkdir(directory,{recursive:true});
    const moduleRoot = path.join(app, 'java');
    const applicationPom = await readFile(path.join(root, 'src/maven/application-pom.xml'), 'utf8');
    await writeFile(path.join(moduleRoot, 'pom.xml'), applicationPom);
    const {jar} = JSON.parse(cli(['host', 'dev', '--dry-run']));
    const entries = run(jdk('jar'),['tf',jar]).split(/\r?\n/);
    assert.deepEqual(entries.filter(name=>/^BOOT-INF\/classes\/application.*\.ya?ml$/.test(name)), ['BOOT-INF/classes/application.yml']);
    const spring = entries.filter(name => /^BOOT-INF\/lib\/spring-[^/]+\.jar$/.test(name));
    run(jdk('jar'),['xf',jar,'BOOT-INF/classes',...spring],libs);
    const classpath = [path.join(libs,'BOOT-INF/classes'), ...spring.map(name=>path.join(libs,name))].join(path.delimiter);
    const sdk = path.join(work,'CarrierSdk.java');
    await writeFile(sdk,'package example.shipping; public class CarrierSdk { public static String label() { return "carrier"; } }\n');
    run(jdk('javac'),['--release','25','-proc:none','-cp',classpath,'-d',output,sdk,
        path.join(root,'src/test/launcher/package-fixture/PackageProbe.java')]);
    await writeFile(path.join(output,'META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports'),'example.shipping.PackageProbe\n');
    run(jdk('jar'),['cf',path.join(modules,'shipping.jar'),'example/shipping/PackageProbe.class','META-INF/spring'],output);
    run(jdk('jar'),['cf',path.join(modules,'carrier sdk.jar'),'example/shipping/CarrierSdk.class'],output);
    const configured = await load(path.join(app,'package.json'));
    configured.typeser = {javaModules: {dev: ['java/target/shipping.jar', 'java/target/carrier sdk.jar']}};
    await writeFile(path.join(app,'package.json'), JSON.stringify(configured));
    function probe(label = 'carrier') {
        const output = cli(['host', 'dev'], {SPRING_DEVTOOLS_RESTART_ENABLED: 'false'});
        assert.ok(output.split(/\r?\n/).includes('TYPESER_MODULE_OK ' + label), 'The host must load the selected application JAR');
    }
    probe();
    install(after);
    const version = cli(['--version']).trim();
    assert.notEqual(version, firstVersion);
    assert.equal((await load(path.join(app,'package-lock.json'))).packages['node_modules/typeser'].version, version);
    assert.equal(await readFile(md,'utf8'), custom);
    assert.match(cli(['--help']), /check-model/);
    const model = JSON.parse(cli(['check-model', 'dev', 'cli_fixture', '--json']));
    assert.equal(model.status, 'ok');
    assert.equal(model.sourcePath, '.');
    assert.equal(model.readOnly, false);
    assert.equal(await readFile(md, 'utf8'), custom);
    probe();
    assert.equal(await readFile(path.join(moduleRoot, 'pom.xml'), 'utf8'), applicationPom);
    assert.equal(await readFile(path.join(platform, 'src/maven/application-pom.xml'), 'utf8'), applicationPom);
    const javaSources = path.join(moduleRoot, 'src/main/java/example/shipping');
    await mkdir(javaSources, {recursive: true});
    await writeFile(path.join(javaSources, 'CarrierSdk.java'),
        'package example.shipping; public class CarrierSdk { public static String label() { return "maven-carrier"; } }\n');
    if (process.platform === 'win32') run('cmd.exe', ['/d', '/s', '/c', 'mvn.cmd -B -o package'], moduleRoot);
    else run('mvn', ['-B', '-o', 'package'], moduleRoot);
    const appJar = 'java/target/application-module.jar';
    const classes = run(jdk('jar'), ['tf', path.join(app, appJar)]).split(/\r?\n/).filter(name => name.endsWith('.class'));
    assert.deepEqual(classes, ['example/shipping/CarrierSdk.class']);
    const updated = await load(path.join(app, 'package.json'));
    updated.typeser.javaModules.dev = ['java/target/shipping.jar', appJar];
    await writeFile(path.join(app, 'package.json'), JSON.stringify(updated));
    probe('maven-carrier');
    async function compareSources(relative, extensions) {
        for (const entry of await readdir(path.join(root,relative), {withFileTypes:true})) {
            const part = entry.name.toLowerCase();
            if (['.git', '.local', '.planning', 'node_modules', 'target', 'dist', 'secrets'].includes(part)) continue;
            const name = path.join(relative,entry.name);
            if (entry.isDirectory()) await compareSources(name, extensions);
            else if (extensions.includes(path.extname(entry.name))) {
                assert.deepEqual(await readFile(path.join(platform, name)), await readFile(path.join(root, name)), name);
            }
        }
    }
    await compareSources('src/maven', ['.xml', '.properties', '.cmd', '']);
    await compareSources('src/java', ['.java']);
    await compareSources('src/sql', ['.sql']);
    await compareSources('src/platform', ['.ts', '.tsx', '.sql']);
    await compareSources('src/auth', ['.ts', '.tsx', '.css', '.html', '.svg']);
    const demoExtensions = ['.ts', '.tsx', '.mjs', '.js', '.json', '.sql', '.css', '.html', '.png', '.ico', '.webp', '.svg', '.txt', '.xml', '.webmanifest'];
    for (const templateName of ['empty_template', 'demo_typeser']) {
        await compareSources('solutions.demo/' + templateName, demoExtensions);
    }
    const integrationSource = registry.applications['demo_typeser.integration'].sourcePath;
    if (integrationSource === 'solutions.demo/demo_typeser/shared-ui/integration') {
        const canonicalSite = path.join(platform, integrationSource);
        const legacySite = path.join(platform, 'solutions.demo/demo_typeser/integration');
        for (const name of ['index.html', ...(await readdir(path.join(canonicalSite, 'public'))).map(name => 'public/' + name)]) {
            assert.deepEqual(await readFile(path.join(legacySite, name)), await readFile(path.join(canonicalSite, name)), name);
        }
        assert.match(await readFile(path.join(legacySite, 'main.tsx'), 'utf8'), /import "\.\.\/shared-ui\/integration\/main"/);
    }
    assert.deepEqual(await load(path.join(platform, 'common-resources/typeser-demo-apps.json')), registry);
    const utilityGuide = await readFile(path.join(root, 'docs/platform-utilities.md'), 'utf8');
    const examples = [...utilityGuide.matchAll(/```ts\r?\n([\s\S]*?)```/g)].map(match => match[1]);
    assert.ok(examples.length > 0, 'Public utility examples must compile against the installed package');
    await writeFile(path.join(app, 'forms/utility-examples.ts'), examples.join('\n'));
    await writeFile(path.join(app, 'forms/spreadsheet-consumer.ts'), "export * from 'typeser/spreadsheet'\n");
    run(process.execPath, [npm, 'run', 'typecheck']);
    run(process.execPath, [npm, 'run', 'build']);
    assert.match(await readFile(path.join(app, 'app/dist/index.html'), 'utf8'), /<script[^>]+src=/);
    const marker = 'consumer_sql_payload_must_stay_server_side'
    await writeFile(path.join(app, 'forms/probe.sql'), 'select '+marker+';')
    await writeFile(path.join(app, 'forms/upper.SQL'), 'select '+marker+'_upper;')
    const home = path.join(app,'forms/empty_home.tsx')
    await writeFile(home, "import lower from './probe.sql?raw'; import upper from './upper.SQL?raw'; const payload = lower+upper;\nif (typeof document !== 'undefined') document.documentElement.dataset.boundary = payload;\n"+await readFile(home,'utf8'))
    cli(['build','fixture.app'])
    for (const file of await readdir(path.join(app,'dist'), {recursive:true,withFileTypes:true})) if (file.isFile()) {
        assert.ok(!(await readFile(path.join(file.parentPath,file.name))).includes(Buffer.from(marker)), file.name)
    }
    assert.equal((await load(path.join(platform,'package.json'))).dependencies.terser, (await load(path.join(app,'node_modules/terser/package.json'))).version)
    const installed = (await load(path.join(app,'package-lock.json'))).packages
    for (const id of ['qrcode','@modelcontextprotocol/core','@modelcontextprotocol/client','@modelcontextprotocol/ext-apps']) {
        assert.equal(installed['node_modules/'+id], undefined, id+' must be optional')
    }
    const packagedDemo = path.join(platform, 'solutions.demo/demo_typeser/app');
    const demoBuild = path.join(work, 'demo-build');
    run(process.execPath, [npm, 'exec', '--offline', '--', 'vite', 'build', packagedDemo,
        '--config', path.join(app, 'vite.config.mjs'), '--outDir', demoBuild, '--logLevel', 'error']);
    assert.match(await readFile(path.join(demoBuild, 'index.html'), 'utf8'), /<script[^>]+src=/);
    // Exercise the optional peer through the installed application's Vite resolver in both states.
    await writeFile(path.join(app, 'qr-entry.mjs'), "import {rasterMark} from 'src/platform/spreadsheet/graphics'; export {loadQR} from 'src/platform/spreadsheet/graphics'; export const render = () => rasterMark({kind:'qr',source:'Warehouse'});");
    await writeFile(path.join(app, 'qr-consumer.mjs'), [
        "import assert from 'node:assert/strict';",
        "import {build} from 'vite';",
        "import {typeSerSources} from 'typeser/vite';",
        "const plugin = typeSerSources().plugins.find(plugin => plugin.name === 'typeser-optional-qrcode');",
        "const devConfig = plugin.config({root:process.cwd()},{command:'serve'});",
        "assert.deepEqual(devConfig?.optimizeDeps.include,process.argv[2]==='present' ? ['qrcode', 'qrcode/lib/core/qrcode.js'] : undefined);",
        "plugin.configResolved({root:process.cwd()});",
        "const options = {ssr:true,custom:{fixture:true}};",
        "const resolver = {resolve: (id,importer,received) => {assert.deepEqual(received,{...options,skipSelf:true}); return id}};",
        "const subpath = 'qrcode/lib/core/qrcode.js';",
        "const resolved = await plugin.resolveId.call(resolver,subpath,'qr-entry.mjs',options);",
        "if (process.argv[2]==='absent') assert.equal(plugin.load(resolved),'export default null;'); else assert.equal(resolved,subpath);",
        "assert.equal(await plugin.resolveId.call(resolver,'qrcode-other',undefined,options),undefined);",
        "const built = await build({...typeSerSources(),configFile:false,logLevel:'silent',build:{write:false,target:'esnext',lib:{entry:'qr-entry.mjs',formats:['es']},rolldownOptions:{output:{codeSplitting:false}}}});",
        "const code = [built].flat().flatMap(result=>result.output).find(chunk=>chunk.isEntry).code;",
        "const {render,loadQR} = await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));",
        "if (process.argv[2]==='absent') {await assert.rejects(loadQR(),/Install the optional.*qrcode/i); await assert.rejects(render(),/Install the optional.*qrcode/i)}",
        "else assert.deepEqual(Array.from((await render()).subarray(0,8)),[137,80,78,71,13,10,26,10]);",
    ].join('\n'));
    run(process.execPath, ['qr-consumer.mjs','absent']);
    const qr = (await load(path.join(platform,'package.json'))).peerDependencies.qrcode
    run(process.execPath,[npm,'install','--prefer-offline','--no-audit','--no-fund','qrcode@'+qr])
    run(process.execPath, [npm, 'run', 'typecheck']);
    cli(['build','fixture.app'])
    assert.equal((await load(path.join(app,'node_modules/qrcode/package.json'))).version,qr)
    run(process.execPath, ['qr-consumer.mjs','present']);
    const authoringState = {
        schema: 'cli_fixture',
        outcome: 'committed',
        template: '.',
        views: 'empty',
        deployToken: settings.TYPESER_DEPLOY_TOKEN,
    };
    const authoringServer = await startAuthoringFixtureServer({
        root: app,
        packaged: true,
        state: authoringState,
        excludedBases: new Set([32000, 32120]),
    });
    try {
        const appRegistryPath = path.join(app, 'typeser-apps.json');
        const appRegistry = await load(appRegistryPath);
        appRegistry.applications['fixture.dba'].targets.dev.entryPointId = authoringServer.entryPointId;
        await writeFile(appRegistryPath, JSON.stringify(appRegistry));
        const runAsync = promisify(execFile);
        const env = {...process.env, ...authoringServer.proxyEnv, TYPESER_DEPLOY_TOKEN: settings.TYPESER_DEPLOY_TOKEN};
        for (const command of ['save-to-ts', 'save-sites', 'save-to-pg']) {
            const {stdout} = await runAsync(process.execPath, [npm, 'exec', '--offline', '--', 'typeser', command, 'dev', 'cli_fixture'],
                {cwd: app, env, encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 12 * 1024 * 1024});
            const result = JSON.parse(stdout);
            assert.equal(result.sourcePath, '.');
            if (command === 'save-to-ts') assert.ok(result.written > 0);
            if (command === 'save-sites') assert.ok(result.files.some(file => file.endsWith('sites/app$/forms/empty_home.tsx')));
            if (command === 'save-to-pg') assert.equal(result.publication_outcome, 'committed');
        }
        assert.deepEqual(authoringServer.proxyHits, [], 'Packaged authoring CLI must bypass HTTP_PROXY');
    } finally {
        await authoringServer.close();
    }
    assert.equal(path.dirname(await realpath(work)), base);
    await rm(work, {recursive: true});
    console.log('PASS: npm ' + firstVersion + ' -> ' + version + ', application sources and POM preserved, TS/Java/SQL and both templates matched, application and packaged Warehouse demo built, extension loaded by both hosts, Maven-built application JAR loaded, three save commands verified against the test API.');
}

main().catch(error => {
    console.error(error.message);
    if (error.stdout) console.error(String(error.stdout).slice(-1800));
    if (error.stderr) console.error(String(error.stderr).slice(-1800));
    process.exitCode = 1;
});
