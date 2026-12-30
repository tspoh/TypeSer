import {standardAttributeIds} from "src/platform/core/constants"
import {isSubtype$} from "src/platform/core/utils"
import {
    type AccountingRegisterBinding$, type AccountingRegisterDimensionBinding$,
    type AccountingRegisterExtDimSlotBinding$, type AccountingRegisterResourceBinding$,
    type Attr_field, type attr_field, attr_ref, attr_ref_union, attr_register_resource,
    attr_scalar, attr_scalar_ref_union, attr_standard, attr_table, md_accounting_register,
    md_characteristic_type_plan, md_chart_of_accounts, md_document, md_memory_object,
    md_number, md_persistent, md_ref_union, type Md_root, md_scalar_ref_union, md_string,
    sys_accounting_record_type, sys_bool, sys_data_time, sys_integer, sys_number_mode,
    sys_string100, sys_timestamp,
} from "src/platform/metadata/metadata"
import {isAccountingRegister$, isChartOfAccounts$} from "src/platform/metadata/accounting-register"
import {isValidRecorderType$} from "src/platform/metadata/recorder-type"
import {metadataClassSourceName$ as className$} from "./class-source"

type Chart$ = typeof md_chart_of_accounts
type Register$ = typeof md_accounting_register
type Definition$ = Chart$ | Register$
type Pair$ = AccountingRegisterExtDimSlotBinding$
type Line$ = AccountingRegisterResourceBinding$ & AccountingRegisterDimensionBinding$

export type AccountingDesignHost$ = {
    readonly available$: readonly Md_root[]
    create$<T extends Md_root>(base$: T, name$: string, members$?: readonly Md_root[], owner$?: Chart$): T
    field$(type$: Md_root, name$: string, role$: Attr_field, valueType$: Md_root): attr_field
    prepare$(owner$: Md_root, key$: string, role$: Attr_field, type$: Md_root, original$?: attr_field): () => attr_field
    disable$(type$: Md_root, name$: string): void
}

export type ChartDesign$ = {
    codeLength$: number
    plan$: typeof md_characteristic_type_plan | null
    references$: readonly Md_root[]
    hierarchy$: boolean
    flags$: string[]
    extFlags$: string[]
}
export type RegisterLine$ = {
    name$: string
    valueType$: Md_root
    resource$: boolean
    balance$: boolean
    deny$: boolean
    flag$?: attr_field
    extFlag$?: attr_field
    original$?: Line$
}
export type RegisterDesign$ = {
    chart$: Chart$
    recorder$: Md_root | null
    lines$: readonly RegisterLine$[]
}

export function accountingDefaults$(base$: Md_root) {
    if (base$ === md_chart_of_accounts) return {
        auto_order_by_code$: md_chart_of_accounts.auto_order_by_code$,
        order_length$: md_chart_of_accounts.order_length$,
        max_ext_dimension_count$: md_chart_of_accounts.max_ext_dimension_count$,
    }
    if (base$ === md_accounting_register) return {
        correspondence$: md_accounting_register.correspondence$,
        period_adjustment_length$: md_accounting_register.period_adjustment_length$,
        enable_totals_splitting$: md_accounting_register.enable_totals_splitting$,
    }
    return {}
}

function fields$(owner$: Md_root): Record<string, attr_field> {
    return owner$.fields_$ as Record<string, attr_field>
}

function rowType$(chart$: Chart$) {
    return fields$(chart$).ext_dimension_types$?.value_type$
}

function fieldName$(raw$: string) {
    const key$ = raw$.trim().replace(/\$$/, "") + "$"
    if (!/^[a-z][a-z0-9_]*\$$/.test(key$) || Object.hasOwn(standardAttributeIds, key$))
        throw new Error("Invalid or reserved name " + key$)
    return key$
}

function checkNames$(names$: readonly string[]) {
    const used$ = new Set<string>()
    return names$.map(raw$ => {
        const name$ = fieldName$(raw$)
        if (used$.has(name$)) throw new Error("Duplicate name " + name$)
        used$.add(name$)
        return name$
    })
}

function dimensionRole$(value$: Md_root): Attr_field {
    if (isSubtype$(value$, md_scalar_ref_union)) return attr_scalar_ref_union
    if (isSubtype$(value$, md_ref_union)) return attr_ref_union
    if (isSubtype$(value$, md_persistent)) return attr_ref
    return attr_scalar
}

