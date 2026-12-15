import {readFileSync, realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import * as path from 'node:path';

/** Deployment topology only. Typed configuration/site metadata retains its existing owner. */
export function parseRegistry(input: unknown, packageApplication = false) {
    type Reader<T> = (value: unknown, location: string) => T;
    function fail(location: string, expected: string): never {
        throw new Error(`${location}: Expected ${expected}`);
    }
    function text(value: unknown, location: string): string {
        return typeof value === 'string' && value.length > 0 ? value : fail(location, 'a nonempty string');
    }
    function key(value: unknown, location: string): string {
        const result = text(value, location);
        return /^[a-z][a-z0-9_.-]*$/.test(result) ? result : fail(location, 'a registry key');
    }
    function sourcePath(value: unknown, location: string): string {
        const result = text(value, location);
        return !path.isAbsolute(result) && !result.includes('\\') && !result.includes(':')
            && !result.split('/').some(part => part === '..' || part === '.')
            ? result : fail(location, 'a repository-relative path');
    }
    function origin(value: unknown, location: string): string {
        const result = text(value, location);
        try {
            const url = new URL(result);
            if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
                && url.pathname === '/' && !url.search && !url.hash && url.origin === result) return result;
        } catch { /* Invalid URL is reported with its registry field below. */ }
        return fail(location, 'a normalized HTTP(S) origin');
    }
    function integer(min: number, max: number, multiple = 1): Reader<number> {
        return (value, location) => typeof value === 'number' && Number.isInteger(value)
            && value >= min && value <= max && value % multiple === 0
            ? value : fail(location, `an integer from ${min} to ${max}, divisible by ${multiple}`);
    }
    function boolean(value: unknown, location: string): boolean {
        return typeof value === 'boolean' ? value : fail(location, 'a boolean');
    }
    function choice<const T extends string | number>(...values: T[]): Reader<T> {
        return (value, location) => values.some(item => item === value)
            ? value as T : fail(location, values.join(' | '));
    }
    function nullable<T>(read: Reader<T>): Reader<T | null> {
        return (value, location) => value === null ? null : read(value, location);
    }
    function array<T>(read: Reader<T>, min = 0): Reader<T[]> {
        return (value, location) => {
            if (!Array.isArray(value) || value.length < min) return fail(location, `an array with at least ${min} items`);
            return Array.from(value, (item, index) => read(item, `${location}[${index}]`));
        };
    }
    function entries(value: unknown, location: string): [string, unknown][] {
        if (value === null || typeof value !== 'object' || Array.isArray(value)) return fail(location, 'an object');
        return Object.entries(value);
    }
    function record<T>(read: Reader<T>): Reader<Record<string, T>> {
        return (value, location) => Object.fromEntries(entries(value, location).map(([name, item]) =>
            [key(name, `${location}.${name}`), read(item, `${location}.${name}`)]));
    }
    type ParsedFields<T extends Record<string, Reader<unknown>>> =
        {[K in keyof T as undefined extends ReturnType<T[K]> ? never : K]: ReturnType<T[K]>}
        & {[K in keyof T as undefined extends ReturnType<T[K]> ? K : never]?: Exclude<ReturnType<T[K]>, undefined>};
    function object<T extends Record<string, Reader<unknown>>>(fields: T): Reader<ParsedFields<T>> {
        return (value, location) => {
            const supplied = new Map(entries(value, location));
            for (const name of supplied.keys()) {
                if (!Object.hasOwn(fields, name)) fail(`${location}.${name}`, 'a declared field');
            }
            return Object.fromEntries(Object.entries(fields).map(([name, read]) =>
                [name, read(supplied.get(name), `${location}.${name}`)]).filter(([, item]) => item !== undefined)) as ParsedFields<T>;
        };
    }
    const port = integer(1024, 65535);
    return object({
        version: choice(1),
        environments: record(object({
            database: key, authoringProfile: key, authoringPort: port,
            runtimeProfile: nullable(key), runtimePort: nullable(port), rootOrigin: nullable(origin),
        })),
        schemas: record(object({
            name: text, sourcePath: (value, location) => packageApplication && value === '.' ? '.' : sourcePath(value, location), localNumber: integer(1, 99),
            primaryApplication: (value, location) => value === undefined ? undefined : key(value, location),
            declareStorage: (value, location) => value === undefined ? undefined : boolean(value, location),
            targets: record(object({authOrigin: nullable(origin)})),
        })),
        assets: record(object({application: key, access: record(choice('origin', 'bundle', 'proxy'))})),
        applications: record(object({
            name: text, schema: key, sourcePath,
            siteId: integer(1, 7), requestMode: choice('dba', 'dev', 'corp', 'www', 'auth'),
            mcp: (value, location) => value === undefined ? undefined : boolean(value, location),
            authoring: object({start: boolean, publish: boolean}), actions: array(choice('start', 'publish')),
            groups: array(key), prepare: array(choice()),
            assets: object({publicDir: sourcePath, shared: nullable(key)}),
            targets: record(object({
                entryPointId: integer(1024, 65530, 10), origin: nullable(origin), profiles: array(key, 1),
            })),
        })),
    })(input, 'registry');
}

