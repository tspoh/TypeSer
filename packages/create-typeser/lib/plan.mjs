import {existsSync} from 'node:fs';
import path from 'node:path';
import {allocateTemplateExtraPorts, applicationManifest, archiveHash, assertOptionalMcpSupport,
    assertValidGeneratedRegistry, configurationSitePorts, inspectHost, makeRegistry, portBase, projectSites,
    readJson, registryConfiguration, renameTemplateApplicationKey, savedPackages, templateExtraSiteCount} from './project.mjs';

function reserved(schema) {
    return ['app', 'public', 'information_schema', 'demo_typeser', 'empty_template'].includes(schema) ||
        schema.startsWith('pg_') || !/^[a-z][a-z0-9_]{0,62}$/.test(schema);
}

export function schemaChoice(root, template, configurations, withDemo) {
    const slug = path.basename(root).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    const name = slug && slug !== 'typeser' ? slug : 'typeser-app';
    const schemas = new Map(), sites = new Map(), assets = new Map();
    const claim = (map, kind, key, owner) => {
        if (map.has(key)) throw new Error('Duplicate ' + kind + ' ' + key + ' in ' + map.get(key) + ' and ' + owner +
            '. Choose different packages.');
        map.set(key, owner);
    };
    if (withDemo) {
        for (const site of ['dba', 'auth', 'app', 'integration', 'warehouse', 'public'])
            sites.set('demo_typeser.' + site, 'Warehouse (--with-demo)');
    }
    for (const pkg of configurations) {
        if (reserved(pkg.schema)) throw new Error(pkg.name + ' declares reserved schema ' + pkg.schema + '. Choose another package.');
        claim(schemas, 'schema', pkg.schema, pkg.name);
        for (const key of pkg.keys) claim(sites, 'application', key, pkg.name);
    }
    for (const pkg of [...configurations, ...(template ? [template] : [])]) {
        for (const [key, asset] of Object.entries(pkg.registry.assets ?? {})) {
            if (asset.access?.dev) claim(assets, 'asset', key, pkg.name);
        }
    }
    const conflict = schema => {
        if (schema === 'node_modules') return 'the reserved dependency directory node_modules';
        if (reserved(schema)) return 'a reserved name or invalid identifier';
        if (schemas.has(schema)) return 'schema ' + schema + ' in ' + schemas.get(schema);
        const keys = template ? template.keys.map(key => renameTemplateApplicationKey(key, template.schema, schema))
            : ['dba', 'auth', 'app'].map(role => schema + '.' + role);
        if (new Set(keys).size !== keys.length) throw new Error('Duplicate mapped application key in ' + template.name);
        const key = keys.find(key => sites.has(key));
        if (key) return 'application ' + key + ' in ' + sites.get(key);
    };
    let base = name.replaceAll('-', '_').slice(0, 63);
    if (reserved(base)) base = ('ts_' + base).slice(0, 63);
    const available = stem => {
        let value = stem;
        for (let index = 1; conflict(value); index++) {
            const suffix = index === 1 ? '_app' : '_app_' + index;
            value = stem.slice(0, 63 - suffix.length) + suffix;
        }
        return value;
    };
    const suggestion = available(base);
    return {
        name: configurations.some(pkg => pkg.name === name) ? suggestion.replaceAll('_', '-') + '-project' : name,
        suggestion,
        check(value) {
            if (!/^[a-z][a-z0-9_]{0,62}$/.test(value))
                throw new Error('Use a lowercase --schema identifier (1–63 characters), such as ' + suggestion + '.');
            const reason = conflict(value);
            if (reason) throw new Error('--schema=' + value + ' conflicts with ' + reason +
                '. Use --schema=' + (reserved(value) ? suggestion : available(value)) + ' or another free lowercase identifier (1–63 characters).');
            return value;
        },
    };
}

function choice(flag, allowed) {
    return value => {
        if (!allowed.includes(value)) throw new Error('Choose ' + allowed.join(' or ') + ' for --' + flag + '.');
        return value;
    };
}

