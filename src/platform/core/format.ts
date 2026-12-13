import type {Md_temporal, sys_temporal_format, sys_temporal_format_component, sys_temporal_kind} from "src/platform/metadata/metadata";
import {STORE_PATH, STR_impl_$} from "src/platform/core/constants";

export const MAX_SAFE_NUMBER_DIGITS$ = 15

/** Parsed R1 number presentation. The external keys are deliberately not metadata keys. */
export type NumberFormat$ = {
    group_separator$: string
    decimal_separator$: string
    presentation_of_zero$?: string
}

export function parseNumberFormat$(source$: string = ""): NumberFormat$ {
    const result$: NumberFormat$ = {group_separator$: ",", decimal_separator$: "."}
    const seen$ = new Set<string>()
    let position$ = 0
    while (position$ < source$.length) {
        while (/\s/.test(source$[position$] ?? "") && position$ < source$.length) position$++
        if (position$ === source$.length) break
        const key$ = /^[A-Za-z]+/.exec(source$.slice(position$))?.[0]
        if (!key$ || !["group", "decimal", "zero"].includes(key$)) throw new Error(`Unknown number format parameter at ${position$}: ${source$}`)
        if (seen$.has(key$)) throw new Error(`Duplicate number format parameter: ${key$}`)
        seen$.add(key$)
        position$ += key$.length
        while (/\s/.test(source$[position$] ?? "") && position$ < source$.length) position$++
        if (source$[position$++] !== "=") throw new Error(`Expected '=' after ${key$}`)
        while (/\s/.test(source$[position$] ?? "") && position$ < source$.length) position$++
        const quote$ = source$[position$++]
        if (quote$ !== "'" && quote$ !== '"') throw new Error(`Expected quoted value for ${key$}`)
        let value$ = ""
        let closed$ = false
        while (position$ < source$.length) {
            const char$ = source$[position$++]
            if (char$ !== quote$) value$ += char$
            else if (source$[position$] === quote$) {value$ += quote$; position$++}
            else {closed$ = true; break}
        }
        if (!closed$) throw new Error(`Unterminated number format value: ${key$}`)
        if (key$ === "group") result$.group_separator$ = value$
        else if (key$ === "decimal") result$.decimal_separator$ = value$
        else result$.presentation_of_zero$ = value$
        while (/\s/.test(source$[position$] ?? "") && position$ < source$.length) position$++
        if (position$ < source$.length && source$[position$++] !== ";") throw new Error(`Expected ';' after ${key$}`)
    }
    const {group_separator$, decimal_separator$} = result$
    if (group_separator$.length > 1 || /[0-9+\-\r\n\t]/.test(group_separator$)) throw new Error("Invalid number group separator")
    if (decimal_separator$.length !== 1 || /[0-9+\-\s]/.test(decimal_separator$)) throw new Error("Invalid number decimal separator")
    if (group_separator$ === decimal_separator$) throw new Error("Number separators must differ")
    return result$
}

/** Fixed scale from the canonical decimal wire value, with PostgreSQL numeric tie rounding. */
export function numberFixedText$(value$: number, precision$: number): string {
    if (!Number.isFinite(value$)) throw new Error("Cannot format a non-finite number")
    if (!Number.isInteger(precision$) || precision$ < 0 || precision$ > MAX_SAFE_NUMBER_DIGITS$) throw new Error("Invalid number precision")
    const [mantissa$, exponent$ = "0"] = String(Math.abs(value$)).toLowerCase().split("e")
    const [integer$, fraction$ = ""] = mantissa$.split(".")
    const coefficient$ = BigInt(integer$ + fraction$)
    const shift$ = Number(exponent$) - fraction$.length + precision$
    let scaled$: bigint
    if (shift$ >= 0) scaled$ = coefficient$ * 10n ** BigInt(shift$)
    else {
        const divisor$ = 10n ** BigInt(-shift$)
        scaled$ = coefficient$ / divisor$ + (coefficient$ % divisor$ * 2n >= divisor$ ? 1n : 0n)
    }
    const digits$ = String(scaled$).padStart(precision$ + 1, "0")
    return `${value$ < 0 ? "-" : ""}${precision$
        ? digits$.slice(0, -precision$) + "." + digits$.slice(-precision$)
        : digits$}`
}

