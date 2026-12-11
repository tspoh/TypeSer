import {createHash, randomUUID} from 'node:crypto';
import {realpathSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {sourceClasspath} from './source-host.mjs';

export function javaModules(project, manifest, environment) {
    const groups = manifest.typeser?.javaModules ?? {};
    if (!groups || typeof groups !== 'object' || Array.isArray(groups)) throw new Error('Expected package.json typeser.javaModules keyed by environment');
    const modules = Object.hasOwn(groups, environment) ? groups[environment] : [];
    if (!Array.isArray(modules)) throw new Error('Expected a list of Java module JARs for ' + environment);
    return modules.map(name => {
        if (typeof name !== 'string' || !/\.jar$/i.test(name) || path.isAbsolute(name) || name.includes(':') ||
                name.split(/[/\\]/).some(part => !part || part === '..')) {
            throw new Error('Expected an application-relative Java module JAR');
        }
        const requested = path.resolve(project, name);
        const file = realpathSync(requested);
        const relative = path.relative(project, file);
        if (path.relative(requested, file) || !relative || relative.startsWith('..' + path.sep) || path.isAbsolute(relative) || !statSync(file).isFile())
            throw new Error('Java module must be a JAR in the application: ' + name);
        return file;
    });
}

export function binaryHostArgs(jar, modules) {
    if (!modules.length) return ['-jar', jar];
    const urls = modules.map(file => pathToFileURL(file).href.replaceAll(',', '%2C'));
    return ['-Dloader.path=' + urls.join(','), '-cp', jar, 'org.springframework.boot.loader.launch.PropertiesLauncher'];
}

export async function sourceHostArgs(project, platform, hostVersion, modules) {
    const entries = await sourceClasspath(project, platform, hostVersion);
    const classpath = [...entries, ...modules].join(path.delimiter);
    // A Java argfile handles long Windows classpaths and survives termination of the process tree.
    const key = createHash('sha256').update(classpath).digest('hex');
    const classpathFile = path.join(path.dirname(entries[0]), key + '.args');
    if (!statSync(classpathFile, {throwIfNoEntry: false})) {
        const temporary = classpathFile + randomUUID();
        try {
            writeFileSync(temporary, '-cp "' + classpath.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"\n', {flag: 'wx', mode: 0o600});
            renameSync(temporary, classpathFile);
        } finally { rmSync(temporary, {force: true}); }
    }
    if (realpathSync(classpathFile) !== classpathFile || !statSync(classpathFile).isFile())
        throw new Error('Expected a physical Java classpath argument file');
    return ['-Dspring.devtools.restart.enabled=false', '@' + classpathFile, 'p.App'];
}

// The synchronous Vite configuration can request the same Maven classpath as the host.
export const SOURCE_ARGS_PREFIX = 'TYPESER_SOURCE_ARGS:';
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
    const [project, platform, version, ...modules] = process.argv.slice(2);
    try {
        const args = await sourceHostArgs(project, platform, version, modules);
        console.log(SOURCE_ARGS_PREFIX + JSON.stringify({args}));
    } catch (error) {
        console.log(SOURCE_ARGS_PREFIX + JSON.stringify({error: error.message}));
        process.exitCode = 1;
    }
}
