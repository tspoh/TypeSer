import {accountingPeriodAdjustment$} from "./accounting-values"
import {STORE_PATH, standardAttributeName$, standardAttributeIds, STR_impl_$} from "src/platform/core/constants";
import {configurationRequestContext$} from "src/platform/runtime/configuration-version";
import {
    metadataFieldId$,
    attr_event,
    attr_dynamic_view,
    attr_data_path,
    attr_field,
    sys_document_codes_periodicity, sys_codes_periodicity, md_document_numerator,
    attr_memory,
    attr_table,
    attr_tree,
    attr_memory_union,
    attr_memory_union_list,
    attr_persistent,
    attr_ref,
    attr_ref_list,
    attr_ref_union,
    attr_ref_union_list,
    attr_scalar_list,
    attr_standard,
    attr_type,
    attr_type_list,
    attr_unknown,
    attr_scalar_ref_union,
    attr_scalar_ref_union_list,
    type Md_number,
    type Md_root,
    md_memory_object,
    md_accounting_register,
    md_boolean,
    md_number,
    md_string,
    md_blob,
    md_enum,
    md_object,
    md_persistent,
    md_ref_union,
    md_root,
    md_scalar_ref_union,
    sys_integer,
    sys_number_mode,
    sys_string,
    md_union,
    sys_enum,
    sys_account_type,
    sys_accounting_record_type,
    value_list_item_any,
} from "src/platform/metadata/metadata";
import {effectiveNumberQualifiers$} from "src/platform/metadata/impl-metadata";
import {Ref} from "src/platform/runtime/impl-ref";
import {copyRefOwnedValue$, isRef$, isReadonlyPersistentReceiver$, persistentGuid$, refTarget$} from "src/platform/runtime/impl-ref";
import {canonicalValueGuard$} from "src/platform/core/helpers";
import {invalidateUI} from "src/platform/runtime/globals";
import {assertMdJsonModeAvailable$, isMdTsSourceMode$, requireMdTsSourceContext$, type MdTsSourceContext$, type MdJsonMode} from "src/platform/types/types";
import {metadataPathFromParts$, metadataPathParts$} from "src/platform/metadata/metadata-path";
import {BlobValue$} from "src/platform/runtime/impl-blob";


export const StandardAttributeMap = {
    ref$: {attribute_form_$: Ref, description$: "Ref"},
    description$: {description$: "Description"},
    code$: {description$: "Code"},
    date$: {description$: "Date"},
    type$: {attribute_form_$: 1,description$: "Type"},
    parent$: {attribute_form_$: Ref, description$: "Parent"},
    is_group$: {description$: "Is group"},
    owner$: {attribute_form_$: Ref, description$: "Owner"},
    is_deleted$: {description$: "Is deleted"},
    posted$: {description$: "Posted"},
    is_logged$: {description$: "Posted (legacy)"},
    is_debit$: {description$: "Is debit"},
    rn$: {description$: "Rn"},
    period$: {description$: "Period"},
    recorder$: {attribute_form_$: Ref, description$: "Recorder"},
    predefined_name$: {description$: "Predefined name"},
    version$: {description$: "Version"},
    parent_id$: {description$: "Parent id"},
    presentation: {description$: "Presentation"},
    active$: {description$: "Active"},
    sent_no$: {description$: "Last sent number"},
    received_no$: {description$: "Last received number"},
    exchange_date$: {description$: "Last exchange (UTC)"},
    order$: {description$: "Order"},
    account_type$: {description$: "Account type"},
    off_balance$: {description$: "Off balance"},
    period_adjustment$: {description$: "Period adjustment"},
    account_dr$: {attribute_form_$: Ref, description$: "Account Dr"},
    account_cr$: {attribute_form_$: Ref, description$: "Account Cr"},
    account$: {attribute_form_$: Ref, description$: "Account"},
    record_type$: {description$: "Record type"},
} as const satisfies Record<keyof typeof standardAttributeIds, {
    readonly attribute_form_$?: unknown
    readonly description$?: string
}>;


function fieldTarget$(value$: any, storagePath$: symbol): any {
    // RuntimeForm owns its form-field store, but inherits ordinary fields from main$.
    return !Object.hasOwn(value$, storagePath$) && isRef$(value$) ? refTarget$(value$) : value$
}

function classToken$(value$: unknown): value$ is Md_root {
    return typeof value$ === "function" && !!value$.prototype &&
        (value$ === md_root || value$.prototype instanceof md_root)
}

export function metadataTypeRoot$(type$: Md_root): Md_root {
    let root$ = type$
    while (root$.parent_$) root$ = root$.parent_$
    return root$
}

export function metadataResolutionRoot$(target$: any, targetType$?: Md_root): Md_root | undefined {
    return target$?.[STORE_PATH]?.type_resolution_root$ ??
        (targetType$ ? metadataTypeRoot$(targetType$) : undefined)
}

