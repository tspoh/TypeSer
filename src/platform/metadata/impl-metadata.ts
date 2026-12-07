import {expandUnionMemberTypes$, isReferenceFamilyBase$} from "src/platform/metadata/reference-family";
import type {md_object, Md_boolean, Md_number, Md_object, Md_root, Md_string, Md_temporal, Md_union, sys_temporal_kind} from "src/platform/metadata/metadata";
import type {B, MdJsonInstance, MdNewResult, N, S, T} from "src/platform/types/types";
import {STORE_PATH, standardAttributeName$, STR_conf_mode_$, STR_impl_$, STR_ref_$} from "src/platform/core/constants";
import {md_characteristic_type_plan, md_persistent, metadataFieldId$, sys_characteristic_definition_ref, sys_uuid} from "src/platform/metadata/metadata";
import {isString, valuesIncludingInherited} from "src/platform/core/helpers";
import {isRef$, Ref, strictPersistentGuidForType$} from "src/platform/runtime/impl-ref";
import type {AnyStringRecord, DollarKey} from "src/platform/core/constants";
import {MAX_SAFE_NUMBER_DIGITS$, parseNumberFormat$, compileTemporalFormat$} from "src/platform/core/format";

export type MdNumberRuntimeQualifiers$ = {
    readonly digit_count$: number
    readonly factor$: number
    readonly max_value$: number
    readonly min_value$: number
    readonly precision$: number
}
type MdStringImpl = {readonly fixedChar$?: string, readonly length$: number, readonly maxLength$: number, readonly sliceEnd$?: number, readonly sliceStart$: number}
type MdTemporalState = {
    kind$: sys_temporal_kind | undefined
    formatter_$: Intl.DateTimeFormat
    edit_formatter_$: Intl.DateTimeFormat
}
type MdTemporalImpl = {
    readonly state_$: MdTemporalState
    readonly after_set_static_value_$?: (key$: string) => void
}

export function serverTemporalText$(value$: unknown, context$: string) {
    if (typeof value$ !== "string") throw new Error(`${context$} must contain a temporal string`)
    // PostgreSQL timestamp domains store UTC, but to_jsonb emits no zone suffix.
    return /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(value$) ? `${value$}Z` : value$
}

export function mdNewBoolean<Class extends Md_boolean>(this: Class, json?: any) {
    return Boolean(json) as B<Class>
}
(mdNewBoolean as any)[STR_impl_$] = function() {return {empty_value_$: false}}

export function mdNewString<Class extends Md_string>(this: Class, json?: any) {
    if ((this as Md_string) === sys_uuid) {
        if (json == null || json === "") return sys_uuid.empty_value_$ as S<Class>
        if (typeof json !== "string" || json.length !== 36 || !sys_uuid.pattern_$.test(json)) throw new Error("Expected a UUID in 8-4-4-4-12 format")
        return json.toLowerCase() as S<Class>
    }
    const impl = (this as any)[STORE_PATH]?.[STR_impl_$] as MdStringImpl | undefined
    let value = json == null ? "" : "" + json
    if(!impl) return value as S<Class>
    if(impl.length$) value = value.slice(impl.sliceStart$, impl.sliceEnd$)
    if(impl.fixedChar$ && impl.maxLength$) value = impl.fixedChar$[0].repeat(Math.max(0, impl.maxLength$ - value.length)) + value
    return value as S<Class>
}
(mdNewString as any)[STR_impl_$] = function<Class extends Md_string>(this: Class): MdStringImpl {
    const length$ = Number(this.length$) || 0
    const maxLength$ = Math.abs(length$) || 0
    return {fixedChar$: this.fixed_char$ || undefined, length$, maxLength$, sliceEnd$: length$ > 0 ? length$ : undefined, sliceStart$: length$ > 0 ? 0 : length$}
}

