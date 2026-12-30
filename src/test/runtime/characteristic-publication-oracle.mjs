import assert from 'node:assert/strict';
import {beforeAccountingAndReports} from './accounting-report-publication-oracle.mjs';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {pathToFileURL} from 'node:url';
import {parse} from '@babel/parser';

// Compare the published family domains before projecting the historical, pre-family wire format.
function beforeReferenceFamilies(payload) {
    const result = structuredClone(payload);
    const tables = result.types.filter(t => t.t_typ === 't' &&
        ['md_site', 'md_catalog', 'md_document', 'md_enum', 'md_characteristic_type_plan', 'md_chart_of_accounts'].includes(t.typ));
    const app = tables.filter(t => parseInt(t.id.slice(-4), 16) < 0x8000);
    const builtins = new Set(['f7c7', 'f7c6', 'f7c5', 'f7c4']);
    const families = new Map([
        ['f7c7', ['sys_any_document_ref', 'md_document']], ['f7c6', ['sys_any_catalog_ref', 'md_catalog']],
        ['f7c5', ['sys_any_enum_ref', 'md_enum']], ['f7c4', ['sys_any_ref', '*']],
        ['f7cc', ['sys_register_recorder_ref', 'md_document']], ['f7c9', ['sys_characteristic_definition_ref', 'md_characteristic_type_plan']],
        ['f82b', ['sys_event_log_object', '*']], ['2ffc7', ['sys_any_scalar_ref_union$r', '*']],
    ]);
    for (const [id, [name, family]] of families) {
        const t = result.types.find(t => t.id === id);
        assert.equal(t?.new_name, name);
        assert.equal(t.reference_family, true, name);
        assert.equal(t.new_base, 'uuid');
        const ids = app.filter(t => family === '*' || t.typ === family).map(t => t.id);
        assert.deepEqual(t.reference_type_ids, ids, name);
        const suffixes = ids.map(id => id.slice(-4)).sort().join('|');
        assert.deepEqual(t.new_checks, family === '*' ? [] :
            [ids.length ? "check (VALUE::text ~ '(" + suffixes + ")$')" : 'check (VALUE IS NULL)'], name);
        delete t.reference_family;
        if (family === '*' || id === 'f7cc') {
            t.reference_type_ids = tables.map(t => t.id);
            t.new_checks = [];
        }
        if (builtins.has(id)) {
            assert.deepEqual(result.dynamic_query_value_roles.filter(role => role.value_type_id === id), [
                {value_type_id: id, is_array: false, value_role_code: -109, field_typ: 'a'},
                {value_type_id: id, is_array: true, value_role_code: -115, field_typ: 't'},
            ]);
        }
    }
    result.types = result.types.filter(t => !builtins.has(t.id));
    result.dynamic_query_value_roles = result.dynamic_query_value_roles.filter(role => !builtins.has(role.value_type_id));
    return result;
}

// Verify the published VTC additions before comparing to the captured pre-VTC metadata.
function beforeRegisterVirtualTables(payload) {
    const result = structuredClone(payload);
    function restoreEnum(name, id, values, historicalCount) {
        const published = result.types.find(type => type.new_name === name);
        assert.equal(published?.id, id, name);
        assert.equal(published.typ, 'md_enum', name);
        assert.deepEqual(published.predefined_values, values.map(([key, title], index) => ({
            name: key, ref: '00000000-0000-0000-0000-' + (index + 1).toString(16).padStart(8, '0') + id.slice(-4),
            fields: {'-16': 0, '-15': key, '-2': title},
        })), name);
        published.predefined_values = published.predefined_values.slice(0, historicalCount);
    }
    // The zero-valued None reference has no predefined table row.
    restoreEnum('q_register_turnover_periodicity', '1fac8', [
        ['day$', 'Day'], ['month$', 'Month'], ['second$', 'Second'], ['minute$', 'Minute'],
        ['hour$', 'Hour'], ['week$', 'Week'], ['ten_days$', 'Ten days'], ['quarter$', 'Quarter'],
        ['half_year$', 'Half year'], ['year$', 'Year'], ['recorder$', 'Recorder'], ['auto$', 'Auto'],
    ], 2);
    restoreEnum('q_register_virtual_operation', '1fac9', [
        ['balance$', 'Balance'], ['turnovers$', 'Turnovers'], ['slice_last$', 'Slice last'],
        ['slice_first$', 'Slice first'], ['balance_and_turnovers$', 'Balance and turnovers'],
    ], 4);
    const owner = result.types.find(type => type.new_name === 'q_parameter_value');
    assert.equal(owner?.id, '1fb72');
    const list = owner.attributes.filter(field => field.id === 13 || field.new_name === 'value_list$');
    assert.deepEqual(list, [{typ: 't', id: 13, new_name: 'value_list$', new_type: '1ffc7',
        included_in_representation: false, indexing: 'Auto', included_in_search_representation: null}]);
    owner.attributes = owner.attributes.filter(field => field !== list[0]);
    result.trigger_dispatch_sql = jsonDispatch(result.trigger_dispatch_sql, 'owner_id,field_id', labels => {
        assert.deepEqual(labels[owner.id][13], {title: 'value_list$', type: 'List item'}, 'a_view_field_metadata');
        delete labels[owner.id][13];
        return labels;
    });
    const stock = result.types.filter(type => type.typ === 'md_accumulation_register' && type.id.startsWith('1'));
    const additions = new Set();
    for (const type of stock) {
        for (const name of ['turnovers', 'balance_and_turnovers']) {
            const matches = result.register_functions.filter(fn => fn.name === name && fn.sourceTypeId === type.id);
            assert.equal(matches.length, 1, type.new_name + '.' + name);
            const [fn] = matches;
            assert.equal(fn.resultTypeId, type.id);
            assert.equal(fn.signature, `"${result.schema_name}"."${name}"("${result.schema_name}"."${type.new_name}")`);
            assert.ok(fn.sql.includes(`FROM "${type.new_name}" AS source`));
            for (const resource of type.attributes.filter(field => field.typ === 'r')) {
                const suffixes = name === 'turnovers' ? ['receipt', 'expense', 'turnover'] :
                    ['opening_balance', 'receipt', 'expense', 'turnover', 'closing_balance'];
                for (const suffix of suffixes) assert.ok(fn.sql.includes('"' + resource.new_name.slice(0, -1) + '_' + suffix + '$"'));
            }
            additions.add(fn);
        }
    }
    result.register_functions = result.register_functions.filter(fn => !additions.has(fn));
    return result;
}