export function formatNumber$(value$: number, precision$: number, format$: NumberFormat$): string {
    const [integer$, fraction$] = numberFixedText$(value$, precision$).split(".")
    if (value$ === 0 && format$.presentation_of_zero$ !== undefined) return format$.presentation_of_zero$
    const grouped$ = integer$.replace(/\B(?=(\d{3})+(?!\d))/g, () => format$.group_separator$)
    return grouped$ + (fraction$ === undefined ? "" : format$.decimal_separator$ + fraction$)
}

/** Strict draft parsing: separators are literal and every pasted group contains three digits. */
export function parseNumberInput$(text$: string, format$: NumberFormat$, qualifiers$: {digits$: number; precision$: number; unsigned$: boolean}): number {
    let source$ = text$.trim()
    if (!source$) throw new Error("Enter a number")
    if (format$.presentation_of_zero$ && source$ === format$.presentation_of_zero$) return 0
    const negative$ = source$.startsWith("-")
    if (/^[+-]/.test(source$)) source$ = source$.slice(1)
    if (negative$ && qualifiers$.unsigned$) throw new Error("Enter a nonnegative number")
    const parts$ = source$.split(format$.decimal_separator$)
    if (parts$.length > 2 || parts$.length === 2 && !parts$[1]) throw new Error("Complete the decimal value")
    let integer$ = parts$[0]
    if (format$.group_separator$ && integer$.includes(format$.group_separator$)) {
        const groups$ = integer$.split(format$.group_separator$)
        if (!/^[0-9]{1,3}$/.test(groups$[0]) || groups$.slice(1).some(group$ => !/^[0-9]{3}$/.test(group$))) throw new Error("Use complete groups of three digits")
        integer$ = groups$.join("")
    }
    const fraction$ = parts$[1] ?? ""
    if (!/^[0-9]+$/.test(integer$) || fraction$ && !/^[0-9]+$/.test(fraction$)) throw new Error("Enter a number using the configured separators")
    integer$ = integer$.replace(/^0+(?=[0-9])/, "")
    if (fraction$.length > qualifiers$.precision$) throw new Error(`Use at most ${qualifiers$.precision$} decimal places`)
    if ((integer$ === "0" ? 0 : integer$.length) + qualifiers$.precision$ > qualifiers$.digits$) throw new Error("The number exceeds the field's digit limit")
    const value$ = Number(`${negative$ ? "-" : ""}${integer$}${fraction$ ? "." + fraction$ : ""}`)
    if (!Number.isFinite(value$)) throw new Error("Enter a finite number")
    return value$
}

export type TemporalFormatRuntime$ = {
    readonly kind$: ReturnType<typeof temporalKind$>
    readonly iso$: boolean
    readonly formatter$: Intl.DateTimeFormat
}

type CachedTemporalImpl$ = {
    readonly state_$: {
        readonly formatter_$: Intl.DateTimeFormat
        readonly edit_formatter_$: Intl.DateTimeFormat
    }
}

export function temporalKind$(type$: Md_temporal): sys_temporal_kind | undefined {
    return type$.mode$ as sys_temporal_kind | undefined
}

function component$(value$: sys_temporal_format_component | undefined): sys_temporal_format_component | null {
    if (!value$) return null
    const options$ = value$.metadata_$.values_$
    if (value$ === options$.auto$ || value$ === value$.metadata_$.empty_value_$) return null
    if (value$ === options$.omit$ || value$ === options$.numeric$ || value$ === options$.two_digit$ ||
        value$ === options$.short$ || value$ === options$.long$ || value$ === options$.narrow$) return value$
    throw new Error("Unknown temporal format component")
}