export function mdNewNumber<Class extends Md_number>(this: Class, json?: any) {
    let value$ = Number(json)
    if (!Number.isFinite(value$) || !value$) return 0 as N<Class>
    const impl = (this as any)[STORE_PATH]?.[STR_impl_$] as MdNumberRuntimeQualifiers$ | undefined
    if (!impl) return value$ as N<Class>
    if (value$ > impl.max_value$) value$ = impl.max_value$
    if (value$ < impl.min_value$) value$ = impl.min_value$
    if (!impl.precision$) return Math.trunc(value$) as N<Class>
    // Truncate the canonical decimal value, not a binary product near an integer boundary.
    // Returning values already at the declared scale also keeps copy/JSON hydration idempotent.
    const [mantissa$, exponent$ = "0"] = String(Math.abs(value$)).split("e")
    const [integer$, fraction$ = ""] = mantissa$.split(".")
    const discardedDigits$ = fraction$.length - Number(exponent$) - impl.precision$
    if (discardedDigits$ <= 0) return value$ as N<Class>
    const digits$ = integer$ + fraction$
    const retainedDigits$ = digits$.slice(0, Math.max(0, digits$.length - discardedDigits$)) || "0"
    return Number(`${value$ < 0 ? "-" : ""}${retainedDigits$}e-${impl.precision$}`) as N<Class>
}

/** Validate before scalar adjustment can turn fractional/non-finite spec values into integers/defaults. */
export function validateNumberQualifier$(value$: unknown, qualifier$: string, context$: string): void {
    if (value$ === undefined) return
    if (typeof value$ !== "number" || !Number.isInteger(value$) || value$ < 0) {
        throw new Error(`${qualifier$} must be a finite non-negative integer: ${context$}`)
    }
    if (value$ > MAX_SAFE_NUMBER_DIGITS$) {
        throw new Error(`${qualifier$.slice(0, -1)} > ${MAX_SAFE_NUMBER_DIGITS$}: ${context$}`)
    }
}

export function effectiveNumberQualifiers$(type$: Md_number) {
    const {digit_count$ = 0, precision$ = 0} = type$
    validateNumberQualifier$(digit_count$, "digit_count$", type$.name)
    validateNumberQualifier$(precision$, "precision$", type$.name)
    if (!digit_count$) return {digit_count$: 10, precision$: 0}
    if (precision$ > digit_count$) throw new Error(`precision > digit_count: ${type$.name}`)
    return {digit_count$, precision$}
}

function compileNumberRuntimeQualifiers$<Class extends Md_number>(this: Class): MdNumberRuntimeQualifiers$ {
    parseNumberFormat$(this.format$)
    parseNumberFormat$(this.edit_format$)
    const {digit_count$, precision$} = effectiveNumberQualifiers$(this)
    let {max_value$, min_value$} = this
    const factor$ = 10 ** precision$
    const integerNines$ = "9".repeat(digit_count$ - precision$)
    const computedMax$ = Number(integerNines$ + (precision$ ? "." + "9".repeat(precision$) : ""))
    max_value$ = (max_value$ == null || max_value$ > computedMax$) ? computedMax$ : max_value$
    min_value$ = (min_value$ == null || min_value$ < -computedMax$) ? -computedMax$ : min_value$
    return {digit_count$, factor$, max_value$, min_value$, precision$}
}
(mdNewNumber as any)[STR_impl_$] = compileNumberRuntimeQualifiers$

/** Returns the same normalized qualifiers used by mdNewNumber; it never invents a parallel width-only normalization. */
export function numberRuntimeQualifiers$(type$: Md_number): MdNumberRuntimeQualifiers$ {
    return (type$ as any)[STORE_PATH]?.[STR_impl_$] as MdNumberRuntimeQualifiers$ | undefined
        ?? compileNumberRuntimeQualifiers$.call(type$)
}

const allImmutableDates = new Map<number, Date>()
const emptyImmutableDateTime = new Date("0001-01-01T00:00:00Z").getTime()

