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
// The public form-runtime chunk can enter the cyclic metadata imports through the implementation.
import {mdNewTemporal} from "src/platform/metadata/impl-metadata"
import {operationResponseError$} from "src/platform/runtime/operation-messages"
import {attr_memory, attr_scalar, attr_table, md_form, md_memory_object, md_metadata, md_temporal, sys_string100} from "src/platform/metadata/metadata"
import {initMetadata} from "src/platform/metadata/metadata-init"
import {attr_table_wrapper} from "src/platform/metadata/tree-wrappers"
import type {MdModelClassSpec} from "src/platform/types/types"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms"
import {sys_ui_memory_object_properties} from "src/platform/ui/form/system-forms"
import {getAttributeByPath, getFormDataByPath, RuntimeForm, setDataByPath} from "src/platform/ui/form/runtime-form"
import {sys_ui_f_field_input, sys_ui_f_table_view} from "src/platform/ui/model/ui-items"
import {note_detail, note_fields, note_group, note_record, note_editor, note_grid} from "./nested-path-fixture"
import {validateMainFormSites$} from "src/platform/configurator/site-policy"

class ok_row extends md_memory_object {
    declare label$: string
    declare Text$: string
    declare typed$: string
    declare items$: string
    static spec_$: MdModelClassSpec<typeof ok_row> = {
        staticFieldValues$: () => ({code$: 63911}),
        instanceFields$: () => ({
            label$: {role: attr_scalar, type: sys_string100, code$: 1},
            Text$: {role: attr_scalar, type: sys_string100, code$: 4},
            typed$: {role: attr_scalar, type: sys_string100, code$: 2},
            items$: {role: attr_scalar, type: sys_string100, code$: 3},
        }),
    }
}
class ok_row$editor extends md_form {
    declare parameters$: Sys_ui_form_parameters & {main$: ok_row}
    static render_form_$(form$: FForm<typeof ok_row$editor>) {
        const {Text$} = form$.createMaterializedItems_$(sys_ui_f_field_input)
        return <form$.Form$><Text$ data_path$={form$.path_$.items$} auto_mark_incomplete$/></form$.Form$>
    }
    static spec_$: MdModelClassSpec<typeof ok_row$editor> = {
        static$: () => ({owner$: ok_row}),
        staticFieldValues$: () => ({code$: 63912, main_object_form$: true}),
    }
}
class nested_record extends md_memory_object {
    declare items$: ok_row
    static spec_$: MdModelClassSpec<typeof nested_record> = {
        staticFieldValues$: () => ({code$: 63917}),
        instanceFields$: () => ({items$: {role: attr_memory, type: ok_row, code$: 1}}),
    }
}
class nested_editor extends md_form {
    declare parameters$: Sys_ui_form_parameters & {main$: nested_record, exact$?: boolean}
    static render_form_$(form$: FForm<typeof nested_editor>) {
        const {Text$} = form$.createMaterializedItems_$(sys_ui_f_field_input)
        return <form$.Form$><Text$ title$="Control" data_path$={form$.parameters$.exact$
            ? form$.path_$.items$.Text$ : form$.path_$.items$.label$}/></form$.Form$>
    }
    static spec_$: MdModelClassSpec<typeof nested_editor> = {
        static$: () => ({owner$: nested_record}),
        staticFieldValues$: () => ({code$: 63918, main_object_form$: true}),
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
        children$: () => [ok_row, ok_row$editor, nested_record, nested_editor, fill_form,
            note_detail, note_fields, note_group, note_record, note_editor, note_grid],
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
    const key = Object.keys({empty_value_$: 1})[0]
    if (!Object.getOwnPropertyDescriptor(md_temporal, key)?.get)
        throw new Error("Temporal class initialization must defer access to the date cache")
    const empty = md_temporal.empty_value_$
    if (empty !== mdNewTemporal.call(md_temporal) || empty.toISOString() !== "0001-01-01T00:00:00.000Z" || !Object.isFrozen(empty))
        throw new Error("Temporal initialization must preserve the canonical frozen empty date")
    initMetadata(ok_root)
    const okMemoryMainForm = ok_row.main_object_form$ === ok_row$editor
    validateMainFormSites$([{class$: ok_row$editor, owner$: ok_row}], [])

    let badRoleError = ""
    try { initMetadata(bad_root) } catch (err) { badRoleError = String(err) }

    let badPolicyError = ""
    try { validateMainFormSites$([{class$: bad_row$list, owner$: bad_row}], []) } catch (err) { badPolicyError = String(err) }

    const outcome = operationResponseError$({ok: 0, msg: ["e:Write refused"]}, "Save failed")
    const refusal = [outcome.message, outcome.operation_messages_$.length, outcome.operation_messages_$[0].level$]
    const nested = []
    {
        const main$ = nested_record.adjust_value$({items$: {label$: "before", Text$: "field"}})
        const form$ = new RuntimeForm(nested_editor, {main$})
        materializeForm$(form$)
        const controls$ = form$.items$, {Text$} = controls$
        const path$ = Object.keys({items$: 1, label$: 1})
        nested.push(Text$.data_path$, getAttributeByPath(form$, path$) === ok_row.fields_$.label$,
            getFormDataByPath(form$, Object.keys({items$: 1, Text$: 1})) === Text$)
        const stop$ = form$.use$(form$.path_$.items$.label$, Text$.path$.title$)((text, title) => nested.push([text, title]))
        Text$.data_path$ = "draft"
        Text$.title$ = "Changed"
        form$.notify_interactive_change_$(Text$)
        form$.doRender_$()
        stop$()
        nested.push(main$.items$.label$, main$.items$.Text$, form$.item_stored_data_$(Text$), form$.modified$,
            controls$ === form$.items$, !Object.hasOwn(controls$, path$[1]), controls$.Text$ === Text$)
    }
    const exact = []
    {
        const main$ = nested_record.adjust_value$({items$: {Text$: "before", label$: "other"}})
        const form$ = new RuntimeForm(nested_editor, {main$, exact$: true})
        materializeForm$(form$)
        const controls$ = form$.items$, {Text$} = controls$
        const path$ = Object.keys({items$: 1, Text$: 1})
        exact.push(Text$.data_path$, Text$.attributes$.data_path$ === ok_row.fields_$.Text$,
            getAttributeByPath(form$, path$) === ok_row.fields_$.Text$, getFormDataByPath(form$, path$) === Text$)
        const stop$ = form$.use$(form$.path_$.items$.Text$, Text$.path$.title$)((value, title) => exact.push([value, title]))
        Text$.data_path$ = "draft"
        form$.notify_interactive_change_$(Text$)
        form$.doRender_$()
        Text$.title$ = "Changed"
        form$.doRender_$()
        stop$()
        exact.push(main$.items$.Text$, main$.items$.label$, form$.item_stored_data_$(Text$), form$.modified$,
            controls$ === form$.items$, controls$.Text$ === Text$, getFormDataByPath(form$, path$) === Text$)
    }
    const deep = []
    for (const {sameName$, editTitle$, editCurrent$} of [
        {sameName$: false}, {sameName$: true}, {sameName$: true, editTitle$: true},
        {sameName$: false, editCurrent$: true}, {sameName$: true, editCurrent$: true},
    ]) {
        const main$ = note_record.adjust_value$({items$: {Text$: {
            nested_note$: "before", title$: "before", current_data$: {nested_note$: "before"},
        }}})
        const form$ = new RuntimeForm(note_editor, {main$, sameName$, editTitle$, editCurrent$})
        materializeForm$(form$)
        const input$ = sameName$ ? form$.items$.Text$ : form$.items$.NoteInput$
        const fields$ = editCurrent$ ? main$.items$.Text$.current_data$ : main$.items$.Text$
        const model$ = editCurrent$ ? form$.path_$.items$.Text$.current_data$ : form$.path_$.items$.Text$
        const key$ = Object.keys(editTitle$ ? {title$: 1} : {nested_note$: 1})[0]
        const values = [], titles = []
        const stopValue$ = form$.use$(model$[key$])(value => values.push(value))
        const stopTitle$ = form$.use$(input$.path$.title$)(title => titles.push(title))
        const result = [!!form$.items$.Text$ === sameName$, input$.data_path$,
            input$.attributes$.data_path$ === (editCurrent$ ? note_detail : note_fields).fields_$[key$],
            form$.choice_binding_$(input$)?.local$ === fields$]
        input$.data_path$ = "draft"
        form$.notify_interactive_change_$(input$)
        form$.doRender_$()
        result.push(fields$[key$], input$.title$, form$.item_stored_data_$(input$), form$.modified$,
            !Object.hasOwn(input$, Object.keys({nested_note$: 1})[0]))
        fields$[key$] = "external"
        form$.doRender_$()
        input$.title$ = "Changed"
        form$.doRender_$()
        stopValue$()
        stopTitle$()
        result.push(input$.data_path$, fields$[key$], values, titles)
        deep.push(result)
    }
    const relative = []
    for (const legacy$ of [false, true]) {
        const form$ = new RuntimeForm(note_grid, {})
        const add$ = () => form$.rows$.addLast({items$: {Text$: {current_data$: {nested_note$: "same"}}}})
        const first$ = add$(), second$ = add$()
        materializeForm$(form$)
        const {Grid$, Text$} = form$.items$
        const gridPath$ = legacy$ ? form$.path_$.items$.Grid$ : Grid$.path$
        const path$ = gridPath$.current_data$.items$.Text$.current_data$.nested_note$
        if (legacy$) Text$.data_path$ = path$
        Grid$.current_row$ = first$
        form$.doRender_$()
        const values = [], rows = []
        const stopValue$ = form$.use$(path$)(value => values.push(value))
        const stopRow$ = form$.use$(gridPath$.current_data$)(row =>
            rows.push(row === second$ ? "second" : row === first$ ? "first" : "none"))
        Grid$.current_row$ = second$
        form$.doRender_$()
        const previous$ = second$.items$.Text$.current_data$
        const binding$ = form$.choice_binding_$(Text$)
        const selected = [Text$.data_path$, binding$?.local$ === previous$, binding$?.root$ === form$]
        // Both the owner and the selected row can change between renders, even with identical text.
        second$.items$.Text$.current_data$ = note_detail.adjust_value$({nested_note$: "same"})
        Text$.data_path$ = "new detail"
        form$.doRender_$()
        Grid$.current_row$ = undefined
        form$.doRender_$()
        const cleared = Text$.data_path$ === undefined && !form$.choice_binding_$(Text$)
        Grid$.current_row$ = first$
        Text$.data_path$ = "new row"
        form$.doRender_$()
        stopValue$()
        stopRow$()
        Text$.data_path$ = gridPath$.current_data$.items$.Text$.title$
        Text$.data_path$ = "new title"
        relative.push({selected, cleared, values, rows, old: previous$.nested_note$,
            first: first$.items$.Text$.current_data$.nested_note$, second: second$.items$.Text$.current_data$.nested_note$,
            rebound: first$.items$.Text$.title$})
    }
    const collisions = []
    for (const type$ of [ok_row$editor, sys_ui_memory_object_properties]) {
        const main$ = ok_row.adjust_value$({})
        let discarded$ = 0
        const form$ = new RuntimeForm(type$, {main$: main$, before_discard_$: () => { discarded$++ }})
        materializeForm$(form$)
        const controls$ = form$.items$
        const input$ = type$ === ok_row$editor ? controls$.Text$ : controls$["Property_" + Object.keys({items$: 1})[0]]
        if (type$ === ok_row$editor) {
            let refused = false
            try { setDataByPath(form$, Object.keys({items$: 1, Text$: 1}), "invalid") }
            catch (error) { refused = /control registry/.test(error.message) }
            exact.push(refused, form$.items$.Text$ === input$)
        }
        input$.auto_mark_incomplete$ = true
        const checked = await form$.check_filling_$()
        const marked = form$.fill_check_state_$.messages$.some(m => m.item$ === input$)
        const seen = []
        const stop$ = form$.use$(form$.path_$.items$, input$.path$.title$)((text, title) => seen.push([text, title]))
        input$.data_path$ = "draft"
        input$.title$ = "Changed"
        form$.notify_interactive_change_$(input$)
        form$.doRender_$()
        stop$()
        collisions.push([checked, marked, main$.items$, input$.data_path$, controls$ === form$.items$, form$.modified$,
            await form$.check_filling_$(), seen, await form$.request_close_$(undefined, {discard_changes$: true}),
            discarded$, form$.lifetime_signal_$.aborted])
    }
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

    return {refusal, deep, relative, exact, nested, collisions, okMemoryMainForm, badPolicyRejected: /memory object owners support only main_object_form/.test(badPolicyError), badRoleRejected: /main_list_form|persistent|memory/.test(badRoleError) || badRoleError.length > 0, checkOk, messages, rawRejected}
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
    context.requestAnimationFrame = callback => setImmediate(callback)
    vm.runInContext(script, context)
    return JSON.parse(JSON.stringify(await context.MangledContracts.inspect()))
}

const dev = await runCase(true)
const prod = await runCase(false)

assert.deepEqual(prod, dev, "Production Terser-mangled behavior must match development behavior")
assert.deepEqual(prod.refusal, ["Write refused", 1, "error"])
assert.deepEqual(prod.deep, Array(5).fill([true, "before", true, true, "draft", "Control", true, true, true,
    "external", "external", ["draft", "external"], ["Changed"]]))
assert.deepEqual(prod.relative, Array(2).fill({
    selected: ["same", true, true], cleared: true, values: ["new detail", null, "new row"], rows: ["second", "none", "first"],
    old: "same", first: "new row", second: "new detail", rebound: "new title",
}))
assert.deepEqual(prod.exact, ["before", true, true, true, ["draft", "Control"], ["draft", "Changed"],
    "draft", "other", true, true, true, true, true, true, true])
assert.deepEqual(prod.nested, ["before", true, true, ["draft", "Changed"], "draft", "field", true, true, true, true, true])
assert.deepEqual(prod.collisions, Array(2).fill([false, true, "draft", "draft", true, true, true, [["draft", "Changed"]], true, 1, true]))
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

console.log("PASS Terser-mangled runtime contracts (nested items$ bindings, control properties and row changes + REV-01 report_error_$ table cell + REV-02 md_memory_object main_object_form$ + REV-04 attr_field/raw rejection)")
