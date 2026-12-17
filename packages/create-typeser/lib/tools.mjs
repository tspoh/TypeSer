import {execFileSync, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

function executable(name) {
    return process.platform === 'win32' ? name + '.exe' : name;
}

function probe(program, args) {
    try {
        return execFileSync(program, args, {encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: 8000}).trim();
    } catch { return ''; }
}

function compatibleBin(tool, directory, clientOnly = false, preview = false) {
    if (!directory) return;
    for (const bin of [directory, path.join(directory, 'bin')]) {
        if (!existsSync(path.join(bin, executable(tool === 'java' ? 'javac' : clientOnly ? 'psql' : 'postgres')))) continue;
        if (tool === 'java') {
            const java = path.join(bin, executable('java'));
            const javac = path.join(bin, executable('javac'));
            const real = realpathSync(javac);
            if (process.platform === 'darwin' && real === '/usr/bin/javac') continue;
            if (preview) {
                const release = path.resolve(path.dirname(real), '..', 'release');
                if (existsSync(path.join(path.dirname(real), executable('java'))) && existsSync(release) &&
                    /^JAVA_VERSION="2[1-6](?:\.|")/m.test(readFileSync(release, 'utf8'))) return path.dirname(real);
                continue;
            }
            if (/^(?:openjdk|java) 2[1-6]\b/i.test(probe(java, ['--version'])) && /^javac 2[1-6]\b/.test(probe(javac, ['--version'])))
                return path.dirname(real);
        } else {
            const commands = clientOnly ? ['psql'] : ['postgres', 'initdb', 'pg_ctl', 'psql'];
            if (commands.every(name => Number(probe(path.join(bin, executable(name)), ['--version']).match(/PostgreSQL\) (\d+)/)?.[1]) >= 18))
                return path.dirname(realpathSync(path.join(bin, executable(clientOnly ? 'psql' : 'postgres'))));
        }
    }
}

export function detectedBin(tool, {preview = false} = {}) {
    const directories = tool === 'java' ? [process.env.JAVA_HOME] : [probe('pg_config', ['--bindir'])];
    if (process.platform === 'darwin') {
        for (const prefix of [probe('brew', ['--prefix']), '/opt/homebrew', '/usr/local'].filter(Boolean))
            for (const formula of tool === 'java' ? ['openjdk@25','openjdk@26','openjdk@21','openjdk'] : ['postgresql@19','postgresql@18'])
                directories.push(path.join(prefix, 'opt', formula, 'bin'));
        if (tool === 'java') {
            for (const version of ['26', '25', '24', '23', '22', '21']) directories.push(probe('/usr/libexec/java_home', ['-v', version]));
            const homes = '/Library/Java/JavaVirtualMachines';
            if (existsSync(homes)) for (const jdk of readdirSync(homes)) directories.push(path.join(homes, jdk, 'Contents/Home/bin'));
        }
    }
    directories.push(...(process.env.PATH ?? '').split(path.delimiter).filter(Boolean));
    if (tool === 'postgresql' && process.platform === 'win32' && process.env.ProgramFiles) {
        for (const major of [19, 18]) directories.push(path.join(process.env.ProgramFiles, 'PostgreSQL', String(major)));
    }
    if (tool === 'postgresql' && process.platform === 'linux') {
        for (const major of [19, 18]) directories.push('/usr/lib/postgresql/' + major + '/bin');
    }
    for (const directory of new Set(directories)) {
        const bin = compatibleBin(tool, directory, false, preview);
        if (bin) return bin;
    }
}

export function selectedBin(tool, value, clientOnly = false) {
    if (value === 'install') {
        if (process.platform === 'darwin') throw new Error('Install openjdk@21 and postgresql@18 with Homebrew, then select their directories.');
        return value;
    }
    const bin = compatibleBin(tool, path.resolve(value), clientOnly);
    if (!bin) throw new Error('Expected a JDK 21–26 or a PostgreSQL 18+ installation in the selected ' + tool + ' directory.');
    return bin;
}

