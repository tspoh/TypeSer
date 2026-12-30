import type {
    AccountingDimensionMeta$,
    AccountingExtSlotMeta$,
    AccountingQueryMeta$,
    AccountingResourceMeta$,
    RegisterQueryParameter$,
    RegisterQueryType$,
} from "./register-query-compiler.ts"

// A point with no recorder has no reference type. Nil has no registered
// suffix and differs from the empty reference of every recorder domain.
export const accountingUndefinedRecorder$ = "'00000000-0000-0000-0000-000000000000'::uuid"

export type AccountingOperation$ =
    | "balance"
    | "turnovers"
    | "balance_and_turnovers"
    | "drcr_turnovers"
    | "records_with_ext_dimensions"

export type AccountingAutoFields$ = {
    calendars: readonly string[]
    recorder: boolean
    line: boolean
    includeBucket?: boolean
}

export type AccountingBoundaryArg$ = {
    argument?: string
    typeName?: string
    isPosition?: boolean
    rawArg?: string
}

export type AccountingCompilerHelpers$ = {
    readonly invocation?: "query" | "manager"
    readonly journal?: boolean
    readonly quoteIdentifier: (value: string) => string
    readonly quoteLiteral: (value: string) => string
    readonly qualified: (schema: string, name: string) => string
    readonly domainSql: (type: {typeName: string, typeSchema?: string}) => string
    readonly queryShapeName: (sql: string) => string
    readonly calendarBucket: (name: string, period: string, begin: string) => string
}

type DecodedBoundExprs$ = {
    period: string
    adj: string
    rec: string
    incl: string
}

function decodeBoundExprs$(
    bound: AccountingBoundaryArg$ | undefined,
    defaultInclusive: boolean,
    hasPadj: boolean,
): DecodedBoundExprs$ {
    if (!bound?.argument) {
        return {
            period: "NULL::timestamp",
            adj: "NULL::integer",
            rec: "NULL::uuid",
            incl: defaultInclusive ? "TRUE" : "FALSE",
        }
    }
    const arg = bound.argument
    const tName = bound.typeName ?? "sys_timestamp"
    if (tName === "sys_timestamp") {
        return {
            period: arg,
            adj: "NULL::integer",
            rec: "NULL::uuid",
            incl: defaultInclusive ? "TRUE" : "FALSE",
        }
    }
    if (tName === "sys_register_document_position" || tName === "sys_accounting_position") {
        const adj = tName === "sys_accounting_position" && hasPadj
            ? `COALESCE((${arg})."period_adjustment$", 0)`
            : "0"
        return {
            period: `(${arg})."period$"`,
            adj,
            rec: `(CASE WHEN a_accounting_is_empty_ref((${arg})."recorder$"::uuid) THEN NULL::uuid ELSE (${arg})."recorder$"::uuid END)`,
            incl: defaultInclusive ? "TRUE" : "FALSE",
        }
    }
    if (tName === "sys_register_boundary" || tName === "sys_accounting_boundary") {
        const adj = tName === "sys_accounting_boundary" && hasPadj
            ? `(${arg})."period_adjustment$"`
            : "NULL::integer"
        return {
            period: `(${arg})."period$"`,
            adj,
            rec: `(CASE WHEN a_accounting_is_empty_ref((${arg})."recorder$"::uuid) THEN NULL::uuid ELSE (${arg})."recorder$"::uuid END)`,
            incl: `COALESCE((${arg})."inclusive$", FALSE)`,
        }
    }
    throw new Error(`Unsupported accounting boundary parameter type ${tName}`)
}

function isNullBound$(periodExpr: string): boolean {
    return periodExpr === "NULL" || periodExpr === "NULL::timestamp"
}

function sargableRangeSql$(
    alias: string,
    b: ReturnType<typeof decodeBoundExprs$>,
    hasPadj: boolean,
    side: "lower" | "upper",
): string {
    if (isNullBound$(b.period)) return "TRUE"
    const isLower = side === "lower"
    const limit = `(SELECT COALESCE(${b.period}::timestamp, '${isLower ? "-" : ""}infinity'::timestamp))`
    const time = `${alias}."period$" ${isLower ? ">=" : "<="} ${limit}`
    return `(${time} AND ${matchBoundarySecond$(alias, b, hasPadj, isLower)})`
}

function matchBoundarySecond$(alias: string, b: DecodedBoundExprs$, hasPadj: boolean, isLower: boolean): string {
    const padjCol = hasPadj ? `${alias}."period_adjustment$"` : "0"
    // The index range has already classified all other timestamps.
    // Only the exact boundary second needs the adjustment and recorder.
    const sameSecond = `a_accounting_boundary_match(${alias}."period$", ${padjCol}, ${alias}."recorder$"::uuid, ${b.period}, ${b.adj}, ${b.rec}, ${b.incl}, ${isLower ? "FALSE" : "TRUE"})`
    return `CASE WHEN ${alias}."period$" = ${b.period} THEN ${sameSecond} ELSE TRUE END`
}

function balanceDeltaWindow$(plan: "bplan" | "obplan", hasPadj: boolean): string[] {
    const bound = (edge: "low" | "high"): DecodedBoundExprs$ => {
        const read = (name: string) => `(SELECT bp.${edge}_${name} FROM ${plan} bp)`
        return {period: read("period"), adj: read("adj"), rec: read("recorder"), incl: read("inclusive")}
    }
    return [
        `COALESCE((SELECT bp.use_delta FROM ${plan} bp), FALSE)`,
        `rg."period$" >= (SELECT COALESCE(bp.low_period, '-infinity'::timestamp) FROM ${plan} bp)`,
        `rg."period$" <= (SELECT COALESCE(bp.high_period, 'infinity'::timestamp) FROM ${plan} bp)`,
        matchBoundarySecond$("rg", bound("low"), hasPadj, true),
        matchBoundarySecond$("rg", bound("high"), hasPadj, false),
    ]
}

/** Remap a condition compiled against singular dimension/account names onto main register table Dr/Cr/singular columns. */
export function remapAccountingCondition$(
    sqlPredicate: string,
    meta: AccountingQueryMeta$,
    side: "dr" | "cr" | "single" | "drcr" | "records",
    alias: string,
    qi: (v: string) => string,
): string {
    if (!sqlPredicate || sqlPredicate === "TRUE") return "TRUE"
    let out = sqlPredicate
    if (side === "records") {
        for (const [suffix, slots] of [["_dr", meta.extSlotsDr], ["_cr", meta.extSlotsCr], ["", meta.extSlotsSingle]] as const) {
            for (const {slot, valCol, kindCol} of slots) {
                out = out.replaceAll(`source.${qi(`ext_dimension${suffix}${slot}$`)}`, `${alias}.${qi(valCol)}`)
                    .replaceAll(`source.${qi(`ext_dimension_type${suffix}${slot}$`)}`, `${alias}.${qi(kindCol)}`)
            }
        }
    }
    if (side === "drcr" || side === "records") return out.replaceAll("source.", `${alias}.`)
    // Replace source.<col> references created by compileCondition$
    for (const dim of meta.dimensions) {
        const srcCol = `source.${qi(dim.name)}`
        const altCol = dim.col ? `source.${qi(dim.col)}` : ""
        const col = !meta.correspondence || dim.balance ? dim.col! : side === "dr" ? dim.drCol! : dim.crCol!
        const targetExpr = `${alias}.${qi(col)}`
        out = out.replaceAll(srcCol, targetExpr)
        if (altCol && altCol !== srcCol) out = out.replaceAll(altCol, targetExpr)
    }
    if (meta.correspondence) {
        const accCol = side === "dr" ? "account_dr$" : "account_cr$"
        out = out.replaceAll(`source.${qi("account$")}`, `${alias}.${qi(accCol)}`)
        out = out.replaceAll(`source.${qi("account_dr$")}`, `${alias}.${qi("account_dr$")}`)
        out = out.replaceAll(`source.${qi("account_cr$")}`, `${alias}.${qi("account_cr$")}`)
    } else {
        out = out.replaceAll(`source.${qi("account$")}`, `${alias}.${qi("account$")}`)
    }
    // Any remaining source.<other> maps directly to <alias>.<other>
    out = out.replaceAll("source.", `${alias}.`)
    return out
}

function singularCondition$(
    sqlPredicate: string,
    meta: AccountingQueryMeta$,
    alias: string,
    qi: (v: string) => string,
): string {
    if (!sqlPredicate || sqlPredicate === "TRUE") return "TRUE"
    let out = sqlPredicate
    for (const dim of meta.dimensions) {
        const col = dim.col ?? dim.name
        out = out.replaceAll(`source.${qi(dim.name)}`, `${alias}.${qi(col)}`)
        if (dim.col) out = out.replaceAll(`source.${qi(dim.col)}`, `${alias}.${qi(dim.col)}`)
    }
    out = out.replaceAll("source.", `${alias}.`)
    return out
}

function acctMetaCondition$(
    sqlPredicate: string,
    coaAlias: string,
    qi: (v: string) => string,
): string {
    if (!sqlPredicate || sqlPredicate === "TRUE") return "TRUE"
    let out = sqlPredicate
    out = out.replaceAll(`source.${qi("account$")}`, `${coaAlias}."account_ref"`)
    out = out.replaceAll(`source.${qi("account_dr$")}`, `${coaAlias}."account_ref"`)
    out = out.replaceAll(`source.${qi("account_cr$")}`, `${coaAlias}."account_ref"`)
    out = out.replaceAll(`source.${qi("ref$")}`, `${coaAlias}."account_ref"`)
    out = out.replaceAll(`source.${qi("code$")}`, `${coaAlias}."code"`)
    out = out.replaceAll(`source.${qi("account_type$")}`, `${coaAlias}."account_type"`)
    out = out.replaceAll(`source.${qi("off_balance$")}`, `${coaAlias}."off_balance"`)
    return out
}

function slotsValueExpr$(
    srcAlias: string,
    slotsColExpr: string,
    maxExt: number,
    fixedPrefix = "val",
    fixedSuffix = "$",
): string {
    const cases: string[] = []
    for (let s = 1; s <= maxExt; s++) {
        cases.push(`WHEN ${s} THEN ${srcAlias}."${fixedPrefix}${s}${fixedSuffix}"`)
    }
    return `CASE ${slotsColExpr} ${cases.join(" ")} END`
}

function mainSlotsKindValueExpr$(
    srcAlias: string,
    sideSlots: readonly AccountingExtSlotMeta$[],
    maxExt: number,
    kindUuidExpr: string,
    qi: (v: string) => string,
): string {
    if (!sideSlots.length || maxExt === 0) return "NULL"
    const cases = sideSlots.map(
        slot => `WHEN ${srcAlias}.${qi(slot.kindCol)} = ${kindUuidExpr} THEN ${srcAlias}.${qi(slot.valCol)}`,
    )
    return `CASE ${cases.join(" ")} END`
}

// The journal and RecordsWithExtDimensions share a logical layout. Physical
// register columns can be reordered by publication or extended by migration.
export function accountingRecordColumns$(type: RegisterQueryType$, dimensions: boolean) {
    const meta = type.accounting!
    const fields: {name: string, column: string, typeName: string, typeSchema?: string}[] = []
    const attributes = new Map(type.attributes.map(a => [a.name, a]))
    const hidden = new Set<string>()
    function add(column: string, fallback: string, name = column, typeSchema?: string) {
        const attr = attributes.get(column)
        fields.push({column, name, typeName: attr?.typeName ?? fallback, typeSchema: attr?.typeSchema ?? typeSchema})
        hidden.add(column)
    }
    add("period$", "timestamp")
    if (meta.periodAdjustmentLength) add("period_adjustment$", "integer")
    add("recorder$", "uuid")
    add("rn$", "integer")
    add("active$", "boolean")
    if (!meta.correspondence && !dimensions) add("record_type$", "integer")
    const sides = meta.correspondence ? [["_dr", meta.extSlotsDr], ["_cr", meta.extSlotsCr]] as const
        : [["", meta.extSlotsSingle]] as const
    for (const [suffix, slots] of sides) {
        add("account" + suffix + "$", meta.coaRefTypeName)
        for (const {slot, valCol, kindCol} of slots) {
            hidden.add(valCol)
            hidden.add(kindCol)
            if (!dimensions) continue
            add(valCol, meta.extDimUnionTypeName, `ext_dimension${suffix}${slot}$`)
            add(kindCol, meta.planRefTypeName, `ext_dimension_type${suffix}${slot}$`)
        }
    }
    for (const f of [...meta.dimensions, ...meta.resources]) {
        if (meta.correspondence && !f.balance) {
            add(f.drCol!, f.typeName, f.drCol!, f.typeSchema)
            add(f.crCol!, f.typeName, f.crCol!, f.typeSchema)
        } else add(f.col!, f.typeName, f.col!, f.typeSchema)
    }
    if (!meta.correspondence && dimensions) add("record_type$", "integer")
    for (const a of type.attributes) if (!hidden.has(a.name)) add(a.name, a.typeName)
    return fields
}

function resourceBaseName$(res: AccountingResourceMeta$): string {
    const raw = res.col ?? res.name
    return raw.endsWith("$") ? raw.slice(0, -1) : raw
}

function dimensionColName$(dim: AccountingDimensionMeta$): string {
    return dim.col ?? dim.name
}

interface JournalColumn$ {
    expr: string
    alias: string
}

function columnList$(fields: JournalColumn$[]): string[] {
    return fields.map(c => c.expr + " AS " + c.alias)
}