// Verify PUB-05 master-dimension publication before comparing against pre-PUB-05 snapshots.
function beforeMasterDimensions(payload) {
    const result = structuredClone(payload);
    for (const type of result.types) {
        const masterFields = [];
        for (const field of type.attributes ?? []) {
            if (!('is_master' in field)) continue;
            assert.equal(field.is_master, true, `${type.new_name}.${field.new_name} must omit false is_master`);
            assert.equal(type.typ, 'md_independent_info_register', `${type.new_name}.${field.new_name} is_master only allowed on independent info registers`);
            assert.equal(field.typ, 'd', `${type.new_name}.${field.new_name} is_master only allowed on dimensions`);
            masterFields.push(field.new_name);
            delete field.is_master;
        }
        if (type.new_name === 'demo_sku_value') {
            assert.deepEqual(masterFields.sort(), ['property$', 'sku$'], 'Characteristic value register must publish sku$ and property$ as master dimensions');
        } else if (type.new_name === 'demo_feat_tariff') {
            assert.deepEqual(masterFields, [], 'Non-master independent register must not publish is_master');
        }
    }
    return result;
}

// Verify optional MCP guard before comparing against pre-MCP-OPT-01 snapshots.
function beforeOptionalMcp(payload) {
    const result = structuredClone(payload);
    const install = result.configuration_pre_policies?.find(entry => entry.file_name === 'mcp_install-on_configuration_pre_policies.sql');
    if (!install) return result;
    const eol = install.sql.includes('\r\n') ? '\r\n' : '\n';
    let sql = install.sql.replaceAll('\r\n', '\n');
    for (const [snippet, replacement, expectedCount] of [
        ["CREATE OR REPLACE FUNCTION a_mcp_enabled() RETURNS boolean LANGUAGE sql STABLE AS $$\n    SELECT lower(coalesce(current_setting('typeser.mcp_enabled', true), '')) NOT IN ('false', '0', 'off', 'no');\n$$;\nREVOKE ALL ON FUNCTION a_mcp_enabled() FROM PUBLIC,r1_runtime;\n\n", '', 1],
        ["\nCREATE OR REPLACE FUNCTION a_site_http_route_refusal(site smallint, mode text, target text,\n    method text, path text, origin text) RETURNS a_site_http_refusal LANGUAGE plpgsql STABLE AS $refusal$\nBEGIN\n    IF NOT a_mcp_enabled() AND (\n        (target = '' AND mode='auth' AND path IN ('/.well-known/oauth-authorization-server','/api/oauth/authorize','/api/oauth/token','/api/oauth/revoke'))\n        OR (mode='www' AND ((target='open-ai' AND path='/api/runtime-mcp/open-ai')\n            OR (target='' AND path='/.well-known/oauth-protected-resource/api/runtime-mcp/open-ai')))\n    ) THEN\n        RETURN ROW(503,'MCP is disabled for this project.')::a_site_http_refusal;\n    END IF;\n    RETURN ROW(NULL::integer,NULL::text)::a_site_http_refusal;\nEND; $refusal$;\nREVOKE ALL ON FUNCTION a_site_http_route_refusal(smallint,text,text,text,text,text) FROM PUBLIC,r1_runtime;\n", '', 1],
        ["    IF NOT a_mcp_enabled() THEN\n        response.status$ := 503;\n        response.body$ := '{\"error\":\"MCP is disabled for this project.\"}';\n        RETURN;\n    END IF;\n", '', 1],
        [" IF NOT a_mcp_enabled() THEN RAISE EXCEPTION 'MCP is disabled for this project.'; END IF;\n", '', 2],
    ]) {
        assert.equal(sql.split(snippet).length - 1, expectedCount, 'Expected MCP optionality guard in mcp_install SQL');
        sql = sql.replaceAll(snippet, replacement);
    }
    install.sql = eol === '\r\n' ? sql.replaceAll('\n', '\r\n') : sql;
    return result;
}

// Validate the published search flag and dispatcher entry before comparing pre-word-search captures.
function beforeWordSearch(payload) {
    const result = structuredClone(payload);
    const search = result.types.find(type => type.new_name === 'q_search');
    assert.equal(search?.id, '1fa80');
    assert.equal(search.typ, 'md_memory_object');
    assert.deepEqual(search.attributes.slice(5), [{typ: 'a', id: 6, new_name: 'word_search$', new_type: '1ffda',
        included_in_representation: false, indexing: 'Auto', included_in_search_representation: null}]);
    search.attributes.pop();
    result.trigger_dispatch_sql = jsonDispatch(result.trigger_dispatch_sql, 'owner_id,field_id', labels => {
        assert.deepEqual(labels[search.id][6], {title: 'word_search$', type: 'Boolean'}, 'a_view_field_metadata');
        delete labels[search.id][6];
        return labels;
    });
    return result;
}

// Validate the current no-plan payload before reconstructing pre-exchange captures.
// Keep the existing byte-level comparisons for everything outside this delta.
function beforeExchangePlans(payload) {
    const result=structuredClone(payload);
    for (const key of ['exchange_application_types','exchange_plan_bindings','exchange_operations']) {
        assert.deepEqual(result[key],[]);
        delete result[key];
    }
    const id='1ffb5';
    assert.deepEqual(result.types.filter(t=>t.id===id),[{
        t_typ:'d',typ:'md_number',id,new_name:'sys_exchange_number',
        sites:result.types.find(t=>t.new_name==='sys_number').sites,
        before_write:[],on_write:[],before_delete:[],on_delete:[],attributes:[],predefined_values:[],
        new_checks:['check (VALUE >= 0)'],new_base:'numeric(10,0)',
    }]);
    result.types=result.types.filter(t=>t.id!==id);
    assert.deepEqual(result.dynamic_query_value_roles.filter(r=>r.value_type_id===id),[
        {value_type_id:id,is_array:false,value_role_code:-103,field_typ:'a'},
        {value_type_id:id,is_array:true,value_role_code:-112,field_typ:'t'},
    ]);
    result.dynamic_query_value_roles=result.dynamic_query_value_roles.filter(r=>r.value_type_id!==id);
    const format=',"1ffb5":{"kind":"number","precision":0,"group":",","decimal":"."}';
    const chart=result.types.some(t=>t.new_name==='demo_sku_property');
    const values=',"value_types":'+JSON.stringify(chart?{'10d79':['1ffd7','1ffd8','1ffda']}:{});
    for (const addition of [format,values]) {
        assert.equal(result.trigger_dispatch_sql.split(addition).length,2,addition);
        result.trigger_dispatch_sql=result.trigger_dispatch_sql.replace(addition,'');
    }
    return result;
}

