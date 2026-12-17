import {releaseDirectory, releaseFile} from './release-directory.mjs';
import {execFileSync} from 'node:child_process';
import {copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {AppCatalog} from '../src/tooling/app-catalog.ts';
import {configurationPackageRegistry} from '../src/tooling/configuration-package-registry.ts';
import {LauncherPaths} from '../src/tooling/launcher-paths.ts';

function copySources(paths, source, stage, files) {
    if (!Array.isArray(files) || !files.length) throw new Error('List the configuration sources in package.json files');
    const excluded = part => part.startsWith('.') || ['node_modules', 'secrets', 'package-lock.json'].includes(part.toLowerCase());
    function copy(relative) {
        const input = paths.file(source + '/' + relative);
        const output = path.join(stage, relative);
        const info = lstatSync(input);
        if (info.isDirectory()) {
            for (const name of readdirSync(input)) {
                if (!excluded(name)) copy(relative + '/' + name);
            }
        } else {
            if (!info.isFile()) throw new Error('Expected a regular source file: ' + relative);
            mkdirSync(path.dirname(output), {recursive: true});
            copyFileSync(input, output);
        }
    }
    for (const file of files) {
        if (typeof file !== 'string' || file.split('/').some(excluded) || ['package.json', 'typeser-apps.json'].includes(file.toLowerCase()))
            throw new Error('Expected an explicit configuration source path: ' + file);
        copy(file);
    }
}

export function packConfiguration(root, schema, npm) {
    const paths = new LauncherPaths(root);
    const catalog = new AppCatalog(paths);
    const source = catalog.configurations.get(schema)?.registry.schemas[schema].sourcePath;
    if (!source || !/^solutions\/[a-z0-9][a-z0-9_-]*$/.test(source))
        throw new Error('Expected a registered configuration in solutions: ' + schema);
    const registry = configurationPackageRegistry(catalog.combined.registry, schema);
    const platform = paths.read('package.json');
    const {name, version, description, keywords, homepage, license, type, imports, dependencies, repository, files, typeserTemplate} =
        paths.read(source + '/package.json');
    if (platform.name !== 'typeser' || dependencies?.typeser !== 'file:../..')
        throw new Error('Expected a configuration linked to the local TypeSer checkout');
    if (typeof name !== 'string' || !/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name) || name === 'typeser')
        throw new Error('Expected a configuration package name');
    let templateMeta;
    if (typeserTemplate !== undefined) {
        if (!typeserTemplate || typeof typeserTemplate !== 'object' || Array.isArray(typeserTemplate))
            throw new Error('Expected typeserTemplate to be an object in package.json');
        templateMeta = {};
        for (const key of ['initializer', 'cleanInitializer', 'verifyScript']) {
            if (typeserTemplate[key] === undefined) continue;
            const value = typeserTemplate[key];
            if (typeof value !== 'string' || !value || value.startsWith('/') || value.includes('\\') ||
                value.split('/').some(part => !part || part === '.' || part === '..' || part.startsWith('.') || part.toLowerCase() === 'node_modules'))
                throw new Error(`Invalid typeserTemplate.${key} path: ${value}`);
            templateMeta[key] = value;
        }
        if (templateMeta.cleanInitializer && !templateMeta.initializer)
            throw new Error('typeserTemplate.cleanInitializer requires typeserTemplate.initializer');
    }
    delete dependencies.typeser;
    const release = {name, version, description, keywords, homepage, license, type, imports, dependencies,
        peerDependencies: {typeser: platform.version}, repository, ...(templateMeta ? {typeserTemplate: templateMeta} : {})};
    const output = releaseDirectory(root);
    const stage = mkdtempSync(path.join(output, '.configuration-'));
    try {
        copySources(paths, source, stage, files);
        for (const [file, data] of [['package.json', release], ['typeser-apps.json', registry]])
            writeFileSync(path.join(stage, file), JSON.stringify(data, null, 2) + '\n', {flag: 'wx'});
        const [info] = JSON.parse(execFileSync(process.execPath, [npm, 'pack', '--ignore-scripts', '--json', '--workspaces=false'],
            {cwd: stage, encoding: 'utf8', windowsHide: true}));
        const expected = name.replace(/^@/, '').replace('/', '-') + '-' + version + '.tgz';
        if (info.name !== name || info.version !== version || info.filename !== expected || path.basename(expected) !== expected)
            throw new Error('Unexpected configuration package identity');
        const packed = new Set(info.files.map(file => file.path));
        const required = ['md.tsx', 'md-forms.tsx', 'typeser-apps.json'];
        for (const app of Object.values(registry.applications)) {
            if (app.sourcePath !== 'node_modules/typeser/src/auth') required.push(app.sourcePath + '/index.html');
        }
        if (templateMeta) {
            for (const file of Object.values(templateMeta)) required.push(file);
        }
        for (const file of required) {
            if (!packed.has(file)) throw new Error('Missing packed configuration file: ' + file);
        }
        const archive = releaseFile(output, expected);
        renameSync(path.join(stage, expected), archive);
        return {archive, integrity: info.integrity};
    } finally {
        if (realpathSync(stage) !== stage || path.dirname(stage) !== output) throw new Error('Invalid staging directory');
        rmSync(stage, {recursive: true, force: true});
    }
}

if (import.meta.main) {
    const npm = process.env.npm_execpath;
    if (!npm || !path.isAbsolute(npm) || process.argv.length !== 3)
        throw new Error('Run npm run pack:configuration -- <schema> from the platform checkout');
    const {archive, integrity} = packConfiguration(path.resolve(import.meta.dirname, '..'), process.argv[2], npm);
    console.log(archive, integrity);
}
