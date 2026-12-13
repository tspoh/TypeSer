import assert from "node:assert/strict"
import path from "node:path"
import {fileURLToPath} from "node:url"
import vm from "node:vm"
import {build} from "vite"
import {runtimeBuild, runtimePropertyNames} from "../../tooling/package-sources.mjs"
import {createFixtureBrowserContext} from "../fixtures/browser-context.mjs"

const root = fileURLToPath(new URL("../../../", import.meta.url))
const entry = path.join(root, "src/test/runtime/mangled-runtime-contracts-fixture.tsx")

const source = `
import {attr_scalar, attr_table, md_form, md_memory_object, md_metadata, sys_string100} from "src/platform/metadata/metadata"
import {initMetadata} from "src/platform/metadata/metadata-init"
import {attr_table_wrapper} from "src/platform/metadata/tree-wrappers"
import type {MdModelClassSpec} from "src/platform/types/types"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms"
import {RuntimeForm} from "src/platform/ui/form/runtime-form"
import {sys_ui_f_field_input, sys_ui_f_table_view} from "src/platform/ui/model/ui-items"
import {validateMainFormSites$} from "src/platform/configurator/site-policy"

class ok_row extends md_memory_object {
    declare label$: string
    declare typed$: string
    static spec_$: MdModelClassSpec<typeof ok_row> = {
        staticFieldValues$: () => ({code$: 63911}),
        instanceFields$: () => ({
            label$: {role: attr_scalar, type: sys_string100, code$: 1},
            typed$: {role: attr_scalar, type: sys_string100, code$: 2},
        }),
    }
}
class ok_row$editor extends md_form {
    declare parameters$: Sys_ui_form_parameters & {main$: ok_row}
    static spec_$: MdModelClassSpec<typeof ok_row$editor> = {
        static$: () => ({owner$: ok_row, render_form_$: () => null}),
        staticFieldValues$: () => ({code$: 63912, main_object_form$: true}),
    }
}
class bad_row extends md_memory_object {
    static spec_$: MdModelClassSpec<typeof bad_row> = {staticFieldValues$: () => ({code$: 63913})}
}
class bad_row$list extends md_form {
    static spec_$: MdModelClassSpec<typeof bad_row$list> = {
        static$: () => ({owner$: bad_row, render_form_$: () => null}),
        staticFieldValues$: () => ({code$: 63914, main_list_form$: true}),
    }
}
class fill_form extends md_form {
    declare rows$: attr_table_wrapper<ok_row>
    declare note$: string
    declare parameters$: Sys_ui_form_parameters & {rawCheck?: boolean}
    static spec_$: MdModelClassSpec<typeof fill_form> = {
        staticFieldValues$: () => ({code$: 63915}),
        instanceFields$: () => ({
            rows$: {role: attr_table, type: ok_row, code$: 1, stored_data$: true},
            note$: {role: attr_scalar, type: sys_string100, code$: 2},
        }),
    }
    static render_form_$(form$: FForm<typeof fill_form>) {
        const {Form$, createMaterializedItems_$: items$, path_$} = form$
        const {Grid$} = items$(sys_ui_f_table_view<typeof form$.rows$>)
        const {Label$, Typed$, Note$} = items$(sys_ui_f_field_input)
        return <Form$ title$="Mangled Fill" auto_fill_check$ on_fill_check_processing$={event$ => {
            const r0$ = form$.rows$.firstRow
            if (!r0$) return
            if (form$.parameters$.rawCheck) {
                event$.report_table_error_$(Grid$, r0$, "label$" as never, "raw")
                return
            }
            event$.report_error_$({table$: Grid$, row$: r0$, field$: Grid$.rowPath_$.label$}, "Object cell error")
            event$.report_table_error_$(Grid$, r0$, ok_row.fields_$.typed$, "Attr field error")
            event$.report_error_$(path_$.note$, "Scalar note error")
        }}>
            <Grid$ title$="Lines" data_path$={path_$.rows$}>
                <Label$ title$="Label" data_path$={Grid$.rowPath_$.label$}/>
                <Typed$ title$="Typed" data_path$={Grid$.rowPath_$.typed$}/>
            </Grid$>
            <Note$ title$="Note" data_path$={path_$.note$}/>
        </Form$>
    }
}
class ok_root extends md_metadata {
    static spec_$: MdModelClassSpec<typeof ok_root> = {
        staticFieldValues$: () => ({code$: 63910}),
        children$: () => [ok_row, ok_row$editor, fill_form],
    }
}
class bad_root extends md_metadata {
    static spec_$: MdModelClassSpec<typeof bad_root> = {
        staticFieldValues$: () => ({code$: 63916}),
        children$: () => [bad_row, bad_row$list],
    }
}

function materializeForm$(form$: RuntimeForm<any>) {
    const content$ = (form$.jsx_$.props as {content$: any}).content$
    const visit$ = (node$: any) => {
        if (!node$ || typeof node$ !== "object") return
        if (Array.isArray(node$)) { node$.forEach(visit$); return }
        if (typeof node$.type === "function") {
            if (node$.type.prototype?.render) {
                const inst$ = new node$.type(node$.props)
                visit$(inst$.render())
            } else {
                visit$(node$.props?.children)
            }
        }
        visit$(node$.props?.children)
    }
    visit$(content$)
}

export async function inspect() {
    initMetadata(ok_root)
    const okMemoryMainForm = ok_row.main_object_form$ === ok_row$editor
    validateMainFormSites$([{class$: ok_row$editor, owner$: ok_row}], [])

    let badRoleError = ""
    try { initMetadata(bad_root) } catch (err) { badRoleError = String(err) }

    let badPolicyError = ""
    try { validateMainFormSites$([{class$: bad_row$list, owner$: bad_row}], []) } catch (err) { badPolicyError = String(err) }

    const form$ = new RuntimeForm(fill_form, {}) as FForm<typeof fill_form>
    materializeForm$(form$)
    form$.rows$.addLast({label$: "A", typed$: "B"})
    const checkOk = await form$.check_filling_$()
    const messages = form$.fill_check_state_$.messages$.map(m => ({
        text: form$.fill_check_message_display_text_$(m),
        hasCell: !!m.table_cell_$,
        hasItem: !!m.item$,
        columnTitle: m.table_cell_$?.column_title$ ?? null,
    }))

    form$.parameters$.rawCheck = true
    let rawRejected = false
    try { await form$.check_filling_$() } catch (err) {
        rawRejected = /table column item, metadata field descriptor, or typed row path/.test(String(err))
    }

    return {okMemoryMainForm, badPolicyRejected: /memory object owners support only main_object_form/.test(badPolicyError), badRoleRejected: /main_list_form|persistent|memory/.test(badRoleError) || badRoleError.length > 0, checkOk, messages, rawRejected}
}
`

