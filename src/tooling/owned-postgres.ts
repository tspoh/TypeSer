import {existsSync, readFileSync, readdirSync} from 'node:fs';
import * as path from 'node:path';
import {LauncherPaths, verifiedTools} from './launcher-paths.ts';
import {AppCatalog, registryDigest} from './app-catalog.ts';
import type {LauncherCoordinator} from './quick-start.ts';
import {ownedEnvironment} from './quick-start.ts';
import type {WorkerJob} from './launcher-process.ts';
import {readLocalDevSettings} from './local-settings.ts';

/** Explicit prepared intermediate target; never discovered from another checkout or server. */
export interface PreparedTarget {
    format: 2; root: string; host: '127.0.0.1'; port: number; database: string;
    owner: 'typeser_owner'; runtimeRole: 'r1_runtime'; dataDirectory: string; registrySha256: string;
}
interface ClusterRecord {
    format: 1; root: string; runId: string; target: PreparedTarget;
    phase: 'reserved' | 'initialized' | 'database_created' | 'ready'; systemIdentifier?: string; databaseOid?: string;
}

export function preparedTarget(paths: LauncherPaths): PreparedTarget {
    const target = paths.read<PreparedTarget>('.local/postgres/target.json');
    let catalog: AppCatalog;
    try { catalog = new AppCatalog(paths); }
    catch (cause) { throw new Error('prepared_target_invalid: invalid application registry', {cause}); }
    const source = catalog.combined;
    if (!target || typeof target !== 'object' || Array.isArray(target)
        || Object.keys(target).sort().join(',') !== 'dataDirectory,database,format,host,owner,port,registrySha256,root,runtimeRole'
        || target.format !== 2 || target.root !== paths.root || target.host !== '127.0.0.1'
        || typeof target.database !== 'string' || !/^[a-z_][a-z0-9_]{0,62}$/.test(target.database)
        || target.owner !== 'typeser_owner' || target.runtimeRole !== 'r1_runtime'
        || !Number.isSafeInteger(target.port) || target.port < 1024 || target.port > 65535
        || target.port === 5432 || target.dataDirectory !== paths.file('.local/postgres/data')
        || target.registrySha256 !== registryDigest(paths,source)
        || target.database !== source.registry.environments.dev?.database) throw new Error('prepared_target_invalid: expected a format-2 descriptor; no adoption or rewrite');
    return target;
}

/** Read-only: every path is checked before even an empty directory is accepted. */
export function assertNewCluster(paths: LauncherPaths, target: PreparedTarget): void {
    if (target.root !== paths.root || target.dataDirectory !== paths.file('.local/postgres/data')) throw new Error('prepared_target_invalid');
    paths.file('secrets'); paths.file('.local/postgres');
    if (existsSync(paths.file('.local/postgres/ownership.json'))) throw new Error('cluster_ownership_exists: no initialization was attempted');
    if (existsSync(target.dataDirectory) && readdirSync(target.dataDirectory).length) throw new Error('pgdata_not_empty: no initialization was attempted');
}

function record(paths: LauncherPaths, target: PreparedTarget): ClusterRecord | null {
    if (!existsSync(paths.file('.local/postgres/ownership.json'))) return null;
    const value = paths.read<ClusterRecord>('.local/postgres/ownership.json');
    if (value.format !== 1 || value.root !== paths.root || !/^[a-f0-9-]{36}$/.test(value.runId)
        || JSON.stringify(value.target) !== JSON.stringify(target) || value.phase !== 'ready'
        || !/^\d+$/.test(value.systemIdentifier ?? '') || !/^\d+$/.test(value.databaseOid ?? '')) throw new Error('partial_or_foreign_cluster: reconcile retained evidence; no reset or automatic retry');
    return value;
}

function postgresEnvironment(paths: LauncherPaths, tools: ReturnType<typeof verifiedTools>): NodeJS.ProcessEnv {
    const env = ownedEnvironment(paths, tools);
    env.PGHOST = '127.0.0.1'; env.PGPORT = String(preparedTarget(paths).port); env.PGUSER = 'typeser_owner';
    env.PGPASSFILE = paths.file('secrets/postgres.pgpass'); env.PGCONNECT_TIMEOUT = '5';
    env.LC_MESSAGES = 'C';
    return env;
}

