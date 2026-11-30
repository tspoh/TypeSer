// Install only into a disposable copy of the Tasks configuration for PostgreSQL/browser acceptance.
import fs from "node:fs/promises"
import path from "node:path"
import {fileURLToPath} from "node:url"
import assert from "node:assert/strict"

const checkout = fileURLToPath(new URL("../../..", import.meta.url))
const root = path.resolve(process.argv[2] ?? ".")
assert.notEqual(await fs.realpath(root), await fs.realpath(checkout), "Pass a separate local test application")
const directory = path.join(root, "solutions.demo/demo_typeser")
const model = path.join(directory, "md.tsx")
let source = await fs.readFile(model, "utf8")
assert.ok(!source.includes("export class ipr_day "), "Fixture already installed")
const definitions = []
for (const [index, period] of ["day", "month", "second"].entries()) {
    for (const singleton of [false, true]) {
        const name = "ipr_" + period + (singleton ? "_clock" : "")
        const code = 13800 + index * 2 + Number(singleton)
        const fields = [`price$: {role: attr_scalar, type: sys_integer, code$: 2, description$: "Price", info_register_kind$: sys_info_register_field_kind.resource$}`]
        if (!singleton) fields.push(`item$: {role: attr_scalar, type: sys_string100, code$: 1, description$: "Item", info_register_kind$: sys_info_register_field_kind.dimension$}`)
        fields.push(`period$: {role: attr_standard, type: sys_timestamp, description$: "Period"}`)
        definitions.push({name, source: `export class ${name} extends md_independent_info_register {
    declare price$: number
    ${singleton ? "" : "declare item$: string"}
    declare period$: Date
    static spec_$ = {
        staticFieldValues$: () => ({code$: ${code}, description$: "${name}", route_path$: "${name.replaceAll("_","-")}",
            include_in_interface$: sys_include_in_interface.route_only$, sites$: [app_site.app$],
            periodicity$: sys_info_register_periodicity.${period}$, enable_totals_slice_first$: true, enable_totals_slice_last$: true} as const satisfies SpecStaticValues<typeof ${name}>),
        instanceFields$: () => ({${fields.join(",\n            ")}} as const satisfies SpecFields<typeof ${name}>),
    } as const satisfies MdModelClassSpec<typeof ${name}>
}`})
    }
}
const children = /children\$: \(\) => \(\[\s*app_site,/
assert.match(source, children)
source = source.replace(children, match => match + "\n            " + definitions.map(item => item.name).join(", ") + ",")
const marker = "export type Demo_sku_value ="
assert.ok(source.includes(marker))
source = source.replace(marker, definitions.map(item => item.source).join("\n\n") + "\n\n" + marker)
const triggerClass = "export class trigger extends md_trigger {"
const triggerStart = source.indexOf(triggerClass)
assert.ok(triggerStart >= 0)
const valueStart = source.indexOf("values$: () => ({",triggerStart)
assert.ok(valueStart > triggerStart && valueStart < source.indexOf("\n}",triggerStart))
const policies = []
for (const [i, operation] of ["select","insert","update","delete"].entries()) {
    const name = "ipr_day$" + operation
    const kind = "rls_" + operation + "_permissive"
    const filename = name + "-" + kind + ".sql"
    const code = 14000 + i
    const predicate = "(item$ <> 'hidden')"
    const clause = operation === "insert" ? "WITH CHECK " + predicate :
        "USING " + predicate + (operation === "update" ? " WITH CHECK " + predicate : "")
    const sql = `--<<MD\n-- Trigger type: ${kind}\nDROP POLICY IF EXISTS a_rls_${code} ON ipr_day;\nCREATE POLICY a_rls_${code}\nON ipr_day\nAS PERMISSIVE\nFOR ${operation.toUpperCase()}\nTO r1_runtime\n--MD>>\n${clause};\n`
    await fs.writeFile(path.join(directory,"triggers",filename),sql)
    policies.push({name,kind,filename,code})
}
const props = policies.map(({name,kind,code}) => `${name}$: {code$: ${code}, trigger_type$: sys_trigger_type.${kind}$, event_source$: [ipr_day], sites$: [], handler$: __IS_DEV__ ? ${name}_handler$ : ""}, `).join("")
source = source.slice(0,valueStart) + source.slice(valueStart).replace("values$: () => ({","values$: () => ({" + props)
source = source.replace(triggerClass,triggerClass + "\n" + policies.map(({name})=>"    declare static readonly " + name + "$: trigger").join("\n"))
source = source.replace("/*<<MD*/","/*<<MD*/\n" + policies.map(({name,filename}) => `import ${name}_handler$ from "./triggers/${filename}?raw";`).join("\n"))
await fs.writeFile(model, source)
const formsFile = path.join(directory, "md-forms.tsx")
const forms = await fs.readFile(formsFile,"utf8")
assert.ok(forms.includes("export const forms = ["))
await fs.copyFile(fileURLToPath(new URL("./ipr-history-form.tsx.txt",import.meta.url)),path.join(directory,"forms/ipr_history.tsx"))
await fs.writeFile(formsFile,forms.replace("/*<<MD*/",'/*<<MD*/\nimport {ipr_history} from "./forms/ipr_history";')
    .replace("export const forms = [","export const forms = [\n    ipr_history,"))
