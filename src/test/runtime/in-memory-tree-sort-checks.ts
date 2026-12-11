import type {MdModelClassSpec, SpecFields, SpecStaticValues} from "src/platform/types/types"
import {
    attr_memory,
    attr_ref,
    attr_scalar,
    attr_standard,
    attr_table,
    attr_tree,
    md_blob,
    md_catalog,
    md_memory_object,
    md_metadata,
    registerType,
    sys_bool,
    sys_integer,
    sys_string100,
    sys_timestamp,
} from "src/platform/metadata/metadata"
import {initMetadata} from "src/platform/metadata/metadata-init"
import type {attr_table_wrapper, attr_tree_wrapper} from "src/platform/metadata/tree-wrappers"
import {getRef$, hydrateRefTargetFields$} from "src/platform/runtime/impl-ref"
import {compareInMemoryValues$, resolveInMemoryColumnAttribute$} from "src/platform/ui/tree/tree-sort"

export function checkInMemoryTreeSort$(): string[] {
    const passed$: string[] = []
    function assert$(condition$: unknown, message$: string) {
        if (!condition$) throw new Error(`${message$}; passed ${passed$.length} checks`)
        passed$.push(message$)
    }

    class sort_item extends md_catalog {
        declare description$: string
        static spec_$ = registerType(this, {
            staticFieldValues$: () => ({code$: 63911} satisfies SpecStaticValues<typeof sort_item>),
            instanceFields$: () => ({
                description$: {role: attr_standard, type: sys_string100},
            } satisfies SpecFields<typeof sort_item>),
        } satisfies MdModelClassSpec<typeof sort_item>)
    }
    class sort_blob extends md_blob {
        static spec_$ = registerType(this, {
            staticFieldValues$: () => ({code$: 63915} satisfies SpecStaticValues<typeof sort_blob>),
        } satisfies MdModelClassSpec<typeof sort_blob>)
    }
    class sort_nested extends md_memory_object {
        declare title$: string
        static spec_$ = registerType(this, {
            staticFieldValues$: () => ({code$: 63912} satisfies SpecStaticValues<typeof sort_nested>),
            instanceFields$: () => ({
                title$: {role: attr_scalar, type: sys_string100, code$: 1},
            } satisfies SpecFields<typeof sort_nested>),
        } satisfies MdModelClassSpec<typeof sort_nested>)
    }
    class sort_row extends md_memory_object {
        declare title$: string
        declare rank$: number
        declare done$: boolean
        declare when$: Date
        declare item$: sort_item
        declare nested$: sort_nested
        declare picture$: sort_blob
        declare sub_table$: attr_table_wrapper<sort_nested>
        static spec_$ = registerType(this, {
            staticFieldValues$: () => ({code$: 63913} satisfies SpecStaticValues<typeof sort_row>),
            instanceFields$: () => ({
                title$: {role: attr_scalar, type: sys_string100, code$: 1},
                rank$: {role: attr_scalar, type: sys_integer, code$: 2},
                done$: {role: attr_scalar, type: sys_bool, code$: 3},
                when$: {role: attr_scalar, type: sys_timestamp, code$: 4},
                item$: {role: attr_ref, type: sort_item, code$: 5},
                nested$: {role: attr_memory, type: sort_nested, code$: 6},
                picture$: {role: attr_scalar, type: sort_blob, code$: 7},
                sub_table$: {role: attr_table, type: sort_nested, code$: 8},
            } satisfies SpecFields<typeof sort_row>),
        } satisfies MdModelClassSpec<typeof sort_row>)
    }
    class sort_holder extends md_memory_object {
        declare tree$: attr_tree_wrapper<sort_row>
        static spec_$ = registerType(this, {
            staticFieldValues$: () => ({code$: 63914} satisfies SpecStaticValues<typeof sort_holder>),
            instanceFields$: () => ({
                tree$: {role: attr_tree, type: sort_row, code$: 1},
            } satisfies SpecFields<typeof sort_holder>),
        } satisfies MdModelClassSpec<typeof sort_holder>)
    }
    class sort_meta extends md_metadata {
        static spec_$ = registerType(this, {
            children$: () => [sort_item, sort_blob, sort_nested, sort_row, sort_holder],
            staticFieldValues$: () => ({code$: 63910} satisfies SpecStaticValues<typeof sort_meta>),
        } satisfies MdModelClassSpec<typeof sort_meta>)
    }
    initMetadata(sort_meta)

    // 1. Rows.sort preserves Row identity, hierarchy, stability and revision discipline.
    const holder$ = sort_holder.adjust_value$({})
    const bravo$ = holder$.tree$.addLast({title$: "Bravo", rank$: 20, done$: true})
    const bravoZ$ = bravo$.addChild({title$: "Bravo-Z", rank$: 2})
    const bravoA$ = bravo$.addChild({title$: "Bravo-A", rank$: 1})
    const alpha$ = holder$.tree$.addLast({title$: "alpha", rank$: 5, done$: false})
    const alphaTie1$ = alpha$.addChild({title$: "Same", rank$: 10})
    const alphaTie2$ = alpha$.addChild({title$: "Same", rank$: 10})
    const charlie$ = holder$.tree$.addLast({title$: "Charlie", rank$: 10, done$: true})

    const beforeVer$ = holder$.tree$.ver
    const changed1$ = holder$.tree$.sort((a$, b$) => a$.rank$ - b$.rank$, true)
    assert$(changed1$ === true && holder$.tree$.ver === beforeVer$ + 1, "Sorting changed rows bumps version")
    assert$(holder$.tree$.toArray().map(r$ => r$.title$).join(",") === "alpha,Charlie,Bravo", "Top-level rows sort numerically ascending")
    assert$(bravo$.children.toArray().map(r$ => r$.title$).join(",") === "Bravo-A,Bravo-Z", "Child rows sort recursively")
    assert$(bravo$.children.firstRow === bravoA$ && bravo$.children.lastRow === bravoZ$ && bravoA$.parentRow === bravo$ && bravoA$.depth === 1,
        "Row identity, parent links and depth stay intact")
    assert$(alpha$.children.firstRow === alphaTie1$ && alpha$.children.lastRow === alphaTie2$, "Equal siblings keep original order")

    const settledVer$ = holder$.tree$.ver
    const changed2$ = holder$.tree$.sort((a$, b$) => a$.rank$ - b$.rank$, true)
    assert$(changed2$ === false && holder$.tree$.ver === settledVer$, "Sorting already-ordered tree returns false and keeps version")

    const descChanged$ = holder$.tree$.sort((a$, b$) => b$.rank$ - a$.rank$, false)
    assert$(descChanged$ === true && holder$.tree$.toArray().map(r$ => r$.title$).join(",") === "Bravo,Charlie,alpha",
        "withChildren=false sorts direct rows")
    assert$(bravo$.children.toArray().map(r$ => r$.title$).join(",") === "Bravo-A,Bravo-Z",
        "withChildren=false leaves nested children untouched")
    assert$(alpha$.children.firstRow === alphaTie1$ && alpha$.children.lastRow === alphaTie2$,
        "Descending sort keeps equal siblings stable")

    // POST208-07: exception on a nested level leaves both parent/child order and versions untouched.
    const atomicHolder$ = sort_holder.adjust_value$({})
    const rootB$ = atomicHolder$.tree$.addLast({title$: "B", rank$: 2})
    rootB$.addChild({title$: "D", rank$: 4})
    rootB$.addChild({title$: "C", rank$: 3})
    atomicHolder$.tree$.addLast({title$: "A", rank$: 1})
    const atomicVer$ = atomicHolder$.tree$.ver
    const atomicRVer$ = atomicHolder$.tree$.rVer
    let childThrowError$: unknown
    try {
        atomicHolder$.tree$.sort((left$, right$) => {
            if (left$.depth > 0 || right$.depth > 0) throw new Error("Comparator failed on nested child")
            return left$.rank$ - right$.rank$
        }, true)
    } catch (error$) {
        childThrowError$ = error$
    }
    assert$(childThrowError$ instanceof Error && childThrowError$.message.includes("nested child"),
        "Comparator exception on nested child propagates")
    assert$(atomicHolder$.tree$.toArray().map(r$ => r$.title$).join(",") === "B,A" &&
        rootB$.children.toArray().map(r$ => r$.title$).join(",") === "D,C",
        "Failed recursive sort preserves original root and child order")
    assert$(atomicHolder$.tree$.ver === atomicVer$ && atomicHolder$.tree$.rVer === atomicRVer$,
        "Failed recursive sort preserves ver and rVer without drift")

    // Deleted row & canonical guard rejection
    const deletedParent$ = holder$.tree$.addLast({title$: "Removed", rank$: 99})
    deletedParent$.addChild({title$: "Removed child", rank$: 1})
    const deletedChildren$ = deletedParent$.children
    deletedParent$.delete()
    let deletedError$: unknown
    try { deletedChildren$.sort((a$, b$) => a$.rank$ - b$.rank$) } catch (error$) { deletedError$ = error$ }
    assert$(deletedError$ instanceof Error && deletedError$.message.includes("deleted tree row"), "Sorting children of deleted row throws")

    const lockedCopy$ = holder$.tree$.copy_owned_collection_$(value$ => value$, () => true)
    assert$(lockedCopy$.editable_$ === false && holder$.tree$.editable_$ === true, "editable_$ reflects canonical guard")
    let canonicalError$: unknown
    try { lockedCopy$.sort((a$, b$) => a$.rank$ - b$.rank$) } catch (error$) { canonicalError$ = error$ }
    assert$(canonicalError$ instanceof Error && canonicalError$.message.includes("canonical"), "Sorting canonical tree throws")

    // 2. Column sortability path resolution
    const k = <T extends Record<string, 1>>(obj$: T) => Object.keys(obj$)[0]
    assert$(resolveInMemoryColumnAttribute$(sort_row, [k({row$: 1}), k({title$: 1})]).resolvable$ === true, "Direct scalar row path is sortable")
    assert$(resolveInMemoryColumnAttribute$(sort_row, [k({row$: 1}), k({item$: 1})]).resolvable$ === true, "Direct ref row path is sortable")
    assert$(resolveInMemoryColumnAttribute$(sort_row, [k({row$: 1}), k({nested$: 1}), k({title$: 1})]).resolvable$ === true, "Embedded memory-object nested path is sortable")
    assert$(resolveInMemoryColumnAttribute$(sort_row, [k({row$: 1}), k({item$: 1}), k({description$: 1})]).resolvable$ === false, "Ref-traversed nested path is not sortable in memory")
    assert$(resolveInMemoryColumnAttribute$(sort_row, [k({row$: 1}), k({picture$: 1})]).resolvable$ === false, "Blob field is not sortable")
    assert$(resolveInMemoryColumnAttribute$(sort_row, [k({row$: 1}), k({sub_table$: 1})]).resolvable$ === false, "Collection field is not sortable")
    assert$(resolveInMemoryColumnAttribute$(sort_row, undefined).resolvable$ === false, "Missing path is not sortable")

    // 3. Value comparison semantics across types
    const base$ = new Intl.Collator(undefined, {sensitivity: "base"})
    const exact$ = new Intl.Collator()
    const cmp$ = (left$: unknown, right$: unknown) => compareInMemoryValues$(left$, right$, undefined, undefined, base$, exact$)
    assert$(cmp$(null, false) < 0 && cmp$(false, true) < 0 && cmp$(true, 0) < 0 && cmp$(10, 2) > 0, "Null < boolean < number ordering")
    assert$(cmp$(new Date(2025, 0, 1), new Date(2026, 0, 1)) < 0, "Date ordering")
    assert$(cmp$("alpha", "Bravo") < 0 && cmp$("Bravo", "charlie") < 0, "Case-insensitive string ordering")
    const emptyRef$ = sort_item.empty_value_$
    const suffix$ = (sort_item.code$ & 0xffff).toString(16).padStart(4, "0")
    const refA$ = getRef$(sort_item, `00000000-0000-0000-0000-00000001${suffix$}`)
    const refB$ = getRef$(sort_item, `00000000-0000-0000-0000-00000002${suffix$}`)
    hydrateRefTargetFields$(refA$, [{name$: k({description$: 1}), value$: "Banana"}])
    hydrateRefTargetFields$(refB$, [{name$: k({description$: 1}), value$: "Apple"}])
    assert$(cmp$(emptyRef$, refA$) < 0 && cmp$(refB$, refA$) < 0 && cmp$(refA$, refB$) > 0, "Ref ordering puts empty ref first and sorts by presentation")
    void charlie$

    return passed$
}
