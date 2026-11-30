import {createHash} from 'node:crypto';
import type {LauncherPaths} from './launcher-paths.ts';
import {AppCatalog, selectedSource} from './app-catalog.ts';
import {resolveApplication} from './app-registry.ts';
import {parseRegisteredSelection,readStartupScope,sameStartupScope,type StartupScope,type StartupSelection} from './startup-selection.ts';

export type RuntimeAction = 'check' | 'settings' | 'build' | 'bootstrap' | 'start' | 'first-publication';
export interface RuntimeRunScope {
    format: 1; kind: 'selected-runtime-scope'; runId: string; scope: StartupScope;
    database: {host: 'localhost' | '127.0.0.1' | '::1';port: number;name: string} | null; runScopeId: string;
}
export interface RuntimeActionRequest {
    format: 1; kind: 'selected-runtime-action'; requestId: string; run: RuntimeRunScope;
    actions: RuntimeAction[]; actionId: string;
}

export interface RuntimeRequestId {
    action: RuntimeAction; requestId: string;
}

/** Registry-reading preparation only: no private settings, tools, keys, leases or execution. */
export function runtimeSelectionRequests(paths: LauncherPaths,input: StartupSelection | null,runId: string,
                                         requestIds: readonly RuntimeRequestId[]): RuntimeActionRequest[] {
    const selected = parseRegisteredSelection(paths,input);
    if (!Array.isArray(requestIds)) throw new Error('runtime_request_pairs_invalid');
    if (selected === null) {
        if (requestIds.length !== 0) throw new Error('runtime_request_pairs_invalid');
        return [];
    }
    const ids = new Map<RuntimeAction,string>(),usedIds = new Set<string>();
    for (const pair of requestIds) {
        if (!pair || typeof pair !== 'object' || Array.isArray(pair)
            || Object.keys(pair).length !== 2 || !Object.keys(pair).every(key => ['action','requestId'].includes(key))
            || !selected.actions.includes(pair.action) || !uuid(pair.requestId)
            || ids.has(pair.action) || usedIds.has(pair.requestId)) throw new Error('runtime_request_pairs_invalid');
        ids.set(pair.action,pair.requestId);usedIds.add(pair.requestId);
    }
    if (ids.size !== selected.actions.length) throw new Error('runtime_request_pairs_invalid');
    const run = runtimeRunScope(paths,{runId,configurations:selected.configurations,database:selected.database});
    const order: RuntimeAction[] = ['check','settings','build','bootstrap','start','first-publication'];
    return order.filter(action => selected.actions.includes(action))
        .map(action => runtimeActionRequest(paths,run,ids.get(action)!,[action]));
}

function fields(value: unknown,names: string[]): Record<string,unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== names.length
        || !Object.keys(value).every(key => names.includes(key))) throw new Error('runtime_intent_invalid');
    return value as Record<string,unknown>;
}
function uuid(value: unknown): value is string {
    return typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
}
function identity(value: unknown): string {return createHash('sha256').update(JSON.stringify(value)).digest('hex');}

/** Stable proposed run identity. Actions and the build-run ID are intentionally separate. */
export function runtimeRunScope(paths: LauncherPaths,input: unknown): RuntimeRunScope {
    const value = fields(input,['runId','configurations','database']);
    if (!uuid(value.runId)) throw new Error('runtime_run_invalid');
    if (!Array.isArray(value.configurations)) throw new Error('selected_configuration_invalid');
    let database: RuntimeRunScope['database'] = null;
    if (value.database !== null) {
        const db = fields(value.database,['host','port','name']);
        if (typeof db.host !== 'string' || !['localhost','127.0.0.1','::1'].includes(db.host)
            || !Number.isSafeInteger(db.port) || Number(db.port) < 1 || Number(db.port) > 65535
            || typeof db.name !== 'string' || !/^[a-z_][a-z0-9_]{0,62}$/.test(db.name)) throw new Error('runtime_database_invalid');
        database = {host:db.host as NonNullable<RuntimeRunScope['database']>['host'],port:db.port as number,name:db.name};
    }
    const valueToHash = {format:1 as const,kind:'selected-runtime-scope' as const,runId:value.runId,
        scope:readStartupScope(paths,value.configurations as string[]),database};
    return {...valueToHash,runScopeId:identity(valueToHash)};
}

export function assertRuntimeRunScope(paths: LauncherPaths,input: unknown,expectedRunId: string): RuntimeRunScope {
    const value = fields(input,['format','kind','runId','scope','database','runScopeId']);
    const scope = fields(value.scope,['format','root','environment','registrySha256','configurations','applications','scopeId']);
    if (value.runId !== expectedRunId) throw new Error('runtime_run_mismatch');
    const expected = runtimeRunScope(paths,{runId:value.runId,configurations:scope.configurations,database:value.database});
    if (!sameStartupScope(expected.scope,scope)) throw new Error('runtime_scope_mismatch');
    if (value.format !== 1 || value.kind !== 'selected-runtime-scope' || value.runScopeId !== expected.runScopeId) throw new Error('runtime_run_scope_identity_mismatch');
    return expected;
}

