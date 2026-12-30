import assert from 'node:assert/strict';

// The last pre-accounting capture (beee992) predates the accounting and report metadata.
// Describe only the new contract, independently of the generator and of the current captures.
function field(id, name, new_type, typ = 'a', represented = false) {
    return {typ, id, new_name: name + '$', new_type, included_in_representation: represented,
        indexing: 'Auto', included_in_search_representation: null};
}

function addedTypes(sites) {
    const types = [], roles = [], labels = {};
    function empty(t_typ, typ, id, new_name) {
        return {t_typ, typ, id, new_name, sites: t_typ === 'f' ? [] : sites,
            before_write: [], on_write: [], before_delete: [], on_delete: [],
            attributes: [], predefined_values: [], new_checks: []};
    }
    function role(value_type_id, is_array, value_role_code, field_typ) {
        roles.push({value_type_id, is_array, value_role_code, field_typ});
    }
    function memory(id, name, fields) {
        const type = empty('c', 'md_memory_object', id, name);
        types.push(type);
        labels[id] = {};
        for (const [key, target, caption, kind, title] of fields) {
            const index = type.attributes.length + 1;
            type.attributes.push(field(index, key, target, kind));
            labels[id][index] = {title: title ?? key + '$', type: caption};
        }
        role(id, false, -104, 'e');
        role(id, true, -113, 't');
    }
    function enumeration(ref, name, title, values) {
        const id = '1' + ref;
        const type = empty('t', 'md_enum', id, name);
        type.presentation_template = [];
        type.attributes = [
            {typ: 'd', id: -1, new_name: 'ref$', new_type: ref},
            {typ: 'a', id: -16, new_name: 'version$', new_type: '1ffd8'},
            {typ: 's', id: -15, new_name: 'predefined_name$', new_type: '1ffd5'},
            field(-2, 'description', '1ffd3', 'a', true),
        ];
        values.forEach((value, i) => {
            if (value === null) return; // Removed code, never reused.
            const [key, caption] = value.split('|');
            const name = key + '$', words = key.replaceAll('_', ' ');
            type.predefined_values.push({name, ref: '00000000-0000-0000-0000-' + (i + 1).toString(16).padStart(8, '0') + ref,
                fields: {'-16': 0, '-15': name, '-2': caption ?? words[0].toUpperCase() + words.slice(1)}});
        });
        types.push(type, {...empty('f', 'md_enum', ref, name + '$_ref'), new_base: 'uuid',
            new_checks: ["check (VALUE::text ~ '" + ref + "$')"], reference_type_ids: [id]});
        role(id, false, -105, 'e');
        role(ref, false, -106, 'a');
        role(ref, true, -114, 't');
        labels[id] = {'-1': {title: 'Ref', type: title}, '-15': {title: 'Predefined name', type: 'PG Name'},
            '-2': {title: 'Description', type: 'String 100'}};
    }
    const position = [
        ['period', '1ffd1', 'Timestamp', 'a', 'Period'],
        ['period_adjustment', '1ffd8', 'Integer', 'a', 'Period adjustment'],
        ['recorder', 'f7cc', 'Register Recorder Reference', 'a', 'Recorder'],
    ];
    memory('1f7c3', 'sys_accounting_position', position);
    memory('1f7c0', 'sys_accounting_boundary', [...position, ['inclusive', '1ffda', 'Boolean']]);
    enumeration('fac4', 'q_details_action', 'Details Action',
        ['drill_down', 'open_value', null, 'filter', 'order', 'group', 'apply_appearance']);
    enumeration('fac0', 'q_detail_mode', 'Detail Mode', ['records|Detailed records', 'aggregated|Aggregated rows']);
    enumeration('fabd', 'sys_standard_period_variant', 'Standard Period Variant', [
        'today', 'yesterday', 'this_week', 'last_week', 'this_month', 'last_month', 'this_quarter', 'last_quarter',
        'this_year', 'last_year', 'from_beginning_of_month', 'from_beginning_of_quarter', 'from_beginning_of_year',
    ]);
    memory('1fabc', 'sys_standard_period', [
        ['variant', 'fabd', 'Standard Period Variant'], ['start_date', '1ffd1', 'Timestamp'], ['end_date', '1ffd1', 'Timestamp'],
    ]);
    const string = key => [key, '1ffd7', 'String'];
    const flag = key => [key, '1ffda', 'Boolean'];
    memory('1fabb', 'q_schema_calculated_field', [
        string('data_path'), string('expression'), string('title'), ['value_type', '1ffc9', 'Metadata Type', 'q'],
        ['use_restriction', '1fae2', 'Schema Field Use Restriction', 'e'], ['appearance', '1fb70', 'Appearance', 'e'],
    ]);
    memory('1fac3', 'q_schema_template_parameter', [
        string('name'), string('expression'), flag('is_details'), string('details_field'), ['action', 'fac4', 'Details Action'],
        ['target_report', '1ffc9', 'Object', 'q'], string('target_variant'), flag('required'), ['expected_type', '1ffc9', 'Metadata Type', 'q'],
    ]);
    enumeration('faba', 'q_chart_type', 'Chart Type', ['bar', 'stacked_bar', 'line', 'pie', 'funnel']);
    const user = [string('user_setting_id'), string('user_setting_presentation'), ['view_mode', 'fb62', 'Settings Item View Mode']];
    const filter = [['filter', '1fb8a', 'Filter', 'e'], ['order', '1fb89', 'Order', 'e', 'Order']];
    const appearance = ['conditional_appearance', '1fb8c', 'Conditional Appearance', 'e'];
    memory('1fab9', 'q_chart', [
        string('id'), string('name'), flag('use'), ...user, ['chart_type', 'faba', 'Chart Type'], string('title'),
        flag('show_legend'), flag('show_values'), ['series_fields', '1fb66', 'Group Fields', 'e'],
        ['points_fields', '1fb66', 'Group Fields', 'e'], ['values_fields', '1fb8e', 'Selected Fields', 'e'], ...filter, appearance,
    ]);
    memory('1fabf', 'q_user_settings_item', [
        ...user, ['state', 'fb61', 'Settings Item State'], flag('use'), ['filter_item', '1fb76', 'Filter Item', 'e'],
        ['filter_item_group', '1fb75', 'Filter Items Group', 'e'], ...filter, ['selection', '1fb8e', 'Selected Fields', 'e'],
        ['data_parameter', '1fb72', 'Parameter Value', 'e'], ['output_parameter', '1fb72', 'Parameter Value', 'e'],
        ['conditional_appearance_item', '1fb71', 'Conditional Appearance Item', 'e'], appearance,
        ['structure', '1fb87', 'Setting Structure Item Collection', 'e'],
    ]);
    memory('1fabe', 'q_user_settings', [
        ['items', '1fabf', 'User Settings Item', 't'], ['additional_settings', '1fb63', 'Settings', 'e'],
    ]);
    return {types, roles, labels};
}

