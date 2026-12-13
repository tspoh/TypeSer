import {existsSync, lstatSync, readFileSync, realpathSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';

function installedHostDirectory(project, name) {
    const require = createRequire(path.resolve(project, 'package.json'));
    // Use Node's project lookup order and keep the unresolved paths for the physical-file checks.
    for (const modules of require.resolve.paths(name)) {
        const relative = path.relative(path.dirname(modules), project);
        if (!path.isAbsolute(modules) || path.basename(modules) !== 'node_modules' ||
            path.isAbsolute(relative) || relative === '..' || relative.startsWith('..' + path.sep)) continue;
        const directory = path.join(modules, name);
        if (lstatSync(directory, {throwIfNoEntry: false})) return directory;
    }
    return null;
}

function physicalFile(file) {
    return lstatSync(file, {throwIfNoEntry: false})?.isFile() && realpathSync(file) === file;
}

export function binaryHost(project, platform, version, checkout, {optional = false} = {}) {
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version))
        throw new Error('Expected an exact typeserHost version');
    const name = '@typeser/java-host';
    const directory = checkout ? path.join(platform, 'dist') : installedHostDirectory(project, name);
    const jar = directory && path.join(directory, 'typeser-host.jar');
    const hint = checkout ? 'Run npm run build:host' : 'Run npm install --save-exact ' + name + '@' + version;
    if (optional && (!jar || !existsSync(jar))) return null;
    if (!jar || !physicalFile(jar)) throw new Error(hint);
    if (!checkout) {
        const file = path.join(directory, 'package.json');
        if (!physicalFile(file)) throw new Error(hint);
        const manifest = JSON.parse(readFileSync(file, 'utf8'));
        if (manifest.name !== name || manifest.version !== version) throw new Error(hint);
    }
    return jar;
}
