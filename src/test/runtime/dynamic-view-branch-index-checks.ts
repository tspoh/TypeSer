import {DynamicViewBranchIndex$, dynamicViewDetailIdentity$, dynamicViewGroupScopeIdentity$,
    dynamicViewSourceScopeIdentity$, type DynamicViewBranchNode$} from "src/platform/query/dynamic-view-branch-index"
import {DynamicViewBranchTree$} from "src/platform/query/dynamic-view-branch-tree"
import {decodeDynamicViewBranchWindow$} from "src/platform/query/dynamic-view-branch-wire"
import {Tree} from "src/platform/metadata/impl-tree"

/** Pure branch geometry checks; no database or browser state is changed. */
export function checkDynamicViewBranchIndex$(): string[] {
    const passed$: string[] = []
    const assert$ = (condition$: unknown, label$: string) => {
        if (!condition$) throw new Error(`Branch index failed: ${label$}; passed: ${passed$.join("; ")}`)
        passed$.push(label$)
    }
    const node$ = (identity$: string, children_scope$?: string): DynamicViewBranchNode$<string> => ({
        identity$, payload$: identity$, has_children$: !!children_scope$, children_scope$,
    })
    assert$(dynamicViewDetailIdentity$(0) !== dynamicViewDetailIdentity$("0") &&
        dynamicViewDetailIdentity$(false) !== dynamicViewDetailIdentity$(0) &&
        dynamicViewSourceScopeIdentity$(null) !== dynamicViewSourceScopeIdentity$("parent-ref"),
        "Detail and source-root identity keep typed zero, false and real parent distinct")
    assert$(dynamicViewGroupScopeIdentity$([{field_path$: [1], type_id$: "string", value$: "A"},
        {field_path$: [2], type_id$: "string", value$: "X"}]) !==
        dynamicViewGroupScopeIdentity$([{field_path$: [1], type_id$: "string", value$: "B"},
            {field_path$: [2], type_id$: "string", value$: "X"}]) &&
        dynamicViewGroupScopeIdentity$([{field_path$: [1], type_id$: "string", value$: null}]) !==
        dynamicViewGroupScopeIdentity$([{field_path$: [1], type_id$: "string", value$: ""}]),
        "Full typed group path separates repeated child captions and null from empty")
    const index$ = new DynamicViewBranchIndex$<string>(8)
    const generation$ = index$.generation$
    assert$(index$.replace_window_$({snapshot$: "response-1", scope$: "root", before$: 0, after$: 1,
        rows$: [node$("detail:root-a", "children-a"), node$("detail:root-b")]}, generation$) &&
        index$.scope_total_$("root") === 3, "Root retains its own exact scope total")
    index$.set_expanded_$("detail:root-a", true)
    index$.replace_window_$({snapshot$: "response-2", scope$: "children-a", before$: 1, after$: 1,
        rows$: [node$("detail:child-1"), node$("detail:child-2"), node$("detail:child-3")]}, generation$)
    const visible$ = index$.visible_segments_$("root")
    assert$(visible$.reduce((count$, segment$) => count$ + segment$.length$, 0) === 8 &&
        index$.scope_total_$("children-a") === 5, "Expanded child count contributes to visible preorder only")
    assert$(index$.visible_position_$("root", 1)?.node$ === undefined &&
        index$.visible_position_$("root", 1)?.scope_position$ === 0 &&
        index$.visible_position_$("root", 3)?.node$?.identity$ === "detail:child-2",
        "Unloaded interval is addressable but never a selectable node")
    assert$(index$.visible_position_$("root", 8) === undefined,
        "Visible position stops at the complete expanded length")
    assert$(index$.visible_total_$("root") === 8 &&
        index$.visible_identity_position_$("root", "detail:child-2") === 3 &&
        index$.visible_identity_position_$("root", "not-loaded") === undefined,
        "Visible total and selected-node position use expanded preorder, not one branch total")
    const childGap$ = index$.missing_window_$("root", 1, 3, 4)
    const rootGap$ = index$.missing_window_$("root", 6, 2, 4)
    assert$(childGap$?.scope$ === "children-a" && childGap$.position$ === 0 && childGap$.size$ === 4 &&
        rootGap$?.scope$ === "root" && rootGap$.position$ === 0 && rootGap$.size$ === 3,
        "Viewport gaps re-read their visible sibling scope in one bounded snapshot")
    assert$(index$.missing_window_$("root", 2, 1, 4) === undefined,
        "A loaded viewport does not re-fetch an adjacent independent-snapshot gap")
    const crossing$ = new DynamicViewBranchIndex$<string>(12)
    crossing$.replace_window_$({snapshot$: "page-0", scope$: "long", before$: 0, after$: 22,
        rows$: Array.from({length: 8}, (_, position$) => node$(`item-${position$}`))}, crossing$.generation$)
    let crossingStable$ = true
    for (const top$ of [4, 8, 12, 16]) {
        const request$ = crossing$.missing_window_$("long", top$, 4, 12)
        if (!request$) continue
        crossing$.replace_window_$({snapshot$: `page-${top$}`, scope$: "long",
            before$: request$.position$, after$: 30 - request$.position$ - request$.size$,
            rows$: Array.from({length: request$.size$}, (_, offset$) =>
                node$(`item-${request$.position$ + offset$}`))}, crossing$.generation$)
        if (crossing$.missing_window_$("long", top$, 4, 12)) crossingStable$ = false
    }
    assert$(crossingStable$, "Four Page Down viewport crossings do not alternate independent snapshots")
    const sought$ = crossing$.missing_window_$("long", 8, 4, 12, 11)
    assert$(sought$ === undefined || sought$.position$ <= 11 && sought$.position$ + sought$.size$ > 11,
        "Keyboard seek prioritizes its target within a full visible-scope window")
    index$.replace_window_$({snapshot$: "response-3", scope$: "children-b", before$: 0, after$: 0,
        rows$: [node$("detail:child-2")]}, generation$)
    assert$(index$.scope_cached_count_$("children-a") === 2 &&
        index$.scope_cached_count_$("children-b") === 1,
        "A newer placement displaces a duplicate without clearing sibling scopes")
    const priorCount$ = index$.payload_count$
    let rejected$ = false
    try {
        index$.replace_window_$({snapshot$: "response-4", scope$: "children-b", before$: 0, after$: 0,
            rows$: [node$("duplicate"), node$("duplicate")]}, generation$)
    } catch { rejected$ = true }
    assert$(rejected$ && index$.payload_count$ === priorCount$ && index$.scope_total_$("children-b") === 1,
        "Invalid response is rejected before branch commit")
    index$.invalidate_$()
    assert$(!index$.replace_window_$({snapshot$: "response-5", scope$: "root", before$: 0, after$: 0, rows$: [node$("stale")]}, generation$) &&
        index$.scope_total_$("root") === undefined, "Stale generation cannot commit")

    const bounded$ = new DynamicViewBranchIndex$<string>(3)
    bounded$.replace_window_$({snapshot$: "response-1", scope$: "root", before$: 0, after$: 0, rows$: [node$("root-1"), node$("root-2")]}, bounded$.generation$)
    bounded$.replace_window_$({snapshot$: "response-2", scope$: "other", before$: 0, after$: 0, rows$: [node$("other-1"), node$("other-2")]}, bounded$.generation$)
    assert$(bounded$.payload_count$ === 3 && bounded$.scope_total_$("root") === 2 &&
        bounded$.scope_cached_count_$("root") === 1, "Payload eviction retains compact scope bounds")
    assert$(!bounded$.scope_complete_$("root") && bounded$.scope_complete_$("other") &&
        !bounded$.scope_complete_$("unseen"),
        "Only a fully retained scope can skip a repeat expansion request")
    const paged$ = new DynamicViewBranchIndex$<string>(6)
    paged$.replace_window_$({snapshot$: "response-1", scope$: "long", before$: 0, after$: 4,
        rows$: [node$("page-0"), node$("page-1")]}, paged$.generation$)
    paged$.replace_window_$({snapshot$: "response-1", scope$: "long", before$: 4, after$: 0,
        rows$: [node$("page-4"), node$("page-5")]}, paged$.generation$)
    assert$(paged$.scope_cached_count_$("long") === 4 &&
        paged$.visible_position_$("long", 0)?.node$?.identity$ === "page-0" &&
        paged$.visible_position_$("long", 4)?.node$?.identity$ === "page-4",
        "Disjoint windows in one unchanged branch remain cached")
    paged$.replace_window_$({snapshot$: "response-1", scope$: "long", before$: 1, after$: 3,
        rows$: [node$("page-1-new"), node$("page-2")]}, paged$.generation$)
    assert$(paged$.scope_cached_count_$("long") === 5 &&
        paged$.visible_position_$("long", 1)?.node$?.identity$ === "page-1-new" &&
        paged$.visible_position_$("long", 4)?.node$?.identity$ === "page-4",
        "Overlapping window replaces only its positions")
    paged$.replace_window_$({snapshot$: "response-1", scope$: "long", before$: 2, after$: 0,
        rows$: [node$("short-2")]}, paged$.generation$)
    assert$(paged$.scope_total_$("long") === 3 && paged$.scope_cached_count_$("long") === 1,
        "Changed branch total invalidates old positions")
    paged$.replace_window_$({snapshot$: "response-2", scope$: "long", before$: 0, after$: 2,
        rows$: [node$("new-snapshot-0")]}, paged$.generation$)
    assert$(paged$.scope_total_$("long") === 3 && paged$.scope_cached_count_$("long") === 1 &&
        paged$.visible_position_$("long", 2)?.node$ === undefined,
        "Equal totals from different statement snapshots do not merge")
    const longBranch$ = new DynamicViewBranchIndex$<string>(3)
    longBranch$.replace_window_$({snapshot$: "response-1", scope$: "long", before$: 0, after$: 3,
        rows$: [node$("first-0"), node$("first-1")]}, longBranch$.generation$)
    longBranch$.replace_window_$({snapshot$: "response-1", scope$: "long", before$: 3, after$: 0,
        rows$: [node$("last-3"), node$("last-4")]}, longBranch$.generation$)
    assert$(longBranch$.payload_count$ === 3 && longBranch$.scope_total_$("long") === 5 &&
        longBranch$.visible_position_$("long", 4)?.node$?.identity$ === "last-4",
        "A long single branch evicts old payload under the shared budget")
    const sourceContext$ = {mode$: 1 as const, scope$: null, levels$: [], projection_count$: 1,
        max_rows$: 2, snapshot$: "one-statement", validate_detail_key_$: (key$: unknown) => {
            if (typeof key$ !== "string") throw new Error("Expected source reference")
        }}
    const sourceResponse$: Record<string, unknown> = {"1": [], "2": [], "3": {"1": 0, "2": 0},
        "4": {"1": 1, "2": null, "3": [[1, "source-parent", true, ["Parent"]]]}}
    const decodedSource$ = decodeDynamicViewBranchWindow$(sourceResponse$, sourceContext$)
    const decodedIndex$ = new DynamicViewBranchIndex$<typeof decodedSource$.rows$[number]["payload$"]>(2)
    assert$(decodedSource$.scope$ === dynamicViewSourceScopeIdentity$(null) &&
        decodedSource$.rows$[0].children_scope$ === dynamicViewSourceScopeIdentity$("source-parent") &&
        decodedIndex$.replace_window_$(decodedSource$, decodedIndex$.generation$),
        "Decoded source response commits only its validated real-parent scope")
    let badScopeRejected$ = false
    try {
        decodeDynamicViewBranchWindow$({"1": [], "2": [], "3": {"1": 0, "2": 0},
            "4": {"1": 1, "2": "forged-parent", "3": [[1, "source-parent", true, ["Parent"]]]}}, sourceContext$)
    } catch { badScopeRejected$ = true }
    assert$(badScopeRejected$ && decodedIndex$.scope_cached_count_$(decodedSource$.scope$) === 1,
        "A mismatched response scope is rejected before cache mutation")
    const groupContext$ = {mode$: 2 as const, scope$: [], levels$: [[1], [2]], projection_count$: 1,
        max_rows$: 2, snapshot$: "group-statement", validate_detail_key_$: (_key$: unknown) => {}}
    const decodedGroup$ = decodeDynamicViewBranchWindow$({"1": [], "2": [], "3": {"1": 0, "2": 0},
        "4": {"1": 2, "2": [], "3": [[2, [[[1], "text", "FAMILY 1"]], true, [null], "Family 1"]]}}, groupContext$)
    assert$(decodedGroup$.rows$[0].children_scope$ ===
        dynamicViewGroupScopeIdentity$([{field_path$: [1], type_id$: "text", value$: "FAMILY 1"}]),
        "Decoded group header uses the full typed path, not its caption")
    const preciseGroup$ = decodeDynamicViewBranchWindow$({"1": [], "2": [], "3": {"1": 0, "2": 0},
        "4": {"1": 2, "2": [], "3": [
            [2, [[[1], "number", "9007199254740992"]], true, [null], "First"],
            [2, [[[1], "number", "9007199254740993"]], true, [null], "Second"],
        ]}}, groupContext$)
    assert$(preciseGroup$.rows$[0].identity$ !== preciseGroup$.rows$[1].identity$ &&
        (preciseGroup$.rows$[1].payload$.key$ as readonly (readonly unknown[])[])[0][2] === "9007199254740993",
        "Numeric group wire strings keep distinct exact identities and prefixes")
    let badPathRejected$ = false
    try {
        decodeDynamicViewBranchWindow$({"1": [], "2": [], "3": {"1": 0, "2": 0},
            "4": {"1": 2, "2": [], "3": [[2, [[[2], "text", "FAMILY 1"]], true, [null], "Family 1"]]}}, groupContext$)
    } catch { badPathRejected$ = true }
    assert$(badPathRejected$, "A group header on the wrong active level is rejected")
    const materialized$ = new DynamicViewBranchTree$(new Tree<{label$: string}>(), "tree-root", 4,
        (label$: string) => ({label$}), (row$, label$) => row$.set("label$", label$))
    materialized$.replace_window_$({snapshot$: "tree-root-response", scope$: "tree-root", before$: 0, after$: 0,
        rows$: [node$("tree-parent", "tree-children"), node$("tree-sibling")]}, materialized$.generation$)
    const parentId$ = materialized$.row_id_at_$(0)
    assert$(parentId$ !== undefined && materialized$.visible_total_$ === 2 &&
        materialized$.node_for_row_$(parentId$)?.has_children$ === true,
        "Materialized branch root retains server has-children before loading children")
    const childScope$ = materialized$.set_expanded_$(parentId$!, true)
    materialized$.replace_window_$({snapshot$: "tree-child-response", scope$: childScope$!, before$: 0, after$: 0,
        rows$: [node$("tree-child-1"), node$("tree-child-2")]}, materialized$.generation$)
    const childId$ = materialized$.row_id_at_$(1)
    assert$(materialized$.visible_total_$ === 4 && childId$ !== undefined &&
        materialized$.source$.getById(childId$)?.parentRow?.id === parentId$ &&
        materialized$.row_index_$(childId$) === 1,
        "A loaded child branch materializes under its parent at the visible index")
    materialized$.set_expanded_$(parentId$!, false)
    assert$(materialized$.visible_total_$ === 2 && materialized$.row_id_at_$(1) !== childId$ &&
        materialized$.source$.getById(childId$!) === undefined,
        "Collapse removes hidden Tree rows without losing cached child scope")
    materialized$.set_expanded_$(parentId$!, true)
    assert$(materialized$.visible_total_$ === 4 && materialized$.row_id_at_$(1) !== undefined &&
        materialized$.index$.scope_complete_$("tree-children"),
        "Re-expansion materializes a fully cached child branch without a new server read")
    const evictedTree$ = new DynamicViewBranchTree$(new Tree<{label$: string}>(), "eviction-root", 3,
        (label$: string) => ({label$}), (row$, label$) => row$.set("label$", label$))
    evictedTree$.replace_window_$({snapshot$: "root-before-eviction", scope$: "eviction-root", before$: 0, after$: 0,
        rows$: [node$("eviction-parent", "eviction-children"), node$("eviction-sibling")]}, evictedTree$.generation$)
    const evictedParentId$ = evictedTree$.row_id_at_$(0)!
    evictedTree$.set_expanded_$(evictedParentId$, true)
    evictedTree$.replace_window_$({snapshot$: "children-evict-root", scope$: "eviction-children", before$: 0, after$: 0,
        rows$: [node$("eviction-child-1"), node$("eviction-child-2")]}, evictedTree$.generation$)
    assert$(evictedTree$.index$.payload_count$ === 3 &&
        evictedTree$.index$.scope_cached_count_$("eviction-root") === 1 &&
        evictedTree$.visible_total_$ === 4 && evictedTree$.row_id_at_$(0) === evictedParentId$ &&
        evictedTree$.source$.getById(evictedTree$.row_id_at_$(1)!)?.parentRow?.id === evictedParentId$ &&
        evictedTree$.missing_window_$(3, 1, 2)?.scope$ === "eviction-root",
        "Payload eviction retains the expanded parent and visible child geometry")
    const wide$ = new DynamicViewBranchIndex$<string>(1000)
    const wideRoot$ = Array.from({length: 360}, (_, index$) =>
        node$(`wide-root-${index$}`, index$ < 2 ? `wide-child-${index$}` : undefined))
    wide$.replace_window_$({snapshot$: "wide-root", scope$: "wide-root", before$: 0, after$: 0,
        rows$: wideRoot$}, wide$.generation$)
    wide$.set_expanded_$("wide-root-0", true)
    wide$.set_expanded_$("wide-root-1", true)
    for (const index$ of [0, 1]) wide$.replace_window_$({snapshot$: `wide-child-${index$}`,
        scope$: `wide-child-${index$}`, before$: 0, after$: 0,
        rows$: Array.from({length: 360}, (_, child$) => node$(`wide-${index$}-${child$}`))}, wide$.generation$)
    assert$(wide$.visible_total_$("wide-root") === 1080 && wide$.payload_count$ <= 1000 &&
        wide$.scope_cached_count_$("wide-root") >= 2 &&
        wide$.scope_cached_count_$("wide-root") < 360 &&
        wide$.visible_position_$("wide-root", 361)?.node$?.identity$ === "wide-root-1",
        "Evicting ancestor payload keeps two expanded child scopes in visible preorder")
    const refreshed$ = new DynamicViewBranchTree$(new Tree<{label$: string}>(), "refresh-root", 8,
        (label$: string) => ({label$}), (row$, label$) => row$.set("label$", label$))
    refreshed$.replace_window_$({snapshot$: "before-write", scope$: "refresh-root", before$: 0, after$: 0,
        rows$: [node$("open-parent", "open-children"), node$("edited"), node$("neighbor")]}, refreshed$.generation$)
    refreshed$.set_expanded_$(refreshed$.row_id_at_$(0)!, true)
    refreshed$.replace_window_$({snapshot$: "children", scope$: "open-children", before$: 0, after$: 0,
        rows$: [node$("child")]}, refreshed$.generation$)
    refreshed$.replace_window_$({snapshot$: "after-write", scope$: "refresh-root", before$: 0, after$: 2,
        rows$: [node$("edited")], retained$: [{position$: 2, node$: node$("open-parent", "open-children")}]}, refreshed$.generation$)
    assert$(refreshed$.index$.scope_cached_count_$("refresh-root") === 2 &&
        refreshed$.index$.is_expanded_$("open-parent") && refreshed$.visible_total_$ === 4 &&
        refreshed$.row_for_identity_$("child")?.parentRow === refreshed$.row_for_identity_$("open-parent") &&
        refreshed$.row_index_$(refreshed$.row_for_identity_$("open-parent")!.id) === 2,
        "One-row new snapshot evicts neighbors but retains the open parent at its new server position")
    for (const initial$ of [0, 1, -1]) {
        const state$ = new DynamicViewBranchIndex$<string>(8, initial$)
        const rootInitially$ = initial$ !== 0
        const childInitially$ = initial$ === -1
        assert$(state$.is_expanded_$("root", 0) === rootInitially$ &&
            state$.is_expanded_$("nested", 1) === childInitially$,
            `Initial level ${initial$} defines root and nested expansion`)
        state$.set_expanded_$("root", !rootInitially$, 0)
        state$.set_expanded_$("nested", !childInitially$, 1)
        const restored$ = new DynamicViewBranchIndex$<string>(8, initial$)
        restored$.replace_expansion_$(state$.expansion_rows$)
        assert$(restored$.is_expanded_$("root", 0) === !rootInitially$ &&
            restored$.is_expanded_$("nested", 1) === !childInitially$ && state$.payload_count$ === 0,
            `One toggle set restores both states at initial level ${initial$} without row payload`)
    }
    for (const initial$ of [0, 1, -1]) for (const total$ of [999, 1000, 1001, 10000]) {
        const wideInitial$ = new DynamicViewBranchIndex$<string>(1000, initial$)
        wideInitial$.replace_window_$({snapshot$: "wide-initial", scope$: "root", before$: 0,
            after$: total$ - Math.min(total$, 1000), rows$: Array.from({length: Math.min(total$, 1000)}, (_, i$) =>
                ({...node$(`parent-${i$}`, `child-${i$}`), depth$: 0}))}, wideInitial$.generation$)
        if (initial$ === 0) wideInitial$.set_expanded_$("parent-0", true, 0)
        const request$ = wideInitial$.missing_window_$("root", 0, 30, 120)
        assert$(request$?.scope$ === "child-0", `Wide initial ${initial$}/${total$} requests its first child`)
        wideInitial$.replace_window_$({snapshot$: "child", scope$: "child-0", before$: 0, after$: 0,
            rows$: Array.from({length: 120}, (_, i$) => ({...node$(`leaf-${i$}`), depth$: 1}))}, wideInitial$.generation$)
        assert$(wideInitial$.payload_count$ <= 1000 && wideInitial$.visible_total_$("root") === total$ + 120,
            `Wide initial ${initial$}/${total$} admits children within budget`)
        const retained$ = wideInitial$.retained_identities_$("root")
        assert$(retained$.length === 1 && retained$[0] === "parent-0",
            `Wide initial ${initial$}/${total$} retains only acquired child geometry`)
        wideInitial$.replace_window_$({snapshot$: "scroll", scope$: "root", before$: total$ - 1, after$: 0,
            rows$: [node$(`parent-${total$ - 1}`, `child-${total$ - 1}`)],
            anchors$: [{position$: 0, node$: {identity$: "parent-0", has_children$: true, children_scope$: "child-0", depth$: 0}}]},
            wideInitial$.generation$)
        assert$(wideInitial$.visible_total_$("root") === total$ + 120 &&
            wideInitial$.missing_window_$("root", 30, 30, 120)?.scope$ === "root",
            `Wide initial ${initial$}/${total$} preserves geometry and reloads an evicted ancestor`)
        assert$(!wideInitial$.replace_window_$({snapshot$: "stale", scope$: "root", before$: 0, after$: 0, rows$: []},
            wideInitial$.generation$ - 1), `Wide initial ${initial$}/${total$} rejects late generation`)
    }
    const deep$ = new DynamicViewBranchIndex$<string>(4, -1)
    deep$.replace_window_$({snapshot$: "deep-root", scope$: "root", before$: 0, after$: 1,
        rows$: [node$("p", "child")]}, deep$.generation$)
    deep$.replace_window_$({snapshot$: "deep-child", scope$: "child", before$: 0, after$: 1,
        rows$: [node$("q", "leaves")]}, deep$.generation$)
    assert$(deep$.missing_window_$("root", 0, 4, 4)?.size$ === 2 && deep$.window_capacity_$("leaves", 4) === 2,
        "Child window reserves payload capacity for every ancestor")
    deep$.replace_window_$({snapshot$: "deep-leaves", scope$: "leaves", before$: 0, after$: 2,
        rows$: [node$("leaf-0"), node$("leaf-1")]}, deep$.generation$)
    deep$.replace_window_$({snapshot$: "child-scroll", scope$: "child", before$: 1, after$: 0,
        rows$: [node$("sibling-child")], anchors$: [{position$: 0,
            node$: {identity$: "q", has_children$: true, children_scope$: "leaves"}}]}, deep$.generation$)
    deep$.replace_window_$({snapshot$: "root-scroll", scope$: "root", before$: 1, after$: 0,
        rows$: [node$("sibling-root")], anchors$: [{position$: 0,
            node$: {identity$: "p", has_children$: true, children_scope$: "child"}}]}, deep$.generation$)
    const hydrate$ = deep$.missing_window_$("root", 2, 1, 4)
    assert$(hydrate$?.scope$ === "root" && hydrate$.position$ === 0 && hydrate$.size$ === 1,
        "Nested missing ancestors hydrate from the root with a single payload row")
    const crossed$ = deep$.missing_window_$("root", 2, 6, 4)
    assert$(crossed$?.scope$ === "root" && crossed$.position$ === 0 && crossed$.size$ === 2,
        "Ancestor hydration includes visible siblings in the replacing snapshot")
    return passed$
}
