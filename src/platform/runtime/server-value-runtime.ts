import {
    metadataFieldId$,
    attr_collection_list,
    type Attr_field,
    attr_memory,
    attr_persistent,
    attr_ref,
    attr_ref_list,
    attr_ref_union,
    attr_ref_union_list,
    attr_scalar,
    attr_scalar_list,
    attr_scalar_ref_union,
    attr_scalar_ref_union_list,
    attr_standard,
    attr_table,
    attr_tree,
    attr_type,
    attr_type_list,
    md_boolean,
    md_number,
    md_object,
    md_persistent,
    md_ref_union,
    md_root,
    md_scalar_ref_union,
    md_string,
    md_temporal,
    type Md_root, type Md_union,
    type attr_field,
} from "src/platform/metadata/metadata"
import {valuesIncludingInherited} from "src/platform/core/helpers"
import type {Ref} from "src/platform/runtime/impl-ref"
import {standardAttributeIds} from "src/platform/core/constants"
import {decodeAccountingEnum$, isAccountingEnumType$, decodeCharacteristicTypeField$, isCharacteristicTypeField$, metadataTypeByCode$} from "src/platform/metadata/impl-attr"
import {normalizeServerTemporalJson$} from "src/platform/runtime/server-temporal-wire"
import {unionReferenceTypeByCode$} from "src/platform/metadata/impl-metadata"

function serverReferenceValue$(
    value$: unknown,
    refsByGuid$: ReadonlyMap<string, Ref<md_persistent>>,
    context$: string,
    type$?: Md_root | null,
    resolutionRoot$?: Md_root,
) {
    if (typeof value$ !== "string") throw new Error(`${context$} must contain a reference GUID`)
    if (type$?.prototype instanceof md_persistent) {
        const empty$ = (type$ as typeof md_persistent).empty_value_$ as Ref<md_persistent>
        if (value$ === empty$.ref_guid_$) return empty$
    }
    const ref$ = refsByGuid$.get(value$)
    if (ref$) return ref$
    if (/^00000000-0000-0000-0000-00000000[0-9a-f]{4}$/.test(value$) && type$ &&
        (isTypeOrDescendant$(type$, md_ref_union) || isTypeOrDescendant$(type$, md_scalar_ref_union))) {
        const member$ = unionReferenceTypeByCode$(type$ as typeof md_ref_union, parseInt(value$.slice(-4), 16), resolutionRoot$)
        if (member$) return member$.getRef$(value$)
    }
    throw new Error(`${context$} references absent presentation data: ${value$}`)
}

function isScalarType$(type$: unknown, scalar$: typeof md_boolean | typeof md_number | typeof md_string) {
    return type$ === scalar$ || typeof type$ === "function" && type$.prototype instanceof scalar$
}

function isObjectType$(type$: unknown): type$ is typeof md_object {
    return type$ === md_object || typeof type$ === "function" && type$.prototype instanceof md_object
}

function isTypeOrDescendant$(type$: Md_root, base$: Md_root) {
    return type$ === base$ || type$.prototype instanceof base$
}

export function serverFieldId$(field$: attr_field, context$: string) {
    const id$ = metadataFieldId$(field$)
    if (!Number.isSafeInteger(id$) || id$ === 0) throw new Error(`${context$}.${field$.name$} has no stable field id`)
    return String(id$)
}

function materializeServerObjectJson$(
    valueType$: typeof md_object,
    value$: unknown,
    refsByGuid$: ReadonlyMap<string, Ref<md_persistent>>,
    context$: string,
    resolutionRoot$: Md_root,
    allowTreeParent$: boolean = false,
) {
    if (!value$ || typeof value$ !== "object" || Array.isArray(value$)) {
        throw new Error(`${context$} must contain a field-ID object`)
    }
    const fieldsById$ = new Map<string, attr_field>()
    for (const field$ of valuesIncludingInherited(valueType$.fields_$)) {
        const id$ = serverFieldId$(field$, context$)
        if (fieldsById$.has(id$)) throw new Error(`${context$} metadata contains duplicate field id ${id$}`)
        fieldsById$.set(id$, field$)
    }
    const objectJson$: Record<string, unknown> = {}
    const treeParentId$ = String(standardAttributeIds.parent_id$)
    for (const [id$, fieldValue$] of Object.entries(value$)) {
        if (!/^-?[1-9][0-9]*$/.test(id$) || !Number.isSafeInteger(Number(id$))) {
            throw new Error(`${context$} contains malformed field id ${id$}`)
        }
        if (allowTreeParent$ && id$ === treeParentId$) {
            objectJson$[id$] = fieldValue$
            continue
        }
        const field$ = fieldsById$.get(id$)
        if (!field$) throw new Error(`${context$} contains unknown field id ${id$}`)
        objectJson$[field$.name$] = materializeServerFieldValue$(
            field$,
            fieldValue$,
            refsByGuid$,
            `${context$}.${field$.name$}`,
            resolutionRoot$,
        )
    }
    return objectJson$
}

