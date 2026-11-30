// Compare published application revisions with the Git sources in the current checkout.
import {AppCatalog} from './app-catalog.ts';
import {LauncherPaths} from './launcher-paths.ts';
import {comparePublicationSources} from './publish-git-guard.ts';

async function main() {
    const explicit = process.env.TYPESER_APPS_FILE;
    const registry = new AppCatalog(new LauncherPaths(process.cwd())).sourceFor(explicit).registry;
    const environment = process.argv[2];
    if (process.argv.length !== 3 || !registry.environments[environment]) throw new Error('Unknown environment');
    let input = '';
    for await (const chunk of process.stdin) {
        input += chunk;
        if (input.length > 20000) throw new Error('Too many publications');
    }
    const publications = JSON.parse(input);
    const apps = {};
    const comparisons = new Map();
    for (const [id, sha] of Object.entries(publications)) {
        const entry = Object.values(registry.applications).find(app => String(app.targets[environment]?.entryPointId) === id);
        if (!entry || entry.requestMode === 'dba' || entry.requestMode === 'auth') throw new Error('Unknown publication application');
        const key = JSON.stringify([entry.schema, sha]);
        if (!comparisons.has(key)) comparisons.set(key, comparePublicationSources(process.cwd(), registry, entry.schema, sha));
        apps[id] = comparisons.get(key);
    }
    process.stdout.write(JSON.stringify({apps}));
}
main().catch(error => {console.error(error.message); process.exitCode = 1;});