// Keep the number of contributions and their SQL types. Select the values
// for each index *after* filtering and joining the source. Putting all the
// correlated expressions directly in VALUES evaluates unused columns too.
function resourceCases$(variants: JournalColumn$[][]): JournalColumn$[] {
    return variants[0].map(({alias}, i) => {
        const positions = new Map<string, number[]>()
        variants.forEach((v, n) => {
            const expr = v[i].expr
            const group = positions.get(expr)
            if (group) group.push(n)
            else positions.set(expr, [n])
        })
        const [[fallback], ...other] = [...positions].sort((a, b) => b[1].length - a[1].length)
        if (!other.length) return {alias, expr:fallback}
        const arms = other.map(([expr, indexes]) => `WHEN res.i IN (${indexes.join(",")}) THEN ${expr}`)
        return {alias, expr:`CASE ${arms.join(" ")} ELSE ${fallback} END`}
    })
}

interface JournalProjection$ {
    keys: JournalColumn$[]
    values: JournalColumn$[]
}

// For a summary Dr/Cr query, first group on the union of the keys of
// every mask. Each original key is a projection of this finer key. Only
// additive numeric expressions are folded, preserving NULL for empty sides.
// A strict scope check must still count individual input records.
function groupedDrCrSql$(rows: JournalProjection$[], source: string): string | undefined {
    const keys = new Map<string, string>()
    const sums = new Map<string, string>()
    const select = ({keys:fields, values}: JournalProjection$) => {
        const replace = (columns: JournalColumn$[], refs: Map<string, string>, prefix: string) =>
            columns.map(({expr, alias}) => {
                let field = refs.get(expr)
                if (!field) {
                    field = prefix + refs.size
                    refs.set(expr, field)
                }
                return {expr:field, alias}
            })
        const columns = [...replace(fields, keys, "k"), ...replace(values, sums, "v")]
        return `SELECT ${columnList$(columns).join(", ")} FROM resource_totals`
    }
    const legs = rows.map(select)
    // The combined projection may exceed PostgreSQL's target list limit
    // for a large chart even if the per-mask queries fit separately.
    if (keys.size + sums.size > 1664) return undefined
    const payload = [
        ...Array.from(keys, ([expr, alias]) => `${expr} AS ${alias}`),
        ...Array.from(sums, ([expr, alias]) => `SUM(${expr}) AS ${alias}`),
    ]
    const group = Array.from(keys, (_, i) => i + 1)
    return `(WITH resource_totals AS MATERIALIZED (
        SELECT ${payload.join(", ")} ${source} GROUP BY ${group.join(", ")}
    ) ${legs.join("\n    UNION ALL\n    ")})`
}

function buildDeltaBranchSql$(
    side: "dr" | "cr" | "single",
    signFactorExpr: string,
    includeDtCt: boolean,
    sourceType: RegisterQueryType$,
    meta: AccountingQueryMeta$,
    helpers: AccountingCompilerHelpers$,
    wherePreds: readonly string[],
    withSlots: boolean,
    accountFilter: (column: string) => string,
    joinAccount: boolean,
    mode: "balance" | "turnovers" | "bat",
    periodSelectExpr: string,
    extraJoinSql = "",
    activeResourceIndexes?: ReadonlySet<number>,
): string[] {
    const qi = helpers.quoteIdentifier
    const regRel = qi(sourceType.name)
    const accCol = side === "dr" ? "account_dr$" : side === "cr" ? "account_cr$" : "account$"
    const sideSign = side === "cr" ? "-1" : side === "dr" ? "1" : `(CASE WHEN rg."record_type$"::smallint = 0 THEN 1 ELSE -1 END)`
    const sideSlots = side === "dr" ? meta.extSlotsDr : side === "cr" ? meta.extSlotsCr : meta.extSlotsSingle
    const maxExt = meta.maxExtDimensionCount
    const hasExtFlags = meta.resources.some(r => !!r.extDimFlag)

    const baseJoin = withSlots
        ? `JOIN acct_slots s ON s."account_ref" = rg.${qi(accCol)}::uuid`
        : !joinAccount ? "" : `JOIN a_accounting_account_meta s ON s."coa_type_id" = ${helpers.quoteLiteral(meta.coaTypeId)} AND s."account_ref" = rg.${qi(accCol)}::uuid`

    const dimExprs = meta.dimensions.map(dim => {
        const col = !meta.correspondence || dim.balance ? dim.col! : side === "dr" ? dim.drCol! : dim.crCol!
        return `rg.${qi(col)} AS ${qi(dimensionColName$(dim))}`
    })

    const activePreds = [
        `rg."active$"`,
        `NOT a_accounting_is_empty_ref(rg.${qi(accCol)}::uuid)`,
        accountFilter(`rg.${qi(accCol)}`),
        ...wherePreds,
    ]

    const emitForResources = (
        forResourceIndex: number | null,
        maskBalOnly: boolean,
        batRole: "open" | "gross" | "net" | "both" = "both",
    ) => {
        const extCols: JournalColumn$[] = []
        let filters = activePreds
        for (let i = 1; i <= maxExt; i++) {
            if (!withSlots) {
                extCols.push({expr:`NULL::${meta.extDimUnionTypeName}`, alias:`"ext_dimension${i}$"`})
            } else {
                const rawExpr = mainSlotsKindValueExpr$("rg", sideSlots, maxExt, `(s."kinds")[${i}]`, qi)
                const toGuard = maskBalOnly ? `s."tos"[${i}]` : "FALSE"
                const flagName = forResourceIndex !== null ? meta.resources[forResourceIndex].extDimFlag : undefined
                const flagGuard = flagName
                    ? `NOT COALESCE((s."sflags"[${i}] ->> ${helpers.quoteLiteral(flagName)})::boolean, FALSE)`
                    : "FALSE"
                const slot = `CASE WHEN cardinality(s."kinds") < ${i} OR (${toGuard}) OR (${flagGuard}) THEN NULL::${meta.extDimUnionTypeName} ELSE ${rawExpr} END`
                const field = `"ext_dimension${i}$"`
                extCols.push({expr:slot, alias:field})
                const key = "rg." + field
                if (filters.some(p => p.includes(key))) filters = filters.map(p => p.replaceAll(key, () => "(" + slot + ")"))
            }
        }

        const resExprs: JournalColumn$[] = []
        meta.resources.forEach((res, idx) => {
            const base = resourceBaseName$(res)
            const prec = res.precision
            const dom = `numeric(21,${prec})`
            const activeThis = forResourceIndex === null || forResourceIndex === idx
            let rawVal: string
            if (!meta.correspondence || res.balance) {
                rawVal = `COALESCE(rg.${qi(res.col!)}, 0)`
            } else {
                const sCol = side === "dr" ? res.drCol! : res.crCol!
                rawVal = `COALESCE(rg.${qi(sCol)}, 0)`
            }
            const signedNet = activeThis ? `((${signFactorExpr}) * (${sideSign}) * ${rawVal})::${dom}` : `0::${dom}`
            const dtVal = activeThis && includeDtCt
                ? (side === "dr" ? `(${rawVal})::${dom}` : side === "cr" ? `0::${dom}` : `(CASE WHEN rg."record_type$"::smallint = 0 THEN ${rawVal} ELSE 0 END)::${dom}`)
                : `0::${dom}`
            const ctVal = activeThis && includeDtCt
                ? (side === "cr" ? `(${rawVal})::${dom}` : side === "dr" ? `0::${dom}` : `(CASE WHEN rg."record_type$"::smallint = 1 THEN ${rawVal} ELSE 0 END)::${dom}`)
                : `0::${dom}`

            if (mode === "balance") {
                resExprs.push({expr:signedNet, alias:qi(base + "_d$")})
            } else if (mode === "turnovers") {
                resExprs.push(
                    {expr:signedNet, alias:qi(base + "_t$")},
                    {expr:dtVal, alias:qi(base + "_dt$")},
                    {expr:ctVal, alias:qi(base + "_ct$")},
                )
            } else {
                const openExpr = batRole === "open" ? signedNet : `0::${dom}`
                const netExpr = (batRole === "net" || batRole === "both") ? signedNet : `0::${dom}`
                const dtExpr = (batRole === "gross" || batRole === "both") ? dtVal : `0::${dom}`
                const ctExpr = (batRole === "gross" || batRole === "both") ? ctVal : `0::${dom}`
                resExprs.push(
                    {expr:openExpr, alias:qi(base + "_open$")},
                    {expr:netExpr, alias:qi(base + "_net$")},
                    {expr:dtExpr, alias:qi(base + "_dt$")},
                    {expr:ctExpr, alias:qi(base + "_ct$")},
                )
            }
        })

        return {extCols, resExprs, predicate:filters.map(p => `(${p})`).join(" AND ")}
    }

    const activeIndexes = meta.resources.map((_, i) => i)
        .filter(i => !activeResourceIndexes || activeResourceIndexes.has(i))
    const indexes: (number | null)[] = withSlots && hasExtFlags ? activeIndexes : [null]
    // A gross turnover keeps TurnoversOnly slots, a net or opening
    // contribution must mask them. This can require two rows per resource.
    const arms = mode !== "bat" ? indexes.map(i => emitForResources(i, mode === "balance"))
        : !includeDtCt ? indexes.map(i => emitForResources(i, true, "open"))
        : !withSlots ? indexes.map(i => emitForResources(i, false, "both"))
        : [...indexes.map(i => emitForResources(i, false, "gross")),
           ...indexes.map(i => emitForResources(i, true, "net"))]

    const periodHead = periodSelectExpr ? `${periodSelectExpr}, ` : ""
    const head = `SELECT ${periodHead}rg.${qi(accCol)} AS "account$", ${withSlots || joinAccount ? 's."account_type"' : 'NULL::smallint AS "account_type"'}, `
    const from = `FROM ${regRel} rg ${baseJoin}${extraJoinSql ? " " + extraJoinSql : ""}`
    const select = (ext: JournalColumn$[], res: JournalColumn$[], predicate: string, join = "") =>
        head + [...columnList$(ext), ...dimExprs, ...columnList$(res)].join(", ") + ` ${from}${join} WHERE ${predicate}`

    // A condition on a masked subconto can itself differ by resource.
    if (!meta.unconditionalRead || arms.length < 2 || arms.some(a => a.predicate !== arms[0].predicate)) {
        return arms.map(a => select(a.extCols, a.resExprs, a.predicate))
    }
    const values = arms.map((_, i) => `(${i})`).join(", ")
    return [select(resourceCases$(arms.map(a => a.extCols)), resourceCases$(arms.map(a => a.resExprs)),
        arms[0].predicate, ` CROSS JOIN (VALUES ${values}) AS res(i)`)]
}