function materializeServerObjectValue$(
    valueType$: typeof md_object,
    value$: unknown,
    refsByGuid$: ReadonlyMap<string, Ref<md_persistent>>,
    context$: string,
    resolutionRoot$: Md_root,
) {
    return valueType$.adjust_value$(materializeServerObjectJson$(
        valueType$,
        value$,
        refsByGuid$,
        context$,
        resolutionRoot$,
    ), resolutionRoot$)
}

function materializeServerMetadataType$(
    allowedType$: Md_root,
    value$: unknown,
    resolutionRoot$: Md_root,
    context$: string,
) {
    if (!Number.isInteger(value$) || value$ === 0) {
        throw new Error(`${context$} must contain a signed metadata type code`)
    }
    return metadataTypeByCode$(value$, allowedType$, resolutionRoot$)
}

export function materializeServerTypeValue$(
    valueType$: Md_root,
    value$: unknown,
    refsByGuid$: ReadonlyMap<string, Ref<md_persistent>>,
    context$: string,
    resolutionRoot$: Md_root,
): unknown {
    if (value$ === null || value$ === undefined) return null
    if (isTypeOrDescendant$(valueType$, md_persistent)) {
        return serverReferenceValue$(value$, refsByGuid$, context$, valueType$)
    }
    if (isTypeOrDescendant$(valueType$, md_temporal)) {
        return valueType$.adjust_value$(normalizeServerTemporalJson$(valueType$, value$, context$))
    }
    if (isTypeOrDescendant$(valueType$, md_ref_union) || isTypeOrDescendant$(valueType$, md_scalar_ref_union)) {
        const union$ = valueType$ as Md_union
        if (Array.isArray(value$) && value$.length === 2 && value$[0] === 0) {
            const ref$ = serverReferenceValue$(value$[1], refsByGuid$, context$, valueType$, resolutionRoot$)
            const normalized$ = union$.adjust_value$(ref$, resolutionRoot$)
            if (!normalized$) throw new Error(context$ + " references a type outside its declared union")
            return normalized$
        }
        const normalized$ = union$.adjust_value$(normalizeServerTemporalJson$(valueType$, value$, context$), resolutionRoot$)
        if (typeof value$ === "string" && valueType$.prototype instanceof md_ref_union && !normalized$)
            throw new Error(context$ + " references a type outside its declared union")
        return normalized$
    }
    if (isAccountingEnumType$(valueType$)) {
        return decodeAccountingEnum$(valueType$, value$, context$)
    }
    if (isObjectType$(valueType$)) {
        return materializeServerObjectValue$(valueType$, value$, refsByGuid$, context$, resolutionRoot$)
    }
    if (typeof value$ === "boolean" && isScalarType$(valueType$, md_boolean) ||
        typeof value$ === "number" && isScalarType$(valueType$, md_number) ||
        typeof value$ === "string" && isScalarType$(valueType$, md_string)) {
        return value$
    }
    return valueType$.adjust_value$(value$)
}

export function materializeServerRoleValue$(
    valueRole$: Attr_field,
    valueType$: Md_root,
    value$: unknown,
    refsByGuid$: ReadonlyMap<string, Ref<md_persistent>>,
    context$: string,
    resolutionRoot$: Md_root,
): unknown {
    if (value$ === null || value$ === undefined) return null
    if (valueRole$ === attr_type) {
        return materializeServerMetadataType$(md_root, value$, resolutionRoot$, context$)
    }
    if (valueRole$ === attr_type_list) {
        if (!Array.isArray(value$)) throw new Error(`${context$} must contain a metadata type-code array`)
        return value$.map((item$, index$) => materializeServerMetadataType$(
            md_root,
            item$,
            resolutionRoot$,
            `${context$}[${index$}]`,
        ))
    }
    if (valueRole$ === attr_ref) return serverReferenceValue$(value$, refsByGuid$, context$, valueType$)
    if (valueRole$ === attr_ref_list) {
        if (!Array.isArray(value$)) throw new Error(`${context$} must contain a reference array`)
        return value$.map((item$, index$) => item$ === null || item$ === undefined
            ? null
            : serverReferenceValue$(item$, refsByGuid$, `${context$}[${index$}]`, valueType$))
    }
    if (valueRole$ === attr_scalar_list || valueRole$ === attr_ref_union_list ||
        valueRole$ === attr_scalar_ref_union_list) {
        if (!Array.isArray(value$)) throw new Error(`${context$} must contain an array`)
        return value$.map((item$, index$) => materializeServerTypeValue$(
            valueType$,
            item$,
            refsByGuid$,
            `${context$}[${index$}]`,
            resolutionRoot$,
        ))
    }
    if (valueRole$ === attr_table) {
        if (!Array.isArray(value$)) throw new Error(`${context$} must contain a row array`)
        if (!isObjectType$(valueType$)) throw new Error(`${context$} table value type must be an object`)
        return value$.map((row$, index$) => materializeServerObjectJson$(
            valueType$,
            row$,
            refsByGuid$,
            `${context$}[${index$}]`,
            resolutionRoot$,
        ))
    }
    if (valueRole$ === attr_memory || valueRole$ === attr_persistent) {
        if (!isObjectType$(valueType$)) throw new Error(`${context$} object value type is invalid`)
        return materializeServerObjectValue$(valueType$, value$, refsByGuid$, context$, resolutionRoot$)
    }
    if (valueRole$ === attr_scalar || valueRole$ === attr_ref_union ||
        valueRole$ === attr_scalar_ref_union) {
        return materializeServerTypeValue$(valueType$, value$, refsByGuid$, context$, resolutionRoot$)
    }
    throw new Error(`${context$} uses unsupported value role ${valueRole$.name}`)
}

