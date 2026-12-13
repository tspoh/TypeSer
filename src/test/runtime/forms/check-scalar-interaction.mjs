import {matchesShortcut$} from "../../../platform/ui/common/shortcut.ts"
import assert from "node:assert/strict"
import {stopEvent$} from "../../../platform/core/utils.ts"
import fs from "node:fs"
import vm from "node:vm"
import {stripTypeScriptTypes} from "node:module"
import {parse} from "@babel/parser"

async function check$() {
    const source$ = fs.readFileSync("src/platform/ui/field/field-input/FieldInputJSX.tsx", "utf8")
    const ast$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]})
    const renderer$ = ast$.program.body.find(node$ => node$.declaration?.id?.name === "FieldInputJSX").declaration
    const names$ = ["clearEditText$", "editTextChange$", "beginEdit$", "confirmEdit$", "finishDraftCommit$", "commitDraft$", "inputKeyDown$"]
    const methods$ = renderer$.body.body.filter(node$ => names$.includes(node$.id?.name))
    assert.equal(methods$.length, names$.length)
    const helpers$ = ["src/platform/ui/contracts/ui-exposure.ts", "src/platform/ui/contracts/ui-interaction.ts", "src/platform/ui/common/scalar-input-interaction.ts", "src/platform/ui/field/field-input/string-input-mask.ts"]
        .map(path$ => fs.readFileSync(path$, "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "")).join("\n")
    const element$ = {isConnected: true, parentElement: null, focus() {}, getClientRects: () => [1],
        getBoundingClientRect: () => ({left: 0, top: 0, right: 100, bottom: 20, width: 100, height: 20})}
    let changes$ = 0
    const context$ = {exports: {}, Promise, AbortController, matchesShortcut$, stopEvent$, openShortcut$: {key$: "F4", shift$: true}, selectShortcut$: {key$: "F4"}, cell$: undefined, offerIncompleteChoice$: () => false,
        window: {innerWidth: 500, innerHeight: 400}, getComputedStyle: () => ({overflowX: "visible", overflowY: "visible"}),
        textEditingAllowed$: true, inputProcessing$: false, password$: false, stringMaxLength$: 5, mask$: "", suggestions$: {current: {composing$: false}},
        stringType$: {length$: 5, adjust_value$: text$ => text$}, runtimeProps$: {}, itemStore$: {}, characteristicValue$: false,
        scalarMounted$: {current: true}, runtimeItem$: {elementRef$: {current: element$}, form$: {
            lifetime_signal_$: new AbortController().signal, clear_fill_check_messages_for_item_$() {}, track_input_departure_$() {}, field_enter_$() {},
        }}, item$: {data_path$: "before"}, selectionRequired$: false, temporalType$: undefined, numberType$: undefined,
        selectedUnionType$: undefined, listChoiceMode$: false, unionEmpty$: false, serverChoice$: false, choiceRows$: [],
        multiLine$: false, activeIndex$: undefined, dropListAvailable$: false,
        rerenderItem$() {}, logPendingStandardProcessing$() {}, notifyChange$(changed$) { if (changed$) changes$++ },
        openValidationMessage$(message$) {
            context$.runtimeProps$.state_validation_error$ = message$ ?? "invalid"
            context$.runtimeProps$.state_drop_list_open$ = 1
            context$.runtimeProps$.state_drop_list_mode$ = "validation"
        },
        closeDropList$() { delete context$.runtimeProps$.state_drop_list_open$ },
    }
    vm.runInNewContext(stripTypeScriptTypes(`${helpers$}\n${methods$.map(node$ => source$.slice(node$.start, node$.end)).join("\n")}\nexports = {editTextChange$, commitDraft$, inputKeyDown$, createScalarInputInteraction$}`), context$)
    const {editTextChange$, commitDraft$, createScalarInputInteraction$} = context$.exports
    let answer$, selection$, calls$ = 0
    Object.assign(context$, {
        caption$: "Document number", warning$: "Replace?", pendingEdit$: {}, approved$: {current: false},
        beforeSelection$: {current: [1, 4]}, dataPathValue$: "before", disabled$: false, readOnly$: false,
        nativeInputElement$: () => element$, fieldCurrent$: () => true, focusInput$() {}, flushSync: fn$ => fn$(),
    })
    element$.selectionStart = 2
    element$.setSelectionRange = (a$, b$) => { selection$ = [a$, b$] }
    context$.runtimeItem$.form$.item_read_only_$ = () => false
    context$.runtimeItem$.form$.confirm_edit_$ = () => new Promise(resolve$ => { answer$ = resolve$ })
    context$.itemStore$.on_edit_text_change$ = () => calls$++
    editTextChange$("bXe")
    assert.equal(context$.runtimeProps$.state_edit_text$, undefined)
    assert.equal(calls$, 0)
    answer$(false)
    await new Promise(resolve$ => setImmediate(resolve$))
    assert.deepEqual(selection$, [1, 4])
    assert.equal(context$.runtimeProps$.state_edit_text$, undefined)
    editTextChange$("bXe")
    answer$(true)
    await new Promise(resolve$ => setImmediate(resolve$))
    assert.deepEqual(selection$, [2, 2])
    assert.equal(context$.runtimeProps$.state_edit_text$, "bXe")
    assert.equal(calls$, 1)
    assert.equal(context$.item$.data_path$, "before")
    editTextChange$("abcdef"); assert.equal(context$.runtimeProps$.state_edit_text$, "abcde")
    assert.equal(calls$, 2)
    context$.warning$ = undefined
    context$.itemStore$.on_text_edit_end$ = event$ => { event$.standard_processing$ = false }
    assert.equal(commitDraft$(), false); assert.equal(context$.item$.data_path$, "before"); assert.equal(changes$, 0)
    context$.itemStore$.on_text_edit_end$ = undefined
    assert.equal(commitDraft$(), true); assert.equal(context$.item$.data_path$, "abcde"); assert.equal(changes$, 1)
    let release$, allowed$ = true
    const registration$ = createScalarInputInteraction$({element_$: () => element$, allowed_$: () => allowed$,
        enter_$: () => true, edit_$: text$ => { editTextChange$(text$); return true }, commit_$: current$ => commitDraft$(current$)})
    const target$ = registration$.controller$.get_target_$(), signal$ = new AbortController().signal
    allowed$ = false; assert.equal(await target$.edit_$("guard", signal$), false); allowed$ = true
    await target$.edit_$("wait", signal$)
    context$.itemStore$.on_text_edit_end$ = () => new Promise(resolve$ => { release$ = resolve$ })
    const aborter$ = new AbortController(), pending$ = target$.commit_$(aborter$.signal)
    aborter$.abort(); assert.equal(await pending$, false); release$()
    await context$.runtimeItem$.text_edit_end_promise_$
    assert.equal(context$.item$.data_path$, "abcde", "Cancelled async text-end must not assign late")
    assert.equal(context$.runtimeItem$.text_edit_end_promise_$, undefined)
    const guardChanged$ = target$.commit_$(signal$)
    allowed$ = false; release$()
    assert.equal(await guardChanged$, false, "Read-only/blocked change while awaiting text-end must refuse standard commit")
    assert.equal(context$.item$.data_path$, "abcde")
    allowed$ = true
    const disposed$ = target$.commit_$(signal$); registration$.dispose_$(); release$()
    assert.equal(await disposed$, false); assert.equal(context$.item$.data_path$, "abcde")
    assert.equal(await target$.edit_$("stale", signal$), false)
    context$.scalarMounted$.current = false
    assert.equal(commitDraft$(), false, "Unmounted editor refuses its ordinary delayed commit")
    context$.scalarMounted$.current = true
    delete context$.itemStore$.on_text_edit_end$
    context$.mask$ = "(999) 999-9999"
    context$.item$.regexp$ = "^[0-9]{10}$"
    context$.item$.data_path$ = "2125551001"
    context$.stringType$.length$ = 16
    context$.stringMaxLength$ = 16
    const beforeMaskChanges$ = changes$
    editTextChange$("(646) 555-0123")
    assert.equal(commitDraft$(), true)
    context$.runtimeProps$.state_edit_text$ = "(415) 555-0100"
    context$.runtimeProps$.state_mask_rejected$ = 1
    context$.runtimeProps$.state_validation_error$ = "invalid"
    context$.runtimeProps$.state_drop_list_open$ = 1
    const escape$ = {key:"Escape",nativeEvent:{isComposing:false},preventDefault(){},stopPropagation(){}}
    context$.exports.inputKeyDown$(escape$)
    assert.equal(context$.runtimeProps$.state_validation_error$,undefined)
    assert.equal(context$.runtimeProps$.state_edit_text$,"(415) 555-0100","First Escape closes only the warning")
    assert.equal(context$.runtimeProps$.state_mask_rejected$,undefined,"Dismissal acknowledges the rejected character; the visible value remains valid")
    context$.exports.inputKeyDown$(escape$)
    assert.equal(context$.runtimeProps$.state_edit_text$,undefined,"Second Escape discards the editor draft")
    assert.equal(context$.runtimeProps$.state_mask_rejected$,undefined)
    assert.equal(context$.item$.data_path$,"6465550123","Escape never overwrites the committed value")
    context$.runtimeProps$.state_edit_text$ = "(646) 555-0123"
    context$.runtimeProps$.state_mask_rejected$ = 1
    context$.runtimeProps$.state_validation_error$ = "invalid"
    context$.exports.inputKeyDown$(escape$)
    assert.equal(commitDraft$(),true,"Escape then Tab/commit accepts the intact valid phone")
    assert.equal(context$.item$.data_path$, "6465550123", "Only canonical digits reach typed storage")
    assert.equal(changes$, beforeMaskChanges$ + 1, "Exactly one ordinary change notification")
    for (const key$ of ["Enter", "Tab"]) {
        context$.runtimeProps$.state_edit_text$ = "(646) 555-0123"
        context$.runtimeProps$.state_mask_rejected$ = 1
        context$.openValidationMessage$("Rejected extra character")
        context$.exports.inputKeyDown$({...escape$, key: key$})
        if (key$ === "Tab") assert.equal(commitDraft$(), true, "Tab deactivation accepts the valid visible draft")
        assert.equal(context$.runtimeProps$.state_validation_error$, undefined, `${key$} dismisses the rejection warning`)
        assert.equal(context$.runtimeProps$.state_drop_list_open$, undefined)
        assert.equal(context$.runtimeProps$.state_mask_rejected$, undefined)
        assert.equal(context$.runtimeProps$.state_edit_text$, undefined)
        assert.equal(context$.item$.data_path$, "6465550123")
        assert.equal(changes$, beforeMaskChanges$ + 1, "Acknowledging a rejected character is not a domain change")
    }
    for (const key$ of ["Enter", "Tab"]) {
        context$.runtimeProps$.state_edit_text$ = "(646) 555-012"
        context$.runtimeProps$.state_mask_rejected$ = 1
        context$.openValidationMessage$("Rejected character in an incomplete phone")
        context$.exports.inputKeyDown$({...escape$, key: key$})
        if (key$ === "Tab") assert.equal(commitDraft$(), false)
        assert.match(context$.runtimeProps$.state_validation_error$, /complete value/)
        assert.equal(context$.runtimeProps$.state_edit_text$, "(646) 555-012")
        assert.equal(context$.item$.data_path$, "6465550123")
    }
    for (const invalid$ of ["(646) 555-012", "12125550123", "+1 (646) 555-0123", "abc6465550123", "", "9".repeat(50)]) {
        editTextChange$(invalid$)
        assert.equal(context$.runtimeProps$.state_edit_text$, invalid$, "Masked draft must not be truncated")
        assert.equal(commitDraft$(), false)
        assert.equal(context$.item$.data_path$, "6465550123", "Rejected edit preserves committed value")
    }
    assert.equal(changes$, beforeMaskChanges$ + 1)
    editTextChange$("2125550100")
    context$.suggestions$.current.composing$ = true
    assert.equal(commitDraft$(), false, "An active composition cannot be saved")
    assert.equal(context$.item$.data_path$, "6465550123")
    context$.suggestions$.current.composing$ = false
    assert.equal(commitDraft$(), true)
    console.log("PASS actual scalar draft/maxlength, text-end veto, commit, readonly guard, abort, disposal and no late assignment")
    console.log("PASS actual masked commit, canonical regex, no truncation and invalid draft veto")
}
await check$()
