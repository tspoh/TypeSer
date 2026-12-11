import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sourceModulePaths$} from '../../platform/configurator/source-authoring.ts';

export async function checkSiteProjectionDependencies({
    directory,
    fixture,
    canonicalFiles,
    writeNew,
    execute,
    completion,
    authoringIo,
    typecheck,
    hashes,
}) {
    const file = relative => path.join(fixture, directory, relative);
    const read = relative => fs.readFile(file(relative), 'utf8');
    const update = (relative, source) => fs.writeFile(file(relative), source);

    const model = (await read('md.tsx'))
        .replace(
            'import {attr_ref,',
            `import type {attr_table_wrapper} from 'src/platform/metadata/tree-wrappers';
import type {RU, U} from 'src/platform/types/types';
import {attr_ref_union, attr_scalar_ref_union, attr_table, md_document, md_document_numerator, md_number, md_ref_union, md_scalar_ref_union, md_string, sys_codes_periodicity, sys_data_time, attr_ref,`,
        )
        .replace(
            'export type Configuration =',
            `import dep_lookup_handler$ from './triggers/dep_lookup-custom_trigger.sql?raw';\nexport type Configuration =`,
        )
        .replace(
            'app_site, app_user, request]',
            'app_site, app_user, request, site_label, site_amount, site_doc_code, portal_label, review_text, review_hidden, excluded_owner, excluded_row, excluded_union_target, contract_ref_target, site_ref_union, site_val_union, contract_ref_union, dep_series, dep_doc, item, portal_item, dep_in, dep_out, trigger]',
        )
        .replace('/*MD>>*/', () => `
export class site_label extends md_string {
    static spec_$ = {staticFieldValues$: () => ({code$: 0, description$: 'Site label', length$: 80})} as const satisfies MdModelClassSpec<typeof site_label>;
}
export class site_amount extends md_number {
    static spec_$ = {staticFieldValues$: () => ({code$: 0, description$: 'Site amount', digit_count$: 12, precision$: 2})} as const satisfies MdModelClassSpec<typeof site_amount>;
}
export class site_doc_code extends md_string {
    static spec_$ = {staticFieldValues$: () => ({code$: 0, description$: 'Document code', length$: 20})} as const satisfies MdModelClassSpec<typeof site_doc_code>;
}
export class portal_label extends md_string {
    static spec_$ = {staticFieldValues$: () => ({code$: 0, description$: 'Portal label', sites$: [app_site.portal$], length$: 40})} as const satisfies MdModelClassSpec<typeof portal_label>;
}
export type Review_text = typeof review_text;
export class review_text extends md_string {
    static spec_$ = {staticFieldValues$: () => ({code$: 0, description$: 'Review text', length$: 64})} as const satisfies MdModelClassSpec<typeof review_text>;
}
export class review_hidden extends md_catalog {
    declare description$: string;
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, description$: 'Review hidden', sites$: []}),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}}),
    } as const satisfies MdModelClassSpec<typeof review_hidden>;
}
export class excluded_owner extends md_catalog {
    declare description$: string;
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, description$: 'Excluded owner', sites$: []}),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}}),
    } as const satisfies MdModelClassSpec<typeof excluded_owner>;
}
export class excluded_row extends md_memory_object {
    declare note$: string;
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, description$: 'Excluded row', sites$: []}),
        instanceFields$: () => ({note$: {role: attr_scalar, type: sys_string100, code$: 0}}),
    } as const satisfies MdModelClassSpec<typeof excluded_row>;
}
export class excluded_union_target extends md_catalog {
    declare description$: string;
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, description$: 'Excluded target', sites$: []}),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}}),
    } as const satisfies MdModelClassSpec<typeof excluded_union_target>;
}
export class contract_ref_target extends md_catalog {
    declare description$: string;
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, description$: 'Contract ref target', sites$: []}),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}}),
    } as const satisfies MdModelClassSpec<typeof contract_ref_target>;
}
export class site_ref_union extends md_ref_union {
    declare static types$: typeof request | typeof excluded_union_target;
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, sites$: [app_site.app$]}),
        types$: () => [request, excluded_union_target],
    } as const satisfies MdModelClassSpec<typeof site_ref_union>;
}
export class site_val_union extends md_scalar_ref_union {
    declare static types$: typeof site_amount | typeof request;
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, sites$: [app_site.app$]}),
        types$: () => [site_amount, request],
    } as const satisfies MdModelClassSpec<typeof site_val_union>;
}
export class contract_ref_union extends md_ref_union {
    declare static types$: typeof request | typeof contract_ref_target;
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, sites$: [app_site.app$]}),
        types$: () => [request, contract_ref_target],
    } as const satisfies MdModelClassSpec<typeof contract_ref_union>;
}
export class dep_series extends md_document_numerator {
    declare static readonly annual$: dep_series;
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0}),
        values$: () => ({annual$: {code$: 0, code_type$: site_doc_code, codes_periodicity$: sys_codes_periodicity.year$}}),
    } as const satisfies MdModelClassSpec<typeof dep_series>;
}
export class dep_doc extends md_document {
    declare code$: string;
    declare date$: Date;
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, sites$: [app_site.app$], codes_periodicity$: dep_series.annual$}),
        instanceFields$: () => ({code$: {role: attr_standard, type: site_doc_code}, date$: {role: attr_standard, type: sys_data_time}}),
    } as const satisfies MdModelClassSpec<typeof dep_doc>;
}
export class item extends md_catalog {
    declare description$: string;
    declare owner$: Ref<excluded_owner>;
    declare amount$: number;
    declare lines$: attr_table_wrapper<excluded_row>;
    declare target$: RU<typeof site_ref_union>;
    declare choice$: U<typeof site_val_union>;
    static text_limit$(type$: Review_text) { return type$.length$; }
    static text_meta$(type$: typeof review_text) { return type$.length$; }
    static hidden_id$(ref$: Ref<review_hidden>) { return ref$.ref_guid_$; }
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, description$: 'Site item', sites$: [app_site.app$]}),
        instanceFields$: () => ({
            description$: {role: attr_standard, type: site_label},
            owner$: {role: attr_standard, type: excluded_owner},
            amount$: {role: attr_scalar, type: site_amount, code$: 0},
            lines$: {role: attr_table, type: excluded_row, code$: 0},
            target$: {role: attr_ref_union, type: site_ref_union, code$: 0},
            choice$: {role: attr_scalar_ref_union, type: site_val_union, code$: 0},
        }),
    } as const satisfies MdModelClassSpec<typeof item>;
}
export class portal_item extends md_catalog {
    declare description$: string;
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, description$: 'Portal item', sites$: [app_site.portal$]}),
        instanceFields$: () => ({description$: {role: attr_standard, type: portal_label}}),
    } as const satisfies MdModelClassSpec<typeof portal_item>;
}
export class dep_in extends md_memory_object {
    declare target$: Ref<contract_ref_target>;
    declare choice$: RU<typeof contract_ref_union>;
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, sites$: [app_site.app$]}),
        instanceFields$: () => ({
            target$: {role: attr_ref, type: contract_ref_target, code$: 0},
            choice$: {role: attr_ref_union, type: contract_ref_union, code$: 0},
        }),
    } as const satisfies MdModelClassSpec<typeof dep_in>;
}
export class dep_out extends md_memory_object {
    declare found$: Ref<contract_ref_target>;
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, sites$: [app_site.app$]}),
        instanceFields$: () => ({found$: {role: attr_ref, type: contract_ref_target, code$: 0}}),
    } as const satisfies MdModelClassSpec<typeof dep_out>;
}
export class trigger extends md_trigger {
    declare static readonly dep_lookup$: trigger;
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0}),
        values$: () => ({
            dep_lookup$: {
                code$: 0, trigger_type$: sys_trigger_type.custom_trigger$,
                in_type$: dep_in, out_type$: dep_out, event_source$: [], sites$: [app_site.app$],
                handler$: __IS_DEV__ ? dep_lookup_handler$ : '',
            },
        }),
    } as const satisfies MdModelClassSpec<typeof trigger>;
}
/*MD>>*/`);

    await update('md.tsx', model);
    const triggerFile = directory + '/triggers/dep_lookup-custom_trigger.sql';
    await writeNew(triggerFile, '--<<MD\n-- Trigger type: custom_trigger\n--MD>>\n$$\nBEGIN\nEND;\n$$ LANGUAGE plpgsql;\n');
    canonicalFiles.add(triggerFile);

    const homeSource = await read('forms/home_app.tsx');
    const ownedForm = homeSource
        .replaceAll('home_app', 'excluded_owner$card')
        .replace('import {app_site}', 'import {app_site, excluded_owner}')
        .replace('render_form_$: FormJSX}', 'owner$: excluded_owner, render_form_$: FormJSX}')
        .replace('route_path$: "home", sites$: [app_site.app$], main_home_form$: true', 'sites$: [app_site.app$], main_object_form$: true');
    const ownedFormPath = directory + '/forms/excluded_owner$card.tsx';
    await writeNew(ownedFormPath, ownedForm);
    canonicalFiles.add(ownedFormPath);
    await update('md-forms.tsx', [
        '/*<<MD*/',
        'import {home_app} from "./forms/home_app";',
        'import {home_portal} from "./forms/home_portal";',
        'import {excluded_owner$card} from "./forms/excluded_owner$card";',
        'export const forms = [home_app, home_portal, excluded_owner$card] as const;',
        '/*MD>>*/',
    ].join('\n') + '\n');

    await completion(directory);

    const entry = 'site-projection-deps-authoring.tsx';
    await writeNew(entry, `
import {initMetadata} from 'src/platform/metadata/metadata-init';
import * as md$ from '${directory}/md';
import {forms} from '${directory}/md-forms';
import {saveConfigurationToTs, saveSitesToTs} from 'src/platform/configurator/save-to-ts';
import {makeActualTree$} from './actual-tree';
export async function run$(operation$) {
    initMetadata(md$.configuration, true, forms);
    const tree$ = makeActualTree$(md$.configuration);
    if (operation$ === 'canonical') {
        const saved$ = await saveConfigurationToTs(md$.configuration, tree$);
        await saved$.complete$();
        return {written: saved$.written};
    }
    return await saveSitesToTs(md$.configuration, tree$);
}
`);
    const io = authoringIo(directory);
    const readOnlyIo = async (url, options) => {
        const endpoint = String(url).slice('/api/dev/'.length);
        if (endpoint === 'clear-site-forms' || endpoint === 'recreate-from-md') {
            throw new Error('Site write must not execute on dependency refusal: ' + endpoint);
        }
        return io(url, options);
    };

    await execute(entry, 'canonical', io);

    let refusalMessage = '';
    await assert.rejects(() => execute(entry, 'sites', readOnlyIo), error => {
        refusalMessage = error.message;
        return true;
    });
    const expectedErrors = [
        'Site app$: item.description$ references site_label - missing',
        'Site app$: item.amount$ references site_amount - missing',
        'Site app$: item.owner$ references excluded_owner - missing',
        'Site app$: item.lines$ references excluded_row - missing',
        'Site app$: site_ref_union.types$ references excluded_union_target - missing',
        'Site app$: site_val_union.types$ references site_amount - missing',
        'Site app$: dep_doc.code$ references site_doc_code - missing',
        'Site app$: dep_series.annual$.code_type$ references site_doc_code - missing',
        'Site app$: excluded_owner$card.owner$ references excluded_owner - missing',
    ];
    for (const expected of expectedErrors) {
        assert.ok(refusalMessage.includes(expected), `Expected refusal "${expected}", got:\n${refusalMessage}`);
    }

    // Assign app$ to every required dependency and verify positive Save Sites + typecheck + materialization.
    let fixedModel = await read('md.tsx');
    for (const [pattern, replacement] of [
        [/length\$: 80, code\$: (\d+), description\$: "Site label"/, 'length$: 80, sites$: [app_site.app$], code$: $1, description$: "Site label"'],
        [/digit_count\$: 12, precision\$: 2, code\$: (\d+), description\$: "Site amount"/, 'digit_count$: 12, precision$: 2, sites$: [app_site.app$], code$: $1, description$: "Site amount"'],
        [/length\$: 20, code\$: (\d+), description\$: "Document code"/, 'length$: 20, sites$: [app_site.app$], code$: $1, description$: "Document code"'],
        [/sites\$: \[\], code\$: (\d+), description\$: "Excluded owner"/, 'sites$: [app_site.app$], code$: $1, description$: "Excluded owner"'],
        [/sites\$: \[\], code\$: (\d+), description\$: "Excluded row"/, 'sites$: [app_site.app$], code$: $1, description$: "Excluded row"'],
        [/sites\$: \[\], code\$: (\d+), description\$: "Excluded target"/, 'sites$: [app_site.app$], code$: $1, description$: "Excluded target"'],
    ]) {
        assert.match(fixedModel, pattern, 'Expected canonical marker: ' + pattern);
        fixedModel = fixedModel.replace(pattern, replacement);
    }
    await update('md.tsx', fixedModel);
    await execute(entry, 'canonical', io);
    const saved = await execute(entry, 'sites', io);
    assert.equal(saved.saved_sites, 2);
    const appSiteMd = await read('sites/app$/md.tsx');
    const portalSiteMd = await read('sites/portal$/md.tsx');
    assert.ok(
        appSiteMd.includes('import type {Review_text, review_hidden, review_text} from "../../md";'),
        'Projected app site must emit type-only imports for excluded symbols used in preserved method signatures',
    );
    assert.ok(!appSiteMd.includes('export class review_text') && !appSiteMd.includes('export class review_hidden'),
        'Type-only referenced classes must stay excluded from runtime site exports');
    assert.ok(!portalSiteMd.includes('Review_text') && !portalSiteMd.includes('review_text') && !portalSiteMd.includes('review_hidden'),
        'Unrelated site must not receive unused canonical type imports');
    await typecheck(directory, 'site-projection-deps');

    for (const site of ['app', 'portal']) {
        const materializeEntry = `site-projection-deps-${site}-materialize.tsx`;
        await writeNew(materializeEntry, `
import {initMetadata} from 'src/platform/metadata/metadata-init';
import * as md$ from '${directory}/sites/${site}$/md';
import {forms} from '${directory}/sites/${site}$/md-forms';
export function run$() {
    initMetadata(md$.configuration, false, forms);
    ${site === 'app'
        ? `if (md$.item.fields_$.description$.value_type$ !== md$.site_label || md$.item.fields_$.amount$.value_type$ !== md$.site_amount ||
            md$.item.fields_$.owner$.value_type$ !== md$.excluded_owner || md$.item.fields_$.lines$.value_type$ !== md$.excluded_row ||
            md$.dep_doc.fields_$.code$.value_type$ !== md$.site_doc_code ||
            md$.dep_in.fields_$.target$.value_type$ !== md$.contract_ref_target ||
            !md$.contract_ref_union.types_$.includes(md$.contract_ref_target) ||
            !md$.contract_ref_target.reference_only_$) throw new Error('Projected app dependencies mismatch');
        if ('review_text' in md$ || 'review_hidden' in md$) throw new Error('Type-only excluded classes leaked into runtime site exports');
        if (md$.item.text_limit$({length$: 64} as never) !== 64 || md$.item.text_meta$({length$: 64} as never) !== 64) {
            throw new Error('Preserved methods with excluded type signatures failed at runtime');
        }`
        : `if (md$.portal_item.fields_$.description$.value_type$ !== md$.portal_label) throw new Error('Projected portal scalar mismatch');`}
    return {site: ${JSON.stringify(site)}, forms: forms.map(form$ => form$.name)};
}
`);
        await execute(materializeEntry);
    }

    // Break only the second site (portal$) with a runtime value reference in preserved class code and verify refusal before any write.
    const validHashes = await hashes(directory);
    const validModel = await read('md.tsx');
    const brokenRuntimeMethod = validModel.replace(
        'export class portal_item extends md_catalog {',
        'export class portal_item extends md_catalog {\n    static bad_runtime$() { return review_text.length$; }',
    );
    assert.notEqual(brokenRuntimeMethod, validModel);
    await update('md.tsx', brokenRuntimeMethod);
    await assert.rejects(
        () => execute(entry, 'sites', readOnlyIo),
        /Site portal\$: preserved source references review_text - missing/,
    );
    assert.deepEqual(await hashes(directory), validHashes, 'Runtime value refusal in preserved method must leave previous site projections untouched');

    // Break both sites via a runtime value reference in an outside-MD helper function and verify refusal before any write.
    const brokenOutsideHelper = validModel.replace(
        'export class portal_item extends md_catalog {',
        'export class portal_item extends md_catalog {\n    static auxiliary$() { return review_length$(); }',
    ) + '\nexport function review_length$() { return review_text.length$; }\n';
    await update('md.tsx', brokenOutsideHelper);
    let outsideRefusal = '';
    await assert.rejects(() => execute(entry, 'sites', readOnlyIo), error => {
        outsideRefusal = error.message;
        return true;
    });
    assert.ok(outsideRefusal.includes('Site app$: preserved source references review_text - missing'), outsideRefusal);
    assert.ok(outsideRefusal.includes('Site portal$: preserved source references review_text - missing'), outsideRefusal);
    assert.deepEqual(await hashes(directory), validHashes, 'Outside-MD runtime refusal must leave previous site projections untouched');

    // Break portal$ via a parameter default initializer referencing excluded review_text while the body declares var review_text.
    const brokenParamDefault = validModel.replace(
        'export class portal_item extends md_catalog {',
        'export class portal_item extends md_catalog {\n    static auxiliary$(value$: number = review_text.length$) {\n        var review_text = 0;\n        return value$ + review_text;\n    }',
    );
    assert.notEqual(brokenParamDefault, validModel);
    await update('md.tsx', brokenParamDefault);
    await assert.rejects(
        () => execute(entry, 'sites', readOnlyIo),
        /Site portal\$: preserved source references review_text - missing/,
    );
    assert.deepEqual(await hashes(directory), validHashes, 'Parameter-initializer runtime refusal must leave previous site projections untouched');

    // Break portal$ via a switch discriminant referencing excluded review_text while a case declares const review_text.
    const brokenSwitchDiscriminant = validModel.replace(
        'export class portal_item extends md_catalog {',
        'export class portal_item extends md_catalog {\n    static auxiliary$() {\n        switch (review_text.length$) {\n            case 0:\n                const review_text = 3;\n                return review_text;\n            default:\n                return 1;\n        }\n    }',
    );
    assert.notEqual(brokenSwitchDiscriminant, validModel);
    await update('md.tsx', brokenSwitchDiscriminant);
    await assert.rejects(
        () => execute(entry, 'sites', readOnlyIo),
        /Site portal\$: preserved source references review_text - missing/,
    );
    assert.deepEqual(await hashes(directory), validHashes, 'Switch-discriminant runtime refusal must leave previous site projections untouched');

    // Break portal$ via a genuine external reference inside a local enum initializer and verify refusal before any write.
    const brokenEnumInitializer = validModel.replace(
        'export class portal_item extends md_catalog {',
        'export class portal_item extends md_catalog {\n    static auxiliary$() {\n        enum Local { a = 1, b = review_text.length$ }\n        return Local.b;\n    }',
    );
    assert.notEqual(brokenEnumInitializer, validModel);
    await update('md.tsx', brokenEnumInitializer);
    await assert.rejects(
        () => execute(entry, 'sites', readOnlyIo),
        /Site portal\$: preserved source references review_text - missing/,
    );
    assert.deepEqual(await hashes(directory), validHashes, 'Enum-initializer runtime refusal must leave previous site projections untouched');

    // Break only the second site (portal$) via an excluded field scalar and verify refusal before any write.
    const brokenSecondSite = validModel.replace(
        'sites$: [app_site.portal$], code$: ',
        'code$: ',
    );
    assert.notEqual(brokenSecondSite, validModel);
    await update('md.tsx', brokenSecondSite);
    await assert.rejects(
        () => execute(entry, 'sites', readOnlyIo),
        /Site portal\$: portal_item\.description\$ references portal_label - missing/,
    );
    assert.deepEqual(await hashes(directory), validHashes, 'Failed Save Sites must leave previous site projections untouched');

    // Positive outside-MD type-only annotation: compiles and runs on both sites without leaking runtime exports.
    const outsideTypeOnlyModel = validModel + '\nexport function review_length$(type$: Review_text) { return type$.length$; }\n';
    await update('md.tsx', outsideTypeOnlyModel);
    const savedOutsideType = await execute(entry, 'sites', io);
    assert.equal(savedOutsideType.saved_sites, 2);
    assert.ok((await read('sites/portal$/md.tsx')).includes('import type {Review_text} from "../../md";'),
        'Outside-MD type-only parameter annotation must receive canonical import type on every site');
    await typecheck(directory, 'site-projection-deps-outside-type');
    await writeNew('site-projection-deps-outside-type-run.tsx', `
import {initMetadata} from 'src/platform/metadata/metadata-init';
import * as md$ from '${directory}/sites/portal$/md';
import {forms} from '${directory}/sites/portal$/md-forms';
export function run$() {
    initMetadata(md$.configuration, false, forms);
    if ('review_text' in md$) throw new Error('Excluded scalar leaked into portal site');
    if (md$.review_length$({length$: 64} as never) !== 64) throw new Error('Outside-MD typed helper mismatch');
    return {ok: true};
}
`);
    await execute('site-projection-deps-outside-type-run.tsx');

    // Positive merged value/type alias + re-exported type: outside-MD value Review_text and export type { Review_text as PublicScalar }.
    const valueAliasModel = validModel.replace(
        'export class portal_item extends md_catalog {',
        'export class portal_item extends md_catalog {\n    static auxiliary$() { return Review_text(); }',
    ) + '\nexport const Review_text = () => 64;\nexport type { Review_text as PublicScalar };\n';
    await update('md.tsx', valueAliasModel);
    const savedValueAlias = await execute(entry, 'sites', io);
    assert.equal(savedValueAlias.saved_sites, 2);
    const appValueAliasMd = await read('sites/app$/md.tsx');
    const portalValueAliasMd = await read('sites/portal$/md.tsx');
    assert.ok(appValueAliasMd.includes('export type Review_text = import("../../md").Review_text;'),
        'App site must emit merged type alias when Review_text is both referenced as a type and declared as an exported value');
    assert.ok(portalValueAliasMd.includes('export type Review_text = import("../../md").Review_text;'),
        'Portal site must also preserve canonical type meaning for export type { Review_text as PublicScalar }');
    assert.ok(!portalValueAliasMd.includes('import type {Review_text}'),
        'Portal site must not emit conflicting import type for Review_text value binding');
    await typecheck(directory, 'site-projection-deps-value-alias');
    const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
    const consumerFiles = [];
    for (const site of ['app', 'portal']) {
        const consumerPath = file(`sites/${site}$/frev12-consumer.ts`);
        await fs.writeFile(consumerPath, 'import type {PublicScalar} from "./md";\nexport function read(v: PublicScalar) { return v.length$; }\n');
        consumerFiles.push(consumerPath);
    }
    try {
        const baseTsconfig = JSON.parse(await fs.readFile(path.join(fixture, 'site-projection-deps-value-alias-tsconfig.json'), 'utf8'));
        const consumerTsconfig = path.join(fixture, 'site-projection-deps-frev12-consumer-tsconfig.json');
        await fs.writeFile(consumerTsconfig, JSON.stringify({...baseTsconfig, files: [...baseTsconfig.files, ...consumerFiles]}, null, 2));
        const consumerTyped = spawnSync(
            process.execPath,
            [path.join(repoRoot, 'node_modules/typescript/bin/tsc'), '--project', consumerTsconfig, '--noEmit'],
            {cwd: fixture, encoding: 'utf8', windowsHide: true},
        );
        assert.equal(consumerTyped.status, 0, consumerTyped.stdout + consumerTyped.stderr);
    } finally {
        for (const consumerPath of consumerFiles) await fs.rm(consumerPath, {force: true});
    }
    for (const site of ['app', 'portal']) {
        const aliasEntry = `site-projection-deps-value-alias-${site}.tsx`;
        await writeNew(aliasEntry, `
import {initMetadata} from 'src/platform/metadata/metadata-init';
import * as md$ from '${directory}/sites/${site}$/md';
import {forms} from '${directory}/sites/${site}$/md-forms';
export function run$() {
    initMetadata(md$.configuration, false, forms);
    if (md$.Review_text() !== 64) throw new Error('Exported Review_text value mismatch');
    ${site === 'app'
        ? `if (md$.item.text_limit$({length$: 64} as never) !== 64) throw new Error('App item text_limit$ mismatch');`
        : `if (md$.portal_item.auxiliary$() !== 64) throw new Error('Portal auxiliary$ must return 64');`}
    return {site: ${JSON.stringify(site)}, value: md$.Review_text()};
}
`);
        await execute(aliasEntry);
    }

    // Positive FREV-14 variant 1: imported value aliased as Review_text alongside canonical type Review_text.
    const importedAliasModel = validModel.replace(
        'export class portal_item extends md_catalog {',
        'export class portal_item extends md_catalog {\n    static auxiliary$() { return Review_text.name$; }',
    ) + '\nimport {keyNames$ as Review_text} from "src/platform/core/key-names";\n';
    await update('md.tsx', importedAliasModel);
    const savedImportedAlias = await execute(entry, 'sites', io);
    assert.equal(savedImportedAlias.saved_sites, 2);
    assert.ok((await read('sites/app$/md.tsx')).includes('export type Review_text = import("../../md").Review_text;'),
        'Imported value alias must trigger merged type alias on app site instead of conflicting import type');
    await typecheck(directory, 'site-projection-deps-imported-alias');
    await writeNew('site-projection-deps-imported-alias-portal.tsx', `
import {initMetadata} from 'src/platform/metadata/metadata-init';
import * as md$ from '${directory}/sites/portal$/md';
import {forms} from '${directory}/sites/portal$/md-forms';
export function run$() {
    initMetadata(md$.configuration, false, forms);
    if (md$.portal_item.auxiliary$() !== 'name$') throw new Error('Imported Review_text value mismatch');
    return {ok: true};
}
`);
    await execute('site-projection-deps-imported-alias-portal.tsx');

    // Positive FREV-14 variant 2: ambient export declare function Review_text(): number alongside canonical type Review_text.
    const declaredFnModel = validModel.replace(
        'export class portal_item extends md_catalog {',
        'export class portal_item extends md_catalog {\n    static auxiliary$() { return 64; }',
    ) + '\nexport declare function Review_text(): number;\n';
    await update('md.tsx', declaredFnModel);
    const savedDeclaredFn = await execute(entry, 'sites', io);
    assert.equal(savedDeclaredFn.saved_sites, 2);
    assert.ok((await read('sites/app$/md.tsx')).includes('export type Review_text = import("../../md").Review_text;'),
        'Ambient declare function must trigger merged type alias on app site to avoid TS2440');
    await typecheck(directory, 'site-projection-deps-declared-fn');

    // Positive FREV-15: local enum whose member shares the name of excluded review_text.
    const localEnumModel = validModel.replace(
        'export class portal_item extends md_catalog {',
        'export class portal_item extends md_catalog {\n    static auxiliary$() {\n        enum Local { review_text = 1, valid = review_text + 1 }\n        return Local.valid;\n    }',
    );
    await update('md.tsx', localEnumModel);
    const savedLocalEnum = await execute(entry, 'sites', io);
    assert.equal(savedLocalEnum.saved_sites, 2);
    await typecheck(directory, 'site-projection-deps-local-enum');
    await writeNew('site-projection-deps-local-enum-portal.tsx', `
import {initMetadata} from 'src/platform/metadata/metadata-init';
import * as md$ from '${directory}/sites/portal$/md';
import {forms} from '${directory}/sites/portal$/md-forms';
export function run$() {
    initMetadata(md$.configuration, false, forms);
    if (md$.portal_item.auxiliary$() !== 2) throw new Error('Local enum auxiliary$ must return 2');
    return {ok: true};
}
`);
    await execute('site-projection-deps-local-enum-portal.tsx');

    // T-01: cross-form import projection (same-site rewrite + type-only excluded form + excluded value import preflight refusal).
    await update('md.tsx', validModel);
    const baseHomeApp = await read('forms/home_app.tsx');
    const baseHomePortal = await read('forms/home_portal.tsx');
    const baseOwnedCard = await read('forms/excluded_owner$card.tsx');
    await update('forms/home_portal.tsx', baseHomePortal + '\nexport type PortalOnlyNote$ = {readonly label$: string};\n');
    await update('forms/excluded_owner$card.tsx', baseOwnedCard + '\nexport type CardOpenHint$ = {readonly tag$: string};\n');
    await writeNew(directory + '/effect-order.ts', 'export const order: string[] = [];\n');
    await writeNew(directory + '/effect-before.ts', 'import {order} from "./effect-order"; order.push("before");\n');
    await writeNew(directory + '/effect-bound.ts', 'import {order} from "./effect-order"; export const stamp = order.push("bound");\n');
    await writeNew(directory + '/effect-after.ts', 'import {order} from "./effect-order"; order.push("after");\n');
    await writeNew(directory + '/guide.css', '.guide { color: blue; }\n');
    const effects = ['../effect-before', '../guide.css', '../effect-bound', '../effect-after', '../guide.css'];
    await update('forms/home_app.tsx', [
        'import "../effect-before";',
        'import "../guide.css";',
        'import {stamp} from "../effect-bound";',
        'import "../effect-after";',
        'import "../guide.css";',
        'import {order} from "../effect-order";',
        'import {excluded_owner$card as ProjectedCard$, type CardOpenHint$} from "./excluded_owner$card";',
        'import type {PortalOnlyNote$} from "./home_portal";',
        baseHomeApp,
        'export function cross_form_check$(hint$: CardOpenHint$, note$?: PortalOnlyNote$) {',
        '    return {card$: ProjectedCard$, hasOpen$: typeof ProjectedCard$.open_$ === "function", hasRender$: typeof ProjectedCard$.render_form_$ === "function", hint$, note$, order, stamp};',
        '}',
        '',
    ].join('\n'));
    await execute(entry, 'canonical', io);
    const orderedEffects = source => sourceModulePaths$(source).filter(module => /\/(effect-before|guide\.css|effect-bound|effect-after)$/.test(module));
    assert.deepEqual(orderedEffects(await read('forms/home_app.tsx')), effects);
    const savedCrossForm = await execute(entry, 'sites', io);
    assert.equal(savedCrossForm.saved_sites, 2);
    const projectedHomeApp = await read('sites/app$/forms/home_app.tsx');
    assert.deepEqual(orderedEffects(projectedHomeApp), effects.map(module => '../../' + module));
    assert.ok(projectedHomeApp.includes('from "./excluded_owner$card"'),
        'Cross-form import of same-site form must rewrite to ./excluded_owner$card');
    assert.ok(!projectedHomeApp.includes('../../../forms/excluded_owner$card'),
        'Projected form must not import canonical ../../../forms/excluded_owner$card');
    assert.ok(projectedHomeApp.includes('import type {PortalOnlyNote$} from "../../../forms/home_portal"'),
        'Type-only import from an excluded form must be allowed and point to canonical form');
    await typecheck(directory, 'site-projection-deps-cross-form');
    await writeNew('site-projection-deps-cross-form-run.tsx', `
import {initMetadata} from 'src/platform/metadata/metadata-init';
import * as md$ from '${directory}/sites/app$/md';
import {forms} from '${directory}/sites/app$/md-forms';
import {cross_form_check$} from '${directory}/sites/app$/forms/home_app';
export function run$() {
    initMetadata(md$.configuration, false, forms);
    const card$ = forms.find(form$ => form$.name === 'excluded_owner$card');
    const result$ = cross_form_check$({tag$: 'ok'});
    if (!card$ || result$.card$ !== card$ || !result$.hasOpen$ || !result$.hasRender$) {
        throw new Error('Cross-form import did not resolve to initialized site-projected form class');
    }
    return {order: result$.order, stamp: result$.stamp};
}
`);
    assert.deepEqual(await execute('site-projection-deps-cross-form-run.tsx'), {order: ['before', 'bound', 'after'], stamp: 2});

    // Negative T-01: value import of a form excluded from app$ must fail preflight before any write.
    const crossFormHashes = await hashes(directory);
    await update('forms/home_app.tsx', 'import {home_portal} from "./home_portal";\n' + baseHomeApp + '\nexport function bad_cross_form$() { return home_portal; }\n');
    await assert.rejects(
        () => execute(entry, 'sites', readOnlyIo),
        /Site app\$: home_app imports form home_portal - missing/,
    );
    assert.deepEqual(await hashes(directory), crossFormHashes, 'Missing cross-form value import must leave previous site projections untouched');
    await update('forms/home_app.tsx', baseHomeApp);
    await update('forms/home_portal.tsx', baseHomePortal);
    await update('forms/excluded_owner$card.tsx', baseOwnedCard);

    return {
        refusedDependencies: expectedErrors.length,
        positiveSites: 2,
        preservedTypeOnlyImports: true,
        outsideTypeOnlyHelper: true,
        mergedValueAlias: true,
        reexportedTypeConsumer: true,
        importedAndDeclaredAlias: true,
        localEnumMember: true,
        secondSiteNoPartialWrite: true,
        crossFormSiteProjection: true,
    };
}