function getImmutableDateInstance(json?: any, kind$: sys_temporal_kind | undefined = undefined) {
    // Immutable Dates are proxies without Date's internal slot. Copy their instant explicitly;
    // new Date(proxy) parses a local display string and can change early years or precision.
    let value = json instanceof Date ? new Date(json.getTime()) : json ? new Date(json) : new Date(emptyImmutableDateTime)
    let time = value.getTime()
    if(isNaN(time) || time < emptyImmutableDateTime) time = emptyImmutableDateTime
    const kinds$ = kind$?.metadata_$.values_$
    if(kind$ === undefined || kind$ !== kinds$?.timestamp$) {
        value = new Date(time)
        if(kind$ !== undefined && kind$ === kinds$?.time$) value.setUTCFullYear(1, 0, 1)
        if(kind$ !== undefined && kind$ === kinds$?.month$) value.setUTCDate(1)
        if(kind$ !== undefined && kind$ === kinds$?.quarter$) value.setUTCMonth((value.getUTCMonth() / 3 | 0) * 3, 1)
        if(kind$ !== undefined && kind$ === kinds$?.year$) value.setUTCMonth(0, 1)
        if(kind$ !== undefined && kind$ !== kinds$?.time$ && kind$ !== kinds$?.date_time$) value.setUTCHours(0, 0, 0, 0)
        value.setUTCMilliseconds(0)
        time = value.getTime()
    }
    let result = allImmutableDates.get(time)
    if(!result) {
        result = new Proxy(new Date(time), {
            get(target, prop) {if(isString(prop) && typeof (target as any)[prop] === "function") return prop.startsWith("set") ? () => target.getTime() : (target as any)[prop].bind(target); return (target as any)[prop]},
            set() {return false},
        })
        allImmutableDates.set(time, result)
    }
    return result
}

export function mdNewTemporal<Class extends Md_temporal>(this: Class, json?: any) {
    const impl = (this as any)[STORE_PATH]?.[STR_impl_$] as MdTemporalImpl | undefined
    return getImmutableDateInstance(json, impl?.state_$.kind$) as T<Class>
}
(mdNewTemporal as any)[STR_impl_$] = function<Class extends Md_temporal>(this: Class): MdTemporalImpl {
    const state$ = {} as MdTemporalState
    const refresh$ = () => {
        const kind$ = this.mode$
        const formatter_$ = compileTemporalFormat$(this, this.format$).formatter$
        const edit_formatter_$ = compileTemporalFormat$(this, this.edit_format$, true).formatter$
        Object.assign(state$, {kind$, formatter_$, edit_formatter_$})
    }
    refresh$()
    const confMode$ = __IS_DEV__ && !!(this as any)[STORE_PATH]?.[STR_conf_mode_$]
    if (!confMode$) Object.freeze(state$)
    return {
        state_$: state$,
        after_set_static_value_$: confMode$ ? key$ => {
            if (key$ in {mode$: 1, format$: 1, edit_format$: 1}) refresh$()
        } : undefined,
    }
}

/** The format object owns its JSON enum adapter; runtime values stay canonical sys_enum instances. */
export function mdNewTemporalFormat$<Class extends Md_object>(this: Class, json?: InstanceType<Class> | MdJsonInstance<InstanceType<Class>>, resolutionRoot$?: Md_root): InstanceType<Class> {
    if (json == null || json instanceof this) return mdNewInstance.call(this, json, resolutionRoot$) as InstanceType<Class>
    const normalized$ = {...json} as Record<string, unknown>
    for (const [key$, value$] of Object.entries(normalized$)) {
        const field$ = this.fields_$[key$ as DollarKey] ?? valuesIncludingInherited(this.fields_$).find(field$ => field$.code$ === Number(key$))
        if (!field$ || field$.name$ in {locale$: 1, hour12$: 1} || value$ == null) continue
        const choices$ = field$.value_type$?.values_$
        if (!choices$ || Object.values(choices$).includes(value$ as md_object)) continue
        const id$ = typeof value$ === "object" ? (value$ as {id$?: unknown}).id$ : undefined
        const canonical$ = Object.values(choices$).find(choice$ => (choice$ as md_object & {id$: number}).id$ === id$)
        if (!canonical$) throw new Error(`Invalid temporal format component: ${key$}`)
        normalized$[key$] = canonical$
    }
    return mdNewInstance.call(this, normalized$ as MdJsonInstance<InstanceType<Class>>, resolutionRoot$) as InstanceType<Class>
}