// Validate the new register and posting signatures, then reproduce the previous
// generated bytes for the historical publication checks.
function beforeRegisterRows(payload) {
    const old = structuredClone(payload);
    let sql = old.trigger_dispatch_sql;
    assert.equal(sql.split('RETURNS a_document_post_outcome').length, 3);
    sql = sql.replaceAll('in_write_ctx.write_state, in_write_ctx.sets)::a_document_post_outcome;', 'in_write_ctx.write_state)::a_write_outcome;')
        .replaceAll('RETURNS a_document_post_outcome', 'RETURNS a_write_outcome');
    for (const before of [true, false]) {
        const context = before ? 'a_register_before_write_ctx' : 'a_register_on_write_ctx';
        const signature = context + (before ? ', anyarray, anyarray' : ', anyarray, anyarray, anyarray');
        const parameters = context + ',\n    in_old_rows anyarray,\n    ' +
            (before ? 'INOUT in_new_rows' : 'in_stored_rows anyarray,\n    INOUT in_memory_rows') +
            ' anyarray,\n    OUT result a_result,\n    OUT write_state jsonb\n)\nRETURNS record';
        const args = before ? ', in_old_rows, in_new_rows' : ', in_old_rows, in_stored_rows, in_memory_rows';
        assert.equal(sql.split(signature).length, 2);
        assert.equal(sql.split(parameters).length, 2);
        sql = sql.replace(signature, context).replace(parameters, context+'\n)\nRETURNS a_result')
            .replaceAll('in_write_ctx'+args+');','in_write_ctx);');
    }
    const finish = 'result := out_result;\n    write_state := in_write_ctx.write_state;\nEND;';
    assert.equal(sql.split(finish).length, 3);
    old.trigger_dispatch_sql = sql.replaceAll(finish, 'RETURN out_result;\nEND;');
    for (const trigger of old.triggers) {
        if (!trigger.sql.includes('write_ctx a_register_')) continue;
        trigger.sql = trigger.sql.replaceAll('\r\n','\n');
        const args = trigger.sql.includes('a_register_before_write_ctx')
            ? ',\n    IN old_rows anyarray,\n    INOUT new_rows anyarray'
            : ',\n    IN old_rows anyarray,\n    IN stored_rows anyarray,\n    INOUT memory_rows anyarray';
        assert.equal(trigger.sql.split(args).length, 2);
        assert.ok(trigger.sql.includes('INOUT write_ctx a_register_'));
        trigger.sql = trigger.sql.replace(args, '').replace('INOUT write_ctx a_register_','IN write_ctx a_register_');
        if (trigger.sql.includes('event_demo_feat_capacity$check_balance(')) {
            const current = `    SELECT EXISTS (
        SELECT FROM demo_feat_capacity$balance b
        WHERE b.hours$ < 0
          AND (b.warehouse$,b.author$) IN (
              SELECT warehouse$,author$ FROM unnest(old_rows)
              UNION
              SELECT warehouse$,author$ FROM unnest(stored_rows)
          )
    ) INTO negative;
`;
            assert.ok(trigger.sql.includes(current));
            trigger.sql = trigger.sql.replace(current, () => `    EXECUTE format(
        'SELECT EXISTS (
            SELECT FROM demo_feat_capacity$balance b
            WHERE b.hours$ < 0
              AND (b.warehouse$, b.author$) IN (
                  SELECT warehouse$, author$ FROM %s
                  UNION
                  SELECT warehouse$, author$ FROM %s
              )
        )',
        write_ctx.old_data_rel,
        write_ctx.stored_data_rel
    ) INTO negative;
`);
        }
        if (trigger.sql.includes('event_demo_feat_tariff$write(')) {
            trigger.sql = trigger.sql.replace('    permitted uuid[]', '    relation regclass;\n    permitted uuid[]');
            const current = `    SELECT EXISTS (SELECT FROM unnest(old_rows || new_rows) r WHERE r.rate$ <= 0 OR NOT EXISTS
        (SELECT FROM demo_warehouse w WHERE w.ref$=r.warehouse$ AND NOT w.is_group$ AND w.ref$=ANY(permitted)))
        INTO invalid;
    IF invalid THEN
        CALL a_log_error(result.msg, result.failed, 'Choose a writable warehouse and a positive storage rate.');
        RETURN;
    END IF;`;
            assert.ok(trigger.sql.includes(current));
            trigger.sql = trigger.sql.replace(current, () => `    FOREACH relation IN ARRAY ARRAY[write_ctx.old_data_rel, write_ctx.candidate_data_rel] LOOP
        IF relation IS NULL THEN CONTINUE; END IF;
        EXECUTE format('SELECT EXISTS (SELECT FROM %s r WHERE r.rate$ <= 0 OR NOT EXISTS
            (SELECT FROM demo_warehouse w WHERE w.ref$ = r.warehouse$ AND NOT w.is_group$ AND w.ref$ = ANY($1)))', relation)
            INTO invalid USING permitted;
        IF invalid THEN
            CALL a_log_error(result.msg, result.failed, 'Choose a writable warehouse and a positive storage rate.');
            RETURN;
        END IF;
    END LOOP;`);
        }
    }
    return old;
}