async function runCase(development) {
    const production = runtimeBuild()
    const output = await build({
        root, configFile: false, envFile: false, logLevel: "error",
        plugins: [runtimePropertyNames(), {
            name: "mangled-runtime-contracts",
            resolveId: id => path.normalize(id) === path.normalize(entry) ? entry : null,
            load: id => path.normalize(id) === path.normalize(entry) ? source : null,
        }],
        resolve: {alias: {src: path.join(root, "src"), "solutions.demo": path.join(root, "solutions.demo")}},
        define: {__IS_DEV__: development ? "1" : "0", __DEV_TOKEN__: '""', "process.env.NODE_ENV": '"production"'},
        build: {
            write: false,
            minify: development ? false : production.minify,
            terserOptions: production.terserOptions,
            rolldownOptions: development ? undefined : {output: {minify: production.rolldownOptions.output.minify}},
            target: production.target,
            lib: {entry, name: "MangledContracts", formats: ["iife"]},
        },
    })
    const script = [output].flat().flatMap(r => r.output).find(file => file.isEntry).code
    const context = createFixtureBrowserContext()
    vm.runInContext(script, context)
    return JSON.parse(JSON.stringify(await context.MangledContracts.inspect()))
}

const dev = await runCase(true)
const prod = await runCase(false)

assert.deepEqual(prod, dev, "Production Terser-mangled behavior must match development behavior")
assert.equal(prod.okMemoryMainForm, true, "md_memory_object must register main_object_form$ under Terser mangling")
assert.equal(prod.badPolicyRejected, true, "site-policy must reject md_memory_object main_list_form$ under Terser mangling")
assert.equal(prod.badRoleRejected, true, "initMetadata must reject md_memory_object main_list_form$ under Terser mangling")
assert.equal(prod.checkOk, false, "Fill check must cancel when errors are reported")
assert.equal(prod.messages.length, 3, "Expected object cell, attr_field cell, and scalar path errors: " + JSON.stringify(prod.messages))
assert.equal(prod.messages[0].hasCell, true)
assert.equal(prod.messages[0].columnTitle, "Label")
assert.ok(prod.messages[0].text.includes("Object cell error"))
assert.equal(prod.messages[1].hasCell, true)
assert.equal(prod.messages[1].columnTitle, "Typed")
assert.ok(prod.messages[1].text.includes("Attr field error"))
assert.equal(prod.messages[2].hasItem, true)
assert.equal(prod.messages[2].hasCell, false)
assert.ok(prod.messages[2].text.includes("Scalar note error"))
assert.equal(prod.rawRejected, true, "Raw string field target must be rejected under Terser mangling")

console.log("PASS Terser-mangled runtime contracts (REV-01 report_error_$ table cell + REV-02 md_memory_object main_object_form$ + REV-04 attr_field/raw rejection)")
