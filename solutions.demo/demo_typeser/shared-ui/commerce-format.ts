import {numberFixedText$} from "src/platform/core/format";
import type {md_persistent} from "src/platform/metadata/metadata";
import {sys_register_boundary} from "src/platform/metadata/metadata";
import type {md_dynamic_view} from "src/platform/query/dynamic-view";
import {q_parameter} from "src/platform/query/query-metadata";
import type {Ref} from "src/platform/runtime/impl-ref";
import {isEmptyRef$} from "src/platform/runtime/impl-ref";
import type {app_manager} from "src/platform/runtime/app-manager";
import type {FForm} from "src/platform/ui/contracts/types-ui";
import type {RuntimeForm} from "src/platform/ui/form/runtime-form";
import {withRequestedUser$} from "src/platform/auth/requested-user";
import {TypeCapability, typeAllows$} from "src/platform/runtime/live-capabilities";
import {openReferenceObject$} from "src/platform/ui/form/reference-tools";

/** Exact half-up multiplication of a 3-decimal quantity by a 2-decimal unit price into USD cents. */
export function lineAmountCents$(quantity$: number, price$: number): bigint {
    const qtyMilli$ = BigInt(numberFixedText$(quantity$ || 0, 3).replace(".", ""))
    const priceCents$ = BigInt(numberFixedText$(price$ || 0, 2).replace(".", ""))
    const product$ = qtyMilli$ * priceCents$
    const sign$ = product$ < 0n ? -1n : 1n
    const abs$ = product$ < 0n ? -product$ : product$
    return ((abs$ + 500n) / 1000n) * sign$
}

export function lineAmountUsd$(quantity$: number, price$: number): number {
    return Number(lineAmountCents$(quantity$, price$)) / 100
}

export function formatUsd$(value$: number | null | undefined): string {
    const n$ = Number(value$ ?? 0)
    if (!Number.isFinite(n$)) return "$0.00"
    const abs$ = Math.abs(n$).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2})
    return n$ < 0 ? "-$" + abs$ : "$" + abs$
}

export function formatSignedUsd$(value$: number | null | undefined, stripZeroCents$ = false): string {
    const n$ = Number(value$ ?? 0)
    if (!Number.isFinite(n$)) return "$0"
    const whole$ = stripZeroCents$ && Math.abs(n$ - Math.round(n$)) < 1e-9
    const abs$ = Math.abs(n$).toLocaleString("en-US", {
        minimumFractionDigits: whole$ ? 0 : 2,
        maximumFractionDigits: whole$ ? 0 : 2,
    })
    if (n$ > 0) return "+$" + abs$
    if (n$ < 0) return "−$" + abs$
    return "$" + abs$
}

export function formatWholeOrCentsUsd$(value$: number | null | undefined): string {
    const n$ = Number(value$ ?? 0)
    if (!Number.isFinite(n$)) return "$0"
    const whole$ = Math.abs(n$ - Math.round(n$)) < 1e-9
    const abs$ = Math.abs(n$).toLocaleString("en-US", {
        minimumFractionDigits: whole$ ? 0 : 2,
        maximumFractionDigits: whole$ ? 0 : 2,
    })
    return n$ < 0 ? "−$" + abs$ : "$" + abs$
}

export function formatNumber2$(value$: number | null | undefined): string {
    const n$ = Number(value$ ?? 0)
    return Number.isFinite(n$) ? n$.toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2}) : "0.00"
}

export function formatQty$(value$: number | null | undefined): string {
    const n$ = Number(value$ ?? 0)
    return Number.isFinite(n$) ? n$.toLocaleString("en-US", {maximumFractionDigits: 3}) : "0"
}