// Validate the row ABI separately while keeping the byte-for-byte publication
// snapshots for older versions. Only undo known edits to the example handlers.
function beforeObjectRows(payload) {
    const old = structuredClone(payload);
    const before = 'INOUT in_object_row anyelement,\n    OUT result a_result,\n    OUT write_state jsonb,\n    OUT document_mode text,\n    OUT sets a_document_set[],\n    OUT clear_blobs integer[]\n)\nRETURNS record';
    assert.equal(old.trigger_dispatch_sql.split(before).length, 2);
    assert.equal(old.trigger_dispatch_sql.split('in_object_row anyelement').length, 5);
    old.trigger_dispatch_sql = old.trigger_dispatch_sql
        .replaceAll(/(a_(?:before_write|on_write|document_post)_ctx), anyelement\) CASCADE;/g, '$1) CASCADE;')
        .replace(',\n    '+before, '\n)\nRETURNS a_write_outcome')
        .replace('result := out_result;\n    write_state := in_write_ctx.write_state;\n    document_mode := in_write_ctx.document_mode;\n    sets := in_write_ctx.sets;\n    clear_blobs := in_write_ctx.clear_blobs;', 'RETURN ROW(out_result, in_write_ctx.write_state)::a_write_outcome;')
        .replace('RETURN ROW(out_result, in_write_ctx.write_state, in_write_ctx.sets)::a_write_outcome;', 'RETURN ROW(out_result, in_write_ctx.write_state)::a_write_outcome;')
        .replaceAll(',\n    in_object_row anyelement\n)', '\n)')
        .replaceAll('in_ctx, out_result, in_write_ctx, in_object_row);', 'in_ctx, out_result, in_write_ctx);');
    for (const trigger of old.triggers) {
        if (!/write_ctx a_(before_write|on_write|document_post)_ctx/.test(trigger.sql)) continue;
        const name = trigger.file_name.split('-')[0];
        const writable = trigger.file_name.endsWith('-before_write.sql');
        const relation = writable ? 'candidate_data_rel' : 'stored_data_rel';
        const header = writable ? ',\n    INOUT object_row anyelement' : ',\n    IN object_row anyelement';
        let sql = trigger.sql.replaceAll('\r\n','\n');
        assert.ok(sql.includes(header),trigger.file_name);
        assert.doesNotMatch(sql, /write_ctx\.(?:candidate_data_rel|stored_data_rel|data_rel)\b/);
        sql = sql.replace(header,'')
            .replace('    attachment demo_attachment := object_row;\n','')
            .replaceAll(/(\w+) (demo_\w+) := object_row;/g, (_,v,t) =>
                v+' '+t+' := a_write_temp_row(write_ctx.'+relation+', NULL::'+t+');')
            .replaceAll(/(item|warehouse|cp|assignment) := object_row;/g, (_,v) => {
                const t = {item:'demo_sku', warehouse:'demo_warehouse', cp:'demo_counterparty', assignment:'demo_sku_kind_property'}[v];
                return v+' := a_write_temp_row(write_ctx.candidate_data_rel, NULL::'+t+');';
            })
            .replaceAll(/SELECT (\(object_row\)\.[^;\n]+) INTO STRICT ([\w, ]+);/g,
                (_,fields,dest) => "EXECUTE format('SELECT "+fields.replaceAll('(object_row).','')+" FROM %s', write_ctx.candidate_data_rel)"
                    + (dest==='candidate'||dest.startsWith('candidate_title,')?'\n        ':' ')+'INTO STRICT '+dest+';')
            .replaceAll('a_next_object_code(write_ctx.type_id, to_jsonb(object_row),','a_next_object_code(write_ctx.type_id, write_ctx.candidate_data_rel,');
        function update(change, fields, values, indent = '        ') {
            const set = fields.split(' ').map((field,i) => field+'$ = $'+(i+1)).join(', ');
            sql = sql.replace(change, () => "EXECUTE format('UPDATE %s SET "+set+"', write_ctx.candidate_data_rel)\n"+indent+'USING '+values+';');
        }
        if (sql.includes('object_row := doc;')) {
            const lines = sql.includes('doc.lines$ := normalized_lines;');
            const total = lines && name !== 'demo_warehouse_audit$prepare';
            update((lines ? 'doc.lines$ := normalized_lines;\n    ' : '')+'object_row := doc;',
                'code posted'+(lines?' lines':'')+(total?' total_amount':'')+' comment',
                'doc.code$, doc.posted$, '+(lines?'normalized_lines, ':'')+(total?'doc.total_amount$, ':'')+'doc.comment$');
        }
        update('object_row := pay;', 'code amount posted comment','pay.code$, pay.amount$, pay.posted$, pay.comment$');
        update('entry.author$ := ctx.current_user_ref;\n    entry.lines$ := lines;\n    entry.total_hours$ := hours;\n    entry.total_amount$ := cost;\n    object_row := entry;',
            'author lines total_hours total_amount','ctx.current_user_ref, lines, hours, cost');
        update('item.purchase_price$ := coalesce(item.purchase_price$, 0);\n            item.sales_price$ := coalesce(item.sales_price$, 0);\n            object_row := item;',
            'purchase_price sales_price','coalesce(item.purchase_price$, 0), coalesce(item.sales_price$, 0)','                ');
        sql = sql
            .replace('object_row := cp;', () => "EXECUTE format('UPDATE %s SET scope_warehouse$ = $1', write_ctx.candidate_data_rel) USING cp.scope_warehouse$;")
            .replace('object_row := cp;', () => "EXECUTE format('UPDATE %s SET code$ = $1', write_ctx.candidate_data_rel) USING cp.code$;")
            .replace("object_row := jsonb_populate_record(object_row, jsonb_build_object('code$', exp_code));", () =>
                "EXECUTE format('UPDATE %s SET code$ = $1', write_ctx.candidate_data_rel) USING exp_code;")
            .replace("object_row := jsonb_populate_record(object_row, jsonb_build_object('requested_by$', ctx.current_user_ref::uuid));", () =>
                "EXECUTE format('UPDATE %s SET requested_by$ = $1::app_user$_ref', write_ctx.candidate_data_rel)\n            USING ctx.current_user_ref::uuid;")
            .replace('attachment.description$ := left(attachment.file_name$, 100);\n    attachment.created_by$ := added_by;\n    attachment.created_at$ := added_at;\n    attachment.updated_by$ := changed_by;\n    attachment.updated_at$ := changed_at;\n    object_row := attachment;', () =>
                "EXECUTE format('UPDATE %s SET description$ = left(file_name$, 100), created_by$ = $1, created_at$ = $2, updated_by$ = $3, updated_at$ = $4', write_ctx.candidate_data_rel)\n        USING added_by, added_at, changed_by, changed_at;")
            .replaceAll(/grant_row\.description\$ := (.+);\n( +)grant_row\.account\$ := account;\n\2grant_row\.finance\$ := coalesce\(grant_row\.finance\$, false\);\n\2object_row := grant_row;/g,
                (_,desc) => "EXECUTE format('UPDATE %s SET description$ = "+desc.replace('grant_row.','')+", account$ = $1, finance$ = coalesce(finance$, false)', write_ctx.candidate_data_rel) USING account;");
        assert.ok(!sql.includes('object_row'),trigger.file_name);
        trigger.sql = sql;
    }
    return old;
}

// Check the stateful dispatchers and reverse the exact object-handler edits
// before comparing the unchanged historical byte fixtures.
function beforeWriteState(payload) {
    const old = beforeObjectRows(beforeRegisterRows(payload));
    for (const [current, previous] of [
        ['RETURNS a_write_outcome', 'RETURNS a_result'],
        ['RETURN ROW(out_result, in_write_ctx.write_state)::a_write_outcome;', 'RETURN out_result;'],
    ]) {
        assert.equal(old.trigger_dispatch_sql.split(current).length, 5, 'Four object/document dispatchers');
        old.trigger_dispatch_sql = old.trigger_dispatch_sql.replaceAll(current, previous);
    }
    for (const trigger of old.triggers) {
        if (!/write_ctx a_(before_write|on_write|document_post)_ctx/.test(trigger.sql)) continue;
        assert.match(trigger.sql, /INOUT write_ctx a_(before_write|on_write|document_post)_ctx/);
        const type = trigger.file_name.split('$')[0];
        const dest = type === 'demo_stock_transfer' ? ", 'destination$', previous.destination$" : '';
        trigger.sql = trigger.sql.replaceAll('\r\n','\n').replace('INOUT write_ctx', 'IN write_ctx')
            .replace(`\n        write_ctx.write_state := write_ctx.write_state || jsonb_build_object('stock_period',
            jsonb_build_object('ref$', previous.ref$, 'date$', previous.date$, 'posted$', previous.posted$, 'warehouse$', previous.warehouse$${dest}));`, '')
            .replace(`IF NOT (write_ctx.write_state ? 'stock_period') THEN
            RAISE EXCEPTION 'Missing stock_period state from BeforeWrite';
        END IF;
        previous := jsonb_populate_record(NULL::${type}, write_ctx.write_state->'stock_period');`,
                () => `previous := a_write_temp_row(write_ctx.old_data_rel, NULL::${type});`)
            .replaceAll(/SELECT p\.\* INTO STRICT (previous\w*) FROM (demo_\w+) AS p WHERE p\.ref\$ = write_ctx\.ref;/g,
                (_, name, table) => `${name} := a_write_temp_row(write_ctx.old_data_rel, NULL::${table});`)
            .replace("EXECUTE format('SELECT is_group$ FROM %I WHERE ref$=$1',target)\n                INTO STRICT old_folder USING write_ctx.ref;",
                "EXECUTE format('SELECT is_group$ FROM %s', write_ctx.old_data_rel) INTO STRICT old_folder;")
            .replace(/SELECT (.+) INTO STRICT ([\w, ]+)\n            FROM (demo_\w+) WHERE ref\$=write_ctx\.ref;/,
                (_, fields, names, table) => {
                    assert.equal(table, type);
                    const space = ['demo_attachment','demo_issue_field'].includes(type) ? '\n            ' : ' ';
                    return `EXECUTE format('SELECT ${fields} FROM %s', write_ctx.old_data_rel)${space}INTO STRICT ${names};`;
                });
    }
    return old;
}