function reference$(type$: Md_root | null | undefined, field$: attr_field) {
    if (!type$ || fields$(type$)[field$.name$] !== field$) throw new Error("Unresolved accounting field " + field$.name$)
    return className$(type$) + ".fields_$!." + field$.name$
}

function renderFlags$(chart$: Chart$) {
    const list$ = (owner$: Md_root | null | undefined, flags$: readonly attr_field[]) =>
        flags$.map(item$ => reference$(owner$, item$)).join(", ")
    return `accounting_flags_$: () => [${list$(chart$, chart$.accounting_flags_$?.() ?? [])}], ` +
        `ext_dimension_accounting_flags_$: () => [${list$(rowType$(chart$), chart$.ext_dimension_accounting_flags_$?.() ?? [])}]`
}

function renderBinding$(register$: Register$, binding$: AccountingRegisterBinding$) {
    const chart$ = register$.chart_of_accounts$
    const ref$ = (field$: attr_field) => reference$(register$, field$)
    const line$ = (def$: Line$) => {
        const props$ = ["name$: " + JSON.stringify(def$.name$), "balance$: " + def$.balance$]
        if (def$.deny_incomplete_values$ !== undefined) props$.push("deny_incomplete_values$: " + def$.deny_incomplete_values$)
        if (def$.field$) props$.push("field$: " + ref$(def$.field$))
        if (def$.dr$) props$.push("dr$: " + ref$(def$.dr$))
        if (def$.cr$) props$.push("cr$: " + ref$(def$.cr$))
        if (def$.accounting_flag$) props$.push("accounting_flag$: " + reference$(chart$, def$.accounting_flag$))
        if (def$.ext_dimension_accounting_flag$) props$.push("ext_dimension_accounting_flag$: " +
            reference$(rowType$(chart$), def$.ext_dimension_accounting_flag$))
        return "{" + props$.join(", ") + "}"
    }
    const slot$ = (pair$: Pair$) => `{kind$: ${ref$(pair$.kind$)}, value$: ${ref$(pair$.value$)}}`
    const parts$ = [
        "dimensions$: [" + binding$.dimensions$.map(line$).join(", ") + "]",
        "resources$: [" + binding$.resources$.map(line$).join(", ") + "]",
    ]
    for (const key$ of ["ext_dimensions_dr$", "ext_dimensions_cr$", "ext_dimensions$"] as const) {
        const slots$ = binding$[key$]
        if (slots$) parts$.push(key$ + ": [" + slots$.map(slot$).join(", ") + "]")
    }
    return "accounting_binding_$: () => ({\n                " + parts$.join(",\n                ") + "\n            })"
}

// Keep the field tokens, even through in-place renames in the metadata tree.
// The source writer preserves authored hooks verbatim until their bindings change.
export class AccountingDesign$ {
    private initial$?: string
    private binding$?: AccountingRegisterBinding$
    private applied$ = false
    private readonly listeners$ = new Set<() => void>()
    private revision$ = 0

    readonly subscribe$ = (listen$: () => void) => {
        this.listeners$.add(listen$)
        return () => { this.listeners$.delete(listen$) }
    }

    readonly snapshot$ = () => this.revision$

    settingsChanged$() {
        this.revision$++
        for (const listener$ of this.listeners$) listener$()
    }

    constructor(readonly owner$: Definition$) {
        // The DBA can rename fields in place. Resolve authored references while
        // the original names are still valid, without changing runtime tokens.
        if (isAccountingRegister$(owner$)) {
            this.binding$ = owner$.accounting_binding_$?.()
            if (this.binding$ && Object.getOwnPropertyDescriptor(owner$, "accounting_binding_$")?.set)
                Object.assign(owner$, {accounting_binding_$: () => this.binding$})
        } else if (isChartOfAccounts$(owner$)) {
            for (const name$ of ["accounting_flags_$", "ext_dimension_accounting_flags_$"] as const) {
                const flags$ = owner$[name$]?.()
                if (flags$ && Object.getOwnPropertyDescriptor(owner$, name$)?.set)
                    Object.assign(owner$, {[name$]: () => flags$})
            }
        }
        this.initial$ = this.render$()
    }

