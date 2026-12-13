import assert from 'node:assert/strict';
import {readdir} from 'node:fs/promises';
import path from 'node:path';

const excluded = new Set([
    'demo_home.tsx',
    'demo_warehouse_home.tsx',
    'demo_integration_home.tsx',
    'demo_request$form_object.tsx',
    'demo_attachment$form_object.tsx',
    'demo_owned_attachments.tsx',
]);

// Include authored files even when their registration was accidentally omitted.
export async function demoWorkspaceForms(root) {
    const files = await readdir(path.join(root, 'solutions.demo/demo_typeser/forms'));
    const names = files.filter(file => /^demo_.+\.tsx$/.test(file) && !excluded.has(file)).sort();
    assert.ok(names.includes('demo_feat_index.tsx') && names.includes('demo_feat_work_entry$form_object.tsx'));
    assert.ok(names.includes('demo_stock_report.tsx')
        && names.includes('demo_purchase_receipt$form_object.tsx')
        && names.includes('demo_sales_invoice$form_object.tsx')
        && names.includes('demo_stock_transfer$form_object.tsx')
        && names.includes('demo_stock_write_off$form_object.tsx')
        && names.includes('demo_warehouse_audit$form_object.tsx')
        && names.includes('demo_minimum_stock$form_object.tsx'));
    assert.ok(names.includes('demo_payment$form_object.tsx') && names.includes('demo_profit_loss.tsx'));
    return names;
}
