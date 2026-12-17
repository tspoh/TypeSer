import {existsSync, readFileSync, readdirSync, realpathSync, statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {checkExampleTags, checkStartCommands} from './check-start-commands.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
function markdownFiles(directory) {
    return readdirSync(directory, {withFileTypes: true}).flatMap(entry => {
        if (entry.isSymbolicLink()) return [];
        const file = path.join(directory, entry.name);
        return entry.isDirectory() ? markdownFiles(file) : entry.name.endsWith('.md') ? [file] : [];
    });
}

const files = ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'AGENTS.md', 'agent-typeser.md',
    'packages/create-typeser/README.md', 'skills/typeser-erp/SKILL.md']
    .map(file => path.join(root, file)).concat(markdownFiles(path.join(root, 'docs')));
const errors = [];
function withinPublicTree(target) {
    const relative = path.relative(root, target);
    const [first] = relative.split(path.sep);
    return !path.isAbsolute(relative) && first !== '..' && first.toLowerCase() !== 'solutions';
}

const anchors = new Map();
function headings(file) {
    if (anchors.has(file)) return anchors.get(file);
    const ids = new Set();
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
        const title = line.match(/^ {0,3}#{1,6}\s+(.+?)(?:\s+#+)?$/);
        if (title) {
            const text = title[1].replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').toLowerCase()
                .replace(/[^\p{L}\p{M}\p{N} _-]/gu, '').replace(/ /g, '-');
            let id = text;
            for (let count = 1; ids.has(id); count++) id = text + '-' + count;
            ids.add(id);
        }
        for (const id of line.matchAll(/<(?:a|span)\s+(?:id|name)="([^"]+)"/g)) ids.add(id[1]);
    }
    anchors.set(file, ids);
    return ids;
}

let links = 0;
for (const file of files) {
    let fence = '';
    const relative = path.relative(root, file);
    const text = readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
    // A replacement can accidentally insert the entire preceding document in the middle of a line.
    const opening = text.slice(0, 256);
    if (opening.startsWith('# ') && text.includes(opening, opening.length))
        errors.push(relative + ' repeats its opening title and text');
    for (const [index, line] of text.split('\n').entries()) {
        const report = message => errors.push(relative + ':' + (index + 1) + ' ' + message);
        const delimiter = line.match(/^ {0,3}(~{3,}|\x60{3,})/);
        if (delimiter) {
            if (!fence) fence = delimiter[1];
            else if (delimiter[1].startsWith(fence)) fence = '';
            continue;
        }
        if (fence) continue;
        const destinations = [...line.matchAll(/\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+"[^"]*")?\s*\)/g)]
            .map(link => link[1] ?? link[2]);
        const definition = line.match(/^\s*\[[^\]]+\]:\s*(?:<([^>]+)>|(\S+))/);
        if (definition) destinations.push(definition[1] ?? definition[2]);
        for (const dest of destinations) {
            if (/^file:|^[a-z]:[/\\]/i.test(dest)) {
                report('Machine-local file link ' + dest);
                continue;
            }
            if (/^[\w+.-]+:|^\/\//.test(dest)) continue;
            const [urlPath, fragment] = dest.split('#', 2);
            const url = decodeURIComponent(urlPath).replaceAll('\\', '/');
            const resolved = url ? path.resolve(url.startsWith('/') ? root : path.dirname(file), url.replace(/^\/+/, '')) : file;
            if (!withinPublicTree(resolved)) {
                report('Link outside the public tree ' + dest);
                continue;
            }
            if (existsSync(resolved) && withinPublicTree(realpathSync(resolved))) {
                links++;
                if (fragment && resolved.endsWith('.md') && statSync(resolved).isFile() && !headings(resolved).has(decodeURIComponent(fragment)))
                    report('Missing heading ' + dest);
            } else report('Missing local destination ' + dest);
        }
    }
}
const {values} = parseArgs({options: {'restaurant-tags': {type: 'string'}}});
const guide = readFileSync(path.join(root, 'packages/create-typeser/README.md'), 'utf8');
console.log('Verified ' + checkStartCommands(guide) + ' startup examples using the initializer argument parser.');
console.log(checkExampleTags([...files, path.join(root, 'solutions.demo/demo_typeser/app/public/llms.txt')]
    .map(file => readFileSync(file, 'utf8')), values['restaurant-tags']));
if (errors.length) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
} else console.log('Verified ' + links + ' local links across ' + files.length + ' public guides.');
