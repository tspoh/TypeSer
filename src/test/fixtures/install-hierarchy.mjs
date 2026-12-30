// Install the acceptance model only into a disposable copy of the warehouse demo.
import assert from "node:assert/strict"
import {readFile, writeFile, realpath} from "node:fs/promises"
import path from "node:path"
import {fileURLToPath} from "node:url"

const checkout = await realpath(fileURLToPath(new URL("../../..", import.meta.url)))
const root = await realpath(process.argv[2])
assert.notEqual(root, checkout)
const dir = path.join(root, "solutions.demo/demo_typeser")
const modelFile = path.join(dir, "md.tsx")
let model = await readFile(modelFile, "utf8")
assert.ok(!model.includes("export class hch_catalog "))
const modeFields = [
    ["item_text", "Item text", "for_item"], ["folder_text", "Folder text", "for_folder"], ["common_text", "Shared text", "for_folder_and_item"],
    ["item_rows", "Item rows", "for_item"], ["folder_rows", "Folder rows", "for_folder"], ["common_rows", "Shared rows", "for_folder_and_item"],
]
const modeSpec = modeFields.map(([key,title,use], i) => key + "$: {role: " +
    (key.endsWith("rows") ? "attr_table, type: demo_stock_transfer_line" : "attr_scalar, type: sys_string100") +
    ", code$: " + (61+i) + ', description$: "' + title + '", use_for$: sys_attribute_use.' + use + "$}").join(",\n            ")
