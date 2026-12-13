import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {beforeSafeNumbersAndUuid, readJsonDispatch} from './characteristic-publication-oracle.mjs';

// This is the complete Warehouse publication, also used when the template is copied under another schema.
export function isWarehousePublication(payload) {
    return payload.types.some(type => type.new_name === 'demo_purchase_receipt');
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
    const cost = types.get('demo_sku_cost');
    assert.deepEqual(cost.attributes.map(field => [field.new_name, field.id]), [
        ['is_debit$', -11], ['active$', -19], ['rn$', -12], ['period$', -13], ['recorder$', -14],
        ['cost$', 3], ['warehouse$', 1], ['sku$', 2], ['line_no$', 4],
    ], 'Warehouse cost display order preserves the published field IDs');
    const labels = readJsonDispatch(payload.trigger_dispatch_sql, 'owner_id,field_id').data;
    assert.deepEqual(labels[cost.id][-11], {title: 'Inbound', type: 'Boolean'});
    for (const rlsTable of ['demo_purchase_receipt', 'demo_sales_invoice', 'demo_stock_transfer', 'demo_stock_write_off', 'demo_warehouse_audit', 'demo_minimum_stock', 'demo_counterparty', 'demo_expense_category', 'demo_payment', 'demo_sku_cost', 'demo_settlement', 'demo_sales', 'demo_expenses']) {
        assert.ok(payload.rls_policies.some(p => p.file_name === rlsTable + '$read-rls_select_permissive.sql'), 'missing RLS read policy for ' + rlsTable);
    }
    const fingerprint = createHash('sha256').update(JSON.stringify(beforeSafeNumbersAndUuid(payload)).replaceAll('\\r\\n','\\n')).digest('hex');
    const snapshots = {
        demo_typeser: 'eae91d93285421acceeb959283dde8cdeec1e6895b34541265a2e254c71b3aa8',
        tasks: '913c18035863325f2b9d335ead0bbd479ce6951eb85f8e04ca300c3fb2a28c54',
    };
    assert.equal(fingerprint, snapshots[payload.schema_name], 'Warehouse publication, including SQL, metadata, policies and hook order');
    return {schema:payload.schema_name, policies:payload.rls_policies.length, sha256:fingerprint};
}