async function linuxTool(root, tool, artifact) {
    const checksums = {x64: ['64', '701f39c06f8e6a670a0e186c8479b9e5c0502a2f0cda6cef65d83bdd2875e8bd'],
        arm64: ['aarch64', '3bb56786e21b9b24024f599fe9185b4a59dc3f9f59937a42311ee583adbbb23c']};
    const [arch, checksum] = checksums[process.arch];
    const {physicalPath} = await import('./project.mjs');
    const tools = physicalPath(path.join(root, '.local/toolchains'));
    const prefix = physicalPath(path.join(tools, tool + '-' + artifact.sha256));
    const existing = compatibleBin(tool, prefix);
    function checkRecord() {
        const name = (tool === 'java' ? 'openjdk' : 'postgresql') + '-' + artifact.version + '-' + artifact.build + '.json';
        const record = JSON.parse(readFileSync(physicalPath(path.join(prefix, 'conda-meta', name)), 'utf8'));
        if (record.sha256 !== artifact.sha256) throw new Error('Installed conda package differs from the saved SHA-256');
    }
    if (existing) { checkRecord(); return existing; }
    const manager = path.join(tools, 'micromamba');
    mkdirSync(tools, {recursive: true});
    if (!existsSync(manager)) {
        const response = await fetch('https://github.com/mamba-org/micromamba-releases/releases/download/2.10.0-0/micromamba-linux-' + arch,
            {signal: AbortSignal.timeout(120000)});
        if (!response.ok) throw new Error('Micromamba download failed with HTTP ' + response.status);
        const contents = Buffer.from(await response.arrayBuffer());
        if (createHash('sha256').update(contents).digest('hex') !== checksum) throw new Error('Micromamba checksum mismatch');
        writeFileSync(manager + '.partial', contents, {mode: 0o700});
        renameSync(manager + '.partial', manager);
    }
    if (createHash('sha256').update(readFileSync(manager)).digest('hex') !== checksum) throw new Error('Micromamba checksum mismatch');
    chmodSync(manager, 0o700);
    execFileSync(manager, ['--no-rc', 'create', '--yes', '--override-channels', '-c', 'conda-forge', '-p', prefix,
        artifact.spec + '[sha256=' + artifact.sha256 + ']'], {
        env: {...process.env, MAMBA_ROOT_PREFIX: path.join(tools, 'mamba')}, stdio: 'inherit',
    });
    checkRecord();
    return path.join(prefix, 'bin');
}

export async function resolveTool(root, tool, selection, clientOnly = false, savedArtifact) {
    if (selection !== 'install') return selectedBin(tool, selection, clientOnly);
    if (process.platform === 'darwin') {
        const installed = detectedBin(tool);
        if (installed) return installed;
        throw new Error('Install openjdk@21 and postgresql@18 with Homebrew, then rerun the initializer in this project.');
    }
    console.log('Preparing project-local ' + tool + '...');
    const {validateArtifact, verifiedArtifact} = await import('./install-versions.mjs');
    const artifact = validateArtifact(tool, savedArtifact ?? verifiedArtifact(tool), process.platform, process.arch);
    let bin;
    if (process.platform === 'win32' && process.arch === 'x64') {
        const current = verifiedArtifact(tool);
        if (artifact.channel === 'latest' || artifact.version !== current.version || artifact.sha256 !== current.sha256 || artifact.url !== current.url) {
            const {installWindows} = await import('./windows-install.mjs');
            return installWindows(root, tool, artifact, selectedBin);
        }
        const script = fileURLToPath(new URL('../scripts/toolchains/checkout.ps1', import.meta.url));
        const manifest = JSON.parse(readFileSync(path.join(path.dirname(script), 'windows-x64.json'), 'utf8'));
        const pin = manifest.tools.find(item => item.id === tool);
        const shell = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
        const child = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script,
            'prepare', '-Tool', tool, '-ApplicationRoot', root, '-Json'], {windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']});
        if (child.error) throw child.error;
        const report = JSON.parse(child.stdout);
        if (child.status !== 0 || !report.tools?.some(item => item.id === tool && item.state === 'verified'))
            throw new Error(report.message || 'Could not prepare ' + tool);
        bin = path.join(root, '.local/toolchains', pin.directory, 'bin');
        console.log('Using ' + tool + ' ' + pin.runtimeVersion + ' from ' + bin);
    } else if (process.platform === 'linux' && ['x64', 'arm64'].includes(process.arch)) {
        bin = await linuxTool(root, tool, artifact);
    } else {
        throw new Error('Automatic installation supports Windows x64 and Linux x64/arm64. Select an existing tool directory on this system.');
    }
    return selectedBin(tool, bin);
}
