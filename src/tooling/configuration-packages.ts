import {lstatSync, readFileSync, realpathSync} from 'node:fs';
import * as path from 'node:path';
import {validateRegistry, type AppRegistry} from './app-registry.ts';
import {configurationSites} from './configuration-package-registry.ts';

export {validateRegistry};

// A configuration is a direct dependency rooted at the package itself. Never search
// parents, follow links or interpret a registry path as an npm module specifier.
function physical(root: string, relative: string, optionalDirectory = false): string {
    let cursor = root;
    for (const part of relative.split('/')) {
        if (!part || part === '.' || part === '..' || /[\\:]/.test(part)) throw new Error('Invalid package path: ' + relative);
        cursor = path.join(cursor, part);
        const info = lstatSync(cursor, {throwIfNoEntry: false});
        if (!info && optionalDirectory) continue; // npm omits empty public directories.
        if (!info || info.isSymbolicLink() || realpathSync(cursor) !== cursor) throw new Error('Expected a physical package path: ' + relative);
    }
    const info = lstatSync(cursor, {throwIfNoEntry: false});
    if (optionalDirectory ? info && !info.isDirectory() : !info?.isFile()) throw new Error('Invalid package file or directory: ' + relative);
    return cursor;
}

export function readConfigurationPackageRegistry(root: string, sourcePath: string) {
    const name = sourcePath.slice('node_modules/'.length);
    if (sourcePath !== 'node_modules/' + name || !/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name))
        throw new Error('Expected the root of an installed configuration package: ' + sourcePath);
    const project = JSON.parse(readFileSync(physical(root, 'package.json'), 'utf8'));
    if (!Object.hasOwn(project.dependencies ?? {}, name)) throw new Error('Expected a direct dependency: ' + name);
    const file = (relative: string) => physical(root, sourcePath + '/' + relative);
    const manifest = JSON.parse(readFileSync(file('package.json'), 'utf8'));
    if (manifest.name !== name || !manifest.peerDependencies?.typeser || manifest.dependencies?.typeser ||
        lstatSync(path.join(root, sourcePath, 'node_modules/typeser'), {throwIfNoEntry: false}))
        throw new Error(name + ' must use the project platform through peerDependencies.typeser');
    const registry = validateRegistry(JSON.parse(readFileSync(file('typeser-apps.json'), 'utf8')), undefined, true);
    const schemas = Object.keys(registry.schemas);
    const schema = schemas[0];
    const definition = registry.schemas[schema];
    if (schemas.length !== 1 || !definition.targets.dev || definition.sourcePath !== '.' || definition.declareStorage)
        throw new Error(name + ' must declare one dev configuration at "." without a separate storage root');
    return {schema, registry};
}

export function readConfigurationPackage(root: string, sourcePath: string) {
    const identity = readConfigurationPackageRegistry(root, sourcePath);
    return {...identity, md: physical(root, sourcePath + '/md.tsx'), forms: physical(root, sourcePath + '/md-forms.tsx')};
}

export async function addConfigurationPackages(root: string, input: AppRegistry, names: string[], nextPort: () => Promise<number>) {
    const result = validateRegistry(input, undefined, true);
    const numbers = new Set(Object.values(result.schemas).map(item => item.localNumber));
    for (const name of names) {
        try {
            const sourcePath = 'node_modules/' + name;
            const {schema, registry} = readConfigurationPackage(root, sourcePath);
            const definition = registry.schemas[schema];
            if (['public', 'empty_template', 'demo_typeser'].includes(schema) || Object.hasOwn(result.schemas, schema))
                throw new Error('Reserved or duplicate schema ' + schema);
            const {auth, platformAuth, keys} = configurationSites(registry, schema);
            for (const key of keys) {
                if (Object.hasOwn(result.applications, key)) throw new Error('Duplicate application ' + key);
                const app = registry.applications[key];
                const local = (value: string) => {
                    if (value.split('/').some(part => part.startsWith('.') || part === 'node_modules'))
                        throw new Error('Expected a package-relative site path: ' + value);
                    return sourcePath + '/' + value;
                };
                const site = key === auth && platformAuth ? 'node_modules/typeser/src/auth' : local(app.sourcePath);
                const publicDir = key === auth && platformAuth ? site + '/public' : local(app.assets.publicDir);
                physical(root, site + '/index.html');
                physical(root, publicDir, true);
                const entryPointId = await nextPort();
                result.applications[key] = {...app, sourcePath: site, assets: {...app.assets, publicDir},
                    targets: {dev: {entryPointId, origin: null, profiles: [result.environments.dev.authoringProfile]}}};
            }
            for (const [key, asset] of Object.entries(registry.assets)) {
                if (!asset.access.dev) continue;
                if (Object.hasOwn(result.assets, key)) throw new Error('Duplicate assets ' + key);
                result.assets[key] = {application: asset.application, access: {dev: 'proxy'}};
            }
            let localNumber = 1;
            while (numbers.has(localNumber)) localNumber++;
            if (localNumber > 99) throw new Error('No free configuration number in dev');
            numbers.add(localNumber);
            const authOrigin = 'http://localhost:' + (result.applications[auth].targets.dev.entryPointId + 1);
            result.schemas[schema] = {...definition, localNumber, sourcePath, targets: {dev: {authOrigin}}};
        } catch (error) {
            throw new Error('Cannot register ' + name + ': ' + (error instanceof Error ? error.message : String(error)), {cause: error});
        }
    }
    return validateRegistry(result, undefined, true);
}