    private render$() {
        const target$ = this.owner$
        if (isChartOfAccounts$(target$)) return renderFlags$(target$)
        if (this.binding$) return renderBinding$(target$ as Register$, this.binding$)
    }

    source$() {
        const next$ = this.render$()
        return this.applied$ || next$ !== this.initial$ ? next$ : undefined
    }

    get lines$(): RegisterLine$[] {
        if (!this.binding$) return []
        const line$ = (row$: Line$, resource$: boolean): RegisterLine$ => ({
            original$: row$, name$: row$.name$, balance$: row$.balance$, resource$,
            valueType$: (row$.field$ ?? row$.dr$)!.value_type$!,
            deny$: !!row$.deny_incomplete_values$, flag$: row$.accounting_flag$,
            extFlag$: row$.ext_dimension_accounting_flag$,
        })
        return [...this.binding$.dimensions$.map(row$ => line$(row$, false)),
            ...this.binding$.resources$.map(row$ => line$(row$, true))]
    }

    setChart$(host$: AccountingDesignHost$, spec$: ChartDesign$) {
        const chart$ = this.owner$
        if (!isChartOfAccounts$(chart$)) throw new Error("Select a chart of accounts")
        const flags$ = checkNames$(spec$.flags$)
        const extFlags$ = checkNames$(spec$.extFlags$)
        if (flags$.includes("ext_dimension_types$") ||
            extFlags$.some(name$ => ["turnovers_only$", "predefined$", "ext_dimension_type$"].includes(name$)))
            throw new Error("A flag cannot replace a system column")
        const title$ = className$(chart$)
        const count$ = chart$.max_ext_dimension_count$
        const length$ = chart$.order_length$
        if (!Number.isInteger(count$) || count$ < 0) throw new Error("Enter the number of positions")
        if (!Number.isInteger(length$) || length$ < 0) throw new Error("Enter the order length")
        if (!Number.isInteger(spec$.codeLength$) || spec$.codeLength$ < 1) throw new Error("Enter the code length")
        const row$ = rowType$(chart$)
        const accountFlags$ = flags$.map(key$ => host$.prepare$(chart$, key$, attr_scalar, sys_bool))
        const rowFlags$ = row$ ? extFlags$.map(key$ => host$.prepare$(row$, key$, attr_scalar, sys_bool)) : []
        if (row$) {
            if (spec$.plan$) host$.prepare$(row$, "ext_dimension_type$", attr_ref, spec$.plan$)
            else if (count$ && fields$(row$).ext_dimension_type$)
                throw new Error("Select the type plan used by the existing dimension rows")
            host$.prepare$(row$, "predefined$", attr_scalar, sys_bool)
            host$.prepare$(row$, "turnovers_only$", attr_scalar, sys_bool)
        }
        const str$ = (name$: string, size$: number) => {
            const existing$ = fields$(chart$)[name$]?.value_type$
            if (existing$?.prototype instanceof md_string && (existing$ as typeof md_string).length$ === size$) return existing$
            const token$ = host$.create$(md_string, title$ + "_" + name$.slice(0, -1))
            Object.assign(token$, {length$: size$})
            return token$
        }
        host$.field$(chart$, "code$", attr_standard, str$("code$", spec$.codeLength$))
        if (length$) host$.field$(chart$, "order$", attr_standard, str$("order$", length$))
        else host$.disable$(chart$, "order$")
        if (spec$.hierarchy$) host$.field$(chart$, "parent$", attr_standard, chart$)
        else host$.disable$(chart$, "parent$")
        host$.field$(chart$, "is_deleted$", attr_standard, sys_bool)
        let plan$ = spec$.plan$
        if (count$ && !plan$) {
            const number$ = host$.create$(md_number, title$ + "_number")
            Object.assign(number$, {digit_count$: 15, precision$: 2, mode$: sys_number_mode.unrestricted$})
            const values$ = host$.create$(md_scalar_ref_union, title$ + "_value",
                [sys_string100, number$, sys_bool, sys_data_time, ...spec$.references$])
            plan$ = host$.create$(md_characteristic_type_plan, title$ + "_kinds")
            host$.field$(plan$, "code$", attr_standard, sys_string100)
            host$.field$(plan$, "type$", attr_standard, values$)
            host$.field$(plan$, "is_deleted$", attr_standard, sys_bool)
        }
        Object.assign(chart$, {ext_dimension_types_plan$: plan$})
        const account$ = accountFlags$.map(apply$ => apply$())
        const ext$: attr_field[] = []
        if (plan$ || extFlags$.length || rowType$(chart$)) {
            const row$ = rowType$(chart$) ?? host$.create$(md_memory_object, "ext_dimension_types", undefined, chart$)
            if (plan$) host$.field$(row$, "ext_dimension_type$", attr_ref, plan$)
            host$.field$(row$, "turnovers_only$", attr_scalar, sys_bool)
            host$.field$(row$, "predefined$", attr_scalar, sys_bool)
            if (rowFlags$.length) ext$.push(...rowFlags$.map(apply$ => apply$()))
            else for (const name$ of extFlags$) ext$.push(host$.field$(row$, name$, attr_scalar, sys_bool))
            host$.field$(chart$, "ext_dimension_types$", attr_table, row$)
        }
        Object.assign(chart$, {accounting_flags_$: () => account$, ext_dimension_accounting_flags_$: () => ext$})
        this.applied$ = true
    }

