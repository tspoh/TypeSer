import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

export async function checkFamilyReferences({directory, fixture, writeNew, execute, completion, authoringIo}) {
    const file = path.join(fixture, directory, 'md.tsx');
    const allSites = 'sites$: [app_site.app$, app_site.portal$]';
    const union = (name, base, members) => `
export class ${name} extends ${base} {
    declare static types$: ${members.map(t => 'typeof ' + t).join(' | ')};
    static spec_$ = {staticFieldValues$: () => ({code$: 0, ${allSites}}), types$: () => [${members.join(', ')}]} as const satisfies MdModelClassSpec<typeof ${name}>;
}`;
    const doc = (name, site) => `
export class ${name} extends md_document {
    declare code$: number; declare date$: Date;
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, sites$: [app_site.${site}]}),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_integer}, date$: {role: attr_standard, type: sys_data_time}}),
    } as const satisfies MdModelClassSpec<typeof ${name}>;
}`;
    const cases = ['sys_any_document_ref', 'sys_any_catalog_ref', 'sys_any_enum_ref', 'sys_any_ref',
        'sys_register_recorder_ref', 'sys_characteristic_definition_ref', 'mixed_ref', 'text_doc'];
    const declarations = cases.map((t, i) => 'declare member' + i + '$: ' + (t === 'text_doc' ? 'U' : 'RU') + '<typeof ' + t + '>;');
    const fields = cases.map((t, i) => 'member' + i + '$: {role: ' + (t === 'text_doc' ? 'attr_scalar_ref_union' : 'attr_ref_union') +
        ', type: ' + t + ', code$: 0, indexing$: sys_field_indexing.yes$}');
    const original = await fs.readFile(file, 'utf8');
    const source = original.replace('import {attr_ref,', () => `import type {RU, U} from 'src/platform/types/types';
import {md_document, md_ref_union, md_scalar_ref_union, sys_integer, sys_data_time, sys_string,
    sys_field_indexing, attr_ref_union, attr_scalar_ref_union, ${cases.slice(0, 6).join(', ')}, attr_ref,`)
        .replace('app_site, app_user, request]', 'app_site, app_user, request, alpha_doc, beta_doc, mixed_ref, text_doc]')
        // The application user needs beta_doc's identity even on the app site.
        .replace('declare display_alias$: string;', 'declare display_alias$: string; declare contract$: Ref<beta_doc>;')
        .replace('display_alias$: {role:', 'contract$: {role: attr_ref, type: beta_doc, code$: 0}, display_alias$: {role:')
        .replace('declare requested_by$: Ref<app_user>;', () => 'declare requested_by$: Ref<app_user>; ' + declarations.join(' '))
        .replace('requested_by$: {role:', () => fields.join(', ') + ', requested_by$: {role:')
        .replace('/*MD>>*/', () => [doc('alpha_doc','app$'), doc('beta_doc','portal$'),
            union('mixed_ref','md_ref_union',['request','md_document']),
            union('text_doc','md_scalar_ref_union',['sys_string','md_document']), '/*MD>>*/'].join('\n'));
    await fs.writeFile(file,source);
    await completion(directory);
    const entry = 'family-reference-authoring.tsx';
    await writeNew(entry, `
import * as m from '${directory}/md';
import {forms} from '${directory}/md-forms';
import {initMetadata} from 'src/platform/metadata/metadata-init';
import {saveConfigurationToTs, saveSitesToTs} from 'src/platform/configurator/save-to-ts';
import {fieldIndexBytes$, validateFieldIndexing$} from 'src/platform/configurator/field-indexing';
import {buildPostgresConfigurationPayload$} from 'src/platform/configurator/save-to-pg';
import {makeActualTree$} from './actual-tree';
export async function run$(action) {
    initMetadata(m.configuration, true, forms);
    const tree = makeActualTree$(m.configuration);
    if (action === 'save') {const result = await saveConfigurationToTs(m.configuration, tree); await result.complete$(); return true;}
    if (action === 'sites') return (await saveSitesToTs(m.configuration, tree)).saved_sites;
    const fields = Object.values(m.request.fields_$).filter(f => f.name$.startsWith('member'));
    validateFieldIndexing$(m.request, fields);
    return {index: fields.map(fieldIndexBytes$), types: buildPostgresConfigurationPayload$(m.configuration, 'fixture_families', []).payload$.types};
}
`);
    const io = authoringIo(directory), run = action => execute(entry, action, io);
    await run('save');
    const canonical = await fs.readFile(file, 'utf8');
    assert.match(canonical, /types\$: \(\) => \(\[request, md_document\]/);
    assert.match(canonical, /types\$: \(\) => \(\[sys_string, md_document\]/);
    const {types, index} = await run('pg');
    assert.equal(index.length, cases.length);
    assert.ok(index.every(bytes => Number.isInteger(bytes) && bytes > 0));
    const byName = name => {const t = types.find(t => t.new_name === name); assert.ok(t,name); return t;};
    for (const [name, targets] of [
        ['sys_any_document_ref',['alpha_doc','beta_doc']], ['sys_register_recorder_ref',['alpha_doc','beta_doc']],
        ['sys_any_catalog_ref',['app_user','request']], ['sys_any_enum_ref',[]], ['sys_characteristic_definition_ref',[]],
        ['mixed_ref',['request','alpha_doc','beta_doc']], ['text_doc$r',['alpha_doc','beta_doc']],
        ['sys_any_ref',['app_site','app_user','request','alpha_doc','beta_doc']],
    ]) {
        const t = byName(name), ids = targets.map(name => byName(name).id).sort();
        assert.equal(t.reference_family, true);
        assert.deepEqual([...t.reference_type_ids].sort(), ids, name);
        assert.deepEqual(t.new_checks, name === 'sys_any_ref' ? [] : [ids.length ?
            "check (VALUE::text ~ '(" + ids.map(id => id.slice(-4)).join('|') + ")$')" : 'check (VALUE IS NULL)'], name);
    }
    assert.equal(await run('sites'), 2);
    for (const [site,available] of [['app','alpha_doc'],['portal','beta_doc']]) {
        const dir = directory + '/sites/' + site + '$', siteEntry = 'family-reference-' + site + '.tsx';
        const projected = await fs.readFile(path.join(fixture,dir,'md.tsx'),'utf8');
        assert.match(projected, /types\$: \(\) => \(\[request, md_document\]/);
        await writeNew(siteEntry, `
import {configuration, request, mixed_ref, text_doc} from '${dir}/md';
import {sys_any_document_ref, sys_any_ref} from 'src/platform/metadata/metadata';
import {initMetadata} from 'src/platform/metadata/metadata-init';
import {expandUnionMemberTypes$} from 'src/platform/metadata/reference-family';
import {searchFieldTypes$} from 'src/platform/ui/search/search-contract';
export function run$() {
    initMetadata(configuration);
    const expand = type => expandUnionMemberTypes$(type,configuration).map(t => t.name);
    const search = type => searchFieldTypes$({value_type$: type, resolution_root$: configuration}).map(t => t.name);
    return {docs: expand(sys_any_document_ref), any: expand(sys_any_ref), mixed: search(mixed_ref), scalar: search(text_doc)};
}
`);
        const siteTypes = await execute(siteEntry, {});
        assert.deepEqual(siteTypes.docs, [available]);
        assert.deepEqual(siteTypes.mixed, ['request', available]);
        assert.deepEqual(siteTypes.scalar, ['sys_string', available]);
        assert.deepEqual(siteTypes.any.sort(), ['request','app_user',available].sort());
    }
    const extended = canonical.replace(/^(\s*)beta_doc,$/m, '$&\n$1gamma_doc,')
        .replace(/\/\*MD>>\*\/\s*$/, () => doc('gamma_doc', 'app$') + '\n/*MD>>*/\n');
    await fs.writeFile(file, extended);
    await completion(directory, '-growth');
    const grownTypes = (await run('pg')).types;
    const gamma = grownTypes.find(type => type.new_name === 'gamma_doc');
    assert.ok(gamma, 'newly authored document receives a persistent identity');
    for (const name of ['sys_any_document_ref', 'sys_register_recorder_ref', 'mixed_ref', 'text_doc$r', 'sys_any_ref']) {
        const before = byName(name), after = grownTypes.find(type => type.new_name === name);
        const ids = [...before.reference_type_ids, gamma.id].sort();
        assert.equal(after.id, before.id);
        assert.deepEqual([...after.reference_type_ids].sort(), ids, name);
        assert.deepEqual(after.new_checks, name === 'sys_any_ref' ? [] :
            ["check (VALUE::text ~ '(" + ids.map(id => id.slice(-4)).join('|') + ")$')"], name);
    }
    assert.equal(await run('sites'), 2);
    for (const [site, docs] of [['app', ['alpha_doc', 'gamma_doc']], ['portal', ['beta_doc']]]) {
        const projected = await execute('family-reference-' + site + '.tsx', {});
        assert.deepEqual(projected.docs.sort(), docs);
        assert.deepEqual(projected.scalar.sort(), [...docs, 'sys_string'].sort());
    }
    return {indexedTypes: index.length, sites: 2, domains: 8, expandedDomains: 5};
}