function intlComponent$(value$: sys_temporal_format_component): Intl.DateTimeFormatOptions["month"] | undefined {
    const options$ = value$.metadata_$.values_$
    if (value$ === options$.omit$) return undefined
    if (value$ === options$.numeric$) return "numeric"
    if (value$ === options$.two_digit$) return "2-digit"
    if (value$ === options$.short$) return "short"
    if (value$ === options$.long$) return "long"
    if (value$ === options$.narrow$) return "narrow"
    throw new Error("Unknown temporal format component")
}

/** Semantic Auto check shared by the formatter and its consumers; materialized Auto may be an empty object. */
export function isTemporalFormatAuto$(format$: sys_temporal_format | undefined): boolean {
    const supplied$ = [format$?.year$, format$?.month$, format$?.day$, format$?.hour$, format$?.minute$, format$?.second$]
    return !format$?.locale$ && format$?.hour12$ == null && supplied$.every(value$ => component$(value$) === null)
}

export function compileTemporalFormat$(type$: Md_temporal, format$: sys_temporal_format | undefined, editing$ = false): TemporalFormatRuntime$ {
    const kind$ = temporalKind$(type$)
    const supplied$ = {year: component$(format$?.year$), month: component$(format$?.month$), day: component$(format$?.day$), hour: component$(format$?.hour$), minute: component$(format$?.minute$), second: component$(format$?.second$)}
    const auto$ = isTemporalFormatAuto$(format$)
    const kinds$ = kind$?.metadata_$.values_$
    const iso$ = kind$ !== undefined && kind$ === kinds$?.timestamp$ && auto$
    const date$ = kind$ === undefined || kind$ !== kinds$?.time$
    const clock$ = kind$ === undefined || kind$ === kinds$?.date_time$ ||
        kind$ === kinds$?.time$ || kind$ === kinds$?.timestamp$
    const options$: Intl.DateTimeFormatOptions = {calendar: "gregory", numberingSystem: "latn", timeZone: "UTC"}
    const yearOnly$ = kind$ !== undefined && kind$ === kinds$?.year$
    const quarter$ = kind$ !== undefined && kind$ === kinds$?.quarter$
    const monthOnly$ = kind$ !== undefined && kind$ === kinds$?.month$
    const defaults$: Intl.DateTimeFormatOptions = {
        year: date$ ? "numeric" : undefined,
        month: date$ && !yearOnly$ && !quarter$ ? "2-digit" : undefined,
        day: date$ && !yearOnly$ && !quarter$ && !monthOnly$ ? "2-digit" : undefined,
        hour: clock$ ? "2-digit" : undefined, minute: clock$ ? "2-digit" : undefined, second: clock$ ? "2-digit" : undefined,
    }
    let visibleComponent$ = false
    for (const key$ of ["year", "month", "day", "hour", "minute", "second"] as const) {
        const component$ = supplied$[key$]
        const componentValues$ = component$?.metadata_$.values_$
        if (component$ !== null && component$ !== componentValues$?.omit$ && defaults$[key$] === undefined) {
            throw new Error(`${key$} is not available for ${kind$?.description$ || "Date and time"}`)
        }
        if (component$ === componentValues$?.short$ || component$ === componentValues$?.long$ || component$ === componentValues$?.narrow$) {
            if (key$ !== "month") throw new Error(`Text ${key$} formatting is not supported`)
            if (editing$ && component$ === componentValues$?.narrow$) throw new Error("Narrow month names are ambiguous for editing")
        }
        const value$ = component$ === null ? defaults$[key$] : intlComponent$(component$)
        if (key$ === "month") options$.month = value$
        else options$[key$] = value$ as "numeric" | "2-digit" | undefined
        if (value$ !== undefined) visibleComponent$ = true
    }
    if (!visibleComponent$) throw new Error("Temporal format must show at least one component")
    if (format$?.hour12$ != null) options$.hour12 = format$.hour12$
    const yearValues$ = supplied$.year?.metadata_$.values_$
    if (editing$ && supplied$.year === yearValues$?.two_digit$) throw new Error("Editing requires a full year")
    if (kind$ === kinds$?.timestamp$ && options$.second) options$.fractionalSecondDigits = 3
    const formatter$ = new Intl.DateTimeFormat(format$?.locale$ || "en-US", options$)
    return {kind$, iso$, formatter$}
}

