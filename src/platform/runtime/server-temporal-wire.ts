import {metadataFieldId$, attr_collection_list, attr_table, attr_tree, md_object, md_scalar_ref_union, md_temporal, type attr_field, type Md_root} from "src/platform/metadata/metadata"
import {valuesIncludingInherited} from "src/platform/core/helpers"
import {serverTemporalText$} from "src/platform/metadata/impl-metadata"

/** Server timestamp JSON is UTC; this boundary never participates in local text input. */
export function normalizeServerTemporalJson$(type$: Md_root, value$: unknown, context$: string): unknown {
    if (value$ === null || value$ === undefined) return value$
    if (type$ === md_temporal || type$.prototype instanceof md_temporal) {
        return serverTemporalText$(value$, context$)
    }
    if (type$ === md_scalar_ref_union || type$.prototype instanceof md_scalar_ref_union) {
        return Array.isArray(value$) && value$.length === 2 && value$[0] === 4
            ? [4, serverTemporalText$(value$[1], context$)] : value$
    }
    // Materialized objects (including canonical Ref projections) are not wire records.
    if (value$ instanceof md_object) return value$
    if (!(type$ === md_object || type$.prototype instanceof md_object) ||
        !value$ || typeof value$ !== "object" || Array.isArray(value$)) return value$
    const fields$ = valuesIncludingInherited((type$ as typeof md_object).fields_$)
    return Object.fromEntries(Object.entries(value$).map(([key$, item$]) => {
        const field$ = fields$.find(field$ => String(metadataFieldId$(field$)) === key$)
        return [key$, field$ ? normalizeServerFieldTemporalJson$(field$, item$, `${context$}.${key$}`) : item$]
    }))
}

export function normalizeServerFieldTemporalJson$(field$: attr_field, value$: unknown, context$: string): unknown {
    if (value$ === null || value$ === undefined || !field$.value_type$) return value$
    if (field$ instanceof attr_collection_list) {
        const itemField$ = field$.value_type$.fields_$?.value$
        return Array.isArray(value$) && itemField$
            ? value$.map((item$, index$) => normalizeServerFieldTemporalJson$(itemField$, item$, `${context$}[${index$}]`)) : value$
    }
    if (field$ instanceof attr_table || field$ instanceof attr_tree) {
        return Array.isArray(value$)
            ? value$.map((row$, index$) => normalizeServerTemporalJson$(field$.value_type$, row$, `${context$}[${index$}]`)) : value$
    }
    return normalizeServerTemporalJson$(field$.value_type$, value$, context$)
}