const members = modeFields.map(([key]) => "    declare " + key + "$: " + (key.endsWith("rows") ? "attr_table_wrapper<demo_stock_transfer_line>" : "string")).join("\n")
const spec = `export class hch_catalog extends md_catalog {
    declare description$: string
    declare parent$: Ref<hch_catalog>
    declare is_group$: boolean
${members}
    declare mixed$: Ref<demo_warehouse>
    declare folders$: Ref<demo_warehouse>
    declare item_number$: number
    declare item_flag$: boolean
    declare item_date$: Date
    declare item_file$: BL
    declare item_value$: U<typeof demo_field_value>
    declare item_detail$: demo_stock_transfer_line
    declare item_tree$: attr_tree_wrapper<demo_feat_ui_step>
    declare item_labels$: attr_list_wrapper<typeof sys_string100>
    declare item_locations$: attr_list_wrapper<typeof demo_warehouse>
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 14700, route_path$: "hierarchy-lab", description$: "Hierarchy lab", sites$: [app_site.app$], include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$} as const satisfies SpecStaticValues<typeof hch_catalog>),
        instanceFields$: () => ({
            description$: {role: attr_standard, type: sys_string100, description$: "Name", included_in_representation$: true},
            parent$: {role: attr_standard, type: hch_catalog, description$: "Parent"},
            is_group$: {role: attr_standard, type: sys_bool},
            mixed$: {role: attr_ref, type: demo_warehouse, code$: 67, description$: "Mixed choice", choice_folders_and_items$: ui_enum_folders_and_items.folders_and_items$},
            folders$: {role: attr_ref, type: demo_warehouse, code$: 68, description$: "Folder choice", choice_folders_and_items$: ui_enum_folders_and_items.folders$},
            ${modeSpec},
            item_number$: {role: attr_scalar, type: sys_integer, code$: 69},
            item_flag$: {role: attr_scalar, type: sys_bool, code$: 70},
            item_date$: {role: attr_scalar, type: sys_timestamp, code$: 71},
            item_file$: {role: attr_scalar, type: demo_attachment_file, code$: 72},
            item_value$: {role: attr_scalar_ref_union, type: demo_field_value, code$: 73},
            item_detail$: {role: attr_memory, type: demo_stock_transfer_line, code$: 74},
            item_tree$: {role: attr_tree, type: demo_feat_ui_step, code$: 75},
            item_labels$: {role: attr_scalar_list, type: sys_string100, code$: 76},
            item_locations$: {role: attr_ref_list, type: demo_warehouse, code$: 77}
        } as const satisfies SpecFields<typeof hch_catalog>),
    } as const satisfies MdModelClassSpec<typeof hch_catalog>
}
`
model = model.replace("/*<<MD*/", '/*<<MD*/\nimport {attr_scalar_list, attr_tree} from "src/platform/metadata/metadata";\nimport type {attr_tree_wrapper} from "src/platform/metadata/tree-wrappers";')
    .replace(/children\$: \(\) => \(\[\s*app_site,/, m=>m+" hch_catalog,")
    .replace("export type Demo_sku_value =", spec+"\nexport type Demo_sku_value =")
assert.ok(model.includes("app_site, hch_catalog,"))
// The nested branch distinguishes subtree exclusion from simply hiding the edited row.
model = model.replace('values$: () => ({operations$: {ref$: 1,',
    'values$: () => ({nested_department$: {ref$: 14707, public$: true, description$: "Nested department", code$: "HCH", is_group$: true, parent$: demo_warehouse.operations$}, operations$: {ref$: 1,')
assert.ok(model.includes('nested_department$: {ref$: 14707'))
const warehouse = model.indexOf("export class demo_warehouse extends ")
assert.ok(warehouse >= 0)
model = model.slice(0, warehouse) + model.slice(warehouse)
    .replace("declare public$: boolean", "declare public$: boolean\n    declare hnu_flag$: boolean")
    .replace("instanceFields$: () => ({", "instanceFields$: () => ({hnu_flag$: {role: attr_scalar, type: sys_bool, code$: 78}, ")
    .replace("north$: {ref$: 2,", "north$: {ref$: 2, hnu_flag$: true,")
// Exercise the standard value type on a hierarchical characteristic plan.
const planFields = 'type$: {role: attr_standard, type: demo_sku_property_value, description$: "Value type"}'
assert.ok(model.includes(planFields))
// The standard characteristic value type always belongs to items, including in hand-edited metadata.
model = model.replace(planFields, 'parent$: {role: attr_standard, type: demo_sku_property}, is_group$: {role: attr_standard, type: sys_bool}, '+
    planFields.replace("role: attr_standard,", "role: attr_standard, use_for$: sys_attribute_use.for_folder$,"))
const readPolicy = "hch_catalog$read"
const policyFile = readPolicy + "-rls_select_permissive.sql"
await writeFile(path.join(dir,"triggers",policyFile), `--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_14706 ON hch_catalog;
CREATE POLICY a_rls_14706
ON hch_catalog
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (true);
`)
const triggers = model.indexOf("export class trigger extends md_trigger {")
assert.ok(triggers > 0)
model = model.slice(0,triggers) + model.slice(triggers)
    .replace("extends md_trigger {","extends md_trigger {\n    declare static readonly hch_catalog$read$: trigger")
    .replace("values$: () => ({",'values$: () => ({hch_catalog$read$: {code$: 14706, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [hch_catalog], sites$: [], handler$: __IS_DEV__ ? hch_read_handler$ : ""}, ')
model = model.replace("/*<<MD*/",'/*<<MD*/\nimport hch_read_handler$ from "./triggers/' + policyFile + '?raw";')
await writeFile(modelFile,model)

// Four named roles exercise route ownership and generated site metadata. SKU and the lab use auto forms.
const formsFile = path.join(dir,"md-forms.tsx")
let forms = await readFile(formsFile,"utf8")
for (const [i,role] of ["object","folder","choice","folder_choice"].entries()) {
    const id = "demo_warehouse$form_hch_" + role
    const source = `import {md_form, sys_include_in_interface} from "src/platform/metadata/metadata";
import type {FForm} from "src/platform/ui/contracts/types-ui";
import type {MdModelClassSpec, SpecStatic, SpecStaticValues} from "src/platform/types/types";
import {sys_ui_default_list, sys_ui_memory_object_properties} from "src/platform/ui/form/system-forms";
import {app_site, demo_warehouse} from "../md";

/*<<MD*/
export type Form = typeof ${id}
export class ${id} extends md_form {
    static readonly owner$: typeof demo_warehouse
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({owner$: demo_warehouse, render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({main_${role}_form$: true, code$: ${14701+i}, description$: "HCH ${role}", include_in_interface$: sys_include_in_interface.no$, sites$: [app_site.app$]} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/
function FormJSX(form$: FForm<Form>) {
    form$.Form$.title$ = "HCH ${role}"
    return ${role.includes("choice") ? "sys_ui_default_list" : "sys_ui_memory_object_properties"}.render_form_$(form$ as unknown as FForm<typeof ${role.includes("choice") ? "sys_ui_default_list" : "sys_ui_memory_object_properties"}>)
}
`
    await writeFile(path.join(dir,"forms",id+".tsx"),source)
    forms = forms.replace("/*<<MD*/","/*<<MD*/\nimport {"+id+'} from "./forms/'+id+'";')
        .replace("export const forms = [","export const forms = [\n    "+id+",")
}
const nullList = "hnu_warehouse_flags"
await writeFile(path.join(dir,"forms",nullList+".tsx"),await readFile(new URL("./hierarchy-null-list.tsx.fixture",import.meta.url),"utf8"))
forms = forms.replace("/*<<MD*/","/*<<MD*/\nimport {"+nullList+'} from "./forms/'+nullList+'";')
    .replace("export const forms = [","export const forms = [\n    "+nullList+",")
await writeFile(formsFile,forms)
console.log("Installed hierarchy, field uses and four default forms in the disposable configuration")
