import {existsSync, readFileSync} from 'node:fs';

const javaHosts = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com', 'download.java.net'];
const linuxPins = {
    java: {
        x64: ['26.0.2.1', 'h1602c4f_0', '806bfc6f62d3d7c0c3a7d3a979f0ef6d2fd5bf8228b4c405bbf8b97fe3e14962'],
        arm64: ['26.0.2.1', 'h1684e21_0', '56c7887107460bddbc6de68c31dc0caa24e70291a9b5ae8e1c694989a2038c95'],
    },
    postgresql: {
        x64: ['18.6', 'haf2d9ce_5', 'e70620a3d1b312cb9e5489dbea573c5115da1c092b6571e18858d0ff4c0c5a5d'],
        arm64: ['18.6', 'hf3daf41_5', '312921f7247cea5e52a2fc24015f0a009b7f909d755940c6b9ac80d2234c6aee'],
    },
};
const condaName = tool => tool === 'java' ? 'openjdk' : 'postgresql';
function windowsPinset() {
    const name = 'scripts/toolchains/windows-x64.json';
    const packaged = new URL('../' + name, import.meta.url);
    const checkout = !existsSync(packaged) && JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).private;
    return JSON.parse(readFileSync(checkout ? new URL('../../../' + name, import.meta.url) : packaged, 'utf8'));
}

export function verifiedArtifact(tool, os = process.platform, arch = process.arch) {
    if (os === 'win32' && arch === 'x64') {
        const {version, url, checksum: sha256} = windowsPinset().tools.find(pin => pin.id === tool);
        return {channel: 'verified', version, url, sha256};
    }
    if (os !== 'linux' || !linuxPins[tool]?.[arch]) throw new Error('Automatic tool installation is unavailable for ' + os + '/' + arch);
    const [version, build, sha256] = linuxPins[tool][arch];
    return {channel: 'verified', version, build, spec: condaName(tool) + '=' + version + '=' + build, sha256};
}

export function allowedUrl(input, hosts) {
    const url = new URL(input);
    if (url.protocol !== 'https:' || url.port || url.username || url.password || !hosts.includes(url.hostname))
        throw new Error('Unexpected tool download origin');
    return url;
}

export async function trustedFetch(input, hosts, signal, request = fetch) {
    let url = allowedUrl(input, hosts);
    for (let count = 0; count < 6; count++) {
        const response = await request(url, {redirect: 'manual', signal});
        if (response.status === 200) return response;
        const location = response.headers.get('location');
        try { await response.body?.cancel(); } catch { /* Already closed or errored. */ }
        if (![301, 302, 303, 307, 308].includes(response.status) || !location) throw new Error('Download returned HTTP ' + response.status);
        url = allowedUrl(new URL(location, url), hosts);
    }
    throw new Error('Too many download redirects');
}

export function downloadHosts(tool) { return tool === 'java' ? javaHosts : ['get.enterprisedb.com']; }

export function validateArtifact(tool, artifact, os, arch) {
    if (!['java', 'postgresql'].includes(tool) || !(os === 'win32' && arch === 'x64' || os === 'linux' && ['x64', 'arm64'].includes(arch)))
        throw new Error('Unsupported tool platform');
    if (typeof artifact?.version !== 'string' || typeof artifact.sha256 !== 'string' || !['latest', 'verified'].includes(artifact.channel) || !/^[a-f0-9]{64}$/i.test(artifact.sha256))
        throw new Error('Invalid tool artifact or SHA-256');
    const pattern = tool === 'java' ? /^26(?:\.\d+){1,3}(?:\+\d+)?$/ : os === 'win32' ? /^18\.\d+-\d+$/ : /^18\.\d+$/;
    if (!pattern.test(artifact.version)) throw new Error('Unsupported tool version');
    if (os === 'linux') {
        if (typeof artifact.build !== 'string' || !/^[a-zA-Z0-9_]+$/.test(artifact.build) || artifact.spec !== condaName(tool) + '=' + artifact.version + '=' + artifact.build)
            throw new Error('Invalid conda artifact');
    } else {
        allowedUrl(artifact.url, downloadHosts(tool));
        if (tool === 'postgresql' && artifact.url !== 'https://get.enterprisedb.com/postgresql/postgresql-' + artifact.version + '-windows-x64-binaries.zip')
            throw new Error('Invalid PostgreSQL archive');
    }
    return artifact;
}