export async function startOwnedPostgres(coordinator: LauncherCoordinator, portsFree: (ports: number[]) => Promise<void>): Promise<ClusterRecord> {
    const paths = coordinator.paths;
    const target = preparedTarget(paths);
    const tools = verifiedTools(paths);
    const settings = readLocalDevSettings(paths.root);
    if (settings.TYPESER_DATABASE_USER !== target.owner || settings.TYPESER_DATABASE_URL !== `jdbc:postgresql://${target.host}:${target.port}/${target.database}`) throw new Error('prepared_settings_mismatch');
    const old = record(paths, target);
    if (!old) assertNewCluster(paths,target);
    if (existsSync(paths.file('.local/postgres/data/postmaster.pid'))) throw new Error('pgdata_process_marker_exists: no adoption or initialization');
    await portsFree([target.port]);
    for (const file of ['secrets/postgres-initdb.pw','secrets/postgres.pgpass']) {
        if (!existsSync(paths.file(file))) throw new Error('prepared_secret_missing: run explicit managed settings setup');
    }
    const env = postgresEnvironment(paths,tools);
    const executable = (name: string) => paths.physical(path.join(tools.postgresql.directoryPath,'bin',name + '.exe'));
    const oneShot = async (label: string, name: string, args: string[]): Promise<string> => {
        const worker = await coordinator.add({label,executable:executable(name),args,cwd:paths.root,env,protocol:'exit'});
        if ((await worker.exit(60000)).code !== 0) throw new Error('postgres_bootstrap_failed: reconcile retained cluster and run logs; no automatic retry');
        return readFileSync(paths.file(coordinator.directory + '/' + label + '.stdout.log'),'utf8');
    };
    const value: ClusterRecord = old ?? {format:1, root:paths.root,runId:coordinator.runId,target,phase:'reserved'};
    const save = () => paths.updateRun('.local/postgres/ownership.json',value);
    if (!old) {
        paths.mkdir('.local/postgres');
        paths.writeNew('.local/postgres/ownership.json',value);
        await oneShot('postgres-initdb','initdb',['-D',target.dataDirectory,'--username=' + target.owner,'--pwfile=' + paths.file('secrets/postgres-initdb.pw'),
            '--auth-host=scram-sha-256','--auth-local=scram-sha-256','--encoding=UTF8','--no-locale',
            '-c','max_locks_per_transaction=128']);
    }
    const control = await oneShot('postgres-control','pg_controldata',['-D',target.dataDirectory]);
    const identifier = /^Database system identifier:\s*(\d+)\s*$/m.exec(control)?.[1];
    if (!identifier || old && identifier !== old.systemIdentifier) throw new Error('cluster_system_identifier_mismatch');
    value.systemIdentifier = identifier;
    if (!old) { value.phase = 'initialized'; save(); }
    const job: WorkerJob = {label:'postgres',executable:executable('postgres'),args:['-D',target.dataDirectory,'-h',target.host,'-p',String(target.port),'-c','lc_messages=C'],
        cwd:paths.root,env,protocol:'postgres',postgres:{controlExecutable:executable('pg_ctl'),dataDirectory:target.dataDirectory,systemIdentifier:identifier}};
    await coordinator.add(job);
    const query = (label: string, database: string, sql: string) => oneShot(label,'psql',['-X','-w','-qAt','-v','ON_ERROR_STOP=1','-d',database,'-c',sql]);
    const identity = (await query('postgres-live-identity','postgres',"SELECT system_identifier::text FROM pg_control_system();")).trim();
    if (identity !== identifier) throw new Error('connected_cluster_identity_mismatch');
    const roleSafety = (await query('postgres-role-safety','postgres',old
        ? "SELECT CASE WHEN NOT (rolsuper OR rolinherit OR rolcreaterole OR rolcreatedb OR rolcanlogin OR rolreplication OR rolbypassrls) AND pg_has_role(current_user,'r1_runtime','SET') THEN 'safe' ELSE 'unsafe' END FROM pg_roles WHERE rolname='r1_runtime';"
        : "SELECT CASE WHEN current_user='typeser_owner' AND NOT pg_is_in_recovery() THEN 'fresh_owner' ELSE 'unsafe' END;")).trim();
    if (roleSafety !== (old ? 'safe' : 'fresh_owner')) throw new Error('prepared_role_or_server_state_unsafe');
    if (!old) {
        await query('postgres-runtime-role','postgres',"CREATE ROLE r1_runtime NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS; GRANT r1_runtime TO typeser_owner WITH INHERIT FALSE; GRANT r1_runtime TO typeser_owner WITH SET TRUE;");
        await oneShot('postgres-createdb','createdb',['-w','--owner=' + target.owner,target.database]);
        value.databaseOid = (await query('postgres-database-identity',target.database,"SELECT oid::text FROM pg_database WHERE datname=current_database();")).trim();
        if (!/^\d+$/.test(value.databaseOid)) throw new Error('database_identity_missing');
        value.phase = 'database_created'; save();
        await oneShot('postgres-app-bootstrap','psql',['-X','-w','-v','ON_ERROR_STOP=1','-d',target.database,'-f',paths.file('src/sql/bootstrap/0100-app.sql')]);
        value.phase = 'ready'; save();
    } else {
        const actual = (await query('postgres-reuse-identity',target.database,"SELECT oid::text FROM pg_database WHERE datname=current_database();")).trim();
        if (actual !== old.databaseOid) throw new Error('database_identity_mismatch');
    }
    return value;
}