// Check the insertion point, order and entire added rows. The query language moved as a unit.
// Restore its old position without rebuilding or sorting the unaffected portion of the array.
function restoreOrder(rows, additions, key, queryAnchor) {
    function index(id) {
        const end = rows.findLastIndex(row => key(row) === id);
        assert.notEqual(end, -1, id);
        return end + 1;
    }
    const language = rows.splice(index(queryAnchor), rows.filter(row => ['1fac7', 'fac7'].includes(key(row))).length);
    assert.equal(key(language[0]), '1fac7');
    for (const [anchor, first, last] of [
        ['1f7ca', '1f7c3', '1f7c0'], [queryAnchor, '1fac4', '1fac3'],
        ['1fb67', '1faba', '1fab9'], ['1fb63', '1fabf', '1fabe'],
    ]) {
        const start = additions.findIndex(row => key(row) === first);
        const end = additions.findLastIndex(row => key(row) === last);
        assert.ok(start >= 0 && end >= start);
        const expected = additions.slice(start, end + 1);
        assert.deepEqual(rows.splice(index(anchor), expected.length), expected, 'New rows after ' + anchor);
    }
    rows.splice(index('1fad5'), 0, ...language);
}

function restoreFields(types, labels) {
    const byId = new Map(types.map(t => [t.id, t]));
    // The previous schema and template placeholders were published as sys_todo.
    function change(owner, id, name, type, kind, caption, placeholder = false) {
        const attrs = byId.get(owner).attributes;
        const index = attrs.findIndex(f => f.id === id);
        const where = owner + '.' + name;
        const after = owner === '1fb72' && id === 14 ? 8 : id - 1;
        assert.ok(index > 0 && attrs[index - 1].id === after, where);
        assert.deepEqual(attrs[index], field(id, name, type, kind), where);
        assert.deepEqual(labels[owner][id], {title: name + '$', type: caption}, where);
        if (placeholder) {
            attrs[index] = field(id, name, '1ffd6');
            labels[owner][id].type = 'Todo';
        } else {
            attrs.splice(index, 1);
            delete labels[owner][id];
        }
    }
    const settings = byId.get('1fba3');
    const check = 'check (num_nonnulls((VALUE)."group$", (VALUE)."table$", (VALUE)."nested_object_settings$"';
    assert.deepEqual(settings.new_checks, [check + ', (VALUE)."chart$") = 1)']);
    settings.new_checks = [check + ') = 1)'];
    assert.deepEqual(byId.get('2fba3').attributes.pop(), field(4, 'chart', '1fab9', 'e'));
    change('1faeb', 8, 'query_language', 'fac7', 'a', 'Dynamic query language');
    change('1faeb', 7, 'record_key_fields', '1ffd7', 't', 'List item');
    for (const [id, start] of [['1fae1', 6], ['1fadd', 15], ['1fb72', 14]]) {
        if (id !== '1fae1') change(id, start + 2, 'standard_period_value', '1fabc', 'e', 'Standard Period');
        change(id, start + 1, 'accounting_position_value', '1f7c3', 'e', 'Accounting Position');
        change(id, start, 'accounting_boundary_value', '1f7c0', 'e', 'Accounting Boundary');
    }
    change('1fada', 4, 'schema', '1ffd7', 'a', 'String', true);
    change('1fad8', 4, 'section', '1ffd7', 'a', 'String');
    change('1fad8', 3, 'parameters', '1fac3', 't', 'Schema Template Parameter', true);
    change('1fad8', 2, 'template', '1ffc9', 'q', 'Print template', true);
    change('1fb68', 15, 'detail_mode', 'fac0', 'a', 'Detail Mode');
    change('1fad5', 15, 'calculated_fields', '1fabb', 't', 'Schema Calculated Field');
    for (const [owner, id, type] of [
        ['1fae2', 3, 'Nullable Boolean'], ['1fb68', 10, 'Order'], ['1fb57', 10, 'Order'],
        ['1fb63', 6, 'Order'], ['1fa88', 4, 'Order'], ['1fadf', 11, 'Boolean'],
    ]) {
        const title = owner === '1fadf' ? 'Account' : 'Order';
        assert.deepEqual(labels[owner][id], {title, type});
        labels[owner][id].title = title.toLowerCase() + '$';
    }
}

