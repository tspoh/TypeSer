import assert from "node:assert/strict"
import fs from "node:fs"
import vm from "node:vm"
import {stripTypeScriptTypes} from "node:module"
import {parse} from "@babel/parser"

async function check$() {
    const modules$ = ["src/platform/core/utils.ts", "src/platform/runtime/ui-intent.ts", "src/platform/ui/contracts/ui-exposure.ts", "src/platform/ui/contracts/ui-interaction.ts", "src/platform/ui/common/button-interaction.ts", "src/platform/ui/common/field-auxiliary-interaction.ts"]
    const source$ = fs.readFileSync("src/platform/ui/model/ui-items.tsx", "utf8")
    const tree$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]})
    const button$ = tree$.program.body.find(node$ => node$.declaration?.id?.name === "sys_ui_f_button").declaration
    const methods$ = button$.body.body.filter(node$ => ["resolve_activation_$", "activate_button_$"].includes(node$.key?.name))
    assert.equal(methods$.length, 2, "Test the actual ordinary button guard/action methods")
    const store$ = Symbol(), useRow$ = {}, frames$ = new Map()
    const forms$ = new Set()
    const context$ = {exports: {}, Promise, gAllOpenForms: forms$, STORE_PATH: store$, sys_ui_f_tree: class {},
        ui_enum_current_row_use: {use$: useRow$}, window: {innerWidth: 500, innerHeight: 400},
        getComputedStyle: element$ => element$.style$ ?? {overflowX: "visible", overflowY: "visible"}}
    const functions$ = modules$.map(path$ => fs.readFileSync(path$, "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "")).join("\n")
    vm.runInNewContext(stripTypeScriptTypes(`${functions$}\nclass Button$ {${methods$.map(node$ => source$.slice(node$.start, node$.end)).join("\n")}}\nexports.Button$ = Button$; exports.createButtonInteraction$ = createButtonInteraction$; exports.createFieldAuxiliaryInteraction$ = createFieldAuxiliaryInteraction$`), context$)
    const {Button$, createButtonInteraction$, createFieldAuxiliaryInteraction$} = context$.exports
    let calls$ = 0
    const subject$ = new Button$()
    subject$[store$] = {}
    subject$.command$ = {metadata_$: {empty_value_$: {}}, action$: () => undefined}
    subject$.form$ = {Form$: {metadata_$: {commands_$: {}}}, write_capability_$: () => undefined, ui_intent_state_$: {}, render_state_$: {failed$: false}, lifetime_signal_$: new AbortController().signal, layout_states_$: {visible$: true}, execute_command_$: async () => { calls$++ }}
    forms$.add(subject$.form$)
    const signal$ = new AbortController().signal
    assert.equal(await subject$.activate_button_$(signal$), true)
    subject$.enabled$ = false; assert.equal(await subject$.activate_button_$(signal$), false); subject$.enabled$ = true
    subject$.visible$ = false; assert.equal(await subject$.activate_button_$(signal$), false); subject$.visible$ = true
    subject$.command$.current_row_use$ = useRow$; assert.equal(await subject$.activate_button_$(signal$), false)
    subject$.command$.current_row_use$ = undefined
    subject$.command$.modifies_stored_data$ = true; subject$.form$.Form$.read_only$ = true
    assert.equal(await subject$.activate_button_$(signal$), false); subject$.form$.Form$.read_only$ = false
    subject$.form$.layout_states_$.blocked$ = true; assert.equal(await subject$.activate_button_$(signal$), false); subject$.form$.layout_states_$.blocked$ = false
    subject$.form$.layout_states_$.active_item$ = {try_deactivate_$: () => false}
    assert.equal(await subject$.activate_button_$(signal$), false); assert.equal(calls$, 1)
    subject$.form$.layout_states_$.active_item$ = undefined
    let rect$ = {left: 10, top: 10, right: 110, bottom: 40, width: 100, height: 30}
    const clip$ = {parentElement: null, style$: {overflowX: "hidden", overflowY: "hidden"}, getBoundingClientRect: () => ({left: 0, top: 0, right: 200, bottom: 60})}
    const element$ = {isConnected: true, disabled: false, parentElement: clip$, getClientRects: () => [rect$], getBoundingClientRect: () => rect$}
    const menuElement$ = {...element$}
    const registry$ = createButtonInteraction$((signal$, current$) => subject$.activate_button_$(signal$, current$))
    const unstrip$ = registry$.register_$(element$, false), unmenu$ = registry$.register_$(menuElement$, true)
    const [strip$, menu$] = registry$.controller$.get_targets_$()
    assert.notEqual(strip$, menu$); assert.equal(strip$.in_menu$, false); assert.equal(menu$.in_menu$, true)
    rect$ = {...rect$, right: 300, width: 290}; assert.equal(strip$.accessible$, false)
    assert.equal(await strip$.activate_$(signal$), false); rect$ = {...rect$, right: 110, width: 100}
    let release$
    subject$.form$.layout_states_$.active_item$ = {try_deactivate_$: () => new Promise(resolve$ => release$ = resolve$)}
    const stale$ = strip$.activate_$(signal$); unstrip$(); release$(true)
    assert.equal(await stale$, false); assert.equal(calls$, 1, "Unmount during validation must not dispatch a late command")
    const aborter$ = new AbortController(), cancelled$ = menu$.activate_$(aborter$.signal)
    aborter$.abort(); release$(true)
    assert.equal(await cancelled$, false); assert.equal(calls$, 1)
    subject$.form$.layout_states_$.active_item$ = undefined
    assert.equal(await menu$.activate_$(signal$), true); assert.equal(calls$, 2)
    subject$.form$.layout_states_$.active_item$ = {try_deactivate_$: () => false, choice_draft_$: () => ({})}
    subject$.command$.title$ = "Close form"
    assert.equal(await subject$.activate_button_$(signal$), false, "A label alone cannot defer a draft")
    subject$.form$.Form$.metadata_$.commands_$.close_form$ = subject$.command$
    assert.equal(await subject$.activate_button_$(signal$), true, "The registered Close command reaches the form")
    assert.equal(calls$, 3)
    subject$.form$.layout_states_$.active_item$ = undefined
    unmenu$(); assert.equal(registry$.controller$.get_targets_$().length, 0); assert.equal(await menu$.activate_$(signal$), false)
    let unclose$
    const closing$ = createButtonInteraction$(async (signal$, current$) => {
        if (!current$()) return false
        unclose$()
        return true
    })
    unclose$ = closing$.register_$(element$, false)
    const closeTarget$ = closing$.controller$.get_targets_$()[0]
    assert.equal(await closeTarget$.activate_$(signal$), true, "Successful close command may unmount its own button")
    assert.equal(await closeTarget$.activate_$(signal$), false, "Closed button cannot dispatch again")
    let clearAllowed$ = true, choiceAllowed$ = false, cleared$ = 0, chosen$ = 0
    const auxiliary$ = createFieldAuxiliaryInteraction$({
        allowed_$: () => clearAllowed$ && choiceAllowed$, clear_allowed_$: () => clearAllowed$,
        clear_element_$: () => element$, choice_element_$: () => menuElement$, type_element_$: () => menuElement$,
        clear_$: () => {cleared$++}, start_choice_$: () => {chosen$++}, open_types_$() {},
        options_context_$: () => undefined, options_$: () => [], choose_$: async () => false,
    })
    const clear$ = auxiliary$.controller$.get_clear_$(), choose$ = auxiliary$.controller$.get_choose_$()
    assert.equal(await clear$.activate_$(signal$), true, "Clear uses the current bound field without consuming an obsolete choice snapshot")
    assert.equal(await choose$.activate_$(signal$), false, "Choice still refuses an obsolete context")
    clearAllowed$ = false
    assert.equal(await clear$.activate_$(signal$), false, "Clear retains owner/read-only guards")
    clearAllowed$ = true; choiceAllowed$ = true
    assert.equal(await choose$.activate_$(signal$), true)
    const stopped$ = new AbortController(); stopped$.abort()
    assert.equal(await clear$.activate_$(stopped$.signal), false)
    auxiliary$.dispose_$()
    assert.equal(await clear$.activate_$(signal$), false, "Disposed Clear targets remain unavailable")
    assert.equal(cleared$, 1); assert.equal(chosen$, 1)
    console.log("PASS ordinary button guards, concurrent occurrences, live clipping, validation veto, abort and stale-target refusal")
}

await check$()