// Verify the two new scalar contracts before comparing the historical publication payloads.
export function beforeSafeNumbersAndUuid(payload) {
    payload = beforeAccountingAndReports(beforeWriteState(payload), readJsonDispatch);
    payload = beforeWordSearch(beforeExchangePlans(payload));
    payload = beforeOptionalMcp(beforeMasterDimensions(beforeRegisterVirtualTables(beforeReferenceFamilies(payload))));
    // Confirm current numbering metadata before reconstructing the captured pre-numerator payload.
    assert.deepEqual(payload.numerators, []);
    const {numerators, ...prior} = payload;
    const domains = new Map(payload.types.map(type => [type.id,type]));
    prior.types = payload.types.map(type => {
        if (!type.numbering_scope) return type;
        const {auto_numbering, check_unique, numbering_series_id, ...previous} = type;
        assert.equal(numbering_series_id,type.id);
        assert.equal(auto_numbering,!['demo_warehouse','demo_uom','demo_accounts'].includes(type.new_name));
        assert.equal(check_unique,type.new_name !== 'demo_warehouse');
        const code = type.attributes.find(field => field.new_name === 'code$');
        assert.ok(code, type.new_name);
        if (type.typ === 'md_characteristic_type_plan' ||
            type.typ === 'md_catalog' && domains.get(code.new_type)?.typ === 'md_string')
            delete previous.numbering_scope;
        return previous;
    });
    payload = prior;
    const uuid = payload.types.filter(type => type.new_name === 'sys_uuid');
    assert.deepEqual(uuid, [{...payload.types.find(type => type.new_name === 'sys_string'),
        id: '1ffbb', new_name: 'sys_uuid', new_base: 'uuid', new_checks: []}]);
    const uuidRoles = payload.dynamic_query_value_roles.filter(role => role.value_type_id === '1ffbb');
    assert.deepEqual(uuidRoles, [
        {value_type_id: '1ffbb', is_array: false, value_role_code: -103, field_typ: 'a'},
        {value_type_id: '1ffbb', is_array: true, value_role_code: -112, field_typ: 't'},
    ]);
    const number = payload.types.find(type => type.new_name === 'sys_any_number');
    assert.equal(number.id, '1ffc8');
    assert.equal(number.new_base, 'numeric(15,5)');
    const current = '"1ffc8":{"kind":"number","precision":5,"group":",","decimal":"."}';
    assert.equal(payload.trigger_dispatch_sql.split(current).length, 2, 'One canonical sys_any_number group format');
    return {...payload,
        types: payload.types.filter(type => type !== uuid[0]).map(type =>
            type === number ? {...type, new_base:'numeric(20,10)'} : type),
        trigger_dispatch_sql: payload.trigger_dispatch_sql.replace(current, current.replace('"precision":5','"precision":10')),
        dynamic_query_value_roles: payload.dynamic_query_value_roles.filter(role => role.value_type_id !== '1ffbb')};
}

