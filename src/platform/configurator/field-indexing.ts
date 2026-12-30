import {isRepresentationField$} from "src/platform/runtime/reference-presentation-policy"
import {isReferenceFamilyBase$} from "src/platform/metadata/reference-family";
import {isSharedScalar$, sys_field_indexing, sys_uuid, attr_collection, attr_field, attr_memory, attr_memory_union, attr_persistent, attr_unknown, attr_event, attr_type, attr_data_path, md_accounting_register, attr_ref, attr_ref_union, attr_scalar, md_catalog, md_document, md_boolean, md_number, md_string, md_temporal, md_persistent, md_union, type Md_root} from "src/platform/metadata/metadata";

/** Explicit publication wire names; authoring uses sys_field_indexing identities. */
export function fieldIndexingMode$(field$: attr_field): "Auto" | "No" | "Yes" | "WithAdditionalOrdering" {
    const value$ = field$.indexing$
    if (value$ === sys_field_indexing.auto$) return "Auto"
    if (value$ === sys_field_indexing.no$) return "No"
    if (value$ === sys_field_indexing.yes$) return "Yes"
    if (value$ === sys_field_indexing.with_additional_ordering$) return "WithAdditionalOrdering"
    throw new Error(`${field$.name$}: invalid field indexing enumeration`)
}

/** Publication/editor policy; never part of reference acquisition at runtime. */
export function fieldIndexBytes$(field$: attr_field): number | undefined {
    if (field$ instanceof attr_collection || field$ instanceof attr_memory || field$ instanceof attr_memory_union ||
        field$ instanceof attr_persistent || field$ instanceof attr_unknown || field$ instanceof attr_event ||
        field$ instanceof attr_type || field$ instanceof attr_data_path || field$.name$ in {ref$: 1}) return undefined
    const type$ = field$.value_type$
    if (!type$) return undefined
    if (type$ === sys_uuid) return 24
    const members$ = type$.prototype instanceof md_union ? (type$ as typeof md_union).types_$ : [type$]
    const families$ = new Map<string, number>()
    for (const member$ of members$) {
        if (member$ === sys_uuid) families$.set("s", Math.max(families$.get("s") ?? 0, 24))
        else if (member$ === md_string || member$.prototype instanceof md_string) {
            const length$ = (member$ as typeof md_string).length$
            // An unbounded text branch of a family union uses the prefix index only.
            if (length$ === 0 && members$.some(isReferenceFamilyBase$)) continue
            if (!Number.isInteger(length$) || length$ < 1 || length$ > 1024) return undefined
            families$.set("s", Math.max(families$.get("s") ?? 0, length$ * 12 + 32))
        } else if (member$ === md_number || member$.prototype instanceof md_number) {
            families$.set("n", Math.max(families$.get("n") ?? 0, Math.ceil(((member$ as typeof md_number).digit_count$ || 10) / 4) * 2 + 32))
        } else if (member$ === md_boolean || member$.prototype instanceof md_boolean ||
            member$ === md_temporal || member$.prototype instanceof md_temporal) {
            const family$ = member$ === md_boolean || member$.prototype instanceof md_boolean ? "b" : "t"
            families$.set(family$, 40)
        } else if (member$ === md_persistent || member$.prototype instanceof md_persistent) families$.set("r", 40)
        else return undefined
    }
    const bytes$ = 16 + [...families$.values()].reduce((sum$, value$) => sum$ + value$, 0)
    return bytes$ <= 2400 ? bytes$ : undefined
}

export function validateFieldIndexing$(owner$: Md_root, fields$: readonly attr_field[]) {
    for (const field$ of fields$) {
        const mode$ = field$.indexing$
        if (mode$ !== sys_field_indexing.auto$ && mode$ !== sys_field_indexing.no$ && mode$ !== sys_field_indexing.yes$ &&
            mode$ !== sys_field_indexing.with_additional_ordering$) throw new Error(`${field$.name$}: invalid field indexing enumeration`)
        const shared$ = isSharedScalar$(field$.value_type$)
        if (shared$ && mode$ === sys_field_indexing.with_additional_ordering$)
            throw new Error(`${owner$.name$}.${field$.name$}: shared scalar indexing does not support additional ordering`)
        if (owner$.prototype instanceof md_accounting_register) {
            if (mode$ === sys_field_indexing.auto$ || mode$ === sys_field_indexing.no$) continue
            const bytes$ = fieldIndexBytes$(field$)
            const extra$ = mode$ === sys_field_indexing.with_additional_ordering$ ? 48 : 0
            if (!(field$ instanceof attr_scalar || field$ instanceof attr_ref || field$ instanceof attr_ref_union) ||
                shared$ || bytes$ === undefined || bytes$ + extra$ > 2400) {
                throw new Error(`${owner$.name$}.${field$.name$}: indexing requires an accounting dimension or attribute of bounded size`)
            }
            continue
        }
        if ((mode$ === sys_field_indexing.yes$ || mode$ === sys_field_indexing.with_additional_ordering$) &&
            (!(owner$.prototype instanceof md_persistent) || !shared$ && fieldIndexBytes$(field$) === undefined))
            throw new Error(`${owner$.name$}.${field$.name$}: indexing is unavailable for this field role or declared type size`)
        const representation$ = isRepresentationField$(owner$, field$)
        if (mode$ === sys_field_indexing.with_additional_ordering$ || mode$ === sys_field_indexing.auto$ && fieldIndexBytes$(field$) !== undefined &&
            (representation$ || field$.included_in_search_representation$ === true || owner$.prototype instanceof md_catalog && field$.name$ in {owner$: 1, parent$: 1})) {
            let bytes$ = (fieldIndexBytes$(field$) ?? 0) + (field$.value_type$ === sys_uuid ? 16 : 0)
            for (const extra$ of fields$) {
                if (extra$ === field$ || extra$.indexing$ === sys_field_indexing.no$) continue
                const included$ = isRepresentationField$(owner$, extra$)
                if (included$) bytes$ += extra$.value_type$ === sys_uuid ? 24 + 16 : (fieldIndexBytes$(extra$) ?? 16) - 16
            }
            if (bytes$ > 2400) throw new Error(`${owner$.name$}.${field$.name$}: additional ordering exceeds 2400 bytes by declared metadata sizes`)
        }
    }
}
