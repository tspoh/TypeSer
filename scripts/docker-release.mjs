import {readFileSync} from 'node:fs';

// All registry operations in this helper are read-only. Only the release workflow can push.
export function releaseSettings(platform, initializer, namespace, tag) {
    const {name, version, typeserHost} = platform;
    const stable = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
    if (name !== 'typeser' || !stable.test(version) || !stable.test(typeserHost) ||
        initializer.name !== 'create-typeser' || initializer.version !== version || tag !== 'v' + version)
        throw new Error('Expected a stable GitHub tag matching both TypeSer packages and an exact Java host pin.');
    if (typeof namespace !== 'string' || !/^[a-z0-9][a-z0-9_-]*$/.test(namespace))
        throw new Error('Invalid Docker Hub namespace.');
    return {version, host: typeserHost, namespace};
}

export async function verifyRelease({version, host}, sha, token, request = fetch) {
    async function read(url, headers = {}) {
        const response = await request(url, {headers, signal: AbortSignal.timeout(15000)});
        if (!response.ok) throw new Error(url + ' returned HTTP ' + response.status);
        return response.json();
    }

    const github = 'https://api.github.com/repos/tspoh/TypeSer/';
    const auth = {Authorization: 'Bearer ' + token};
    const npm = 'https://registry.npmjs.org/';
    const [release, main, platform, initializer, java] = await Promise.all([
        read(github + 'releases/latest', auth),
        read(github + 'commits/main', auth),
        read(npm + 'typeser/latest'),
        read(npm + 'create-typeser/latest'),
        read(npm + '@typeser%2fjava-host/' + host),
    ]);
    if (!sha || main.sha !== sha || release.draft !== false || release.prerelease !== false || release.tag_name !== 'v' + version)
        throw new Error('Only the latest published stable GitHub release at the tip of main can update Docker Hub.');
    if (platform.name !== 'typeser' || platform.version !== version || platform.typeserHost !== host ||
        initializer.name !== 'create-typeser' || initializer.version !== version ||
        java.name !== '@typeser/java-host' || java.version !== host)
        throw new Error('npm latest must match both release packages and the platform must reference the published Java host.');
}

export function releaseCompose(source, {namespace, version}, digest) {
    const build = /^    build: \.\r?$/gm;
    if (source.match(build)?.length !== 1) throw new Error('Expected one local Compose build.');
    if (digest !== undefined && !/^sha256:[0-9a-f]{64}$/.test(digest)) throw new Error('Invalid image index digest.');
    const ref = digest ? '@' + digest : ':' + version;
    return source.replace(build, '    image: docker.io/' + namespace + '/typeser' + ref);
}

if (import.meta.main) {
    const [command, ...args] = process.argv.slice(2);
    const read = file => JSON.parse(readFileSync(file, 'utf8'));
    const platform = read('package.json');
    const getSettings = tag => releaseSettings(platform, read('packages/create-typeser/package.json'),
        read('docker/hub.json').namespace, tag);
    if (command === 'verify' && !args.length) {
        const {GITHUB_REF, GITHUB_SHA, GITHUB_TOKEN} = process.env;
        if (!GITHUB_TOKEN || !GITHUB_REF?.startsWith('refs/tags/')) throw new Error('Expected a GitHub release run.');
        const settings = getSettings(GITHUB_REF.slice('refs/tags/'.length));
        await verifyRelease(settings, GITHUB_SHA, GITHUB_TOKEN);
        // Validated values only. The workflow redirects this output to GITHUB_ENV.
        console.log('HUB=docker.io/' + settings.namespace);
        console.log('VERSION=' + settings.version);
        console.log('HOST_VERSION=' + settings.host);
    } else if (command === 'compose' && args.length <= 1) {
        const settings = getSettings('v' + platform.version);
        process.stdout.write(releaseCompose(readFileSync('docker/dev/compose.yaml', 'utf8'), settings, args[0]));
    } else {
        throw new Error('Usage: node scripts/docker-release.mjs verify | compose [sha256:...]');
    }
}
