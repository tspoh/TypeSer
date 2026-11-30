import assert from 'node:assert/strict';
import {readdir} from 'node:fs/promises';
import path from 'node:path';

// Include authored files even when their registration was accidentally omitted.
export async function demoWorkspaceForms(root) {
    const files = await readdir(path.join(root, 'solutions.demo/demo_typeser/forms'));
    const names = files.filter(file => file !== 'demo_warehouse_home.tsx' && /^demo_(?:feat|stock|warehouse|goods|minimum_stock)_.+\.tsx$/.test(file)).sort();
    assert.ok(names.includes('demo_feat_index.tsx') && names.includes('demo_feat_work_entry$form_object.tsx'));
    assert.ok(names.includes('demo_stock_report.tsx') && names.includes('demo_stock_document$form_object.tsx'));
    return names;
}
