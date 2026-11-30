import {createHash} from 'node:crypto';
import * as path from 'node:path';
import {registryDigest, selectedSource, type RegistrySource} from './app-catalog.ts';
import {resolveApplication, type AppRegistry} from './app-registry.ts';
import type {LauncherPaths} from './launcher-paths.ts';

export type StartupAction = 'check' | 'settings' | 'build' | 'bootstrap' | 'start' | 'first-publication';
export interface StartupSelection {
    actions: StartupAction[];
    configurations: string[];
    tools: {node: string | null; java: string | null; maven: string | null};
    database: {host: 'localhost' | '127.0.0.1' | '::1'; port: number; name: string} | null;
}
export interface StartupScope {
    format: 1;
    root: string;
    environment: 'dev';
    registrySha256: string;
    configurations: string[];
    applications: string[];
    scopeId: string;
}
export interface SelectedBuildIntent {
    kind: 'selected-build-intent';
    scope: StartupScope;
    tools: {node: string; java: string; maven: string};
    npmCli: string;
    javascriptApplications: string[];
    java: {kind: 'full-source-maven'; goal: 'package'};
    providerValidation: 'not_run';
    database: 'not_used';
    settings: 'not_read';
    execution: 'not_run';
}

/** Strict existing four-field selection; parsing performs no tool execution or settings IO. */
export function parseStartupSelection(input: unknown, registry: AppRegistry): StartupSelection | null {
    if (input === null) return null;
    function fields(value: unknown, expected: string[]): Record<string, unknown> {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('selection_invalid');
        const actual = Object.keys(value);
        if (actual.length !== expected.length || !actual.every(key => expected.includes(key))) throw new Error('selection_invalid');
        return value as Record<string, unknown>;
    }
    function names(value: unknown, allowed: string[]): string[] {
        if (!Array.isArray(value) || !value.length || value.some(item => typeof item !== 'string' || !allowed.includes(item)) || new Set(value).size !== value.length) throw new Error('selection_invalid');
        return [...value];
    }
    function tool(value: unknown): string | null {
        if (value === null || value === '') return null;
        if (typeof value !== 'string' || !/^[A-Za-z]:[\\/]/.test(value) || /[\x00-\x1f]/.test(value)) throw new Error('selection_tool_invalid');
        if (value.split(/[\\/]/).some(part => part === '..')) throw new Error('selection_tool_invalid');
        return path.win32.resolve(value);
    }
    const selected = fields(input, ['actions','configurations','tools','database']);
    const actions = names(selected.actions, ['check','settings','build','bootstrap','start','first-publication']) as StartupAction[];
    const configurations = names(selected.configurations, Object.keys(registry.schemas).filter(name => registry.schemas[name].targets.dev)).sort();
    const selectedTools = fields(selected.tools, ['node','java','maven']);
    const tools = {node: tool(selectedTools.node), java: tool(selectedTools.java), maven: tool(selectedTools.maven)};
    let database: StartupSelection['database'] = null;
    if (selected.database !== null) {
        const value = fields(selected.database, ['host','port','name']);
        if (!['localhost','127.0.0.1','::1'].includes(String(value.host)) || typeof value.host !== 'string' || !Number.isSafeInteger(value.port) || Number(value.port) < 1 || Number(value.port) > 65535 || typeof value.name !== 'string' || !/^[a-z_][a-z0-9_]{0,62}$/.test(value.name)) throw new Error('selection_database_invalid');
        database = {host: value.host as NonNullable<StartupSelection['database']>['host'], port: value.port as number, name: value.name};
    }
    return {actions, configurations, tools, database};
}

export function parseRegisteredSelection(paths: LauncherPaths, input: unknown): StartupSelection | null {
    if (input === null) return null;
    if (!input || typeof input !== 'object' || !('configurations' in input) || !Array.isArray(input.configurations))
        throw new Error('selection_invalid');
    return parseStartupSelection(input, selectedSource(paths, input.configurations).registry);
}

