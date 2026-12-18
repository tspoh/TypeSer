import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {parseOptions} from '../packages/create-typeser/bin/create-typeser.mjs';
import {readJson} from '../packages/create-typeser/lib/project.mjs';

// Parse the one documented table as data. Never pass a Markdown command to a shell.
export function checkStartCommands(text) {
    const {version} = readJson(new URL('../packages/create-typeser/package.json', import.meta.url));
    assert.equal(version, readJson(new URL('../package.json', import.meta.url)).version, 'Initializer and platform versions differ');
    const restaurant = {name: '@typeser/restaurant', version: '0.0.3'};
    const examples = new Map([
        ['Blank', ['orders', {'no-demo': true}]],
        ['Warehouse', ['training', {'with-demo': true}]],
        ['Installed package', ['explore', {'platform-version': '2.0.14', with: {[restaurant.name]: restaurant.version}}]],
        ['Editable template', ['cafe', {'platform-version': '2.0.14', template: restaurant}]],
        ['Clean template', ['shop', {'platform-version': '2.0.14', template: restaurant, clean: true}]],
        ['Preview', ['preview', {schema: 'orders_app', 'dry-run': true, json: true}]],
        ['Sources only', ['draft', {'no-demo': true, 'sources-only': true, json: true}]],
        ['Local setup', ['.', {setup: true}]],
        ['Automated setup', ['depot', {'with-demo': true, 'db-mode': 'new', 'non-interactive': true, json: true}]],
    ]);
    const table = text.split('## Choose a starting point')[1]?.split('\n## ')[0];
    assert.ok(table, 'Missing startup table');
    const rows = table.split(/\r?\n/).filter(line => line.startsWith('| ')).slice(2);
    for (const row of rows) {
        const [, title, code] = row.split('|').map(cell => cell.trim());
        const known = examples.get(title);
        assert.ok(known, 'Unexpected or duplicate startup example ' + title);
        const match = /^`npm create typeser@([\d.]+) ([a-z.-]+) -- ([a-z0-9@./= _-]+)`$/.exec(code);
        assert.ok(match, 'Expected an exact initializer version and command for ' + title);
        const [, initializer, directory, flags] = match;
        assert.equal(initializer, version, 'Wrong initializer version for ' + title);
        const {positionals, values} = parseOptions([directory, ...flags.split(' ')]);
        assert.deepEqual([positionals[0], {...values}], known, 'Wrong project or options for ' + title);
        examples.delete(title);
    }
    assert.equal(examples.size, 0, 'Missing startup examples ' + [...examples.keys()].join(', '));
    return rows.length;
}

export function checkExampleTags(pages, checkout) {
    const links = new Set(pages.flatMap(text => [...text.matchAll(/https:\/\/github\.com\/tspoh\/TypeSer-restaurant\/blob\/(v[\d.]+\/[^)\s]+)/g)].map(m => m[1])));
    if (!checkout) return 'SKIPPED content of ' + links.size + ' pinned Restaurant links (supply --restaurant-tags <checkout>).';
    const markers = new Map([
        ['setup/README.md', ['The Quay']],
        ['md.tsx#L2475-L2535', ['class rest_recipe$ingredients', 'class rest_recipe extends']],
        ['shared-ui/stock.ts#L231-L237', ['function ingredientsFor']],
        ['shared-ui/basis.ts#L270-L289', ['function outputInputs', 'await ingredientsFor']],
        ['triggers/rest_post-on_write.sql#L1600-L1618', ['rest_recipe_history', 'rest_active_recipe']],
        ['triggers/rest_post-on_write.sql#L789-L806', ['rest_output', 'rest_sales_cost']],
        ['triggers/rest_report-custom_trigger.sql#L25-L49', ['rest_sales m', 'rest_sales_cost']],
        ['triggers/rest_access-on_configuration_pre_policies.sql#L30-L59', ['rest_access_sources', 'rest_access_membership']],
    ]);
    for (const link of links) {
        const fragment = link.slice(link.indexOf('/') + 1);
        const expected = markers.get(fragment);
        assert.ok(expected, 'Review the content expected at ' + link);
        const [file, lines] = fragment.split('#');
        const ref = link.split('/')[0] + ':' + file;
        const source = execFileSync('git', ['-C', checkout, 'show', ref], {encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024});
        let content = source;
        if (lines) {
            const [first, last] = lines.split('-').map(item => Number(item.slice(1)));
            const all = source.split(/\r?\n/);
            assert.ok(last <= all.length, 'Missing lines at ' + link);
            content = all.slice(first - 1, last).join('\n');
        }
        for (const marker of expected) assert.ok(content.includes(marker), 'Missing ' + marker + ' in ' + link);
    }
    return 'Verified file and referenced content for ' + links.size + ' links in local Git tags.';
}