export function metadataTypeByCode$(code$: unknown, allowedType$: Md_root, resolutionRoot$?: Md_root): Md_root {
    if (!Number.isInteger(code$) || code$ === 0) throw new Error(`Invalid metadata type code ${String(code$)}`)
    const roots$ = resolutionRoot$ && resolutionRoot$ !== md_root
        ? [resolutionRoot$, md_root]
        : [md_root]
    const visited$ = new Set<Md_root>()
    let result$: Md_root | null = null
    for (const root$ of roots$) {
        const queue$: Md_root[] = [root$]
        for (let index$ = 0; index$ < queue$.length; index$++) {
            const candidate$ = queue$[index$]
            if (visited$.has(candidate$)) continue
            visited$.add(candidate$)
            queue$.push(...Object.values(candidate$.children ?? {}))
            if (candidate$.code$ !== code$) continue
            if (!isTypeValid(candidate$, allowedType$)) {
                throw new Error(`Metadata type code ${String(code$)} is not allowed for ${allowedType$.name}`)
            }
            if (result$ && result$ !== candidate$) throw new Error(`Ambiguous metadata type code ${String(code$)}`)
            result$ = candidate$
        }
    }
    if (!result$) throw new Error(`Unknown metadata type code ${String(code$)}`)
    return result$
}

/** These two system enumerations are encoded as numeric IDs on the wire. */
export function isAccountingEnumType$(type$: unknown): type$ is typeof sys_account_type | typeof sys_accounting_record_type {
    return type$ === sys_account_type || type$ === sys_accounting_record_type
}

export function decodeAccountingEnum$(type$: typeof sys_account_type | typeof sys_accounting_record_type, id$: unknown, context$: string) {
    const member$ = (Object.values(type$.values_$) as sys_enum[]).find(item$ => item$.id$ === id$)
    if (!member$) throw new Error(context$ + " has an unknown accounting enumeration ID")
    return member$
}

export function isCharacteristicTypeField$(field$: attr_field) {
    return field$ instanceof attr_standard && field$.name$ in {type$: 1}
}

export function isReferenceUnionField$(field$: attr_field | undefined): field$ is attr_ref_union | (attr_standard & {readonly value_type$: typeof md_ref_union}) {
    return field$ instanceof attr_ref_union ||
        field$ instanceof attr_standard && field$.value_type$?.prototype instanceof md_ref_union
}

export function characteristicNumberBounds$(type$: Md_number) {
    if (type$ === sys_integer) return {digit_count$: 10, precision$: 0, int_digits$: 10, min_value$: -2147483648, max_value$: 2147483647}
    const {digit_count$, precision$} = effectiveNumberQualifiers$(type$)
    const int_digits$ = digit_count$ - precision$
    const computedMax$ = Number(("9".repeat(int_digits$) || "0") + (precision$ ? "." + "9".repeat(precision$) : ""))
    const floor$ = type$.mode$ === sys_number_mode.unsigned$ ? 0 : -computedMax$
    const min_value$ = type$.min_value$ == null ? floor$ : Math.max(floor$, type$.min_value$)
    const max_value$ = type$.max_value$ == null ? computedMax$ : Math.min(computedMax$, type$.max_value$)
    if (min_value$ > max_value$) throw new Error(`${type$.name}: min_value$ exceeds max_value$`)
    return {digit_count$, precision$, int_digits$, min_value$, max_value$}
}

export function characteristicTypeChoices$(field$: attr_field): readonly Md_root[] {
    const union$ = field$.value_type$
    if (!union$ || !(union$.prototype instanceof md_scalar_ref_union)) {
        throw new Error(`${field$.name$} must declare a concrete scalar/reference union of characteristic value types`)
    }
    const storage$ = union$ as typeof md_scalar_ref_union
    const choices$ = storage$.types_$
    const stringVariants$ = storage$.characteristic_string_types$
    const numberVariants$ = storage$.characteristic_number_types$
    if (!stringVariants$?.length && !numberVariants$?.length) return choices$
    const result$ = [...choices$]
    if (stringVariants$?.length) {
        if (storage$.type_string_$ !== sys_string) {
            throw new Error(`${storage$.name} requires unrestricted string storage for qualified characteristic types`)
        }
        for (const {value$: type$} of stringVariants$) {
            if (!(type$.prototype instanceof md_string) || result$.includes(type$)) {
                throw new Error(`${storage$.name} has an invalid or repeated characteristic string type`)
            }
            result$.push(type$)
        }
    }
    if (numberVariants$?.length) {
        const baseNumber$ = storage$.type_number_$
        if (!baseNumber$ || !(baseNumber$.prototype instanceof md_number)) {
            throw new Error(`${storage$.name} requires a base md_number member for qualified characteristic number types`)
        }
        const baseBounds$ = characteristicNumberBounds$(baseNumber$)
        for (const {value$: type$} of numberVariants$) {
            if (!(type$.prototype instanceof md_number) || result$.includes(type$)) {
                throw new Error(`${storage$.name} has an invalid or repeated characteristic number type`)
            }
            const variantBounds$ = characteristicNumberBounds$(type$ as Md_number)
            if (variantBounds$.precision$ > baseBounds$.precision$ ||
                variantBounds$.int_digits$ > baseBounds$.int_digits$ ||
                variantBounds$.min_value$ < baseBounds$.min_value$ ||
                variantBounds$.max_value$ > baseBounds$.max_value$) {
                throw new Error(`${storage$.name} characteristic number type ${type$.name} does not fit inside ${baseNumber$.name}`)
            }
            result$.push(type$)
        }
    }
    return result$
}

