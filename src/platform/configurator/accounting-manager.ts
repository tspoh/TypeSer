import {compileRegisterQuery$, type RegisterQueryParameter$, type RegisterQueryType$} from "./register-query-compiler.ts"

/** Manager calls are compiled at publication. The bound values remain query parameters.
 * A list of parameter names fixes the returned value-table shape before execution. */
export type AccountingManagerArgument$ = string | readonly string[] | Readonly<Record<string, string>> | undefined
export type AccountingManagerMethod$ = "Balance" | "Turnovers" | "DrCrTurnovers"

type Dimension$ = {
    name: string
    account?: "first" | "second"
    position?: number
    count?: number
    nullable?: boolean
}

const logicalName$ = (name: string) => name.replace(/\$$/, "").split("_")
    .map(s => s.charAt(0).toUpperCase() + s.slice(1)).join("")

function named$<T extends {name: string}>(items: readonly T[], key: string): T | undefined {
    const exact = items.find(item => item.name === key)
    if (exact) return exact
    const matches = items.filter(item => logicalName$(item.name).toLowerCase() === key.toLowerCase())
    return matches.length === 1 ? matches[0] : undefined
}

export function compileAccountingManager$(register: string, method: AccountingManagerMethod$,
    args: readonly AccountingManagerArgument$[], schema: string, parameters: readonly RegisterQueryParameter$[],
    types: readonly RegisterQueryType$[]) {
    const type = types.find(t => t.name === register)
    const meta = type?.accounting
    if (!meta || type.kind !== "md_accounting_register") throw new Error("Unknown accounting register " + register)
    if (!["Balance", "Turnovers", "DrCrTurnovers"].includes(method)) throw new Error("Unknown accounting manager method " + method)
    const balance = method === "Balance", drcr = method === "DrCrTurnovers"
    if (drcr && !meta.correspondence) throw new Error("DrCrTurnovers requires correspondence")
    const corresponding = !balance && meta.correspondence
    const kindIndex = balance ? 1 : 2
    const filterIndex = kindIndex + (corresponding ? 2 : 1)
    if (args.length > filterIndex + 3) throw new Error(method + " has too many arguments")
    function invalid(index: number, message: string): never {
        throw new Error(method + " parameter " + (index + 1) + ": " + message)
    }
    function parameter(value: AccountingManagerArgument$, index: number) {
        if (typeof value !== "string" || !/^&[a-zA-Z_]\w*$/.test(value)) return invalid(index, "expected a parameter")
        const p = parameters.find(decl => decl.name === value.slice(1))
        if (!p || p.isList) return invalid(index, "expected a declared scalar parameter")
        return p
    }
    const time = (index: number) => {
        const value = args[index]
        if (value === undefined) return ""
        const p = parameter(value, index)
        if (!["sys_timestamp", "sys_register_document_position", "sys_accounting_boundary", "sys_accounting_position"].includes(p.typeName)
            || p.typeName === "sys_accounting_position" && !meta.periodAdjustmentLength)
            return invalid(index, "expected an accounting date, boundary or position")
        return "&" + p.name
    }
    const start = time(0), end = balance ? "" : time(1)
    const kinds = (index: number) => {
        const arg = args[index]
        if (arg === undefined) return {source:"", count:meta.maxExtDimensionCount}
        const values = Array.isArray(arg) ? arg : [arg]
        if (values.length > meta.maxExtDimensionCount) return invalid(index, "too many extra dimensions")
        for (const item of values) {
            const p = parameter(item, index)
            if (!meta.planRefTypeId || p.typeId !== meta.planRefTypeId && p.typeId !== meta.planTypeId)
                invalid(index, "expected an extra dimension type")
        }
        return {source:values.length ? "(" + values.join(", ") + ")" : "", count:values.length}
    }
    const first = kinds(kindIndex)
    const second = corresponding ? kinds(kindIndex + 1) : {source:"", count:0}
    const dimensions: Dimension$[] = []
    const side = (account: string, prefix: string, which: "first" | "second", count: number) => {
        dimensions.push({name:account, account:which})
        for (let position = 1; position <= meta.maxExtDimensionCount; position++)
            dimensions.push({name:prefix + position + "$", position, count})
    }
    if (drcr) {
        side("account_dr$", "ext_dimension_dr", "first", first.count)
        side("account_cr$", "ext_dimension_cr", "second", second.count)
    } else side("account$", "ext_dimension", "first", first.count)
    for (const dim of meta.dimensions) {
        const nullable = !!dim.accountingFlag
        if (drcr && !dim.balance) dimensions.push({name:dim.drCol!, nullable}, {name:dim.crCol!, nullable})
        else dimensions.push({name:dim.col ?? dim.name, nullable})
    }
    if (corresponding && !drcr) {
        side("balanced_account$", "balanced_ext_dimension", "second", second.count)
        for (const dim of meta.dimensions) if (!dim.balance)
            dimensions.push({name:dim.name.replace(/\$$/, "") + "_balanced$", nullable:!!dim.accountingFlag})
    }
    const active = (d: Dimension$) => d.position === undefined || d.position <= d.count!
    const firstAccount: string[] = [], secondAccount: string[] = [], conditions: string[] = []
    const filter = args[filterIndex]
    if (filter !== undefined) {
        if (typeof filter !== "object" || !filter || Array.isArray(filter)) invalid(filterIndex, "expected a filter structure")
        for (const [key, value] of Object.entries(filter)) {
            const d = named$(dimensions, key)
            if (!d) return invalid(filterIndex, "unknown filter dimension " + key)
            if (!active(d)) return invalid(filterIndex, "extra dimension is outside the supplied list")
            const p = parameter(value, filterIndex)
            if (d.account && p.typeId !== meta.coaRefTypeId) invalid(filterIndex, "wrong chart of accounts")
            const target = d.account === "first" ? firstAccount : d.account === "second" ? secondAccount : conditions
            target.push(d.name + " = &" + p.name)
        }
    }
    function list(index: number): string[] | undefined {
        const arg = args[index]
        if (arg === undefined) return undefined
        if (typeof arg !== "string") return invalid(index, "expected a list of names")
        return arg === "" ? [] : arg.split(",").map(name => name.trim())
    }
    const dimNames = list(filterIndex + 1)
    if (!dimNames && !drcr && !first.count && meta.maxExtDimensionCount)
        invalid(filterIndex + 1, "extra dimension is outside the supplied list")
    const projected = dimNames ?? dimensions.filter(active).map(d => d.name)
    const columns = projected.map(key => {
        const d = named$(dimensions, key)
        if (!d) return invalid(filterIndex + 1, "unknown dimension " + key)
        if (!active(d)) return invalid(filterIndex + 1, "extra dimension is outside the supplied list")
        return {name:d.name, title:key.endsWith("$") ? logicalName$(d.name) : key, nullable:!!d.nullable, extra:!!d.position}
    })
    const resourceNames = list(filterIndex + 2)
    for (const key of resourceNames?.length ? resourceNames : meta.resources.map(r => r.name)) {
        const r = named$(meta.resources, key)
        if (!r) return invalid(filterIndex + 2, "unknown resource " + key)
        const base = (r.col ?? r.name).replace(/\$$/, "")
        const suffixes = balance ? ["balance_dr", "balance_cr"] : drcr
            ? r.balance ? ["turnover"] : ["turnover_dr", "turnover_ct"]
            : ["turnover_dt", "turnover_ct"]
        for (const suffix of suffixes) {
            const name = base + "_" + suffix + "$"
            columns.push({name, nullable:false, extra:false, title:logicalName$(name).replace(/TurnoverDt$/, "TurnoverDr").replace(/TurnoverCt$/, "TurnoverCr")})
        }
    }
    if (new Set(columns.map(c => c.name)).size !== columns.length) throw new Error("Duplicate accounting manager column")
    const a = firstAccount.join(" AND "), b = secondAccount.join(" AND "), predicate = conditions.join(" AND ")
    const slots = balance ? [start, a, first.source, predicate] : drcr
        ? [start, end, "", a, first.source, b, second.source, predicate]
        : [start, end, "", a, first.source, predicate, ...(corresponding ? [b, second.source] : [])]
    const source = "SELECT " + columns.map(c => "t." + c.name).join(", ") + " FROM AccountingRegister." + type.name +
        "." + method + "(" + slots.join(", ") + ") AS t"
    const compiled = compileRegisterQuery$(source, schema, parameters, types, false, "manager")
    // ValueTable fills a missing number with zero and an unbound variant with Undefined.
    // A dimension controlled by an accounting flag keeps Null.
    const quote = (s: string) => '"' + s.replaceAll('"', '""') + '"'
    const select = columns.map(({name, extra}, i) => {
        const value = "v." + quote(name)
        if (i >= projected.length) return "COALESCE(" + value + ", 0) AS " + quote(name)
        if (!extra) return value
        const empty = "jsonb_populate_record(NULL::" + quote(schema) + "." + quote(meta.extDimUnionTypeName) + ", '{}'::jsonb)"
        return "COALESCE(" + value + ", " + empty + ") AS " + quote(name)
    })
    const query = "SELECT " + select.join(", ") + " FROM (" + compiled.query + ") AS v"
    return {source, columns, ...compiled, query}
}
