// Install only into a disposable empty_template, then complete metadata and Save to PG.
import assert from "node:assert/strict"
import {readFile, realpath, writeFile} from "node:fs/promises"
import path from "node:path"
import {fileURLToPath} from "node:url"

const checkout = await realpath(fileURLToPath(new URL("../../..", import.meta.url)))
const root = await realpath(process.argv[2])
const dir = await realpath(path.join(root, "solutions.demo/empty_template"))
assert.notEqual(dir, await realpath(path.join(checkout, "solutions.demo/empty_template")))
const file = path.join(dir, "md.tsx")
const source = await readFile(file, "utf8")
assert.ok(!source.includes("wide_catalog"))
const columns = Array.from({length: 201}, (_, i) => i + 1)
const spec = `export class wide_catalog extends md_catalog {
    declare description$: string
    declare parent$: Ref<wide_catalog>
    declare is_group$: boolean
${columns.map(n => "    declare value_" + n + "$: number").join("\n")}
    static spec_$: MdModelClassSpec<typeof wide_catalog> = {
        staticFieldValues$: () => ({code$: 14700, description$: "Wide catalog", sites$: [app_site.app$]} as const satisfies SpecStaticValues<typeof wide_catalog>),
        instanceFields$: () => ({
            description$: {role: attr_standard, type: sys_string100, included_in_representation$: true},
            parent$: {role: attr_standard, type: wide_catalog},
            is_group$: {role: attr_standard, type: sys_bool},
${columns.map(n => "            value_" + n + "$: {role: attr_scalar, type: sys_integer, code$: " + n + (n <= 5 ? ", included_in_representation$: true" : "") + "},").join("\n")}
        } as const satisfies SpecFields<typeof wide_catalog>),
    } as const satisfies MdModelClassSpec<typeof wide_catalog>
}
`
const model = source
    .replace("/*<<MD*/", '/*<<MD*/\nimport type {Ref} from "typeser/ref";\nimport {attr_scalar, sys_bool, sys_integer} from "typeser";\nimport wide_catalog$read$ from "./triggers/wide_catalog$read-rls_select_permissive.sql?raw";')
    .replace("[app_site, app_user, trigger]", "[app_site, app_user, wide_catalog, trigger]")
    .replace("export type Trigger =", () => spec + "\nexport type Trigger =")
    .replace("extends md_trigger {", "extends md_trigger {\n    declare static readonly wide_catalog$read$: trigger;")
    .replace("initialize$: {code$: 1,", 'wide_catalog$read$: {code$: 14706, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [wide_catalog], sites$: [], handler$: __IS_DEV__ ? wide_catalog$read$ : ""},\n            initialize$: {code$: 1,')
assert.ok(model.includes("app_user, wide_catalog, trigger") && model.includes("wide_catalog$read$: {code$:"))
await writeFile(path.join(dir, "triggers/wide_catalog$read-rls_select_permissive.sql"), `--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_14706 ON wide_catalog;
CREATE POLICY a_rls_14706
ON wide_catalog
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (true);
`, {flag: "wx"})
await writeFile(file, model)
