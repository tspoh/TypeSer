import {execFileSync, spawnSync} from 'node:child_process';
import {existsSync, readFileSync, realpathSync} from 'node:fs';
import path from 'node:path';

export function settings(root) {
    return JSON.parse(readFileSync(path.join(root, '.local/create-typeser.json'), 'utf8'));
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

function clusterRunning(root, plan) {
    const result = spawnSync(pgProgram(root, plan, 'pg_ctl'), ['-D', dataPath(root), 'status'], {windowsHide: true, stdio: 'ignore'});
    if (result.error) throw result.error;
    if (result.status === 0) return true;
    if (result.status === 3) return false;
    throw new Error('pg_ctl could not inspect the project cluster');
}

export function startDatabase(root, plan) {
    if (plan.mode === 'existing' || clusterRunning(root, plan)) return false;
    execFileSync(pgProgram(root, plan, 'pg_ctl'), ['-D', dataPath(root), '-l', path.join(root, '.local/postgres.log'), '-w', 'start'],
        {windowsHide: true, stdio: 'inherit'});
    return true;
}

export function stopDatabase(root, plan) {
    if (plan.mode === 'new' && clusterRunning(root, plan)) {
        execFileSync(pgProgram(root, plan, 'pg_ctl'), ['-D', dataPath(root), '-m', 'fast', '-w', 'stop'], {windowsHide: true, stdio: 'inherit'});
    }
}
