import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {beforeSafeNumbersAndUuid, readJsonDispatch} from './characteristic-publication-oracle.mjs';

// This is the complete Warehouse publication, also used when the template is copied under another schema.
export function isWarehousePublication(payload) {
    return payload.types.some(type => type.new_name === 'demo_purchase_receipt');
}

// Restore the previous wire format only after checking every new parameter slot and each quoted table.
function beforeWarehouseViewChanges(payload) {
    const old = structuredClone(payload);
    const views = old.types.find(type => type.id === '1ffec' && type.new_name === 'md_dynamic_view');
    let parameters = 0;
    for (const view of views.predefined_values) {
        for (const parameter of view.fields[7]) {
            for (const id of [15, 16, 17]) {
                assert.equal(parameter[id], null, view.name + '.' + parameter[7] + '.' + id);
                delete parameter[id];
            }
            parameters++;
        }
    }
    assert.equal(parameters, 87);
    const quoted = {
        demo_stock_report$rows$: ['FROM "demo_sku"', 'JOIN "demo_warehouse"', 'FROM "demo_sku"', 'FROM "demo_sku"'],
        demo_inventory_valuation$rows$: ['JOIN "demo_sku"', 'FROM "demo_sku_cost"'],
        demo_inventory_movements$summary$: ['JOIN "demo_sku"'],
        demo_sales_profit$summary$: ['JOIN "demo_sku"'],
        demo_expenses_by_category$summary$: ['JOIN "demo_sku"'],
    };
    for (const [name, expected] of Object.entries(quoted)) {
        const view = old.dynamic_views.find(v => v.view_name === name);
        const tables = /(?:JOIN|FROM) "demo_\w+"/g;
        assert.deepEqual(view.query_text.match(tables), expected, name);
        view.query_text = view.query_text.replace(tables, table => table.replaceAll('"', ''));
    }
    return old;
}

function checkLedger(payload, types, recorders) {
    const accounts = types.get('demo_accounts'), ledger = types.get('demo_ledger');
    const {coa, register, document} = payload.accounting_bindings;
    assert.deepEqual(Object.keys(coa), [accounts.id]);
    assert.deepEqual(accounts.predefined_values.map(v => v.fields[-3]),
        ['1000','1100','1200','2000','3000','4000','5000','6100','6200','6300','6400','7000']);
    assert.deepEqual(Object.keys(register), [ledger.id]);
    const journal = register[ledger.id];
    assert.equal(journal.coa_type_id, accounts.id);
    assert.equal(journal.correspondence, true);
    assert.deepEqual(journal.resources.map(r => [r.name,r.balance,r.precision]), [['amount$',true,2]]);
    assert.deepEqual(journal.dimensions.map(d => [d.name,d.balance]), [['warehouse$',false],['counterparty$',true]]);
    const ids = recorders.map(t => t.id);
    assert.deepEqual(types.get(journal.recorder_domain).reference_type_ids, ids);
    assert.deepEqual(Object.keys(document), ids);
    for (const source of recorders) {
        assert.deepEqual(document[source.id], {deletion:'AutoDeleteOnUnpost',writing:'WriteSelected',
            registers:[ledger.id],posting:[],undo_posting:[]});
        const post = payload.triggers.find(t => t.file_name === source.new_name + '$post-on_write.sql');
        assert.match(post.sql, /CALL demo_replace_journal\(ctx, result, (?:doc|pay)\.ref\$\)/);
    }
    for (const t of [ledger, accounts]) {
        assert.ok(payload.rls_policies.some(p => p.file_name === t.new_name + '$read-rls_select_permissive.sql'));
    }
    const reports = {
        demo_balance_sheet: [2,0], demo_income_statement: [2,0], demo_trial_balance: [1,0],
        demo_general_ledger: [2,0], demo_journal: [2,5], demo_inventory_activity: [2,4],
        demo_settlement_activity: [1,3], demo_sales_analysis: [3,4], demo_expense_analysis: [1,4],
        demo_reconciliation: [2,1],
    };
    const sites = ['00000000-0000-0000-0000-0000000100ca','00000000-0000-0000-0000-0000000200ca'];
    assert.deepEqual(ledger.sites, sites);
    assert.equal(payload.reports.length, Object.keys(reports).length * sites.length);
    for (const [code, [variants, joins]] of Object.entries(reports)) {
        const definitions = payload.reports.filter(r => r.report_code === code);
        assert.deepEqual(definitions.map(r => r.site), sites, code);
        for (const report of definitions) {
            assert.ok(report.enabled);
            assert.equal(report.variants.length, variants, code);
            if (code === 'demo_sales_analysis') assert.deepEqual(report.variants.map(v => v.name), ['Default','ByItem','WarehouseChart']);
            for (const variant of report.variants) {
                assert.deepEqual(variant.diagnostics, [], code);
                assert.equal(variant.compiledSql.match(/\bJOIN\b/gi)?.length ?? 0, joins, code);
                if (code !== 'demo_trial_balance') {
                    assert.ok(variant.recordKeyFields.includes('ref$') && report.hidden_fields.includes('ref$'), code);
                }
            }
        }
    }
}