function packageSources(archive, options, javaHost, configurations) {
    const platform = {name: 'typeser', version: archive.version, ...(archive.tgz
        ? {archive: archive.tgz, sha512: archiveHash(archive.tgz)}
        : {spec: options['platform-version'] ?? archive.version})};
    let host = null;
    const version = archive.typeserHost;
    if (version) {
        host = javaHost === 'source' ? {name: '@typeser/java-host', version, source: 'platform'}
            : archive.tgz ? inspectHost(path.join(path.dirname(archive.tgz), 'typeser-java-host-' + version + '.tgz'), version)
                : {name: '@typeser/java-host', version, spec: version};
    }
    return {platform, host, with: configurations.map(({name, version, schema}) => ({name, version, schema, spec: options.with[name]}))};
}

export async function planProject(root, archive, template, options, ui) {
    if (options.with && !archive.supportsPackages) throw new Error('The selected TypeSer release does not support --with. Select a newer platform.');
    if (!archive.defaults) throw new Error('Missing common-resources/typeser-demo-apps.json in the platform archive.');
    if (options.clean && !template?.typeserTemplate?.cleanInitializer)
        throw new Error(template.name + ' does not provide a clean initialization mode for --clean.');
    const configurations = Object.entries(options.with ?? {}).map(([name, spec]) => registryConfiguration(name, spec, archive.version));
    const names = schemaChoice(root, template, configurations, options['with-demo']);
    const schema = options.schema !== undefined ? names.check(options.schema) : ui
        ? await ui.ask('Configuration name (also the PostgreSQL schema)', names.suggestion, {check: names.check}) : names.suggestion;
    const withDemo = Boolean(options['with-demo'] || (!options['no-demo'] && !options.with && !template && ui && await ui.confirm('the TypeSer demo (demo_typeser)')));
    const plan = {format: 1, name: names.name, schema, withDemo, base: await portBase(root, withDemo, templateExtraSiteCount(template))};
    const interactive = Boolean(ui && process.stdin.isTTY);
    if (options.with) plan.configurationPackages = options.with;
    if (options['sources-only']) plan.sourcesOnly = true;
    if (template) {
        const prompt = interactive && !options.clean && template.typeserTemplate?.cleanInitializer;
        plan.clean = Boolean(options.clean || (prompt && await ui.ask(
            'Initial data (sample = learning copy with sample data / clean = empty schema with admin role)', 'sample',
            {check: choice('clean', ['sample', 'clean'])}) === 'clean'));
        plan.template = {
            name: template.name, version: template.version, schema: template.schema, clean: plan.clean,
            cleanSource: options.clean ? 'flag' : (prompt ? 'prompt' : 'default'),
            ...(options['template-archive'] ? {archive: template.tgz, sha512: archiveHash(template.tgz)}
                : {spec: options.template.name + '@' + options.template.version}),
        };
    }
    const hostMode = choice('java-host', ['binary', 'source']);
    plan.javaHost = options['java-host'] ? hostMode(options['java-host']) : archive.typeserHost && interactive
        ? await ui.ask('Java host (binary = prebuilt / source = compile with Maven Wrapper)', 'binary', {check: hostMode}) : 'binary';
    if (plan.javaHost === 'source' && !archive.typeserHost) throw new Error('Source mode requires a platform release with typeserHost.');
    plan['with-qr'] = withDemo || (options['with-qr'] ?? (interactive && await ui.confirm('QR codes in printed documents')));
    plan['with-mcp'] = options['with-mcp'] ?? (interactive && await ui.yesNo('Add MCP dependencies (@modelcontextprotocol)? (y/N)'));
    assertOptionalMcpSupport(archive, withDemo, plan['with-mcp']);
    plan.packages = packageSources(archive, options, plan.javaHost, configurations);
    plan.database = ['postgres', 'template0', 'template1'].includes(schema) ? 'typeser_app' : schema;
    if (options['db-mode']) Object.assign(plan, {mode: 'new', host: '127.0.0.1', user: 'typeser_owner', port: plan.base + 40});
    const manifest = applicationManifest(root, archive, plan, template);
    const layout = await planSites(archive.defaults, plan, template, configurations);
    return {plan, template, configurations, manifest, layout};
}

