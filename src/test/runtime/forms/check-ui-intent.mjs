import assert from "node:assert/strict"
import fs from "node:fs"
import vm from "node:vm"
import {stripTypeScriptTypes} from "node:module"
import {parse} from "@babel/parser"
import {minify} from "terser"

async function check$() {
const source$ = fs.readFileSync("src/platform/runtime/ui-intent.ts", "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "")
class Element$ {
    isConnected = true; parentElement = null
    contains(value$) {for (let current$ = value$; current$; current$ = current$.parentElement) if (current$ === this) return true; return false}
}
class HtmlElement$ extends Element$ {
    focused$ = 0
    focus() {this.focused$++; host$.guards$?.guardFocusIn(event$(this))}
}
class SvgElement$ extends Element$ {}
const forms$ = new Set(), logs$ = [], host$ = {exports: {}, Promise, Element: Element$, HTMLElement: HtmlElement$,
    HTMLInputElement: class extends HtmlElement$ {}, HTMLTextAreaElement: class extends HtmlElement$ {},
    Node: Element$, gAllOpenForms: forms$, console: {log: (...values$) => logs$.push(values$)}}
vm.runInNewContext(stripTypeScriptTypes(source$ + "\nexports = {prepareUiIntent$, runUiIntent$, withNativeUiOwnership$, registerNativeUiTarget$, nativeUiTarget$}"), host$)
const {prepareUiIntent$, runUiIntent$, withNativeUiOwnership$, registerNativeUiTarget$, nativeUiTarget$} = host$.exports
const manager$ = {ui_intent_state_$: {}, lifetime_signal_$: new AbortController().signal}
const make$ = () => {
    const form$ = {lifetime_signal_$: new AbortController().signal, render_state_$: {failed$: false}, layout_states_$: {visible$: true, manager$: manager$}}
    forms$.add(form$); return form$
}
const form$ = make$(), other$ = make$(), dispatches$ = []
const deferred$ = () => {let resolve$, reject$; const promise$ = new Promise((resolve, reject) => {resolve$ = resolve; reject$ = reject}); return {promise$, resolve$, reject$}}
assert.equal(prepareUiIntent$(form$, () => true), true, "Synchronous admission preserves native event defaults")
let wait$ = deferred$()
other$.layout_states_$.active_item$ = {try_deactivate_$: () => wait$.promise$}
const a$ = runUiIntent$(form$, () => true, () => {dispatches$.push("A"); return true})
const b$ = runUiIntent$(form$, () => true, () => {dispatches$.push("B"); return true})
wait$.resolve$(true)
assert.equal(await a$, false); assert.equal(await b$, true); assert.deepEqual(dispatches$, ["B"], "Only the latest manager intent dispatches")
for (const change$ of [() => forms$.delete(form$), () => {form$.layout_states_$.blocked$ = true}, () => {form$.render_state_$.failed$ = true}]) {
    forms$.add(form$); form$.layout_states_$.blocked$ = false; form$.render_state_$.failed$ = false
    wait$ = deferred$(); const pending$ = runUiIntent$(form$, () => true, () => {throw Error("Stale dispatch")})
    change$(); wait$.resolve$(true); assert.equal(await pending$, false)
}
forms$.add(form$); form$.render_state_$.failed$ = false; form$.layout_states_$.blocked$ = false
wait$ = deferred$(); const failed$ = runUiIntent$(form$, () => true, () => {throw Error("Rejected departure dispatch")})
const original$ = Error("Original editor failure"); wait$.reject$(original$); assert.equal(await failed$, false); assert.equal(logs$.at(-1).at(-1), original$)
wait$ = deferred$(); const abort$ = new AbortController()
const stopped$ = runUiIntent$(form$, () => true, () => {throw Error("Dispatch after Stop")}, abort$.signal)
abort$.abort(); assert.equal(await stopped$, false, "Stop settles admission without waiting for an uncooperative editor")
wait$.resolve$(true); await Promise.resolve()
other$.layout_states_$.active_item$ = undefined
// The synchronous-admission -> async-caller microtask gap also retains latest-intent semantics.
assert.equal(await runUiIntent$(form$, () => true, () => {forms$.delete(form$); return true}), true, "A dispatched command may close its own form")
forms$.add(form$)
const element$ = new HtmlElement$(), child$ = new SvgElement$(), target$ = {current_$: () => true, activate_$: () => true}
child$.parentElement = element$
const remove$ = registerNativeUiTarget$(element$, target$)
assert.equal(nativeUiTarget$(child$).target$, target$); remove$(); assert.equal(nativeUiTarget$(child$), undefined)
assert.equal(withNativeUiOwnership$(form$, element$, () => manager$.ui_intent_state_$.native_owner$), element$)
assert.equal(manager$.ui_intent_state_$.native_owner$, undefined, "Exact native ownership is scoped to dispatch")
console.log("PASS A12 actual intent: sync native admission, latest target, removed/blocked/faulted form, handled rejection, Stop, successful self-close, exact registration and ownership")

// Execute the actual document guards. The DOM boundary supplies exact registered
// refs, and records synchronous cancellation before an async editor can settle.
const guardsSource$ = fs.readFileSync("src/platform/runtime/app-manager.tsx", "utf8")
const names$ = ["registeredUiFocusTarget$", "nativeUiInteraction$", "allowActiveItemDeactivation$", "blockGuardedEvent$", "completeGuardedInteraction$", "guardPointerDown", "guardPointerUp", "guardPointerCancel", "guardClick", "guardKeyDown", "guardFocusIn"]
const functions$ = parse(guardsSource$, {sourceType: "module", plugins: ["typescript", "jsx"]}).program.body
    .map(node$ => node$.declaration ?? node$).filter(node$ => node$.type === "FunctionDeclaration" && names$.includes(node$.id.name))
assert.equal(functions$.length, names$.length)
forms$.clear(); forms$.add(form$); form$.items$ = {}; form$.layout_states_$.manager$ = manager$
const event$ = (target$, fields$ = {}) => ({target: target$, pointerId: 1, detail: 1, key: "Enter", button: 0, repeat: false, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false,
    prevented$: 0, stopped$: 0, preventDefault() {this.prevented$++}, stopImmediatePropagation() {this.stopped$++}, ...fields$})
Object.assign(host$, {performance: {now: () => 1}, interfaceLongOperationActive$: () => false,
    formByElement$: () => form$, clearFormActiveItem$: () => {}, retainedFormChain$: () => new Set([form$])})
vm.runInNewContext(stripTypeScriptTypes(functions$.map(node$ => guardsSource$.slice(node$.start, node$.end)).join("\n") + `\nguards$ = {${names$.join(",")}}`), host$)
{
    const button = new HtmlElement$(), editor = {choice_draft_$: () => ({}), try_deactivate_$: () => false}
    form$.layout_states_$.active_item$ = editor
    const unregister = registerNativeUiTarget$(button, {form$, close_form$: true, current_$: () => true, activate_$: () => true})
    const down = event$(button), click = event$(button)
    host$.guards$.guardPointerDown(down)
    host$.guards$.guardClick(click)
    assert.equal(down.prevented$ + click.prevented$, 0, "Close goes to the form even when the reference cannot be committed")
    const other = make$()
    other.layout_states_$.active_item$ = editor
    assert.equal(prepareUiIntent$(form$, () => true, button, undefined, true), false, "never bypass a different owner")
    forms$.delete(other)
    unregister()
    assert.equal(prepareUiIntent$(form$, () => true, button), false, "unregistered buttons keep normal validation")
    delete form$.layout_states_$.active_item$
}
// Use the actual app-manager keyboard dispatcher with registered, materialized command bars.
{
    const handler$ = parse(guardsSource$, {sourceType: "module", plugins: ["typescript", "jsx"]}).program.body
        .find(node$ => node$.id?.name === "handleFormShortcut$")
    const barType$ = class {}, buttonType$ = class {}, inputType$ = class extends HtmlElement$ {}
    const activeForm$ = {Form$: {}, parameters$: {}, native_popovers_$: new Set(), layout_states_$: {visible$: true}, items$: {}}
    const calls$ = [], managed$ = []
    const keyHost$ = {HTMLElement: HtmlElement$, HTMLInputElement: inputType$, HTMLTextAreaElement: inputType$,
        HTMLSelectElement: inputType$, formByElement$: () => activeForm$, managedForms: () => managed$,
        ui_enum_form_window_open_lock_mode: {lock_whole_interface$: "lock"}, menuPortalOpen$: () => false,
        serviceShortcut$: () => undefined, uiElementExposed$: el$ => !el$.inert, sys_ui_f_group_command_bar: barType$, sys_ui_f_button: buttonType$, exports: {},
        runUiIntent$: (_, current$, action$) => current$() && action$()}
    const module$ = path$ => fs.readFileSync(path$, "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "")
    vm.runInNewContext(stripTypeScriptTypes(module$("src/platform/ui/common/shortcut.ts") + "\n" +
        module$("src/platform/runtime/form-shortcuts.ts") + "\n" + guardsSource$.slice(handler$.start, handler$.end)) + "\nexports.key = handleFormShortcut$", keyHost$)
    const buttons$ = [["Delete", false, false], ["Delete", true, false], ["F9", false, true], ["F5", false, false]].map(([key$, shift$, ctrl$]) => ({
        resolve_activation_$: () => ({command$: {shortcut$: {key$, shift$, ctrl$}}, disabled: false}),
        table_command_source_$: () => undefined, activate_button_$: () => calls$.push([key$, shift$, ctrl$]),
    }))
    activeForm$.items$.bar$ = {metadata_$: barType$, parent$: activeForm$.Form$, interaction_$: {get_buttons_$: () => buttons$}}
    const table$ = new HtmlElement$()
    for (const [key, shiftKey, ctrlKey, target] of [["Delete", false, false, table$], ["Delete", true, false, table$],
            ["F9", false, true, table$], ["F5", false, false, new inputType$()]]) {
        const event = event$(target, {key, shiftKey, ctrlKey})
        keyHost$.exports.key(event)
        assert.equal(event.prevented$, 1)
        assert.deepEqual(calls$.at(-1), [key, shiftKey, ctrlKey])
    }
    const copy$ = () => event$(new inputType$(), {key: "F11", ctrlKey: true})
    let shortcut$ = copy$()
    keyHost$.exports.key(shortcut$)
    assert.equal(shortcut$.prevented$, 0, "A shell without the link command leaves Ctrl+F11 alone")
    let copied$ = 0
    keyHost$.withObjectCommandErrors$ = (_, action$) => action$()
    activeForm$.layout_states_$.manager$ = {copy_system_link_$: () => { copied$++ }}
    shortcut$ = copy$()
    keyHost$.exports.key(shortcut$)
    assert.equal(shortcut$.prevented$, 1)
    assert.equal(copied$, 1, "Ctrl+F11 copies from a focused editor")
    managed$.push({layout_states_$: {visible$: true}, parameters$: {window_opening_mode$: "lock"}})
    keyHost$.exports.key(copy$())
    assert.equal(copied$, 1, "A whole-interface modal suspends shell shortcuts even inside the modal")
    managed$.pop()
    buttons$.at(-1).shortcut$ = {key$: "F7"}
    assert.equal((() => {const old$ = event$(table$, {key:"F5"}); keyHost$.exports.key(old$); return old$.prevented$})(), 0)
    keyHost$.exports.key(event$(table$, {key:"F7"}))
    assert.equal(calls$.length, 5, "A button override replaces the original key")
    buttons$.at(-1).shortcut$ = {key$: ""}
    keyHost$.exports.key(event$(table$, {key:"F5"}))
    assert.equal(calls$.length, 6, "An empty materialized shortcut inherits from the command")
    for (const key of ["Delete", "Backspace", "Insert", "Enter", "a", "c", "v", "x"]) {
        const e$ = event$(new inputType$(), {key, ctrlKey: key.length === 1})
        keyHost$.exports.key(e$)
        assert.equal(e$.prevented$, 0, "Native edit " + key)
    }
    keyHost$.exports.key(event$(new inputType$(), {key: "Delete", shiftKey: true}))
    activeForm$.layout_states_$.blocked$ = true
    keyHost$.exports.key(event$(table$, {key: "Delete"}))
    assert.equal(calls$.length, 6, "Text editing and an owner blocked by a modal keep their own input")
    console.log("PASS scoped standard shortcuts including Delete, Shift+Delete, Ctrl+F9 and F5")
}
{
    const source = fs.readFileSync("src/platform/runtime/app-system-menu.tsx", "utf8")
    const nodes = parse(source, {sourceType: "module", plugins: ["typescript", "jsx"]}).program.body
    const fn = nodes.map(node => node.declaration).find(node => node?.id?.name === "systemMenuSections$")
    const sections = vm.runInNewContext(stripTypeScriptTypes(source.slice(fn.start, fn.end)) + "\nsystemMenuSections$")
    const registered = {explorer$: true, find$: true, delete$: true, totals$: true, about$: true}
    const allOff = {links$: false, service$: false, all_functions$: false, windows$: false, settings$: false, about$: false}
    for (const options of [undefined, false, allOff]) assert.ok(Object.values(sections(options, true, true, registered)).every(v => !v))
    assert.ok(Object.values(sections(true, true, true, registered)).every(Boolean))
    const guest = sections(true, false, true, registered)
    assert.ok(guest.find$ && guest.windows$ && !guest.delete$ && !guest.totals$ && guest.explorer$)
    assert.equal(sections({service$:false},true,true,registered).totals$,false)
    assert.equal(sections({all_functions$:false},true,true,registered).totals$,true)
    assert.equal(sections(true,true,true,{...registered,totals$:false}).totals$,false)
    assert.equal(sections(true, false, true, {...registered, explorer$: false}).explorer$, false)
    const partial = sections({settings$: false}, true, false, {...registered, delete$: false, find$: false})
    assert.ok(partial.links$ && partial.about$ && partial.explorer$ && !partial.windows$ && !partial.settings$ && !partial.delete$ && !partial.find$)
    const actions = fs.readFileSync("src/platform/ui/tree/table-actions.tsx", "utf8")
    const picture = parse(actions, {sourceType: "module", plugins: ["typescript", "jsx"]}).program.body.find(node => node.id?.name === "actionPicture$")
    const fixture = stripTypeScriptTypes(source.slice(fn.start,fn.end) + "\n" + actions.slice(picture.start,picture.end)) + `
        const pencil="edit", copy="copy", trash="delete", mark="mark", post="post", undo="undo", search="find", actionIcon="default";
        const options={links$:false,windows$:false,settings$:false,about$:false,all_functions$:false,service$:false};
        const registered={explorer$:true,find$:true,delete$:true,totals$:true,about$:true};
        const keys=Object.keys({edit_row$:0,edit_document$:0,edit_catalog$:0,edit_register_record$:0,copy_row$:0,copy_object$:0,
            delete_row$:0,delete_object$:0,delete_register_record$:0,toggle_deletion_mark$:0,post_object$:0,cancel_posting$:0,find_references$:0,unknown$:0});
        JSON.stringify([Object.values(systemMenuSections$(options,true,true,registered)),keys.map(key$ => actionPicture$({key$,command$:{}}))])`
    const built = await minify(fixture, {compress:false, mangle:{properties:{regex:/\$$/}}})
    const expected = [Array(8).fill(false),["edit","edit","edit","edit","copy","copy","delete","delete","delete","mark","post","undo","find","default"]]
    for (const code of [fixture, built.code]) assert.deepEqual(JSON.parse(vm.runInNewContext(code)), expected)
    console.log("PASS opt-in system menu, missing registrations, per-section switches and guest permissions")
}
const editor$ = new HtmlElement$(), command$ = new HtmlElement$(), next$ = new HtmlElement$(), gestures$ = []
form$.items$.next$ = {elementRef$: {current: next$}}
registerNativeUiTarget$(command$, {form$: form$, current_$: () => command$.isConnected, activate_$: (_signal$, gesture$) => {gestures$.push(gesture$); return true}})
const pendingEditor$ = () => {wait$ = deferred$(); form$.layout_states_$.active_item$ = {elementRef$: {current: editor$}, try_deactivate_$: () => wait$.promise$}; return wait$}
const flush$ = () => new Promise(resolve$ => setImmediate(resolve$))
for (const key$ of ["Enter", " "]) {
    pendingEditor$(); const keyEvent$ = event$(command$, {key: key$})
    host$.guards$.guardKeyDown(keyEvent$)
    assert.equal(keyEvent$.prevented$, 1, "Pending keydown must cancel native dispatch synchronously")
    const before$ = gestures$.length; wait$.resolve$(true); await flush$()
    assert.equal(gestures$.length, before$ + 1, "Registered keyboard command dispatches exactly once")
}
pendingEditor$(); const repeat$ = event$(command$, {repeat: true}); host$.guards$.guardKeyDown(repeat$)
const beforeRepeat$ = gestures$.length; wait$.resolve$(true); await flush$(); assert.equal(gestures$.length, beforeRepeat$)
pendingEditor$(); const rejected$ = event$(command$); host$.guards$.guardKeyDown(rejected$)
wait$.reject$(Error("Guard rejection")); await flush$(); assert.equal(gestures$.length, beforeRepeat$)
pendingEditor$(); const beforeFocus$ = editor$.focused$; host$.guards$.guardFocusIn(event$(next$))
assert.equal(editor$.focused$, beforeFocus$ + 1, "Pending focusin immediately restores the original registered editor")
wait$.resolve$(false); await flush$(); assert.equal(next$.focused$, 0, "Veto must not move focus later")
pendingEditor$(); host$.guards$.guardFocusIn(event$(next$)); wait$.resolve$(true); await flush$(); assert.equal(next$.focused$, 1)
pendingEditor$(); const beforeHold$ = gestures$.length; host$.guards$.guardPointerDown(event$(command$, {ctrlKey: true})); wait$.resolve$(true); await flush$()
assert.equal(gestures$.length, beforeHold$, "Admission alone cannot dispatch before release/click")
host$.guards$.guardPointerUp(event$(command$)); host$.guards$.guardClick(event$(command$, {ctrlKey: true})); await flush$()
assert.equal(gestures$.length, beforeHold$ + 1); assert.equal(gestures$.at(-1).ctrlKey, true)
pendingEditor$(); const beforeRight$ = gestures$.length; host$.guards$.guardPointerDown(event$(command$, {button: 2})); wait$.resolve$(true); await flush$(); assert.equal(gestures$.length, beforeRight$, "Right pointer is never converted to command activation")
console.log("PASS A12 actual guards: synchronous Enter/Space cancellation, one registered continuation, repeat/rejection, immediate focus restoration, veto/success, modifier preservation and right-pointer refusal")
for (const occurrence$ of ["row picture", "menu", "button"]) {
    const owner$ = new HtmlElement$(), svg$ = new SvgElement$(), path$ = new SvgElement$(), calls$ = []
    svg$.parentElement = owner$; path$.parentElement = svg$
    let current$ = true
    const unregister$ = registerNativeUiTarget$(owner$, {form$: form$, current_$: () => current$ && owner$.isConnected, activate_$: () => {calls$.push(occurrence$); return true}})
    for (const target$ of [svg$, path$]) {
        pendingEditor$(); const pointer$ = event$(target$); host$.guards$.guardPointerDown(pointer$)
        assert.equal(pointer$.prevented$, 1); assert.equal(calls$.length, 0)
        host$.guards$.guardPointerUp(event$(target$ === path$ ? svg$ : path$))
        const click$ = event$(target$ === path$ ? svg$ : path$); host$.guards$.guardClick(click$)
        assert.equal(click$.prevented$, 1, "Pointer/click children share the same registered occurrence")
        wait$.resolve$(true); await flush$(); assert.equal(calls$.length, 1); calls$.length = 0
        pendingEditor$(); host$.guards$.guardClick(event$(target$)); wait$.resolve$(false); await flush$(); assert.equal(calls$.length, 0)
        pendingEditor$(); host$.guards$.guardClick(event$(target$)); wait$.reject$(Error("SVG admission rejection")); await flush$(); assert.equal(calls$.length, 0)
        pendingEditor$(); host$.guards$.guardClick(event$(target$)); host$.guards$.guardClick(event$(command$))
        const before$ = gestures$.length; wait$.resolve$(true); await flush$()
        assert.equal(calls$.length, 0); assert.equal(gestures$.length, before$ + 1, "A newer target supersedes pending SVG activation")
        pendingEditor$(); host$.guards$.guardClick(event$(target$)); target$.isConnected = false
        wait$.resolve$(true); await flush$(); assert.equal(calls$.length, 0); target$.isConnected = true
        pendingEditor$(); host$.guards$.guardClick(event$(target$)); current$ = false
        wait$.resolve$(true); await flush$(); assert.equal(calls$.length, 0); current$ = true
    }
    unregister$()
}
console.log("PASS V03 actual native SVG/path guards: row/menu/button registrations, delayed success once, veto/rejection, newer target, removed source and stale occurrence")

for (const occurrence$ of ["input", "textarea", "nested tree field"]) {
    const field$ = new HtmlElement$(), item$ = {elementRef$: {current: field$}}, row$ = new HtmlElement$()
    field$.parentElement = row$
    const removeRow$ = registerNativeUiTarget$(row$, {form$: form$, current_$: () => true, activate_$: () => {throw Error("A field click must not activate its ancestor row")}})
    form$.items$.field$ = {child_items_$: [{child_items_$: [item$]}]}
    for (const outcome$ of ["success", "veto", "removed", "replaced", "detached"]) {
        item$.elementRef$.current = field$; form$.items$.field$.child_items_$[0].child_items_$ = [item$]; field$.isConnected = true
        pendingEditor$(); const before$ = field$.focused$
        host$.guards$.guardPointerDown(event$(field$)); host$.guards$.guardPointerUp(event$(field$)); host$.guards$.guardClick(event$(field$))
        if (outcome$ === "removed") form$.items$.field$.child_items_$[0].child_items_$ = []
        if (outcome$ === "replaced") item$.elementRef$.current = new HtmlElement$()
        if (outcome$ === "detached") field$.isConnected = false
        wait$.resolve$(outcome$ !== "veto"); await flush$()
        assert.equal(field$.focused$, before$ + (outcome$ === "success" ? 1 : 0), `${occurrence$}: ${outcome$}`)
    }
    delete form$.items$.field$; removeRow$()
}
for (const settlement$ of ["before release", "after click"]) {
    const row$ = new HtmlElement$(), first$ = new HtmlElement$(), second$ = new HtmlElement$(), notes$ = new HtmlElement$()
    for (const field$ of [first$, second$, notes$]) field$.parentElement = row$
    form$.items$.sharedRow$ = {child_items_$: [first$, second$, notes$].map(field$ => ({elementRef$: {current: field$}}))}
    let rowActivations$ = 0
    const unregister$ = registerNativeUiTarget$(row$, {form$: form$, current_$: () => true, activate_$: () => {rowActivations$++; return true}})
    for (const release$ of [first$, second$, notes$, row$]) {
        pendingEditor$(); const before$ = first$.focused$, beforeOther$ = second$.focused$, beforeNotes$ = notes$.focused$
        host$.guards$.guardPointerDown(event$(first$))
        if (settlement$ === "before release") {wait$.resolve$(true); await flush$()}
        host$.guards$.guardPointerUp(event$(release$))
        // Native click targets the common ancestor when press/release are different fields.
        const click$ = event$(release$ === first$ ? first$ : row$)
        host$.guards$.guardClick(click$); assert.equal(click$.prevented$, 1)
        wait$.resolve$(true); await flush$()
        assert.equal(first$.focused$, before$ + (release$ === first$ ? 1 : 0), "V11: a shared ancestor cannot make distinct fields the same pointer occurrence")
        assert.equal(second$.focused$, beforeOther$); assert.equal(notes$.focused$, beforeNotes$); assert.equal(rowActivations$, 0)
    }
    unregister$(); delete form$.items$.sharedRow$
}
console.log("PASS V11 actual guards: same-field completion; sibling input/textarea and row-surface cancellation, admission before/after gesture, no ancestor activation")
for (const outcome$ of ["quick", "long hold", "cancel", "outside", "superseded"]) {
    pendingEditor$(); const before$ = gestures$.length, admission$ = wait$
    host$.guards$.guardPointerDown(event$(command$))
    if (outcome$ === "long hold") {admission$.resolve$(true); await flush$(); host$.performance.now = () => 10002}
    assert.equal(gestures$.length, before$, "No pointerdown/hold side effect")
    if (outcome$ === "cancel") host$.guards$.guardPointerCancel(event$(command$))
    if (outcome$ === "superseded") host$.guards$.guardPointerDown(event$(next$))
    host$.guards$.guardPointerUp(event$(outcome$ === "outside" ? next$ : command$))
    host$.guards$.guardClick(event$(command$)); admission$.resolve$(true); await flush$()
    assert.equal(gestures$.length, before$ + (["quick", "long hold"].includes(outcome$) ? 1 : 0), outcome$)
}
console.log("PASS V08/V09 actual gestures: registered input/textarea/nested refs; success/veto/disposal/replacement; quick/long hold once, cancel/outside/new gesture without early command")
}
await check$()