export function materializeServerFieldValue$(
    field$: attr_field,
    value$: unknown,
    refsByGuid$: ReadonlyMap<string, Ref<md_persistent>>,
    context$: string,
    resolutionRoot$: Md_root,
): unknown {
    if (value$ === null || value$ === undefined) return null

    if (isCharacteristicTypeField$(field$)) {
        return decodeCharacteristicTypeField$(field$, value$, resolutionRoot$)
    }
    if (field$ instanceof attr_type) {
        return materializeServerMetadataType$(field$.value_type$, value$, resolutionRoot$, context$)
    }
    if (field$ instanceof attr_type_list) {
        if (!Array.isArray(value$)) throw new Error(`${context$} must contain a metadata type-code array`)
        return value$.map((item$, index$) => materializeServerMetadataType$(
            field$.value_type$,
            item$,
            resolutionRoot$,
            `${context$}[${index$}]`,
        ))
    }

    if (
        field$ instanceof attr_ref ||
        field$ instanceof attr_standard && (
            field$.name$ in {ref$: 1} ||
            field$.value_type$ === md_persistent ||
            field$.value_type$?.prototype instanceof md_persistent
        )
    ) {
        return serverReferenceValue$(value$, refsByGuid$, context$, field$.value_type$)
    }
    if (field$ instanceof attr_ref_list) {
        if (!Array.isArray(value$)) throw new Error(`${context$} must contain a reference array`)
        return value$.map((item$, index$) => item$ === null || item$ === undefined
            ? null
            : serverReferenceValue$(item$, refsByGuid$, `${context$}[${index$}]`, field$.value_type$?.fields_$?.value$?.value_type$))
    }
    if (field$ instanceof attr_ref_union || field$ instanceof attr_scalar_ref_union) {
        if (Array.isArray(value$) && value$.length === 2 && value$[0] === 0) {
            return serverReferenceValue$(value$[1], refsByGuid$, context$, field$.value_type$, resolutionRoot$)
        }
        return field$.value_type$
            ? materializeServerTypeValue$(field$.value_type$, value$, refsByGuid$, context$, resolutionRoot$)
            : value$
    }
    if (field$ instanceof attr_collection_list) {
        if (!Array.isArray(value$)) throw new Error(`${context$} must contain an array`)
        const itemField$ = field$.value_type$?.fields_$?.value$
        if (!itemField$) return field$.value_type$?.adjust_value$(value$) ?? value$
        return value$.map((item$, index$) =>
            materializeServerFieldValue$(
                itemField$,
                item$,
                refsByGuid$,
                `${context$}[${index$}]`,
                resolutionRoot$,
            ))
    }
    if (field$ instanceof attr_table || field$ instanceof attr_tree) {
        if (!Array.isArray(value$)) throw new Error(`${context$} must contain a row array`)
        const valueType$ = field$.value_type$
        const tree$ = field$ instanceof attr_tree
        return value$.map((row$, index$) => {
            const rowJson$ = materializeServerObjectJson$(
                valueType$,
                row$,
                refsByGuid$,
                `${context$}[${index$}]`,
                resolutionRoot$,
                tree$,
            )
            if (tree$) {
                const parentPosition$ = rowJson$[String(standardAttributeIds.parent_id$)]
                if (parentPosition$ !== null && parentPosition$ !== undefined &&
                    (typeof parentPosition$ !== "number" || !Number.isSafeInteger(parentPosition$) ||
                        parentPosition$ <= 0 || parentPosition$ > index$)) {
                    throw new Error(`${context$}[${index$}] contains an invalid parent row position`)
                }
            }
            return rowJson$
        })
    }

    const valueType$ = field$.value_type$
    return valueType$
        ? materializeServerTypeValue$(valueType$, value$, refsByGuid$, context$, resolutionRoot$)
        : value$
}
