import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const ownerRoles = ['main_object_form$', 'main_list_form$', 'main_choice_form$', 'main_folder_form$', 'main_folder_choice_form$'];

export async function checkMainFormSites({directory, fixture, canonicalFiles, writeNew, execute, completion, authoringIo, typecheck}) {
    const file = relative => path.join(fixture, directory, relative);
    const read = relative => fs.readFile(file(relative), 'utf8');
    const update = (relative, source) => fs.writeFile(file(relative), source);
    const model = (await read('md.tsx'))
        .replace('import {attr_ref,', 'import {attr_scalar, md_memory_object, sys_bool, attr_ref,')
        .replace('app_site, app_user, request]', 'app_site, app_user, request, row_draft]')
        .replace('export class request extends md_catalog {', 'export class row_draft extends md_memory_object {\n    declare title$: string;\n    static spec_$ = {\n        staticFieldValues$: () => ({code$: 0, description$: "Row draft", sites$: [app_site.app$, app_site.portal$]}),\n        instanceFields$: () => ({title$: {role: attr_scalar, type: sys_string100, code$: 0}}),\n    } as const satisfies MdModelClassSpec<typeof row_draft>;\n}\nexport class request extends md_catalog {\n    declare parent$: Ref<request>; declare is_group$: boolean;')
        .replace('instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}, requested_by$:',
            'instanceFields$: () => ({parent$: {role: attr_standard, type: request}, is_group$: {role: attr_standard, type: sys_bool}, description$: {role: attr_standard, type: sys_string100}, requested_by$:');
    await update('md.tsx', model);
    const home = await read('forms/home_app.tsx');
    await update('forms/home_app.tsx', home.replace('route_path$: "home"', 'route_path$: "shared-home"')
        .replace('sites$: [app_site.app$]', 'sites$: [app_site.app$, app_site.portal$], main_form_sites$: [app_site.app$]'));
    const portal = await read('forms/home_portal.tsx');
    await update('forms/home_portal.tsx', portal.replace('main_home_form$: true', 'main_home_form$: true, main_form_sites$: []'));

    const forms = ['home_app', 'home_portal'];
    for (const [name, owner, sites, scope, roles] of [
        ['request$shared', 'request', 'app_site.app$, app_site.portal$', 'app_site.app$', ownerRoles],
        ['request$portal', 'request', 'app_site.portal$', '', ownerRoles],
        ['app_user$users', 'app_user', 'app_site.app$, app_site.portal$', '', ['main_list_form$']],
        ['row_draft$shared', 'row_draft', 'app_site.app$, app_site.portal$', 'app_site.app$', ['main_object_form$']],
        ['row_draft$portal', 'row_draft', 'app_site.portal$', '', ['main_object_form$']],
    ]) {
        const values = ['sites$: [' + sites + ']', ...(scope ? ['main_form_sites$: [' + scope + ']'] : []),
            ...roles.map(role => role + ': true')].join(', ');
        const source = home.replaceAll('home_app', name).replace('import {app_site}', 'import {app_site, ' + owner + '}')
            .replace('render_form_$: FormJSX}', 'owner$: ' + owner + ', render_form_$: FormJSX}')
            .replace('route_path$: "home", sites$: [app_site.app$], main_home_form$: true', values);
        const target = directory + '/forms/' + name + '.tsx';
        await writeNew(target, source);
        canonicalFiles.add(target);
        forms.push(name);
    }
    await update('md-forms.tsx', ['/*<<MD*/', ...forms.map(name => 'import {' + name + '} from "./forms/' + name + '";'),
        'export const forms = [' + forms.join(', ') + '] as const;', '/*MD>>*/'].join('\n'));
    await completion(directory);

    const author = 'main-form-sites-authoring.tsx';
    await writeNew(author, `
import {initMetadata} from 'src/platform/metadata/metadata-init';
import {attr_ref_list, md_form, md_site} from 'src/platform/metadata/metadata';
import {saveConfigurationToTs, saveSitesToTs} from 'src/platform/configurator/save-to-ts';
import {buildPostgresConfigurationPayload$} from 'src/platform/configurator/save-to-pg';
import {makeActualTree$, metadataSiteChoices$} from './actual-tree';
import {refTarget$} from 'src/platform/runtime/impl-ref';
import {configuration, app_site} from '${directory}/md';
import {forms} from '${directory}/md-forms';
export async function run$({operation, problem, role, reverse}) {
    const byName = Object.fromEntries(forms.map(form => [form.name, form]));
    const home = byName.home_app, shared = byName['request$shared'], portal = byName['request$portal'], rowShared = byName['row_draft$shared'], rowPortal = byName['row_draft$portal'];
    const order = reverse ? [...forms].reverse() : forms;
    if (operation === 'runtime-duplicate') {
        for (const form of [shared, portal]) form.spec_$.staticFieldValues$ = () => ({main_object_form$: true});
        initMetadata(configuration, false, order.filter(form => form !== rowShared && form !== rowPortal));
        throw new Error('Duplicate object role was accepted');
    }
    if (operation === 'memory-runtime-list-role') {
        rowShared.spec_$.staticFieldValues$ = () => ({main_list_form$: true});
        initMetadata(configuration, false, [rowShared]);
        throw new Error('Memory object list role was accepted');
    }
    initMetadata(configuration, true, order);
    const descriptor = md_form.static_fields_$.main_form_sites$;
    if (!(descriptor instanceof attr_ref_list) || descriptor.value_type$.fields_$.value$.value_type$ !== md_site || descriptor.description$ !== 'Default form for sites')
        throw new Error('Missing configuration site-list descriptor');
    const flags = ${JSON.stringify(ownerRoles)};
    if (problem === 'unavailable') Object.assign(portal, {main_form_sites$: [app_site.admin$]});
    if (problem === 'no-role') Object.assign(shared, Object.fromEntries(flags.map(key => [key, false])));
    if (problem === 'conflict') {
        Object.assign(shared, {main_form_sites$: []});
        Object.assign(portal, Object.fromEntries(flags.map(key => [key, key === role])));
    }
    if (problem === 'memory-role') Object.assign(rowShared, {[role]: true});
    if (problem === 'memory-conflict') Object.assign(rowShared, {main_form_sites$: []});
    if (problem === 'home-conflict') Object.assign(home, {main_form_sites$: []});
    if (problem === 'owned-home-conflict') Object.assign(portal, {main_home_form$: true});
    if (operation === 'pg-payload') return buildPostgresConfigurationPayload$(configuration, 'fixture_form_sites', []).payload$.types.length;
    const tree = makeActualTree$(configuration);
    if (operation === 'inspector') {
        const root = [...tree][0], sites = [...root.children].find(row => row.md$ === md_site);
        const draft = app_site.getRef$(4);
        refTarget$(draft).predefined_name$ = 'draft$';
        sites.children.addLast().md$ = draft;
        const portalRow = [...sites.children].find(row => row.md$ === app_site.portal$);
        portalRow.marked_deleted$ = true;
        Object.assign(shared, {sites$: [app_site.app$, app_site.portal$, draft]});
        return [metadataSiteChoices$(root), metadataSiteChoices$(root, shared)].map(list => list.map(site => site.predefined_name$).sort());
    }
    if (operation === 'canonical') {
        const written = await saveConfigurationToTs(configuration, tree);
        await written.complete$();
        return written.written;
    }
    return (await saveSitesToTs(configuration, tree)).saved_sites;
}
`);
    const io = authoringIo(directory);
    assert.deepEqual(await execute(author, {operation: 'inspector'}), [['admin$', 'app$', 'draft$'], ['app$', 'draft$']]);
    await execute(author, {operation: 'canonical'}, io);
    for (const name of forms) {
        const source = await read('forms/' + name + '.tsx');
        if (name === 'request$shared' || name === 'row_draft$shared' || name === 'home_app') assert.match(source, /main_form_sites\$: \[app_site\.app\$\]/);
        else assert.doesNotMatch(source, /main_form_sites\$/);
    }
    assert.ok(await execute(author, {operation: 'pg-payload'}) > 0);
    assert.equal(await execute(author, {operation: 'sites'}, io), 2);
    for (const site of ['app', 'portal']) {
        const prefix = directory + '/sites/' + site + '$';
        const shared = await read('sites/' + site + '$/forms/request$shared.tsx');
        assert.doesNotMatch(shared, /main_form_sites\$|\bsites\$|\bapp_site\b/);
        for (const role of ownerRoles) assert.equal(shared.includes(role + ': true'), site === 'app', site + ': ' + role);
        const projected = 'main-form-sites-' + site + '.tsx';
        await writeNew(projected, `
import {initMetadata} from 'src/platform/metadata/metadata-init';
import {RuntimeForm} from 'src/platform/ui/form/runtime-form';
import {gAllOpenForms} from 'src/platform/runtime/globals';
import {forms} from '${prefix}/md-forms';
import {configuration, request, app_user, row_draft} from '${prefix}/md';
export async function run$() {
    initMetadata(configuration, false, forms);
    const byName = Object.fromEntries(forms.map(form => [form.name, form]));
    const shared = byName['request$shared'], expected = byName['request$${site === 'app' ? 'shared' : 'portal'}'];
    const expectedRow = byName['row_draft$${site === 'app' ? 'shared' : 'portal'}'];
    if (!expected || !shared || !expectedRow || !Object.values(configuration.children).includes(shared)) throw new Error('Explicit form unavailable');
    for (const key of ${JSON.stringify(ownerRoles)}) if (request[key] !== expected || expected[key] !== true)
        throw new Error('Wrong owner default: ' + key);
    if (row_draft.main_object_form$ !== expectedRow || expectedRow.main_object_form$ !== true)
        throw new Error('Wrong md_memory_object main_object_form$');
    if (app_user.main_list_form$ !== byName['app_user$users']) throw new Error('Default crossed object owners');
    const homes = forms.filter(form => form.main_home_form$);
    if (homes.length !== 1 || homes[0] !== byName['home_${site}']) throw new Error('Wrong site Home');
    // Capture the class passed across the public open_$ / manager boundary.
    let card;
    const opener = {open_form$(form, parameters) {
        card = new RuntimeForm(form, parameters);
        return card.close_promise_$;
    }};
    gAllOpenForms.add(opener);
    let closed;
    try { closed = shared.open_$({}); } finally { gAllOpenForms.delete(opener); }
    try {
        await card.when_initialized_$();
        if (card.form_class_$ !== shared || !card.jsx_$) throw new Error('Explicit form did not open');
    } finally { card.close$(undefined, {skip_before_close$:true}); }
    await closed;
    return forms.map(form => form.name);
}`);
        const available = await execute(projected);
        assert.ok(available.includes('home_app') && available.includes('request$shared'));
        assert.equal(available.includes('request$portal'), site === 'portal');
        assert.equal(available.includes('home_portal'), site === 'portal');
    }
    await typecheck(directory, 'main-form-sites');
    const failures = [
        ['unavailable', '', ['request$portal', 'admin$', 'sites$']],
        ['no-role', '', ['request$shared', 'main_form_sites$', 'role']],
        ['home-conflict', '', ['home_app', 'home_portal', 'configuration.main_home_form$', 'portal$']],
        ['owned-home-conflict', '', ['request$portal', 'home_portal', 'configuration.main_home_form$', 'portal$']],
        ['memory-role', 'main_list_form$', ['row_draft$shared: memory object and report owners support only main_object_form$']],
        ['memory-role', 'main_choice_form$', ['row_draft$shared: memory object and report owners support only main_object_form$']],
        ['memory-conflict', '', ['row_draft$shared', 'row_draft$portal', 'row_draft.main_object_form$', 'portal$']],
        ...ownerRoles.map(role => ['conflict', role, ['request$shared', 'request$portal', 'request.' + role, 'portal$']]),
    ];
    for (const operation of ['canonical', 'sites', 'pg-payload']) for (const [problem, role, words] of failures) {
        await assert.rejects(() => execute(author, {operation, problem, role}), error => {
            for (const word of words) assert.ok(error.message.includes(word), error.message);
            return true;
        });
    }
    await assert.rejects(() => execute(author, {operation: 'memory-runtime-list-role'}), /Memory object owners support only main_object_form\$/);
    for (const reverse of [false, true]) {
        await assert.rejects(() => execute(author, {operation: 'runtime-duplicate', reverse}), error => {
            for (const word of ['request.main_object_form$', 'request$shared', 'request$portal'])
                assert.ok(error.message.includes(word), error.message);
            return true;
        });
    }
    return {sites: 2, roles: 6, rejectedSaves: failures.length * 3, rejectedRuntimeOrders: 2};
}