export function temporalFormat$(type$: Md_temporal, format$: sys_temporal_format | undefined, editing$ = false): TemporalFormatRuntime$ {
    const kind$ = temporalKind$(type$)
    const auto$ = isTemporalFormatAuto$(format$)
    const iso$ = kind$ !== undefined && kind$ === kind$.metadata_$.values_$.timestamp$ && auto$
    const ownFormat$ = editing$ ? format$ === type$.edit_format$ : format$ === type$.format$
    const impl$ = ownFormat$
        ? (type$ as unknown as {[STORE_PATH]?: {[STR_impl_$]?: CachedTemporalImpl$}})[STORE_PATH]?.[STR_impl_$]
        : undefined
    const cached$ = editing$ ? impl$?.state_$.edit_formatter_$ : impl$?.state_$.formatter_$
    return cached$ ? {kind$, iso$, formatter$: cached$} : compileTemporalFormat$(type$, format$, editing$)
}

export function formatTemporal$(value$: Date, type$: Md_temporal, editing$: boolean | "table" = false): string {
    if (!(value$ instanceof Date) || !Number.isFinite(value$.getTime())) throw new Error("Invalid temporal value")
    if (value$.getTime() === type$.empty_value_$!.getTime()) return ""
    const {kind$, iso$, formatter$} = temporalFormat$(type$, editing$ === true ? type$.edit_format$ : type$.format$, editing$ === true)
    if (iso$ && editing$ !== "table") return new Date(value$.getTime()).toISOString()
    const text$ = iso$ && editing$ === "table" && !value$.getUTCMilliseconds()
        ? formatter$.formatToParts(value$.getTime()).filter((part$, index$, parts$) =>
            part$.type !== "fractionalSecond" && !(part$.type === "literal" && parts$[index$ + 1]?.type === "fractionalSecond")).map(part$ => part$.value).join("")
        : formatter$.format(value$.getTime())
    return kind$ !== undefined && kind$ === kind$.metadata_$.values_$.quarter$ ? `Q${Math.floor(value$.getUTCMonth() / 3) + 1} ${text$}` : text$
}

function regexLiteral$(text$: string) {
    return text$.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*")
}