export type AppRegistry = ReturnType<typeof parseRegistry>;

export function validateRegistry(input: unknown, catalog?: AppRegistry, packageApplication = false): AppRegistry {
    const registry = parseRegistry(input, packageApplication);
    const links = catalog ?? registry;
    if (!Object.keys(registry.environments).length || !Object.keys(registry.schemas).length || !Object.keys(registry.applications).length) {
        throw new Error('Registry must declare environments, schemas and applications');
    }
    const profiles = new Set<string>();
    const ports = new Map<number, string>();
    function reserve(port: number, owner: string) {
        if (ports.has(port)) throw new Error(`Port ${port} conflicts: ${ports.get(port)} / ${owner}`);
        ports.set(port, owner);
    }
    for (const [name, env] of Object.entries(registry.environments)) {
        if ((env.runtimeProfile === null) !== (env.runtimePort === null)) throw new Error(`${name}: runtime profile/port must be paired`);
        for (const profile of [env.authoringProfile, env.runtimeProfile].filter((value): value is string => value !== null)) {
            if (profiles.has(profile)) throw new Error(`Duplicate Spring profile ${profile}`);
            profiles.add(profile);
        }
        reserve(env.authoringPort, `${name} authoring ROOT`);
        if (env.runtimePort !== null) reserve(env.runtimePort, `${name} runtime ROOT`);
        const numbers = new Set<number>();
        const origins = new Set<string>(env.rootOrigin === null ? [] : [env.rootOrigin]);
        for (const [schema, definition] of Object.entries(registry.schemas)) {
            if (!definition.targets[name]) continue;
            if (numbers.has(definition.localNumber)) throw new Error(`${name}: duplicate localNumber ${definition.localNumber}`);
            numbers.add(definition.localNumber);
            if (!/^[a-z][a-z0-9_]{0,62}$/.test(schema) || ['app', 'information_schema'].includes(schema) || schema.startsWith('pg_')) {
                throw new Error(`Invalid configuration schema ${schema}`);
            }
            if (definition.declareStorage && !(packageApplication && definition.sourcePath === '.') && !/^solutions(?:\.demo)?\/[a-z0-9][a-z0-9_-]*$/.test(definition.sourcePath))
                throw new Error(`${schema}: invalid solution storage declaration root`);
            if (definition.primaryApplication) {
                const primary = registry.applications[definition.primaryApplication];
                if (!primary?.targets[name] || primary.schema !== schema || !primary.actions.includes('start') || ['dba','auth'].includes(primary.requestMode))
                    throw new Error(`${schema}/${name}: invalid primaryApplication`);
            }
            const authOrigin = definition.targets[name].authOrigin;
            if (authOrigin !== null && !Object.values(links.applications).some(app => {
                const target = app.targets[name];
                return app.requestMode === 'auth' && target && [target.origin,
                    `http://localhost:${target.entryPointId + 1}`, `http://localhost:${target.entryPointId + 2}`].includes(authOrigin);
            })) throw new Error(`${schema}/${name}: authOrigin does not resolve to a declared auth application`);
        }
        for (const [key, app] of Object.entries(registry.applications)) {
            const target = app.targets[name];
            if (!target) continue;
            if (!registry.schemas[app.schema]?.targets[name]) throw new Error(`${key}: schema ${app.schema} is absent from ${name}`);
            if (new Set(target.profiles).size !== target.profiles.length || !target.profiles.includes(env.authoringProfile)
                || target.profiles.some(profile => profile !== env.authoringProfile && profile !== env.runtimeProfile)) {
                throw new Error(`${key}/${name}: invalid Spring profiles`);
            }
            if (app.requestMode === 'dba' && (target.profiles.length !== 1 || app.actions.includes('publish'))) {
                throw new Error(`${key}: DBA is authoring-only and cannot publish a bundle`);
            }
            if (['dba', 'auth'].includes(app.requestMode) && app.siteId !== 1) throw new Error(`${key}: DBA/auth requires site 1`);
            for (const port of [target.entryPointId, target.entryPointId + 1, ...(app.requestMode === 'dba' ? [] : [target.entryPointId + 2])]) {
                reserve(port, `${key}/${name}`);
            }
            if (target.origin !== null) {
                if (origins.has(target.origin)) throw new Error(`${name}: duplicate origin ${target.origin}`);
                origins.add(target.origin);
            }
            if (app.assets.shared !== null) sharedAssetsOrigin(links, name, app.assets.shared);
        }
    }
    for (const [key, value] of [...Object.entries(registry.schemas), ...Object.entries(registry.applications)]) {
        if (!Object.keys(value.targets).length) throw new Error(`${key}: no environments`);
        for (const name of Object.keys(value.targets)) if (!registry.environments[name]) throw new Error(`${key}: unknown environment ${name}`);
    }
    for (const [key, asset] of Object.entries(registry.assets)) {
        for (const name of Object.keys(asset.access)) {
            if (!registry.environments[name]) throw new Error(`${key}: unknown assets environment ${name}`);
            sharedAssetsOrigin(links, name, key);
        }
    }
    return registry;
}