export function compileAccountingFunctionSql$(
    functionName: AccountingOperation$,
    sourceType: RegisterQueryType$,
    op: AccountingOperation$,
    periodicity: string,
    boundaries: boolean,
    accountCondition: string,
    condition: string,
    accountConditionDr: string,
    accountConditionCr: string,
    functionArgs: readonly {name: string, typeName: string, typeSchema?: string, isList?: boolean}[],
    atArg: AccountingBoundaryArg$ | undefined,
    beginArg: AccountingBoundaryArg$ | undefined,
    endArg: AccountingBoundaryArg$ | undefined,
    extKindsArg: string | undefined,
    extKindsDrArg: string | undefined,
    extKindsCrArg: string | undefined,
    auto: AccountingAutoFields$,
    schema: string,
    discriminatorName: string | undefined,
    helpers: AccountingCompilerHelpers$,
    referencedFields?: ReadonlySet<string>,
    counterpart?: {predicate: string, kinds?: string},
    allowed = false,
): {sql: string, signature: string, accessQuery?: string} {
    const meta = sourceType.accounting
    if (!meta) throw new Error(`Accounting register ${sourceType.name} is missing accounting metadata`)
    const qi = helpers.quoteIdentifier
    const ql = helpers.quoteLiteral
    const hasPadj = meta.periodAdjustmentLength > 0
    const maxExt = meta.maxExtDimensionCount
    const typeIdLit = ql(sourceType.id)
    const recAttrMeta = sourceType.attributes.find(a => a.name === "recorder$")
    const recDomainSql = recAttrMeta ? helpers.domainSql(recAttrMeta) : "uuid"
    const coaIdLit = ql(meta.coaTypeId)

    const matchedResSet = new Set<number>()
    if (referencedFields) {
        meta.resources.forEach((r, i) => {
            const bLower = resourceBaseName$(r).toLowerCase()
            const exactCols = new Set([r.col, r.drCol, r.crCol].filter(Boolean).map(c => c!.toLowerCase()))
            for (const f of referencedFields) {
                if (f.startsWith(bLower + "_") || exactCols.has(f)) {
                    matchedResSet.add(i)
                    break
                }
            }
        })
    }
    const activeResSet = !referencedFields || matchedResSet.size === 0
        ? new Set(meta.resources.map((_, i) => i))
        : matchedResSet
    const isDimActive = (colName: string) => !referencedFields || referencedFields.has(colName.toLowerCase())
    const balanceNames = (prefix: string) => ["balance", "balance_dr", "balance_cr", "splitted_balance_dr", "splitted_balance_cr"]
        .map(suffix => `${prefix}_${suffix}$`)
    const projects = (name: string) => !referencedFields || referencedFields.has(name.toLowerCase())
    const needsAccountType = !referencedFields || [...referencedFields].some(f =>
        /_balance_(dr|cr)\$$/.test(f) && (op === "balance" || !/_splitted_balance_(dr|cr)\$/.test(f)))
    const isAccountActive = projects("account$")
    const groupAccountType = needsAccountType && isAccountActive
    // With no account key the filter determines the type, even for accounts without entries.
    const filteredAccountType = accountCondition === "TRUE" ? "2" :
        `(SELECT CASE WHEN min(m."account_type") = max(m."account_type") THEN min(m."account_type") ELSE 2 END
          FROM a_accounting_account_meta m WHERE m."coa_type_id" = ${coaIdLit} AND (${acctMetaCondition$(accountCondition, "m", qi)}))`
    const balanceParts = (prefix: string, value: string, type: string, alias: "u" | "w", active: boolean) => {
        const names = balanceNames(prefix)
        const zero = `0::${type}`
        const kind = groupAccountType ? `${alias}."account_type"` : filteredAccountType
        const debit = `GREATEST(${value}, ${zero})::${type}`
        const credit = `GREATEST(-${value}, ${zero})::${type}`
        const parts = [value,
            `(CASE ${kind} WHEN 0 THEN ${value} WHEN 1 THEN ${zero} ELSE ${debit} END)`,
            `(CASE ${kind} WHEN 0 THEN ${zero} WHEN 1 THEN -${value} ELSE ${credit} END)`,
            debit, credit]
        return names.map((name, i) => ({name, expression: active && projects(name) ? parts[i] : zero}))
    }
    const isExtActive = (slot1Based: number) => (!referencedFields || referencedFields.has(`ext_dimension${slot1Based}$`))

    const allParams = [
        `source_row ${helpers.qualified(schema, sourceType.name)}`,
        ...functionArgs.map(a => `${a.name} ${helpers.qualified(a.typeSchema ?? schema, a.typeName)}${a.isList ? "[]" : ""}`),
        ...(discriminatorName ? [`shape ${helpers.qualified(schema, discriminatorName)}`] : []),
    ]
    const signature = `${helpers.qualified(schema, functionName)}(${[
        helpers.qualified(schema, sourceType.name),
        ...functionArgs.map(a => helpers.qualified(a.typeSchema ?? schema, a.typeName) + (a.isList ? "[]" : "")),
        ...(discriminatorName ? [helpers.qualified(schema, discriminatorName)] : []),
    ].join(", ")})`

    const returnCols: {name: string, sqlType: string}[] = []
    const addRet = (name: string, sqlType: string) => returnCols.push({name, sqlType})

    // Check the inputs to grouping, including the same totals/delta routing.
    // This is a separate statement so even an entirely invisible result fails.
    const guarded = discriminatorName && !allowed && !meta.unconditionalRead
    // The manager returns an empty value table for a reversed interval.
    const checkRange = helpers.invocation !== "manager" && op !== "turnovers" && op !== "balance" && beginArg?.argument && endArg?.argument
    let intervalGuard = ""
    if (checkRange) {
        const start = decodeBoundExprs$(beginArg, true, hasPadj)
        const end = decodeBoundExprs$(endArg, true, hasPadj)
        const plain = (b: DecodedBoundExprs$) => `${b.rec} IS NULL AND COALESCE(${b.adj}, 0) = 0`
        intervalGuard = `\n    SELECT a_accounting_check_interval(${start.period}, ${end.period}, ${plain(start)} AND ${start.incl}, ${plain(end)} AND NOT ${end.incl});`
    }
    const guard = intervalGuard + (guarded
        ? `\n    SELECT a_accounting_require_scope(${ql(discriminatorName)}, ARRAY[${functionArgs.map(a => a.name + "::text").join(", ")}]::text[]);`
        : "")
    function finish(sql: string, scope: string) {
        if (!guarded) return {sql, signature}
        const args = functionArgs.map((a, i) =>
            `(input_args[${i+1}])::${helpers.qualified(a.typeSchema ?? schema, a.typeName)}${a.isList ? "[]" : ""} AS ${a.name}`)
        const checksType = needsAccountType && !isAccountActive && accountCondition !== "TRUE"
            && (op === "balance" || op === "balance_and_turnovers")
        const checked = checksType ? `SELECT jsonb_build_array((${scope}),
            (SELECT count(*) FROM a_accounting_account_meta m
             WHERE m."coa_type_id" = ${coaIdLit} AND (${acctMetaCondition$(accountCondition, "m", qi)})))` : scope
        const accessQuery = args.length ? `SELECT (${checked}) FROM (SELECT ${args.join(", ")}) bound_args` : checked
        return {sql, signature, accessQuery}
    }

    // Propagate the access signal only through groups surviving HAVING.
    // Compare input counts by key so that hiding a row in several groups
    // cannot be masked by an unchanged row count in the final projection.
    const groupScope = (inputs: string, keys: string[], having: string[]) => {
        const base = `FROM (${inputs}) u`
        if (!keys.length) return `SELECT count(*) ${base}`
        const cols = keys.join(", ")
        return `SELECT coalesce(jsonb_agg(g.item ORDER BY g.item),'[]'::jsonb)
        FROM (SELECT jsonb_build_array(ROW(${cols}), count(*)) AS item
              ${base} GROUP BY ${cols} HAVING ${having.join(" OR ")}) g`
    }

    // 1. RECORDS WITH EXT DIMENSIONS
    if (op === "records_with_ext_dimensions") {
        const fields = accountingRecordColumns$(sourceType, !helpers.journal)
        for (const field of fields) addRet(field.name, helpers.domainSql(field))
        const bStart = decodeBoundExprs$(beginArg, true, hasPadj)
        const bEnd = decodeBoundExprs$(endArg, true, hasPadj)
        // In a RecordsWithExtDimensions condition each side and index names an ED
        // binding. Reusing it tests the same kind/value pair. Projection stays positional.
        const ed = new Map<string,string>()
        const joins: string[] = []
        const filter = condition.replace(/source\."ext_dimension(_type)?(_dr|_cr)?(\d+)\$"/g,
            (_, kind, side, index) => {
                const key = (side ?? "") + index
                let alias = ed.get(key)
                if (!alias) {
                    alias = "ed" + ed.size
                    ed.set(key, alias)
                    for (const name of ["period$", ...(hasPadj ? ["period_adjustment$"] : []), "recorder$", "rn$"])
                        joins.push(`${alias}.${qi(name)} = rg.${qi(name)}`)
                    if (meta.correspondence) joins.push(`${alias}."correspond$" = ${side === "_dr" ? 0 : 1}`)
                }
                return `${alias}.${qi(kind ? "kind$" : "val$")}`
            })
        const rowPredicate = remapAccountingCondition$(filter, meta, "records", "rg", qi)
        const condPred = ed.size ? `EXISTS (SELECT FROM ${[...ed.values()]
            .map(alias => qi(sourceType.name + "$ed") + " " + alias).join(", ")}
          WHERE ${joins.join(" AND ")} AND (${rowPredicate}))` : rowPredicate
        const recExprs = fields.map(f => `rg.${qi(f.column)} AS ${qi(f.name)}`)
        const from = `FROM ${qi(sourceType.name)} rg
    WHERE ${sargableRangeSql$("rg", bStart, hasPadj, "lower")}
      AND ${sargableRangeSql$("rg", bEnd, hasPadj, "upper")}
      AND (${condPred})`

        const sql = `CREATE FUNCTION ${helpers.qualified(schema, functionName)}(${allParams.join(", ")})
RETURNS TABLE (${returnCols.map(c => `${qi(c.name)} ${c.sqlType}`).join(", ")})
LANGUAGE sql STABLE SECURITY INVOKER
BEGIN ATOMIC${guard}
    SELECT ${recExprs.join(", ")}
    ${from};
END;`
        return finish(sql, `SELECT count(*) ${from}`)
    }

    const validateList = (arg: string | undefined, side: "" | "dr" | "cr" | "balanced") => {
        if (!arg) return ""
        const prefix = side === "balanced" ? "balanced_ext_dimension" : side ? "ext_dimension_" + side : "ext_dimension"
        const field = side === "balanced" ? "BalancedExtDimension" : "ExtDimension" + (side === "dr" ? "Dr" : side === "cr" ? "Cr" : "")
        const requested = Array.from({length: maxExt}, (_, i) => i + 1)
            .filter(i => referencedFields?.has(prefix + i + "$") || condition.includes(`source."${prefix}${i}$"`))
        return `\n    SELECT a_accounting_check_ext_kinds(${arg}, ${maxExt}, ARRAY[${requested.join(", ")}]::integer[], ${ql(field)});`
    }

    // A Record or Recorder always selects document detail, even if the
    // caller projects no date fields. Auto selects only the requested keys.
    const automatic = periodicity === "auto"
    const explicitRecord = periodicity === "record" || periodicity === "recorder"
    const document = explicitRecord || (automatic && auto.recorder)
    const line = periodicity === "record" || (automatic && auto.line)
    const adjustment = hasPadj && (explicitRecord || automatic &&
        (!referencedFields || referencedFields.has("period_adjustment$") ||
            op === "balance_and_turnovers" && (document || line)))
    const calendars = automatic ? auto.calendars : []
    const hasPeriodCol = op !== "balance" && periodicity !== "none" && !automatic
    if (hasPeriodCol) addRet("period$", "timestamp without time zone")
    for (const c of calendars) addRet(c + "_period$", "timestamp without time zone")
    if (adjustment) addRet("period_adjustment$", "integer")
    if (document) addRet("recorder$", op === "balance_and_turnovers" ? "uuid" : recDomainSql)
    if (line) addRet("rn$", "integer")
    const periodColumns = [...returnCols]
    const detail = line || adjustment || document
    // The Auto running balance still orders individual events by their source
    // second. Keep this key private so that it cannot become a result column.
    if (automatic && detail && op === "balance_and_turnovers") {
        if (line && !document) periodColumns.splice(periodColumns.length - 1, 0, {name:"recorder$", sqlType:"uuid"})
        periodColumns.unshift({name:"_accounting_moment$", sqlType:"timestamp without time zone"})
    }
    const periodGroupCols = periodColumns.map(c => qi(c.name))
    const planPeriod = automatic ? (detail ? "recorder" : (calendars[0] ?? "none")) : periodicity
    const bBegin = decodeBoundExprs$(beginArg, true, hasPadj)
    const bEnd = decodeBoundExprs$(endArg, true, hasPadj)
    const pStart = `COALESCE(${bBegin.period}, '0001-01-01'::timestamp)`
    const bucket = (time: string, name: string) => {
        if (name === "_accounting_moment$" || name === "period$" && explicitRecord) return time
        const size = name === "period$" ? periodicity : name.slice(0, -"_period$".length)
        return helpers.calendarBucket(size, time, pStart)
    }
    const periodExprs = (time: string | undefined, source?: string, boundary = false) => periodColumns.map(c => {
        const col = qi(c.name)
        if (time && c.sqlType === "timestamp without time zone") return `${bucket(time, c.name)} AS ${col}`
        if (source) return `${source}.${col}`
        if (boundary && c.name === "recorder$") return `${accountingUndefinedRecorder$} AS ${col}`
        if (boundary && c.sqlType === "integer") return `0::integer AS ${col}`
        return `NULL::${c.sqlType} AS ${col}`
    })
    const extraColsFor = (alias: string, isRg: boolean) =>
        periodExprs(`${alias}."period$"`, isRg ? alias : undefined)

    // 2. DR CR TURNOVERS
    if (op === "drcr_turnovers") {
        if (!meta.correspondence) throw new Error(`Accounting register ${sourceType.name} does not support DrCrTurnovers`)
        addRet("account_dr$", meta.coaRefTypeName)
        for (let i = 1; i <= maxExt; i++) addRet(`ext_dimension_dr${i}$`, meta.extDimUnionTypeName)
        addRet("account_cr$", meta.coaRefTypeName)
        for (let i = 1; i <= maxExt; i++) addRet(`ext_dimension_cr${i}$`, meta.extDimUnionTypeName)
        for (const dim of meta.dimensions) {
            const t = helpers.domainSql(dim)
            if (dim.balance) addRet(dim.col!, t)
            else { addRet(dim.drCol!, t); addRet(dim.crCol!, t) }
        }
        for (const res of meta.resources) {
            const base = resourceBaseName$(res)
            const t = `numeric(38,${res.precision})`
            if (res.balance) addRet(`${base}_turnover$`, t)
            else { addRet(`${base}_turnover_dr$`, t); addRet(`${base}_turnover_ct$`, t) }
        }



        // On each side, positions used in expressions match by ordinal. A selected resource
        // can additionally require the list to build per-account extra-dimension flags.
        const positions = (side: "dr" | "cr") => Array.from({length: maxExt}, (_, i) => i + 1)
            .filter(i => !referencedFields || referencedFields.has(`ext_dimension_${side}${i}$`)
                || condition.includes(`source."ext_dimension_${side}${i}$"`))
        const drPositions = positions("dr")
        const crPositions = positions("cr")
        const slotsDr = drPositions.length > 0
        const slotsCr = crPositions.length > 0
        const drKinds = slotsDr ? extKindsDrArg : undefined
        const crKinds = slotsCr ? extKindsCrArg : undefined
        const hasExt = slotsDr || slotsCr
        const activeFlags = [...new Set(meta.resources.flatMap((r, i) =>
            r.extDimFlag && activeResSet.has(i) ? [r.extDimFlag] : []))]
        const hasExtFlags = activeFlags.length > 0
        // Empty sides have a typed reference but no account metadata.
        const sidePredicate = (alias: "ct" | "rg", side: "dr" | "cr", predicate: string) =>
            acctMetaCondition$(predicate.replaceAll(`source."account_${side}$"`, `${alias}."account_${side}$"`), "am_" + side, qi)
        const condPred = singularCondition$(condition, meta, "ct", qi)
        const valueAt = (side: "dr" | "cr", i: number) => {
            const slots = side === "dr" ? meta.extSlotsDr : meta.extSlotsCr
            const explicit = side === "dr" ? drKinds : crKinds
            return explicit
                ? mainSlotsKindValueExpr$("rg", slots, maxExt, `am_${side}."kinds"[${i}]`, qi)
                : `rg.${qi(slots[i - 1].valCol)}`
        }
        let rowCondition = condition
        for (const side of ["dr", "cr"] as const) {
            for (let i = 1; i <= maxExt; i++) {
                const field = `source."ext_dimension_${side}${i}$"`
                if (rowCondition.includes(field)) rowCondition = rowCondition.replaceAll(field, () => `(${valueAt(side, i)})`)
            }
        }
        const rgCondPred = remapAccountingCondition$(rowCondition, meta, "drcr", "rg", qi)

        const disabled = activeFlags.map(flag => `COALESCE((e."flags" ->> ${ql(flag)})::boolean, FALSE) = FALSE`).join(" OR ") || "FALSE"
        const drcrSlotCteSql = (cteName: string, kindsArg: string, used: number[], accPredAlias: string, accConditionStr: string) => `${cteName}_candidate AS MATERIALIZED (
        SELECT ${accPredAlias}."account_ref", ${accPredAlias}."flags", pos.*
        FROM a_accounting_account_meta ${accPredAlias}
        CROSS JOIN LATERAL (
            SELECT
                array_agg(k_ord.kind_id ORDER BY k_ord.ord) AS kinds,
                array_agg(e."flags" ORDER BY k_ord.ord) AS sflags,
                count(e."kind_ref") FILTER (WHERE k_ord.ord IN (${used.join(", ") || "NULL"})) AS matched_cnt,
                count(e."kind_ref") = count(*) AS complete,
                bool_or(${disabled}) AS disabled
            FROM unnest(${kindsArg}::uuid[]) WITH ORDINALITY AS k_ord(kind_id, ord)
            LEFT JOIN a_accounting_account_ext_dim e
              ON e."coa_type_id" = ${coaIdLit}
             AND e."account_ref" = ${accPredAlias}."account_ref"
             AND e."kind_ref" = k_ord.kind_id
        ) pos
        WHERE ${accPredAlias}."coa_type_id" = ${coaIdLit}
          AND pos.matched_cnt = ${used.length}
          AND (${acctMetaCondition$(accConditionStr, accPredAlias, qi)})
    ), ${cteName}_mask AS MATERIALIZED (
        SELECT EXISTS(SELECT FROM ${cteName}_candidate c WHERE c.complete AND c.disabled) AS needed
    ), ${cteName} AS MATERIALIZED (
        SELECT c.*, m.needed FROM ${cteName}_candidate c CROSS JOIN ${cteName}_mask m
        WHERE NOT m.needed OR c.complete
    )`
        const matchUnprojected = (side: "dr" | "cr", source: "ct" | "rg") => {
            const kinds = side === "dr" ? extKindsDrArg : extKindsCrArg
            if (!kinds || !hasExtFlags || (side === "dr" ? slotsDr : slotsCr)) return "TRUE"
            return `NOT (SELECT needed FROM acct_slots_${side}_mask)
                OR ${source}."account_${side}$"::uuid = a_accounting_empty_uuid(${coaIdLit})
                OR EXISTS(SELECT FROM acct_slots_${side} a WHERE a.account_ref = ${source}."account_${side}$"::uuid)`
        }
        const drcrCtes: string[] = []
        if (!hasExt) {
            drcrCtes.push(`tplan AS MATERIALIZED (
        SELECT * FROM a_accounting_turnover_plan(${typeIdLit}, ${bBegin.period}, ${bBegin.adj}, ${bBegin.rec}, ${bBegin.incl}, ${bEnd.period}, ${bEnd.adj}, ${bEnd.rec}, ${bEnd.incl}, ${ql(planPeriod)}, 'ct')
    )`)
        }
        if (extKindsDrArg && (slotsDr || hasExtFlags))
            drcrCtes.push(drcrSlotCteSql("acct_slots_dr", extKindsDrArg, drPositions, "am_dr", accountConditionDr))
        if (extKindsCrArg && (slotsCr || hasExtFlags))
            drcrCtes.push(drcrSlotCteSql("acct_slots_cr", extKindsCrArg, crPositions, "am_cr", accountConditionCr))
        const ownSlots = (side: "dr" | "cr") => `acct_slots_${side} AS MATERIALIZED (
        SELECT a."account_ref", a."flags", x.sflags
        FROM a_accounting_account_meta a
        CROSS JOIN LATERAL (
            SELECT array_agg(e."flags" ORDER BY e."line_no") AS sflags
            FROM a_accounting_account_ext_dim e
            WHERE e."coa_type_id" = a."coa_type_id" AND e."account_ref" = a."account_ref"
        ) x
        WHERE a."coa_type_id" = ${coaIdLit}
    )`
        if (slotsDr && !drKinds) drcrCtes.push(ownSlots("dr"))
        if (slotsCr && !crKinds) drcrCtes.push(ownSlots("cr"))

        const ctArms: string[] = []
        if (!hasExt) {
            const ctDims = meta.dimensions.flatMap(d => d.balance ? [`ct.${qi(d.col!)}`] : [`ct.${qi(d.drCol!)}`, `ct.${qi(d.crCol!)}`])
            const ctExts = [
                ...Array.from({length: maxExt}, (_, i) => `NULL::${meta.extDimUnionTypeName} AS "ext_dimension_dr${i + 1}$"`),
                ...Array.from({length: maxExt}, (_, i) => `NULL::${meta.extDimUnionTypeName} AS "ext_dimension_cr${i + 1}$"`),
            ]
            const ctRes = meta.resources.flatMap(r => {
                const base = resourceBaseName$(r)
                if (r.balance) return [`ct.${qi(r.col!)} AS ${qi(base + "_d$")}`]
                return [`ct.${qi(r.drCol!)} AS ${qi(base + "_dr$")}`, `ct.${qi(r.crCol!)} AS ${qi(base + "_cr$")}`]
            })
            ctArms.push(`SELECT ${[...extraColsFor("ct", false), `ct."account_dr$"`, `ct."account_cr$"`, ...ctExts, ...ctDims, ...ctRes].join(", ")}
    FROM ${qi(sourceType.name + "$ct")} ct
    LEFT JOIN a_accounting_account_meta am_dr ON am_dr."coa_type_id" = ${coaIdLit} AND am_dr."account_ref" = ct."account_dr$"::uuid
    LEFT JOIN a_accounting_account_meta am_cr ON am_cr."coa_type_id" = ${coaIdLit} AND am_cr."account_ref" = ct."account_cr$"::uuid
    WHERE (SELECT tp.at_from IS NOT NULL FROM tplan tp)
      AND ct."period$" >= (SELECT tp.at_from FROM tplan tp)
      AND ct."period$" < (SELECT tp.at_to_excl FROM tplan tp)
      AND (${matchUnprojected("dr", "ct")}) AND (${matchUnprojected("cr", "ct")})
      AND (${sidePredicate("ct", "dr", accountConditionDr)}) AND (${sidePredicate("ct", "cr", accountConditionCr)}) AND (${condPred})`)
        }

        const rgDims = meta.dimensions.flatMap(d => d.balance ? [d.col!] : [d.drCol!, d.crCol!])
            .map(name => ({expr:`rg.${qi(name)}`, alias:qi(name)}))
        const joinAccounts = (side: "dr" | "cr", kinds: string | undefined, slots: boolean) => {
            const on = `am_${side}."account_ref" = rg."account_${side}$"::uuid`
            if (kinds || slots) return `${kinds ? "JOIN" : "LEFT JOIN"} acct_slots_${side} am_${side} ON ${on}`
            return `LEFT JOIN a_accounting_account_meta am_${side} ON am_${side}."coa_type_id" = ${coaIdLit} AND ${on}`
        }
        const drJoinSql = joinAccounts("dr", drKinds, slotsDr)
        const crJoinSql = joinAccounts("cr", crKinds, slotsCr)

        const projectDrCr = (forResourceIndex: number | null): JournalProjection$ => {
            const flagName = forResourceIndex !== null ? meta.resources[forResourceIndex].extDimFlag : undefined
            const extColumns = (side: "dr" | "cr") => Array.from({length: maxExt}, (_, index) => {
                const i = index + 1
                const field = `ext_dimension_${side}${i}$`
                if (referencedFields && !referencedFields.has(field))
                    return {expr:`NULL::${meta.extDimUnionTypeName}`, alias:qi(field)}
                const expression = valueAt(side, i)
                const unmasked = (side === "dr" ? drKinds : crKinds) ? `NOT am_${side}.needed OR ` : ""
                const value = flagName
                    ? `CASE WHEN ${unmasked}COALESCE((am_${side}."sflags"[${i}] ->> ${ql(flagName)})::boolean, FALSE) THEN ${expression} ELSE NULL::${meta.extDimUnionTypeName} END`
                    : expression
                return {expr:value, alias:qi(field)}
            })
            const rgExtsDr = extColumns("dr")
            const rgExtsCr = extColumns("cr")
            const rgRes = meta.resources.flatMap((r, idx) => {
                const base = resourceBaseName$(r)
                const t = `numeric(38,${r.precision})`
                const activeThis = forResourceIndex === null || forResourceIndex === idx
                if (r.balance) {
                    return [{expr:`${activeThis ? "rg." + qi(r.col!) : "0"}::${t}`, alias:qi(base + "_d$")}]
                }
                return [r.drCol!, r.crCol!].map((column, i) => {
                    const raw = "rg." + qi(column)
                    const value = activeThis ? raw : `(CASE WHEN ${raw} IS NOT NULL THEN 0 END)`
                    return {expr:`${value}::${t}`, alias:qi(base + (i ? "_cr$" : "_dr$"))}
                })
            })
            const keys = [
                {expr:'rg."account_dr$"', alias:'"account_dr$"'},
                {expr:'rg."account_cr$"', alias:'"account_cr$"'},
                ...rgExtsDr, ...rgExtsCr, ...rgDims,
            ]
            return {keys, values:rgRes}
        }

        const journalSql = (gatePred: string, extraWindowPred: string) => {
            const preds = [
                gatePred,
                `rg."active$"`,
                sargableRangeSql$("rg", bBegin, hasPadj, "lower"),
                sargableRangeSql$("rg", bEnd, hasPadj, "upper"),
                extraWindowPred,
                slotsDr && !drKinds ? `am_dr.account_ref IS NOT NULL OR a_accounting_is_empty_ref(rg."account_dr$"::uuid)` : "TRUE",
                slotsCr && !crKinds ? `am_cr.account_ref IS NOT NULL OR a_accounting_is_empty_ref(rg."account_cr$"::uuid)` : "TRUE",
                drKinds ? "TRUE" : sidePredicate("rg", "dr", accountConditionDr),
                crKinds ? "TRUE" : sidePredicate("rg", "cr", accountConditionCr),
                matchUnprojected("dr", "rg"), matchUnprojected("cr", "rg"),
                rgCondPred,
            ]
            return `FROM ${qi(sourceType.name)} rg
    ${drJoinSql}
    ${crJoinSql}
    WHERE ${preds.map(p => `(${p})`).join("\n      AND ")}`
        }
        const journalLeg = (row: JournalProjection$, from: string) =>
            `SELECT ${[...extraColsFor("rg", true), ...columnList$(row.keys), ...columnList$(row.values)].join(", ")}
    ${from}`
        if (hasExt) {
            const indexes = hasExtFlags ? [...activeResSet] : [null]
            const rows = indexes.map(projectDrCr)
            const from = journalSql("TRUE", "TRUE")
            const summary = meta.unconditionalRead && !periodColumns.length && rows.length > 1
                ? groupedDrCrSql$(rows, from) : undefined
            if (summary) ctArms.push(summary)
            else ctArms.push(...rows.map(row => journalLeg(row, from)))
        } else {
            const row = projectDrCr(null)
            ctArms.push(journalLeg(row, journalSql("(SELECT tp.head_active FROM tplan tp)", `rg."period$" < (SELECT COALESCE(tp.head_to_excl, 'infinity'::timestamp) FROM tplan tp)`)))
            ctArms.push(journalLeg(row, journalSql("(SELECT tp.tail_active FROM tplan tp)", `rg."period$" >= (SELECT COALESCE(tp.tail_from, '-infinity'::timestamp) FROM tplan tp)`)))
        }

        const isAccDrActive = !referencedFields || referencedFields.has("account_dr$")
        const isAccCrActive = !referencedFields || referencedFields.has("account_cr$")
        const isExtDrActive = (slot1Based: number) => !referencedFields || referencedFields.has(`ext_dimension_dr${slot1Based}$`)
        const isExtCrActive = (slot1Based: number) => !referencedFields || referencedFields.has(`ext_dimension_cr${slot1Based}$`)
        const drcrActiveKeys = [
            ...periodGroupCols,
            ...(isAccDrActive ? [`"account_dr$"`] : []),
            ...(isAccCrActive ? [`"account_cr$"`] : []),
            ...Array.from({length: maxExt}, (_, i) => i + 1).filter(isExtDrActive).map(i => `"ext_dimension_dr${i}$"`),
            ...Array.from({length: maxExt}, (_, i) => i + 1).filter(isExtCrActive).map(i => `"ext_dimension_cr${i}$"`),
            ...meta.dimensions.flatMap(d => d.balance
                ? (isDimActive(d.col!) ? [qi(d.col!)] : [])
                : [...(isDimActive(d.drCol!) ? [qi(d.drCol!)] : []), ...(isDimActive(d.crCol!) ? [qi(d.crCol!)] : [])]),
        ]
        const drcrActiveKeySet = new Set(drcrActiveKeys)
        const drcrRetCountKeys = returnCols.length - meta.resources.reduce((n, r) => n + (r.balance ? 1 : 2), 0)
        const drcrSelectKeys = returnCols.slice(0, drcrRetCountKeys).map(c =>
            drcrActiveKeySet.has(qi(c.name)) ? `u.${qi(c.name)}` : `NULL::${c.sqlType} AS ${qi(c.name)}`,
        )
        // Fill missing aggregates for the whole interval only on a CT plan,
        // including rows calculated from a partial month at either end.
        const drcrSum = (key: string) => {
            const sum = `SUM(u.${qi(key)})`
            if (hasExt) return sum
            return `COALESCE(${sum}, CASE WHEN (SELECT at_from IS NOT NULL FROM tplan) THEN 0 END)`
        }
        const sumRes = meta.resources.flatMap((r, idx) => {
            const base = resourceBaseName$(r)
            const t = `numeric(38,${r.precision})`
            if (!activeResSet.has(idx)) {
                if (r.balance) return [`0::${t} AS ${qi(base + "_turnover$")}`]
                return [`0::${t} AS ${qi(base + "_turnover_dr$")}`, `0::${t} AS ${qi(base + "_turnover_ct$")}`]
            }
            if (r.balance) return [`${drcrSum(base + "_d$")}::${t} AS ${qi(base + "_turnover$")}`]
            return [`${drcrSum(base + "_dr$")}::${t} AS ${qi(base + "_turnover_dr$")}`, `${drcrSum(base + "_cr$")}::${t} AS ${qi(base + "_turnover_ct$")}`]
        })
        const havingRes = meta.resources.flatMap((r, idx) => {
            if (!activeResSet.has(idx)) return []
            const base = resourceBaseName$(r)
            if (r.balance) return [`SUM(u.${qi(base + "_d$")}) <> 0`]
            const sides = [["dr", "dr"], ["ct", "cr"]].filter(([key]) =>
                matchedResSet.size === 0 || projects(base + "_turnover_" + key + "$"))
            return sides.map(([, field]) => `SUM(u.${qi(base + "_" + field + "$")}) <> 0`)
        })

        const prefix = drcrCtes.length ? `WITH ${drcrCtes.join(",\n    ")}\n    ` : ""
        const inputs = ctArms.join("\n    UNION ALL\n    ")
        const sql = `CREATE FUNCTION ${helpers.qualified(schema, functionName)}(${allParams.join(", ")})
RETURNS TABLE (${returnCols.map(c => `${qi(c.name)} ${c.sqlType}`).join(", ")})
LANGUAGE sql STABLE SECURITY INVOKER
BEGIN ATOMIC${validateList(extKindsDrArg,"dr")}${validateList(extKindsCrArg,"cr")}${hasExt ? `\n    SELECT a_accounting_require_totals_enabled(${typeIdLit});` : ""}${guard}
    ${prefix}SELECT ${[...drcrSelectKeys, ...sumRes].join(", ")}
    FROM (${inputs}) u
    ${drcrActiveKeys.length ? `GROUP BY ${drcrActiveKeys.map(k => `u.${k}`).join(", ")}` : ""}
    ${drcrActiveKeys.length ? `HAVING ${havingRes.join(" OR ")}` : ""};
END;`
        return finish(sql, prefix + groupScope(inputs, drcrActiveKeys.map(k => "u." + k), havingRes))
    }

    // 3. BALANCE, TURNOVERS, AND BALANCE_AND_TURNOVERS

    addRet("account$", meta.coaRefTypeName)
    for (let i = 1; i <= maxExt; i++) addRet(`ext_dimension${i}$`, meta.extDimUnionTypeName)
    for (const dim of meta.dimensions) addRet(dimensionColName$(dim), helpers.domainSql(dim))
    const balancedDimensions = meta.dimensions.filter(d => !d.balance).map(d => ({
        name: dimensionColName$(d).replace(/\$$/, "") + "_balanced$", dim: d,
    }))
    const hasOpposite = op === "turnovers" && meta.correspondence && (
        !!counterpart?.kinds || (counterpart?.predicate ?? "TRUE") !== "TRUE" || projects("balanced_account$") ||
        balancedDimensions.some(d => projects(d.name) || condition.includes(`source.${qi(d.name)}`)) ||
        Array.from({length: maxExt}, (_, i) => "balanced_ext_dimension" + (i + 1) + "$")
            .some(name => projects(name) || condition.includes(`source.${qi(name)}`)) ||
        meta.resources.some(r => !r.balance && ["$", "_dt$", "_ct$"].some(end =>
            projects(resourceBaseName$(r) + "_balanced_turnover" + end))))
    if (hasOpposite) {
        addRet("balanced_account$", meta.coaRefTypeName)
        for (let i = 1; i <= maxExt; i++) addRet(`balanced_ext_dimension${i}$`, meta.extDimUnionTypeName)
        for (const {name,dim} of balancedDimensions) addRet(name, helpers.domainSql(dim))
    }
    const groupingCount = returnCols.length

    if (op === "balance") {
        for (const r of meta.resources) {
            const b = resourceBaseName$(r), t = `numeric(38,${r.precision})`
            for (const name of balanceNames(b)) addRet(name, t)
        }
    } else if (op === "turnovers") {
        for (const r of meta.resources) {
            const b = resourceBaseName$(r), t = `numeric(38,${r.precision})`
            addRet(`${b}_turnover$`, t); addRet(`${b}_turnover_dt$`, t); addRet(`${b}_turnover_ct$`, t)
            if (hasOpposite && !r.balance) {
                for (const end of ["$", "_dt$", "_ct$"]) addRet(b + "_balanced_turnover" + end, t)
            }
        }
    } else {
        for (const r of meta.resources) {
            const b = resourceBaseName$(r), t = `numeric(38,${r.precision})`
            for (const name of balanceNames(b + "_opening")) addRet(name, t)
            addRet(`${b}_turnover$`, t); addRet(`${b}_turnover_dt$`, t); addRet(`${b}_turnover_ct$`, t)
            for (const name of balanceNames(b + "_closing")) addRet(name, t)
        }
    }

    const ownOrder = !extKindsArg && maxExt > 0 && (!referencedFields ||
        [...referencedFields].some(f => /^ext_dimension\d+\$$/.test(f)) || condition.includes('source."ext_dimension'))
    const withSlots = Boolean(extKindsArg || ownOrder)
    // A posting grants access to the account reference. Access to the chart
    // itself is needed for account fields, type-dependent sides and slots.
    const accountFilter = (column: string) => withSlots ? "TRUE" :
        acctMetaCondition$(accountCondition, "s", qi).replaceAll('s."account_ref"', column)
    const joinAccount = groupAccountType || accountFilter("ref").includes('s."')
    const accountTypeColumn = (withSlots || joinAccount) ? 's."account_type"' : 'NULL::smallint AS "account_type"'
    const acctSlotsCte = ownOrder ? `
    acct_slots AS MATERIALIZED (
        SELECT m."account_ref", m."account_type", m."ext_dim_count", m."flags",
               pos.kinds, pos.slots, pos.tos, pos.sflags
        FROM a_accounting_account_meta m
        CROSS JOIN LATERAL (
            SELECT array_agg(e."kind_ref" ORDER BY e."line_no") AS kinds,
                   array_agg(e."line_no" ORDER BY e."line_no") AS slots,
                   array_agg(e."turnovers_only" ORDER BY e."line_no") AS tos,
                   array_agg(e."flags" ORDER BY e."line_no") AS sflags
            FROM a_accounting_account_ext_dim e
            WHERE e."coa_type_id" = m."coa_type_id" AND e."account_ref" = m."account_ref"
        ) pos
        WHERE m."coa_type_id" = ${coaIdLit}
          AND (${acctMetaCondition$(accountCondition, "m", qi)})
    )` : extKindsArg ? `
    acct_slots AS MATERIALIZED (
        SELECT m."account_ref", m."account_type", m."ext_dim_count", m."flags",
               pos.kinds, pos.slots, pos.tos, pos.sflags
        FROM a_accounting_account_meta m
        CROSS JOIN LATERAL (
            SELECT
                array_agg(k_ord.kind_id ORDER BY k_ord.ord) AS kinds,
                array_agg(e."line_no" ORDER BY k_ord.ord) AS slots,
                array_agg(e."turnovers_only" ORDER BY k_ord.ord) AS tos,
                array_agg(e."flags" ORDER BY k_ord.ord) AS sflags,
                count(*) AS matched_cnt
            FROM unnest(${extKindsArg}::uuid[]) WITH ORDINALITY AS k_ord(kind_id, ord)
            JOIN a_accounting_account_ext_dim e
              ON e."coa_type_id" = ${coaIdLit}
             AND e."account_ref" = m."account_ref"
             AND e."kind_ref" = k_ord.kind_id
        ) pos
        WHERE m."coa_type_id" = ${coaIdLit}
          AND pos.matched_cnt = cardinality(${extKindsArg}::uuid[])
          AND (${acctMetaCondition$(accountCondition, "m", qi)})
    )` : ""

    // With a single balanced resource and one direction we can use just
    // that side of the journal. Its empty SUM is NULL. Combining sides,
    // aggregating monthly totals or applying an account filter fills zero.
    const singleDirection = (grouped: boolean) => {
        if (op !== "turnovers" || grouped || matchedResSet.size !== 1
            || accountCondition !== "TRUE" || (counterpart?.predicate ?? "TRUE") !== "TRUE") return
        const [index] = matchedResSet
        const resource = meta.resources[index]
        const base = resourceBaseName$(resource)
        if (!resource.balance || projects(base + "_turnover$")) return
        const debit = projects(base + "_turnover_dt$")
        const credit = projects(base + "_turnover_ct$")
        if (debit !== credit) return debit ? "dr" : "cr"
    }

    // A correspondence projection needs the journal. The ordinary totals have no opposite side.
    if (hasOpposite) {
        const kinds = counterpart?.kinds
        const keys = returnCols.slice(0, groupingCount)
        const selected = keys.filter((k, i) => i < periodColumns.length || projects(k.name))
        const direction = singleDirection(!!selected.length)
        const active = meta.resources.map((r, i) => ({r, i, name: resourceBaseName$(r)}))
            .filter(({i}) => activeResSet.has(i))
        const ends = ["$", "_dt$", "_ct$"]
        // The reference groups the primary side by distinct accounting flag patterns.
        // Counterpart resources repeat once per pattern. Only primary values are masked.
        const maskRows = active.map(({r, i}) => {
            const enabled = r.extDimFlag ? `COALESCE((flag ->> ${ql(r.extDimFlag)})::boolean, false)` : "true"
            return `(${i}, ARRAY(SELECT ${enabled} FROM unnest(s.sflags) flag))`
        })
        const masked = withSlots && active.some(({r}) => !!r.extDimFlag)
        const maskJoin = masked ? `CROSS JOIN LATERAL (
                SELECT array_agg(idx) AS measures, bits FROM (VALUES ${maskRows.join(", ")}) flags(idx, bits)
                GROUP BY bits
            ) mask` : ""
        const sideSql = (side: "dr" | "cr") => {
            const other = side === "dr" ? "cr" : "dr"
            const account = `rg."account_${side}$"`
            const opposite = `rg."account_${other}$"`
            const joins = [withSlots ? `JOIN acct_slots s ON s.account_ref = ${account}::uuid` : !joinAccount ? "" :
                `JOIN a_accounting_account_meta s ON s.coa_type_id = ${coaIdLit} AND s.account_ref = ${account}::uuid`]
            const predicates = [`rg."active$"`, `NOT a_accounting_is_empty_ref(${account}::uuid)`,
                sargableRangeSql$("rg", bBegin, hasPadj, "lower"),
                sargableRangeSql$("rg", bEnd, hasPadj, "upper")]
            predicates.push(accountFilter(account))
            if (counterpart && counterpart.predicate !== "TRUE") {
                joins.push(`LEFT JOIN a_accounting_account_meta b ON b.coa_type_id = ${coaIdLit} AND b.account_ref = ${opposite}::uuid`)
                predicates.push(acctMetaCondition$(counterpart.predicate, "b", qi)
                    .replaceAll('source."balanced_account$"', opposite))
            }
            if (kinds) predicates.push(`NOT EXISTS (SELECT FROM unnest(${kinds}::uuid[]) k(id)
                WHERE NOT EXISTS (SELECT FROM a_accounting_account_ext_dim e WHERE e.coa_type_id = ${coaIdLit}
                    AND e.account_ref = ${opposite}::uuid AND e.kind_ref = k.id))`)
            if (masked) joins.push(maskJoin)
            const expr = new Map<string, string>([["account$", account], ["balanced_account$", opposite]])
            const onSide = (d: AccountingDimensionMeta$, s: "dr" | "cr") =>
                "rg." + qi(d.balance ? d.col! : s === "dr" ? d.drCol! : d.crCol!)
            for (const dim of meta.dimensions) expr.set(dimensionColName$(dim), onSide(dim, side))
            for (const {name,dim} of balancedDimensions) expr.set(name, onSide(dim, other))
            const slots = side === "dr" ? meta.extSlotsDr : meta.extSlotsCr
            const oppositeSlots = side === "dr" ? meta.extSlotsCr : meta.extSlotsDr
            for (let i = 1; i <= maxExt; i++) {
                const name = "ext_dimension" + i + "$"
                const oppositeName = "balanced_" + name
                if (withSlots && (projects(name) || condition.includes(`source.${qi(name)}`))) {
                    const val = mainSlotsKindValueExpr$("rg", slots, maxExt, `s.kinds[${i}]`, qi)
                    expr.set(name, masked ? `CASE WHEN mask.bits[${i}] THEN ${val} END` : val)
                }
                if (projects(oppositeName) || condition.includes(`source.${qi(oppositeName)}`)) {
                    expr.set(oppositeName, kinds
                        ? mainSlotsKindValueExpr$("rg", oppositeSlots, maxExt, `(${kinds})[${i}]`, qi)
                        : "rg." + qi(oppositeSlots[i - 1].valCol))
                }
            }
            let filter = condition
            for (const [name, value] of expr) filter = filter.replaceAll(`source.${qi(name)}`, () => "(" + value + ")")
            predicates.push(filter)
            const columns = [...extraColsFor("rg", true),
                ...selected.slice(periodColumns.length).map(k => `${expr.get(k.name)} AS ${qi(k.name)}`)]
            for (const {r, i, name} of active) for (const mirror of [false, true]) {
                const dir = mirror ? other : side
                const col = qi(r.balance ? r.col! : dir === "dr" ? r.drCol! : r.crCol!)
                const raw = `COALESCE(rg.${col}, 0)`
                const value = masked && !mirror ? `(CASE WHEN ${i} = ANY(mask.measures) THEN ${raw} ELSE 0 END)` : raw
                const b = name + (mirror ? "_balanced_turnover" : "_turnover")
                const gross = side === "dr" ? [value, "0"] : ["0", value]
                const amounts = [side === "dr" ? value : `-${value}`, ...gross]
                for (const [index, end] of ends.entries())
                    columns.push(`${amounts[index]} AS ${qi(b + end)}`)
            }
            return `SELECT ${columns.join(", ")} FROM ${qi(sourceType.name)} rg
            ${joins.join("\n            ")}
            WHERE ${predicates.map(p => `(${p})`).join(" AND ")}`
        }
        const projectKeys = keys.map(k => selected.includes(k) ? `u.${qi(k.name)}` : `NULL::${k.sqlType} AS ${qi(k.name)}`)
        const sums = returnCols.slice(groupingCount).map(c => {
            const sum = `SUM(u.${qi(c.name)})`
            const aggregate = !projects(c.name) ? "0" : direction ? sum : `COALESCE(${sum}, 0)`
            return `${aggregate}::${c.sqlType} AS ${qi(c.name)}`
        })
        const having: string[] = []
        for (const suffix of ["_turnover","_balanced_turnover"]) {
            const used = ends.filter(end => active.some(({name,r}) =>
                (suffix === "_turnover" || !r.balance) && projects(name + suffix + end)))
            for (const end of used) for (const {name} of active)
                having.push(`SUM(u.${qi(name + suffix + end)}) <> 0`)
        }
        if (!having.length) for (const {name} of active)
            having.push(`SUM(u.${qi(name + "_turnover_dt$")}) <> 0`, `SUM(u.${qi(name + "_turnover_ct$")}) <> 0`)
        const prefix = acctSlotsCte ? "WITH " + acctSlotsCte + "\n    " : ""
        const inputs = direction ? sideSql(direction) : `${sideSql("dr")}\n    UNION ALL\n    ${sideSql("cr")}`
        const sql = `CREATE FUNCTION ${helpers.qualified(schema, functionName)}(${allParams.join(", ")})
RETURNS TABLE (${returnCols.map(c => `${qi(c.name)} ${c.sqlType}`).join(", ")})
LANGUAGE sql STABLE SECURITY INVOKER
BEGIN ATOMIC${validateList(extKindsArg, "")}${validateList(kinds, "balanced")}
    SELECT a_accounting_require_totals_enabled(${typeIdLit});${guard}
    ${prefix}SELECT ${[...projectKeys, ...sums].join(", ")}
    FROM (${inputs}) u
    ${selected.length ? `GROUP BY ${selected.map(k => "u." + qi(k.name)).join(", ")} HAVING ${having.join(" OR ")}` : ""};
END;`
        return finish(sql, prefix + groupScope(inputs, selected.map(k => "u." + qi(k.name)), having))
    }

    const atJoinMeta = (k: number, alias = "at") => withSlots
        ? `JOIN acct_slots s ON s."account_ref" = ${alias}."account$"::uuid AND s."ext_dim_count" = ${k}`
        : !joinAccount ? "" : `JOIN a_accounting_account_meta s ON s."coa_type_id" = ${coaIdLit} AND s."account_ref" = ${alias}."account$"::uuid`

    const atValue = (k: number, slot: number) => {
        if (!withSlots || !k) return `NULL::${meta.extDimUnionTypeName}`
        return `CASE WHEN cardinality(s."kinds") < ${slot} THEN NULL::${meta.extDimUnionTypeName} ELSE ${slotsValueExpr$("at", `s."slots"[${slot}]`, k)} END`
    }
    const atExtExprs = (k: number) => Array.from({length: maxExt}, (_, idx) => {
        const slot = idx + 1
        return `${atValue(isExtActive(slot) ? k : 0, slot)} AS "ext_dimension${slot}$"`
    })
    const atDimCols = meta.dimensions.map(d => `at.${qi(dimensionColName$(d))}`)
    const atCondPred = (k: number) => accountFilter('at."account$"') + " AND (" + singularCondition$(condition, meta, "at", qi)
        .replace(/at\."ext_dimension(\d+)\$"/g, (_, pos) => "(" + atValue(k, Number(pos)) + ")") + ")"
    const minAtCount = extKindsArg ? 1 : 0
    const maxAtCount = withSlots ? maxExt : 0
    const atAuxScope = ownOrder ? "'at'" : extKindsArg ? "'at_ext'" : "'at0'"

    // BALANCE IMPLEMENTATION
    if (op === "balance") {
        const bAt = decodeBoundExprs$(atArg, false, hasPadj)
        const unionArms: string[] = []
        for (let c = minAtCount; c <= maxAtCount; c++) {
            const atRes = meta.resources.map(r => `at.${qi(r.col ?? r.name)} AS ${qi(resourceBaseName$(r) + "_d$")}`)
            const nonZero = meta.resources.flatMap((r, i) =>
                activeResSet.has(i) ? [`at.${qi(r.col ?? r.name)} <> 0`] : [])
            unionArms.push(`SELECT at."account$", ${accountTypeColumn}, ${[...atExtExprs(c), ...atDimCols, ...atRes].join(", ")}
    FROM ${qi(sourceType.name + "$at" + c)} at
    ${atJoinMeta(c)}
    WHERE (SELECT bp.anchor_period IS NOT NULL FROM bplan bp)
      AND at."period$" = (SELECT bp.anchor_period FROM bplan bp)
      AND (${nonZero.join(" OR ")}) AND (${atCondPred(c)})`)
        }
        const deltaSignExpr = `(SELECT bp.delta_sign FROM bplan bp)`
        const deltaWindowPreds = balanceDeltaWindow$("bplan", hasPadj)
        if (meta.correspondence) {
            const drCond = remapAccountingCondition$(condition, meta, "dr", "rg", qi)
            const crCond = remapAccountingCondition$(condition, meta, "cr", "rg", qi)
            unionArms.push(...buildDeltaBranchSql$("dr", deltaSignExpr, false, sourceType, meta, helpers, [...deltaWindowPreds, drCond], withSlots, accountFilter, joinAccount, "balance", "", "", activeResSet))
            unionArms.push(...buildDeltaBranchSql$("cr", deltaSignExpr, false, sourceType, meta, helpers, [...deltaWindowPreds, crCond], withSlots, accountFilter, joinAccount, "balance", "", "", activeResSet))
        } else {
            const singleCond = remapAccountingCondition$(condition, meta, "single", "rg", qi)
            unionArms.push(...buildDeltaBranchSql$("single", deltaSignExpr, false, sourceType, meta, helpers, [...deltaWindowPreds, singleCond], withSlots, accountFilter, joinAccount, "balance", "", "", activeResSet))
        }

        const activeBalKeys = [
            ...(isAccountActive ? [`"account$"`] : []),
            ...Array.from({length: maxExt}, (_, i) => i + 1).filter(isExtActive).map(i => `"ext_dimension${i}$"`),
            ...meta.dimensions.map(d => dimensionColName$(d)).filter(isDimActive).map(c => qi(c)),
        ]
        const activeBalKeySet = new Set(activeBalKeys)
        const balRetKeyCount = returnCols.length - meta.resources.length * 5
        const selectBalKeys = returnCols.slice(0, balRetKeyCount).map(c =>
            activeBalKeySet.has(qi(c.name)) ? `u.${qi(c.name)}` : `NULL::${c.sqlType} AS ${qi(c.name)}`,
        )
        const balGroupCols = [...activeBalKeys.map(k => `u.${k}`), ...(groupAccountType ? ['u."account_type"'] : [])]
        const parts = meta.resources.flatMap((r, idx) => {
            const b = resourceBaseName$(r), t = `numeric(38,${r.precision})`
            const value = `COALESCE(SUM(u.${qi(b + "_d$")}), 0)::${t}`
            return balanceParts(b, value, t, "u", activeResSet.has(idx))
        })
        const resSelects = parts.map(p => `${p.expression} AS ${qi(p.name)}`)
        const checkValues = parts.filter(p => projects(p.name)).map(p => p.expression)
        const havingCols = (checkValues.length ? checkValues : meta.resources.map(r =>
            `SUM(u.${qi(resourceBaseName$(r) + "_d$")})`)).map(expr => `${expr} <> 0`)

        const plans = `WITH ${acctSlotsCte ? acctSlotsCte + ",\n    " : ""}bplan AS MATERIALIZED (
        SELECT * FROM a_accounting_balance_plan(${typeIdLit}, ${bAt.period}, ${bAt.adj}, ${bAt.rec}, ${bAt.incl}, ${atAuxScope})
    )`
        const inputs = unionArms.join("\n    UNION ALL\n    ")
        const sql = `CREATE FUNCTION ${helpers.qualified(schema, functionName)}(${allParams.join(", ")})
RETURNS TABLE (${returnCols.map(c => `${qi(c.name)} ${c.sqlType}`).join(", ")})
LANGUAGE sql STABLE SECURITY INVOKER
BEGIN ATOMIC${validateList(extKindsArg, "")}${guard}
    ${plans}
    SELECT ${[...selectBalKeys, ...resSelects].join(", ")}
    FROM (${inputs}) u
    ${balGroupCols.length ? `GROUP BY ${balGroupCols.join(", ")}` : ""}
    ${balGroupCols.length ? `HAVING ${havingCols.join(" OR ")}` : ""};
END;`
        return finish(sql, plans + " " + groupScope(inputs, balGroupCols, havingCols))
    }

    // 4. TURNOVERS IMPLEMENTATION


    if (op === "turnovers") {
        const unionArms: string[] = []
        for (let c = minAtCount; c <= maxAtCount; c++) {
            const atRes = meta.resources.flatMap(r => {
                const b = resourceBaseName$(r)
                return [
                    `(at.${qi(b + "_turnover_dt$")} - at.${qi(b + "_turnover_ct$")})::numeric(21,${r.precision}) AS ${qi(b + "_t$")}`,
                    `at.${qi(b + "_turnover_dt$")} AS ${qi(b + "_dt$")}`,
                    `at.${qi(b + "_turnover_ct$")} AS ${qi(b + "_ct$")}`,
                ]
            })
            unionArms.push(`SELECT ${[...extraColsFor("at", false), `at."account$"`, accountTypeColumn, ...atExtExprs(c), ...atDimCols, ...atRes].join(", ")}
    FROM ${qi(sourceType.name + "$at" + c)} at
    ${atJoinMeta(c)}
    WHERE (SELECT tp.at_from IS NOT NULL FROM tplan tp)
      AND at."period$" >= (SELECT tp.at_from FROM tplan tp)
      AND at."period$" < (SELECT tp.at_to_excl FROM tplan tp)
      AND (${atCondPred(c)})`)
        }

        const rgBasePreds = [
            sargableRangeSql$("rg", bBegin, hasPadj, "lower"),
            sargableRangeSql$("rg", bEnd, hasPadj, "upper"),
        ]
        const rgExtraPeriod = extraColsFor("rg", true).join(", ")
        const direction = singleDirection(!!periodGroupCols.length || isAccountActive ||
            meta.dimensions.some(d => isDimActive(dimensionColName$(d))) ||
            Array.from({length:maxExt}, (_,i) => i + 1).some(isExtActive))
        const totalsInUse = "(SELECT at_from IS NOT NULL FROM tplan)"

        const addTurnoversRg = (gatePreds: readonly string[]) => {
            const preds = [...gatePreds, ...rgBasePreds]
            if (meta.correspondence) {
                unionArms.push(...buildDeltaBranchSql$("dr", "1", true, sourceType, meta, helpers, [...preds, direction === "cr" ? totalsInUse : "TRUE", remapAccountingCondition$(condition, meta, "dr", "rg", qi)], withSlots, accountFilter, joinAccount, "turnovers", rgExtraPeriod, "", activeResSet))
                unionArms.push(...buildDeltaBranchSql$("cr", "1", true, sourceType, meta, helpers, [...preds, direction === "dr" ? totalsInUse : "TRUE", remapAccountingCondition$(condition, meta, "cr", "rg", qi)], withSlots, accountFilter, joinAccount, "turnovers", rgExtraPeriod, "", activeResSet))
            } else {
                const sideFilter = direction
                    ? `(${totalsInUse} OR rg."record_type$"::smallint = ${direction === "dr" ? 0 : 1})` : "TRUE"
                unionArms.push(...buildDeltaBranchSql$("single", "1", true, sourceType, meta, helpers, [...preds, sideFilter, remapAccountingCondition$(condition, meta, "single", "rg", qi)], withSlots, accountFilter, joinAccount, "turnovers", rgExtraPeriod, "", activeResSet))
            }
        }
        addTurnoversRg([
            `COALESCE((SELECT tp.head_active FROM tplan tp), FALSE)`,
            `rg."period$" < (SELECT COALESCE(tp.head_to_excl, 'infinity'::timestamp) FROM tplan tp)`,
        ])
        addTurnoversRg([
            `COALESCE((SELECT tp.tail_active FROM tplan tp), FALSE)`,
            `rg."period$" >= (SELECT COALESCE(tp.tail_from, '-infinity'::timestamp) FROM tplan tp)`,
        ])

        const activeTrnKeys = [
            ...periodGroupCols,
            ...(isAccountActive ? [`"account$"`] : []),
            ...Array.from({length: maxExt}, (_, i) => i + 1).filter(isExtActive).map(i => `"ext_dimension${i}$"`),
            ...meta.dimensions.map(d => dimensionColName$(d)).filter(isDimActive).map(c => qi(c)),
        ]
        const activeTrnKeySet = new Set(activeTrnKeys)
        const trnRetKeyCount = returnCols.length - meta.resources.length * 3
        const selectTrnKeys = returnCols.slice(0, trnRetKeyCount).map(c =>
            activeTrnKeySet.has(qi(c.name)) ? `u.${qi(c.name)}` : `NULL::${c.sqlType} AS ${qi(c.name)}`,
        )
        const sumTurnover = (col: string) => {
            const sum = `SUM(u.${qi(col)})`
            const empty = direction || !meta.correspondence ? `CASE WHEN ${totalsInUse} THEN 0 END` : "0"
            return `COALESCE(${sum}, ${empty})`
        }
        const sumRes = meta.resources.flatMap((r, idx) => {
            const b = resourceBaseName$(r), t = `numeric(38,${r.precision})`
            if (!activeResSet.has(idx)) {
                return [
                    `0::${t} AS ${qi(b + "_turnover$")}`,
                    `0::${t} AS ${qi(b + "_turnover_dt$")}`,
                    `0::${t} AS ${qi(b + "_turnover_ct$")}`,
                ]
            }
            return [
                `${sumTurnover(b + "_t$")}::${t} AS ${qi(b + "_turnover$")}`,
                `${sumTurnover(b + "_dt$")}::${t} AS ${qi(b + "_turnover_dt$")}`,
                `${sumTurnover(b + "_ct$")}::${t} AS ${qi(b + "_turnover_ct$")}`,
            ]
        })
        const havingCols = meta.resources.flatMap((r, idx) => {
            if (!activeResSet.has(idx)) return []
            const b = resourceBaseName$(r)
            const bl = b.toLowerCase()
            if (referencedFields) {
                const picked: string[] = []
                if (referencedFields.has(`${bl}_turnover_dt$`)) picked.push(`COALESCE(SUM(u.${qi(b + "_dt$")}), 0) <> 0`)
                if (referencedFields.has(`${bl}_turnover_ct$`)) picked.push(`COALESCE(SUM(u.${qi(b + "_ct$")}), 0) <> 0`)
                if (referencedFields.has(`${bl}_turnover$`)) picked.push(`COALESCE(SUM(u.${qi(b + "_t$")}), 0) <> 0`)
                if (picked.length) return picked
            }
            return [`COALESCE(SUM(u.${qi(b + "_dt$")}), 0) <> 0`, `COALESCE(SUM(u.${qi(b + "_ct$")}), 0) <> 0`, `COALESCE(SUM(u.${qi(b + "_t$")}), 0) <> 0`]
        })

        const plans = `WITH ${acctSlotsCte ? acctSlotsCte + ",\n    " : ""}tplan AS MATERIALIZED (
        SELECT * FROM a_accounting_turnover_plan(${typeIdLit}, ${bBegin.period}, ${bBegin.adj}, ${bBegin.rec}, ${bBegin.incl}, ${bEnd.period}, ${bEnd.adj}, ${bEnd.rec}, ${bEnd.incl}, ${ql(planPeriod)}, ${atAuxScope})
    )`
        const inputs = unionArms.join("\n    UNION ALL\n    ")
        const sql = `CREATE FUNCTION ${helpers.qualified(schema, functionName)}(${allParams.join(", ")})
RETURNS TABLE (${returnCols.map(c => `${qi(c.name)} ${c.sqlType}`).join(", ")})
LANGUAGE sql STABLE SECURITY INVOKER
BEGIN ATOMIC${validateList(extKindsArg, "")}${guard}
    ${plans}
    SELECT ${[...selectTrnKeys, ...sumRes].join(", ")}
    FROM (${inputs}) u
    ${activeTrnKeys.length ? `GROUP BY ${activeTrnKeys.map(k => `u.${k}`).join(", ")}` : ""}
    ${activeTrnKeys.length ? `HAVING ${havingCols.join(" OR ")}` : ""};
END;`
        return finish(sql, plans + " " + groupScope(inputs, activeTrnKeys.map(k => "u." + k), havingCols))
    }

    // 5. BALANCE AND TURNOVERS IMPLEMENTATION
    const activeEntityKeys = [
        ...(isAccountActive ? [`"account$"`] : []),
        ...Array.from({length: maxExt}, (_, i) => i + 1).filter(isExtActive).map(i => `"ext_dimension${i}$"`),
        ...meta.dimensions.map(d => dimensionColName$(d)).filter(isDimActive).map(c => qi(c)),
    ]

    const flat = periodGroupCols.length === 0
    const entityGroupWithAcct = [...activeEntityKeys, ...(groupAccountType ? [`"account_type"`] : [])]
    const allGroupCols = [...periodGroupCols, ...activeEntityKeys]
    const batGroupColsWithAcct = [...allGroupCols, ...(groupAccountType ? [`"account_type"`] : [])]

    // Opening balance arms (active only when bBegin.period is non-null)
    const openArms: string[] = []
    for (let c = minAtCount; c <= maxAtCount; c++) {
        const atOpenRes = meta.resources.flatMap(r => {
            const b = resourceBaseName$(r), d = `numeric(21,${r.precision})`
            return [`at.${qi(r.col ?? r.name)} AS ${qi(b + "_open$")}`, `0::${d} AS ${qi(b + "_net$")}`, `0::${d} AS ${qi(b + "_dt$")}`, `0::${d} AS ${qi(b + "_ct$")}`]
        })
        openArms.push(`SELECT at."account$", ${accountTypeColumn}, ${[...atExtExprs(c), ...atDimCols, ...atOpenRes].join(", ")}
    FROM ${qi(sourceType.name + "$at" + c)} at
    ${atJoinMeta(c)}
    WHERE COALESCE((SELECT bp.anchor_period IS NOT NULL FROM obplan bp), FALSE)
      AND at."period$" = (SELECT bp.anchor_period FROM obplan bp)
      AND (${atCondPred(c)})`)
    }
    const obPreds = balanceDeltaWindow$("obplan", hasPadj)
    const obDeltaSignExpr = `(SELECT bp.delta_sign FROM obplan bp)`
    if (meta.correspondence) {
        for (const side of ["dr", "cr"] as const) {
            const sCond = remapAccountingCondition$(condition, meta, side, "rg", qi)
            openArms.push(...buildDeltaBranchSql$(side, obDeltaSignExpr, false, sourceType, meta, helpers, [...obPreds, sCond], withSlots, accountFilter, joinAccount, "bat", "", "", activeResSet))
        }
    } else {
        const sCond = remapAccountingCondition$(condition, meta, "single", "rg", qi)
        openArms.push(...buildDeltaBranchSql$("single", obDeltaSignExpr, false, sourceType, meta, helpers, [...obPreds, sCond], withSlots, accountFilter, joinAccount, "bat", "", "", activeResSet))
    }

    const openSums = meta.resources.flatMap((r, idx) => {
        if (!activeResSet.has(idx)) return []
        const b = resourceBaseName$(r), t = `numeric(38,${r.precision})`
        return [`COALESCE(SUM(u.${qi(b + "_open$")}), 0)::${t} AS ${qi(b + "_o$")}`]
    })
    const openHaving = meta.resources
        .filter((_, idx) => activeResSet.has(idx))
        .map(r => `COALESCE(SUM(u.${qi(resourceBaseName$(r) + "_open$")}), 0) <> 0`)

    // Movement arms (AT* + head/tail RG delta legs)
    const movArms: string[] = []
    for (let c = minAtCount; c <= maxAtCount; c++) {
        const atTrnRes = meta.resources.flatMap(r => {
            const b = resourceBaseName$(r), d = `numeric(21,${r.precision})`
            return [
                `0::${d} AS ${qi(b + "_open$")}`,
                `at.${qi(b + "_turnover$")} AS ${qi(b + "_net$")}`,
                `at.${qi(b + "_turnover_dt$")} AS ${qi(b + "_dt$")}`,
                `at.${qi(b + "_turnover_ct$")} AS ${qi(b + "_ct$")}`,
            ]
        })
        movArms.push(`SELECT ${[...extraColsFor("at", false), `at."account$"`, accountTypeColumn, ...atExtExprs(c), ...atDimCols, ...atTrnRes].join(", ")}
    FROM ${qi(sourceType.name + "$at" + c)} at
    ${atJoinMeta(c)}
    WHERE COALESCE((SELECT tp.at_from IS NOT NULL FROM tplan tp), FALSE)
      AND at."period$" >= (SELECT tp.at_from FROM tplan tp)
      AND at."period$" < (SELECT tp.at_to_excl FROM tplan tp)
      AND (${atCondPred(c)})`)
    }
    const trnPeriodRg = extraColsFor("rg", true).join(", ")
    const addBatMovRg = (gatePreds: readonly string[]) => {
        const preds = [
            ...gatePreds,
            sargableRangeSql$("rg", bBegin, hasPadj, "lower"),
            sargableRangeSql$("rg", bEnd, hasPadj, "upper"),
        ]
        if (meta.correspondence) {
            for (const side of ["dr", "cr"] as const) {
                const sCond = remapAccountingCondition$(condition, meta, side, "rg", qi)
                movArms.push(...buildDeltaBranchSql$(side, "1", true, sourceType, meta, helpers, [...preds, sCond], withSlots, accountFilter, joinAccount, "bat", trnPeriodRg, "", activeResSet))
            }
        } else {
            const sCond = remapAccountingCondition$(condition, meta, "single", "rg", qi)
            movArms.push(...buildDeltaBranchSql$("single", "1", true, sourceType, meta, helpers, [...preds, sCond], withSlots, accountFilter, joinAccount, "bat", trnPeriodRg, "", activeResSet))
        }
    }
    addBatMovRg([
        `COALESCE((SELECT tp.head_active FROM tplan tp), FALSE)`,
        `rg."period$" < (SELECT COALESCE(tp.head_to_excl, 'infinity'::timestamp) FROM tplan tp)`,
    ])
    addBatMovRg([
        `COALESCE((SELECT tp.tail_active FROM tplan tp), FALSE)`,
        `rg."period$" >= (SELECT COALESCE(tp.tail_from, '-infinity'::timestamp) FROM tplan tp)`,
    ])

    const movAggCols = meta.resources.flatMap((r, idx) => {
        if (!activeResSet.has(idx)) return []
        const b = resourceBaseName$(r), t = `numeric(38,${r.precision})`
        return [
            `COALESCE(SUM(u.${qi(b + "_net$")}), 0)::${t} AS ${qi(b + "_net$")}`,
            `COALESCE(SUM(u.${qi(b + "_dt$")}), 0)::${t} AS ${qi(b + "_dt$")}`,
            `COALESCE(SUM(u.${qi(b + "_ct$")}), 0)::${t} AS ${qi(b + "_ct$")}`,
        ]
    })
    const movHaving = meta.resources.flatMap((r, idx) => {
        if (!activeResSet.has(idx)) return []
        const b = resourceBaseName$(r)
        return [`COALESCE(SUM(u.${qi(b + "_dt$")}), 0) <> 0`, `COALESCE(SUM(u.${qi(b + "_ct$")}), 0) <> 0`, `COALESCE(SUM(u.${qi(b + "_net$")}), 0) <> 0`]
    })

    const pointPeriodExprs = (timeExpr: string) => periodExprs(timeExpr, undefined, true)
    const nullPeriodExprs = periodExprs(undefined)
    const zeroMovCols = meta.resources.flatMap((r, idx) => {
        if (!activeResSet.has(idx)) return []
        const b = resourceBaseName$(r), t = `numeric(38,${r.precision})`
        return [`0::${t} AS ${qi(b + "_net$")}`, `0::${t} AS ${qi(b + "_dt$")}`, `0::${t} AS ${qi(b + "_ct$")}`]
    })
    const pointSelectCols = meta.resources.flatMap((r, idx) => {
        if (!activeResSet.has(idx)) return []
        const b = resourceBaseName$(r)
        return [qi(b + "_net$"), qi(b + "_dt$"), qi(b + "_ct$")]
    })

    const pointInputs = [`SELECT ${[...batGroupColsWithAcct.map(k => `m.${k}`), ...pointSelectCols.map(c => `m.${c}`)].join(", ")} FROM movements m`]
    if (flat || boundaries) {
        pointInputs.push(`SELECT ${[
            ...pointPeriodExprs(bBegin.period),
            ...entityGroupWithAcct.map(k => `o.${k}`),
            ...zeroMovCols,
        ].join(", ")} FROM opening o WHERE ${bBegin.period} IS NOT NULL`)
        if (!flat && !isNullBound$(bEnd.period)) {
            const endBucketPreds = detail ? [] : periodColumns.map(c =>
                `m.${qi(c.name)} = ${bucket(bEnd.period, c.name)}`)
            const hasEndExpr = endBucketPreds.length ? `COALESCE(${endBucketPreds.join(" AND ")}, FALSE)` : "FALSE"
            const closingCheckInputs = [
                `SELECT ${[
                    ...entityGroupWithAcct.map(k => `o.${k}`),
                    ...meta.resources.flatMap((r, idx) => activeResSet.has(idx) ? [`o.${qi(resourceBaseName$(r) + "_o$")} AS ${qi(resourceBaseName$(r) + "_b$")}`] : []),
                    `FALSE AS has_end`,
                ].join(", ")} FROM opening o`,
                `SELECT ${[
                    ...entityGroupWithAcct.map(k => `m.${k}`),
                    ...meta.resources.flatMap((r, idx) => activeResSet.has(idx) ? [`m.${qi(resourceBaseName$(r) + "_net$")} AS ${qi(resourceBaseName$(r) + "_b$")}`] : []),
                    `${hasEndExpr} AS has_end`,
                ].join(", ")} FROM movements m`,
            ]
            const endNonZero = meta.resources
                .filter((_, idx) => activeResSet.has(idx))
                .map(r => `COALESCE(SUM(cc.${qi(resourceBaseName$(r) + "_b$")}), 0) <> 0`)
            pointInputs.push(`SELECT ${[
                ...pointPeriodExprs(bEnd.period),
                ...entityGroupWithAcct.map(k => `cc.${k}`),
                ...zeroMovCols,
            ].join(", ")} FROM (${closingCheckInputs.join(" UNION ALL ")}) cc
            WHERE ${bEnd.period} IS NOT NULL
            ${entityGroupWithAcct.length ? `GROUP BY ${entityGroupWithAcct.map(k => `cc.${k}`).join(", ")}` : ""}
            HAVING (${endNonZero.join(" OR ")}) AND NOT COALESCE(bool_or(cc.has_end), FALSE)`)
        }
    }

    const pointColsSum = meta.resources.flatMap((r, idx) => {
        if (!activeResSet.has(idx)) return []
        const b = resourceBaseName$(r), t = `numeric(38,${r.precision})`
        return [
            `COALESCE(SUM(items.${qi(b + "_net$")}), 0)::${t} AS ${qi(b + "_net$")}`,
            `COALESCE(SUM(items.${qi(b + "_dt$")}), 0)::${t} AS ${qi(b + "_dt$")}`,
            `COALESCE(SUM(items.${qi(b + "_ct$")}), 0)::${t} AS ${qi(b + "_ct$")}`,
        ]
    })
    const usePointsCte = pointInputs.length > 1
    const pointSource = usePointsCte ? "points" : "movements"

    const runningStreamInputs = [
        `SELECT ${[
            ...batGroupColsWithAcct.map(k => `p.${k}`),
            `FALSE AS is_open`,
            ...meta.resources.flatMap((r, idx) => {
                if (!activeResSet.has(idx)) return []
                const b = resourceBaseName$(r)
                return [`p.${qi(b + "_net$")} AS ${qi(b + "_dopen$")}`, `p.${qi(b + "_net$")}`, `p.${qi(b + "_dt$")}`, `p.${qi(b + "_ct$")}`]
            }),
        ].join(", ")} FROM ${pointSource} p`,
        `SELECT ${[
            ...nullPeriodExprs,
            ...entityGroupWithAcct.map(k => `o.${k}`),
            `TRUE AS is_open`,
            ...meta.resources.flatMap((r, idx) => {
                if (!activeResSet.has(idx)) return []
                const b = resourceBaseName$(r), t = `numeric(38,${r.precision})`
                return [`o.${qi(b + "_o$")} AS ${qi(b + "_dopen$")}`, `0::${t} AS ${qi(b + "_net$")}`, `0::${t} AS ${qi(b + "_dt$")}`, `0::${t} AS ${qi(b + "_ct$")}`]
            }),
        ].join(", ")} FROM opening o`,
    ]

    const partBy = entityGroupWithAcct.map(k => `rs.${k}`).join(", ")
    const orderCols = [...periodGroupCols.map(p => `rs.${p} NULLS FIRST`), `rs.is_open DESC`]
    const windowClause = `(${partBy ? `PARTITION BY ${partBy} ` : ""}ORDER BY ${orderCols.join(", ")} ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)`
    const windowRes = meta.resources.flatMap((r, idx) => {
        if (!activeResSet.has(idx)) return []
        const b = resourceBaseName$(r), t = `numeric(38,${r.precision})`
        const openExpr = `COALESCE(SUM(rs.${qi(b + "_dopen$")}) OVER ${windowClause}, 0)::${t}`
        return [
            `${openExpr} AS ${qi(b + "_open$")}`,
            `rs.${qi(b + "_dt$")} AS ${qi(b + "_dt$")}`,
            `rs.${qi(b + "_ct$")} AS ${qi(b + "_ct$")}`,
            `(rs.${qi(b + "_dt$")} - rs.${qi(b + "_ct$")})::${t} AS ${qi(b + "_trn$")}`,
            `(${openExpr} + rs.${qi(b + "_net$")})::${t} AS ${qi(b + "_close$")}`,
        ]
    })

    const batParts = meta.resources.flatMap((r, idx) => {
        const b = resourceBaseName$(r), t = `numeric(38,${r.precision})`, active = activeResSet.has(idx)
        const turnover = (name: string, suffix: string) => ({name: b + name + "$",
            expression: active ? `w.${qi(b + suffix + "$")}` : `0::${t}`})
        return [
            ...balanceParts(b + "_opening", `w.${qi(b + "_open$")}`, t, "w", active),
            turnover("_turnover", "_trn"), turnover("_turnover_dt", "_dt"), turnover("_turnover_ct", "_ct"),
            ...balanceParts(b + "_closing", `w.${qi(b + "_close$")}`, t, "w", active),
        ]
    })
    const finalSelectRes = batParts.map(p => `${p.expression} AS ${qi(p.name)}`)
    const flatChecks = batParts.filter(p => projects(p.name)).map(p => `${p.expression} <> 0`)
    const nonZeroPreds = meta.resources.flatMap((r, idx) => {
        if (!activeResSet.has(idx)) return []
        const b = resourceBaseName$(r)
        return (flat || boundaries)
            ? [`w.${qi(b + "_open$")} <> 0`, `w.${qi(b + "_close$")} <> 0`, `w.${qi(b + "_dt$")} <> 0`, `w.${qi(b + "_ct$")} <> 0`]
            : [`w.${qi(b + "_dt$")} <> 0`, `w.${qi(b + "_ct$")} <> 0`, `w.${qi(b + "_trn$")} <> 0`, `w.${qi(b + "_open$")} <> w.${qi(b + "_close$")}`]
    })
    const activeBatGroupSet = new Set(allGroupCols)
    const batRetKeyCount = returnCols.length - meta.resources.length * 13
    const outColsProj = returnCols.slice(0, batRetKeyCount).map(c =>
        activeBatGroupSet.has(qi(c.name)) ? `w.${qi(c.name)}` : `NULL::${c.sqlType} AS ${qi(c.name)}`,
    )

    const obInclExpr = bBegin.incl === "TRUE" ? "FALSE" : bBegin.incl === "FALSE" ? "TRUE" : `(NOT ${bBegin.incl})`
    const orderedBoundsPred = !isNullBound$(bBegin.period) && !isNullBound$(bEnd.period)
        ? ` AND (${bBegin.period} IS NULL OR ${bEnd.period} IS NULL OR ${bBegin.period} < ${bEnd.period} OR (${bBegin.period} = ${bEnd.period} AND (` +
          (hasPadj ? `COALESCE(${bBegin.adj}, 0) < COALESCE(${bEnd.adj}, 0) OR (COALESCE(${bBegin.adj}, 0) = COALESCE(${bEnd.adj}, 0) AND ` : "") +
          `CASE WHEN ${bBegin.rec} IS NULL AND ${bEnd.rec} IS NULL THEN ${bBegin.incl} AND ${bEnd.incl} ` +
          `WHEN ${bBegin.rec} IS NULL THEN ${bBegin.incl} WHEN ${bEnd.rec} IS NULL THEN ${bEnd.incl} ` +
          `ELSE ${bBegin.rec} < ${bEnd.rec} OR (${bBegin.rec} = ${bEnd.rec} AND ${bBegin.incl} AND ${bEnd.incl}) END` +
          (hasPadj ? ")" : "") + `)))`
        : ""

    const plans = [
        ...(acctSlotsCte ? [acctSlotsCte.trim()] : []),
        `obplan AS MATERIALIZED (\n        SELECT * FROM a_accounting_balance_plan(${typeIdLit}, ${bBegin.period}, ${bBegin.adj}, ${bBegin.rec}, ${obInclExpr}, ${atAuxScope})\n        WHERE ${bBegin.period} IS NOT NULL\n    )`,
        `tplan AS MATERIALIZED (\n        SELECT * FROM a_accounting_turnover_plan(${typeIdLit}, ${bBegin.period}, ${bBegin.adj}, ${bBegin.rec}, ${bBegin.incl}, ${bEnd.period}, ${bEnd.adj}, ${bEnd.rec}, ${bEnd.incl}, ${ql(planPeriod)}, ${atAuxScope})\n    )`,
    ]
    const projected = (flat && flatChecks.length ? flatChecks : nonZeroPreds).join(" OR ")
    const emitted = `NOT w.is_open${allGroupCols.length ? ` AND (${projected})` : ""}${orderedBoundsPred}`
    const batCtes = [
        ...plans,
        `opening_inputs AS (${openArms.join("\n        UNION ALL\n        ")})`,
        `movement_inputs AS (${movArms.join("\n        UNION ALL\n        ")})`,
        `opening AS (\n        SELECT ${entityGroupWithAcct.map(k => `u.${k}`).join(", ")}${entityGroupWithAcct.length ? ", " : ""}${openSums.join(", ")}\n        FROM opening_inputs u\n        ${entityGroupWithAcct.length ? `GROUP BY ${entityGroupWithAcct.map(k => `u.${k}`).join(", ")}` : ""}\n        HAVING ${openHaving.join(" OR ")}\n    )`,
        `movements AS (\n        SELECT ${batGroupColsWithAcct.map(k => `u.${k}`).join(", ")}${batGroupColsWithAcct.length ? ", " : ""}${movAggCols.join(", ")}\n        FROM movement_inputs u\n        ${batGroupColsWithAcct.length ? `GROUP BY ${batGroupColsWithAcct.map(k => `u.${k}`).join(", ")}` : ""}\n        HAVING ${movHaving.join(" OR ")}\n    )`,
        ...(usePointsCte ? [`points AS (\n        SELECT ${batGroupColsWithAcct.map(k => `items.${k}`).join(", ")}${batGroupColsWithAcct.length ? ", " : ""}${pointColsSum.join(", ")}\n        FROM (${pointInputs.join("\n        UNION ALL\n        ")}) items\n        ${batGroupColsWithAcct.length ? `GROUP BY ${batGroupColsWithAcct.map(k => `items.${k}`).join(", ")}` : ""}\n    )`] : []),
        `running_stream AS (\n        ${runningStreamInputs.join("\n        UNION ALL\n        ")}\n    )`,
        `running_window AS (\n        SELECT ${batGroupColsWithAcct.map(k => `rs.${k}`).join(", ")}${batGroupColsWithAcct.length ? ", " : ""}rs.is_open, ${windowRes.join(", ")}\n        FROM running_stream rs\n    )`,
    ]

    const sql = `CREATE FUNCTION ${helpers.qualified(schema, functionName)}(${allParams.join(", ")})
RETURNS TABLE (${returnCols.map(c => `${qi(c.name)} ${c.sqlType}`).join(", ")})
LANGUAGE sql STABLE SECURITY INVOKER
BEGIN ATOMIC${validateList(extKindsArg, "")}${guard}
    WITH ${batCtes.join(",\n    ")}
    SELECT ${outColsProj.join(", ")}${outColsProj.length ? ", " : ""}${finalSelectRes.join(", ")}
    FROM running_window w
    WHERE ${emitted};
END;`
    if (flat && entityGroupWithAcct.length && guarded) {
        const entity = (alias: string) => `to_jsonb(ROW(${entityGroupWithAcct.map(k => alias + "." + k).join(", ")}))`
        return finish(sql, `WITH ${batCtes.join(",\n    ")},
    present AS (SELECT DISTINCT ${entity("w")} AS id FROM running_window w WHERE ${emitted}),
    contributions AS (
        SELECT ${entity("o")} AS id, 0 AS part FROM opening_inputs o
        UNION ALL SELECT ${entity("m")}, 1 FROM movement_inputs m
    )
    SELECT coalesce(jsonb_agg(g.item ORDER BY g.item), '[]'::jsonb)
      FROM (SELECT jsonb_build_array(id,part,count(*)) AS item
              FROM contributions JOIN present USING (id) GROUP BY id,part) g`)
    }
    return finish(sql, `WITH ${plans.join(",\n    ")}
    SELECT (SELECT count(*) FROM (${openArms.join("\n        UNION ALL\n        ")}) openings)
         + (SELECT count(*) FROM (${movArms.join("\n        UNION ALL\n        ")}) movements)`)
}
