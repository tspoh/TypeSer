// Install into a disposable copy of the bundled demo, then run complete-metadata-source --write.
// Re-run with single, pair or triple to exercise publication with the same metadata identities.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";

async function install(root, mode) {
    const checkout = await fs.realpath(fileURLToPath(new URL("../../..", import.meta.url)));
    const app = await fs.realpath(root);
    const dir = await fs.realpath(path.join(app, "solutions.demo/demo_typeser"));
    assert.notEqual(dir, await fs.realpath(path.join(checkout, "solutions.demo/demo_typeser")));
    assert.ok(dir.startsWith(app + path.sep) && ["single", "pair", "triple"].includes(mode));
    const file = path.join(dir, "md.tsx");
    let model = await fs.readFile(file, "utf8");
    const docs = ["prr_document_a", "prr_document_b"];
    const registers = {prr_stock: "md_accumulation_register", prr_sales: "md_turnover_register", prr_prices: "md_info_register"};
    const members = mode === "triple" ? [...docs, "demo_purchase_receipt"] : docs;
    const recorder = mode === "single" ? docs[0] : "prr_recorders";
    const fieldType = mode === "single" ? "Ref<prr_document_a>" : "RU<typeof prr_recorders>";
    if (!model.includes("export class prr_recorders ")) {
        const definitions = [];
        for (const [index, name] of docs.entries()) {
            definitions.push(`export class ${name} extends md_document {
    declare code$: number
    declare date$: Date
    declare is_deleted$: boolean
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, description$: "${index ? "Adjustment" : "Receipt"} fixture", sites$: [app_site.app$], route_path$: "${name.replaceAll("_","-")}", include_in_interface$: sys_include_in_interface.route_only$} as const satisfies SpecStaticValues<typeof ${name}>),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_integer}, date$: {role: attr_standard, type: sys_data_time}, is_deleted$: {role: attr_standard, type: sys_bool}} as const satisfies SpecFields<typeof ${name}>),
    } as const satisfies MdModelClassSpec<typeof ${name}>
}`);
        }
        definitions.push(`export class prr_recorders extends md_ref_union {
    declare static types$: (typeof prr_document_a | typeof prr_document_b)
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, description$: "Fixture documents", sites$: [app_site.app$]} as const satisfies SpecStaticValues<typeof prr_recorders>),
        types$: () => ([prr_document_a, prr_document_b] as const satisfies SpecTypes<typeof prr_recorders>),
    } as const satisfies MdModelClassSpec<typeof prr_recorders>
}`);
        for (const [name, kind] of Object.entries(registers)) {
            const stock = name === "prr_stock";
            const periodicity = name === "prr_prices" ? "periodicity$: sys_info_register_periodicity.recorder_position$, enable_totals_slice_first$: true, enable_totals_slice_last$: true," : "";
            definitions.push(`export class ${name} extends ${kind} {
    declare rn$: number
    declare active$: boolean
    declare period$: Date
    declare recorder$: Ref<prr_document_a>
    declare warehouse$: Ref<demo_warehouse>
    declare quantity$: number
    ${stock ? "declare is_debit$: boolean" : ""}
    static spec_$ = {
        staticFieldValues$: () => ({code$: 0, ${periodicity} sites$: [app_site.app$], route_path$: "${name.replaceAll("_","-")}", description$: "Fixture ${name.slice(4)}", include_in_interface$: sys_include_in_interface.route_only$} as const satisfies SpecStaticValues<typeof ${name}>),
        instanceFields$: () => ({rn$: {role: attr_standard, type: sys_integer}, active$: {role: attr_standard, type: sys_bool}, period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: prr_document_a}, ${stock ? "is_debit$: {role: attr_standard, type: sys_bool}," : ""} warehouse$: {role: attr_ref, type: demo_warehouse, code$: 0, info_register_kind$: sys_info_register_field_kind.dimension$}, quantity$: {role: attr_scalar, type: demo_feat_decimal, code$: 0, info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<typeof ${name}>),
    } as const satisfies MdModelClassSpec<typeof ${name}>
}`);
        }
        const children = /children\$: \(\) => \(\[\s*app_site,/;
        assert.match(model, children);
        model = model.replace(children, match => match + "\n            " + [...docs, "prr_recorders", ...Object.keys(registers)].join(", ") + ",");
        const marker = "export type Demo_sku_value =";
        assert.ok(model.includes(marker));
        model = model.replace(marker, definitions.join("\n\n") + "\n\n" + marker);
    }
    model = model.replace(/(export class prr_recorders extends md_ref_union \{[\s\S]*?declare static types\$: )[^\r\n]+/,
        (_, prefix) => prefix + "(" + members.map(m => "typeof " + m).join(" | ") + ")")
        .replace(/(export class prr_recorders extends md_ref_union \{[\s\S]*?types\$: \(\) => \(\[)[^\]]*/, (_, prefix) => prefix + members.join(", "));
    for (const name of Object.keys(registers)) {
        const section = new RegExp("export class " + name + " extends [\\s\\S]*?\\n}");
        assert.match(model, section);
        model = model.replace(section, part => part
            .replace(/declare recorder\$: [^\r\n]+/, () => "declare recorder$: " + fieldType)
            .replace(/(recorder\$: \{role: attr_standard, type: )\w+/, (_, prefix) => prefix + recorder));
    }
    if (!model.includes("prr_document_a$read$")) {
        const triggers = [];
        for (const table of [...docs, ...Object.keys(registers)]) {
            triggers.push({name: table + "$read", kind: "rls_select_permissive", sources: [table],
                sql: "--<<MD\n-- Trigger type: rls_select_permissive\n--MD>>\nUSING (a_current_user_ref() IS NOT NULL);\n"});
        }
        triggers.push({name: "prr_delete", kind: "before_delete", sources: docs,
            sql: "--<<MD\n-- Trigger type: before_delete\n--MD>>\n$body$ BEGIN IF NOT a_reference_admin(ctx) THEN CALL a_log_error(result.msg, result.failed, 'Fixture administrator required'); END IF; END; $body$ LANGUAGE plpgsql;\n"});
        const properties = [], declarations = [], imports = [];
        for (const {name, kind, sources, sql} of triggers) {
            const filename = name + "-" + kind + ".sql";
            await fs.writeFile(path.join(dir, "triggers", filename), sql, {flag: "wx"});
            imports.push(`import ${name}_handler$ from "./triggers/${filename}?raw";`);
            declarations.push(`    declare static readonly ${name}$: trigger`);
            properties.push(`${name}$: {code$: 0, trigger_type$: sys_trigger_type.${kind}$, event_source$: [${sources.join(", ")}], sites$: [], handler$: __IS_DEV__ ? ${name}_handler$ : ""}`);
        }
        model = model.replace("/*<<MD*/", mark => mark + "\n" + imports.join("\n"))
            .replace(/(export class trigger extends md_trigger \{)([\s\S]*?values\$: \(\) => \(\{)/,
                (_, start, body) => start + "\n" + declarations.join("\n") + body + properties.join(", ") + ", ");
    }
    await fs.writeFile(file, model);
    const formsFile = path.join(dir, "md-forms.tsx");
    let forms = await fs.readFile(formsFile, "utf8");
    for (const name of docs) {
        const form = name + "$form_object";
        const formFile = path.join(dir, "forms", form + ".tsx");
        if (forms.includes('from "./forms/' + form + '"')) {
            const saved = await fs.readFile(formFile, "utf8");
            // The value type is shared by the view parameter and its register field.
            await fs.writeFile(formFile, saved.replace(/(name\$: "recorder", value_type\$: )\w+/, (_, prefix) => prefix + recorder));
            continue;
        }
        const text = `/*<<MD*/
import {attr_dynamic_view, md_form, sys_include_in_interface} from "src/platform/metadata/metadata"
import {md_dynamic_view} from "src/platform/query/dynamic-view"
import {q_parameter_use} from "src/platform/query/query-metadata"
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui"
import {sys_ui_f_group_command_bar, sys_ui_f_field_input} from "src/platform/ui/model/ui-items"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import type {MdModelClassSpec, SpecFields, SpecStatic, SpecStaticValues} from "src/platform/types/types"
import {app_site, prr_stock, prr_document_a, prr_document_b, prr_recorders} from "../md"
/*MD>>*/

/*<<MD*/
export type Form = typeof ${form}
export class ${form} extends md_form {
    static readonly owner$: typeof ${name}
    declare rows$: md_dynamic_view
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({owner$: ${name}, render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({code$: 0, description$: "${name.endsWith("_a") ? "Receipt" : "Adjustment"} fixture", sites$: [app_site.app$], include_in_interface$: sys_include_in_interface.no$, main_object_form$: true} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({rows$: {role: attr_dynamic_view, code$: 0, type: () => ({
            main_table$: prr_stock, data_parameters$: [{name$: "recorder", value_type$: ${recorder}, use$: q_parameter_use.always$}],
        })}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/
export interface ${form} extends ${name} {}
function FormJSX(form$: FForm<Form>) {
    const {Form$, path_$, createMaterializedItems_$} = form$
    const {Commands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Code$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Movements$} = createMaterializedItems_$(sys_ui_f_dynamic_view)
    form$.rows$.set_parameter$("recorder", form$.ref$)
    return <Form$><Commands$/><Code$ data_path$={path_$.code$}/><Movements$ data_path$={path_$.rows$}/></Form$>
}
`;
        await fs.writeFile(formFile, text, {flag: "wx"});
        forms = forms.replace("/*<<MD*/", '/*<<MD*/\nimport {' + form + '} from "./forms/' + form + '";')
            .replace("export const forms = [", "export const forms = [\n    " + form + ",");
    }
    await fs.writeFile(formsFile, forms);
}

await install(process.argv[2], process.argv[3] ?? "pair");