export function compare(a, b) {
    const parse = value => value.split(/[+-]/).map(part => part.split('.').map(Number));
    const [aMain, aExtra = []] = parse(a);
    const [bMain, bExtra = []] = parse(b);
    for (const [left, right] of [[aMain, bMain], [aExtra, bExtra]]) {
        for (let i = 0; i < Math.max(left.length, right.length); i++) {
            const diff = (left[i] ?? 0) - (right[i] ?? 0);
            if (diff) return diff;
        }
    }
    return 0;
}

async function latestArtifact(tool, os, arch, request) {
    const signal = AbortSignal.timeout(6500);
    const json = async url => (await trustedFetch(url, [new URL(url).hostname], signal, request)).json();
    if (os === 'linux') {
        const name = condaName(tool);
        const subdir = arch === 'arm64' ? 'linux-aarch64' : 'linux-64';
        const data = await json('https://api.anaconda.org/package/conda-forge/' + name);
        const pattern = tool === 'java' ? /^26(?:\.\d+){1,3}$/ : /^18\.\d+$/;
        const candidates = data.files.filter(f => pattern.test(f.version) && f.labels?.includes('main') &&
            f.attrs?.subdir === subdir && f.basename === subdir + '/' + name + '-' + f.version + '-' + f.attrs.build + '.conda');
        const file = candidates.sort((a, b) => compare(b.version, a.version) || b.attrs.build_number - a.attrs.build_number)[0];
        if (!file) throw new Error('No stable conda build');
        return {channel: 'latest', version: file.version, build: file.attrs.build, spec: name + '=' + file.version + '=' + file.attrs.build, sha256: file.sha256};
    }
    if (tool === 'postgresql') {
        const data = await json('https://raw.githubusercontent.com/tspoh/TypeSer/main/scripts/toolchains/postgresql-windows-18.json');
        if (data.format !== 1) throw new Error('Unsupported PostgreSQL manifest');
        return {channel: 'latest', version: data.version, url: data.url, sha256: data.sha256};
    }
    const releases = await json('https://api.adoptium.net/v3/assets/feature_releases/26/ga?sort_order=DESC&sort_method=DATE&page_size=1&jvm_impl=hotspot&architecture=x64&image_type=jdk&os=windows&vendor=eclipse');
    const release = releases.find(r => r.release_type === 'ga' && r.vendor === 'eclipse');
    const binary = release?.binaries.find(b => b.os === 'windows' && b.architecture === 'x64' && b.image_type === 'jdk' && b.jvm_impl === 'hotspot');
    if (!binary) throw new Error('No stable JDK build');
    return {channel: 'latest', version: release.version_data.openjdk_version, url: binary.package.link, sha256: binary.package.checksum};
}

export async function chooseArtifact(ui, tool, os = process.platform, arch = process.arch, request = fetch) {
    const verified = verifiedArtifact(tool, os, arch);
    const display = a => a.version + (a.build ? ' (' + a.build + ')' : '');
    let latest;
    try { latest = validateArtifact(tool, await latestArtifact(tool, os, arch, request), os, arch); }
    catch { console.log('Latest stable ' + tool + ' unavailable. Using verified ' + display(verified)); return verified; }
    if (compare(latest.version, verified.version) < 0 || latest.version === verified.version && latest.build === verified.build) {
        console.log('Using verified ' + tool + ' ' + display(verified) + '; no newer stable version available.');
        return verified;
    }
    const channel = await ui.ask(tool + ' download (verified = ' + display(verified) + ' / latest = ' + display(latest) + ')', 'verified',
        {check: value => { if (!['verified', 'latest'].includes(value)) throw new Error('Choose verified or latest.'); return value; }});
    return channel === 'latest' ? latest : verified;
}
