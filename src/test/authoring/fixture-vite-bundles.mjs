import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {Script} from 'node:vm';
import {build} from 'vite';
import {devClassSourcePlugin} from '../../tooling/vite-dev-class-source.ts';

// The source-location transform depends on the module's path, source text and project.
export function cachedSourcePlugin(sourceRoot, ideaProject, directory = sourceRoot) {
    const prefix = directory + path.sep;
    const {plugin} = devClassSourcePlugin({sourceRoot, ideaProject});
    const modules = new Map();
    return {...plugin, name: ideaProject, transform(code, id) {
        if (!path.resolve(id.split('?', 1)[0]).startsWith(prefix)) return;
        const cached = modules.get(id);
        if (cached?.code === code) return cached.result;
        const result = plugin.transform.call(this, code, id);
        modules.set(id, {code, result});
        return result;
    }};
}

export function createFixtureBundles(root, fixture) {
    const prefixes = [fixture, path.join(root, 'src')].map(dir => dir + path.sep);
    const stats = {builds: 0, reuses: 0};
    let scope;
    const recent = []; // Refusal cases alternate between an edit and the accepted sources.

    async function compile(config, fixtureFiles) {
        const entry = config.build.lib.entry;
        // A new source path or alias can change how an unchanged import resolves.
        const aliases = config.resolve.alias.map(({find, replacement}) => [String(find), replacement]);
        const key = JSON.stringify([config.build, config.define, aliases, fixtureFiles.sort()]);
        if (key !== scope) {
            recent.length = 0;
            scope = key;
        }
        const reads = new Map();
        async function fingerprint(files) {
            const hashes = await Promise.all(files.map(file => {
                if (!reads.has(file)) reads.set(file, readFile(file).then(
                    bytes => createHash('sha256').update(bytes).digest('hex'),
                    error => {
                        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
                        throw error;
                    },
                ));
                return reads.get(file);
            }));
            return hashes.includes(null) ? null : hashes.join('');
        }
        for (const saved of recent) {
            if (await fingerprint(saved.files) !== saved.hash) continue;
            stats.reuses++;
            return saved.bundle;
        }

        let files;
        stats.builds++;
        const result = await build({...config, plugins: [...config.plugins, {
            name: 'record-generator-fixture-inputs',
            generateBundle() {
                // Include raw SQL, CSS and modules Vite ultimately tree-shakes.
                const inputs = new Set();
                for (const id of this.getModuleIds()) {
                    const file = path.normalize(id.split('?', 1)[0]);
                    if (prefixes.some(prefix => file.startsWith(prefix))) inputs.add(file);
                }
                files = [...inputs].sort();
            },
        }]});
        const chunk = [result].flat().flatMap(item => item.output).find(item => item.type === 'chunk' && item.isEntry);
        assert.ok(chunk && files.includes(entry));
        const bundle = {script: new Script(chunk.code), modules: chunk.moduleIds};
        const hash = await fingerprint(files);
        if (hash !== null) {
            recent.unshift({files, hash, bundle});
            if (recent.length > 3) recent.pop();
        }
        return bundle;
    }
    return {compile, stats};
}