export function decodeCharacteristicTypeField$(field$: attr_field, value$: unknown, resolutionRoot$?: Md_root): Md_root {
    const type$ = classToken$(value$) ? value$ : metadataTypeByCode$(value$, md_root, resolutionRoot$)
    if (!characteristicTypeChoices$(field$).includes(type$)) {
        throw new Error(`${type$.name} is not an allowed characteristic value type for ${field$.name$}`)
    }
    return type$
}

function predefinedRefName$(value$: Ref<md_persistent>): string | undefined {
    const target$ = refTarget$(value$) as any
    const storedName$ = target$[STORE_PATH]?.predefined_name$
    if (storedName$) return storedName$
    return Object.entries(target$.metadata_$?.values_$ ?? {})
        .find(([, predefined$]) => predefined$ === value$)?.[0]
}

function refToJSON$(value$: unknown, mode?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
    if (!isRef$(value$)) throw new Error("Reference field value must be a Ref")
    const target$ = refTarget$(value$)
    if (value$ === target$.metadata_$.empty_value_$) return (__IS_DEV__ && isMdTsSourceMode$(mode)) ? "undefined" : null
    const guid$ = persistentGuid$(value$)
    if (!guid$) return (__IS_DEV__ && isMdTsSourceMode$(mode)) ? "undefined" : null
    if ((__IS_DEV__ && isMdTsSourceMode$(mode))) {
        const predefinedName$ = predefinedRefName$(value$)
        if (predefinedName$) {
            const metadata$ = (refTarget$(value$) as any).metadata_$ as Md_root
            return `${requireMdTsSourceContext$(context$).metadataClassSourceName$(metadata$)}.${predefinedName$}`
        }
        throw new Error(`Persistent Ref has no predefined name: ${guid$}`)
    }
    return guid$
}

function objectToJSON$(value$: unknown, mode?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
    const target$ = isRef$(value$) ? refTarget$(value$) : value$
    if (target$ === null || target$ === undefined) {
        return (__IS_DEV__ && isMdTsSourceMode$(mode)) ? "undefined" : null
    }
    if ((__IS_DEV__ && isMdTsSourceMode$(mode)) && target$ instanceof md_root && !(target$ instanceof md_persistent)) {
        const metadata$ = target$.metadata_$ as unknown as Md_root
        const predefinedName$ = Object.entries(metadata$.values_$ ?? {})
            .find(([, predefined$]) => predefined$ === target$)?.[0]
        if (predefinedName$) return `${requireMdTsSourceContext$(context$).metadataClassSourceName$(metadata$)}.${predefinedName$}`
    }
    const serializable$ = target$ as {toJSON?: (mode?: MdJsonMode, context$?: MdTsSourceContext$) => unknown}
    if (typeof serializable$.toJSON === "function") return serializable$.toJSON(mode, context$)
    return (__IS_DEV__ && isMdTsSourceMode$(mode)) ? requireMdTsSourceContext$(context$).valueToTs$(target$) : plainToJSON$(target$)
}

function plainToJSON$(value$: unknown, mode?: MdJsonMode): unknown {
    if (value$ === null || value$ === undefined) return value$
    if (value$ instanceof Date) return value$.toISOString()
    if (isRef$(value$)) return persistentGuid$(value$) ?? null
    if (Array.isArray(value$)) return value$.map(item$ => plainToJSON$(item$, mode))
    if (value$ instanceof Set) return [...value$].map(item$ => plainToJSON$(item$, mode))
    if (value$ instanceof Map) {
        return Object.fromEntries([...value$].map(([key$, item$]) => [String(key$), plainToJSON$(item$, mode)]))
    }
    if (typeof value$ === "object") {
        const serializable$ = value$ as {toJSON?: (mode?: MdJsonMode) => unknown}
        if (typeof serializable$.toJSON === "function") return plainToJSON$(serializable$.toJSON(mode), mode)
        const result$: Record<string, unknown> = {}
        for (const [key$, item$] of Object.entries(value$)) {
            if (item$ !== undefined) result$[key$] = plainToJSON$(item$, mode)
        }
        return result$
    }
    return value$
}

function unionToJSON$(value$: unknown, mode: MdJsonMode | undefined, unionType$: Md_root, context$?: MdTsSourceContext$): unknown {
    if (value$ === null || value$ === undefined) {
        return (__IS_DEV__ && isMdTsSourceMode$(mode)) ? "undefined" : null
    }
    if ((__IS_DEV__ && isMdTsSourceMode$(mode))) {
        if (value$ instanceof Date) return `[4, ${JSON.stringify(value$.toISOString())}]`
        if (isRef$(value$)) {
            if (value$ === refTarget$(value$).metadata_$.empty_value_$) {
                const sourceContext$ = requireMdTsSourceContext$(context$)
                return `${sourceContext$.metadataClassSourceName$(unionType$)}.adjust_value$(${sourceContext$.valueToTs$(value$)})`
            }
            const referenceSource$ = refToJSON$(value$, mode, context$)
            return referenceSource$ === "undefined" ? "undefined" :
                `${requireMdTsSourceContext$(context$).metadataClassSourceName$(unionType$)}.adjust_value$(${referenceSource$}.ref$)`
        }
        return requireMdTsSourceContext$(context$).valueToTs$(value$)
    }
    if (isRef$(value$)) return [0, persistentGuid$(value$)]
    if (typeof value$ === "boolean") return [1, value$ ? 1 : 0]
    if (typeof value$ === "number") return [2, value$]
    if (typeof value$ === "string") return [3, value$]
    if (value$ instanceof Date) return [4, value$.toISOString()]
    throw new Error("Unsupported full-union field value")
}