export function checkWarehousePublication(payload) {
    const types = new Map(payload.types.map(type => [type.new_name,type]));
    assert.ok(![...types.keys()].some(name => /^demo_(issue|epic|project)($|_)/.test(name)));
    const receipt = types.get('demo_purchase_receipt'), sale = types.get('demo_sales_invoice'),
        transfer = types.get('demo_stock_transfer'), writeOff = types.get('demo_stock_write_off'),
        audit = types.get('demo_warehouse_audit'), minimum = types.get('demo_minimum_stock'),
        payment = types.get('demo_payment'), sku = types.get('demo_sku'), attachment = types.get('demo_attachment');
    assert.deepEqual(types.get('demo_attachment_owner').reference_type_ids,
        [receipt.id, sale.id, transfer.id, writeOff.id, audit.id, minimum.id, payment.id, sku.id]);
    assert.deepEqual(attachment.before_write, ['event_demo_attachment$write']);
    assert.deepEqual(attachment.before_delete, ['event_demo_attachment$delete']);
    assert.deepEqual(attachment.on_write, ['event_demo_attachment$file']);
    for (const name of ['demo_feat_capacity','demo_feat_time','demo_feat_service_policy']) {
        assert.ok(types.get(name).attributes.some(field => field.new_name === 'warehouse$'), name);
    }
    assert.ok(types.has('demo_sku_value') && types.has('demo_request') && types.has('demo_feat_time$turnover'));
    const policy = payload.rls_policies.find(item => item.file_name === 'demo_attachment$read-rls_select_permissive.sql');
    assert.ok(policy.sql.includes('demo_purchase_receipt') && policy.sql.includes('demo_warehouse_audit') && policy.sql.includes('demo_sku'));
    const tariff = types.get('demo_feat_tariff');
    assert.ok(tariff.attributes.some(field => field.new_name === 'warehouse$') && tariff.attributes.some(field => field.new_name === 'rate$'));
    for (const kind of ['select','insert','update','delete']) {
        assert.ok(payload.rls_policies.some(policy => policy.file_name.startsWith('demo_feat_tariff$') && policy.file_name.endsWith('-rls_'+kind+'_permissive.sql')));
    }
    const skuView = payload.dynamic_views.find(view => view.view_name === 'demo_feat_link_text_view$sku_rows$');
    assert.ok(skuView.query_text.includes('FROM demo_sku s') && skuView.query_text.includes('AS kind_name$'));
    const salesDetails = payload.dynamic_views.find(view => view.view_name === 'demo_sales_profit$details$');
    assert.equal(salesDetails.field_overrides[1].name, 'rn$');
    assert.equal(salesDetails.field_overrides[12].name, 'margin_pct$');
    assert.match(salesDetails.query_text, /END AS margin_pct\$/);
    const inspection = types.get('demo_feat_ui_inspection');
    assert.equal(types.get('demo_feat_ui_review').attributes.find(field => field.new_name === 'inspection$').new_type, inspection.id);
    assert.equal(inspection.attributes.find(field => field.new_name === 'step$').new_type, types.get('demo_feat_ui_step').id);
    for (const [parent, collection, row] of [
        ['demo_feat_release', 'workstreams$', 'demo_feat_workstream'],
        ['demo_feat_workstream', 'checks$', 'demo_feat_ui_step'],
    ]) {
        const field = types.get(parent).attributes.find(attribute => attribute.new_name === collection);
        assert.equal(field.typ, 't', collection);
        assert.equal(field.new_type, types.get(row).id, collection);
    }
    for (const table of ['demo_feat_work_entry', 'demo_feat_capacity', 'demo_feat_time', 'demo_feat_service_policy']) {
        const read = payload.rls_policies.find(policy => policy.file_name === table + '$read-rls_select_permissive.sql');
        assert.ok(read?.sql.includes('demo_work_sample_author()'), table + ' must expose the training ledger through its read policy');
    }
    assert.deepEqual(types.get('demo_feat_capacity').on_write, ['event_demo_feat_capacity$check_balance']);
    const startDate = types.get('demo_stock_pack_result').attributes.find(field => field.new_name === 'start_date$');
    assert.equal(startDate?.id, 8);
    assert.equal(startDate.new_type, '1ffd7');
    assert.ok(payload.triggers.find(trigger => trigger.file_name === 'demo_stock_pack_status-custom_trigger.sql')
        ?.sql.includes('output_value.start_date$'));
    for (const catalogName of ['demo_warehouse', 'demo_uom', 'demo_sku']) {
        const codeField = types.get(catalogName).attributes.find(field => field.new_name === 'code$');
        assert.equal(codeField?.included_in_search_representation, true, catalogName + '.code$ searchable');
    }
    assert.ok(types.has('demo_feat_erp_line') && types.has('demo_feat_cascade_line'));
    assert.ok(payload.dynamic_views.some(view => view.view_name === 'demo_feat_stock_turnovers$statement$' && view.query_text.includes('balance_and_turnovers')));
    assert.ok(payload.dynamic_views.some(view => view.view_name === 'demo_feat_stock_turnovers$periodic$' && view.register_plans?.month && view.register_plans?.recorder));
    for (const commerceType of ['demo_purchase_receipt', 'demo_sales_invoice', 'demo_stock_transfer', 'demo_stock_write_off', 'demo_warehouse_audit', 'demo_minimum_stock', 'demo_counterparty', 'demo_expense_category', 'demo_payment', 'demo_settlement_recorder', 'demo_sku_cost', 'demo_settlement', 'demo_sales', 'demo_expenses']) {
        assert.ok(types.has(commerceType), 'missing commerce type ' + commerceType);
    }
    assert.deepEqual(types.get('demo_settlement_recorder').reference_type_ids, [receipt.id, sale.id, payment.id]);
    const box = types.get('demo_shipping_box');
    const boxRead = payload.rls_policies.find(item => item.file_name === 'demo_shipping_box$read-rls_select_permissive.sql');
    assert.ok(boxRead?.sql.includes('demo_workspace_member()') && boxRead.sql.includes('demo_visible_warehouse_nodes()'));
    assert.ok(boxRead.sql.includes('SELECT object_ref FROM demo_sample_shipping_boxes'));
    const boxSeed = payload.configuration_saved.find(item => item.file_name === 'demo_stock_initialize-on_configuration_saved.sql').sql;
    for (const key of ['tea', 'breakfast', 'oats']) assert.ok(boxSeed.includes("'shipping-box/" + key + "'"));
    assert.ok(boxSeed.includes('CALL a_call_save_obj(ctx, result, box)') && boxSeed.includes('VALUES (sample.bookmark, box.ref$)'));
    for (const [field, name] of [['fragile$', 'demo_box_fragile'], ['signature_required$', 'demo_box_signature'], ['insured$', 'demo_box_insurance']]) {
        const flag = types.get(name);
        assert.equal(flag.new_base, 'bool', name);
        assert.equal(box.attributes.find(item => item.new_name === field).new_type, flag.id, field);
    }
    assert.equal(types.get('demo_box_weight').new_base, 'numeric(9,3)');
    assert.deepEqual(types.get('demo_box_weight').new_checks, ['check (VALUE >= 0)']);
    assert.equal(types.get('demo_price').new_base, 'numeric(15,2)');
    assert.deepEqual(types.get('demo_box_phone').new_checks, ["check (VALUE ~ '^$|^[0-9]{10}$')"]);
    for (const [field, role, name] of [
        ['weight$', 'a', 'demo_box_weight'], ['max_weight$', 'a', 'demo_box_weight'], ['declared_value$', 'a', 'demo_price'],
        ['phone$', 'a', 'demo_box_phone'], ['notes$', 'a', 'demo_field_markdown'],
        ['dimensions$', 'e', 'demo_box_dimensions'], ['contents$', 't', 'demo_box_line'],
    ]) {
        const attribute = box.attributes.find(item => item.new_name === field);
        assert.equal(attribute.typ, role, field);
        assert.equal(attribute.new_type, types.get(name).id, field);
    }
    const cost = types.get('demo_sku_cost');
    assert.deepEqual(cost.attributes.map(field => [field.new_name, field.id]), [
        ['is_debit$', -11], ['active$', -19], ['rn$', -12], ['period$', -13], ['recorder$', -14],
        ['cost$', 3], ['warehouse$', 1], ['sku$', 2], ['line_no$', 4],
    ], 'Warehouse cost display order preserves the published field IDs');
    const labels = readJsonDispatch(payload.trigger_dispatch_sql, 'owner_id,field_id').data;
    assert.equal(labels[box.id][5].title, 'Max. weight (kg)');
    assert.deepEqual(labels[cost.id][-11], {title: 'Inbound', type: 'Boolean'});
    for (const rlsTable of ['demo_purchase_receipt', 'demo_sales_invoice', 'demo_stock_transfer', 'demo_stock_write_off', 'demo_warehouse_audit', 'demo_minimum_stock', 'demo_counterparty', 'demo_expense_category', 'demo_payment', 'demo_sku_cost', 'demo_settlement', 'demo_sales', 'demo_expenses']) {
        assert.ok(payload.rls_policies.some(p => p.file_name === rlsTable + '$read-rls_select_permissive.sql'), 'missing RLS read policy for ' + rlsTable);
    }
    checkLedger(payload, types, [receipt, sale, transfer, writeOff, audit, payment]);
    // Run the historic wire-format checks on the pre-accounting projection. Hash the full current payload.
    const prior = beforeWarehouseViewChanges(payload);
    prior.accounting_bindings = {coa: {}, register: {}, document: {}};
    beforeSafeNumbersAndUuid(prior);
    const fingerprint = createHash('sha256').update(JSON.stringify(payload).replaceAll('\\r\\n','\\n')).digest('hex');
    const snapshots = {
        demo_typeser: '746e23f28ad77778021e6d67a105fa04dbb6b2351915a404dd830f7668c79110',
        tasks: '5e0e09c04f4dbd47573e8e1259417150d7552bb202afeead09381904fa35195a',
    };
    assert.equal(fingerprint, snapshots[payload.schema_name], 'Warehouse publication, including SQL, metadata, policies and hook order');
    return {schema:payload.schema_name, policies:payload.rls_policies.length, sha256:fingerprint};
}