// Use the same order as configurationSites in the installed platform. Do not execute a package to preview it.
export async function planSites(defaults, plan, template, configurations, isFree) {
    const extraPorts = await allocateTemplateExtraPorts(defaults, plan, template, isFree);
    const registry = makeRegistry(defaults, plan, template, {extraPorts});
    assertValidGeneratedRegistry(null, registry, plan);
    const sites = projectSites(registry);
    const paths = Object.fromEntries(Object.entries(registry.schemas).map(([key, schema]) => [key, schema.sourcePath]));
    const nextPort = configurationSitePorts(registry, plan, isFree);
    const packagePorts = [];
    for (const pkg of configurations) {
        paths[pkg.schema] = 'node_modules/' + pkg.name;
        for (const key of pkg.keys) {
            const app = pkg.registry.applications[key];
            const platformAuth = app.requestMode === 'auth' && ['src/auth', 'node_modules/typeser/src/auth'].includes(app.sourcePath);
            const site = platformAuth ? 'node_modules/typeser/src/auth' : paths[pkg.schema] + '/' + app.sourcePath;
            const port = await nextPort();
            packagePorts.push(port);
            sites[key] = {schema: pkg.schema, path: site, port, mode: app.requestMode};
        }
    }
    if (Object.keys(paths).length > 99) throw new Error('No free configuration number in dev');
    return {sites, paths, extraPorts, packagePorts};
}

export function describeProject(result, root, plan, layout) {
    const file = path.join(root, 'package.json');
    const packages = plan.packages ?? savedPackages(plan, root, existsSync(file) ? readJson(file) : undefined);
    const registryFile = path.join(root, 'typeser-apps.json');
    if (!layout && existsSync(registryFile)) {
        const registry = readJson(registryFile);
        layout = {sites: projectSites(registry), paths: Object.fromEntries(Object.entries(registry.schemas).map(([s, def]) => [s, def.sourcePath]))};
    }
    const source = pkg => pkg ? {name: pkg.name, version: pkg.version, schema: pkg.schema,
        source: pkg.archive ?? pkg.spec ?? pkg.source ?? 'installed'} : null;
    result.project = {directory: root, schema: plan.schema, name: plan.name, withDemo: plan.withDemo,
        qr: plan['with-qr'], mcp: plan['with-mcp'], data: plan.template ? ((plan.template.clean ?? plan.clean) ? 'clean' : 'sample') :
            plan.attached && plan.template === undefined ? 'unknown' : 'blank',
        editable: layout?.paths[plan.schema], configurations: layout?.paths, applications: layout?.sites,
        authoringPort: plan.base + 32, javaHost: plan.javaHost};
    result.packages = {platform: source(packages.platform), host: source(packages.host), template: source(plan.template),
        with: packages.with.map(source)};
    const tool = value => plan.sourcesOnly ? 'not-required' : value ?? 'missing';
    result.tools = {java: tool(plan.java), postgresql: tool(plan.postgresql)};
    result.database = {mode: plan.sourcesOnly ? 'deferred' : plan.provisionId ? 'server' : plan.mode ?? 'choose',
        name: plan.database, port: plan.port};
    const deferred = plan.sourcesOnly ? ['database', 'publish'] : plan.mode === 'existing' && !plan.provisionId ? ['publish'] : [];
    result.actions = ['install', 'sources', 'database', 'publish'].map(action => ({action,
        state: deferred.includes(action) ? 'skipped' : plan.ready ? 'done' : 'planned'}));
    result.next = plan.sourcesOnly ? 'npm create typeser . -- --setup' : 'npm run dev';
}
