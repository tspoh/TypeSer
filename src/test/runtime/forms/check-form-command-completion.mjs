import assert from "node:assert/strict"
import fs from "node:fs"
import vm from "node:vm"
import {transformWithOxc} from "vite"
import {parse} from "@babel/parser"

async function check$() {
    const source$ = fs.readFileSync("src/platform/ui/form/runtime-form.tsx", "utf8")
    const tree$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]})
    const class$ = tree$.program.body.find(node$ => node$.declaration?.type === "ClassDeclaration" && node$.declaration.id?.name === "RuntimeForm").declaration
    const method$ = class$.body.body.find(node$ => node$.key?.name === "get_form_extension_commands_$")
    assert.ok(method$, "Exercise the actual standard form command factory")
    const persistentCommands$ = class$.body.body.find(node$ => node$.key?.name === "persistent_commands_$")
    const submit$ = class$.body.body.find(node$ => node$.key?.name === "submit_$")
    const rules$ = fs.readFileSync("src/platform/runtime/persistent-standard-commands.ts", "utf8")
        .replace(/^import .*$/gm, "").replace(/^export /gm, "")
    const capabilities$ = fs.readFileSync("src/platform/runtime/live-capabilities.ts", "utf8")
        .replace(/^import .*$/gm, "").replace(/^export /gm, "")
    const actions$ = fs.readFileSync("src/platform/ui/form/standard-object-actions.ts", "utf8")
    const factories$ = parse(actions$, {sourceType: "module", plugins: ["typescript"]}).program.body
        .map(node$ => node$.declaration).filter(node$ => ["formCommand$", "standardObjectCommand$"].includes(node$?.id?.name))
    assert.equal(factories$.length, 2)
    class md_persistent { static writePending_$() { return false } }
    class md_document extends md_persistent {}
    class md_catalog extends md_persistent {}
    class attr_standard {}
    class md_boolean {}
    const identity$ = {adjust_value$: value$ => value$}
    const modes$ = {post$: {}, undo$: {}, save$: {}}
    const context$ = {exports: {}, gAllOpenForms: new Set(), invalidateUI() {}, sys_document_write_mode: modes$, md_persistent, md_document, md_catalog, md_enum: class extends md_persistent {}, attr_standard, md_boolean,
        md_characteristic_type_plan: class extends md_persistent {}, md_exchange_plan: class extends md_persistent {}, md_chart_of_accounts: class extends md_persistent {}, sys_ui_form_command: identity$, sys_ui_shortcut: identity$,
        isRef$: ref$ => typeof ref$ === "object" && ref$ !== null, keyNames$: new Proxy({}, {get: (_target$, key$) => key$})}
    const shortcuts$ = fs.readFileSync("src/platform/ui/common/shortcut.ts", "utf8").replace(/^export /gm, "")
    vm.runInNewContext((await transformWithOxc(`${shortcuts$}
        ${rules$}
        ${capabilities$}
        ${factories$.map(factory$ => actions$.slice(factory$.start, factory$.end)).join("\n")}
        class Subject$ {${source$.slice(persistentCommands$.start, persistentCommands$.end)}
        ${source$.slice(submit$.start, submit$.end)}
        ${source$.slice(method$.start, method$.end)}}
        exports.Subject$ = Subject$`, "fixture.ts")).code, context$)
    const form$ = new context$.exports.Subject$(), main$ = {}
    form$.parameters$ = {main$, before_accept$: () => true}
    let release$, completed$ = 0
    const lifecycle$ = () => new Promise(resolve$ => { release$ = result$ => { completed$++; resolve$(result$) } })
    form$.accept_$ = lifecycle$; form$.save_$ = lifecycle$
    const commands$ = form$.get_form_extension_commands_$()
    for (const command$ of [commands$.accept_object$, commands$.save_object$]) {
        const request$ = command$.action$()
        assert.equal(typeof request$?.then, "function", "Standard OK/Save must preserve its normal lifecycle promise")
        const before$ = completed$
        let settled$ = false
        void request$.then(() => { settled$ = true })
        await Promise.resolve()
        assert.equal(settled$, false, "Standard command must await pending ordinary save/validation")
        release$(true)
        assert.equal(await request$, true); assert.equal(completed$, before$ + 1)
        const refused$ = command$.action$(); release$(false)
        assert.equal(await refused$, false, "Preserve ordinary acceptance refusal")
    }
    form$.parameters$ = {main$}
    assert.equal(form$.get_form_extension_commands_$(), undefined, "No save callback means no standard save or acceptance commands")
    form$.parameters$ = {}
    assert.equal(form$.get_form_extension_commands_$(), undefined, "No main means no standard acceptance command")
    console.log("PASS actual standard OK/Save promise completion, pending validation, refusal and command availability")

    class Document$ extends md_document {}
    Document$.empty_value_$ = {}
    const posting$ = Object.assign(new attr_standard(), {name$: "posted$", value_type$: md_boolean})
    const deletion$ = Object.assign(new attr_standard(), {name$: "is_deleted$", value_type$: md_boolean})
    Document$.fields_$ = {posted$: posting$, is_deleted$: deletion$}
    const doc$ = Object.assign(new Document$(), {metadata_$: Document$, ref$: Document$.empty_value_$})
    form$.Form$ = {}
    form$.parameters$ = {main$: doc$, before_accept$: () => true}
    const realSubmit$ = form$.submit_$
    form$.submit_$ = async (close$, value$, status$) => ({close$, value$, status$})
    let buttons$ = form$.get_form_extension_commands_$()
    assert.equal(buttons$.accept_object$.title$, "Post and close")
    assert.equal(buttons$.accept_object$.shortcut$.ctrl$, true)
    assert.deepEqual(await buttons$.accept_object$.action$(), {close$: true, value$: doc$, status$: "post"})
    assert.deepEqual(await buttons$.save_object$.action$(), {close$: false, value$: doc$, status$: undefined})
    assert.equal(buttons$.reread_object$, undefined)
    assert.equal(buttons$.cancel_posting$, undefined)
    assert.equal(typeof buttons$.copy_object$.action$, "function")
    doc$.ref$ = {}
    doc$.posted$ = true
    buttons$ = form$.get_form_extension_commands_$()
    assert.equal(buttons$.reread_object$.shortcut$.key$, "F5")
    assert.deepEqual(await buttons$.cancel_posting$.action$(), {close$: false, value$: doc$, status$: "unpost"})
    assert.equal(typeof buttons$.delete_object$.action$, "function")
    doc$.is_deleted$ = true
    doc$.predefined_name$ = "fixture$"
    buttons$ = form$.get_form_extension_commands_$()
    assert.equal(buttons$.post_object$.action$, undefined)
    assert.equal(buttons$.toggle_deletion_mark$.title$, "Unmark for deletion")
    assert.equal(buttons$.delete_object$, undefined)
    form$.Form$.read_only$ = true
    assert.deepEqual(Object.keys(form$.get_form_extension_commands_$()), ["find_references$", "reread_object$", "copy_object$"],
        "Read-only records can still be copied with create permission")
    form$.layout_states_$ = {manager$: {capabilities$: {
        allows$: requirement$ => !requirement$.mask$, showUnavailable$: () => false, scopeAllows$: () => true,
    }}}
    assert.deepEqual(Object.keys(form$.get_form_extension_commands_$()), ["find_references$", "reread_object$"])
    delete form$.layout_states_$
    form$.Form$.read_only$ = false
    form$.submit_$ = realSubmit$
    context$.gAllOpenForms.add(form$)
    Object.assign(form$, {lifetime_signal_$: new AbortController().signal, lifetime_$: {modified_revision$: 0},
        fill_check_state_$: {messages$: []}, write_capability_$: () => true, finish_input_validation_$: async () => true,
        invalidate_form_items_$() {}, append_required_errors_$() {}, close$: async () => true})
    doc$.is_deleted$ = false
    doc$.posted$ = false
    const seen$ = []
    form$.parameters$.before_accept$ = (draft$, owner$, options$) => {
        assert.equal(draft$, doc$)
        assert.equal(owner$, form$)
        seen$.push([draft$.posted$, options$.document_write_mode$, options$.params$])
        return true
    }
    buttons$ = form$.get_form_extension_commands_$()
    assert.equal(buttons$.save_object$.shortcut$.ctrl$, true)
    const save$ = buttons$.save_object$.action$()
    assert.equal(buttons$.save_object$.action$(), save$)
    assert.equal(await buttons$.post_object$.action$(), false)
    assert.equal(await save$, true)
    assert.equal(doc$.posted$, false)
    assert.equal(await buttons$.accept_object$.action$(), true)
    assert.equal(await buttons$.post_object$.action$(), true)
    assert.equal(await realSubmit$(true, doc$, undefined, {params$: [null]}), true)
    assert.equal(await form$.get_form_extension_commands_$().cancel_posting$.action$(), true)
    assert.deepEqual(seen$, [[false,modes$.save$,undefined],[true,modes$.post$,undefined],
        [true,modes$.post$,undefined],[true,modes$.save$,[null]],[false,modes$.undo$,undefined]])
    form$.parameters$.before_accept$ = () => false
    assert.equal(await buttons$.post_object$.action$(), false)
    assert.equal(doc$.posted$, false)
    Document$.fields_$ = {is_deleted$: deletion$}
    assert.equal(form$.get_form_extension_commands_$().accept_object$.title$, "Save and close")
    assert.equal(form$.get_form_extension_commands_$().post_object$, undefined)
    form$.embedded_object_$ = true
    buttons$ = form$.get_form_extension_commands_$()
    assert.equal(buttons$.accept_object$.title$, "OK")
    assert.equal(buttons$.cancel_object$.title$, "Cancel")
    console.log("PASS actual command availability and defaults on new, posted, marked, predefined, read-only, non-posting and embedded forms")
}
await check$()
