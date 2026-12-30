import assert from 'node:assert/strict';
import path from 'node:path';
import {devClassSourcePlugin} from '../../tooling/vite-dev-class-source.ts';

const root = process.cwd();
const {plugin} = devClassSourcePlugin({sourceRoot: root, ideaProject: 'fixture'});
const transform = code => plugin.transform(code, path.join(root, 'fixture', 'md.tsx') + '?source');
const location = line => 'project=fixture&path=fixture/md.tsx:' + line;
const property = (name, line) =>
    ` Object.defineProperty(${name}, "src_path_$", {value: "${location(line)}", writable: true, configurable: true, enumerable: true});`;
const jsx = line => ` data-dev-jsx-module-location="${location(line)}"`;

// Classes and JSX are collected in separate passes. Their positions interleave
// and refer to UTF-16 offsets in the original source, including CRLF.
const source = [
    'const title = "📖";',
    'export class First {',
    '    render() { return <Form$><Form$/></Form$> }',
    '}',
    'class Second {}',
    'export const render = () => <Form$ />;',
].join('\r\n');
assert.deepEqual(transform(source), {
    code: [
        'const title = "📖";',
        'export class First {',
        `    render() { return <Form$${jsx(3)}><Form$${jsx(3)}/></Form$> }`,
        '}' + property('First', 2),
        'class Second {}' + property('Second', 5),
        `export const render = () => <Form$ ${jsx(6)}/>;`,
    ].join('\r\n'),
    map: null,
});
assert.equal(transform('export const untouched = 1;'), undefined);
const classes = Array.from({length: 3000}, (_, i) => `export class C${i} {}`);
assert.equal(transform(classes.join('\n')).code,
    classes.map((line, i) => line + property('C' + i, i + 1)).join('\n'));
console.log('Development class and JSX locations passed');
