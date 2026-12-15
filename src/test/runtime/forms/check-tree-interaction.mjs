import assert from "node:assert/strict"
import fs from "node:fs"
import vm from "node:vm"
import {stripTypeScriptTypes} from "node:module"
import {parse} from "@babel/parser"
import {createElement} from "react"
import {transformSync} from "rolldown/utils"

async function check$() {
    const extract$ = (path$, className$, names$) => {
        const source$ = fs.readFileSync(path$, "utf8"), ast$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]})
        const class$ = ast$.program.body.find(node$ => node$.declaration?.id?.name === className$).declaration
        const methods$ = class$.body.body.filter(node$ => names$.includes(node$.key?.name))
        assert.equal(methods$.length, names$.length)
        return `class ${className$} {${methods$.map(node$ => source$.slice(node$.start, node$.end)).join("\n")}}`
    }
    const helpers$ = ["src/platform/runtime/ui-intent.ts", "src/platform/ui/contracts/ui-exposure.ts", "src/platform/ui/contracts/ui-interaction.ts", "src/platform/ui/common/scalar-input-interaction.ts", "src/platform/ui/common/tree-interaction.ts", "src/platform/ui/tree/tree-search.ts"]
        .map(path$ => fs.readFileSync(path$, "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "")).join("\n")
    class DOMRect$ {
        constructor(x, y, width, height) { Object.assign(this, {x, y, width, height, left: x, top: y, right: x + width, bottom: y + height}) }
    }
    const context$ = {DOMRect: DOMRect$, exports: {}, Promise, AbortController, window: {innerWidth: 500, innerHeight: 400},
        getComputedStyle: () => ({overflowX: "visible", overflowY: "visible"}), nextUiLayout$: async signal$ => !signal$.aborted,
        setTimeout, clearTimeout, console, invalidateUI() {}}
    const treeSource$ = extract$("src/platform/ui/tree/tree.tsx", "TreeTableState", [
        "onClick$", "onDoubleClick$", "onKeyDown$", "rowEditorAvailable$", "Tbody$", "headerRows$", "rowElement$", "updateViewport$", "viewport$", "page$", "onClickHierarchy$", "toggleHierarchy$", "activateRow$", "inSearchResult$", "openAllParents$",
    ])
    const renderer$ = transformSync("tree.tsx", treeSource$, {jsx: {runtime: "classic", pragma: "createElement"}})
    assert.deepEqual(renderer$.errors, [])
    Object.assign(context$, {createElement, TreeTableRow: () => null, useState: () => [0, () => {}], useEffect() {}, useLayoutEffect() {}})
    const view$ = extract$("src/platform/query/dynamic-view-ui.tsx", "sys_ui_f_dynamic_view", ["window_acquire_$", "window_acquisition_index_$", "window_settle_$", "window_generation_$", "settings_resolution_root_$", "apply_browser_query_settings_$", "window_total_$", "window_start_$", "window_length_$", "window_scroll_$", "window_take_scroll_$", "window_row_id_$", "window_viewport_$", "window_needs_load_$", "cancel_window_timer_$", "drain_window_$", "request_window_$", "refresh_$", "list_empty_$", "active_filter_rows_$", "search_empty_$"])
    context$.metadataResolutionRoot$ = (path$, type$) => { assert.equal(type$, path$.metadata_$); return type$ }
    context$.listSettingLocked$ = mode$ => { assert.equal(mode$, undefined); return false }
    context$.q_filter = {adjust_value$: (value$ = {}) => value$}
    context$.q_order = {adjust_value$: value$ => value$}
    context$.sys_ui_list_options = {defaultFilterId$: "list-options-filter", defaultAppearanceId$: "list-options-appearance"}
    context$.restoreProtectedListFilters$ = (base$, current$) => {
        assert.equal(current$.user_setting_id$, "user-filter")
        assert.ok(base$)
    }
    context$.stopEvent$ = () => {}
    const interaction$ = transformSync("tree-interaction.ts", `${helpers$}\n${renderer$.code}\n${view$}\nexports = {createTreeInteraction$, TreeTableState, TreeSearchRows$, sys_ui_f_dynamic_view}`)
    assert.deepEqual(interaction$.errors, [])
    vm.runInNewContext(interaction$.code, context$)
    const {createTreeInteraction$, TreeTableState, TreeSearchRows$, sys_ui_f_dynamic_view} = context$.exports
    {
        const tree$ = new TreeTableState(), row$ = {}, grid$ = {}
        let opened$ = 0
        Object.assign(tree$, {currentRow$: row$, item$: {read_only$: true, open_current_row_$: () => {opened$++}},
            form$: {parameters$: {}}, data_path$: {get_current_row$: row$ => row$}, hasExpandableChildren$: () => false})
        const enter$ = () => tree$.onKeyDown$({key: "Enter", target: grid$, currentTarget: grid$})
        enter$()
        tree$.onDoubleClick$(row$)
        assert.equal(opened$, 2, "Enter and double-click open a read-only list row for viewing")
        tree$.item$.on_selection$ = event$ => {event$.standard_processing$ = false}
        enter$()
        assert.equal(opened$, 2, "an authored selection veto applies to keyboard activation")
    }
    {
        const child$ = {id: 2, name$: "match", children: []}, group$ = {id: 1, name$: "Group", children: [child$]}
        const tree$ = new TreeTableState()
        Object.assign(tree$, {
            currentRow$: child$, item$: {current_row$: child$}, renderedRows$: new Map(),
            data_path$: {get_current_row$: row$ => row$}, hasExpandableChildren$: row$ => !!row$.children.length,
            containerRef$: {current: {scrollTop: 0}}, rerenderBody$() {}, rerenderTable$() {},
            searchRows$: new TreeSearchRows$([group$], "match", row$ => row$.name$),
        })
        const toggle$ = () => tree$.onClickHierarchy$(group$, {})
        toggle$()
        assert.equal(tree$.inSearchResult$(child$), false)
        assert.equal(tree$.item$.current_row$, child$, "A data tree retains its selection when filtering hides it")
        toggle$()
        tree$.item$.select_parent_on_search_collapse_$ = true
        tree$.item$.on_before_row_change$ = event$ => { event$.cancel$ = true }
        toggle$()
        assert.equal(tree$.inSearchResult$(child$), true, "A selection veto keeps the selected child visible")
        assert.equal(tree$.item$.current_row$, child$)
        delete tree$.item$.on_before_row_change$
        toggle$()
        assert.equal(tree$.item$.current_row$, group$, "Collapsing the navigation branch selects its parent")
        assert.equal(tree$.inSearchResult$(child$), false)
        toggle$()
        assert.equal(tree$.item$.current_row$, group$, "Expanding the branch keeps the group selected")
        tree$.onClick$(group$)
        assert.equal(tree$.inSearchResult$(child$), true, "A repeated click keeps an ordinary data tree expanded")
        tree$.item$.toggle_current_group_on_click_$ = true
        tree$.onClick$(child$)
        tree$.onClick$(child$)
        tree$.onClick$(group$)
        assert.equal(tree$.item$.current_row$, group$)
        assert.equal(tree$.inSearchResult$(child$), true, "The first group click selects without collapsing")
        tree$.onClick$(group$)
        assert.equal(tree$.inSearchResult$(child$), false, "Clicking the selected group collapses it")
        tree$.onClick$(group$)
        assert.equal(tree$.inSearchResult$(child$), true, "Clicking the same group again expands it")
        console.log("PASS filtered navigation group selection, ordinary data tree selection and collapse veto")
    }
    {
        const rows$ = Array.from({length: 100}, (_, id) => ({id}))
        const tree$ = new TreeTableState(), viewport$ = {scrollTop: 0}
        Object.assign(tree$, {
            currentRow$: rows$[0], rowsBefore$: 0, propsUpdated$: true, renderedRows$: new Map(),
            item$: {header$: true}, inline$: {}, column_plan$: {columns$: [{}]}, rerenderBody$() {},
            containerRef$: {current: viewport$}, bodyHeight$: 150, fixed_row_height$: 20,
            data_path$: {get_current_row$: row$ => row$, getById: row$ => rows$[row$.id]},
            inSearchResult$: () => true,
            getNext$: (row$, shift$) => row$ && rows$[row$.id + shift$],
            rowsAfter$: (row$, shift$) => row$ ? (shift$ < 0 ? row$.id : rows$.length - row$.id - 1) : 0,
        })
        function renderAt$(offset$) {
            viewport$.scrollTop = offset$
            const children$ = tree$.Tbody$().props.children
            const above$ = children$.find(el$ => el$.props['data-start'] !== undefined)
            const below$ = children$.at(-1)
            const rendered$ = children$.filter(el$ => el$.props.row$)
            assert.equal(rendered$[0].props.index$, tree$.rowsBefore$ + 2, "Absolute row index includes the header");
            if (above$) assert.equal(above$.props["aria-hidden"], "true");
            assert.equal(below$.props["aria-hidden"], "true");
            const top$ = above$ ? parseFloat(above$.props.style.height) : 0
            const bottom$ = parseFloat(below$.props.style.height)
            assert.equal(top$ + rendered$.length * tree$.fixed_row_height$ + bottom$, rows$.length * tree$.fixed_row_height$,
                `The tree extent must cover each visible row exactly once at scrollTop ${offset$}`)
            return rendered$.map(element$ => element$.props.row$)
        }
        tree$.updateViewport$(0, 7.5, 100)
        assert.ok(tree$.viewport$.atStart$ && !tree$.viewport$.atEnd$)
        assert.equal(tree$.viewport$.last$, 8)
        tree$.page$("down"); assert.equal(viewport$.scrollTop, 140)
        tree$.page$("up"); assert.equal(viewport$.scrollTop, 0)
        tree$.page$("last"); assert.equal(viewport$.scrollTop, 1850)
        tree$.updateViewport$(92.5, 7.5, 100)
        assert.ok(tree$.viewport$.atEnd$ && !tree$.viewport$.atStart$)
        tree$.page$("first"); assert.equal(viewport$.scrollTop, 0)

        const atTop$ = renderAt$(0)
        const atEnd$ = renderAt$(rows$.length * tree$.fixed_row_height$ - tree$.bodyHeight$)
        assert.equal(atEnd$.at(-1), rows$.at(-1))
        assert.ok(atEnd$.length < atTop$.length, "The window is shorter at the end of the tree")
        assert.equal(renderAt$(0)[0], rows$[0])
        renderAt$(800)
        rows$.length = 60
        tree$.propsUpdated$ = true
        renderAt$(600)
        renderAt$(0)
        console.log("PASS ordinary tree scroll extent across a partial last window, return to top and source shrink")

        // A resize can change the space left for the body between render and layout.
        // A stale atEnd$ toggles the pager, which itself takes 28 px from the next layout.
        rows$.length = 1
        tree$.propsUpdated$ = true
        tree$.fixed_row_height$ = 29
        tree$.tableRef$ = {current: {}}
        const effects$ = [], published$ = []
        const originalEffect$ = context$.useLayoutEffect
        context$.useLayoutEffect = effect$ => effects$.push(effect$)
        tree$.publishViewport$ = value$ => published$.push(value$.atEnd$)
        function resize$(renderHeight$, layoutHeight$) {
            tree$.bodyHeight$ = renderHeight$
            tree$.Tbody$()
            tree$.bodyHeight$ = layoutHeight$
            for (const effect$ of effects$.splice(0)) effect$()
        }
        try {
            resize$(53, 25)
            assert.equal(tree$.viewport$.total$, 1)
            assert.equal(tree$.viewport$.atEnd$, false, "The committed layout clips the 29 px row")
            resize$(25, 25)
            resize$(25, 53)
            resize$(53, 53)
            assert.deepEqual(published$, [false, true], "Publish each pager transition only once")
            assert.equal(tree$.currentRow$, rows$[0])
        } finally {
            context$.useLayoutEffect = originalEffect$
        }
        console.log("PASS ordinary tree pager uses the committed height after resize")
    }
    let generation$ = 1, allowed$ = true, expanded$ = false, veto$ = false, clicks$ = 0, release$, acquisition$
    const row$ = {id: 1}, other$ = {id: 2}, retained$ = new Set([row$, other$]), state$ = new TreeTableState()
    Object.assign(state$, {item$: {on_before_row_change$: event$ => { event$.cancel$ = veto$ }}, data_path$: {get_current_row$: row$ => row$},
        form$: {parameters$: {}}, column_plan$: {automatic$: true},
        renderedRows$: new Map(), rerenderBody$() {}, containerRef$: {current: {scrollTop: 0}}, fixed_row_height$: 24,
        on_user_click$: () => { clicks$++ }})
    const geometry$ = {left: 0, top: 10, right: 200, bottom: 34, width: 200, height: 24}
    const element$ = {isConnected: true, parentElement: null, getClientRects: () => [geometry$], getBoundingClientRect: () => geometry$}
    const disclosure$ = {...element$, click() { expanded$ = !expanded$ }}
    const source$ = {allowed_$: () => allowed$, generation_$: () => generation$, contains_$: row$ => retained$.has(row$),
        edit_$: (row$, column$, current$) => state$.onDoubleClick$(row$, current$),
        enter_$: async () => true, activate_$: (row$, current$) => state$.onClick$(row$, current$), expanded_$: () => expanded$, expandable_$: () => true,
        settle_$: async signal$ => !signal$.aborted, reveal_$: async () => true,
        acquire_$: () => acquisition$ ?? Promise.resolve(row$)}
    const registration$ = createTreeInteraction$(source$), unregister$ = registration$.register_$(row$, element$, () => disclosure$)
    assert.equal(registration$.controller$.contains_row_$(other$), true, "An offscreen result belongs to the view before it is mounted")
    assert.equal(registration$.controller$.contains_row_$({id: 3}), false)
    registration$.register_$(other$, {...element$}, () => null)
    const target$ = registration$.controller$.get_row_$(row$), signal$ = new AbortController().signal
    assert.equal(await target$.activate_$(signal$), true); assert.equal(state$.item$.current_row$, row$); assert.equal(clicks$, 1)
    const otherTarget$ = registration$.controller$.get_row_$(other$)
    veto$ = true; assert.equal(await otherTarget$.activate_$(signal$), false); assert.equal(state$.item$.current_row$, row$)
    veto$ = false
    const callbackAborter$ = new AbortController()
    state$.on_user_click$ = () => { callbackAborter$.abort() }
    assert.equal(await otherTarget$.activate_$(callbackAborter$.signal), false)
    assert.equal(state$.item$.current_row$, row$, "User-click cancellation must stop the remaining standard row activation")
    state$.on_user_click$ = () => { clicks$++ }
    veto$ = false; assert.equal(await target$.get_disclosure_$().activate_$(signal$), true); assert.equal(expanded$, true)
    generation$++; assert.equal(target$.accessible$, false); assert.equal(await target$.activate_$(signal$), false)
    const latest$ = registration$.controller$.get_row_$(row$)
    allowed$ = false; assert.equal(await latest$.activate_$(signal$), false); allowed$ = true
    source$.enter_$ = () => new Promise(resolve$ => { release$ = resolve$ })
    const stale$ = latest$.activate_$(signal$); unregister$(); release$(true)
    assert.equal(await stale$, false); assert.equal(clicks$, 2)
    source$.enter_$ = async () => true
    let edits$ = 0
    state$.item$.edit_row_$ = () => { edits$++ }
    state$.item$.get_auto_commands_$ = () => ({edit_row$: {action$: () => { edits$++ }}})
    const column$ = {}, cellElement$ = {...element$, getBoundingClientRect: () => ({...geometry$, right: 80, width: 80})}
    const uncell$ = registration$.register_cell_$(row$, column$, cellElement$)
    const cell$ = registration$.controller$.get_cell_$(row$, column$)
    registration$.register_$(row$, element$, () => disclosure$)
    element$.getBoundingClientRect = () => ({...geometry$, right: 900, width: 900})
    const clippedRow$ = registration$.controller$.get_row_$(row$)
    assert.equal(clippedRow$?.accessible$, true, "Partially visible row remains accessible through its clipped rectangle")
    assert.equal(clippedRow$?.rect$.right, 500, "Row hit rectangle stops at the viewport boundary")
    element$.getBoundingClientRect = () => ({...geometry$, left: 600, right: 900, width: 300})
    assert.equal(registration$.controller$.get_row_$(row$)?.accessible$, false, "Fully clipped row is inaccessible")
    assert.equal(cell$.accessible$, true, "Exact visible registered cell is accessible")
    state$.item$.on_selection$ = event$ => { event$.standard_processing$ = false }
    assert.equal(await cell$.edit_$(signal$), false); assert.equal(edits$, 0)
    state$.item$.on_selection$ = undefined
    assert.equal(await cell$.edit_$(signal$), true); assert.equal(edits$, 1)
    allowed$ = false; assert.equal(await cell$.edit_$(signal$), false); allowed$ = true
    source$.enter_$ = () => new Promise(resolve$ => { release$ = resolve$ })
    const pendingCell$ = cell$.edit_$(signal$); uncell$(); registration$.register_cell_$(row$, column$, cellElement$); release$(true)
    assert.equal(await pendingCell$, false); assert.equal(edits$, 1, "Replaced occurrence must not open an editor")
    source$.enter_$ = async () => true
    const cancelledCell$ = new AbortController(); cancelledCell$.abort()
    assert.equal(await registration$.controller$.get_cell_$(row$, column$).edit_$(cancelledCell$.signal), false)
    const viewInstance$ = new sys_ui_f_dynamic_view()
    const scrolling$ = new sys_ui_f_dynamic_view()
    scrolling$.window_total_value_$ = 11
    scrolling$.window_view_size_$ = 5.75
    scrolling$.window_scroll_target_$ = 8
    assert.equal(scrolling$.window_scroll_$, 5.25, "Centering an appended last row clamps to the exact fractional viewport boundary")
    assert.equal(scrolling$.window_take_scroll_$(), 5.25)
    assert.equal(scrolling$.window_scroll_$, undefined, "Consuming a scroll target retains the absent-target meaning")
    scrolling$.window_total_value_$ = 3; scrolling$.window_scroll_target_$ = 2
    assert.equal(scrolling$.window_scroll_$, 0, "A result shorter than the viewport cannot scroll past the list")
    scrolling$.window_total_value_$ = 0
    assert.equal(scrolling$.window_scroll_$, 0)
    scrolling$.window_total_value_$ = undefined; scrolling$.window_scroll_target_$ = -5
    assert.equal(scrolling$.window_scroll_$, 0)
    const scrollSource$ = fs.readFileSync("src/platform/ui/tree/window-scroll-geometry.ts", "utf8").replace(/^export /gm, "")
    vm.runInNewContext(stripTypeScriptTypes(`${scrollSource$}\nexports = WindowScrollGeometry$`), context$)
    const Geometry$ = context$.exports, scrollGeometry$ = new Geometry$()
    scrollGeometry$.configure$(264, 138, 1000)
    scrollGeometry$.applied$(240, 126)
    assert.equal(scrollGeometry$.read$(126), 126, "Browser-clamped end scroll must not retain an out-of-range logical position")
    scrollGeometry$.configure$(72, 138, 1000); scrollGeometry$.applied$(48, 0)
    assert.equal(scrollGeometry$.read$(0), 0)
    // Use the actual viewport, drain and acquisition methods with controlled transport.
    // A callback from the previous physical viewport arrives while the read is pending.
    for (const hierarchical$ of [false, true]) {
        const restored$ = new sys_ui_f_dynamic_view(), loaded$ = new Map()
        let releaseRead$, readCount$ = 0, loadedTop$
        const readGate$ = new Promise(resolve$ => { releaseRead$ = resolve$ })
        Object.assign(restored$, {form$: {lifetime_signal_$: new AbortController().signal}, search_load_revision_$: 1, window_total_value_$: 1000000,
            window_view_top_$: 54, window_screen_$: 30, window_rows_$: Array.from({length: 120}, (_, index$) => index$ + 55),
            window_start_value_$: 54, load_state_$: "ready", acquisition_visible_$: () => true,
            update_$() {}, update_search_additions_$() {},
            async request_window_$() {
                readCount$++
                await readGate$
                loadedTop$ = Math.floor(restored$.window_scroll_$ ?? restored$.window_view_top_$)
                const rows$ = Array.from({length: 120}, (_, index$) => index$ + loadedTop$ + 1)
                restored$.window_start_value_$ = loadedTop$; restored$.window_rows_$ = rows$
                loaded$.clear(); rows$.forEach((id$, offset$) => loaded$.set(loadedTop$ + offset$, id$))
            }})
        if (hierarchical$) {
            for (let index$ = 54; index$ < 174; index$++) loaded$.set(index$, index$ + 1)
            restored$.branch_tree_$ = {visible_total_$: 125008, row_id_at_$: index$ => loaded$.get(index$),
                missing_window_$: (top$, screen$) => !loaded$.has(Math.floor(top$)) || !loaded$.has(Math.ceil(top$) + screen$ - 1)}
        }
        const firstGroup$ = {id: 1}, groupElement$ = {...element$, getBoundingClientRect: () => geometry$}
        const groupRegistration$ = createTreeInteraction$({allowed_$: () => true, generation_$: () => restored$.window_generation_$,
            contains_$: candidate$ => candidate$ === firstGroup$ && restored$.window_row_id_$(0) === 1,
            async acquire_$(index$, signal$) {
                const id$ = await restored$.window_acquire_$(index$, signal$)
                return id$ === 1 ? firstGroup$ : undefined
            }, reveal_$: async () => true, expandable_$: () => true, expanded_$: () => false})
        groupRegistration$.register_$(firstGroup$, groupElement$, () => groupElement$)
        const first$ = groupRegistration$.controller$.reveal_index_$(0, signal$)
        assert.equal(restored$.window_scroll_$, 0, "Acquisition exposes its exact index before physical scrolling")
        restored$.window_viewport_$(54, 29.5)
        assert.equal(restored$.window_view_top_$, 0, "A previously captured physical viewport cannot replace the requested index")
        assert.equal(restored$.window_take_scroll_$(), 0)
        assert.equal(restored$.window_scroll_$, 0, "Renderer consumption cannot release a pending acquisition")
        restored$.window_viewport_$(54, 29.5)
        releaseRead$()
        const revealed$ = await first$
        assert.equal(loadedTop$, 0); assert.equal(readCount$, 1, "The first group is acquired without a retry or an extra old-viewport read")
        assert.equal(revealed$?.row$, firstGroup$); assert.ok(revealed$?.get_disclosure_$(), "The exact registered first group remains available")
        assert.equal(restored$.window_scroll_$, undefined, "Completed acquisition releases the temporary target")
        assert.equal(restored$.current_row$, undefined, "Acquisition never changes selection")
        groupRegistration$.dispose_$()
        restored$.cancel_window_timer_$()
    }
    const grouped$ = new sys_ui_f_dynamic_view()
    const branch$ = {mode$: 2, levels$: [[1]]}
    Object.assign(grouped$, {acquisition_allowed_$: () => true, current_key_$: () => "old-leaf",
        load_$: async (key$, seek$) => seek$?.key$ ?? key$, branch_execution_$: () => branch$, window_view_top_$: 54,
        branch_structure_signature_$: JSON.stringify([branch$, 0]), last_detail_key_$: "old-leaf"})
    assert.equal(await grouped$.refresh_$(), "old-leaf", "Ordinary lists preserve the selected item")
    grouped$.start_grouping_at_root_$ = true
    assert.equal(await grouped$.refresh_$(), undefined, "Grouping a flat list does not expand an old item even on the second switch")
    assert.equal(grouped$.last_detail_key_$, undefined)
    assert.equal(grouped$.window_scroll_target_$, 0)
    assert.equal(await grouped$.refresh_$({kind$: "seek", key$: "explicit"}), "explicit", "Explicit seeks remain on the ordinary load path")
    grouped$.branch_tree_$ = {}
    grouped$.qualifying_query_signature_$ = () => "changed"
    assert.equal(await grouped$.refresh_$(), "old-leaf", "Changing a filter keeps the key for an existing grouping")
    const empty$ = new sys_ui_f_dynamic_view()
    Object.assign(empty$, {load_state_$: "loading", source_$: {}, has_active_search_$: () => false})
    assert.equal(empty$.list_empty_$, false)
    empty$.load_state_$ = "ready"
    assert.equal(empty$.list_empty_$, true)
    assert.equal(empty$.search_empty_$, false)
    {
        const store$ = context$.STORE_PATH = Symbol()
        const locked$ = context$.listSettingLocked$
        context$.listSettingLocked$ = mode$ => mode$ === "locked"
        const leaf$ = {use$: true}
        const group$ = {use$: false}
        const branch$ = {[store$]: {filter_item_group$: group$}, children: [
            {[store$]: {filter_item$: leaf$}},
        ]}
        const filter$ = {items$: [{[store$]: {filter_item_group$: {use$: true}}, children: [branch$]}]}
        empty$.data_path$ = {settings$: {firstRow: {filter$}}}
        assert.equal(empty$.search_empty_$, false, "A disabled ancestor hides its conditions")
        group$.use$ = true
        assert.equal(empty$.search_empty_$, true, "An active nested condition filters the list")
        group$.view_mode$ = "locked"
        assert.equal(empty$.search_empty_$, false, "A locked ancestor hides its conditions")
        group$.view_mode$ = undefined
        leaf$.view_mode$ = "locked"
        assert.equal(empty$.search_empty_$, false, "A locked leaf is not a user filter")
        leaf$.view_mode$ = undefined
        filter$.view_mode$ = "locked"
        assert.equal(empty$.search_empty_$, false, "A locked root hides the entire filter")
        filter$.view_mode$ = undefined
        branch$.children = []
        assert.equal(empty$.search_empty_$, false, "An empty group does not filter the list")
        context$.listSettingLocked$ = locked$
    }
    empty$.has_active_search_$ = () => true
    assert.equal(empty$.search_empty_$, true)
    empty$.source_$.firstRow = {}
    assert.equal(empty$.list_empty_$, false)
    assert.equal(empty$.search_empty_$, false)
    const fixedFilter$ = {items$: [{direction$: "receipt"}]}, fixedOrder$ = {items$: [{date$: "ascending"}]}
    const settings$ = {filter$: fixedFilter$, order$: fixedOrder$}
    viewInstance$.data_path$ = {metadata_$: {}, settings$: {firstRow: settings$}}
    assert.equal(viewInstance$.apply_browser_query_settings_$({}), true)
    assert.equal(settings$.filter$, fixedFilter$, "Missing browser override must preserve configuration-owned filter")
    assert.equal(settings$.order$, fixedOrder$, "Missing browser override must preserve configuration-owned order")
    assert.equal(viewInstance$.apply_browser_query_settings_$({filter$: {user_setting_id$: "foreign", payload$: {}}}), false)
    assert.equal(settings$.filter$, fixedFilter$, "Browser cannot replace a filter without an editable node identity")
    settings$.filter$ = {user_setting_id$: "user-filter"}; settings$.order$ = {user_setting_id$: "user-order"}
    assert.equal(viewInstance$.apply_browser_query_settings_$({}), true)
    assert.equal(Object.keys(settings$.filter$).length, 0, "Removing an editable override still clears that filter")
    assert.equal(Object.keys(settings$.order$).length, 0, "Removing an editable override still clears that order")
    let read$, rowId$ = 170
    Object.assign(viewInstance$, {search_load_revision_$: 2, window_total_value_$: 400,
        acquisition_visible_$: () => true, window_viewport_$() {},
        drain_window_$: () => new Promise(resolve$ => { read$ = resolve$ }), window_row_id_$: () => rowId$})
    const aborter$ = new AbortController(), loading$ = viewInstance$.window_acquire_$(170, aborter$.signal)
    await Promise.resolve()
    aborter$.abort(); assert.equal(viewInstance$.window_scroll_$, undefined)
    assert.equal(await loading$, undefined); assert.equal(viewInstance$.window_acquisition_$, undefined); read$()
    const changed$ = viewInstance$.window_acquire_$(170, signal$)
    await Promise.resolve()
    viewInstance$.search_load_revision_$++; read$(); assert.equal(await changed$, undefined)
    const normal$ = viewInstance$.window_acquire_$(170, signal$); await Promise.resolve(); read$(); assert.equal(await normal$, rowId$)
    assert.equal(viewInstance$.window_acquisition_$, undefined)
    for (const revision$ of ["window_navigation_revision_$", "branch_expansion_revision_$"]) {
        const invalidated$ = viewInstance$.window_acquire_$(170, signal$); await Promise.resolve()
        viewInstance$[revision$] = (viewInstance$[revision$] ?? 0) + 1
        assert.equal(viewInstance$.window_scroll_$, undefined, `${revision$} immediately releases the target`)
        read$(); assert.equal(await invalidated$, undefined)
    }
    const hidden$ = viewInstance$.window_acquire_$(170, signal$); await Promise.resolve()
    viewInstance$.acquisition_visible_$ = () => false
    assert.equal(viewInstance$.window_scroll_$, undefined); read$(); assert.equal(await hidden$, undefined)
    viewInstance$.acquisition_visible_$ = () => true
    let releaseOlder$, releaseNewer$
    viewInstance$.drain_window_$ = () => new Promise(resolve$ => { releaseOlder$ = resolve$ })
    const older$ = viewInstance$.window_acquire_$(170, signal$); await Promise.resolve()
    viewInstance$.drain_window_$ = () => new Promise(resolve$ => { releaseNewer$ = resolve$ })
    const newer$ = viewInstance$.window_acquire_$(171, signal$); await Promise.resolve()
    releaseOlder$(); assert.equal(await older$, undefined)
    assert.equal(viewInstance$.window_scroll_$, 171, "An older acquisition cannot clear the newer target")
    rowId$ = 171; releaseNewer$(); assert.equal(await newer$, 171); assert.equal(viewInstance$.window_scroll_$, undefined)
    const failedRead$ = new Error("Acquisition transport failed")
    viewInstance$.drain_window_$ = () => Promise.reject(failedRead$)
    await assert.rejects(viewInstance$.window_acquire_$(170, signal$), error$ => error$ === failedRead$)
    assert.equal(viewInstance$.window_acquisition_$, undefined, "Transport errors release the target and propagate unchanged")
    let releaseBranch$, branchDrain$ = false
    viewInstance$.branch_disclosure_promise_$ = new Promise(resolve$ => { releaseBranch$ = resolve$ })
    viewInstance$.drain_window_$ = () => { branchDrain$ = true; return Promise.resolve() }
    const branchReady$ = viewInstance$.window_settle_$(signal$)
    await Promise.resolve(); assert.equal(branchDrain$, false, "Collapse authority/window work must settle before readiness")
    releaseBranch$(); assert.equal(await branchReady$, true); assert.equal(branchDrain$, true)
    viewInstance$.branch_disclosure_promise_$ = undefined
    viewInstance$.drain_window_$ = () => new Promise(resolve$ => { read$ = resolve$ })
    const disposed$ = viewInstance$.window_acquire_$(170, signal$); await Promise.resolve(); viewInstance$.window_disposed_$ = true; read$()
    assert.equal(await disposed$, undefined); assert.equal(viewInstance$.current_row$, undefined, "Acquisition never assigns selection")
    acquisition$ = new Promise(resolve$ => { release$ = resolve$ })
    const pending$ = registration$.controller$.reveal_index_$(170, signal$)
    registration$.dispose_$(); release$(other$); assert.equal(await pending$, undefined)
    assert.equal(registration$.controller$.contains_row_$(row$), false)
    // Capture the real request at its transport boundary. A two-row search expands
    // into a million-row result without a second request for missing upper rows.
    let capturedWindow$, windowReads$ = 0
    const captureBoundary$ = new Error("Window request captured")
    context$.md_metadata = class {}
    context$.metadataTypeRoot$ = () => class {}
    context$.configurationRequestContext$ = () => ({})
    context$.q_window_mode = {around$: "around", position$: "position"}
    context$.q_window_request = {fields_$: {position$: {code$: "3"}},
        adjust_value$: value$ => ({...value$, toJSON: () => value$})}
    context$.q_dynamic_view_api_req = {fields_$: {window$: {code$: "6"}}}
    context$.fetchPost = async (_url$, request$) => {windowReads$++; capturedWindow$ = request$["6"]; throw captureBoundary$}
    const rebase$ = new sys_ui_f_dynamic_view(), anchorRow$ = {id: 1}
    Object.assign(rebase$, {data_path$: {}, form$: {form_class_$: class {}}, source_$: {getById: () => anchorRow$},
        acquisition_allowed_$: () => true, effective_fields_for_request_$: () => [], request_payload_$: {},
        window_rows_$: [1,2], window_start_value_$: 0, window_screen_$: 20, window_view_top_$: 0,
        window_total_value_$: 2, row_keys_map_$: new Map([[anchorRow$, "prepared-order"]])})
    for (const intent$ of [{kind$: "refresh"}, {kind$: "seek", key$: "prepared-order"}, {kind$: "seek", ref$: "prepared-order"}]) {
        windowReads$ = 0
        await assert.rejects(rebase$.request_window_$(intent$, 0), error$ => error$ === captureBoundary$)
        assert.equal(windowReads$, 1)
        assert.equal(capturedWindow$.mode$, "around"); assert.equal(capturedWindow$.before$, 60); assert.equal(capturedWindow$.size$, 140)
        assert.equal(capturedWindow$.anchor$, "prepared-order")
        assert.equal(capturedWindow$["3"], 0, "Around retains explicit zero fallback at the wire boundary")
    }
    rebase$.window_rows_$ = []
    await assert.rejects(rebase$.request_window_$({kind$: "refresh"}, 0), error$ => error$ === captureBoundary$)
    assert.equal(capturedWindow$.mode$, "position"); assert.equal(capturedWindow$.position$, 0); assert.equal(capturedWindow$.size$, 80)
    console.log("PASS actual View request: refreshed/opening anchors bundle both sides with explicit zero fallback; unanchored First remains bounded")
    console.log("PASS restored physical viewport: million-row flat and 125,008-row grouped View acquire the registered first row in one read")
    console.log("PASS actual row user-click/veto, owned disclosure, generation, stale/disposed targets, View acquisition cancellation/context/supersession/error cleanup and no selection")
}
await check$()
