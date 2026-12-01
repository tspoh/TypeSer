import {readFileSync, realpathSync, statSync} from 'node:fs';
import path from 'node:path';

export function binaryHost(project, platform, version, checkout) {
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version))
        throw new Error('Expected an exact typeserHost version');
    const directory = checkout ? path.join(platform, 'dist') : path.join(project, 'node_modules/@typeser/java-host');
    const jar = path.join(directory, 'typeser-host.jar');
    const hint = checkout ? 'Run npm run build:host' : 'Run npm install --save-exact @typeser/java-host@' + version;
    if (!checkout) {
        const file = path.join(directory, 'package.json');
        if (!statSync(file, {throwIfNoEntry: false})?.isFile() || realpathSync(file) !== file) throw new Error(hint);
        const manifest = JSON.parse(readFileSync(file, 'utf8'));
        if (manifest.name !== '@typeser/java-host' || manifest.version !== version) throw new Error(hint);
    }
    if (!statSync(jar, {throwIfNoEntry: false})?.isFile() || realpathSync(jar) !== jar) throw new Error(hint);
    return jar;
}
