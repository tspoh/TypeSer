import {lstatSync, readFileSync, realpathSync} from 'node:fs';
import path from 'node:path';
import {completeSourceIdentities$, normalizeAuthoringImports$, sourceMdBlockContents$, sourceModuleReferences$, validateSourceSyntax$} from '../platform/configurator/source-authoring.ts';

function problem(code, message, position) {
    const location = position.target ? `${position.file}:${position.line}: ${position.target}: ` : '';
    return Object.assign(new Error(location + message), {diagnostic$: {code, message, ...position}});
}

// Validate components before following a local reference, including the package root.
// A missing candidate is normal while trying extensionless TypeScript imports.
function physicalSource(root, file) {
    let cursor = root;
    for (const part of file.split('/')) {
        cursor = path.join(cursor, part);
        const info = lstatSync(cursor, {throwIfNoEntry: false});
        if (!info) return;
        if (info.isSymbolicLink() || realpathSync(cursor) !== cursor)
            throw problem('SOURCE_PATH', 'Source links are not allowed.', {file});
        if (info.isFile()) {
            if (cursor !== path.join(root, file)) return;
            return cursor;
        }
        if (!info.isDirectory()) throw problem('SOURCE_PATH', 'Expected a physical source file.', {file});
    }
}

// Asset extensions from vite/client can also be part of a TS basename (invoice.pdf.tsx).
function assetSuffix(module) {
    return /\.(?:html|sql|json|css|scss|sass|less|styl|stylus|pcss|sss)$/i.test(module) ||
        /\.(?:apng|bmp|png|jpe?g|jfif|pjpeg|pjp|gif|svg|ico|webp|avif|cur|jxl)$/i.test(module) ||
        /\.(?:mp4|webm|ogg|mp3|wav|flac|aac|opus|mov|m4a|vtt)$/i.test(module) ||
        /\.(?:woff2?|eot|ttf|otf|webmanifest|pdf|txt|wasm)$/i.test(module);
}

function localModule(directory, file, {module, line}, strict) {
    if (module.includes('?') || /\.[cm]?jsx?$/i.test(module)) return;
    const prefix = directory === '.' ? '' : directory + '/';
    const relative = module.startsWith('./') || module.startsWith('../');
    if (!relative && !(prefix && module.startsWith(prefix))) return;
    const target = relative ? path.posix.join(path.posix.dirname(file), module) : path.posix.normalize(module);
    const parts = target.slice(prefix.length).toLowerCase().split('/');
    if (!target.startsWith(prefix) || parts.some(part => !part || part.startsWith('.') || /[\\:\x00-\x1f]/.test(part) ||
            ['node_modules', 'sites', 'dist', 'secrets', 'target'].includes(part)) ||
            (!prefix && ['solutions', 'solutions.demo'].includes(parts[0]))) {
        if (!strict && (!target.startsWith(prefix) || parts.includes('sites'))) return;
        throw problem('SOURCE_PATH', 'Local reference outside the configuration source tree.', {file, line});
    }
    return target;
}

function different(a, b) {
    return a.replaceAll('\r\n', '\n') !== b.replaceAll('\r\n', '\n');
}

// Read only reachable sources. Planning is shared with the explicit --write tool,
// whose compare-and-swap write boundary stays outside this module.
export function planModelSources(root, directory, {strict = true} = {}) {
    const sources = new Map(), pending = ['md.tsx', 'md-forms.tsx'].map(name => path.posix.join(directory, name));
    const drafts = [], imports = [];
    const resolved = new Map();
    let current;
    try {
        for (const file of pending) {
            if (sources.has(file)) continue;
            current = {file};
            const absolute = physicalSource(root, file);
            if (!absolute) throw problem('MISSING_SOURCE', 'A required configuration source is missing.', {file});
            const text = readFileSync(absolute, 'utf8');
            sources.set(file, text);
            const links = new Map();
            resolved.set(file, links);
            if (strict && (file === pending[0] || file === pending[1]) && !sourceMdBlockContents$(text, 1)[0].trim())
                throw problem('INVALID_DECLARATION', 'Empty metadata block.', {file});
            for (const ref of sourceModuleReferences$(text)) {
                const target = localModule(directory, file, ref, strict);
                if (!target) continue;
                // Match TypeScript and Vite: files before indexes, .ts before .tsx.
                const candidates = /\.tsx?$/.test(target) ? [target] :
                    ['.ts', '.tsx', '/index.ts', '/index.tsx'].map(ext => target + ext);
                const found = candidates.find(name => sources.has(name) || physicalSource(root, name));
                const asset = assetSuffix(target);
                if (found) {
                    // A bundler can load the exact asset while TypeScript resolves its sibling.
                    // Check file metadata only, and stop before allocating any identities.
                    if (asset && physicalSource(root, target))
                        throw problem('AMBIGUOUS_SOURCE', 'Import matches both an asset and a TypeScript source.',
                            {file, line: ref.line, target, next: 'Specify the TypeScript extension or use an asset query such as ?url.'});
                    links.set(ref.module, found);
                    pending.push(found);
                } else if (strict && !asset) {
                    throw problem('MISSING_SOURCE', 'A local TypeScript reference could not be resolved.',
                        {file, line: ref.line, target});
                }
            }
        }
        current = undefined;
        // Both commands must resolve managed imports through the same exports.
        const model = {forms$: pending[1], imports$: resolved, exports$: new Map()};
        const planned = completeSourceIdentities$(sources, {
            model$: model,
            checkDeclarations$: strict,
            draft$: position => drafts.push(position),
            declaration$: position => { current = position; },
        });
        for (const [file, text] of planned) {
            current = {file};
            const normalized = normalizeAuthoringImports$(text, file, planned, model);
            if (strict) validateSourceSyntax$(normalized);
            if (different(text, normalized)) imports.push(file);
            planned.set(file, normalized);
        }
        const changed = [...planned].filter(([file, text]) => different(sources.get(file), text));
        return {sources, changed, drafts, imports};
    } catch (error) {
        if (error.diagnostic$ || error.code && error.code !== 'BABEL_PARSER_SYNTAX_ERROR') throw error;
        const syntax = error instanceof SyntaxError;
        error.diagnostic$ = {code: syntax ? 'SYNTAX_ERROR' : 'INVALID_DECLARATION', ...current, line: error.loc?.line ?? current?.line};
        throw error;
    }
}
