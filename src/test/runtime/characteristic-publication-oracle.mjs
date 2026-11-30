import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Historical byte-level oracles were captured under these deployment names. Only reconstruct
// their schema-qualified SQL and the old descriptive header, after checking the current name.
export function historicalTemplatePayload(payload) {
    const schema = payload.schema_name;
    const prior = {demo_typeser: 'demo', empty_template: 'empty', tasks: 'fixture_init_beta'}[schema] ?? schema;
    const old = structuredClone(payload);
    // Check the entire new dispatcher and its type coverage before comparing with pre-HNU captures.
    const formatBlock = /\n\nCREATE OR REPLACE FUNCTION a_view_group_format\(type_id text\) RETURNS jsonb LANGUAGE sql IMMUTABLE AS \$body\$\nSELECT '((?:''|[^'])*)'::jsonb -> type_id;\n\$body\$;\nREVOKE ALL ON FUNCTION (\w+)\.a_view_group_format\(text\) FROM PUBLIC,r1_runtime;/g;
    const [groupFormat, ...otherFormats] = old.trigger_dispatch_sql.matchAll(formatBlock);
    assert.ok(groupFormat && !otherFormats.length);
    assert.equal(groupFormat[2], schema);
    const formats = JSON.parse(groupFormat[1].replaceAll("''","'"));
    const types = payload.types.filter(type => ['md_boolean','md_number','md_temporal'].includes(type.typ));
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

function jsonDispatch(sql, keys, replace) {
    const suffix = `'::jsonb #> ARRAY[${keys}];`;
    const matches = [...sql.matchAll(/SELECT '((?:''|[^'])*)'::jsonb #> ARRAY\[[a-z_,]+\];/g)]
        .filter(match => match[0].endsWith(suffix));
    assert.equal(matches.length, 1, keys);
    const [literal, value] = matches[0];
    const replacement = replace(JSON.parse(value.replaceAll("''", "'")));
    return sql.replace(literal, "SELECT '" + JSON.stringify(replacement).replaceAll("'", "''") + suffix);
}
