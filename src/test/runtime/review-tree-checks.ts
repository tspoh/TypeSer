import type {MdModelClassSpec, SpecFields, SpecStaticValues} from "src/platform/types/types"
import {attr_scalar, attr_table, attr_tree, md_memory_object, registerType, sys_integer} from "src/platform/metadata/metadata"
import type {attr_table_wrapper, attr_tree_wrapper} from "src/platform/metadata/tree-wrappers"
import {initMetadata} from "src/platform/metadata/metadata-init"

/** D07/D08: actual descriptor-backed rows; no database requests or published metadata changes. */
export function checkReviewTree$(): string[] {
    const passed$: string[] = []
    function assert$(condition$: unknown, name$: string) {
        if (!condition$) throw new Error(`${name$}; passed ${passed$.length} review tree checks`)
        passed$.push(name$)
    }
    function rejects$(run$: () => unknown, name$: string, expected$: string = "deleted tree row") {
        let error$: unknown
        try {run$()} catch (caught$) {error$ = caught$}
        assert$(error$ instanceof Error && error$.message.includes(expected$), name$)
    }
    class businessRow$ extends md_memory_object {
        declare node$: number
        static spec_$ = registerType(this, {
            staticFieldValues$: () => ({code$: 63401} satisfies SpecStaticValues<typeof businessRow$>),
            instanceFields$: () => ({node$: {role: attr_scalar, type: sys_integer, code$: 1}} satisfies SpecFields<typeof businessRow$>),
        } satisfies MdModelClassSpec<typeof businessRow$>)
    }
    class container$ extends md_memory_object {
        declare rows$: attr_tree_wrapper<businessRow$>
        declare table$: attr_table_wrapper<businessRow$>
        static spec_$ = registerType(this, {
            children$: () => [businessRow$],
            staticFieldValues$: () => ({code$: 63400} satisfies SpecStaticValues<typeof container$>),
            instanceFields$: () => ({rows$: {role: attr_tree, type: businessRow$, code$: 1}, table$: {role: attr_table, type: businessRow$, code$: 2}} satisfies SpecFields<typeof container$>),
        } satisfies MdModelClassSpec<typeof container$>)
    }
    initMetadata(container$)
    const object$ = container$.adjust_value$({rows$: [{node$: 7}, {node$: 8}], table$: [{node$: 10}]})
    const [live$, removed$] = object$.rows$.toArray()
    const child$ = removed$.addChild({node$: 9})
    const retained$ = removed$.children
    assert$(live$.node$ === 7 && child$.node$ === 9 && object$.table$.firstRow!.node$ === 10, "Business node$ uses the materialized accessor in tree and table")
    live$.node$ = 11.9
    assert$(live$.node$ === 11, "Business node$ retains scalar adjustment")
    const fieldVersion$ = object$.rows$.ver, rowsVersion$ = object$.rows$.rVer
    live$.set(Object.keys({node$: 1})[0], 16.9)
    assert$(live$.node$ === 16 && object$.rows$.ver === fieldVersion$ + 1 && object$.rows$.rVer === rowsVersion$, "Row.set normalizes a descriptor field and changes only ver")
    assert$(Object.isFrozen(live$), "Materialized row preserves its frozen public shape")
    const rejectionVersion$ = object$.rows$.ver
    rejects$(() => live$.set("typo$.nested$", 7), "Dotted row input is rejected", "Unknown tree row field")
    rejects$(() => live$.set("typo$", 7), "Unknown row field is rejected", "Unknown tree row field")
    assert$(live$.node$ === 16 && object$.rows$.ver === rejectionVersion$ && object$.rows$.rVer === rowsVersion$ && !("typo$" in live$), "Rejected fields preserve storage, shape and revisions")
    live$.node$ = 11
    const copy$ = object$.copy_object_$()
    copy$.rows$.firstRow!.node$ = 12
    assert$(live$.node$ === 11 && copy$.rows$.firstRow!.node$ === 12 && copy$.rows$.lastRow!.children.firstRow!.node$ === 9, "Owned copy keeps node$ and isolates descriptor storage")
    const wire$ = object$.toJSON("0")
    assert$(JSON.stringify(container$.adjust_value$(JSON.parse(JSON.stringify(wire$))).toJSON("0")) === JSON.stringify(wire$), "Nested tree/table node$ survives descriptor JSON round trip")
    assert$(removed$.delete() === 1, "Delete removes parent and its descendant")
    const version$ = object$.rows$.ver
    rejects$(() => {live$.parentRow = removed$}, "Reparent rejects deleted destination")
    rejects$(() => {removed$.parentRow = live$}, "Reparent rejects deleted source")
    rejects$(() => {child$.parentRow = live$}, "Reparent rejects deleted descendant")
    rejects$(() => removed$.addChild({node$: 13}), "addChild rejects deleted parent")
    rejects$(() => retained$.insert(0, {node$: 14}), "Retained children collection rejects insertion")
    rejects$(() => retained$.clear(), "Retained children collection rejects clear")
    assert$(object$.rows$.ver === version$ && object$.rows$.getById(live$.id) === live$ && object$.rows$.getById(removed$.id) === undefined && object$.rows$.toArray().length === 1, "Rejected operations preserve revisions, live reachability and deletion")
    assert$(removed$.delete() === 0 && child$.move(1) === 0, "Deleted row delete/move remain idempotent")
    const parent$ = object$.rows$.addLast({node$: 15})
    live$.parentRow = parent$
    assert$(live$.parentRow === parent$ && parent$.children.firstRow === live$ && object$.rows$.getById(live$.id) === live$, "Live reparent remains supported")
    return passed$
}