export function formatUnitLabel$(unit$: string | {code$?: string; description$?: string} | null | undefined, qty$ = 2): string {
    const raw$ = typeof unit$ === "string"
        ? unit$.trim()
        : (unit$?.code$?.trim() || unit$?.description$?.trim() || "")
    if (!raw$) return ""
    const lower$ = raw$.toLowerCase()
    const singular$ = Math.abs(Math.abs(Number(qty$)) - 1) < 1e-9
    if (lower$ === "kg" || lower$ === "kilogram" || lower$ === "kilograms") return "kg"
    if (lower$ === "box" || lower$ === "boxes") return singular$ ? "box" : "boxes"
    if (lower$ === "pc" || lower$ === "pcs" || lower$ === "piece" || lower$ === "pieces") return singular$ ? "pc" : "pcs"
    return raw$
}

export function formatQtyWithUnit$(qty$: number | null | undefined, unit$: string | {code$?: string; description$?: string} | null | undefined): string {
    const q$ = Number(qty$ ?? 0)
    const label$ = formatUnitLabel$(unit$, q$)
    return label$ ? `${formatQty$(q$)} ${label$}` : formatQty$(q$)
}

export function formatMarginPct$(grossProfit$: number, revenue$: number): string {
    return formatMarginValue$(grossProfit$ * 100 / revenue$, revenue$)
}

export function formatMarginValue$(percent$: number, revenue$: number): string {
    if (!Number.isFinite(revenue$) || revenue$ === 0) return "—"
    return percent$.toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2}) + "%"
}

export function setRegisterBoundary$(view$: md_dynamic_view, name$: "begin" | "end" | "as_of", date$: Date | null, endOfDay$: boolean) {
    const item$ = [...view$.parameters$.items$].find(entry$ => entry$.parameter$.name$ === name$)
        ?? view$.parameters$.items$.addLast({parameter$: q_parameter.adjust_value$({name$})})
    if (!date$) {
        item$.use$ = false
        return
    }
    const at$ = endOfDay$ ? reportDayEnd$(date$) : date$
    item$.boundary_value$ = sys_register_boundary.adjust_value$({period$: at$, inclusive$: true})
    item$.use$ = true
}

export function isReadOnlySession$(form$: RuntimeForm<any>, targetType$?: {code$: number}): boolean {
    return !!(form$.Form$.read_only$ || form$.parameters$.read_only$ || form$.capability_read_only_$()) ||
        isReadOnlyAccount$(form$, targetType$)
}

// A closed period can lock an individual document without changing the user's catalog permissions.
export function isReadOnlyAccount$(form$: RuntimeForm<any>, targetType$?: {code$: number}): boolean {
    const init$ = (form$.layout_states_$.manager$ as FForm<typeof app_manager> | undefined)?.parameters$?.application_context$?.init$
    if (init$ && (!init$.email || init$.email === "<undefined>" || init$.real_email === "<undefined>")) return true
    if (targetType$ && !typeAllows$(form$, {type$: targetType$.code$, mask$: TypeCapability.edit})
        && !typeAllows$(form$, {type$: targetType$.code$, mask$: TypeCapability.create})) {
        return true
    }
    return false
}

export function canCreateInSession$(form$: RuntimeForm<any>, type$: {code$: number}): boolean {
    return !isReadOnlySession$(form$) && typeAllows$(form$, {type$: type$.code$, mask$: TypeCapability.create})
}

export function navigateAppRoute$(form$: RuntimeForm<any>, href$: string) {
    const manager$ = form$.layout_states_$.manager$ as FForm<typeof app_manager> | undefined
    const route$ = withRequestedUser$(href$)
    void manager$?.navigate_$?.(route$)
}

export function openObjectRef$(form$: RuntimeForm<any>, ref$: Ref<md_persistent> | null | undefined) {
    if (!ref$ || isEmptyRef$(ref$)) return
    void openReferenceObject$(form$, ref$)
}

export function reportDayEnd$(date$: Date): Date {
    const end$ = new Date(date$.getTime())
    end$.setUTCHours(23, 59, 59, 999)
    return end$
}