function memoryUnionToJSON$(value$: unknown, mode?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
    if (value$ === null || value$ === undefined) {
        return (__IS_DEV__ && isMdTsSourceMode$(mode)) ? "undefined" : null
    }
    if ((__IS_DEV__ && isMdTsSourceMode$(mode))) return requireMdTsSourceContext$(context$).valueToTs$(value$)
    const target$ = isRef$(value$) ? refTarget$(value$) : value$
    const metadata$ = (target$ as any).metadata_$ as Md_root | undefined
    if (!metadata$) throw new Error("Memory-union value has no metadata type")
    return {t: metadata$.code$, v: objectToJSON$(target$, mode, context$)}
}

function metadataPathFieldByName$(ownerType$: Md_root, name$: string): attr_field {
    const field$ = ownerType$.fields_$?.[name$ as keyof typeof ownerType$.fields_$]
    if (!field$) throw new Error(`Unknown metadata path field ${ownerType$.name}.${name$}`)
    return field$
}

export function metadataPathFieldByCode$(ownerType$: Md_root, code$: number): attr_field {
    let name$: string | undefined
    if (code$ < 0) {
        name$ = standardAttributeName$(code$, ownerType$.fields_$)
    } else if (code$ > 0) {
        for (const candidate$ in ownerType$.fields_$ ?? {}) {
            if (ownerType$.fields_$[candidate$ as keyof typeof ownerType$.fields_$].code$ !== code$) continue
            if (name$ && name$ !== candidate$) {
                throw new Error(`Ambiguous metadata path field code ${ownerType$.name}.${code$}`)
            }
            name$ = candidate$
        }
    }
    if (!name$) throw new Error(`Unknown metadata path field code ${ownerType$.name}.${code$}`)
    const field$ = metadataPathFieldByName$(ownerType$, name$)
    if (metadataFieldId$(field$) !== code$) throw new Error(`Unknown metadata path field code ${ownerType$.name}.${code$}`)
    return field$
}

function metadataPathFieldCode$(field$: attr_field): number {
    return metadataFieldId$(field$)
}

function metadataPathNextType$(field$: attr_field, hasNext$: boolean): Md_root {
    const nextType$ = field$.value_type$
    if (!nextType$) throw new Error(`Metadata path field ${field$.name$} has no value type`)
    if (hasNext$ && (nextType$ === md_union || nextType$.prototype instanceof md_union)) {
        throw new Error(`Metadata path cannot continue through union field ${field$.name$}`)
    }
    return nextType$
}

function isTypedMetadataPathField$(field$: attr_field): boolean {
    const rootType$ = field$.value_type$
    return field$ instanceof attr_data_path && !!rootType$ &&
        (rootType$ === md_root || rootType$.prototype instanceof md_object)
}

export function metadataPathFromJSON$(value$: unknown, rootType$: Md_root, pathName$: string): unknown {
    const existingParts$ = metadataPathParts$(value$)
    if (existingParts$) {
        let ownerType$ = rootType$
        for (let index$ = 0; index$ < existingParts$.length; index$++) {
            const field$ = metadataPathFieldByName$(ownerType$, existingParts$[index$])
            ownerType$ = metadataPathNextType$(
                field$,
                index$ < existingParts$.length - 1,
            )
        }
        return value$
    }
    if (!Array.isArray(value$) || !value$.length) {
        throw new Error(
            `Metadata path ${pathName$} for ${rootType$.name} must be a non-empty field-code array, got ${JSON.stringify(value$)}`,
        )
    }
    const parts$: string[] = []
    let ownerType$ = rootType$
    for (let index$ = 0; index$ < value$.length; index$++) {
        const code$ = value$[index$]
        if (!Number.isInteger(code$) || code$ === 0) throw new Error(`Invalid metadata path field code ${String(code$)}`)
        const field$ = metadataPathFieldByCode$(ownerType$, code$)
        parts$.push(field$.name$)
        ownerType$ = metadataPathNextType$(field$, index$ < value$.length - 1)
    }
    return metadataPathFromParts$(parts$)
}

export function metadataPathToJSON$(value$: unknown, rootType$: Md_root, mode?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
    assertMdJsonModeAvailable$(mode)
    if ((__IS_DEV__ && isMdTsSourceMode$(mode))) requireMdTsSourceContext$(context$)
    const parts$ = metadataPathParts$(value$)
    if (!parts$?.length) throw new Error("Metadata path value must contain at least one field")
    const codes$: number[] = []
    let ownerType$ = rootType$
    for (let index$ = 0; index$ < parts$.length; index$++) {
        const field$ = metadataPathFieldByName$(ownerType$, parts$[index$])
        codes$.push(metadataPathFieldCode$(field$))
        ownerType$ = metadataPathNextType$(field$, index$ < parts$.length - 1)
    }
    if ((__IS_DEV__ && isMdTsSourceMode$(mode))) {
        const typeName$ = requireMdTsSourceContext$(context$).metadataClassSourceName$(rootType$)
        return `path<typeof ${typeName$}>()${parts$.map(part$ => `.${part$}`).join("")}`
    }
    return codes$
}