function scopeForRegistry(paths: LauncherPaths, source: RegistrySource, configurations: readonly string[]): StartupScope {
    const {registry} = source;
    if (!Array.isArray(configurations) || !configurations.length || configurations.some(name => typeof name !== 'string' || !Object.hasOwn(registry.schemas,name))
        || new Set(configurations).size !== configurations.length) throw new Error('selected_configuration_invalid');
    const selected = [...configurations].sort();
    if (registry.environments.dev?.authoringProfile !== 'dev' || registry.environments.dev.runtimeProfile !== null) throw new Error('selected_environment_invalid');
    for (const configuration of selected) if (!registry.schemas[configuration]?.targets.dev) throw new Error('selected_configuration_invalid');
    const applications = Object.keys(registry.applications).filter(key => selected.includes(registry.applications[key].schema) && registry.applications[key].targets.dev).sort();
    for (const configuration of selected) if (!applications.some(key => registry.applications[key].schema === configuration)) throw new Error('selected_configuration_invalid');
    const identity = {format: 1 as const, root: paths.root, environment: 'dev' as const, registrySha256: registryDigest(paths, source), configurations: selected, applications};
    return {...identity, scopeId: createHash('sha256').update(JSON.stringify(identity)).digest('hex')};
}

/** Shared scope owner; it requires no tool paths or execution and grants no runtime authority. */
export function readStartupScope(paths: LauncherPaths, configurations: readonly string[]): StartupScope {
    return scopeForRegistry(paths,selectedSource(paths,configurations),configurations);
}

/** A build intent is not a run, verified provider, completed build or publication receipt. */
export function selectedBuildIntent(paths: LauncherPaths, input: unknown): SelectedBuildIntent | null {
    const selected = parseRegisteredSelection(paths, input);
    if (selected === null) return null;
    if (selected.actions.length !== 1 || selected.actions[0] !== 'build') throw new Error('selected_actions_not_implemented');
    function required(value: string | null): string {if (!value) throw new Error('selected_tool_required'); return value;}
    const tools = {node: required(selected.tools.node), java: required(selected.tools.java), maven: required(selected.tools.maven)};
    const source = selectedSource(paths,selected.configurations);
    const {registry} = source;
    const scope = scopeForRegistry(paths,source,selected.configurations);
    const javascriptApplications = scope.applications.filter(key => resolveApplication(registry,'dev',key).app.actions.includes('publish'));
    return {kind: 'selected-build-intent', scope, tools, npmCli: path.win32.join(path.win32.dirname(tools.node),'node_modules/npm/bin/npm-cli.js'), javascriptApplications,
        java: {kind: 'full-source-maven', goal: 'package'}, providerValidation: 'not_run', database: 'not_used', settings: 'not_read', execution: 'not_run'};
}

export function assertSelectedBuildIntentCurrent(paths: LauncherPaths, intent: SelectedBuildIntent): void {
    const current = selectedBuildIntent(paths, {actions: ['build'], configurations: intent.scope.configurations,
        tools: intent.tools, database: null});
    if (!current || !sameStartupScope(current.scope, intent.scope)
        || JSON.stringify(current.javascriptApplications) !== JSON.stringify(intent.javascriptApplications)
        || current.npmCli !== intent.npmCli || JSON.stringify(current.tools) !== JSON.stringify(intent.tools)) {
        throw new Error('selected_scope_drift');
    }
}

/** Scope identity check only. Artifact, tool and source validation remain mandatory receipt owners. */
export function sameStartupScope(expected: StartupScope, input: unknown): boolean {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
    const fields = ['format','root','environment','registrySha256','configurations','applications','scopeId'];
    const value = input as Record<string, unknown>;
    return Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value,key) && JSON.stringify(value[key]) === JSON.stringify(expected[key as keyof StartupScope]));
}
