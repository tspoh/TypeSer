import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {pipeline} from 'node:stream/promises';
import {Transform} from 'node:stream';
import {physicalPath} from './project.mjs';
import {downloadHosts, trustedFetch} from './install-versions.mjs';

export async function verifyArchive(file, expected) {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    if (hash.digest('hex') !== expected.toLowerCase()) throw new Error('Tool archive SHA-256 mismatch');
}

export async function installWindows(root, tool, artifact, checkBin) {
    const tools = physicalPath(path.join(root, '.local/toolchains'));
    mkdirSync(tools, {recursive: true});
    const target = physicalPath(path.join(tools, tool + '-' + artifact.sha256));
    function installedBin(directory) {
        const bin = checkBin(tool, physicalPath(path.join(directory, 'bin')));
        const command = tool === 'java' ? 'java.exe' : 'postgres.exe';
        const output = execFileSync(path.join(bin, command), ['--version'], {encoding: 'utf8', windowsHide: true});
        const version = tool === 'java' ? output.match(/\(build ([\d.+]+)/)?.[1] : output.match(/PostgreSQL\) ([\d.]+)/)?.[1];
        if (version !== artifact.version.split('-')[0]) throw new Error('Installed version differs from the saved tool artifact');
        return bin;
    }
    if (existsSync(target)) return installedBin(target);
    const work = mkdtempSync(path.join(tools, '.install-'));
    try {
        const archive = path.join(work, 'archive.zip');
        const response = await trustedFetch(artifact.url, downloadHosts(tool), AbortSignal.timeout(600000));
        let bytes = 0;
        const limit = new Transform({transform(chunk, encoding, callback) {
            bytes += chunk.length;
            callback(bytes > 1024 ** 3 ? new Error('Tool archive exceeds download limit') : null, chunk);
        }});
        await pipeline(response.body, limit, createWriteStream(archive, {flags: 'wx'}));
        await verifyArchive(archive, artifact.sha256);
        const stage = path.join(work, 'extracted');
        mkdirSync(stage);
        const script = fileURLToPath(new URL('../scripts/toolchains/extract-install.ps1', import.meta.url));
        execFileSync(path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
            ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, archive, stage, tool], {windowsHide: true});
        installedBin(stage);
        renameSync(stage, target);
        return path.join(target, 'bin');
    } finally { rmSync(physicalPath(work), {recursive: true, force: true}); }
}