    setRegister$(host$: AccountingDesignHost$, spec$: RegisterDesign$) {
        const register$ = this.owner$
        if (!isAccountingRegister$(register$)) throw new Error("Select an accounting register")
        const chart$ = spec$.chart$
        if (!host$.available$.includes(chart$) || !isChartOfAccounts$(chart$)) throw new Error("Choose a chart of accounts")
        if (spec$.recorder$ && !isValidRecorderType$(spec$.recorder$)) throw new Error("Choose a document or a document union")
        const plan$ = chart$.ext_dimension_types_plan$
        const union$ = plan$ && fields$(plan$).type$?.value_type$
        const count$ = chart$.max_ext_dimension_count$
        const corr$ = register$.correspondence$
        if (!Number.isInteger(count$) || count$ < 0 || count$ * (corr$ ? 4 : 2) > 1600)
            throw new Error("Invalid number of dimension positions")
        const length$ = register$.period_adjustment_length$
        if (!Number.isInteger(length$) || length$ < 0 || length$ > 3)
            throw new Error("Period adjustment length must be an integer in 0..3")
        if (count$ && (!plan$ || !union$ || !isSubtype$(union$, md_scalar_ref_union))) throw new Error("Set up the chart's dimension types first")
        if (!spec$.lines$.some(row$ => row$.resource$)) throw new Error("Add a numeric resource")
        const names$ = checkNames$(spec$.lines$.map(row$ => row$.name$))
        for (const row$ of spec$.lines$) {
            if (row$.resource$ && !isSubtype$(row$.valueType$, md_number)) throw new Error("A resource must be numeric")
            const number$ = row$.valueType$ as typeof md_number
            if (row$.resource$ && (number$.mode$ === sys_number_mode.unsigned$ ||
                number$.min_value$ != null && number$.min_value$ >= 0)) throw new Error("A resource must be signed")
            if (row$.flag$ && (corr$ && row$.balance$ || !chart$.accounting_flags_$?.().includes(row$.flag$)))
                throw new Error(row$.name$ + " has an incompatible accounting flag")
            if (row$.extFlag$ && (!row$.resource$ || !chart$.ext_dimension_accounting_flags_$?.().includes(row$.extFlag$)))
                throw new Error(row$.name$ + " has an incompatible extra dimension flag")
        }
        // Prepare the complete physical layout before creating a document or changing
        // the model. Logical names can be distinct and still collide on a side or slot.
        const old$ = this.binding$
        const planned$ = new Map<string, () => attr_field>()
        const claimed$ = new Set<attr_field>()
        const reserve$ = (key$: string, role$: Attr_field, type$: Md_root, original$?: attr_field) => {
            if (planned$.has(key$) || original$ && claimed$.has(original$)) throw new Error(key$ + " is already bound")
            if (original$) claimed$.add(original$)
            planned$.set(key$, host$.prepare$(register$, key$, role$, type$, original$))
            return key$
        }
        const columns$ = spec$.lines$.map((line$, i$) => {
            const name$ = names$[i$]
            const role$ = line$.resource$ ? attr_register_resource : dimensionRole$(line$.valueType$)
            const column$ = (side$: "field$" | "dr$" | "cr$") => {
                const previous$ = line$.original$?.[side$]
                const key$ = line$.original$?.name$ === name$ && previous$ ? previous$.name$ :
                    side$ === "field$" ? name$ : name$.slice(0, -1) + "_" + side$
                return reserve$(key$, role$, line$.valueType$, previous$)
            }
            return corr$ && !line$.balance$ ? [column$("dr$"), column$("cr$")] : [column$("field$")]
        })
        const slots$ = (suffix$: string, before$?: readonly Pair$[]) => Array.from({length: count$}, (_, i$) => {
            const pair$ = before$?.[i$]
            return {
                kind$: reserve$(pair$?.kind$.name$ ?? `ext_kind${suffix$}${i$ + 1}$`, attr_ref, plan$!, pair$?.kind$),
                value$: reserve$(pair$?.value$.name$ ?? `ext_val${suffix$}${i$ + 1}$`, attr_scalar_ref_union, union$!, pair$?.value$),
            }
        })
        const dr$ = corr$ ? slots$("_dr", old$?.ext_dimensions_dr$) : slots$("", old$?.ext_dimensions$)
        const cr$ = corr$ ? slots$("_cr", old$?.ext_dimensions_cr$) : []
        let recorder$ = spec$.recorder$
        if (!recorder$) {
            recorder$ = host$.create$(md_document, className$(register$) + "_entry")
            host$.field$(recorder$, "code$", attr_standard, sys_string100)
            host$.field$(recorder$, "posted$", attr_standard, sys_bool)
            host$.field$(recorder$, "is_deleted$", attr_standard, sys_bool)
        }
        Object.assign(register$, {chart_of_accounts$: chart$})
        const std$ = (name$: string, type$: Md_root, enabled$ = true) => {
            if (enabled$) host$.field$(register$, name$, attr_standard, type$)
            else host$.disable$(register$, name$)
        }
        std$("period$", sys_timestamp)
        std$("period_adjustment$", sys_integer, register$.period_adjustment_length$ > 0)
        std$("recorder$", recorder$)
        std$("account_dr$", chart$, corr$)
        std$("account_cr$", chart$, corr$)
        std$("account$", chart$, !corr$)
        std$("record_type$", sys_accounting_record_type, !corr$)

        const physical$ = new Map([...planned$].map(([key$, create$]) => [key$, create$()] as const))
        const pairs$ = (items$: typeof dr$) => items$.map(p$ => ({
            kind$: physical$.get(p$.kind$)!, value$: physical$.get(p$.value$)!,
        }))
        const dimensions$: AccountingRegisterDimensionBinding$[] = []
        const resources$: AccountingRegisterResourceBinding$[] = []
        spec$.lines$.forEach((item$, i$) => {
            const [first$, second$] = columns$[i$].map(k$ => physical$.get(k$)!)
            const row$ = {
                name$: names$[i$], balance$: item$.balance$,
                ...(item$.flag$ && {accounting_flag$: item$.flag$}),
                ...second$ ? {dr$: first$, cr$: second$} : {field$: first$},
            }
            if (item$.resource$) resources$.push({...row$, ...(item$.extFlag$ && {ext_dimension_accounting_flag$: item$.extFlag$})})
            else dimensions$.push({...row$, deny_incomplete_values$: item$.deny$})
        })
        const binding$: AccountingRegisterBinding$ = {dimensions$, resources$, ...(corr$ ? {
            ext_dimensions_dr$: pairs$(dr$), ext_dimensions_cr$: pairs$(cr$),
        } : {ext_dimensions$: pairs$(dr$)})}
        const used$ = new Set(physical$.values())
        if (old$) {
            const before$ = [
                ...[...old$.dimensions$, ...old$.resources$].flatMap(r$ => [r$.field$, r$.dr$, r$.cr$]),
                ...[...old$.ext_dimensions$ ?? [], ...old$.ext_dimensions_dr$ ?? [], ...old$.ext_dimensions_cr$ ?? []]
                    .flatMap(p$ => [p$.kind$, p$.value$]),
            ]
            for (const item$ of before$) if (item$ && !used$.has(item$)) host$.disable$(register$, item$.name$)
        }
        this.binding$ = binding$
        Object.assign(register$, {accounting_binding_$: () => binding$})
        this.applied$ = true
    }
}
