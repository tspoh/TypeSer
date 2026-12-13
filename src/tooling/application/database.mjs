import {execFileSync, spawnSync} from 'node:child_process';
import {existsSync, lstatSync, readFileSync, realpathSync} from 'node:fs';
import path from 'node:path';
import {startWindowsPostgres, stopWindowsPostgres} from './windows-postgres.mjs';

export function settings(root) {
    const planPath = path.join(root, '.local/create-typeser.json');
    let raw;
    try {
        raw = readFileSync(planPath, 'utf8');
    } catch (error) {
        if (error?.code === 'ENOENT') {
            const localInfo = lstatSync(path.join(root, '.local'), {throwIfNoEntry: false});
            if (!localInfo) {
                throw new Error(
                    'Local development setup is missing (.local/create-typeser.json). ' +
                    'Run "npm create typeser . -- --setup" (in Windows PowerShell use "npm.cmd create typeser . -- --setup") ' +
                    'to configure JDK, PostgreSQL and database settings.'
                );
            }
            throw new Error(
                'Missing local setup plan: .local/create-typeser.json was not found inside the existing .local directory ' +
                '(--setup skips setup when .local already exists).'
            );
        }
        throw error;
    }
    return JSON.parse(raw);
}

export function pgProgram(root, plan, name) {
    return path.resolve(root, plan.pgBin, process.platform === 'win32' ? name + '.exe' : name);
}

export function dataPath(root) {
    const local = path.join(root, '.local');
    const data = path.join(local, 'pgdata');
    if (realpathSync(local) !== local || (existsSync(data) && realpathSync(data) !== data))
        throw new Error('The project database must be a physical directory under .local');
    return data;
}

function clusterRunning(control, data) {
    const result = spawnSync(control, ['-D', data, 'status'], {windowsHide: true, stdio: 'ignore'});
    if (result.error) throw result.error;
    if (result.status === 0) return true;
    if (result.status === 3) return false;
    throw new Error('pg_ctl could not inspect the project cluster');
}

export function startDatabase(root, plan, owner) {
    if (plan.mode === 'existing') return false;
    const data = dataPath(root);
    const control = pgProgram(root, plan, 'pg_ctl');
    const running = clusterRunning(control, data);
    if (process.platform === 'win32') {
        return startWindowsPostgres({postgres: pgProgram(root, plan, 'postgres'), control, data, port: Number(plan.port)}, running, owner);
    }
    if (running) return false;
    execFileSync(control, ['-D', data, '-l', path.join(root, '.local/postgres.log'), '-w', 'start'],
        {windowsHide: true, stdio: 'inherit'});
    return true;
}

export function stopDatabase(root, plan, owner) {
    if (plan.mode !== 'new') return;
    const data = dataPath(root);
    const control = pgProgram(root, plan, 'pg_ctl');
    if (process.platform === 'win32' && owner) {
        stopWindowsPostgres(control, data, owner);
        return;
    }
    if (!clusterRunning(control, data)) return;
    execFileSync(control, ['-D', data, '-m', 'fast', '-w', 'stop'], {windowsHide: true, stdio: 'inherit'});
}
