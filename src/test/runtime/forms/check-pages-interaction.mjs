import assert from "node:assert/strict"
import fs from "node:fs"
import vm from "node:vm"
import {stripTypeScriptTypes} from "node:module"
import {transformWithOxc} from "vite"

async function checkTabClose$(source$) {
    const component$ = source$.slice(source$.indexOf("function CloseAction$("), source$.indexOf("export function useCorpSubMenu("))
    const js$ = (await transformWithOxc(component$, "close.tsx", {jsx: {runtime: "classic"}})).code
    const listeners$ = new Set()
    const subscribe_child_forms_$ = listener$ => { listeners$.add(listener$); return () => listeners$.delete(listener$) }
    const owner$ = {layout_states_$: {blocked$: false, manager$: {subscribe_child_forms_$}}, subscribe_child_forms_$}
    let actions$ = 0, portals$ = 0
    const show$ = () => {
        let target$, effect$, unsubscribe$, snapshot$
        const context$ = {
            useRef: current => ({current}), useCallback: fn$ => fn$, useLayoutEffect: fn$ => { effect$ = fn$ },
            useSyncExternalStore: (subscribe$, read$) => {
                unsubscribe$ = subscribe$(() => {snapshot$ = read$()})
                return snapshot$ = read$()
            },
            registerNativeUiTarget$: (_, value$) => {target$ = value$}, uiElementExposed$: () => true,
            React: {createElement: (_, props$) => props$}, styles: {}, closeAllPortals$: () => portals$++,
        }
        const render$ = vm.runInNewContext(js$ + "\nCloseAction$", context$)
        const props$ = render$({owner$, buttonRef$: {current: {disabled: false}}, action$: () => actions$++})
        props$.ref.current = {isConnected: true}
        effect$()
        return {props$, target$, unsubscribe$, disabled$: () => snapshot$}
    }
    const strip$ = show$()
    assert.equal(strip$.props$["aria-disabled"], undefined)
    owner$.layout_states_$.blocked$ = true
    for (const notify$ of listeners$) notify$()
    assert.equal(strip$.disabled$(), true)
    const menu$ = show$()
    assert.equal(menu$.props$["aria-disabled"], true)
    const signal$ = new AbortController().signal
    for (const close$ of [strip$, menu$]) {
        assert.equal(close$.target$.current_$(), false)
        assert.equal(close$.target$.activate_$(signal$), false)
        let stopped$ = false
        close$.props$.onClick({stopPropagation: () => {stopped$ = true}})
        assert.equal(stopped$, true)
    }
    assert.deepEqual([actions$, portals$], [0, 0])
    owner$.layout_states_$.blocked$ = false
    for (const notify$ of listeners$) notify$()
    assert.equal(menu$.disabled$(), false)
    assert.equal(strip$.target$.activate_$(signal$), true)
    assert.deepEqual([actions$, portals$], [1, 1])
    strip$.unsubscribe$()
    menu$.unsubscribe$()
    assert.equal(listeners$.size, 0)
}

