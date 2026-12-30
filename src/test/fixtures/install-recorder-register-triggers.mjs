// Install into a disposable authoring app, then complete its draft IDs and run Save to TS / Save to PG.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export async function installRecorderRegisterTriggers(root, directory = 'solutions.demo/demo_typeser', site = 'app$') {
    const checkout = await fs.realpath(fileURLToPath(new URL('../../..', import.meta.url)));
    const app = await fs.realpath(root);
    assert.notEqual(app, checkout, 'Pass a disposable application root');
    const dir = await fs.realpath(path.join(app, directory));
    assert.ok(dir.startsWith(app + path.sep));
    const file = path.join(dir, 'md.tsx');
    let source = await fs.readFile(file, 'utf8');
    assert.ok(!source.includes('export class rrw_stock '), 'Fixture already installed');
    assert.ok(/^[a-z][a-z0-9_]*\$$/.test(site) && source.includes('declare static readonly '+site+': app_site'), 'Select a declared fixture site');
    const sites = `[app_site.admin$, app_site.${site}]`;
    const families = {rrw_stock: 'md_accumulation_register', rrw_turnover: 'md_turnover_register',
        rrw_daily: 'md_info_register', rrw_position: 'md_info_register', rrw_independent: 'md_independent_info_register',
        rrw_uuid_key: 'md_independent_info_register'};
    const documents = ['rrw_document','rrw_peer_document'];
    const decls = [`export class rrw_numbers extends md_document_numerator {
    declare static readonly annual$: rrw_numbers;
    static spec_$ = {staticFieldValues$: () => ({code$: 0}),
        values$: () => ({annual$: {code$: 0, code_type$: sys_integer, codes_periodicity$: sys_codes_periodicity.year$}})} as const satisfies MdModelClassSpec<typeof rrw_numbers>
}`, ...documents.map((name,i) => `export class ${name} extends md_document {
    declare code$: number; declare date$: Date; declare is_deleted$: boolean;
    static spec_$ = {staticFieldValues$: () => ({code$: 0, description$: "Record set document", sites$: ${sites}, route_path$: "${i ? 'rrw-peer-documents' : 'rrw-documents'}",
        codes_periodicity$: rrw_numbers.annual$, auto_numbering$: true}),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_integer}, date$: {role: attr_standard, type: sys_data_time}, is_deleted$: {role: attr_standard, type: sys_bool}})} as const satisfies MdModelClassSpec<typeof ${name}>
}`)];
    const registerNames = Object.keys(families);
    for (const [name, family] of Object.entries(families)) {
        const fields = [];
        if (family !== 'md_independent_info_register') fields.push(['rn$', 'number', 'attr_standard', 'sys_integer'],
            ['recorder$', 'Ref<rrw_document>', 'attr_standard', 'rrw_document'], ['active$', 'boolean', 'attr_standard', 'sys_bool'],
            ['period$', 'Date', 'attr_standard', 'sys_timestamp']);
        if (name === 'rrw_stock') fields.push(['is_debit$', 'boolean', 'attr_standard', 'sys_bool']);
        fields.push(name === 'rrw_uuid_key' ? ['key$', 'string', 'attr_scalar', 'sys_uuid', 'dimension']
            : ['warehouse$', 'string', 'attr_scalar', 'sys_string100', 'dimension'], ['quantity$', 'number', 'attr_scalar', 'sys_integer', 'resource']);
        const period = name === 'rrw_daily' ? 'day' : name === 'rrw_position' ? 'recorder_position' : null;
        const qualifiers = period ? `periodicity$: sys_info_register_periodicity.${period}$, enable_totals_slice_first$: true, enable_totals_slice_last$: true,` : '';
        decls.push(`export class ${name} extends ${family} {
    ${fields.map(([n,t]) => 'declare '+n+': '+t).join('\n    ')}
    static spec_$ = {staticFieldValues$: () => ({code$: 0, description$: "Record set ${name.slice(4)}", route_path$: "rrw-${name.slice(4).replaceAll("_","-")}", sites$: ${sites}, ${qualifiers}}),
        instanceFields$: () => ({${fields.map(([n,,role,type,kind]) => `${n}: {role: ${role}, type: ${type}${kind ? ', code$: 0, info_register_kind$: sys_info_register_field_kind.'+kind+'$' : ''}}`).join(', ')}})} as const satisfies MdModelClassSpec<typeof ${name}>
}`);
    }
    const hooks = [
        ['rrw_reperiod', 'before_write', documents, `BEGIN
    IF write_ctx.params ? 'numbering_test_date' THEN
        IF write_ctx.params @> '{"reserve_before_move":true}' THEN
            PERFORM a_next_object_code(write_ctx.type_id,to_jsonb(object_row));
        END IF;
        IF write_ctx.params @> '{"pause_before_move":true}' THEN PERFORM pg_sleep(2); END IF;
        object_row := jsonb_populate_record(object_row,
            jsonb_build_object('date$', (write_ctx.params->>'numbering_test_date')::timestamp));
    END IF;
END;`],
        ['rrw_validate', 'before_write', registerNames, `BEGIN
    IF write_ctx.load_mode IS NULL THEN RAISE EXCEPTION 'Missing load mode'; END IF;
END;`],
        ['rrw_observe', 'on_write', registerNames, `BEGIN
    IF stored_rows IS NULL THEN RAISE EXCEPTION 'Missing stored record set'; END IF;
END;`],
        ['rrw_stock$prepare', 'before_write', ['rrw_stock'], `BEGIN
    IF new_rows IS NULL THEN RETURN; END IF;
    IF write_ctx.params ? 'warehouse' THEN
        new_rows := ARRAY(SELECT jsonb_populate_record(r, jsonb_build_object('warehouse$', write_ctx.params->>'warehouse'))
            FROM unnest(new_rows) r);
    END IF;
    IF write_ctx.params @> '{"compact":true}' THEN
        new_rows := ARRAY(
            WITH grouped AS (
                SELECT min(rn$) AS rn$, sum(quantity$) AS quantity$ FROM unnest(new_rows)
                GROUP BY warehouse$, period$, active$, is_debit$)
            SELECT jsonb_populate_record(r, jsonb_build_object('quantity$', g.quantity$))
            FROM unnest(new_rows) r JOIN grouped g USING (rn$) ORDER BY r.rn$);
    END IF;
END;`],
        ['rrw_stock$balance', 'on_write', ['rrw_stock'], `DECLARE negative boolean;
BEGIN
    SELECT EXISTS(SELECT FROM rrw_stock$balance b WHERE b.quantity$ < 0 AND b.warehouse$ IN
        (SELECT warehouse$ FROM unnest(old_rows) UNION SELECT warehouse$ FROM unnest(stored_rows))) INTO negative;
    IF negative THEN CALL a_log_error(result.msg,result.failed,'Negative stock'); END IF;
END;`],
        ...documents.map(name => [name+'$remove', 'before_delete', [name], `BEGIN
    IF NOT a_reference_admin(ctx) THEN CALL a_log_error(result.msg,result.failed,'Fixture administrator required'); END IF;
END;`]),
    ];
    for (const register of ['rrw_daily','rrw_position','rrw_turnover']) {
        hooks.push([register+'$prepare','before_write',[register],`BEGIN
    IF write_ctx.params ? 'warehouse' AND new_rows IS NOT NULL THEN
        new_rows := ARRAY(SELECT jsonb_populate_record(r, jsonb_build_object('warehouse$', write_ctx.params->>'warehouse'))
            FROM unnest(new_rows) r);
    END IF;
END;`], [register+'$verify','on_write',[register],`BEGIN
    IF write_ctx.operation = 'delete' AND write_ctx.final_keys <> '[]'::jsonb THEN RAISE EXCEPTION 'Unexpected final keys'; END IF;
END;`]);
    }
    for (const target of [...registerNames,...documents]) hooks.push([target+'$read','rls_select_permissive',[target],'USING (a_current_user_ref() IS NOT NULL);']);
    const imports = [], declarations = [], values = [];
    for (const [name,kind,targets,body] of hooks) {
        const filename = name+'-'+kind+'.sql';
        const sql = kind.startsWith('rls_') ? body : '$body$\n'+body+'\n$body$ LANGUAGE plpgsql;';
        await fs.writeFile(path.join(dir,'triggers',filename),'--<<MD\n-- Trigger type: '+kind+'\n--MD>>\n'+sql+'\n',{flag:'wx'});
        imports.push(`import ${name}_handler$ from "./triggers/${filename}?raw";`);
        declarations.push(`    declare static readonly ${name}$: trigger`);
        values.push(`${name}$: {code$: 0, trigger_type$: sys_trigger_type.${kind}$, event_source$: [${targets.join(', ')}], sites$: [], handler$: __IS_DEV__ ? ${name}_handler$ : ""}`);
    }
    const metadataImports = [...source.matchAll(/import\s*\{([^{}]*)\}\s*from\s*["'](?:typeser|src\/platform\/metadata\/metadata)["']/g)].map(m=>m[1]).join(',').split(',').map(n=>n.trim());
    const missing = ['md_document', 'md_document_numerator', ...Object.values(families), 'attr_standard', 'attr_scalar', 'sys_bool', 'sys_string100',
        'sys_integer', 'sys_uuid', 'sys_data_time', 'sys_timestamp', 'sys_codes_periodicity', 'sys_info_register_periodicity', 'sys_info_register_field_kind', 'sys_trigger_type']
        .filter((name,index,all)=>!metadataImports.includes(name) && all.indexOf(name)===index);
    if (missing.length) imports.unshift('import {'+missing.join(', ')+'} from "src/platform/metadata/metadata";');
    if (!/import type \{[^{}]*\bRef\b/.test(source)) imports.push('import type {Ref} from "src/platform/runtime/impl-ref";');
    const children = /(export class configuration extends md_metadata \{[\s\S]*?children\$: \(\) => \(?\[)/;
    assert.match(source, children);
    source = source.replace(children, (_, first) => first+'\n            '+['rrw_numbers',...documents,...registerNames].join(', ')+',')
        .replace('/*<<MD*/', () => '/*<<MD*/\n'+imports.join('\n'))
        .replace(/(export class trigger extends md_trigger \{)([\s\S]*?values\$: \(\) => \(\{)/, (_, start, mid) => start+'\n'+declarations.join('\n')+mid+values.join(', ')+', ');
    const end = source.lastIndexOf('/*MD>>*/');
    assert.ok(end > 0);
    await fs.writeFile(file,source.slice(0,end)+decls.join('\n\n')+'\n'+source.slice(end));
    return hooks.map(([name,kind]) => directory+'/triggers/'+name+'-'+kind+'.sql');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    await installRecorderRegisterTriggers(process.argv[2], process.argv[3], process.argv[4]);
}
