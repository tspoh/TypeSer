// Install in a disposable demo with install-recorder-register-triggers.mjs.
// Complete draft identities before Save to TS, Save Sites and Save to PG.
import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"

async function install(root, directory="solutions.demo/demo_typeser") {
    const checkout = await fs.realpath(path.resolve(import.meta.dirname,"../../.."))
    const app = await fs.realpath(root)
    assert.notEqual(app,checkout)
    const dir = await fs.realpath(path.join(app,directory))
    assert(dir.startsWith(app+path.sep))
    const file = path.join(dir,"md.tsx")
    let source = await fs.readFile(file,"utf8")
    assert(source.includes("class rrw_document ") && !source.includes("class wp_invoice "))
    const sites = "[app_site.admin$, app_site.app$]"
    const docs = ["wp_invoice","wp_manual","wp_ordinary"]
    const regs = ["wp_due","wp_reserved"]
    const declarations = docs.map((name,i)=>`export class ${name} extends md_document {
    declare code$: number
    declare date$: Date
    declare is_deleted$: boolean
    declare posted$: boolean
    declare quantity$: number
    declare item$: string
    declare reserve$: boolean
    ${i===2?"":`static override readonly posting_registers_$ = () => [${i ? "" : "wp_reserved, wp_due"}] as const`}
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, description$: "${["Payment invoice","Manual posting","Ordinary document"][i]}", sites$: ${sites}, route_path$: "${name.replace("_","-")}", include_in_interface$: sys_include_in_interface.route_only$}),
        instanceFields$: () => ({
            code$: {role:attr_standard,type:sys_integer}, date$: {role:attr_standard,type:sys_data_time},
            is_deleted$: {role:attr_standard,type:sys_bool}, posted$: {role:attr_standard,type:sys_bool},
            item$: {role:attr_scalar,type:sys_string100,code$:0}, quantity$: {role:attr_scalar,type:sys_integer,code$:0},
            reserve$: {role:attr_scalar,type:sys_bool,code$:0},
        }),
    } as const satisfies MdModelClassSpec<typeof ${name}>
}`)
    declarations.push(`export class wp_recorders extends md_ref_union {
    declare static types$: (typeof wp_invoice | typeof wp_manual)
    static spec_$ = {
        staticFieldValues$: () => ({code$:0,sites$:${sites}}),
        types$: () => ([wp_invoice,wp_manual] as const),
    } as const satisfies MdModelClassSpec<typeof wp_recorders>
}`)
    // A recorder with no handwritten SQL references can be renamed in the designer.
    for (const name of [...regs,"wp_links","wp_optional"]) {
        const info = name==="wp_links" || name==="wp_optional"
        declarations.push(`export class ${name} extends ${info?"md_info_register":"md_accumulation_register"} {
    declare recorder$: RU<typeof wp_recorders>
    declare period$: Date
    declare active$: boolean
    declare rn$: number
    declare item$: string
    ${info?"":"declare quantity$: number\n    declare is_debit$: boolean"}
    static spec_$ = {
        staticFieldValues$: () => ({code$:0, sites$: [app_site.admin$], description$: "${name}", ${info?"periodicity$: sys_info_register_periodicity.recorder_position$,":""}}),
        instanceFields$: () => ({
            recorder$: {role:attr_standard,type:wp_recorders},period$: {role:attr_standard,type:sys_timestamp},
            active$: {role:attr_standard,type:sys_bool}, rn$: {role:attr_standard,type:sys_integer},
            item$: {role:attr_scalar,type:sys_string100,code$:0,info_register_kind$:sys_info_register_field_kind.dimension$},
            ${info?"":"is_debit$: {role:attr_standard,type:sys_bool}, quantity$: {role:attr_scalar,type:sys_integer,code$:0,info_register_kind$:sys_info_register_field_kind.resource$},"}
        }),
    } as const satisfies MdModelClassSpec<typeof ${name}>
}`)
    }
    const hooks = [
        ["wp_prepare","before_write",["wp_invoice"],`DECLARE d wp_invoice; prior wp_invoice;
BEGIN
    IF NOT a_reference_admin(ctx) THEN CALL a_log_error(result.msg,result.failed,'Invoice permission denied'); RETURN; END IF;
    d := object_row;
    IF write_ctx.operation='update' THEN
        SELECT p.* INTO STRICT prior FROM wp_invoice p WHERE p.ref$=write_ctx.ref;
    END IF;
    -- Only the browser fixture owns this run-specific lock, and only during the refusal check.
    IF current_database()='register_auxiliary_verification' AND prior.posted$ AND write_ctx.document_mode='post'
        AND d.item$ ~ '^repost-B-[0-9]{6}$' THEN
        IF NOT pg_try_advisory_xact_lock(19202002,right(d.item$,6)::int) THEN
            CALL a_log_error(result.msg,result.failed,'Invoice temporarily on hold'); RETURN;
        END IF;
    END IF;
    IF nullif(current_setting('r1.unfwx_probe',true),'') IS NOT NULL THEN
        RAISE NOTICE 'prepare mark=% posted=% mode=% load=%', d.is_deleted$,d.posted$,write_ctx.document_mode,write_ctx.load_mode;
        IF current_setting('r1.unfwx_probe')='toggle' THEN
            object_row := jsonb_populate_record(object_row,'{"is_deleted$":true}'::jsonb);
        END IF;
    END IF;
    IF NOT write_ctx.load_mode AND prior.posted$ AND write_ctx.document_mode='save' AND
       (d.item$,d.date$,d.quantity$,d.reserve$) IS DISTINCT FROM (prior.item$,prior.date$,prior.quantity$,prior.reserve$) THEN
        CALL a_log_error(result.msg,result.failed,'Repost this invoice');
    END IF;
END;`],
        ["wp_probe_mark","before_write",["wp_invoice","wp_ordinary"],`DECLARE probe text:=current_setting('r1.unfwx_probe',true);
BEGIN
    IF nullif(probe,'') IS NULL THEN RETURN; END IF;
    RAISE NOTICE 'mutator mode=% load=%',write_ctx.document_mode,write_ctx.load_mode;
    IF probe IN ('mark','allow','load_mark') THEN
        object_row := jsonb_populate_record(object_row,'{"is_deleted$":true}'::jsonb);
    ELSIF probe IN ('toggle','unmark') THEN
        object_row := jsonb_populate_record(object_row,'{"is_deleted$":false}'::jsonb);
    END IF;
END;`],
        ["wp_probe_guard","before_write",["wp_invoice"],`DECLARE probe text:=current_setting('r1.unfwx_probe',true); d wp_invoice;
BEGIN
    IF nullif(probe,'') IS NULL THEN RETURN; END IF;
    d := object_row;
    IF write_ctx.is_last IS NOT TRUE THEN
        CALL a_log_error(result.msg,result.failed,'Expected final permission check'); RETURN;
    END IF;
    RAISE NOTICE 'guard mark=% posted=% mode=% load=%',d.is_deleted$,d.posted$,write_ctx.document_mode,write_ctx.load_mode;
    IF write_ctx.document_mode='undo' AND probe IN ('mark','toggle','unmark') THEN
        CALL a_log_error(result.msg,result.failed,'Test guard requires explicit permission for undo');
        RETURN;
    END IF;
    IF probe='too_late' THEN
        object_row := jsonb_populate_record(object_row,'{"is_deleted$":true}'::jsonb);
    END IF;
END;`],
        ["wp_items","on_write",["wp_invoice"],`DECLARE d wp_invoice; link wp_links; links wp_links[]:='{}';
BEGIN
    d := object_row;
    IF nullif(current_setting('r1.unfwx_probe',true),'') IS NOT NULL THEN
        PERFORM nextval('pg_temp.probe_w');
        RAISE NOTICE 'W mode=% mark=% posted=% load=%',write_ctx.document_mode,d.is_deleted$,d.posted$,write_ctx.load_mode;
        ASSERT write_ctx.document_mode=current_setting('r1.expect_mode');
    END IF;
    IF d.item$<>'' THEN
        link.recorder$:=d.ref$; link.active$:=true; link.rn$:=1; link.period$:=d.date$; link.item$:=d.item$;
        links:=ARRAY[link];
    END IF;
    CALL a_call_save_register_set(ctx,result,d.ref$,links,'replace',NULL,write_ctx.load_mode);
    IF result.failed THEN RETURN; END IF;
END;`],
        ["wp_clear","before_delete",["wp_invoice"],`DECLARE links wp_links[]:='{}';
BEGIN
    IF write_ctx.load_mode THEN
        CALL a_call_save_register_set(ctx,result,write_ctx.ref,links,'replace',NULL,true);
        IF result.failed THEN RETURN; END IF;
    END IF;
END;`],
        ["wp_post","posting",["wp_invoice"],`DECLARE d wp_invoice;
${regs.map(reg=>`    m_${reg} ${reg}; s_${reg} ${reg}[]:='{}';`).join("\n")}
BEGIN
    IF nullif(current_setting('r1.unfwx_probe',true),'') IS NOT NULL THEN
        PERFORM nextval('pg_temp.probe_p');
        RAISE NOTICE 'P';
    END IF;
    d := object_row;
    IF current_database()='register_auxiliary_verification' AND d.item$ ~ '^repost-[ABC]-[0-9]{6}$' THEN
        -- A unique payload prevents PostgreSQL from coalescing two postings in one transaction.
        PERFORM pg_notify('wp_post_'||right(d.item$,6),'wp-call:'||d.ref$::text||':'||gen_random_uuid()::text);
    END IF;
    IF NOT EXISTS(SELECT FROM wp_invoice WHERE ref$=d.ref$ AND version$=d.version$) THEN
        CALL a_log_error(result.msg,result.failed,'Invoice changed before posting'); RETURN;
    END IF;
${regs.map(reg=>`    IF d.quantity$>0 ${reg==="wp_reserved"?"AND d.reserve$":""} THEN
        m_${reg}.recorder$:=d.ref$; m_${reg}.rn$:=1; m_${reg}.active$:=true;
        m_${reg}.period$:=d.date$; m_${reg}.is_debit$:=true; m_${reg}.item$:=d.item$; m_${reg}.quantity$:=d.quantity$;
        s_${reg}:=ARRAY[m_${reg}];
    END IF;
    CALL a_document_set_records(write_ctx,s_${reg},true,true);`).join("\n")}
END;`],
        ["wp_undo","undo_posting",["wp_invoice","wp_manual"],`BEGIN
    IF nullif(current_setting('r1.unfwx_probe',true),'') IS NOT NULL THEN
        PERFORM nextval('pg_temp.probe_u');
        RAISE NOTICE 'U';
    END IF;
    IF write_ctx.sets IS NOT NULL THEN RAISE EXCEPTION 'Undo received posting sets'; END IF;
END;`],
        ["wp_manual_post","posting",["wp_manual"],`BEGIN
    IF write_ctx.sets IS NULL THEN RAISE EXCEPTION 'Missing posting context'; END IF;
END;`],
        ["wp_ordinary_check","before_write",["wp_ordinary"],`DECLARE d wp_ordinary;
BEGIN
    d := object_row;
    IF current_setting('r1.unfwx_probe',true)='allow' AND
        (write_ctx.document_mode IS DISTINCT FROM 'undo' OR NOT d.is_deleted$ OR d.posted$) THEN
        RAISE EXCEPTION 'Unbound subscriber did not receive the late undo';
    END IF;
    IF write_ctx.document_mode='post' AND NOT d.posted$ OR write_ctx.document_mode='undo' AND d.posted$ THEN
        RAISE EXCEPTION 'BeforeWrite did not receive the new flag';
    END IF;
END;`],
        ["wp_ordinary_save","on_write",["wp_ordinary"],`BEGIN
    IF write_ctx.params ? 'expect_mode' AND write_ctx.document_mode IS DISTINCT FROM write_ctx.params->>'expect_mode' THEN
        RAISE EXCEPTION 'Unexpected write mode';
    END IF;
END;`],
        ...[...docs,...regs,"wp_links"].map(t=>[t+"$read","rls_select_permissive",[t],"USING (a_current_user_ref() IS NOT NULL);"]),
    ]
    const imports=[],values=[],members=[]
    if (!/import \{[^{}]*\bmd_ref_union\b/.test(source)) imports.push('import {md_ref_union} from "src/platform/metadata/metadata";')
    if (!/import type \{[^{}]*\bRU\b/.test(source)) imports.push('import type {RU} from "src/platform/types/types";')
    for (const [name,kind,types,body] of hooks) {
        const filename=name+"-"+kind+".sql"
        const sql=kind.startsWith("rls_")?body:"$body$\n"+body+"\n$body$ LANGUAGE plpgsql;"
        await fs.writeFile(path.join(dir,"triggers",filename),"--<<MD\n-- Trigger type: "+kind+"\n--MD>>\n"+sql+"\n",{flag:"wx"})
        imports.push(`import ${name}_handler$ from "./triggers/${filename}?raw";`)
        members.push(`    declare static readonly ${name}$: trigger`)
        values.push(`${name}$: {code$:0,trigger_type$:sys_trigger_type.${kind}$,event_source$:[${types.join(",")}],sites$:[],handler$: __IS_DEV__ ? ${name}_handler$ : ""}`)
    }
    const tokens=[...docs,"wp_recorders",...regs,"wp_links","wp_optional"]
    source=source.replace("/*<<MD*/",()=>"/*<<MD*/\n"+imports.join("\n"))
        .replace(/(export class configuration extends md_metadata \{[\s\S]*?children\$: \(\) => \(?\[)/,first=>first+tokens.join(", ")+", ")
        .replace(/(export class trigger extends md_trigger \{)([\s\S]*?values\$: \(\) => \(\{)/,(_,start,mid)=>start+"\n"+members.join("\n")+mid+values.join(", ")+", ")
    const end=source.lastIndexOf("/*MD>>*/")
    assert(end>0)
    await fs.writeFile(file,source.slice(0,end)+declarations.join("\n\n")+"\n"+source.slice(end))
}
await install(process.argv[2],process.argv[3])
