import {attr_memory, attr_scalar_ref_union, md_object, md_scalar_ref_union, md_temporal, registerType, sys_enum, sys_temporal_kind} from "src/platform/metadata/metadata"
import type {MdModelClassSpec, SpecFields, SpecValues} from "src/platform/types/types"

// These date-only descriptors belong to client form state.
class standard_period_day extends md_temporal {
    static spec_$ = /* @__PURE__ */ registerType(this, {staticFieldValues$: () => ({mode$: sys_temporal_kind.date$})})
}
class standard_period_bound extends md_scalar_ref_union {
    static spec_$ = /* @__PURE__ */ registerType(this, {types$: () => [standard_period_day]})
}

export class sys_standard_period_variant extends sys_enum {
    declare static readonly values_$: Readonly<Record<string, sys_standard_period_variant>>
    declare static readonly custom$: sys_standard_period_variant
    declare static readonly today$: sys_standard_period_variant
    declare static readonly this_week$: sys_standard_period_variant
    declare static readonly this_ten_days$: sys_standard_period_variant
    declare static readonly this_month$: sys_standard_period_variant
    declare static readonly this_quarter$: sys_standard_period_variant
    declare static readonly this_half_year$: sys_standard_period_variant
    declare static readonly this_year$: sys_standard_period_variant
    declare static readonly yesterday$: sys_standard_period_variant
    declare static readonly last_week$: sys_standard_period_variant
    declare static readonly last_ten_days$: sys_standard_period_variant
    declare static readonly last_month$: sys_standard_period_variant
    declare static readonly last_quarter$: sys_standard_period_variant
    declare static readonly last_half_year$: sys_standard_period_variant
    declare static readonly last_year$: sys_standard_period_variant
    declare static readonly tomorrow$: sys_standard_period_variant
    declare static readonly next_week$: sys_standard_period_variant
    declare static readonly next_ten_days$: sys_standard_period_variant
    declare static readonly next_month$: sys_standard_period_variant
    declare static readonly next_quarter$: sys_standard_period_variant
    declare static readonly next_half_year$: sys_standard_period_variant
    declare static readonly next_year$: sys_standard_period_variant
    declare static readonly from_beginning_of_this_week$: sys_standard_period_variant
    declare static readonly from_beginning_of_this_ten_days$: sys_standard_period_variant
    declare static readonly from_beginning_of_this_month$: sys_standard_period_variant
    declare static readonly from_beginning_of_this_quarter$: sys_standard_period_variant
    declare static readonly from_beginning_of_this_half_year$: sys_standard_period_variant
    declare static readonly from_beginning_of_this_year$: sys_standard_period_variant
    declare static readonly last_7_days$: sys_standard_period_variant
    declare static readonly last_30_days$: sys_standard_period_variant
    static spec_$ = /* @__PURE__ */ registerType(this, {
        values$: () => ({
            custom$: {id$: 0, description$: "Custom"},
            today$: {id$: 1, description$: "Today"},
            this_week$: {id$: 2, description$: "This week"},
            this_ten_days$: {id$: 3, description$: "This ten-day period"},
            this_month$: {id$: 4, description$: "This month"},
            this_quarter$: {id$: 5, description$: "This quarter"},
            this_half_year$: {id$: 6, description$: "This half year"},
            this_year$: {id$: 7, description$: "This year"},
            yesterday$: {id$: 8, description$: "Yesterday"},
            last_week$: {id$: 9, description$: "Last week"},
            last_ten_days$: {id$: 10, description$: "Last ten-day period"},
            last_month$: {id$: 11, description$: "Last month"},
            last_quarter$: {id$: 12, description$: "Last quarter"},
            last_half_year$: {id$: 13, description$: "Last half year"},
            last_year$: {id$: 14, description$: "Last year"},
            tomorrow$: {id$: 15, description$: "Tomorrow"},
            next_week$: {id$: 16, description$: "Next week"},
            next_ten_days$: {id$: 17, description$: "Next ten-day period"},
            next_month$: {id$: 18, description$: "Next month"},
            next_quarter$: {id$: 19, description$: "Next quarter"},
            next_half_year$: {id$: 20, description$: "Next half year"},
            next_year$: {id$: 21, description$: "Next year"},
            from_beginning_of_this_week$: {id$: 22, description$: "From start of week"},
            from_beginning_of_this_ten_days$: {id$: 23, description$: "From start of ten-day period"},
            from_beginning_of_this_month$: {id$: 24, description$: "From start of month"},
            from_beginning_of_this_quarter$: {id$: 25, description$: "From start of quarter"},
            from_beginning_of_this_half_year$: {id$: 26, description$: "From start of half year"},
            from_beginning_of_this_year$: {id$: 27, description$: "From start of year"},
            last_7_days$: {id$: 28, description$: "Last 7 days"},
            last_30_days$: {id$: 29, description$: "Last 30 days"},
        } satisfies SpecValues<typeof sys_standard_period_variant>),
    } satisfies MdModelClassSpec<typeof sys_standard_period_variant>)
}

