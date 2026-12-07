import {valuesIncludingInherited} from "src/platform/core/helpers"
import {attr_memory, attr_tree, attr_table, attr_collection_list, attr_scalar_list, attr_scalar_ref_union_list, attr_ref_list, attr_ref_union_list, md_object, md_persistent, md_ref_union, md_scalar_ref_union, metadataFieldId$, type Md_root, type Md_persistent} from "src/platform/metadata/metadata"
import {getRef$, strictReferenceGuidForType$, type Ref} from "src/platform/runtime/impl-ref"
import {unionReferenceTypeByCode$} from "src/platform/metadata/impl-metadata"
import {materializeServerRoleValue$} from "src/platform/runtime/server-value-runtime"
import {q_settings} from "src/platform/query/query-metadata"
import {q_view_text_outcome, q_view_text_result} from "src/platform/query/dynamic-view"

/** Decode settings references by their typed descriptors, before mutating a live View. */
export function prepareViewTextSettings$(wire$: unknown, root$: Md_root) {
    const refs$ = new Map<string, Ref<md_persistent>>()
    function add$(type$: Md_persistent, value$: unknown) {
        const guid$ = strictReferenceGuidForType$(type$, value$, "View settings")
        refs$.set(guid$, getRef$(type$, guid$))
    }
    function visit$(type$: Md_root, value$: unknown): void {
        if (value$ == null) return
        if (type$ === md_persistent || type$.prototype instanceof md_persistent) {add$(type$ as Md_persistent, value$); return}
        if (type$.prototype instanceof md_ref_union || type$.prototype instanceof md_scalar_ref_union) {
            const guid$ = Array.isArray(value$) && value$[0] === 0 ? value$[1] :
                type$.prototype instanceof md_ref_union ? value$ : undefined
            if (typeof guid$ === "string") {
                const target$ = unionReferenceTypeByCode$(type$ as typeof md_ref_union, parseInt(guid$.slice(-4), 16), root$)
                if (!target$) throw new Error("View settings reference is outside its declared union")
                add$(target$, guid$)
            }
            return
        }
        if (!(type$.prototype instanceof md_object) || !value$ || typeof value$ !== "object" || Array.isArray(value$)) return
        const wire$ = value$ as Record<string, unknown>
        for (const field$ of valuesIncludingInherited(type$.fields_$)) {
            const fieldValue$ = wire$[metadataFieldId$(field$)]
            if (!field$.value_type$ || fieldValue$ == null) continue
            if (field$ instanceof attr_collection_list) {
                const itemType$ = field$.value_type$.fields_$?.value$?.value_type$
                if (!itemType$) throw new Error("View settings collection item type is missing")
                if (Array.isArray(fieldValue$)) fieldValue$.forEach(item$ => visit$(itemType$, item$))
            } else if (field$ instanceof attr_tree || field$ instanceof attr_table || field$ instanceof attr_scalar_list ||
                field$ instanceof attr_scalar_ref_union_list || field$ instanceof attr_ref_list || field$ instanceof attr_ref_union_list) {
                if (Array.isArray(fieldValue$)) fieldValue$.forEach(item$ => visit$(field$.value_type$!, item$))
            } else visit$(field$.value_type$, fieldValue$)
        }
    }
    visit$(q_settings, wire$)
    return materializeServerRoleValue$(attr_memory, q_settings, wire$, refs$, "View accepted settings", root$) as q_settings
}

export function decodeViewTextResult$(wire$: unknown, operation$: string, revision$: number): q_view_text_result {
    if (!wire$ || typeof wire$ !== "object" || Array.isArray(wire$)) throw new Error("Missing View text result")
    const value$ = wire$ as Record<string, unknown>
    if (Object.keys(value$).some(key$ => !["1", "2", "3", "4", "5", "6", "7"].includes(key$)) ||
        ![0, 1, 2].includes(value$["1"] as number) || value$["2"] !== operation$ ||
        value$["3"] !== revision$ + (value$["1"] === 0 ? 1 : 0) ||
        ["4", "5", "6"].some(key$ => value$[key$] !== undefined && typeof value$[key$] !== "string") ||
        typeof value$["7"] !== "boolean") throw new Error("Invalid or stale View text result")
    const explanation$ = value$[value$["1"] === 1 ? "5" : "4"]
    if (typeof explanation$ !== "string" || !explanation$.trim() || explanation$.length > 2000)
        throw new Error("A View text result requires a nonblank explanation")
    if (value$["1"] === 1 && (!value$["5"] || !value$["6"])) throw new Error("Incomplete clarification result")
    return q_view_text_result.adjust_value$({outcome$: value$["1"] === 0 ? q_view_text_outcome.applied$ :
        value$["1"] === 1 ? q_view_text_outcome.clarification$ : q_view_text_outcome.refusal$,
        operation_id$: operation$, revision$: value$["3"], summary$: value$["4"] as string | undefined, question$: value$["5"] as string | undefined,
        clarification_id$: value$["6"] as string | undefined, cache_hit$: value$["7"]})
}
