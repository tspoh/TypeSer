import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {beforeSafeNumbersAndUuid} from './characteristic-publication-oracle.mjs';

// This is the complete Warehouse publication, also used when the template is copied under another schema.
export function isWarehousePublication(payload) {
    return payload.types.some(type => type.new_name === 'demo_stock_document');
}

export function checkWarehousePublication(payload) {
    const types = new Map(payload.types.map(type => [type.new_name,type]));
    assert.ok(![...types.keys()].some(name => /^demo_(issue|epic|project)($|_)/.test(name)));
    const doc = types.get('demo_stock_document'), sku = types.get('demo_sku'), attachment = types.get('demo_attachment');
    assert.deepEqual(types.get('demo_attachment_owner').reference_type_ids, [doc.id, sku.id]);
    assert.deepEqual(attachment.before_write, ['event_demo_attachment$write']);
    assert.deepEqual(attachment.before_delete, ['event_demo_attachment$delete']);
    assert.deepEqual(attachment.on_write, ['event_demo_attachment$file']);
    for (const name of ['demo_feat_capacity','demo_feat_time','demo_feat_service_policy']) {
        assert.ok(types.get(name).attributes.some(field => field.new_name === 'warehouse$'), name);
    }
    assert.ok(types.has('demo_sku_value') && types.has('demo_request') && types.has('demo_feat_time$turnover'));
    const policy = payload.rls_policies.find(item => item.file_name === 'demo_attachment$read-rls_select_permissive.sql');
    assert.ok(policy.sql.includes('demo_stock_document') && policy.sql.includes('demo_sku'));
    const tariff = types.get('demo_feat_tariff');
    assert.ok(tariff.attributes.some(field => field.new_name === 'warehouse$') && tariff.attributes.some(field => field.new_name === 'rate$'));
    for (const kind of ['select','insert','update','delete']) {
        assert.ok(payload.rls_policies.some(policy => policy.file_name.startsWith('demo_feat_tariff$') && policy.file_name.endsWith('-rls_'+kind+'_permissive.sql')));
    }
    const skuView = payload.dynamic_views.find(view => view.view_name === 'demo_feat_link_text_view$sku_rows$');
    assert.ok(skuView.query_text.includes('FROM demo_sku s') && skuView.query_text.includes('AS kind_name$'));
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
    for (const catalogName of ['demo_warehouse', 'demo_uom']) {
        const codeField = types.get(catalogName).attributes.find(field => field.new_name === 'code$');
        assert.equal(codeField?.included_in_search_representation, true, catalogName + '.code$ searchable');
    }
    assert.ok(types.has('demo_feat_erp_line') && types.has('demo_feat_cascade_line'));
    assert.ok(payload.dynamic_views.some(view => view.view_name === 'demo_feat_stock_turnovers$statement$' && view.query_text.includes('balance_and_turnovers')));
    assert.ok(payload.dynamic_views.some(view => view.view_name === 'demo_feat_stock_turnovers$periodic$' && view.register_plans?.month && view.register_plans?.recorder));
    const fingerprint = createHash('sha256').update(JSON.stringify(beforeSafeNumbersAndUuid(payload)).replaceAll('\\r\\n','\\n')).digest('hex');
    const snapshots = {
        demo_typeser: '966f85ad9cbddc233b557eb30339af1f636425d3a1c2f44469a4f23ba540e10e',
        tasks: '027643630d256a4e35674264968ac47bfca391d73b337e1ffeb3715a22fcf3c4',
    };
    assert.equal(fingerprint, snapshots[payload.schema_name], 'Warehouse publication, including SQL, metadata, policies and hook order');
    return {schema:payload.schema_name, policies:payload.rls_policies.length, sha256:fingerprint};
}