export class sys_standard_period extends md_object {
    declare variant$: sys_standard_period_variant
    /** Anchor for an explicitly chosen calendar period. Relative presets use the supplied clock. */
    declare anchor_date$: Date | null
    declare start_date$: Date | null
    declare end_date$: Date | null
    static spec_$ = /* @__PURE__ */ registerType(this, {
        instanceFields$: () => ({
            variant$: {role: attr_memory, type: sys_standard_period_variant},
            anchor_date$: {role: attr_scalar_ref_union, type: standard_period_bound},
            start_date$: {role: attr_scalar_ref_union, type: standard_period_bound},
            end_date$: {role: attr_scalar_ref_union, type: standard_period_bound},
        } satisfies SpecFields<typeof sys_standard_period>),
    } satisfies MdModelClassSpec<typeof sys_standard_period>)
}

type Bounds$ = Pick<sys_standard_period, "start_date$" | "end_date$">
type Period$ = Bounds$ & Pick<sys_standard_period, "variant$"> & {readonly anchor_date$?: Date | null}
type Unit$ = "day" | "week" | "ten_days" | "month" | "quarter" | "half_year" | "year"

function utcDate$(origin$: Date, month$ = origin$.getUTCMonth(), day$ = origin$.getUTCDate()) {
    const date$ = new Date(origin$)
    date$.setUTCFullYear(origin$.getUTCFullYear(), month$, day$)
    date$.setUTCHours(0, 0, 0, 0)
    return date$
}
function addDays$(date$: Date, days$: number) { return utcDate$(date$, date$.getUTCMonth(), date$.getUTCDate() + days$) }

function calendarStart$(date$: Date, unit$: Unit$, step$: number): Date {
    if (unit$ === "day") return addDays$(date$, step$)
    if (unit$ === "week") return addDays$(date$, -((date$.getUTCDay() + 6) % 7) + step$ * 7)
    const month$ = date$.getUTCMonth()
    if (unit$ === "ten_days") {
        const decade$ = Math.min(2, Math.floor((date$.getUTCDate() - 1) / 10)) + step$
        return utcDate$(date$, month$ + Math.floor(decade$ / 3), 1 + 10 * ((decade$ % 3 + 3) % 3))
    }
    const months$ = {month: 1, quarter: 3, half_year: 6, year: 12}[unit$]
    return utcDate$(date$, month$ - month$ % months$ + step$ * months$, 1)
}

// Enum IDs are stable and independent of minified property names.
function calendarVariant$(variant$: sys_standard_period_variant) {
    const id$ = variant$.id$
    if (id$ < 1 || id$ > 27) return
    const partial$ = id$ >= 22
    const units$: readonly Unit$[] = ["day", "week", "ten_days", "month", "quarter", "half_year", "year"]
    const unit$ = units$[partial$ ? id$ - 21 : (id$ - 1) % 7]
    return {unit$, step$: id$ < 8 || partial$ ? 0 : id$ < 15 ? -1 : 1, partial$}
}