function collectionToJSON$(value$: unknown, item$: (value$: unknown, mode?: MdJsonMode, context$?: MdTsSourceContext$) => unknown, mode?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
    if (value$ === null || value$ === undefined) {
        return (__IS_DEV__ && isMdTsSourceMode$(mode)) ? "undefined" : null
    }
    const iterable$ = value$ as Iterable<unknown>
    const values$ = typeof iterable$[Symbol.iterator] === "function"
        ? [...iterable$]
        : (() => {
            const json$ = typeof (value$ as any).toJSON === "function" ? (value$ as any).toJSON() : value$
            return Array.isArray(json$) ? json$ : [...(json$ as Iterable<unknown>)]
        })()
    if ((__IS_DEV__ && isMdTsSourceMode$(mode))) {
        return `[${values$.map(value$ => {
            const result$ = item$(value$, mode, context$)
            return typeof result$ === "string" ? result$ : requireMdTsSourceContext$(context$).valueToTs$(result$)
        }).join(", ")}]`
    }
    return values$.map(value$ => item$(value$, mode, context$))
}

export function rowCollectionToJSON$(
    value$: unknown,
    mode: MdJsonMode | undefined,
    allowChildren$: boolean,
    serializeRow$: (row$: unknown, mode?: MdJsonMode, context$?: MdTsSourceContext$) => unknown = objectToJSON$,
    context$?: MdTsSourceContext$,
): unknown {
    assertMdJsonModeAvailable$(mode)
    if ((__IS_DEV__ && isMdTsSourceMode$(mode))) requireMdTsSourceContext$(context$)
    if (value$ === null || value$ === undefined) {
        return (__IS_DEV__ && isMdTsSourceMode$(mode)) ? "undefined" : null
    }

    const collection$ = value$ as Iterable<unknown> & {iterate?: (withChildren?: boolean) => Iterable<unknown>}
    const rows$ = typeof collection$.iterate === "function"
        ? collection$.iterate(true)
        : collection$
    if ((__IS_DEV__ && isMdTsSourceMode$(mode))) {
        if (!allowChildren$) {
            for (const row$ of rows$) {
                if ((row$ as {parentRow?: object}).parentRow) throw new Error("Table rows cannot have child rows")
            }
        }
        return collectionToJSON$(value$, serializeRow$, mode, context$)
    }

    const positions$ = new Map<object, number>()
    const resultRows$: Record<string, unknown>[] = []
    for (const row$ of rows$) {
        if (!row$ || typeof row$ !== "object") throw new Error("Table/tree row must be an object")
        const parent$ = (row$ as {parentRow?: object}).parentRow
        if (parent$ && !allowChildren$) throw new Error("Table rows cannot have child rows")
        const parentPosition$ = parent$ ? positions$.get(parent$) : undefined
        if (parent$ && !parentPosition$) throw new Error("Tree parent row must precede its children")
        // Project the original row directly; a caller may already emit final field-ID values.
        const serialized$ = serializeRow$(row$, mode, context$)
        if (!serialized$ || typeof serialized$ !== "object" || Array.isArray(serialized$)) {
            throw new Error("Table/tree row must serialize to an object")
        }
        const result$ = {...serialized$ as Record<string, unknown>}
        delete result$._r
        if (parent$) {
            result$[String(standardAttributeIds.parent_id$)] = parentPosition$
        }
        resultRows$.push(result$)
        positions$.set(row$, resultRows$.length)
    }
    return resultRows$
}

