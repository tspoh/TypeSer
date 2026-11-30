import {valuesIncludingInherited} from "src/platform/core/helpers"
import {fieldAppliesToObject$, folderCatalog$} from "src/platform/metadata/hierarchy"
import {assertRepresentationField$, isRepresentationField$} from "src/platform/runtime/reference-presentation-policy"
import {md_characteristic_type_plan, md_persistent, type attr_field, type Md_persistent, type Md_root} from "src/platform/metadata/metadata"
import {standardAttributeIds} from "src/platform/core/constants"
import {metadataTypeByCode$, metadataTypeRoot$} from "src/platform/metadata/impl-attr"
import {
    hydrateVersionedRefPresentation$,
    strictPersistentGuidForType$,
    type Ref,
    type RefTargetFieldPatch$,
} from "src/platform/runtime/impl-ref"
import {materializeServerFieldValue$, serverFieldId$} from "src/platform/runtime/server-value-runtime"

type PreparedReferencePresentationPatch$ = {
    readonly ref$: Ref<md_persistent>
    readonly version$: number | undefined
    readonly patches$: readonly RefTargetFieldPatch$[]
}

export type PreparedReferencePresentations$ = {
    readonly refs_by_guid$: ReadonlyMap<string, Ref<md_persistent>>
    readonly patches$: readonly PreparedReferencePresentationPatch$[]
}

/** Legacy characteristic plans can use the standard description for display without indexing that string. */
export function defaultCharacteristicCaptionField$(type$: Md_persistent): attr_field | undefined {
    const field$ = type$.fields_$.description$
    return type$.prototype instanceof md_characteristic_type_plan && !type$.presentation_template$ &&
        field$?.included_in_representation$ == null ? field$ : undefined
}

export function referencePresentationFields$(refType$: Md_persistent, displayField$?: attr_field): readonly attr_field[] {
    const fields$ = valuesIncludingInherited(refType$.fields_$).filter(field$ => {
        if (field$ !== displayField$ && !isRepresentationField$(refType$, field$)) return false
        assertRepresentationField$(refType$, field$)
        return true
    })
    if (folderCatalog$(refType$) && !fields$.includes(refType$.fields_$.is_group$) && fields$.some(field$ =>
        !fieldAppliesToObject$(field$, refType$, true) || !fieldAppliesToObject$(field$, refType$, false)))
        fields$.push(refType$.fields_$.is_group$)
    return fields$
}

export function prepareReferencePresentations$(
    json$: unknown,
    resolutionRoot$: Md_root,
    context$: string,
    displayField$?: attr_field,
): PreparedReferencePresentations$ {
    if (!Array.isArray(json$)) throw new Error(`${context$} reference presentations must be an array`)
    const refsByGuid$ = new Map<string, Ref<md_persistent>>()
    const rows$: {readonly guid$: string, readonly ref_type$: Md_persistent, readonly row$: Readonly<Record<string, unknown>>}[] = []
    const refFieldId$ = String(standardAttributeIds.ref$)
    const versionFieldId$ = String(standardAttributeIds.version$)

    for (const [index$, row$] of json$.entries()) {
        if (!row$ || typeof row$ !== "object" || Array.isArray(row$)) {
            throw new Error(`${context$} reference presentation ${index$} is invalid`)
        }
        const rowObject$ = row$ as Readonly<Record<string, unknown>>
        for (const fieldId$ of Object.keys(rowObject$)) {
            if (!/^-?[1-9][0-9]*$/.test(fieldId$) || !Number.isSafeInteger(Number(fieldId$))) {
                throw new Error(`${context$} reference presentation ${index$} contains malformed field id ${fieldId$}`)
            }
        }
        const guid$ = rowObject$[refFieldId$]
        if (typeof guid$ !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(guid$)) {
            throw new Error(`${context$} reference presentation ${index$} has no canonical ref field`)
        }
        if (refsByGuid$.has(guid$)) throw new Error(`${context$} contains duplicated reference presentation: ${guid$}`)
        const unsignedCode$ = Number.parseInt(guid$.replaceAll("-", "").slice(-4), 16)
        const typeCode$ = unsignedCode$ >= 0x8000 ? unsignedCode$ - 0x10000 : unsignedCode$
        const refType$ = metadataTypeByCode$(typeCode$, md_persistent, metadataTypeRoot$(resolutionRoot$)) as Md_persistent
        strictPersistentGuidForType$(refType$, guid$, `${context$} reference`)
        const ref$ = refType$.getRef$(guid$) as Ref<md_persistent>
        if (ref$ === refType$.empty_value_$) throw new Error(`${context$} decoded an empty reference: ${guid$}`)
        refsByGuid$.set(guid$, ref$)
        rows$.push({guid$, ref_type$: refType$, row$: rowObject$})
    }

    const patches$ = rows$.map(({guid$, ref_type$: refType$, row$}) => {
        const fields$ = referencePresentationFields$(refType$, refType$ === resolutionRoot$ ? displayField$ : undefined)
        const fieldsById$ = new Map(fields$.map(field$ => [serverFieldId$(field$, `${context$} reference ${guid$}`), field$]))
        const rowFieldIds$ = Object.keys(row$)
        const hasVersion$ = Object.hasOwn(row$, versionFieldId$)
        const version$ = row$[versionFieldId$]
        if (hasVersion$ && (typeof version$ !== "number" || !Number.isInteger(version$) || version$ < 0 || version$ > 2147483647)) {
            throw new Error(`${context$} reference ${guid$} has an invalid version`)
        }
        if (rowFieldIds$.some(fieldId$ => fieldId$ !== refFieldId$ && fieldId$ !== versionFieldId$ && !fieldsById$.has(fieldId$)) ||
            hasVersion$ && rowFieldIds$.length !== fieldsById$.size + 2 ||
            !hasVersion$ && rowFieldIds$.length !== 1) {
            throw new Error(`${context$} reference ${guid$} (${refType$.name$}) contains an invalid presentation field set; received [${rowFieldIds$.join(", ")}]`)
        }
        return {
            ref$: refsByGuid$.get(guid$)!,
            version$: hasVersion$ ? version$ as number : undefined,
            patches$: !hasVersion$ ? [] : fields$.map<RefTargetFieldPatch$>(field$ => {
                const value$ = row$[serverFieldId$(field$, `${context$} reference ${guid$}`)]
                return value$ === null || value$ === undefined
                    ? {name$: field$.name$, delete$: true}
                    : {
                        name$: field$.name$,
                        value$: materializeServerFieldValue$(
                            field$,
                            value$,
                            refsByGuid$,
                            `${context$} reference ${guid$}.${field$.name$}`,
                            metadataTypeRoot$(resolutionRoot$),
                        ),
                    }
            }),
        }
    })
    return {refs_by_guid$: refsByGuid$, patches$}
}

export function applyPreparedReferencePresentations$(prepared$: PreparedReferencePresentations$) {
    prepared$.patches$.forEach(patch$ => {
        if (patch$.version$ !== undefined) hydrateVersionedRefPresentation$(patch$.ref$, patch$.version$, patch$.patches$)
    })
}
