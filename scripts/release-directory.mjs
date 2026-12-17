import {existsSync, mkdirSync, realpathSync} from 'node:fs';
import path from 'node:path';

// A named set keeps locally rebuilt packages separate from earlier archives with the same versions.
export function releaseDirectory(root, set = process.env.TYPESER_RELEASE_SET) {
    if (set && !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(set)) throw new Error('Expected a simple release set name');
    let dir = realpathSync(root);
    for (const part of ['.local', 'npm-release', ...(set ? [set] : [])]) {
        dir = path.join(dir, part);
        if (!existsSync(dir)) mkdirSync(dir);
        if (realpathSync(dir) !== dir) throw new Error('Expected a physical release directory: ' + dir);
    }
    return dir;
}

export function releaseFile(directory, name) {
    const file = path.join(directory, name);
    if (path.basename(name) !== name || (process.env.TYPESER_RELEASE_SET && existsSync(file)))
        throw new Error('Choose a fresh release set for ' + name);
    return file;
}