/** Parses only the selected presentation, preserving any hidden components of an existing value. */
export function parseTemporalInput$(text$: string, type$: Md_temporal, previous$?: Date, format$ = type$.edit_format$): Date {
    if (!text$.trim()) return type$.adjust_value$()
    const {kind$, iso$, formatter$} = temporalFormat$(type$, format$, true)
    if (iso$) {
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(text$)) throw new Error("Expected UTC timestamp: YYYY-MM-DDTHH:mm:ss.sssZ")
        const result$ = new Date(text$)
        if (!Number.isFinite(result$.getTime()) || result$.toISOString() !== text$) throw new Error("Invalid UTC timestamp")
        return type$.adjust_value$(result$)
    }
    const parts$ = formatter$.formatToParts(Date.UTC(2006, 10, 23, 17, 48, 59, 123))
    const captured$: (string | sys_temporal_kind)[] = []
    let regex$ = "^"
    const quarter$ = kind$ !== undefined && kind$ === kind$.metadata_$.values_$.quarter$
    if (quarter$) {regex$ += "Q([1-4])\\s+"; captured$.push(kind$)}
    for (const part$ of parts$) {
        if (part$.type === "literal") regex$ += regexLiteral$(part$.value)
        else {
            captured$.push(part$.type)
            regex$ += /^(year|day|hour|minute|second|fractionalSecond)$/.test(part$.type) || part$.type === "month" && /^\d+$/.test(part$.value) ? "(\\d{1,4})" : "(.+?)"
        }
    }
    const match$ = new RegExp(regex$ + "$", "iu").exec(text$.trim())
    if (!match$) throw new Error(`Expected date/time like ${quarter$ ? "Q4 " : ""}${formatter$.format(Date.UTC(2006, 10, 23, 17, 48, 59, 123))}`)
    const values$ = new Map(captured$.map((key$, index$) => [key$, match$[index$ + 1]]))
    const base$ = previous$ && previous$.getTime() !== type$.empty_value_$!.getTime() ? new Date(previous$.getTime()) : new Date(Date.UTC(2000, 0, 1))
    const year$ = values$.has("year") ? Number(values$.get("year")) : base$.getUTCFullYear()
    if (formatter$.resolvedOptions().year === "2-digit" && values$.has("year")) throw new Error("Editing requires a full year")
    let month$ = quarter$ && values$.has(kind$) ? (Number(values$.get(kind$)) - 1) * 3 + 1 : base$.getUTCMonth() + 1
    if (values$.has("month")) {
        const monthText$ = values$.get("month")!
        if (/^\d+$/.test(monthText$)) month$ = Number(monthText$)
        else {
            const months$ = Array.from({length: 12}, (_, index$) => formatter$.formatToParts(Date.UTC(2006, index$, 23, 17, 48, 59)).find(part$ => part$.type === "month")!.value)
            month$ = months$.findIndex(name$ => name$.toLocaleLowerCase() === monthText$.toLocaleLowerCase()) + 1
        }
    }
    const day$ = values$.has("day") ? Number(values$.get("day")) : base$.getUTCDate()
    let hour$ = values$.has("hour") ? Number(values$.get("hour")) : base$.getUTCHours()
    if (values$.has("dayPeriod")) {
        const cycle$ = formatter$.resolvedOptions().hourCycle
        if (hour$ < (cycle$ === "h11" ? 0 : 1) || hour$ > (cycle$ === "h11" ? 11 : 12)) throw new Error("Invalid 12-hour time")
        const periods$ = [0, 13].map(hour$ => formatter$.formatToParts(Date.UTC(2006, 10, 23, hour$)).find(part$ => part$.type === "dayPeriod")!.value.toLocaleLowerCase())
        const period$ = periods$.indexOf(values$.get("dayPeriod")!.toLocaleLowerCase())
        if (period$ < 0) throw new Error("Invalid AM/PM value")
        hour$ = hour$ % 12 + period$ * 12
    } else if (formatter$.resolvedOptions().hourCycle === "h24" && hour$ === 24) hour$ = 0
    const minute$ = values$.has("minute") ? Number(values$.get("minute")) : base$.getUTCMinutes()
    const second$ = values$.has("second") ? Number(values$.get("second")) : base$.getUTCSeconds()
    const millis$ = values$.has("fractionalSecond") ? Number(values$.get("fractionalSecond")!.padEnd(3, "0")) : base$.getUTCMilliseconds()
    if (year$ < 1 || year$ > 9999 || month$ < 1 || month$ > 12 || day$ < 1 || day$ > 31 || hour$ < 0 || hour$ > 23 || minute$ > 59 || second$ > 59 || millis$ > 999) throw new Error("Date/time components are out of range")
    const result$ = new Date(0)
    result$.setUTCFullYear(year$, month$ - 1, day$)
    result$.setUTCHours(hour$, minute$, second$, millis$)
    if (result$.getUTCMonth() !== month$ - 1 || result$.getUTCDate() !== day$) throw new Error("Invalid calendar date")
    return type$.adjust_value$(result$)
}
