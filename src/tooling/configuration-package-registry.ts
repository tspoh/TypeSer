import {type AppRegistry, validateRegistry} from './app-registry.ts';

/** Keep the same port slots when packing and installing, regardless of manifest order. */
export function configurationSites(registry: AppRegistry, schema: string) {
    const apps = Object.keys(registry.applications).filter(key => {
        const app = registry.applications[key];
        return app.schema === schema && app.targets.dev;
    });
    const role = (mode: 'dba' | 'auth') => {
        const matches = apps.filter(key => registry.applications[key].requestMode === mode);
        if (matches.length !== 1) throw new Error('Expected one dev ' + mode + ' site');
        return matches[0];
    };
    const auth = role('auth');
    const primary = registry.schemas[schema].primaryApplication ?? schema + '.app';
    const first = [role('dba'), auth, primary];
    if (!apps.includes(primary) || new Set(first).size !== first.length)
        throw new Error('Missing primary application ' + primary);
    for (const key of apps) {
        const app = registry.applications[key];
        if (!app.actions.includes('start') || !app.authoring.start) throw new Error('Expected a startable dev site: ' + key);
    }
    const platformAuth = ['src/auth', 'node_modules/typeser/src/auth'].includes(registry.applications[auth].sourcePath);
    return {auth, platformAuth, primary, keys: [...first, ...apps.filter(key => !first.includes(key))]};
}

/** Export just one configuration. The consuming project assigns its own environment on installation. */
export function configurationPackageRegistry(registry: AppRegistry, schema: string): AppRegistry {
    const definition = registry.schemas[schema];
    if (!definition?.targets?.dev || definition.declareStorage || ['public', 'empty_template', 'demo_typeser'].includes(schema))
        throw new Error('Expected a standalone dev configuration: ' + schema);
    const {auth, platformAuth, primary, keys} = configurationSites(registry, schema);
    const prefix = definition.sourcePath + '/';
    const local = (file: string) => {
        const relative = file.slice(prefix.length);
        if (!file.startsWith(prefix) || relative.split('/').some(part => !part || part.startsWith('.') || part === 'node_modules'))
            throw new Error('Expected a site path inside ' + definition.sourcePath + ': ' + file);
        return relative;
    };
    const base = 18000;
    const applications: AppRegistry['applications'] = {};
    for (const [index, key] of keys.entries()) {
        const app = registry.applications[key];
        const sourcePath = key === auth && platformAuth ? 'node_modules/typeser/src/auth' : local(app.sourcePath);
        const publicDir = key === auth && platformAuth ? sourcePath + '/public' : local(app.assets.publicDir);
        applications[key] = {...app, sourcePath, assets: {...app.assets, publicDir},
            targets: {dev: {entryPointId: base + index * 10, origin: null, profiles: ['dev']}}};
    }
    const assets: AppRegistry['assets'] = {};
    for (const [key, asset] of Object.entries(registry.assets)) {
        if (asset.access.dev && Object.hasOwn(applications, asset.application))
            assets[key] = {application: asset.application, access: {dev: 'proxy'}};
    }
    const authOrigin = 'http://localhost:' + (applications[auth].targets.dev.entryPointId + 1);
    const result: AppRegistry = {
        version: 1,
        environments: {dev: {database: schema, authoringProfile: 'dev', authoringPort: base + keys.length * 10 + 2,
            runtimeProfile: null, runtimePort: null, rootOrigin: null}},
        schemas: {[schema]: {name: definition.name, sourcePath: '.', localNumber: 1, targets: {dev: {authOrigin}}, primaryApplication: primary}},
        assets, applications,
    };
    validateRegistry(result, undefined, true);
    return result;
}
