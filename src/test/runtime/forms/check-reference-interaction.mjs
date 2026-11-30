import assert from "node:assert/strict"
import fs from "node:fs"
import vm from "node:vm"
import {stripTypeScriptTypes} from "node:module"
import {parse} from "@babel/parser"

async function check$() {
    const path$ = "src/platform/ui/field/field-input/FieldInputJSX.tsx", text$ = fs.readFileSync(path$, "utf8")
    const ast$ = parse(text$, {sourceType: "module", plugins: ["typescript", "jsx"]})
    const component$ = ast$.program.body.find(node$ => node$.declaration?.id?.name === "FieldInputJSX").declaration
    const commitMethods$ = component$.body.body.filter(node$ => ["clearEditText$", "commitSelectedValue$"].includes(node$.id?.name))
    assert.equal(commitMethods$.length, 2)
    const helpers$ = ["src/platform/ui/contracts/ui-exposure.ts", "src/platform/ui/contracts/ui-interaction.ts", "src/platform/ui/common/scalar-input-interaction.ts", "src/platform/ui/common/reference-input-interaction.ts"]
        .map(path$ => fs.readFileSync(path$, "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "")).join("\n")
    let allowed$ = true, pending$ = false, contextIdentity$ = {}, optionsIdentity$ = {}, release$, changes$ = 0, calls$ = 0
    let rect$ = {left: 10, top: 10, right: 110, bottom: 40, width: 100, height: 30}
    const element$ = {isConnected: true, parentElement: null, getClientRects: () => [rect$], getBoundingClientRect: () => rect$}
    const optionElement$ = {...element$}, previous$ = {}, value$ = {}, state$ = {}, item$ = {data_path$: previous$}
    let options$ = [{element$: optionElement$, value$}]
    const context$ = {exports: {}, window: {innerWidth: 500, innerHeight: 400}, getComputedStyle: () => ({overflowX: "visible", overflowY: "visible"}),
        runtimeProps$: state$, item$, runtimeItem$: {form$: {track_input_departure_$() {}}}, readOnly$: false,
        itemStore$: {on_choice_processing$: async () => { calls$++; if (pending$) await new Promise(resolve$ => release$ = resolve$) }},
        choiceSnapshotCurrent$: () => true, notifyChange$: () => changes$++, closeDropList$: () => { options$ = [] },
        rerenderItem$: () => {}, mobileChoiceAvailable$: false, focusInput$: () => {}}
    vm.runInNewContext(stripTypeScriptTypes(`${helpers$}\n${commitMethods$.map(node$ => text$.slice(node$.start, node$.end)).join("\n")}\nexports = {createReferenceInputInteraction$, commitSelectedValue$}`), context$)
    const source$ = {element_$: () => element$, context_$: () => contextIdentity$, options_context_$: () => optionsIdentity$,
        allowed_$: pendingCommit$ => allowed$ && (pendingCommit$ || !state$.state_choice_processing$), enter_$: async current$ => current$(),
        open_$: () => true, search_$: () => { optionsIdentity$ = {}; return true }, options_$: () => options$,
        choose_$: (value$, element$, current$) => context$.exports.commitSelectedValue$(value$, true, current$), cancel_$: () => { options$ = []; return true }}
    const registry$ = context$.exports.createReferenceInputInteraction$(source$), input$ = registry$.controller$.get_target_$(), signal$ = new AbortController().signal
    assert.equal(await input$.open_$(signal$), true)
    const oldOption$ = input$.get_options_$()[0]
    assert.equal(await input$.search_$("Alpha", signal$), true)
    assert.equal(await oldOption$.activate_$(signal$), false, "Old search result must be stale even when the DOM/value is reused")
    const option$ = input$.get_options_$()[0]
    allowed$ = false; assert.equal(await option$.activate_$(signal$), false); allowed$ = true
    rect$ = {...rect$, right: 600}; assert.equal(option$.accessible$, false); assert.equal(await option$.activate_$(signal$), false); rect$ = {...rect$, right: 110}
    pending$ = true
    const aborter$ = new AbortController(), cancelled$ = option$.activate_$(aborter$.signal)
    await Promise.resolve(); assert.equal(calls$, 1); aborter$.abort()
    assert.equal(await cancelled$, false); release$(); await new Promise(resolve$ => setImmediate(resolve$))
    assert.equal(item$.data_path$, previous$); assert.equal(changes$, 0); assert.equal(state$.state_choice_processing$, undefined)
    const replaced$ = input$.get_options_$()[0].activate_$(signal$)
    await Promise.resolve(); contextIdentity$ = {}; release$(); assert.equal(await replaced$, false)
    assert.equal(item$.data_path$, previous$); assert.equal(input$.accessible$, false)
    const fresh$ = context$.exports.createReferenceInputInteraction$(source$), freshInput$ = fresh$.controller$.get_target_$()
    const blocked$ = freshInput$.get_options_$()[0].activate_$(signal$)
    await Promise.resolve(); allowed$ = false; release$(); assert.equal(await blocked$, false); allowed$ = true
    assert.equal(item$.data_path$, previous$)
    pending$ = false
    context$.itemStore$.on_choice_processing$ = event$ => { event$.standard_processing$ = false }
    assert.equal(await freshInput$.get_options_$()[0].activate_$(signal$), false); assert.equal(item$.data_path$, previous$)
    context$.itemStore$.on_choice_processing$ = () => { calls$++ }
    const selected$ = freshInput$.get_options_$()[0]
    assert.equal(await selected$.activate_$(signal$), true); assert.equal(item$.data_path$, value$); assert.equal(changes$, 1)
    assert.equal(await selected$.activate_$(signal$), false, "Successful choice unmounts/closes its own option")
    fresh$.dispose_$(); assert.equal(await freshInput$.open_$(signal$), false)
    registry$.dispose_$()
    console.log("PASS actual reference choice commit/veto, pending cancellation/blocking/replacement, stale search/option, clipping, disposal and one ordinary change")
}
await check$()