export function resolveStandardPeriod$(period$: Period$, now$ = new Date()): Bounds$ {
    now$ = period$.anchor_date$ ?? now$
    const kind$ = period$.variant$
    if (kind$ === sys_standard_period_variant.last_7_days$ || kind$ === sys_standard_period_variant.last_30_days$) {
        return {start_date$: addDays$(now$, kind$ === sys_standard_period_variant.last_7_days$ ? -6 : -29), end_date$: utcDate$(now$)}
    }
    const calendar$ = calendarVariant$(kind$)
    if (!calendar$) return {start_date$: period$.start_date$, end_date$: period$.end_date$}
    return {start_date$: calendarStart$(now$, calendar$.unit$, calendar$.step$),
        end_date$: calendar$.partial$ ? utcDate$(now$) : addDays$(calendarStart$(now$, calendar$.unit$, calendar$.step$ + 1), -1)}
}

export function shiftStandardPeriod$(period$: Period$, delta$: -1 | 1, now$ = new Date()): sys_standard_period {
    const {start_date$, end_date$} = resolveStandardPeriod$(period$, now$)
    const kind$ = calendarVariant$(period$.variant$)
    if (kind$ && start_date$ && end_date$) {
        const step$ = kind$.step$ + delta$
        const unitIndex$ = (period$.variant$.id$ - 1) % 7
        if (!kind$.partial$ && !period$.anchor_date$ && Math.abs(step$) <= 1) {
            const id$ = unitIndex$ + 1 + (step$ < 0 ? 7 : step$ > 0 ? 14 : 0)
            return periodAtId$(id$)
        }
        const start$ = calendarStart$(start_date$, kind$.unit$, delta$)
        if (!kind$.partial$) return periodAtId$(unitIndex$ + 1, start$)
        const end$ = addDays$(calendarStart$(start$, kind$.unit$, 1), -1)
        const anchor$ = new Date(Math.min(+end$, +start$ + (+end_date$ - +start_date$)))
        return sys_standard_period.adjust_value$({variant$: period$.variant$, anchor_date$: anchor$})
    }
    const days$ = start_date$ && end_date$ ? Math.round((+end_date$ - +start_date$) / 86400000) + 1 : 1
    const end$ = end_date$ && addDays$(end_date$, delta$ * days$)
    if (period$.variant$ === sys_standard_period_variant.last_7_days$ || period$.variant$ === sys_standard_period_variant.last_30_days$)
        return sys_standard_period.adjust_value$({variant$: period$.variant$, anchor_date$: end$})
    return sys_standard_period.adjust_value$({variant$: sys_standard_period_variant.custom$,
        start_date$: start_date$ && addDays$(start_date$, delta$ * days$), end_date$: end$})
}

function periodAtId$(id$: number, anchor_date$: Date | null = null) {
    const variant$ = Object.values(sys_standard_period_variant.values_$).find(value$ => value$.id$ === id$)!
    return sys_standard_period.adjust_value$({variant$, anchor_date$})
}

export function formatStandardPeriod$(period$: Period$, now$ = new Date(), emptyLabel$ = "Empty period"): string {
    const {start_date$: start$, end_date$: end$} = resolveStandardPeriod$(period$, now$)
    if (!start$ && !end$) return emptyLabel$
    if (start$ && end$) {
        const year$ = start$.getUTCFullYear(), month$ = start$.getUTCMonth()
        for (const unit$ of ["year", "half_year", "quarter", "month"] as const) {
            if (+start$ !== +calendarStart$(start$, unit$, 0) || +end$ !== +addDays$(calendarStart$(start$, unit$, 1), -1)) continue
            if (unit$ === "year") return String(year$)
            if (unit$ === "half_year") return "H" + (Math.floor(month$ / 6) + 1) + " " + year$
            if (unit$ === "quarter") return "Q" + (Math.floor(month$ / 3) + 1) + " " + year$
            return start$.toLocaleDateString("en-US", {month: "long", year: "numeric", timeZone: "UTC"})
        }
        if (+start$ === +end$) return start$.toISOString().slice(0, 10)
    }
    return (start$?.toISOString().slice(0, 10) ?? "…") + " — " + (end$?.toISOString().slice(0, 10) ?? "…")
}