export function sharedAssetsOrigin(registry: AppRegistry, environment: string, key: string): string {
    const asset = registry.assets[key];
    const app = asset && registry.applications[asset.application];
    const target = app?.targets[environment];
    const access = asset?.access[environment];
    if (!target || !access || app.requestMode !== 'www') throw new Error(`Invalid assets binding ${key}/${environment}`);
    if (access === 'origin') {
        if (!target.origin) throw new Error(`Assets ${key}/${environment} has no external origin`);
        return target.origin;
    }
    return `http://localhost:${target.entryPointId + (access === 'proxy' ? 1 : 2)}`;
}

export function readRegistry(file: string): AppRegistry {
    const root = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
    const resolved = path.resolve(root, file);
    if (!resolved.startsWith(root + path.sep)
        || realpathSync(resolved) !== resolved) throw new Error('Registry must be a physical file inside this TypeSer project');
    return validateRegistry(JSON.parse(readFileSync(resolved, 'utf8').replace(/^\uFEFF/, '')));
}

export function resolveApplication(registry: AppRegistry, environment: string, key: string, links = registry) {
    const env = registry.environments[environment];
    const app = registry.applications[key];
    const target = app?.targets[environment];
    if (!env || !target) throw new Error(`Application ${key} is not present in ${environment}`);
    return {
        environment, key, env, app, target,
        deployOrigin: `http://localhost:${env.authoringPort}`,
        proxyOrigin: `http://localhost:${target.entryPointId + 1}`,
        bundleOrigin: app.requestMode === 'dba' ? null : `http://localhost:${target.entryPointId + 2}`,
        assetsOrigin: app.assets.shared === null ? '' : sharedAssetsOrigin(links, environment, app.assets.shared),
    };
}

export function assertDeploymentTarget(state: unknown, resolved: ReturnType<typeof resolveApplication>) {
    const expected = {environment: resolved.environment, database: resolved.env.database, application: resolved.key,
        entry_point_id: resolved.target.entryPointId, schema: resolved.app.schema, site_id: resolved.app.siteId, request_mode: resolved.app.requestMode};
    if (!state || typeof state !== 'object') throw new Error('Java did not return deployment identity');
    for (const [key, value] of Object.entries(expected)) {
        if ((state as Record<string, unknown>)[key] !== value) throw new Error(`Deployment target mismatch: ${key}; expected ${value}`);
    }
    if ((state as Record<string, unknown>).public_main !== (resolved.app.requestMode === 'www')) {
        throw new Error('Deployment target mismatch: public-main policy');
    }
}
