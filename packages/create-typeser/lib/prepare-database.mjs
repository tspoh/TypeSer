import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync, readFileSync, realpathSync, unlinkSync, writeFileSync} from 'node:fs';
import path from 'node:path';

function privateFile(root, contents, action) {
    const directory = path.join(root, 'secrets');
    if (realpathSync(directory) !== directory) throw new Error('Expected the project secrets directory');
    const file = path.join(directory, 'setup-' + randomUUID());
    writeFileSync(file, contents, {flag: 'wx', mode: 0o600});
    try { return action(file); } finally { unlinkSync(file); }
}

/** The bootstrap is only run on the cluster owned by this project. */
export function prepareDatabase(root, plan, {dataPath, pgProgram, startDatabase, stopDatabase}) {
    const secret = JSON.parse(readFileSync(path.join(root, 'secrets/dev-secrets.json'), 'utf8'));
    const password = secret.TYPESER_DATABASE_PASSWORD;
    const data = dataPath(root);
    if (plan.mode === 'new' && !existsSync(path.join(data, 'PG_VERSION'))) {
        if (existsSync(data)) throw new Error('The data directory is incomplete. Choose a fresh project directory.');
        privateFile(root, password + '\n', file => {
            execFileSync(pgProgram(root, plan, 'initdb'), ['-D', data, '-U', plan.user, '--pwfile=' + file,
                '--auth=scram-sha-256', '--encoding=UTF8', '--locale=C', '--locale-provider=builtin', '--builtin-locale=C.UTF-8',
                '-c', 'listen_addresses=127.0.0.1', '-c', 'unix_socket_directories=', '-c', 'port=' + plan.port],
            {windowsHide: true, stdio: 'inherit'});
        });
    }
    const started = startDatabase(root, plan);
    try {
        const escape = value => String(value).replaceAll('\\', '\\\\').replaceAll(':', '\\:');
        const line = [escape(plan.host), plan.port, '*', escape(plan.user), escape(password)].join(':') + '\n';
        privateFile(root, line, file => {
            function sql(database, args) {
                const env = {...process.env, PGPASSFILE: file, PGCONNECT_TIMEOUT: '5', PGCLIENTENCODING: 'UTF8'};
                for (const key of ['PGPASSWORD', 'PGHOSTADDR', 'PGSERVICE', 'PGOPTIONS']) delete env[key];
                return execFileSync(pgProgram(root, plan, 'psql'), ['-X', '-w', '-qAt', '-v', 'ON_ERROR_STOP=1',
                    '-h', plan.host, '-p', String(plan.port), '-U', plan.user, '-d', database, ...args],
                {env, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']}).trim();
            }
            const prepared = db => sql(db, ['-c', "SELECT to_regclass('app.entity_schema') IS NOT NULL"]) === 't';
            if (plan.mode === 'existing') {
                if (sql(plan.database, ['-c', "SELECT current_setting('server_version_num')::int >= 180000 AND NOT pg_is_in_recovery()"]) !== 't'
                    || !prepared(plan.database) || sql(plan.database, ['-c', "SELECT pg_has_role(current_user,'r1_runtime','SET')"]) !== 't')
                    throw new Error('Select a prepared, writable TypeSer development database with PostgreSQL 18+ and SET access to r1_runtime.');
                return;
            }
            const ownDirectory = sql('postgres', ['-c', 'SHOW data_directory']);
            if (path.relative(data, realpathSync(ownDirectory)) !== '') throw new Error('PostgreSQL is serving a different data directory.');
            if (sql('postgres', ['-c', "SELECT EXISTS (SELECT FROM pg_roles WHERE rolname = 'r1_runtime')"]) !== 't') {
                sql('postgres', ['-c', 'CREATE ROLE r1_runtime NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS']);
            }
            if (!/^[a-z][a-z0-9_]{0,62}$/.test(plan.database)) throw new Error('Invalid project database name');
            if (sql('postgres', ['-c', "SELECT EXISTS (SELECT FROM pg_database WHERE datname = '" + plan.database + "')"]) !== 't')
                sql('postgres', ['-c', 'CREATE DATABASE "' + plan.database + '"']);
            if (!prepared(plan.database)) sql(plan.database, ['-f', path.join(root, 'node_modules/typeser/src/sql/bootstrap/0100-app.sql')]);
        });
        return started;
    } catch (error) {
        if (started) stopDatabase(root, plan);
        throw error;
    }
}