export function mdNewInstance<Class extends Md_object>(
    this: Class,
    json?: InstanceType<Class> | MdJsonInstance<InstanceType<Class>>,
    resolutionRoot$?: Md_root,
): InstanceType<Class> {
    if (json instanceof this) return json as InstanceType<Class>
    const metadata$ = (json as {metadata_$?: Md_root} | undefined)?.metadata_$
    if (metadata$ && (metadata$ === this || metadata$.prototype instanceof this)) {
        return json as InstanceType<Class>
    }
    const result$ = new this() as InstanceType<Class>
    if (resolutionRoot$) (result$ as any)[STORE_PATH].type_resolution_root$ = resolutionRoot$
    if (json == null) return result$
    for (const jsonKey$ in json) {
        let fieldName$: string | undefined = jsonKey$
        if (/^-?[0-9]+$/.test(jsonKey$)) {
            fieldName$ = undefined
            const id$ = Number(jsonKey$)
            if (!Number.isSafeInteger(id$) || id$ === 0) throw new Error(`Invalid numeric field id ${String(jsonKey$)}`)
            if (id$ < 0) {
                fieldName$ = standardAttributeName$(id$, this.fields_$)
            } else {
                for (const name$ in this.fields_$) {
                    if (this.fields_$[name$ as DollarKey].code$ !== id$) continue
                    fieldName$ = name$
                    break
                }
            }
            if (!fieldName$) {
                throw new Error(`Unknown numeric field id ${String(jsonKey$)} for ${String(this.name$)}`)
            }
            const persistentFieldWithoutDescriptor$ = fieldName$ in {ref$: 1, version$: 1}
            const field$ = this.fields_$[fieldName$ as DollarKey]
            if ((!field$ && !persistentFieldWithoutDescriptor$) || field$ && metadataFieldId$(field$) !== id$) {
                throw new Error(`Unknown numeric field id ${String(jsonKey$)} for ${String(this.name$)}`)
            }
        }
        const value$ = (json as AnyStringRecord)[jsonKey$]
        if (fieldName$ in {ref$: 1} && typeof (this as AnyStringRecord).getRef$ === "function") {
            ;(result$ as any)[STORE_PATH][STR_ref_$] = (this as AnyStringRecord).getRef$(value$)
            continue
        }
        if (fieldName$ in {version$: 1}) {
            ;(result$ as any)[STORE_PATH][fieldName$] = value$
            continue
        }
        ;(result$ as AnyStringRecord)[fieldName$] = value$
    }
    return result$
}

