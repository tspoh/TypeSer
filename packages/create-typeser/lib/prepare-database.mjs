import {execFileSync} from 'node:child_process';
import {createHash, createHmac, pbkdf2Sync, randomBytes, randomUUID} from 'node:crypto';
import {existsSync, readFileSync, realpathSync, unlinkSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

function privateFile(root, contents, action) {
    const directory = path.join(root, 'secrets');
    if (realpathSync(directory) !== directory) throw new Error('Expected the project secrets directory');
    const file = path.join(directory, 'setup-' + randomUUID());
    writeFileSync(file, contents, {flag: 'wx', mode: 0o600});
    try { return action(file); } finally { unlinkSync(file); }
}

function passLine(plan, user, password) {
    const escape = value => String(value).replaceAll('\\', '\\\\').replaceAll(':', '\\:');
    return [escape(plan.host), plan.port, '*', escape(user), escape(password)].join(':') + '\n';
}

function psql(program, plan, user, database, args, credentials) {
    const env = {...process.env, PGCONNECT_TIMEOUT: '5', PGCLIENTENCODING: 'UTF8'};
    for (const key of Object.keys(env)) {
        if (['PGPASSWORD', 'PGPASSFILE', 'PGHOSTADDR', 'PGSERVICE', 'PGOPTIONS'].includes(key.toUpperCase())) delete env[key];
    }
    return execFileSync(program, ['-X', '-w', '-qAt', '-v', 'ON_ERROR_STOP=1',
        '-h', plan.host, '-p', String(plan.port), '-U', user, '-d', database, ...args],
    {env: {...env, ...credentials}, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']}).trim();
}

// The generated application password is ASCII. Only its PostgreSQL SCRAM verifier enters role DDL.
function scramVerifier(password) {
    const salt = randomBytes(16);
    const iterations = 4096;
    const salted = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
    const key = label => createHmac('sha256', salted).update(label).digest();
    const stored = createHash('sha256').update(key('Client Key')).digest('base64');
    return 'SCRAM-SHA-256$' + iterations + ':' + salt.toString('base64') + '$' + stored + ':' + key('Server Key').toString('base64');
}

export function prepareDatabase(root, plan, {dataPath, pgProgram, startDatabase, stopDatabase}, adminPassword, databaseOwner) {
    const secret = JSON.parse(readFileSync(path.join(root, 'secrets/dev-secrets.json'), 'utf8'));
    const password = secret.TYPESER_DATABASE_PASSWORD;
    const program = pgProgram(root, plan, 'psql');
    if (plan.provisionId) {
        if (plan.mode !== 'existing' || !['localhost', '127.0.0.1', '::1'].includes(plan.host) || typeof adminPassword !== 'string')
            throw new Error('Provisioning requires a local PostgreSQL server and an administrator login.');
        const user = plan.adminUser ?? 'postgres';
        const provision = credentials => psql(program, plan, user, 'postgres', ['-v', 'database=' + plan.database, '-v', 'owner=' + plan.user,
            '-v', 'setup_id=' + plan.provisionId, '-f', fileURLToPath(new URL('./provision-server.sql', import.meta.url))],
            {...credentials, TYPESER_SETUP_VERIFIER: scramVerifier(password)});
        try {
            if (adminPassword) privateFile(root, passLine(plan, user, adminPassword), file => provision({PGPASSFILE: file}));
            else provision({});
        } catch (error) {
            if (plan.attached) {
                const stderr = String(error?.stderr ?? error?.message ?? '');
                const conflict = /Database "([^"]+)" already exists/.exec(stderr);
                if (conflict) {
                    throw new Error(
                        'Database "' + conflict[1] + '" already exists on the PostgreSQL server. ' +
                        'The database name is fixed by typeser-apps.json; choose mode "new" or "existing" during initial --setup in a clone without .local.'
                    );
                }
            }
            throw error;
        }
    }
    const data = plan.mode === 'new' ? dataPath(root) : undefined;
    if (plan.mode === 'new' && !existsSync(path.join(data, 'PG_VERSION'))) {
        if (existsSync(data)) throw new Error('The data directory is incomplete. Choose a fresh project directory.');
        privateFile(root, password + '\n', file => {
            execFileSync(pgProgram(root, plan, 'initdb'), ['-D', data, '-U', plan.user, '--pwfile=' + file,
                '--auth=scram-sha-256', '--encoding=UTF8', '--locale=C', '--locale-provider=builtin', '--builtin-locale=C.UTF-8',
                '-c', 'listen_addresses=127.0.0.1', '-c', 'unix_socket_directories=', '-c', 'port=' + plan.port,
                '-c', 'max_locks_per_transaction=128'],
            {windowsHide: true, stdio: 'inherit'});
        });
    }
    const started = startDatabase(root, plan, databaseOwner);
    try {
        privateFile(root, passLine(plan, plan.user, password), file => {
            function sql(database, args) {
                return psql(program, plan, plan.user, database, args, {PGPASSFILE: file});
            }
            const prepared = db => sql(db, ['-c', "SELECT to_regclass('app.entity_schema') IS NOT NULL"]) === 't';
            if (plan.provisionId) {
                if (!prepared(plan.database)) sql(plan.database, ['-f', path.join(root, 'node_modules/typeser/src/sql/bootstrap/0100-app.sql')]);
                return;
            }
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
        if (started) stopDatabase(root, plan, databaseOwner);
        throw error;
    }
}