async function main$() {
    const paths$ = ["src/platform/ui/contracts/ui-exposure.ts", "src/platform/ui/contracts/ui-tabs-interaction.ts", "src/platform/ui/common/pages-interaction.ts"]
    const source$ = paths$.map(path$ => fs.readFileSync(path$, "utf8").replace(/^import .*$/gm, "")).join("\n")
    const js$ = stripTypeScriptTypes(source$.replace(/^export /gm, "")) + "\nexports.createPagesInteraction$ = createPagesInteraction$"
    const frames$ = new Map()
    let sequence$ = 0
    const context$ = {exports: {}, getComputedStyle: () => ({visibility: "visible"}), window: {innerWidth: 800, innerHeight: 600}, requestAnimationFrame: callback$ => { const id$ = ++sequence$; frames$.set(id$, callback$); return id$ }, cancelAnimationFrame: id$ => frames$.delete(id$)}
    vm.runInNewContext(js$, context$)
    const turn$ = async () => { for (const [id$, callback$] of [...frames$]) { frames$.delete(id$); callback$() }; await Promise.resolve() }
    const rect$ = (top$ = 10, left$ = 10, width$ = 100, height$ = 30) => ({top: top$, left: left$, bottom: top$ + height$, right: left$ + width$, width: width$, height: height$})
    let buttonRect$ = rect$()
    const button$ = {isConnected: true, disabled: false, getClientRects: () => [buttonRect$], getBoundingClientRect: () => buttonRect$}
    const entry$ = {...button$, getBoundingClientRect: () => rect$(500 - menu$.scrollTop)}
    const menu$ = {scrollTop: 0, contains: target$ => target$ === entry$, getBoundingClientRect: () => rect$(100, 0, 300, 200)}
    let open$ = false, menuMounted$ = false, activations$ = 0, permitted$ = true, veto$ = false, mountedMenu$ = menu$
    let awaitVeto$
    const page$ = {}
    const menuHandle$ = {trigger$: button$, get menu$() { return menuMounted$ ? mountedMenu$ : null }, get open$() { return open$ }, open_$() { open$ = true; menuMounted$ = true }, close_$() { open$ = false; menuMounted$ = false }}
    const layout$ = {strip$: {getBoundingClientRect: () => rect$(0, 0, 300, 40)}, menu$: menuHandle$}
    const sourceContract$ = {layout_$: () => layout$, strip_$: () => button$, strip_clip_$: () => layout$.strip$, entry_$: () => entry$, permits_$: () => permitted$, activate_$: async (_page$, signal$) => { if (awaitVeto$) await awaitVeto$; if (signal$.aborted || veto$) return false; activations$++; return true }}
    const occurrence$ = context$.exports.createPagesInteraction$(sourceContract$)
    const controller$ = occurrence$.controller$, signal$ = new AbortController().signal
    // The registered React menu can receive an imperative request between renders.
    // Model a scheduled update which has not committed by the next animation frame.
    const menuSource$ = fs.readFileSync("src/platform/ui/common/useCorpSubMenu.tsx", "utf8")
    await checkTabClose$(menuSource$)
    const handleBody$ = menuSource$.match(/const handle\$: UiMenuInteraction\$ = (\{[\s\S]*?\n        \})/)
    assert.ok(handleBody$, "Exercise the menu handle registered by the renderer")
    const portalRef$ = {current: null}
    let commit$
    const reactMenu$ = vm.runInNewContext(`(${handleBody$[1]})`, {
        buttonRef: {current: button$}, menuRef$: portalRef$, closed: true, closeSiblings() {},
        setClosed(closed$) { commit$ = () => { portalRef$.current = closed$ ? null : menu$ } },
        flushSync(update$) { update$(); commit$?.() },
    })
    const scheduled$ = context$.exports.createPagesInteraction$({...sourceContract$,
        layout_$: () => ({...layout$, menu$: reactMenu$})})
    const scheduledOpening$ = scheduled$.controller$.open_all_tabs_$(signal$)
    await turn$()
    assert.equal(await scheduledOpening$, true, "A scheduled React render must not refuse the requested portal")
    scheduled$.dispose_$()
    const target$ = controller$.get_tab_$(page$)
    assert.equal(target$.accessible$, true)
    buttonRect$ = rect$(45)
    assert.equal(target$.accessible$, false, "live geometry detects clipping after resize")
    assert.equal(await target$.activate_$(signal$), false)
    buttonRect$ = rect$()
    veto$ = true
    assert.equal(await target$.activate_$(signal$), false, "ordinary veto is retained")
    veto$ = false
    assert.equal(await target$.activate_$(signal$), true)
    assert.equal(activations$, 1)
    open$ = true; menuMounted$ = true
    assert.equal(await controller$.open_all_tabs_$(signal$), false, "preexisting user menu is refused")
    controller$.close_all_tabs_$()
    assert.equal(open$, true)
    open$ = false; menuMounted$ = false
    const opening$ = controller$.open_all_tabs_$(signal$)
    await turn$()
    assert.equal(await opening$, true)
    const revealing$ = controller$.reveal_entry_$(page$, signal$)
    await turn$()
    const revealed$ = await revealing$
    assert.equal(menu$.scrollTop, 230, "only owning long-list scroll container reveals target")
    assert.equal(revealed$.accessible$, true)
    assert.equal(await revealed$.activate_$(signal$), true)
    assert.equal(open$, false)
    const aborter$ = new AbortController()
    const cancelledOpen$ = controller$.open_all_tabs_$(aborter$.signal)
    aborter$.abort()
    assert.equal(await cancelledOpen$, false)
    assert.equal(open$, false)
    const menuAborter$ = new AbortController(), heldMenu$ = controller$.open_all_tabs_$(menuAborter$.signal)
    await turn$(); assert.equal(await heldMenu$, true)
    menuAborter$.abort()
    assert.equal(open$, false, "Cancellation after menu open must release the owned popup")
    const replacementOpen$ = controller$.open_all_tabs_$(signal$)
    await turn$(); assert.equal(await replacementOpen$, true)
    mountedMenu$ = {...menu$} // The old portal closed and a user reopened a different occurrence.
    controller$.close_all_tabs_$()
    assert.equal(open$, true, "Cleanup must not close a replacement user portal")
    open$ = false; menuMounted$ = false; mountedMenu$ = menu$
    const oldTrigger$ = controller$.get_all_tabs_$()
    menuHandle$.trigger$ = {...button$}
    const staleTrigger$ = oldTrigger$.activate_$(signal$)
    await turn$()
    assert.equal(await staleTrigger$, false, "Saved overflow trigger must not activate a replacement occurrence")
    menuHandle$.trigger$ = button$
    let release$
    awaitVeto$ = new Promise(resolve$ => { release$ = resolve$ })
    const abortedActivation$ = target$.activate_$(aborter$.signal)
    assert.equal(await abortedActivation$, false)
    const pending$ = target$.activate_$(signal$)
    occurrence$.dispose_$()
    release$()
    assert.equal(await pending$, false, "unmounted occurrence refuses late result")
    assert.equal(controller$.get_tab_$(page$), undefined)
    assert.equal(await target$.activate_$(signal$), false)
    permitted$ = false
    assert.equal(context$.exports.createPagesInteraction$(sourceContract$).controller$.get_tab_$(page$), undefined)
    // Exercise the actual renderer action, including the checks after an async event.
    const groupSource$ = fs.readFileSync("src/platform/ui/common/GroupTabs.tsx", "utf8")
    const actionSource$ = groupSource$.slice(groupSource$.indexOf("    const activateTab$ ="), groupSource$.indexOf("    live$.current = {pages$, activateTab$}"))
    let selected$ = 0
    const realPage$ = {visible$: true}
    const form$ = {init_focus_$() {}, ui_intent_state_$: {}, lifetime_signal_$: new AbortController().signal,
        render_state_$: {failed$: false}, layout_states_$: {visible$: true}}
    const item$ = {form$, onTabActivated$: undefined, get current_page$() { return null }, set current_page$(_value$) { selected$++ }}
    const activeOccurrence$ = {}
    const actionContext$ = {exports: {}, Promise, gAllOpenForms: new Set([form$]), item$, pages$: [realPage$], interaction$: {current: activeOccurrence$}, live$: {current: {pages$: [realPage$]}}, form$}
    const intentSource$ = fs.readFileSync("src/platform/runtime/ui-intent.ts", "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "")
    vm.runInNewContext(stripTypeScriptTypes(intentSource$ + "\n" + actionSource$) + "\nexports.activate$ = activateTab$", actionContext$)
    item$.onTabActivated$ = event$ => { event$.standard_processing$ = false }
    assert.equal(await actionContext$.exports.activate$(0, signal$), false)
    assert.equal(selected$, 0)
    item$.onTabActivated$ = async () => { await new Promise(resolve$ => { release$ = resolve$ }) }
    const late$ = actionContext$.exports.activate$(0, signal$)
    actionContext$.interaction$.current = null
    release$()
    assert.equal(await late$, false)
    assert.equal(selected$, 0, "actual renderer does not select after disposal during async veto")
    actionContext$.interaction$.current = activeOccurrence$
    item$.onTabActivated$ = undefined
    assert.equal(await actionContext$.exports.activate$(0, signal$), true)
    assert.equal(selected$, 1)
    console.log("Pages interaction source checks passed: clipping, live geometry, veto, standard activation, menu ownership, blocked tab close, long-list reveal, cancellation, stale targets and disposal.")
}
await main$()
