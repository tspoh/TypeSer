import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import * as path from 'node:path';
import {LauncherPaths} from './launcher-paths.ts';
import {parseRegistry, readRegistry, resolveApplication, validateRegistry, type AppRegistry} from './app-registry.ts';

export interface RegistrySource {
    file: string;
    registry: AppRegistry;
    manifests?: readonly string[];
}

/** Physical manifests own source files. All configurations in an environment share its Java host. */
export class AppCatalog {
    readonly sources: RegistrySource[] = [];
    readonly combined: RegistrySource;
    private readonly root: string;
    readonly configurations = new Map<string, RegistrySource>();
    readonly applications = new Map<string, RegistrySource>();

    constructor(paths: LauncherPaths) {
        this.root = paths.root;
        const add = (file: string, input: unknown) => {
            const source = {file, registry: parseRegistry(input)};
            for (const [names, owners] of [[source.registry.schemas, this.configurations],
                [source.registry.applications, this.applications]] as const) {
                for (const key of Object.keys(names)) {
                    const previous = owners.get(key);
                    if (previous) throw new Error(`Duplicate identifier ${key} in ${previous.file} and ${file}`);
                    owners.set(key, source);
                }
            }
            this.sources.push(source);
        };
        const bundled = 'common-resources/typeser-demo-apps.json';
        add(bundled, paths.read(bundled));
        const files = [bundled];
        const index = 'common-resources/typeser-apps.json';
        if (existsSync(paths.file(index))) {
            files.push(index);
            const local = paths.read<unknown>(index);
            if (local && typeof local === 'object' && 'include' in local) {
                if (Object.keys(local).length !== 1 || !Array.isArray(local.include)) throw new Error('Invalid typeser-apps.json include list');
                for (const file of local.include) {
                    if (typeof file !== 'string' || !/^solutions\/[a-z0-9][a-z0-9_-]*\/typeser-apps\.json$/.test(file))
                        throw new Error('Expected solutions/<name>/typeser-apps.json in the include list');
                    add(file, paths.read(file));
                    files.push(file);
                }
            } else add(index, local);
        }
        const merged: AppRegistry = {version: 1, environments: {}, schemas: {}, assets: {}, applications: {}};
        for (const {file, registry} of this.sources) {
            for (const [name, env] of Object.entries(registry.environments)) {
                if (Object.hasOwn(merged.environments, name) && !isDeepStrictEqual(merged.environments[name], env))
                    throw new Error(`Conflicting environment ${name} in ${file}: configurations must share one database and Java host`);
                merged.environments[name] = env;
            }
            for (const [name, asset] of Object.entries(registry.assets)) {
                if (Object.hasOwn(merged.assets, name)) throw new Error(`Duplicate asset ${name} in ${file}`);
                merged.assets[name] = asset;
            }
            Object.assign(merged.schemas, registry.schemas);
            Object.assign(merged.applications, registry.applications);
        }
        this.combined = {file: files[0], registry: validateRegistry(merged), manifests: files};
        for (const source of this.sources) validateRegistry(source.registry, this.combined.registry);
    }

    sourceFor(file?: string): RegistrySource {
        if (!file) return this.combined;
        const absolute = path.resolve(this.root, file);
        const source = this.sources.find(item => path.resolve(this.root, item.file) === absolute);
        return source ?? {file: absolute, registry: readRegistry(absolute)};
    }

    resolve(source: RegistrySource, environment: string, key: string) {
        const links = this.sources.includes(source) ? this.combined.registry : source.registry;
        return resolveApplication(source.registry, environment, key, links);
    }

    selected(names: readonly string[]): RegistrySource {
        if (!Array.isArray(names) || !names.length) throw new Error('selected_configuration_invalid');
        if (names.some(name => !this.configurations.has(name))) throw new Error('selected_configuration_invalid');
        return this.combined;
    }

    registrations(environment: string) {
        const {schemas, applications} = this.combined.registry;
        const names = Object.keys(applications).filter(key => applications[key].targets[environment]).sort();
        const ids = names.map(key => applications[key].targets[environment].entryPointId);
        return {fullExpectedApplications: names, fullExpectedSchemas: Object.keys(schemas).filter(key => schemas[key].targets[environment]).sort(),
            fullExpectedEntryIds: [0,...ids].sort((a,b) => a-b)};
    }

    solution(name: string): RegistrySource {
        const configuration = this.configurations.get(name);
        const included = this.sources.find(item => item.file === `solutions/${name}/typeser-apps.json`);
        if (configuration && included && configuration !== included) throw new Error(`Ambiguous solution ${name} in ${configuration.file} and ${included.file}`);
        const source = configuration ?? included;
        if (!source) throw new Error(`Unknown registered solution ${name}`);
        return source;
    }
}

export function selectedSource(paths: LauncherPaths, names: readonly string[]): RegistrySource {
    return new AppCatalog(paths).selected(names);
}

/** Bind a selection to every file which defines the environment, including its include list. */
export function registryDigest(paths: LauncherPaths, source: RegistrySource): string {
    const files = source.manifests ?? [source.file];
    if (files.length === 1) return paths.digest(files[0]);
    const hash = createHash('sha256');
    for (const file of [...files].sort()) hash.update(file + '\n' + paths.digest(file) + '\n');
    return hash.digest('hex');
}

/** Extra build inputs belong only to the selected configuration(s). */
export function solutionInputs(source: RegistrySource, names: readonly string[]): string[] {
    const extra = names.map(name => source.registry.schemas[name].sourcePath).filter(file => !file.startsWith('src/'));
    if (extra.some(file => !/^solutions(?:\.demo)?\/[a-z0-9][a-z0-9_-]*$/.test(file))) throw new Error('Invalid solution source directory');
    for (const file of source.manifests ?? [source.file]) {
        if (file !== 'common-resources/typeser-demo-apps.json' && !extra.some(dir => file.startsWith(dir + '/'))) extra.push(file);
    }
    return [...new Set(extra)];
}