// TODO M13: move role traversal and structural TS branches to the authoring layer.
export function attrFieldToJSON$(this: attr_field, value$: unknown, mode?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
    assertMdJsonModeAvailable$(mode)
    const tsMode$ = (__IS_DEV__ && isMdTsSourceMode$(mode))
    if (tsMode$) requireMdTsSourceContext$(context$)
    if (value$ instanceof BlobValue$) {
        if (!value$.version$ && !value$.changed$) return undefined
        if ((__IS_DEV__ && isMdTsSourceMode$(mode))) {
            if (value$.version$ || value$.changed$) throw new Error("Blob contents cannot be predefined TypeScript values")
            return undefined
        }
        // Local object copies share only an immutable value/File; subsequent edits replace the field.
        return mode === "0" ? value$.version$ : value$
    }
    if (mode === "0" && this instanceof attr_unknown) return undefined
    const name$ = this.name$
    if (this instanceof attr_ref || isReferenceUnionField$(this) || name$ in {ref$: 1}) {
        return refToJSON$(value$, mode, context$)
    }
    // The enum setter requires the canonical member after a cold load.
    if (tsMode$ && this instanceof attr_standard && value$ instanceof sys_enum)
        return objectToJSON$(value$, mode, context$)
    // Standard accounting fields carry the numeric member id in database JSON and detached copies.
    if (value$ instanceof sys_account_type || value$ instanceof sys_accounting_record_type) return value$.id$
    if (this instanceof attr_type || isCharacteristicTypeField$(this)) {
        if (value$ === null || value$ === undefined) return tsMode$ ? "null" : null
        if (!classToken$(value$)) throw new Error("Type field value must be a metadata class")
        if (tsMode$) return requireMdTsSourceContext$(context$).metadataClassSourceName$(value$)
        const code$ = value$.code$
        if (!Number.isInteger(code$) || code$ === 0) {
            throw new Error(`Type field value ${value$.name} has no stable metadata code`)
        }
        return code$
    }
    if (this instanceof attr_type_list) {
        return collectionToJSON$(value$, (row$, rowMode$) => {
            const itemValue$ = (row$ as value_list_item_any).value$
            if (!classToken$(itemValue$)) throw new Error("Type list item must be a metadata class")
            if (isMdTsSourceMode$(rowMode$)) return requireMdTsSourceContext$(context$).metadataClassSourceName$(itemValue$)
            const code$ = itemValue$.code$
            if (!Number.isInteger(code$) || code$ === 0) {
                throw new Error(`Type list item ${itemValue$.name} has no stable metadata code`)
            }
            return code$
        }, mode, context$)
    }
    if (isTypedMetadataPathField$(this)) {
        if (value$ === null || value$ === undefined) return tsMode$ ? "undefined" : null
        return metadataPathToJSON$(value$, this.value_type$!, mode, context$)
    }
    if (this.value_type$ === sys_document_codes_periodicity && value$ != null) {
        if (tsMode$) return objectToJSON$(value$, mode, context$)
        if (value$ instanceof sys_codes_periodicity) return [sys_codes_periodicity.code$, value$.id$]
        if (value$ instanceof md_document_numerator) return [value$.metadata_$.code$, value$.code$]
        throw new Error("Invalid document numbering choice")
    }
    if (this instanceof attr_scalar_ref_union) return unionToJSON$(value$, mode, this.value_type$, context$)
    if (this instanceof attr_memory_union) return memoryUnionToJSON$(value$, mode, context$)
    if (this instanceof attr_ref_list || this instanceof attr_ref_union_list) {
        return collectionToJSON$(value$, (row$, rowMode$) =>
            refToJSON$((row$ as value_list_item_any).value$, rowMode$, context$), mode, context$)
    }
    if (this instanceof attr_scalar_ref_union_list) {
        if (tsMode$) {
            const itemField$ = this.value_type$?.fields_$?.value$
            if (!(itemField$ instanceof attr_scalar_ref_union) || !classToken$(itemField$.value_type$) ||
                !(itemField$.value_type$ === md_scalar_ref_union || itemField$.value_type$.prototype instanceof md_scalar_ref_union)) {
                throw new Error("Scalar/reference union list requires a materialized value$ union descriptor for TypeScript serialization")
            }
            return collectionToJSON$(value$, (row$, rowMode$, rowContext$) =>
                itemField$.valueToJSON$((row$ as value_list_item_any).value$, rowMode$, rowContext$), mode, context$)
        }
        return collectionToJSON$(value$, (row$, rowMode$) =>
            unionToJSON$((row$ as value_list_item_any).value$, rowMode$, this.value_type$, context$), mode, context$)
    }
    if (this instanceof attr_memory_union_list) {
        return collectionToJSON$(value$, (row$, rowMode$) =>
            memoryUnionToJSON$((row$ as value_list_item_any).value$, rowMode$, context$), mode, context$)
    }
    if (this instanceof attr_scalar_list) {
        return collectionToJSON$(value$, (row$, rowMode$) => {
            const itemValue$ = (row$ as value_list_item_any).value$
            return isMdTsSourceMode$(rowMode$)
                ? requireMdTsSourceContext$(context$).valueToTs$(itemValue$)
                : plainToJSON$(itemValue$, rowMode$)
        }, mode, context$)
    }
    if (this instanceof attr_tree) return rowCollectionToJSON$(value$, mode, true, undefined, context$)
    if (this instanceof attr_table) return rowCollectionToJSON$(value$, mode, false, undefined, context$)
    if (this instanceof attr_memory) {
        const serialized$ = objectToJSON$(value$, mode, context$)
        if (serialized$ === "{}" ||
            serialized$ !== null && typeof serialized$ === "object" && !Object.keys(serialized$).length) return undefined
        return serialized$
    }
    if (this instanceof attr_persistent) return objectToJSON$(value$, mode, context$)
    if (tsMode$) return requireMdTsSourceContext$(context$).valueToTs$(value$)
    return plainToJSON$(value$, mode)
}