// Historical byte-level oracles were captured under these deployment names. Only reconstruct
// their schema-qualified SQL and the old descriptive header, after checking the current name.
export function historicalTemplatePayload(payload) {
    const schema = payload.schema_name;
    const prior = {demo_typeser: 'demo', empty_template: 'empty', tasks: 'fixture_init_beta'}[schema] ?? schema;
    const old = structuredClone(beforeSafeNumbersAndUuid(payload));
    // Check the entire new dispatcher and its type coverage before comparing with pre-HNU captures.
    const formatBlock = /\n\nCREATE OR REPLACE FUNCTION a_view_group_format\(type_id text\) RETURNS jsonb LANGUAGE sql IMMUTABLE AS \$body\$\nSELECT '((?:''|[^'])*)'::jsonb -> type_id;\n\$body\$;\nREVOKE ALL ON FUNCTION (\w+)\.a_view_group_format\(text\) FROM PUBLIC,r1_runtime;/g;
    const [groupFormat, ...otherFormats] = old.trigger_dispatch_sql.matchAll(formatBlock);
    assert.ok(groupFormat && !otherFormats.length);
    assert.equal(groupFormat[2], schema);
    const formats = JSON.parse(groupFormat[1].replaceAll("''","'"));
    const types = old.types.filter(type => ['md_boolean','md_number','md_temporal'].includes(type.typ));
    assert.deepEqual(Object.keys(formats).sort(), types.map(type => type.id).sort());
    for (const type of types) {
        const format = formats[type.id];
        assert.equal(format.kind, type.typ.slice(3));
        if (format.kind === 'boolean') assert.ok(typeof format.true_text === 'string' && typeof format.false_text === 'string');
        if (format.kind === 'number') assert.ok(Number.isInteger(format.precision));
        if (format.kind === 'temporal') assert.ok(format.parts.length > 0);
    }
    old.trigger_dispatch_sql = old.trigger_dispatch_sql.replace(formatBlock,'');
    // Live command publication is checked against emitted site classes in configuration-command-cases.
    delete old.capability_commands;
    assert.ok(old.print_templates === undefined || Array.isArray(old.print_templates));
    for (const template of old.print_templates ?? []) {
        assert.ok(Number.isInteger(template.code) && typeof template.site === "string" && (template.owner_code === null || Number.isInteger(template.owner_code)));
    }
    delete old.print_templates;
    const appearance = old.types.find(type => type.new_name === 'q_appearance');
    const expectedStyles = [['q', 5, 'named_style$', '1ffc9', 'Style'], ['a', 6, 'css_text$', '1ffd7', 'String']];
    assert.deepEqual(appearance.attributes.splice(-2), expectedStyles.map(([typ,id,new_name,new_type]) => ({
        typ, id, new_name, new_type, included_in_representation: false, indexing: 'Auto', included_in_search_representation: null,
    })));
    old.trigger_dispatch_sql = jsonDispatch(old.trigger_dispatch_sql, 'owner_id,field_id', labels => {
        // Compare the published user-facing caption first, then reconstruct the historical query metadata.
        for (const [owner, names] of [
            ['q_schema_group_template', ['group_fields$']], ['q_schema_total_field', ['groups$']],
            ['q_schema_total_fields_template', ['group_fields1$', 'group_fields2$']], ['q_field', ['path$']],
        ]) {
            const type = old.types.find(t => t.new_name === owner);
            for (const name of names) {
                const field = type.attributes.find(field => field.new_name === name);
                const label = labels[type.id][field.id];
                assert.equal(label.type, 'List item', owner + '.' + name);
                label.type = 'list_row';
            }
        }
        for (const [,id,name,,type] of expectedStyles) {
            assert.deepEqual(labels[appearance.id][id], {title: name, type});
            delete labels[appearance.id][id];
        }
        return labels;
    });
    const initializer = old.configuration_saved.find(entry => entry.file_name === 'initialize-on_configuration_saved.sql');
    if (initializer?.sql.includes('INSERT INTO demo_request_permission')) {
        const notify = '\n    IF FOUND THEN PERFORM a_invalidate_capabilities(); END IF;';
        assert.equal(initializer.sql.split(notify).length,2);
        initializer.sql = initializer.sql.replace(notify,'');
    }
    const requestWrite = old.triggers.find(entry => entry.file_name === 'demo_request$write-before_write.sql');
    if (requestWrite?.sql.includes('IF NOT demo_can_edit_requests(ctx.current_user_ref) THEN')) {
        // Recover just the predicate extracted into the shared request access function.
        requestWrite.sql = requestWrite.sql.replace('IF NOT demo_can_edit_requests(ctx.current_user_ref) THEN',
            'IF NOT EXISTS (\n        SELECT FROM demo_request_permission\n        WHERE user$::uuid = ctx.current_user_ref::uuid AND can_edit_requests$ IS TRUE\n    ) THEN');
    }
    // These byte fixtures predate hosted admission. Remove its specific dispatch entries
    // and adapter changes before comparing all remaining SQL with the historical snapshot.
    const access = old.triggers.findIndex(entry => entry.file_name === 'hosted_demo_access-on_user_request.sql');
    if (access >= 0) {
        old.triggers.splice(access, 1);
        function prior(sql, pattern, replacement = '') {
            assert.ok(typeof pattern === 'string' ? sql.includes(pattern) : pattern.test(sql), 'Expected hosted admission change in the published SQL');
            return sql.replace(pattern, () => replacement);
        }
        old.trigger_dispatch_sql = prior(old.trigger_dispatch_sql, ", CASE WHEN true THEN 'event_hosted_demo_access' END");
        old.trigger_dispatch_sql = prior(old.trigger_dispatch_sql, "    ELSIF in_trigger_name = 'event_hosted_demo_access' THEN\n        CALL event_hosted_demo_access(in_ctx, out_result);\n");
        const install = old.configuration_pre_policies.find(entry => entry.file_name === 'mcp_install-on_configuration_pre_policies.sql');
        let sql = install.sql.replaceAll('\r\n', '\n');
        sql = prior(sql, /\n-- Configurations may refuse a tool[^]*?REVOKE ALL ON FUNCTION a_mcp_tool_refusal\(a_ctx,text\) FROM PUBLIC,r1_runtime;\n/);
        sql = prior(sql, '    refusal text;\n');
        sql = prior(sql, /        IF request\.method\$ = 'POST' AND pg_input_is_valid\(request\.body\$, 'jsonb'\)[^]*?        RETURN;\n/,
            '        response.body$ := \'{"error":"invalid_token"}\'; RETURN;\n');
        sql = prior(sql, /            IF EXISTS \(SELECT FROM jsonb_array_elements\(definition->'operations'\) t WHERE t->>'name' = message#>>'\{params,name\}'\) THEN\n                refusal := a_mcp_tool_refusal[^]*?            END IF;\n            END IF;\n/);
        sql = prior(sql, /\nCREATE OR REPLACE FUNCTION a_mcp_tool_refusal\(ctx a_ctx, tool_name text\) RETURNS text\nLANGUAGE plpgsql[^]*?\$policy\$;\n$/);
        // The original Windows capture embedded CRLF library bytes between LF authoring blocks.
        install.sql = sql.replace(/(-- Optional configuration library\.[^]*?\n)(?=\n-- The owning compiler)/,
            library => library.replaceAll('\n', '\r\n'));
    }
    old.schema_name = prior;
    const rename = sql => sql.replaceAll(schema + '.', prior + '.');
    old.trigger_dispatch_sql = rename(old.trigger_dispatch_sql);
    for (const entry of old.rls_policies) entry.sql = rename(entry.sql);
    for (const entry of [...old.configuration_saved, ...old.configuration_pre_policies]) {
        entry.sql = entry.sql.replace(/^(-- Trigger OnConfiguration(?:Saved|PrePolicies): )([a-z][a-z0-9_$]*)$/m, '$1' + prior + '.$2');
    }
    return old;
}


// The older publication fixtures compare whole payloads byte for byte.
// Verify each addition for a configuration with no bound plan before comparing that baseline.
export function beforeUnboundCharacteristics(payload) {
    const result = structuredClone(payload);
    const types = result.types;
    const domainId = 'f7c9';
    const domains = types.filter(type => type.id === domainId);
    assert.equal(domains.length, 1);
    const fieldType = types.find(type => type.new_name === 'q_field');
    assert.deepEqual(domains[0], {
        t_typ: 'u', typ: 'md_ref_union', id: domainId, new_name: 'sys_characteristic_definition_ref',
        sites: fieldType.sites, before_write: [], on_write: [], before_delete: [], on_delete: [],
        reference_type_ids: [], attributes: [], predefined_values: [], new_checks: ['check (VALUE IS NULL)'], new_base: 'uuid',
    });
    types.splice(types.indexOf(domains[0]), 1);

    const roles = result.dynamic_query_value_roles.filter(role => role.value_type_id === domainId);
    assert.deepEqual(roles, [
        {value_type_id: domainId, is_array: false, value_role_code: -109, field_typ: 'a'},
        {value_type_id: domainId, is_array: true, value_role_code: -115, field_typ: 't'},
    ]);
    result.dynamic_query_value_roles = result.dynamic_query_value_roles.filter(role => role.value_type_id !== domainId);

    const schema = result.schema_name;
    const bindingSql = `\n\nCREATE OR REPLACE FUNCTION a_characteristic_binding(in_kind text, in_type text)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $body$
SELECT '{"object":{},"definition":{},"register":{}}'::jsonb #> ARRAY[in_kind,in_type];
$body$;
REVOKE ALL ON FUNCTION ${schema}.a_characteristic_binding(text,text) FROM PUBLIC,r1_runtime;`;
    assert.ok(result.trigger_dispatch_sql.endsWith(bindingSql), 'The configuration publishes an empty binding');
    result.trigger_dispatch_sql = result.trigger_dispatch_sql.slice(0, -bindingSql.length);

    for (const [owner, fields] of [
        [fieldType, [[2, 'characteristic_definition$', domainId, 'Characteristic Definition Reference'], [3, 'characteristic_binding$', '1ffd8', 'Integer']]],
        [types.find(type => type.new_name === 'q_dynamic_view_api_req'), [[10, 'characteristic_capabilities$', '1ffda', 'Boolean'], [11, 'characteristic_kind$', '1ffd7', 'String']]],
    ]) {
        const expected = fields.map(([id, name, type]) => ({
            typ: 'a', id, new_name: name, new_type: type, included_in_representation: false,
            indexing: 'Auto', included_in_search_representation: null,
        }));
        assert.deepEqual(owner.attributes.splice(-fields.length), expected);
        for (const [id, name, , title] of fields) {
            const field = `,"${id}":${JSON.stringify({title: name, type: title})}`;
            assert.equal(result.trigger_dispatch_sql.split(field).length, 2, 'One published field caption for ' + name);
            result.trigger_dispatch_sql = result.trigger_dispatch_sql.replace(field, '');
        }
    }
    return result;
}

export function readJsonDispatch(sql, keys) {
    const suffix = `'::jsonb #> ARRAY[${keys}];`;
    const matches = [...sql.matchAll(/SELECT '((?:''|[^'])*)'::jsonb #> ARRAY\[[a-z_,]+\];/g)]
        .filter(match => match[0].endsWith(suffix));
    assert.equal(matches.length, 1, keys);
    const [literal, value] = matches[0];
    return {literal, suffix, data: JSON.parse(value.replaceAll("''", "'"))};
}