export function mdNewUnion<Class extends Md_union>(this: Class, json?: any, resolutionRoot$?: Md_root): MdNewResult<Class> {
    if ((this as Md_union) === sys_characteristic_definition_ref && json != null) {
        const ref$ = isRef$(json) ? json : undefined
        const guid$ = ref$ ? ref$.ref_guid_$ : json
        if (typeof guid$ !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(guid$)) {
            throw new Error("Characteristic definition must be a canonical UUID or typed reference")
        }
        const type$ = ref$ ? ref$.metadata_$ : unionReferenceTypeByCode$(this, parseInt(guid$.slice(-4), 16), resolutionRoot$)
        if (!type$ || !(type$.prototype instanceof md_characteristic_type_plan) || !unionAllowsReferenceType$(this, type$, resolutionRoot$)) {
            throw new Error("Characteristic definition must reference a concrete characteristic type plan")
        }
        const plan$ = type$ as typeof md_characteristic_type_plan
        return plan$.getRef$(strictPersistentGuidForType$(plan$, guid$, "Characteristic definition")) as MdNewResult<Class>
    }
    if (json instanceof Ref) {
        const type$ = (json as {metadata_$?: Md_root}).metadata_$
        return (type$ && unionAllowsReferenceType$(this, type$, resolutionRoot$) ? json : null) as MdNewResult<Class>
    }
    if (typeof json === "number" && !this.type_number_$ && this.types_refs_$?.length) {
        throw new Error("Compact reference number is not supported for reference union")
    }
    if (Array.isArray(json) && json.length === 2) {
        const value$ = json[1]
        if (json[0] === 0 && typeof value$ === "string") {
            const hex$ = value$.replaceAll("-", "").toLowerCase()
            if (!/^[0-9a-f]{32}$/.test(hex$)) return null as MdNewResult<Class>
            const typeCode$ = parseInt(hex$.slice(-4), 16)
            const type$ = unionReferenceTypeByCode$(this, typeCode$, resolutionRoot$)
            return (type$?.getRef$(value$) ?? null) as MdNewResult<Class>
        }
        if (json[0] === 1) return (this.type_boolean_$?.adjust_value$(value$) ?? null) as MdNewResult<Class>
        if (json[0] === 2) return (this.type_number_$?.adjust_value$(value$) ?? null) as MdNewResult<Class>
        if (json[0] === 3) return (this.type_string_$?.adjust_value$(value$) ?? null) as MdNewResult<Class>
        if (json[0] === 4) return (this.type_temporal_$?.adjust_value$(value$) ?? null) as MdNewResult<Class>
        return null as MdNewResult<Class>
    }
    if (typeof json === "string" && !this.type_string_$ && this.types_refs_$?.length) {
        const hex$ = json.replaceAll("-", "").toLowerCase()
        if (!/^[0-9a-f]{32}$/.test(hex$)) return null as MdNewResult<Class>
        const typeCode$ = parseInt(hex$.slice(-4), 16)
        const type$ = unionReferenceTypeByCode$(this, typeCode$, resolutionRoot$)
        return (type$?.getRef$(json) ?? null) as MdNewResult<Class>
    }
    if (json && typeof json === "object") {
        const type$ = json.metadata_$ as Md_root | undefined
        if (type$ && unionAllowsReferenceType$(this, type$, resolutionRoot$)) {
            return (json as {ref$?: unknown}).ref$ as MdNewResult<Class>
        }
    }
    const type = mdUnionSelectType(this, json)
    return (type ? type.adjust_value$(json) : null) as MdNewResult<Class>
}

function unionAllowsReferenceType$(union$: Md_union, type$: Md_root, resolutionRoot$?: Md_root): boolean {
    return type$.prototype instanceof md_persistent && expandUnionMemberTypes$(union$, resolutionRoot$, type$).includes(type$)
}

export function unionReferenceTypeByCode$(union$: Md_union, typeCode$: number, resolutionRoot$?: Md_root) {
    let result$: typeof md_persistent | null = null
    for (const member$ of expandUnionMemberTypes$(union$, resolutionRoot$)) {
        if (!(member$.prototype instanceof md_persistent) || isReferenceFamilyBase$(member$) ||
            (member$.code$ & 0xffff) !== typeCode$) continue
        if (result$ && result$ !== member$) {
            throw new Error("Ambiguous reference type code " + typeCode$.toString(16).padStart(4, "0"))
        }
        result$ = member$ as typeof md_persistent
    }
    return result$
}

export function mdFormatUnion$(this: Md_union, value$: unknown): string {
    if (value$ == null) return ""
    const type$ = mdUnionSelectType(this, value$)
    return type$ ? type$.format_value_$(value$) : String(value$)
}

export function mdAlignUnion$(this: Md_union, value$: unknown): "left" | "center" | "right" {
    const type$ = mdUnionSelectType(this, value$) ?? (this.types_$.length === 1 ? this.types_$[0] : undefined)
    return type$?.horizontal_align_value_$(value$) ?? "left"
}

function mdUnionSelectType(union: Md_union, json: any): Md_root | null {
    if(json === null || json === undefined) return null
    if(typeof json === "boolean") return union.type_boolean_$ ?? null
    if(typeof json === "number") return union.type_number_$ ?? null
    if(typeof json === "string") return union.type_string_$ ?? null
    if(json instanceof Date) return union.type_temporal_$ ?? null
    if(typeof json === "object") {
        const type = json.metadata_$ as Md_root | undefined
        const memoryTypes = union.type_memory_object_$ as readonly Md_root[]
        if(type && memoryTypes.includes(type)) return type
        for(const allowedType of memoryTypes) if(json instanceof allowedType) return allowedType
    }
    return null
}
