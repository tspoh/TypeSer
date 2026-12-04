// Request a Java environment refresh or an explicitly selected schema reset and wait for readiness.
import {fileURLToPath} from 'node:url';
import * as path from 'node:path';
import {localDeployToken} from './local-settings.ts';
import {localHttpFetch} from './application/local-http.mjs';
import {AppCatalog} from './app-catalog.ts';
import {LauncherPaths} from './launcher-paths.ts';

export async function javaRefresh(args, registry, getToken = () => localDeployToken(args[1]), io = {fetch: localHttpFetch, setTimeout, clearTimeout}) {
    const [action, environment, schema, ...extra] = args;
    const target = registry.environments[environment];
    if (!target || !['java-refresh', 'delete-schema'].includes(action) || extra.length) throw new Error('Expected java-refresh|delete-schema <environment> [schema]');
    if (action === 'delete-schema' && (environment === 'prod' || !registry.schemas[schema]?.targets[environment])) throw new Error('Name a registered dev/QA configuration schema');
    const local_deploy_token = getToken();
    if (typeof local_deploy_token !== 'string' || !local_deploy_token) throw new Error('The local deployment token is unavailable');
    const origin = `http://localhost:${target.authoringPort}`;
    const headers = {'X-Deploy-Token': local_deploy_token};
    const controller = new AbortController();
    let timer;
    let identity;
    try {
        // One budget includes response headers and the entire JSON body, never the later POST.
        const deadline = new Promise((resolve, reject) => {
            timer = io.setTimeout(() => {
                const error = new Error('Java environment check timed out after 30000 ms');
                controller.abort(error);
                reject(error);
            }, 30_000);
        });
        const checking = (async () => {
            const readiness = await io.fetch(origin + '/api/root/environment', {headers, signal: controller.signal});
            if (!readiness.ok) { try { await readiness.body?.cancel(); } catch { /* Already closed or errored. */ } throw new Error(`Java environment check failed: HTTP ${readiness.status}`); }
            return await readiness.json();
        })();
        identity = await Promise.race([checking, deadline]);
    } finally {
        io.clearTimeout(timer);
    }
    if (identity.environment !== environment || identity.database !== target.database
        || identity.profile !== target.authoringProfile || identity.port !== target.authoringPort) {
        throw new Error(`Java target differs from the registered environment: ${environment} / ${target.database} / ${target.authoringProfile}`);
    }
    const operation = action === 'java-refresh' ? 'refresh-java' : environment === 'qa' ? 'delete-qa-schema' : 'delete-local-schema';
    const url = origin + '/api/dev/' + operation + (action === 'delete-schema' ? '?schema=' + encodeURIComponent(schema) : '');
    const response = await io.fetch(url, {method: 'POST', headers});
    const result = await response.json();
    if (!response.ok || result?.ok !== 1) throw new Error(`Java ${operation} failed: HTTP ${response.status}`);
    if (action === 'delete-schema') {
        if (result.schema !== schema || (environment === 'qa' && result.database !== target.database)) throw new Error('Reset returned an unexpected database/schema');
        return `Deleted ${target.database}/${schema} through Java on ${origin}`;
    }
    return `Java refreshed on ${origin}; entry points: ${result.entry_points}`;
}

async function main() {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
    const registry = new AppCatalog(new LauncherPaths(root)).sourceFor(process.env.TYPESER_APPS_FILE).registry;
    console.log(await javaRefresh(process.argv.slice(2), registry));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch(error => {console.error(error.message); process.exitCode = 1;});
}
