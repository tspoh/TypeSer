import {
    md_catalog, md_characteristic_type_plan, md_chart_of_accounts, md_document, md_enum, md_exchange_plan, md_metadata, md_persistent, md_root,
    type Md_root, type Md_union,
} from "src/platform/metadata/metadata"
import {metadataTypeRoot$} from "src/platform/metadata/impl-attr"

export function isReferenceFamilyBase$(type$: Md_root): boolean {
    return type$ === md_persistent || type$ === md_catalog || type$ === md_document ||
        type$ === md_enum || type$ === md_exchange_plan || type$ === md_characteristic_type_plan || type$ === md_chart_of_accounts
}

/** Expand the authored tokens in order. Explicit members keep their identity, including scalar branches. */
export function expandReferenceMembers$(members$: readonly Md_root[], candidates$: readonly Md_root[]): readonly Md_root[] {
    if (!members$.some(isReferenceFamilyBase$)) return members$
    const result$ = new Set<Md_root>()
    for (const member$ of members$) {
        if (isReferenceFamilyBase$(member$)) {
            for (const candidate$ of candidates$) {
                if (candidate$.prototype instanceof member$ && candidate$.parent_$?.prototype instanceof md_metadata &&
                    !(candidate$ as typeof md_persistent).reference_only_$) result$.add(candidate$)
            }
        } else result$.add(member$)
    }
    return [...result$]
}

export function expandUnionMemberTypes$(union$: Md_union, resolutionRoot$?: Md_root, valueType$?: Md_root): readonly Md_root[] {
    const members$ = union$.types_$
    if (!members$.some(isReferenceFamilyBase$)) return members$
    const owner$ = metadataTypeRoot$(union$)
    // Some form data paths are owned by a runtime item. Only a configuration can scope a family.
    const root$ = resolutionRoot$?.prototype instanceof md_metadata ? resolutionRoot$ :
        owner$ === md_root && valueType$ ? metadataTypeRoot$(valueType$) : owner$
    return expandReferenceMembers$(members$, Object.values(root$.children ?? {}))
}