function emptyDispatcher(action) {
    const name = 'a_' + action + '_trigger_dispatch';
    return `DROP FUNCTION IF EXISTS ${name}(text, a_ctx, a_result, a_document_post_ctx) CASCADE;
CREATE FUNCTION ${name}(
    in_trigger_name text,
    in_ctx a_ctx,
    in_result a_result,
    in_write_ctx a_document_post_ctx
)
RETURNS a_result
AS
$body$
DECLARE
    out_result a_result := in_result;
BEGIN
    IF false THEN
        NULL;
    ELSE
        RAISE EXCEPTION 'Unknown write trigger procedure: %', in_trigger_name;
    END IF;
    RETURN out_result;
END;
$body$ LANGUAGE plpgsql;

`;
}

export function beforeAccountingAndReports(payload, readJsonDispatch) {
    const old = structuredClone(payload);
    assert.deepEqual(old.accounting_bindings, {coa: {}, register: {}, document: {}});
    delete old.accounting_bindings;
    const added = addedTypes(old.types.find(t => t.id === '1fad5').sites);
    restoreOrder(old.types, added.types, t => t.id, '2faec');
    restoreOrder(old.dynamic_query_value_roles, added.roles, r => r.value_type_id, '1faec');
    const {literal, suffix, data} = readJsonDispatch(old.trigger_dispatch_sql, 'owner_id,field_id');
    const encode = values => "SELECT '" + JSON.stringify(values).replaceAll("'", "''") + suffix;
    assert.equal(literal, encode(data), 'Canonical field descriptions');
    const entries = Object.entries(data);
    restoreOrder(entries, Object.entries(added.labels), ([id]) => id, '1fb85');
    const labels = Object.fromEntries(entries);
    restoreFields(old.types, labels);
    const functions = emptyDispatcher('posting') + emptyDispatcher('undo_posting');
    const next = 'DROP FUNCTION IF EXISTS a_register_before_write_trigger_dispatch(';
    assert.equal(old.trigger_dispatch_sql.split(functions + next).length, 2, 'Posting dispatch order and signature');
    old.trigger_dispatch_sql = old.trigger_dispatch_sql.replace(functions + next, next)
        .replace(literal, () => encode(labels));
    return old;
}