function jsonDispatch(sql, keys, replace) {
    const {literal, suffix, data} = readJsonDispatch(sql, keys);
    const replacement = replace(data);
    return sql.replace(literal, "SELECT '" + JSON.stringify(replacement).replaceAll("'", "''") + suffix);
}

function checkCharacteristicBindingsGenerator() {
    const source = readFileSync('src/platform/configurator/save-to-pg.ts', 'utf8');
    const ast = parse(source, {sourceType: 'module', plugins: ['typescript']});
    const fn = ast.program.body.find(node => node.type === 'FunctionDeclaration' && node.id.name === 'postgresCharacteristicBindingsSql$');
    assert.ok(fn, 'postgresCharacteristicBindingsSql$ must exist');
    const body = stripTypeScriptTypes(source.slice(fn.start, fn.end));

    class MdCatalog {}
    class MdDocument {}
    class MdRefUnion {}
    class AttrRefUnion {}
    class AttrScalarRefUnion {}
    class MdString {}
    class MdNumber {}
    class AttrRef {}
    class AttrStandard {}
    class MdEnum {}

    class BaseNum extends MdNumber { static digit_count$ = 15; static precision$ = 5 }
    class NarrowNum extends MdNumber { static digit_count$ = 6; static precision$ = 2; static min_value$ = 0; static max_value$ = 1000 }
    class ValUnion { static type_number_$ = BaseNum; static type_string_$ = undefined }

    class Plan {
        static fields_$ = {
            ref$: {name$: 'ref$'},
            description$: {name$: 'description$'},
            type$: {name$: 'type$', value_type$: ValUnion},
        };
    }

    const compile = new Function(
        'md_catalog', 'md_document', 'md_ref_union', 'attr_ref_union', 'attr_scalar_ref_union', 'md_string', 'md_number',
        'attr_ref', 'attr_standard', 'md_enum',
        'metadataTypeName$', 'isCharacteristicTypeField$', 'valuesIncludingInherited', 'characteristicTypeChoices$',
        'standardAttributeIds', 'referenceDomainId$', 'characteristicNumberBounds$', 'sqlStringLiteral$',
        body + '\nreturn postgresCharacteristicBindingsSql$;',
    )(
        MdCatalog, MdDocument, MdRefUnion, AttrRefUnion, AttrScalarRefUnion, MdString, MdNumber,
        AttrRef, AttrStandard, MdEnum,
        t => t.name,
        f => f.name$ === 'type$',
        obj => Object.values(obj),
        () => [BaseNum, NarrowNum],
        {owner$: -8, ref$: -1},
        t => '0' + t.id$.slice(1),
        t => ({digit_count$: t.digit_count$, precision$: t.precision$, int_digits$: t.digit_count$ - t.precision$, min_value$: t.min_value$ ?? -9999999999.99999, max_value$: t.max_value$ ?? 9999999999.99999}),
        s => `'${s.replace(/'/g, "''")}'`,
    );

    const parsePublished = sql => {
        const match = /SELECT '((?:''|[^'])*)'::jsonb/.exec(sql);
        assert.ok(match, 'Published SQL must embed JSON descriptor');
        return JSON.parse(match[1].replaceAll("''", "'"));
    };

    // Variant A: shared plan with dedicated catalog + document registers, plus T-10 narrowed md_number
    class CatA extends MdCatalog { static id$ = '10101'; }
    class DocA extends MdDocument { static id$ = '10102'; }
    class RegCatA {
        static fields_$ = {
            obj$: {name$: 'obj$', value_type$: CatA},
            prop$: {name$: 'prop$', value_type$: Plan},
            val$: Object.assign(new AttrScalarRefUnion(), {name$: 'val$', value_type$: ValUnion}),
        };
    }
    class RegDocA {
        static fields_$ = {
            obj$: {name$: 'obj$', value_type$: DocA},
            prop$: {name$: 'prop$', value_type$: Plan},
            val$: Object.assign(new AttrScalarRefUnion(), {name$: 'val$', value_type$: ValUnion}),
        };
    }
    CatA.characteristics_binding_$ = () => ({id$: 1, definition_type$: Plan, value_register$: RegCatA,
        definition_key$: Plan.fields_$.ref$, register_object$: RegCatA.fields_$.obj$,
        register_property$: RegCatA.fields_$.prop$, register_value$: RegCatA.fields_$.val$});
    DocA.characteristics_binding_$ = () => ({id$: 2, definition_type$: Plan, value_register$: RegDocA,
        definition_key$: Plan.fields_$.ref$, register_object$: RegDocA.fields_$.obj$,
        register_property$: RegDocA.fields_$.prop$, register_value$: RegDocA.fields_$.val$});

    const unionPayload = {id: '10199', t_typ: 'c', attributes: [{new_name: 'n', new_type: '10190'}]};
    const makeRegPayload = (id, name) => ({id, typ: 'md_independent_info_register', new_name: name,
        attributes: [{new_name: 'obj$', typ: 'd'}, {new_name: 'prop$', typ: 'd'}, {new_name: 'val$', typ: 'i', new_type: unionPayload.id}]});
    const ctxA = {
        mainTypeByToken$: new Map([
            [CatA, {id: '10101', typ: 'md_catalog', new_name: 'cat_a'}],
            [DocA, {id: '10102', typ: 'md_document', new_name: 'doc_a'}],
            [Plan, {id: '10110', typ: 'md_characteristic_type_plan', new_name: 'shared_plan'}],
            [RegCatA, makeRegPayload('10121', 'reg_cat_a')],
            [RegDocA, makeRegPayload('10122', 'reg_doc_a')],
            [BaseNum, {id: '10190', t_typ: 'd', typ: 'md_number', new_name: 'base_num'}],
            [NarrowNum, {id: '10191', t_typ: 'd', typ: 'md_number', new_name: 'narrow_num'}],
        ]),
        typeById$: new Map([[unionPayload.id, unionPayload]]),
    };
    const outA = parsePublished(compile('demo', ctxA));
    assert.equal(outA.object['10101'].id, 1);
    assert.equal(outA.object['10102'].id, 2);
    assert.equal(Array.isArray(outA.definition['10110']), true);
    assert.equal(outA.definition['10110'].length, 2);
    assert.equal(outA.register['10121'].id, 1, 'Single-binding register stays a single JSON object');
    assert.deepEqual(outA.object['10102'].members['10191'], {
        branch: 'n', type: '10191', number_domain: 'narrow_num', digit_count: 6, precision: 2, min_value: 0, max_value: 1000,
    });

    // Variant B: shared plan + shared md_ref_union register (CatB + DocB)
    class CatB extends MdCatalog { static id$ = '10201'; }
    class DocB extends MdDocument { static id$ = '10202'; }
    class OwnerUnion extends MdRefUnion { static types_$ = [CatB, DocB]; }
    class SharedReg {
        static fields_$ = {
            obj$: Object.assign(new AttrRefUnion(), {name$: 'obj$', value_type$: OwnerUnion}),
            prop$: {name$: 'prop$', value_type$: Plan},
            val$: Object.assign(new AttrScalarRefUnion(), {name$: 'val$', value_type$: ValUnion}),
        };
    }
    CatB.characteristics_binding_$ = () => ({id$: 11, definition_type$: Plan, value_register$: SharedReg,
        definition_key$: Plan.fields_$.ref$, register_object$: SharedReg.fields_$.obj$,
        register_property$: SharedReg.fields_$.prop$, register_value$: SharedReg.fields_$.val$});
    DocB.characteristics_binding_$ = () => ({id$: 12, definition_type$: Plan, value_register$: SharedReg,
        definition_key$: Plan.fields_$.ref$, register_object$: SharedReg.fields_$.obj$,
        register_property$: SharedReg.fields_$.prop$, register_value$: SharedReg.fields_$.val$});
    const ctxB = {
        mainTypeByToken$: new Map([
            [CatB, {id: '10201', typ: 'md_catalog', new_name: 'cat_b'}],
            [DocB, {id: '10202', typ: 'md_document', new_name: 'doc_b'}],
            [Plan, {id: '10110', typ: 'md_characteristic_type_plan', new_name: 'shared_plan'}],
            [SharedReg, makeRegPayload('10220', 'shared_reg')],
            [BaseNum, {id: '10190', t_typ: 'd', typ: 'md_number', new_name: 'base_num'}],
            [NarrowNum, {id: '10191', t_typ: 'd', typ: 'md_number', new_name: 'narrow_num'}],
        ]),
        typeById$: new Map([[unionPayload.id, unionPayload]]),
    };
    const outB = parsePublished(compile('demo', ctxB));
    assert.equal(Array.isArray(outB.register['10220']), true);
    assert.deepEqual(outB.register['10220'].map(entry => entry.object_type), ['10201', '10202']);

    // Negative: duplicate binding id within a shared plan/register rejected
    DocB.characteristics_binding_$ = () => ({id$: 11, definition_type$: Plan, value_register$: SharedReg,
        definition_key$: Plan.fields_$.ref$, register_object$: SharedReg.fields_$.obj$,
        register_property$: SharedReg.fields_$.prop$, register_value$: SharedReg.fields_$.val$});
    assert.throws(() => compile('demo', ctxB), /duplicates characteristic binding id 11/);

    // Positive: independent plans and registers may each use id$: 1
    class Plan2 {}
    Plan2.fields_$ = {
        ref$: {name$: 'ref$'},
        description$: {name$: 'description$'},
        type$: Object.assign(new AttrScalarRefUnion(), {name$: 'type$', value_type$: ValUnion}),
    };
    class CatC extends MdCatalog { static id$ = '10103'; }
    class RegC {
        static fields_$ = {
            obj$: {name$: 'obj$', value_type$: CatC},
            prop$: {name$: 'prop$', value_type$: Plan2},
            val$: Object.assign(new AttrScalarRefUnion(), {name$: 'val$', value_type$: ValUnion}),
        };
    }
    CatC.characteristics_binding_$ = () => ({id$: 1, definition_type$: Plan2, value_register$: RegC,
        definition_key$: Plan2.fields_$.ref$, register_object$: RegC.fields_$.obj$,
        register_property$: RegC.fields_$.prop$, register_value$: RegC.fields_$.val$});
    const ctxIndependent = {
        mainTypeByToken$: new Map([
            [CatA, {id: '10101', typ: 'md_catalog', new_name: 'cat_a'}],
            [Plan, {id: '10110', typ: 'md_characteristic_type_plan', new_name: 'shared_plan'}],
            [RegCatA, makeRegPayload('10121', 'reg_cat_a')],
            [CatC, {id: '10103', typ: 'md_catalog', new_name: 'cat_c'}],
            [Plan2, {id: '10111', typ: 'md_characteristic_type_plan', new_name: 'plan_two'}],
            [RegC, makeRegPayload('10123', 'reg_cat_c')],
            [BaseNum, {id: '10190', t_typ: 'd', typ: 'md_number', new_name: 'base_num'}],
            [NarrowNum, {id: '10191', t_typ: 'd', typ: 'md_number', new_name: 'narrow_num'}],
        ]),
        typeById$: new Map([[unionPayload.id, unionPayload]]),
    };
    const outIndependent = parsePublished(compile('demo', ctxIndependent));
    assert.equal(outIndependent.object['10101'].id, 1);
    assert.equal(outIndependent.object['10103'].id, 1);

    // Negative: union containing non-catalog/document member rejected
    class BadEnum extends MdEnum {}
    OwnerUnion.types_$ = [CatB, DocB, BadEnum];
    DocB.characteristics_binding_$ = () => ({id$: 12, definition_type$: Plan, value_register$: SharedReg,
        definition_key$: Plan.fields_$.ref$, register_object$: SharedReg.fields_$.obj$,
        register_property$: SharedReg.fields_$.prop$, register_value$: SharedReg.fields_$.val$});
    assert.throws(() => compile('demo', ctxB), /does not connect the object and property references/);

    // Negative: periodic register rejected
    OwnerUnion.types_$ = [CatB, DocB];
    ctxB.mainTypeByToken$.get(SharedReg).register_periodicity = 'day';
    assert.throws(() => compile('demo', ctxB), /nonperiodic independent information register/);
    console.log('PASS: postgresCharacteristicBindingsSql$ supports shared plan, document owners, shared md_ref_union registers, and narrowed md_number');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    checkCharacteristicBindingsGenerator();
}
