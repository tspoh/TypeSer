import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

export async function checkDocumentNumerators({directory, fixture, writeNew, execute, completion, authoringIo}) {
    const file = path.join(fixture, directory, 'md.tsx');
    const read = () => fs.readFile(file, 'utf8');
    const documents = [['text_doc', 'annual$', 'sys_string100', 'app$'], ['integer_doc', 'monthly$', 'fixture_integer_code', 'portal$']];
    const classes = [
        `export class fixture_integer_code extends md_number {
    static spec_$ = {staticFieldValues$: () => ({code$: 0, sites$: [app_site.portal$], digit_count$: 0, precision$: 15} as const satisfies SpecStaticValues<typeof fixture_integer_code>)} as const satisfies MdModelClassSpec<typeof fixture_integer_code>;
}`,
        `export type Series = typeof series;
export class series extends md_document_numerator {
    declare static readonly annual$: series; declare static readonly monthly$: series;
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0} as const satisfies SpecStaticValues<Series>),
        values$: () => ({
            annual$: {code$: 0, code_type$: sys_string100, codes_periodicity$: sys_codes_periodicity.year$},
            monthly$: {code$: 0, code_type$: fixture_integer_code, codes_periodicity$: sys_codes_periodicity.month$, check_unique$: false}
        } as const satisfies SpecValues<Series>),
    } as const satisfies MdModelClassSpec<Series>;
}`,
        ...documents.map(([name, member, type, site]) => `export type T_${name} = typeof ${name};
export class ${name} extends md_document {
    declare code$: ${type === 'sys_string100' ? 'string' : 'number'}; declare date$: Date;
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, sites$: [app_site.${site}], codes_periodicity$: series.${member}} as const satisfies SpecStaticValues<T_${name}>),
        instanceFields$: () => ({code$: {role: attr_standard, type: ${type}}, date$: {role: attr_standard, type: sys_data_time}} as const satisfies SpecFields<T_${name}>),
    } as const satisfies MdModelClassSpec<T_${name}>;
}`),
    ].join('\n');
    const model = (await read())
        .replace('import {attr_ref,', 'import {md_document, md_document_numerator, md_number, sys_codes_periodicity, sys_data_time, sys_integer, attr_ref,')
        .replace('app_site, app_user, request]', 'app_site, app_user, request, fixture_integer_code, series, text_doc, integer_doc]')
        .replace('/*MD>>*/', () => classes + '\n/*MD>>*/');
    await fs.writeFile(file, model);
    await completion(directory);
    const completed = await read();
    for (const [source, error] of [
        [completed.replace('code_type$: sys_string100', 'code_type$: sys_integer'), /text_doc.*requires sys_integer.*sys_string100/],
        [completed.replace('code$: {role: attr_standard, type: sys_string100}, date$', 'date$'), /text_doc.*requires sys_string100.*<missing>/],
        [completed.replace('codes_periodicity$: series.annual$', 'codes_periodicity$: series.removed$'), /text_doc.*removed.*unavailable/],
    ]) {
        await fs.writeFile(file, source);
        const check = spawnSync(process.execPath, [path.resolve('src/tooling/complete-metadata-source.mjs'), directory + '/md.tsx', '--check'],
            {cwd: fixture, encoding: 'utf8', windowsHide: true});
        assert.equal(check.status, 1);
        assert.match(check.stderr + check.stdout, error);
    }
    await fs.writeFile(file, completed);
    const entry = 'numerator-authoring.tsx';
    await writeNew(entry, `
import {configuration, fixture_integer_code, series, text_doc} from '${directory}/md';
import {forms} from '${directory}/md-forms';
import {sys_codes_periodicity, sys_document_codes_periodicity, sys_integer} from 'src/platform/metadata/metadata';
import {initMetadata} from 'src/platform/metadata/metadata-init';
import {saveConfigurationToTs, saveSitesToTs} from 'src/platform/configurator/save-to-ts';
import {buildPostgresConfigurationPayload$} from 'src/platform/configurator/save-to-pg';
import {makeActualTree$} from './actual-tree';
export async function run$({action, problem}) {
    initMetadata(configuration, true, forms);
    const tree = makeActualTree$(configuration), annual = series.annual$ ?? series.yearly$;
    if (problem === 'fraction') Object.assign(fixture_integer_code, {digit_count$: 10, precision$: 2});
    if (problem === 'draft') Object.assign(series.monthly$, {code$: 0});
    if (problem === 'rename') Object.assign(annual, {predefined_name$: 'yearly$'});
    if (problem === 'type') Object.assign(annual, {code_type$: sys_integer});
    if (problem === 'delete') {
        function find(rows) {
            for (const row of rows) {
                if (row.md$ === annual) return row;
                const found = find(row.children);
                if (found) return found;
            }
        }
        find(tree).marked_deleted$ = true;
    }
    if (action === 'canonical') {const saved = await saveConfigurationToTs(configuration, tree); await saved.complete$(); return true;}
    if (action === 'sites') return (await saveSitesToTs(configuration, tree)).saved_sites;
    const payload = buildPostgresConfigurationPayload$(configuration, 'fixture_numerators', []).payload$;
    const scalar = sys_document_codes_periodicity, descriptor = text_doc.static_fields_$.codes_periodicity$;
    const roundTrips = [annual, sys_codes_periodicity.quarter$].every(value =>
        scalar.adjust_value$(descriptor.valueToJSON$(value), configuration) === value);
    if (!roundTrips || scalar.empty_value_$ !== sys_codes_periodicity.non_periodical$)
        throw new Error('The composite numbering choice lost its identity');
    return {numerators: payload.numerators, documents: payload.types.filter(t => t.typ === 'md_document'), code: annual.code$};
}
`);
    const io = authoringIo(directory);
    const get = (action, problem) => execute(entry, {action, problem}, io);
    await get('canonical');
    const canonical = await read(), first = await get('payload');
    await assert.rejects(() => get('payload', 'fraction'), /requires a concrete string or integer code type/);
    assert.ok(first.code > 0);
    assert.equal(first.numerators.length, 2);
    assert.equal(new Set(first.numerators.map(n => n.id)).size, 2);
    const text = first.documents.find(d => d.new_name === 'text_doc');
    assert.equal(text.numbering_series_id, 'n' + first.code);
    assert.equal(text.numbering_scope, 'year');
    assert.equal(first.documents.find(d => d.new_name === 'integer_doc').check_unique, false);
    assert.match(canonical, /codes_periodicity\$: series\.annual\$/);
    for (const action of ['canonical', 'payload']) await assert.rejects(() => get(action, 'type'), /text_doc.*requires sys_integer.*sys_string100/);
    await assert.rejects(() => get('canonical', 'delete'), /text_doc.*annual.*unavailable|annual.*marked for deletion/);
    assert.equal(await read(), canonical);
    assert.equal(await get('sites'), 2);
    for (const [site, included, excluded] of [['app', 'annual$', 'monthly$'], ['portal', 'monthly$', 'annual$']]) {
        const source = await fs.readFile(path.join(fixture, directory, 'sites', site + '$', 'md.tsx'), 'utf8');
        assert.ok(source.includes('codes_periodicity$: series.' + included));
        assert.ok(!source.includes(excluded));
        assert.equal(source.includes('export class fixture_integer_code'), site === 'portal');
    }
    await get('canonical', 'rename');
    assert.match(await read(), /codes_periodicity\$: series\.yearly\$/);
    const renamed = await get('payload');
    assert.equal(renamed.code, first.code);
    assert.equal(renamed.documents.find(d => d.new_name === 'text_doc').numbering_series_id, text.numbering_series_id);
    await get('canonical', 'draft');
    const allocated = await get('payload');
    assert.equal(allocated.code, first.code);
    assert.ok(allocated.numerators.every(n => /^n[1-9][0-9]*$/.test(n.id)));
    assert.equal(new Set(allocated.numerators.map(n => n.id)).size, 2);
    return {series: first.numerators.map(n => n.id), projectedSites: 2};
}