/** One explicit dev action request. This constructs no process or execution framework. */
export function runtimeActionRequest(paths: LauncherPaths,runInput: RuntimeRunScope,requestId: string,actionsInput: unknown): RuntimeActionRequest {
    const run = assertRuntimeRunScope(paths,runInput,runInput.runId);
    if (!uuid(requestId)) throw new Error('runtime_request_invalid');
    const ordered: RuntimeAction[] = ['check','settings','build','bootstrap','start','first-publication'];
    if (!Array.isArray(actionsInput) || !actionsInput.length || actionsInput.some(action => !ordered.includes(action))
        || new Set(actionsInput).size !== actionsInput.length) throw new Error('runtime_actions_invalid');
    const actions = ordered.filter(action => (actionsInput as string[]).includes(action));
    const data = {format:1 as const,kind:'selected-runtime-action' as const,requestId,runScopeId:run.runScopeId,actions};
    return {format:1,kind:'selected-runtime-action',requestId,run,actions,actionId:identity(data)};
}

export function assertRuntimeActionRequest(paths: LauncherPaths,input: unknown,expectedRunId: string): RuntimeActionRequest {
    const value = fields(input,['format','kind','requestId','run','actions','actionId']);
    const run = assertRuntimeRunScope(paths,value.run,expectedRunId);
    const expected = runtimeActionRequest(paths,run,value.requestId as string,value.actions);
    if (value.format !== 1 || value.kind !== 'selected-runtime-action' || value.actionId !== expected.actionId
        || JSON.stringify(value.actions) !== JSON.stringify(expected.actions)) throw new Error('runtime_action_identity_mismatch');
    return expected;
}

/** Resolve the configurator and its configuration's primary runtime. */
export function firstPublicationDestinations(paths: LauncherPaths,run: RuntimeRunScope) {
    assertRuntimeRunScope(paths,run,run.runId);const registry = selectedSource(paths,run.scope.configurations).registry;
    return run.scope.configurations.map(schema => {
        const dbaKey = schema+'.dba',applicationKey = registry.schemas[schema].primaryApplication ?? schema+'.app';
        if (!Object.hasOwn(registry.applications,dbaKey) || !Object.hasOwn(registry.applications,applicationKey)) throw new Error('first_start_destination_contract_mismatch');
        const dba = resolveApplication(registry,'dev',dbaKey),app = resolveApplication(registry,'dev',applicationKey);
        const configurators = run.scope.applications.filter(key => registry.applications[key].schema === schema
            && registry.applications[key].requestMode === 'dba' && resolveApplication(registry,'dev',key).target.profiles.includes('dev'));
        if (configurators.length !== 1 || configurators[0] !== dbaKey || dba.app.schema !== schema || app.app.schema !== schema
            || !run.scope.applications.includes(applicationKey)) throw new Error('first_start_destination_contract_mismatch');
        return {schema,configurator:dbaKey,application:applicationKey};
    });
}

/** Staged source projection only. No active context, action execution, settings IO or SQL. */
export function runtimeActivationPlan(paths: LauncherPaths,input: RuntimeActionRequest) {
    const request = assertRuntimeActionRequest(paths,input,input.run.runId),run = request.run;
    const catalog = new AppCatalog(paths), selected = catalog.selected(run.scope.configurations), registry = selected.registry;
    const applications = run.scope.applications.filter(key => resolveApplication(registry,'dev',key).target.profiles.includes('dev'));
    const ids = applications.map(key => resolveApplication(registry,'dev',key).target.entryPointId).sort((a,b) => a-b);
    const bootstrap = request.actions.includes('bootstrap');
    return {scopeId:run.scope.scopeId,runScopeId:run.runScopeId,actionId:request.actionId,runId:run.runId,
        configurations:run.scope.configurations,applications:run.scope.applications,
        ...catalog.registrations(run.scope.environment),
        activeEntryIds:[0,...ids],requiredSchemaIds:run.scope.configurations,requiredEntryIds:[0,...ids],
        permittedInsertSchemaIds:bootstrap?run.scope.configurations:[],permittedInsertEntryIds:bootstrap?[0,...ids]:[],
        configurationBootstrapScope:bootstrap?run.scope.configurations:[],
        destinations:request.actions.includes('first-publication')?firstPublicationDestinations(paths,run):[],
        nodeApplications:applications.filter(key => registry.applications[key].actions.includes('start')),
        browserBuilds:applications.filter(key => registry.applications[key].actions.includes('publish')),
        requiresDatabaseSelection:request.actions.some(action => ['check','settings','bootstrap','start','first-publication'].includes(action)),
        requiresDatabaseConnection:request.actions.some(action => ['check','bootstrap','start','first-publication'].includes(action)),databaseSelected:run.database !== null,
        startupSchemaMode:'require-existing' as const,refreshSchemaMode:'require-existing' as const,
        requested:{check:request.actions.includes('check'),settings:request.actions.includes('settings'),build:request.actions.includes('build'),
            bootstrap,start:request.actions.includes('start'),firstPublication:request.actions.includes('first-publication')},
        execution:'not_implemented' as const,quickStartReady:false as const};
}

export function assertScopeObservation(run: RuntimeRunScope,input: unknown): void {
    const value = fields(input,['runId','runScopeId','scopeId','registrySha256','configurations']);
    if (value.runId !== run.runId || value.runScopeId !== run.runScopeId || value.scopeId !== run.scope.scopeId
        || value.registrySha256 !== run.scope.registrySha256 || JSON.stringify(value.configurations) !== JSON.stringify(run.scope.configurations)) throw new Error('runtime_observation_mismatch');
}