function isTypeValid(v: unknown, type: typeof md_root) {
    if (typeof v !== "function" || !(v as any).prototype) return false
    const v_prototype = (v as any).prototype
    return v === type || type.prototype.isPrototypeOf(v_prototype)
}
export function attrFieldGetDescriptor(this: attr_field, fieldTargetStorePath=STORE_PATH): PropertyDescriptor {
    const field$ = this
    const fieldStorage = (this as any)[STORE_PATH]
    const key = fieldStorage.name$
    const type = fieldStorage.value_type$
    const standardAttributeForm =
        (StandardAttributeMap as Record<string, {readonly attribute_form_$?: unknown}>)[key]?.attribute_form_$
    const attribute_form = this instanceof attr_event || this instanceof attr_dynamic_view
        ? null
        : this instanceof attr_standard
        ? standardAttributeForm === Ref && type !== md_persistent && !(type.prototype instanceof md_persistent)
            ? undefined
            : standardAttributeForm
        : (this.metadata_$ as any).attribute_form_$;

    return {
        get(this: any) {
            const target$ = fieldTarget$(this, fieldTargetStorePath)
            const targetStorage = target$[fieldTargetStorePath]
            const targetValue = targetStorage[key];
            // Standard identity is name-based, including inherited scalar descriptors.
            // Resolve the caption without persisting a default or naming ordinary objects.
            if (!targetValue && key in {description$: 1} && target$ instanceof attr_field) {
                const standardDescription$ = StandardAttributeMap[targetStorage.name$ as keyof typeof StandardAttributeMap]?.description$
                if (standardDescription$) return standardDescription$
            }
            if (type === md_blob || type?.prototype instanceof md_blob) {
                const value$ = targetValue instanceof BlobValue$ ? targetValue : type.adjust_value$(targetValue)
                const bound$ = value$.bind$(target$.ref$ ? persistentGuid$(target$.ref$) : undefined, field$.code$,
                    value$.version$ > 0 && target$.ref$ ? configurationRequestContext$(target$.metadata_$) : undefined)
                if (targetValue !== bound$) targetStorage[key] = bound$
                return bound$
            }
            if (targetValue !== undefined) return targetValue
            if (attribute_form === null || attribute_form === 1) return null

            if (attribute_form === Ref) {
                return type.empty_value_$
            }

            const ownerGuard$ = canonicalValueGuard$(target$, fieldTargetStorePath) ??
                (isReadonlyPersistentReceiver$(this, fieldTargetStorePath)
                    ? () => isReadonlyPersistentReceiver$(target$, fieldTargetStorePath) : undefined)
            const ownDefault$ = (value$: unknown, cache$ = true) => {
                const owned$ = ownerGuard$ ? copyRefOwnedValue$(value$, ownerGuard$) : value$
                if (cache$ || owned$ !== value$) targetStorage[key] = owned$
                return owned$
            }

            if (attribute_form) {
                const targetType$ = classToken$(target$) ? target$ : target$?.metadata_$
                const resolutionRoot$ = metadataResolutionRoot$(target$, targetType$)
                return ownDefault$(new attribute_form(
                    undefined,
                    (json?: any) => (type.adjust_value$ as (json?: any, root$?: Md_root) => any)(json, resolutionRoot$),
                ))
            }

            if(type.empty_value_$!==undefined) return ownerGuard$ ? ownDefault$(type.empty_value_$, false) : type.empty_value_$

            const targetType$ = classToken$(target$) ? target$ : target$?.metadata_$
            return ownDefault$((type.adjust_value$ as (json?: any, root$?: Md_root) => any)(
                undefined,
                metadataResolutionRoot$(target$, targetType$),
            ))

        },
        set(this: any, v) {
            const target$ = fieldTarget$(this, fieldTargetStorePath)
            // A nullable union can itself be the selected arm of a single-field object.
            const explicitNullArm$ = v === null && field$ instanceof attr_scalar_ref_union &&
                target$ instanceof md_memory_object && (target$.metadata_$ as typeof md_memory_object).single_field$ === true
            if (isReadonlyPersistentReceiver$(this, fieldTargetStorePath) || canonicalValueGuard$(target$, fieldTargetStorePath)?.()) {
                throw new Error(`Field ${key} cannot modify a canonical reference target`)
            }
            const targetType$ = classToken$(target$) ? target$ : target$?.metadata_$
            if (fieldStorage.frozen$ === true && !targetType$?.[STORE_PATH]?.conf_mode_$) {
                throw new Error(`Field ${key} is not available for modification`)
            }
            if (field$ instanceof attr_event && v !== undefined && v !== null && typeof v !== "function") {
                throw new Error(`Event field ${key} must be a function`)
            }
            if (Object.hasOwn({period_adjustment$: 1}, key) && field$ instanceof attr_standard &&
                target$ instanceof md_accounting_register && v != null) {
                v = accountingPeriodAdjustment$(Number(v), (target$.metadata_$ as typeof md_accounting_register).period_adjustment_length$)
            }
            // Only the built-in primitive normalizers prove an unchanged assignment has no side effects.
            const pureScalar$ = !classToken$(target$) && !attribute_form &&
                (v === null || typeof v !== "object" && typeof v !== "function") &&
                (type?.adjust_value$ === md_boolean.adjust_value$ || type?.adjust_value$ === md_number.adjust_value$ || type?.adjust_value$ === md_string.adjust_value$)
            if (!pureScalar$) invalidateUI?.()
            const targetStorage = target$[fieldTargetStorePath]
            const hadPrevious$ = Object.hasOwn(targetStorage, key)
            const previous$ = targetStorage[key]
            if (type === md_blob || type?.prototype instanceof md_blob) {
                const previous$ = targetStorage[key] as BlobValue$ | undefined
                v = v instanceof Blob ? (previous$ ?? new BlobValue$()).replace$(v) : type.adjust_value$(v)
                if (v.pending_data$ && type.max_length$ > 0 && v.pending_data$.size > type.max_length$) {
                    throw new Error("Blob exceeds max_length$")
                }
            } else if (field$ instanceof attr_event) {
                if (v === undefined || v === null) {
                    v = null
                }
            } else if (attribute_form === 1) { //type
                if (v === undefined || v === null) {
                    v = null
                } else {
                    const targetRoot$ = metadataResolutionRoot$(target$, targetType$)
                    if (isCharacteristicTypeField$(field$)) {
                        v = decodeCharacteristicTypeField$(field$, v, targetRoot$)
                    } else {
                        if (!classToken$(v)) v = metadataTypeByCode$(v, type, targetRoot$)
                        if (!isTypeValid(v, type)) throw new Error(`invalid type token`)
                    }
                    const valueRoot$ = metadataTypeRoot$(v)
                    const typeListItem$ = key in {value$: 1} && type === md_root &&
                        !!targetType$ && targetType$.prototype instanceof value_list_item_any
                    if (!typeListItem$) {
                        if (valueRoot$ !== md_root && targetRoot$ === md_root) {
                            targetStorage.type_resolution_root$ = valueRoot$
                        } else if (valueRoot$ !== md_root && targetRoot$ && targetRoot$ !== valueRoot$) {
                            throw new Error(`Type field ${key} cannot mix metadata roots`)
                        }
                    }
                }
            } else if (key in {default_value$: 1} && target$ instanceof attr_field && isRef$(v) &&
                (target$.value_type$ === v.metadata_$ ||
                    target$.value_type$?.prototype instanceof md_union && (target$.value_type$ as typeof md_union).types_$.includes(v.metadata_$))) {
                // Site contracts can retain a predefined default of their explicitly declared reference type.
                v = refTarget$(v as Ref<md_persistent>).ref$
            } else if (isTypedMetadataPathField$(field$)) {
                if (v === undefined || v === null) v = null
                else v = metadataPathFromJSON$(v, type, key)
            } else if (attribute_form === null) { //unknown
                if (v === undefined) v = null // both null and undefined will be deleted from store
            } else if (attribute_form === Ref) {
                if (v !== null && v !== undefined && typeof v === "object" && !(v instanceof Ref)) {
                    const canonicalRef$ = (v as {ref$?: unknown}).ref$
                    if (!(canonicalRef$ instanceof Ref)) {
                        throw new Error("Reference value must be a Ref, managed persistent target, GUID string, or compact number")
                    }
                    v = canonicalRef$
                }
                if (v instanceof Ref) {
                    if (!(v instanceof type)) throw new Error(`Reference value is not ${type.name}`)
                    if (v === refTarget$(v as Ref<md_persistent>).metadata_$.empty_value_$) v = null
                } else {
                    v = type.getRef$(v)
                    if (v === type.empty_value_$) v = null
                }
            } else if (attribute_form) {//tree
                if (v == null) v = null
                else if (!(v instanceof attribute_form)) {
                    const resolutionRoot$ = metadataResolutionRoot$(target$, targetType$)
                    v = new attribute_form(v, (json?: any) =>
                        (type.adjust_value$ as (json?: any, root$?: Md_root) => any)(json, resolutionRoot$));
                }
            } else { //
                // A false override of a true creation default must survive sparse serialization.
                const explicitFalse$ = v === false && type.empty_value_$ === false && fieldStorage.default_value$ === true
                const empty_value_$ = explicitFalse$ ? undefined : type.empty_value_$
                if (empty_value_$ !== undefined && (v === undefined || v === null || v === empty_value_$)) {
                    v = null
                } else {
                    if (type === sys_enum || type.prototype instanceof sys_enum) {
                        if (isAccountingEnumType$(type)) {
                            const members$ = Object.values(type.values_$) as sys_enum[]
                            const member$ = members$.find(item$ => item$ === v || item$.id$ === v)
                            if (!member$) throw new TypeError(`Unknown accounting enumeration value in ${key}`)
                            v = member$
                        } else if (!Object.values(type.values_$).includes(v)) v = empty_value_$
                    } else {
                        v = (type.adjust_value$ as (json?: any, root$?: Md_root) => any)(
                            v,
                            metadataResolutionRoot$(target$, targetType$),
                        );
                    }
                    if (v === empty_value_$) v = null
                }
            }
            if (v === null && !explicitNullArm$) delete targetStorage[key]
            else targetStorage[key] = v
            const afterSetStaticValue$ = classToken$(target$)
                ? (targetStorage[STR_impl_$] as {after_set_static_value_$?: (key$: string) => void} | undefined)?.after_set_static_value_$
                : undefined
            if (afterSetStaticValue$) {
                try {afterSetStaticValue$(key)}
                catch (error$) {
                    if (hadPrevious$) targetStorage[key] = previous$
                    else delete targetStorage[key]
                    throw error$
                }
            }
            if (!Object.is(previous$, targetStorage[key])) {
                if (pureScalar$) invalidateUI?.()
                if (classToken$(target$)) target$.invalidate_type_default_width_$()
                else if (targetType$ && (targetType$ === md_enum || targetType$.prototype instanceof md_enum ||
                    targetType$ === sys_enum || targetType$.prototype instanceof sys_enum)) {
                    targetType$.invalidate_type_default_width_$()
                }
                ;(targetStorage as {owner_item_version_updates_$?: Set<() => void>})
                    .owner_item_version_updates_$?.forEach(update$ => update$())
            }

        },
        enumerable: true
    }
}
