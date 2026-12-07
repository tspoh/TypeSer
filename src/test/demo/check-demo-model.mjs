import fs from 'node:fs/promises';
import {realpathSync} from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {build} from 'vite';
import {devClassSourcePlugin} from '../../tooling/vite-dev-class-source.ts';
import {createFixtureBrowserContext} from '../fixtures/browser-context.mjs';

async function main() {
    const root = realpathSync(process.cwd());
    await fs.access(path.join(root, 'common-resources/typeser-demo-apps.json'));
    const checksRoot = path.join(root, '.local/demo-model-checks');
    await fs.mkdir(checksRoot, {recursive: true});
    const directory = await fs.mkdtemp(path.join(checksRoot, 'run-'));
    const entry = path.join(directory, 'os03-demo-model-entry.tsx');
    assert.equal(process.argv.length, 2, 'This source check accepts no arguments and never writes configuration sources');
    await fs.writeFile(entry, `
import {initMetadata} from 'src/platform/metadata/metadata-init';
import {checkUuidScalar$} from 'src/test/fixtures/check-uuid-scalar';
import {md_trigger, md_independent_info_register, attr_standard, metadataFieldId$, sys_string100, sys_info_register_field_kind} from 'src/platform/metadata/metadata';
import {qFieldPathIds$} from 'src/platform/query/dynamic-view-settings-context';
import {checkListFieldRestrictions$} from 'src/test/demo/check-list-field-restrictions';
import {checkListOptions$} from 'src/test/demo/check-list-options';
import {demo_stock_document, demo_stock_access, demo_warehouse} from 'solutions.demo/demo_typeser/md';
import {demo_stock_access$form_object} from 'solutions.demo/demo_typeser/forms/demo_stock_access$form_object';
import {effectiveChoiceFoldersAndItems$} from 'src/platform/metadata/hierarchy';
import {ui_enum_folders_and_items} from 'src/platform/metadata/metadata';
import {demo_goods_receipts} from 'solutions.demo/demo_typeser/forms/demo_goods_receipts';
import {q_comparison, q_settings_item_view_mode} from 'src/platform/query/query-metadata';
import {RuntimeForm} from 'src/platform/ui/form/runtime-form';
import {configuration, app_site, app_user, trigger, demo_request_state, demo_request, demo_request_permission} from 'solutions.demo/demo_typeser/md';
import {forms} from 'solutions.demo/demo_typeser/md-forms';
import {demo_home} from 'solutions.demo/demo_typeser/forms/demo_home';
import {demo_request$form_object} from 'solutions.demo/demo_typeser/forms/demo_request$form_object';
import {demo_attachment, demo_attachment_owner, demo_attachment_file, demo_sku, demo_sku_kind, demo_sku_property, demo_sku_kind_property} from 'solutions.demo/demo_typeser/md';
import {demo_integration_home} from 'solutions.demo/demo_typeser/forms/demo_integration_home';
import {buildPostgresConfigurationPayload$} from 'src/platform/configurator/save-to-pg';
import {triggerKind$, triggerSqlFileName$, triggerManagedSql$, triggerRegisterContext$} from 'src/platform/configurator/trigger-source';
export function run$(confMode$: boolean) {
    const checks$: string[] = [];
    function expect$(condition$: unknown, message$: string) {if (!condition$) throw new Error(message$); checks$.push(message$);}
    initMetadata(configuration, confMode$, forms);
    checkUuidScalar$(expect$);
    const grant$ = new RuntimeForm(demo_stock_access$form_object, {main$: demo_stock_access.create_new_$()});
    const grantRoot$ = grant$.jsx_$.props.content$;
    Reflect.construct(grantRoot$.type, [grantRoot$.props]).render();
    const warehouses$ = grant$.items$.Warehouses$;
    const folderRef$ = demo_warehouse.operations$.ref$;
    const choice$ = warehouses$.data_path$.addLast({value$: folderRef$});
    const rowField$ = choice$.metadata_$.fields_$.value$;
    expect$(effectiveChoiceFoldersAndItems$(grant$.items$.Warehouse$, rowField$, demo_warehouse) === ui_enum_folders_and_items.folders_and_items$,
        'The Warehouse access row editor offers warehouse folders and individual warehouses');
    expect$(choice$.value$ === folderRef$, 'A chosen warehouse folder fits the access row');
    grant$.close$();
    checkListOptions$(expect$);
    const journalForm$ = new RuntimeForm(demo_goods_receipts, {});
    checkListFieldRestrictions$(expect$, demo_stock_document, journalForm$.items$.Entries$);
    journalForm$.close$();
    expect$(configuration.code$ === 201 && app_site.code$ === 202 && app_user.code$ === 1 && trigger.code$ === 203 && demo_home.code$ === 204, 'Existing configuration identities preserved');
    expect$(trigger.initialize$.code$ === 1 && trigger.allow_local_substitution$.code$ === 2, 'Existing trigger identities preserved');
    const triggerContainers$ = Object.values(configuration.children).filter(type$ => type$.prototype instanceof md_trigger);
    expect$(triggerContainers$.length === 1 && triggerContainers$[0] === trigger, 'Single trigger container follows the authoring contract');
    expect$(Object.hasOwn(demo_request_state.fields_$, 'description$') && demo_request_state.fields_$.description$.metadata_$ === attr_standard && demo_request_state.fields_$.description$.value_type$ === sys_string100, 'Status enum declares its required own standard description');
    expect$([trigger.app_user$read$, trigger.app_user$write$, trigger.demo_request$read$, trigger.demo_request$write$].map(value$ => value$.code$).join(',') === '3,4,5,6', 'Policy operation codes preserved in trigger203');
    expect$(!Object.values(configuration.children).some(type$ => type$.code$ === 207 || type$.code$ === 208), 'Retired source-only trigger container codes are not reassigned');
    expect$(demo_request.main_object_form$ === demo_request$form_object && demo_request$form_object.owner$ === demo_request, 'Native object form attached to request class');
    expect$(!Object.keys(configuration.children).some(name$ => /^demo_(?:project|issue|epic)(?:_|$)/.test(name$)), 'Retired task types are absent');
    expect$(trigger.demo_attachment$delete$.code$ === 126, 'Attachment has a stable deletion handler');
    expect$(demo_attachment.sub_system$.description$ === 'Catalogs' && demo_stock_document.navigation_text$ !== undefined, 'Warehouse attachment navigation is registered');
    const attachment$ = demo_attachment.create_new_$();
    expect$(demo_attachment.fields_$.owner$.metadata_$ === attr_standard && demo_attachment.fields_$.owner$.value_type$ === demo_attachment_owner &&
        demo_attachment.fields_$.file$.value_type$ === demo_attachment_file, 'Attachment uses the native union owner and a single typed blob');
    for (const ownerType$ of [demo_stock_document, demo_sku]) {
        const guid$ = '12345678-1234-4234-8234-12345678' + ownerType$.code$.toString(16).padStart(4, '0');
        const ref$ = ownerType$.getRef$(guid$);
        attachment$.owner$ = demo_attachment_owner.adjust_value$(ref$);
        const wire$ = attachment$.toJSON("0");
        expect$(wire$[-8] === guid$ && demo_attachment.adjust_value$(wire$).owner$ === ref$, 'Attachment serializes and reopens ' + ownerType$.description$ + ' as the same typed reference');
        if (ownerType$ === demo_sku) continue; // SKU uses its generated Go to → Attachments command.
        const draftForm$ = new RuntimeForm(ownerType$.main_object_form$, {main$: ownerType$.create_new_$()});
        expect$(draftForm$.items$.Files$?.visible$ === false && !draftForm$.items$.FileList$.data_path$?.main_table$,
            'New ' + ownerType$.object_presentation$ + ' hides Files and has no attachment query');
        draftForm$.close$();
        const savedForm$ = new RuntimeForm(ownerType$.main_object_form$, {main$: ownerType$.adjust_value$({ref$: ref$})});
        const view$ = savedForm$.items$.FileList$.data_path$;
        const [settings$] = view$.settings$;
        const [entry$] = settings$.filter$.items$;
        const filter$ = entry$.filter_item$;
        const path$ = qFieldPathIds$(filter$.left_value$);
        expect$(savedForm$.items$.Files$.visible$ && view$.main_table$ === demo_attachment && filter$.use$ &&
            path$.length === 1 && path$[0] === metadataFieldId$(demo_attachment.fields_$.owner$) &&
            filter$.comparison_type$ === q_comparison.equal$ && filter$.right_value$.value$ === ref$ &&
            filter$.view_mode$ === q_settings_item_view_mode.inaccessible$,
            'Saved ' + ownerType$.object_presentation$ + ' shows Files with a fixed filter for its own typed reference');
        savedForm$.close$();
    }
    expect$(demo_attachment_owner.adjust_value$(demo_sku_kind.ingredient$.ref$) === null, 'Item kind is outside the attachment owner union');
    expect$(!!demo_attachment.main_object_form$ && !!demo_attachment.main_list_form$,
        'Attachment catalog registers its editor and owner-filtered list');
    const binding$ = demo_sku.characteristics_binding_$().applicability_$;
    expect$(binding$.membership_catalog$ === demo_sku_kind_property && binding$.object_kind$ === demo_sku.fields_$.kind$ &&
        binding$.membership_property$.value_type$ === demo_sku_property, 'SKU kind determines the available characteristics');
    expect$(demo_request.route_path$ === 'requests', 'Requests route materialized');
    expect$(demo_integration_home.code$ === 2087 && demo_integration_home.main_home_form$ && [...demo_integration_home.sites$].length === 1 && [...demo_integration_home.sites$][0].value$ === app_site.integration$, 'Completed integration Home belongs only to site3');
    expect$(app_site.integration$.ref_guid_$ !== app_site.app$.ref_guid_$ && [...demo_request.sites$].length === 2 && [...demo_request.sites$].map(row$ => row$.value$).includes(app_site.app$) && [...demo_request.sites$].map(row$ => row$.value$).includes(app_site.integration$), 'Both demo sites share the full typed request model');
    expect$(demo_request.fields_$.requested_by$.value_type$ === app_user && demo_request.fields_$.state$.value_type$ === demo_request_state, 'Reference targets retain typed class identity');
    const draft$ = demo_request.create_new_$();
    expect$(draft$.state$ === demo_request_state.new$, 'New drafts receive the declared New status through ordinary descriptors');
    expect$(!('can_edit_requests$' in app_user.fields_$), 'The public application-user type has no private permission field');
    expect$(Object.getPrototypeOf(demo_request_permission) === md_independent_info_register && demo_request_permission.adjust_value$().can_edit_requests$ === false, 'Private register has no request-write grant by default');
    expect$(demo_request_permission.fields_$.user$.value_type$ === app_user && demo_request_permission.fields_$.user$.info_register_kind$ === sys_info_register_field_kind.dimension$ && demo_request_permission.fields_$.can_edit_requests$.info_register_kind$ === sys_info_register_field_kind.resource$, 'Private register key is the real user and permission is a Boolean resource');
    expect$([...demo_request_permission.sites$].length === 0, 'Permission register remains outside application site membership');
    expect$(demo_request_state.new$ !== demo_request_state.in_progress$ && demo_request_state.in_progress$ !== demo_request_state.resolved$, 'Status predefined references are distinct');
    const headers$ = [];
    const expectedGlobalHeader$ = [
        '-- Trigger type: on_user_request',
        'DROP PROCEDURE IF EXISTS event_allow_local_substitution CASCADE;',
        'CREATE PROCEDURE event_allow_local_substitution(',
        '    IN ctx a_ctx,',
        '    INOUT result a_result',
        ') AS',
    ].join(String.fromCharCode(10));
    expect$(triggerManagedSql$('allow_local_substitution$', triggerKind$(trigger.allow_local_substitution$)) === expectedGlobalHeader$, 'Global hook header inherits selected schema with stable procedure/type identity');
    headers$.push({file: 'allow_local_substitution-on_user_request.sql', header: '--<<MD' + String.fromCharCode(10) + expectedGlobalHeader$ + String.fromCharCode(10) + '--MD>>'});
    for (const [owner$, names$] of [[app_user, ['app_user$read$', 'app_user$write$']], [demo_request, ['demo_request$read$', 'demo_request$write$']], [demo_request_permission, ['demo_request_permission$read$', 'demo_request_permission$write$']]] as const) {
        for (const name$ of names$) {
            const handler$ = trigger.values_$[name$];
            const kind$ = triggerKind$(handler$);
            headers$.push({file: triggerSqlFileName$(name$, kind$), header: '--<<MD\\n' + triggerManagedSql$(name$, kind$, undefined, undefined, owner$.name, handler$.code$, triggerRegisterContext$([owner$])) + '\\n--MD>>'});
        }
    }
    let payload$;
    if (confMode$) {
        payload$ = buildPostgresConfigurationPayload$(configuration, 'demo_typeser', []).payload$;
        const request$ = payload$.types.find(type$ => type$.new_name === 'demo_request');
        const user$ = payload$.types.find(type$ => type$.new_name === 'app_user');
        expect$(request$?.before_write.includes('event_demo_request$write'), 'Request write guard is wired into ordinary publication');
        expect$(user$?.before_write.includes('event_app_user$write'), 'Managed-user write guard is wired into ordinary publication');
        expect$(payload$.rls_policies.some(policy$ => policy$.file_name === 'demo_request$read-rls_select_permissive.sql') && payload$.rls_policies.some(policy$ => policy$.file_name === 'app_user$read-rls_select_permissive.sql'), 'Both configuration read policies are published');
        expect$(user$?.sites.includes(app_site.admin$.ref_guid_$) && user$?.sites.includes(app_site.app$.ref_guid_$) && user$?.sites.includes(app_site.integration$.ref_guid_$) && user$?.sites.includes(app_site.warehouse$.ref_guid_$) && user$?.sites.length === 4, 'Real user type is published for every registered demo site');
        const permission$ = payload$.types.find(type$ => type$.new_name === 'demo_request_permission');
        expect$(permission$?.typ === 'md_independent_info_register' && permission$.attributes.some(field$ => field$.new_name === 'user$' && field$.typ === 'd') && permission$.attributes.some(field$ => field$.new_name === 'can_edit_requests$' && field$.typ === 'i') && !permission$.attributes.some(field$ => field$.new_name === 'ref$' || field$.new_name === 'version$'), 'Private register publication retains dimension/resource semantics without object identity');
        expect$(permission$?.sites.length === 1 && permission$.sites[0] === app_site.admin$.ref_guid_$ && permission$.before_write.includes('event_demo_request_permission$write'), 'Private register has no application-site admission and retains the write refusal');
        const ids$ = new Set(payload$.types.map(type$ => type$.id));
        expect$(payload$.types.every(type$ => type$.attributes.every(field$ => ids$.has(field$.new_type))), 'Complete publication type dependency closure');
        const global$ = payload$.triggers.filter(value$ => value$.file_name === 'allow_local_substitution-on_user_request.sql');
        expect$(global$.length === 1 && global$[0].sql.includes('FROM a_auth_user actor JOIN a_auth_user target') && global$[0].sql.includes('target.dba IS FALSE AND target.corp IS FALSE') && !global$[0].sql.includes('demo.a_auth_user'), 'Published global policy uses its inherited local auth table');
    }
    return {mode: confMode$ ? 'configurator' : 'runtime', checks: checks$, headers: headers$, payload: payload$};
}
`);
    const bundled = await build({configFile: false, root, logLevel: 'error',
        plugins: [devClassSourcePlugin({sourceRoot:root,ideaProject:'demo-model'}).plugin],
        resolve: {alias: {'solutions.demo': path.join(root, 'solutions.demo'), src: path.join(root, 'src'), 'typeser-apps.json': path.join(root, 'common-resources/typeser-demo-apps.json')}},
        define: {__IS_DEV__: '1', __DEV_TOKEN__: '""', 'import.meta.env.TYPESER_ENVIRONMENT': '"dev"', 'process.env.NODE_ENV': '"production"'},
        build: {write: false, minify: false, target: 'esnext', lib: {entry, name: 'DemoModelCheck', formats: ['iife']}}});
    const code = [bundled].flat().flatMap(result => result.output).find(item => item.type === 'chunk' && item.isEntry).code;
    const results = [];
    for (const confMode of [false, true]) {
        const context = createFixtureBrowserContext();
        vm.runInContext(code, context, {timeout: 20000});
        const result = JSON.parse(JSON.stringify(context.DemoModelCheck.run$(confMode)));
        for (const item of result.headers) {
            const file = path.join(root, 'solutions.demo/demo_typeser/triggers', item.file);
            assert.ok(['app_user$read-rls_select_permissive.sql','app_user$write-before_write.sql','demo_request$read-rls_select_permissive.sql','demo_request$write-before_write.sql','demo_request_permission$read-rls_select_permissive.sql','demo_request_permission$write-before_write.sql','allow_local_substitution-on_user_request.sql'].includes(item.file));
            const before = await fs.readFile(file, 'utf8');
            assert.match(before, /^--<<MD\r?\n[\s\S]*?--MD>>/);
            assert.ok(before.replaceAll('\r\n','\n').startsWith(item.header), 'Current generator-owned SQL header: ' + item.file);
        }
        if (result.payload) {
            function block(start, end) {
                const sql = result.payload.trigger_dispatch_sql, at = sql.indexOf(start); assert.ok(at >= 0); assert.equal(sql.indexOf(start, at + start.length), -1);
                const until = sql.indexOf(end, at); assert.ok(until > at); return sql.slice(at, until + end.length);
            }
            for (const [kind, names] of [['on_user_request', ['event_allow_local_substitution', 'event_hosted_demo_access']], ['on_client_application_start', []]]) {
                const expectedList = `DROP FUNCTION IF EXISTS a_get_${kind}_triggers() CASCADE;
DROP FUNCTION IF EXISTS a_get_${kind}_triggers(a_site_ref) CASCADE;
CREATE FUNCTION a_get_${kind}_triggers(in_site a_site_ref)
RETURNS text[]
AS
$body$
    SELECT array_remove(ARRAY[${names.map(name => `CASE WHEN true THEN '${name}' END`).join(', ')}]::text[], NULL);
$body$ LANGUAGE sql IMMUTABLE;`;
                assert.equal(block('DROP FUNCTION IF EXISTS a_get_' + kind + '_triggers() CASCADE;', '$body$ LANGUAGE sql IMMUTABLE;'), expectedList);
                const expectedDispatch = `DROP FUNCTION IF EXISTS a_${kind}_trigger_dispatch(text, a_ctx, a_result) CASCADE;
CREATE FUNCTION a_${kind}_trigger_dispatch(
    in_trigger_name text,
    in_ctx a_ctx,
    in_result a_result
)
RETURNS a_result
AS
$body$
DECLARE
    out_result a_result := in_result;
BEGIN
    ${names.length ? names.map((name, index) => `${index ? 'ELSIF' : 'IF'} in_trigger_name = '${name}' THEN\n        CALL ${name}(in_ctx, out_result);`).join('\n    ') : 'IF false THEN\n        NULL;'}
    ELSE
        RAISE EXCEPTION 'Unknown ${kind} trigger procedure: %', in_trigger_name;
    END IF;
    RETURN out_result;
END;
$body$ LANGUAGE plpgsql;`;
                assert.equal(block('DROP FUNCTION IF EXISTS a_' + kind + '_trigger_dispatch(', '$body$ LANGUAGE plpgsql;'), expectedDispatch);
            }
            await fs.writeFile(path.join(directory, 'os03-demo-payload.json'), JSON.stringify(result.payload,null,2)+'\n');
        }
        results.push({mode: result.mode, checks: result.checks, types: result.payload?.types.length});
    }
    for (const schema of ['empty_template', 'demo_typeser']) {
        const sql = (await fs.readFile(path.join(root, 'solutions.demo', schema, 'triggers/allow_local_substitution-on_user_request.sql'), 'utf8')).replaceAll('\r\n', '\n');
        assert.match(sql, /IF result\.failed THEN RETURN; END IF;/);
        assert.match(sql, /ctx\.request_mode IN \('www', 'corp', 'dev'\)/);
        assert.ok(!sql.includes(schema + '.a_auth_user'));
        if (schema === 'empty_template') {
            assert.match(sql, /FROM a_auth_user auth_user/);
            assert.match(sql, /auth_user\.id = ctx\.real_user_ref/);
            assert.match(sql, /auth_user\.email = '1@localhost'/);
            assert.match(sql, /auth_user\.dba IS TRUE/);
        } else {
            assert.match(sql, /actor\.id = ctx\.real_user_ref AND actor\.email <> '<undefined>'/);
            assert.match(sql, /target\.id = ctx\.current_user_ref/);
            assert.match(sql, /target\.dba IS FALSE AND target\.corp IS FALSE/);
        }
        assert.match(sql, /result\.user_substitution_allowed := true/);
    }
    await fs.writeFile(path.join(directory, 'results.json'), JSON.stringify({status:'PASS',results,boundary:'Actual metadata initialization and payload generator; ambient browser load fixture only; no React mount, HTTP, SQL or database'},null,2)+'\n');
    console.log(JSON.stringify({status:'PASS',results,report:path.relative(root,path.join(directory,'results.json'))}));
}
await main();
