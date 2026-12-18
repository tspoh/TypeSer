import {build} from 'vite';
import {randomUUID} from 'node:crypto';
import {mkdir, realpath, rename, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// Node needs JavaScript for its tools. Vite reads browser and application TypeScript directly.
const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const dist = path.resolve(process.argv[2] ?? path.join(root, 'dist'));
await mkdir(dist, {recursive: true});
if (await realpath(dist) !== dist) throw new Error('Expected a physical package output directory');

async function buildTool(source, name) {
    const result = await build({root, configFile: false, envDir: false, publicDir: false,
        ssr: {noExternal: true, external: ['vite', '@babel/parser']},
        build: {ssr: path.join(root, 'src/tooling', source), write: false, minify: false, target: 'node24',
            rolldownOptions: {output: {format: 'es', codeSplitting: false}}}});
    const files = [result].flat().flatMap(bundle => bundle.output);
    if (files.length !== 1 || files[0].type !== 'chunk') throw new Error('Expected one Node module for ' + source);
    const temporary = path.join(dist, name + '-' + randomUUID() + '.tmp');
    try {
        await writeFile(temporary, files[0].code, {flag: 'wx'});
        await rename(temporary, path.join(dist, name + '.mjs'));
    } finally {
        await rm(temporary, {force: true});
    }
}

await buildTool('configuration-authoring.mjs', 'configuration-authoring');
await buildTool('check-model.mjs', 'check-model');
await buildTool('configuration-packages.ts', 'configuration-packages');
await buildTool('vite-dev-class-source.ts', 'vite-class-source');
