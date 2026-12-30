/** Publication-only compiler for the bounded register-query language. */
import {
    accountingRecordColumns$,
    accountingUndefinedRecorder$,
    compileAccountingFunctionSql$,
    type AccountingBoundaryArg$,
    type AccountingOperation$,
} from "./accounting-query-compiler.ts"
export type AccountingDimensionMeta$ = Readonly<{
    name: string
    balance: boolean
    col?: string
    drCol?: string
    crCol?: string
    typeId: string
    typeName: string
    typeSchema?: string
    memberTypeIds?: readonly string[]
    baseType?: string
    accountingFlag?: string
}>

export type AccountingResourceMeta$ = Readonly<{
    name: string
    balance: boolean
    col?: string
    drCol?: string
    crCol?: string
    typeId: string
    typeName: string
    typeSchema?: string
    precision: number
    baseType?: string
    accountingFlag?: string
    extDimFlag?: string
}>

export type AccountingExtSlotMeta$ = Readonly<{
    slot: number
    kindCol: string
    valCol: string
}>

export type AccountingQueryMeta$ = Readonly<{
    unconditionalRead?: boolean
    coaTypeId: string
    coaName: string
    coaRefTypeId: string
    coaRefTypeName: string
    planTypeId: string
    planName: string
    planRefTypeId: string
    planRefTypeName: string
    extDimUnionTypeId: string
    extDimUnionTypeName: string
    extDimBranches?: Readonly<Record<string,string>>
    correspondence: boolean
    periodAdjustmentLength: number
    maxExtDimensionCount: number
    enableTotalsSplitting: boolean
    dimensions: readonly AccountingDimensionMeta$[]
    resources: readonly AccountingResourceMeta$[]
    extSlotsDr: readonly AccountingExtSlotMeta$[]
    extSlotsCr: readonly AccountingExtSlotMeta$[]
    extSlotsSingle: readonly AccountingExtSlotMeta$[]
}>

export type RegisterQueryType$ = Readonly<{
    id: string
    name: string
    kind: string
    periodicity?: string
    attributes: readonly Readonly<{name: string, kind: string, typeId: string, typeName: string, typeSchema?: string, memberTypeIds?: readonly string[], baseType?: string}>[]
    accounting?: AccountingQueryMeta$
}>

export type RegisterQueryParameter$ = Readonly<{
    name: string
    typeId: string
    typeName: string
    typeSchema?: string
    isList?: boolean
    memberTypeIds?: readonly string[]
    required: boolean
}>

export type RegisterQueryFunction$ = Readonly<{
    name: string, signature: string, sql: string, sourceTypeId: string, resultTypeId: string,
    discriminatorName?: string
    accessQuery?: string
}>

type Token$ = Readonly<{value: string, kind: "word" | "parameter" | "string" | "number" | "symbol", offset: number}>

function quoteIdentifier$(value: string): string {
    return `"${value.replace(/"/g, '""')}"`
}

function quoteLiteral$(value: string): string {
    return `'${value.replace(/'/g, "''")}'`
}

function qualified$(schema: string, name: string): string {
    return `${quoteIdentifier$(schema)}.${quoteIdentifier$(name)}`
}

function domainSql$(type: {typeName: string, typeSchema?: string}): string {
    return type.typeSchema ? qualified$(type.typeSchema, type.typeName) : quoteIdentifier$(type.typeName)
}

function queryShapeName$(sql: string): string {
    let hash = 0xcbf29ce484222325n
    for (let index = 0; index < sql.length; index++) {
        hash = ((hash ^ BigInt(sql.charCodeAt(index))) * 0x100000001b3n) & 0xffffffffffffffffn
    }
    return `a_rq_shape_${hash.toString(16).padStart(16, "0")}`
}

function errorAt$(source: string, offset: number, message: string): never {
    const before = source.slice(0, offset)
    const line = before.split("\n").length
    const column = offset - before.lastIndexOf("\n")
    throw new Error(`${message} at ${line}:${column}`)
}

function tokenize$(source: string): Token$[] {
    const result: Token$[] = []
    let index = 0
    while (index < source.length) {
        const offset = index
        const char = source[index]
        if (/\s/u.test(char)) { index++; continue }
        if (source.startsWith("--", index)) {
            index = source.indexOf("\n", index + 2)
            if (index < 0) break
            continue
        }
        if (source.startsWith("/*", index)) {
            const end = source.indexOf("*/", index + 2)
            if (end < 0) errorAt$(source, offset, "Unterminated comment")
            index = end + 2
            continue
        }
        if (char === "'") {
            index++
            while (index < source.length) {
                if (source[index++] !== "'") continue
                if (source[index] === "'") { index++; continue }
                break
            }
            if (source[index - 1] !== "'") errorAt$(source, offset, "Unterminated string")
            result.push({value: source.slice(offset, index), kind: "string", offset})
            continue
        }
        if (char === "&" || char === "%") {
            const match = /^[a-z][a-z0-9_]{0,31}/u.exec(source.slice(index + 1))
            if (!match) errorAt$(source, offset, "Invalid named parameter")
            index += match[0].length + 1
            result.push({value: match[0], kind: "parameter", offset})
            continue
        }
        const word = /^[\p{L}_][\p{L}\p{N}_$]*/u.exec(source.slice(index))
        if (word) {
            index += word[0].length
            result.push({value: word[0], kind: "word", offset})
            continue
        }
        const number = /^\d+(?:\.\d+)?/u.exec(source.slice(index))
        if (number) {
            index += number[0].length
            result.push({value: number[0], kind: "number", offset})
            continue
        }
        const two = source.slice(index, index + 2)
        if (["<>", "<=", ">=", "!=", "::"].includes(two)) {
            index += 2
            result.push({value: two, kind: "symbol", offset})
            continue
        }
        if (".,()*=<>+-/".includes(char)) {
            index++
            result.push({value: char, kind: "symbol", offset})
            continue
        }
        errorAt$(source, offset, `Unsupported query character ${char}`)
    }
    return result
}

function keyword$(word: string): string {
    const translated: Record<string, string> = {
        "различные": "DISTINCT", "выбрать": "SELECT", "из": "FROM", "как": "AS", "левое": "LEFT", "внутреннее": "INNER",
        "соединение": "JOIN", "по": "ON", "где": "WHERE", "и": "AND", "или": "OR", "не": "NOT",
        "в": "IN", "есть": "IS", "истина": "TRUE", "ложь": "FALSE", "пусто": "NULL",
        "день": "day", "месяц": "month", "период": "period",
    }
    return translated[word.toLowerCase()] ?? word
}

function supportsSlices$(type: RegisterQueryType$): boolean {
    return (type.kind === "md_info_register" || type.kind === "md_independent_info_register") &&
        !!type.periodicity && type.periodicity !== "nonperiodic"
}

function operation$(word: string): "balance" | "turnovers" | "slice_last" | "slice_first" | "balance_and_turnovers" | "drcr_turnovers" | "records_with_ext_dimensions" | undefined {
    switch (word.toLowerCase()) {
        case "balance": case "остатки": return "balance"
        case "balanceandturnovers": case "balance_and_turnovers": case "остаткииобороты": return "balance_and_turnovers"
        case "turnovers": case "обороты": return "turnovers"
        case "drcrturnovers": case "drcr_turnovers": case "оборотыдткт": return "drcr_turnovers"
        case "recordswithextdimensions": case "records_with_ext_dimensions": case "движенияссубконто": return "records_with_ext_dimensions"
        case "slicelast": case "slice_last": case "срезпоследних": return "slice_last"
        case "slicefirst": case "slice_first": case "срезпервых": return "slice_first"
        default: return undefined
    }
}

function splitArguments$(tokens: readonly Token$[], source: string): Token$[][] {
    if (!tokens.length) return []
    const result: Token$[][] = [[]]
    let depth = 0
    for (const token of tokens) {
        if (token.value === "(") depth++
        if (token.value === ")") depth--
        if (depth < 0) errorAt$(source, token.offset, "Unexpected closing parenthesis")
        if (depth === 0 && token.value === ",") result.push([])
        else result[result.length - 1].push(token)
    }
    if (depth !== 0) errorAt$(source, tokens[0].offset, "Unclosed argument expression")
    return result
}

function boundaryParts$(argument: string | undefined, typeName: string | undefined,
                        defaultInclusive: boolean, recorderType: string): {period: string, recorder: string, inclusive: string} {
    if (!argument) return {period: "NULL", recorder: "NULL", inclusive: defaultInclusive ? "TRUE" : "FALSE"}
    if (typeName === "sys_timestamp") return {period: `(SELECT ${argument})`, recorder: "NULL", inclusive: defaultInclusive ? "TRUE" : "FALSE"}
    const rawPeriod = `(${argument}).${quoteIdentifier$("period$")}`
    const period = `(SELECT ${rawPeriod})`
    if (typeName === "sys_register_document_position") {
        const recorder = `(SELECT CASE WHEN ${rawPeriod} IS NULL THEN NULL::${recorderType} ELSE a_register_recorder_value((${argument}).${quoteIdentifier$("recorder$")}::uuid, NULL::${recorderType}, TRUE) END)`
        return {period, recorder, inclusive: defaultInclusive ? "TRUE" : "FALSE"}
    }
    if (typeName === "sys_register_boundary") {
        const recorder = `(SELECT a_register_recorder_value((${argument}).${quoteIdentifier$("recorder$")}::uuid, NULL::${recorderType}, FALSE))`
        const inclusive = `(SELECT COALESCE((${argument}).${quoteIdentifier$("inclusive$")}, FALSE))`
        return {period, recorder, inclusive}
    }
    throw new Error(`Unsupported register boundary parameter type ${typeName}`)
}

function boundaryPredicate$(period: string, recorder: string, inclusive: string,
                            direction: "upper" | "lower"): string {
    if (period === "NULL") return "TRUE"
    const strict = direction === "upper" ? "<" : ">"
    const including = direction === "upper" ? "<=" : ">="
    const sourcePeriod = `source.${quoteIdentifier$("period$")}`
    const sourceRecorder = `source.${quoteIdentifier$("recorder$")}`
    if (recorder === "NULL" && (inclusive === "TRUE" || inclusive === "FALSE")) {
        return `(${period} IS NULL OR ${sourcePeriod} ${inclusive === "TRUE" ? including : strict} ${period})`
    }
    if (inclusive === "TRUE" || inclusive === "FALSE") {
        const op = inclusive === "TRUE" ? including : strict
        return `(${period} IS NULL OR (CASE WHEN ${recorder} IS NULL THEN ${sourcePeriod} ${op} ${period} ` +
            `ELSE (${sourcePeriod}, ${sourceRecorder}) ${op} (${period}, ${recorder}) END))`
    }
    return `(${period} IS NULL OR (CASE WHEN ${recorder} IS NULL THEN ` +
        `(CASE WHEN ${inclusive} THEN ${sourcePeriod} ${including} ${period} ELSE ${sourcePeriod} ${strict} ${period} END) ` +
        `ELSE (CASE WHEN ${inclusive} THEN (${sourcePeriod}, ${sourceRecorder}) ${including} (${period}, ${recorder}) ` +
        `ELSE (${sourcePeriod}, ${sourceRecorder}) ${strict} (${period}, ${recorder}) END) END))`
}

// Exact leakproof join predicates against materialized balance_source (bs) for subtracting
// post-boundary movements from $balance. Joining the 1-row CTE supplies plain timestamp/uuid
// columns so PostgreSQL pushes strict > / >= directly into ri_*_period_rec Index Cond under RLS
// without CoerceToDomain/CoerceViaIO barriers or Seq Scan fallback on single-timestamp batches.
function balanceTailLegs$(atType: string | undefined): Array<{pred: string, gate: string}> {
    const sourcePeriod = `source.${quoteIdentifier$("period$")}`
    const sourceRecorder = `source.${quoteIdentifier$("recorder$")}`
    if (atType === "sys_timestamp") return [{pred: `${sourcePeriod} >= bs.at_ts AND ${sourcePeriod} < bs.hi_ts`, gate: "bs.use_tail"}]
    if (atType === "sys_register_document_position") {
        return [{pred: `(${sourcePeriod}, ${sourceRecorder}) >= (bs.at_ts, bs.rec_excl) AND ${sourcePeriod} < bs.hi_ts`, gate: "bs.use_tail"}]
    }
    return [
        {pred: `(${sourcePeriod}, ${sourceRecorder}) > (bs.at_ts, bs.rec_incl) AND ${sourcePeriod} < bs.hi_ts`, gate: "bs.use_tail AND bs.is_inc"},
        {pred: `(${sourcePeriod}, ${sourceRecorder}) >= (bs.at_ts, bs.rec_excl) AND ${sourcePeriod} < bs.hi_ts`, gate: "bs.use_tail AND NOT bs.is_inc"},
    ]
}

// Exact leakproof join predicates against materialized balance_source (bs) for forward movement
// scans up to the boundary, pushing strict < (Excluding) and <= (Including) directly into Index Cond.
function balanceForwardLegs$(atType: string | undefined): Array<{pred: string, gate: string}> {
    const sourcePeriod = `source.${quoteIdentifier$("period$")}`
    const sourceRecorder = `source.${quoteIdentifier$("recorder$")}`
    if (atType === "sys_timestamp") return [{pred: `${sourcePeriod} >= bs.lo_ts AND ${sourcePeriod} < bs.at_ts`, gate: "bs.at_ts IS NOT NULL AND bs.use_forward"}]
    if (atType === "sys_register_document_position") {
        return [{pred: `(${sourcePeriod}, ${sourceRecorder}) >= (bs.lo_ts, '00000000-0000-0000-0000-000000000000'::uuid) AND (${sourcePeriod}, ${sourceRecorder}) < (bs.at_ts, bs.rec_excl)`, gate: "bs.at_ts IS NOT NULL AND bs.use_forward"}]
    }
    return [
        {pred: `(${sourcePeriod}, ${sourceRecorder}) >= (bs.lo_ts, '00000000-0000-0000-0000-000000000000'::uuid) AND (${sourcePeriod}, ${sourceRecorder}) < (bs.at_ts, bs.rec_excl)`, gate: "bs.at_ts IS NOT NULL AND bs.use_forward AND NOT bs.is_inc"},
        {pred: `(${sourcePeriod}, ${sourceRecorder}) >= (bs.lo_ts, '00000000-0000-0000-0000-000000000000'::uuid) AND (${sourcePeriod}, ${sourceRecorder}) <= (bs.at_ts, bs.rec_incl)`, gate: "bs.at_ts IS NOT NULL AND bs.use_forward AND bs.is_inc"},
    ]
}

// Build a sound necessary SQL boolean precondition over list parameters from the
// condition's Boolean structure:
//   - positive `field IN (&list)` -> `coalesce(cardinality(arg), 0) > 0`
//   - `AND` combines necessary preconditions with `AND` (ignoring unconstrained branches)
//   - `OR` combines necessary preconditions with `OR` only when EVERY branch has one;
//     if any branch can evaluate to TRUE independently of list emptiness, returns undefined
//   - any top-level `NOT` (including `NOT IN`) returns undefined
// Used to short-circuit provably empty list filters before evaluating totals eligibility
// or direction choice (and in generic plans with OR of empty IN lists).
function listFilterOpenExpr$(tokens: readonly Token$[],
                             declared: ReadonlyMap<string, RegisterQueryParameter$>,
                             used: ReadonlyMap<string, string>): string | undefined {
    const stripParens = (slice: readonly Token$[]): readonly Token$[] => {
        let s = slice
        while (s.length >= 2 && s[0].value === "(" && s[s.length - 1].value === ")") {
            let depth = 0, wrapsAll = true
            for (let i = 0; i < s.length - 1; i++) {
                if (s[i].value === "(") depth++
                else if (s[i].value === ")") depth--
                if (depth === 0) { wrapsAll = false; break }
            }
            if (!wrapsAll) break
            s = s.slice(1, -1)
        }
        return s
    }
    const splitTop = (slice: readonly Token$[], op: "AND" | "OR"): (readonly Token$[])[] => {
        const groups: (readonly Token$[])[] = []
        let depth = 0, start = 0
        for (let i = 0; i < slice.length; i++) {
            const t = slice[i]
            if (t.value === "(") depth++
            else if (t.value === ")") depth--
            else if (depth === 0 && t.kind === "word" && keyword$(t.value).toUpperCase() === op) {
                groups.push(slice.slice(start, i))
                start = i + 1
            }
        }
        groups.push(slice.slice(start))
        return groups
    }
    const analyze = (raw: readonly Token$[]): string | undefined => {
        const s = stripParens(raw)
        if (!s.length) return undefined
        const orParts = splitTop(s, "OR")
        if (orParts.length > 1) {
            const exprs: string[] = []
            for (const part of orParts) {
                const sub = analyze(part)
                if (!sub) return undefined
                if (!exprs.includes(sub)) exprs.push(sub)
            }
            return exprs.length === 1 ? exprs[0] : `(${exprs.join(" OR ")})`
        }
        const andParts = splitTop(s, "AND")
        if (andParts.length > 1) {
            const exprs: string[] = []
            for (const part of andParts) {
                const sub = analyze(part)
                if (sub && !exprs.includes(sub)) exprs.push(sub)
            }
            if (!exprs.length) return undefined
            return exprs.length === 1 ? exprs[0] : `(${exprs.join(" AND ")})`
        }
        for (let i = 0, depth = 0; i < s.length; i++) {
            if (s[i].value === "(") depth++
            else if (s[i].value === ")") depth--
            else if (depth === 0 && s[i].kind === "word" && keyword$(s[i].value).toUpperCase() === "NOT") return undefined
        }
        if (s.length === 5 && s[0].kind === "word" && s[1].kind === "word" && keyword$(s[1].value).toUpperCase() === "IN"
            && s[2].value === "(" && s[3].kind === "parameter" && s[4].value === ")"
            && declared.get(s[3].value)?.isList) {
            const arg = used.get(s[3].value)
            if (arg) return `coalesce(cardinality(${arg}), 0) > 0`
        }
        return undefined
    }
    return analyze(tokens)
}

function compileCondition$(tokens: readonly Token$[], source: string, sourceType: RegisterQueryType$,
                           declared: ReadonlyMap<string, RegisterQueryParameter$>,
                           addParameter: (name: string) => string, nonDimensions: Set<string>,
                           types: ReadonlyMap<string, RegisterQueryType$>, subquery = false, includeRoots = false): string {
    if (!tokens.length) return "TRUE"
    const parts: string[] = []
    const tableAlias = subquery ? "picked" : "source"
    type ConditionField = RegisterQueryType$["attributes"][number]
    const isDimension = (field: ConditionField) => !!sourceType.accounting?.extDimUnionTypeId &&
        sourceType.accounting.extDimUnionTypeId === field.typeId
    const branchFor = (field: ConditionField, id: string) => {
        const branches = isDimension(field) && sourceType.accounting?.extDimBranches
        return branches && Object.prototype.hasOwnProperty.call(branches, id) ? branches[id] : undefined
    }
    const compatible = (field: ConditionField, id: string) =>
        field.typeId === id || !!branchFor(field,id) || !!field.memberTypeIds?.includes(id)
    const operand = (field: ConditionField, id: string, value: string) => {
        if (field.typeId === id) return value
        const branch = branchFor(field, id)
        if (!branch) return `${value}::${domainSql$(field)}`
        return `(CASE WHEN ${value} IS NULL THEN NULL::${domainSql$(field)} ELSE jsonb_populate_record(` +
            `NULL::${domainSql$(field)}, jsonb_build_object(${quoteLiteral$(branch)}, ${value})) END)`
    }
    let lastField: RegisterQueryType$["attributes"][number] | undefined
    for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index]
        const upper = keyword$(token.value).toUpperCase()
        if (upper === "IN" && token.kind === "word") {
            if (!lastField) errorAt$(source, token.offset, "IN needs a left-hand field")
            const isHierarchy = tokens[index + 1]?.kind === "word" &&
                ["hierarchy", "иерархии"].includes(tokens[index + 1].value.toLowerCase())
            if (isHierarchy) {
                if (tokens[index + 2]?.value !== "(") errorAt$(source, token.offset, "IN HIERARCHY needs parenthesized argument")
                let depth = 1, end = index + 3
                while (end < tokens.length && depth) {
                    if (tokens[end].value === "(") depth++
                    if (tokens[end].value === ")") depth--
                    end++
                }
                if (depth) errorAt$(source, token.offset, "Unclosed IN HIERARCHY condition")
                const inner = tokens.slice(index + 3, end - 1)
                if (inner.length !== 1 || inner[0].kind !== "parameter") {
                    errorAt$(source, token.offset, "IN HIERARCHY requires a single parameter")
                }
                const param = declared.get(inner[0].value)
                const paramCoaId = param && param.typeId.length >= 4 ? `1${param.typeId.slice(-4)}` : ""
                const hasCoaCatalog = [...types.values()].some(t => t.kind === "md_chart_of_accounts")
                const paramCoaType = [...types.values()].find(t => t.id === paramCoaId)
                if (!param || !compatible(lastField, param.typeId) ||
                    !/^1[0-9a-f]{4}$/u.test(paramCoaId) ||
                    (hasCoaCatalog && paramCoaType?.kind !== "md_chart_of_accounts") ||
                    (sourceType.accounting && paramCoaId !== sourceType.accounting.coaTypeId)) {
                    errorAt$(source, inner[0].offset, "IN HIERARCHY parameter does not match field type")
                }
                const negated = parts[parts.length - 1] === "NOT"
                if (negated) parts.pop()
                const left = parts.pop()
                if (left !== tableAlias + "." + quoteIdentifier$(lastField.name)) {
                    errorAt$(source, token.offset, "IN HIERARCHY requires a published field")
                }
                const coaTypeId = sourceType.accounting?.coaTypeId ?? paramCoaId
                if (!coaTypeId) errorAt$(source, token.offset, "Cannot resolve Chart of Accounts for IN HIERARCHY")
                const argName = addParameter(param.name)
                const arrExpr = param.isList ? `${argName}::uuid[]` : `ARRAY[${argName}::uuid]`
                const predicate = `${left}::uuid IN (SELECT account_ref FROM a_accounting_account_tree(${quoteLiteral$(coaTypeId)}, ${arrExpr})` +
                    (includeRoots ? ` UNION SELECT unnest(${arrExpr}))` : ")")
                parts.push(negated ? `NOT (${predicate})` : `(${predicate})`)
                index = end - 1
                continue
            }
            if (tokens[index+1]?.value !== "(") errorAt$(source, token.offset, "IN needs a field and parenthesized values")
            let depth = 1, end = index + 2
            while (end < tokens.length && depth) {
                if (tokens[end].value === "(") depth++
                if (tokens[end].value === ")") depth--
                end++
            }
            if (depth) errorAt$(source, token.offset, "Unclosed IN condition")
            const inner = tokens.slice(index + 2, end - 1)
            const negated = parts[parts.length - 1] === "NOT"
            if (negated) parts.pop()
            const field = lastField
            const left = parts.pop()
            if (left !== tableAlias + "." + quoteIdentifier$(field.name))
                errorAt$(source, token.offset, "IN requires a published field")
            let predicate: string
            if (keyword$(inner[0]?.value ?? "").toUpperCase() === "SELECT") {
                if (subquery) errorAt$(source, token.offset, "Nested condition subqueries are unavailable")
                let i = 1
                const kw = () => keyword$(inner[i]?.value ?? "").toUpperCase()
                const word = () => {
                    if (inner[i]?.kind !== "word") errorAt$(source, inner[i]?.offset ?? token.offset, "Expected a published identifier")
                    return inner[i++].value
                }
                const distinct = kw() === "DISTINCT"
                if (distinct) i++
                let col = word(), qualifier = ""
                if (inner[i]?.value === ".") { i++; qualifier = col; col = word() }
                if (kw() !== "FROM") errorAt$(source, token.offset, "IN subquery needs one published table")
                i++
                let name = word()
                if (inner[i]?.value === "." && ["catalog","справочник","chartofaccounts","плансчетов","chartofcharacteristictypes","планвидовхарактеристик","document","документ"].includes(name.toLowerCase())) { i++; name = word() }
                const table = types.get(name)
                if (!table || !/^1[0-9a-f]{4}$/.test(table.id)) errorAt$(source, token.offset, "Unknown subquery table " + name)
                let alias = name
                if (kw() === "AS") { i++; alias = word() }
                else if (inner[i]?.kind === "word" && kw() !== "WHERE") alias = word()
                const selected = table.attributes.find(f => f.name.toLowerCase() === (col.endsWith("$") ? col : col+"$").toLowerCase())
                if (!selected || !compatible(field, selected.typeId) || qualifier && qualifier.toLowerCase() !== alias.toLowerCase())
                    errorAt$(source, token.offset, "Subquery column does not match the register field")
                let where = ""
                if (i < inner.length) {
                    if (kw() !== "WHERE" || ++i === inner.length) errorAt$(source, token.offset, "Unsupported subquery clause")
                    const filter: Token$[] = []
                    for (; i < inner.length; i++) {
                        if (inner[i+1]?.value === ".") {
                            if (inner[i].value.toLowerCase() !== alias.toLowerCase()) errorAt$(source,token.offset,"Unknown subquery alias")
                            i++
                        } else filter.push(inner[i])
                    }
                    where = " WHERE " + compileCondition$(filter,source,table,declared,addParameter,new Set(),types,true)
                }
                const column = "picked." + quoteIdentifier$(selected.name)
                const picked = branchFor(field, selected.typeId) ? operand(field, selected.typeId, column)
                    : column + "::" + domainSql$(field)
                predicate = `${left} IN (SELECT ${distinct ? "DISTINCT " : ""}${picked} FROM ${quoteIdentifier$(table.name)} AS picked${where})`
            } else if (inner.length === 1 && inner[0].kind === "parameter" && declared.get(inner[0].value)?.isList) {
                const param = declared.get(inner[0].value)!
                if (!compatible(field,param.typeId)) errorAt$(source,token.offset,"List parameter does not match the field type")
                const listArg = addParameter(param.name)
                // Lift array parsing and domain validation into a scalar InitPlan, then relabel
                // to the base scalar array type (zero-cost LEAKPROOF RelabelType) so PostgreSQL
                // evaluates it once and can push = ANY(...) into B-tree Index Cond under RLS.
                const listScalar = `(SELECT ${listArg})`
                const scalarBase = field.baseType &&
                    /^(?:uuid|boolean|smallint|integer|bigint|real|double precision|text|date|time|timestamp(?:\(\d+\))?(?: without time zone| with time zone)?|numeric(?:\(\d+(?:,\s*\d+)?\))?|(?:character varying|varchar|character|char)(?:\(\d+\))?)$/i.test(field.baseType)
                    ? field.baseType : undefined
                const baseArrayCast = scalarBase ? `${scalarBase}[]`
                    : field.memberTypeIds?.includes(param.typeId) ? "uuid[]" : undefined
                const typedList = baseArrayCast
                    ? `${listScalar}::${baseArrayCast}`
                    : (param.typeId === field.typeId ? listArg : `${listArg}::${domainSql$(field)}[]`)
                predicate = branchFor(field, param.typeId)
                    ? `${left} IN (SELECT ${operand(field, param.typeId, "choice.value")} FROM unnest(${listArg}) choice(value))`
                    : `cardinality(${listArg}) > 0 AND ${left} = ANY(${typedList})`
            } else {
                const items = splitArguments$(inner,source)
                if (!items.length) errorAt$(source,token.offset,"Empty literal IN list")
                const values = items.map(item => {
                    const val = item[0]
                    if (item.length === 2 && val.value === "-" && item[1].kind === "number") return "-"+item[1].value
                    if (item.length !== 1) errorAt$(source,token.offset,"Unsupported IN list item")
                    if (val.kind === "parameter") {
                        const param = declared.get(val.value)
                        if (!param || param.isList || !compatible(field,param.typeId)) errorAt$(source,val.offset,"IN parameter does not match the field type")
                        const argument = `(SELECT ${addParameter(param.name)})`
                        return branchFor(field, param.typeId) ? operand(field, param.typeId, argument)
                            : argument + "::" + domainSql$(field)
                    }
                    if (val.kind === "number" || val.kind === "string" || ["TRUE","FALSE"].includes(keyword$(val.value).toUpperCase()))
                        return `${keyword$(val.value)}::${domainSql$(field)}`
                    errorAt$(source,val.offset,"Unsupported IN list value")
                })
                predicate = `${left} IN (${values.join(", ")})`
            }
            parts.push(negated ? `NOT (${predicate})` : `(${predicate})`)
            index = end - 1
        } else if (token.kind === "parameter") {
            const parameter = declared.get(token.value)
            if (!parameter) errorAt$(source, token.offset, `Condition parameter ${token.value} is undeclared`)
            if (!lastField || parameter.isList || !compatible(lastField, parameter.typeId))
                errorAt$(source, token.offset, `Condition parameter ${token.value} does not match a register field type`)
            // Keep the checked input independent of protected rows, so PostgreSQL can use it as an index key under RLS.
            parts.push(operand(lastField, parameter.typeId, `(SELECT ${addParameter(token.value)})`))
        } else if (lastField && isDimension(lastField) && token.kind === "word" && upper === "IS") {
            // PostgreSQL's IS NOT NULL on a row demands every member. A tagged
            // dimension instead has one active member or an all-null Undefined.
            const not = keyword$(tokens[index + 1]?.value ?? "").toUpperCase() === "NOT"
            index += not ? 2 : 1
            if (keyword$(tokens[index]?.value ?? "").toUpperCase() !== "NULL")
                errorAt$(source, token.offset, "Expected NULL")
            parts.push(not ? "IS DISTINCT FROM NULL" : "IS NOT DISTINCT FROM NULL")
        } else if (token.kind === "word" && ["AND", "OR", "NOT", "IN", "IS", "NULL", "TRUE", "FALSE"].includes(upper)) {
            parts.push(upper)
            if (upper === "AND" || upper === "OR") lastField = undefined
        } else if (token.kind === "word" && upper === "UUID" && tokens[index + 1]?.kind === "string") {
            parts.push(upper)
        } else if (token.kind === "word") {
            const rawWord = token.value
            const lowerWord = rawWord.toLowerCase()
            let mappedAccField = rawWord
            if (sourceType.accounting) {
                if (["account", "счет"].includes(lowerWord)) mappedAccField = "account$"
                else if (["accountdr", "счетдт"].includes(lowerWord)) mappedAccField = "account_dr$"
                else if (["accountcr", "счеткт"].includes(lowerWord)) mappedAccField = "account_cr$"
                else if (["balancedaccount", "корсчет"].includes(lowerWord)) mappedAccField = "balanced_account$"
                else {
                    const extDr = /^(?:extdimensiondr|ext_dimension_dr|субконтодт)(\d+)\$?$/u.exec(lowerWord)
                    const extCr = /^(?:extdimensioncr|ext_dimension_cr|субконтокт)(\d+)\$?$/u.exec(lowerWord)
                    const extSg = /^(?:extdimension|ext_dimension|субконто)(\d+)\$?$/u.exec(lowerWord)
                    const kind = /^extdimensiontype(dr|cr)?(\d+)\$?$/u.exec(lowerWord)
                    if (kind) mappedAccField = "ext_dimension_type" + (kind[1] ? "_" + kind[1] : "") + kind[2] + "$"
                    else if (lowerWord.endsWith("balanced") && !lowerWord.endsWith("_balanced"))
                        mappedAccField = lowerWord.slice(0,-8) + "_balanced$"
                    else if (/^(balancedextdimension|корсубконто)\d+$/u.test(lowerWord))
                        mappedAccField = "balanced_ext_dimension" + lowerWord.match(/\d+$/)![0] + "$"
                    else if (extDr) mappedAccField = `ext_dimension_dr${extDr[1]}$`
                    else if (extCr) mappedAccField = `ext_dimension_cr${extCr[1]}$`
                    else if (extSg) mappedAccField = `ext_dimension${extSg[1]}$`
                }
            }
            const fieldName = mappedAccField.endsWith("$") ? mappedAccField : `${mappedAccField}$`
            const field = sourceType.attributes.find(candidate => candidate.name.toLowerCase() === fieldName.toLowerCase())
            if (!field || !subquery && !(sourceType.kind === "md_info_register" || sourceType.kind === "md_independent_info_register"
                ? ["d", "i", "a"].includes(field.kind) || sourceType.kind === "md_independent_info_register" && field.name === "period$"
                : sourceType.kind === "md_accounting_register"
                    ? ["d", "a", "s"].includes(field.kind)
                    : field.kind === "d")) {
                errorAt$(source, token.offset, `Condition field ${token.value} is unavailable in ${sourceType.name}`)
            }
            if (field.kind !== "d") nonDimensions.add(field.name)
            lastField = field
            parts.push(`${tableAlias}.${quoteIdentifier$(field.name)}`)
        } else if (token.kind === "string" || token.kind === "number") {
            parts.push(token.value)
        } else if (["(", ")", ",", "=", "<>", "<", "<=", ">", ">="].includes(token.value)) {
            parts.push(token.value)
        } else {
            errorAt$(source, token.offset, `Unsupported condition token ${token.value}`)
        }
    }
    return parts.join(" ")
}

const calendarNames$ = {
    second: "секунда", minute: "минута", hour: "час", day: "день", week: "неделя",
    ten_days: "декада", month: "месяц", quarter: "квартал", half_year: "полугодие", year: "год",
} as const

type Calendar$ = keyof typeof calendarNames$
type Periodicity$ = Calendar$ | "none" | "recorder" | "auto"
type AutoFields$ = {calendars: Calendar$[], recorder: boolean, line: boolean, includeBucket?: boolean}
type Boundary$ = ReturnType<typeof boundaryParts$>

function periodName$(word: string): Periodicity$ | undefined {
    const value = word.toLowerCase().replaceAll("_", "")
    if (["none", "period", "период"].includes(value)) return "none"
    if (["recorder", "регистратор"].includes(value)) return "recorder"
    if (["auto", "авто"].includes(value)) return "auto"
    return (Object.keys(calendarNames$) as Calendar$[]).find(key =>
        key.replaceAll("_", "") === value || calendarNames$[key] === value)
}

function calendarBucket$(name: Calendar$, period: string, begin: string, accounting = false): string {
    if (period === "NULL") period = "NULL::timestamp"
    let bucket = `date_trunc(${quoteLiteral$(name)}, ${period})`
    if (accounting && name === "week") bucket = `a_accounting_week_start(${period})`
    if (name === "ten_days") bucket = `(date_trunc('month', ${period}) + LEAST(2, (extract(day FROM ${period})::integer - 1) / 10) * interval '10 days')`
    if (name === "half_year") bucket = `(date_trunc('year', ${period}) + CASE WHEN extract(month FROM ${period}) > 6 THEN interval '6 months' ELSE interval '0' END)`
    return `CASE WHEN ${begin} IS NOT NULL AND ${bucket} < ${begin} THEN ${begin} ELSE ${bucket} END`
}

function periodColumn$(name: string): string | undefined {
    const word = name.toLowerCase().replace(/\$$/, "").replaceAll("_", "")
    if (["recorder", "регистратор"].includes(word)) return "recorder$"
    if (["rn", "linenumber", "номерстроки"].includes(word)) return "rn$"
    for (const [key, ru] of Object.entries(calendarNames$))
        if (word === key.replaceAll("_", "") + "period" || word === "период" + ru) return key + "_period$"
}

// Associate period references with their FROM item, propagating rewritten period
// outputs through derived tables and resolving outer correlated references while
// respecting local column shadowing and output aliases used as sort keys.
function registerPeriodReferences$(tokens: readonly Token$[], types?: ReadonlyMap<string, RegisterQueryType$>): Map<number, Set<number>> {
    type OutputColumn =
        | {kind: "ordinary", name: string}
        | {kind: "period", col: string}
        | {kind: "unknown"}
        | {kind: "virtual_star", allPeriods: boolean, periods: Set<string>}
    type SourceInfo =
        | {kind: "virtual", start: number, allPeriods: boolean, periods: Set<string>}
        | {kind: "subquery", scope?: Scope, columnAliases?: string[]}
        | {kind: "table", columns?: string[], columnAliases?: string[]}
    type Scope = {
        depth: number, clause: string, parent?: Scope, firstArm?: Scope,
        sources: Map<string, SourceInfo>, aliases: Set<string>,
        selectStart?: number, selectEnd?: number,
    }
    type OutputSchema = {columns: OutputColumn[], ordinary: Set<string>, periods: Set<string>, allPeriods: boolean}

    const owners: (Scope | undefined)[] = []
    const aliases = new Set<number>(), sortKeys = new Map<number, Scope>(), sourceArgs = new Set<number>()
    const scopes: Scope[] = [], ends = new Map<number, number>(), parens: number[] = []
    const pendingSubqueries = new Map<number, {kind: "subquery", scope?: Scope, columnAliases?: string[]}>()
    const groupedByClose = new Map<number, Scope>()
    const word = (i: number) => keyword$(tokens[i]?.value ?? "").toUpperCase()
    for (let i = 0; i < tokens.length; i++) {
        if (tokens[i].value === "(") parens.push(i)
        if (tokens[i].value === ")") {
            const open = parens.pop()
            if (open !== undefined) ends.set(open, i)
        }
    }
    const closeSelect = (s: Scope | undefined, pos: number) => {
        if (s && s.selectStart !== undefined && s.selectEnd === undefined) s.selectEnd = pos
    }
    const virtualSourcePeriods = (op: NonNullable<ReturnType<typeof operation$>>, argsStart: number, argsEnd: number, regName: string): {allPeriods: boolean, periods: Set<string>} => {
        if (op === "balance") return {allPeriods: false, periods: new Set()}
        if (op === "records_with_ext_dimensions") return {allPeriods: false, periods: new Set(["recorder$", "rn$"])}
        if (op === "slice_last" || op === "slice_first") {
            const regType = types?.get(regName)
            return regType?.kind === "md_independent_info_register"
                ? {allPeriods: false, periods: new Set()}
                : {allPeriods: false, periods: new Set(["recorder$", "rn$"])}
        }
        let slot = 0, argDepth = 0
        const slot2: Token$[] = []
        for (let p = argsStart; p < argsEnd; p++) {
            if (tokens[p].value === "(") argDepth++
            else if (tokens[p].value === ")") argDepth--
            else if (argDepth === 0 && tokens[p].value === ",") { slot++; continue }
            if (slot === 2) slot2.push(tokens[p])
        }
        const periodicity = slot2.length === 1 && slot2[0].kind === "word" ? periodName$(slot2[0].value) : "none"
        if (periodicity === "auto") return {allPeriods: true, periods: new Set()}
        if (/^(record|запись)$/iu.test(slot2[0]?.value ?? "") && types?.get(regName)?.accounting)
            return {allPeriods: false, periods: new Set(["recorder$", "rn$"])}
        if (periodicity === "recorder") return {allPeriods: false, periods: new Set(["recorder$"])}
        return {allPeriods: false, periods: new Set()}
    }
    let depth = 0, lastGroupedQuery: Scope | undefined
    for (let i = 0; i < tokens.length; i++) {
        const key = word(i)
        if (key === ")") {
            const inner = scopes.at(-1)
            lastGroupedQuery = inner?.depth === depth ? inner.firstArm ?? inner : word(i - 1) === ")" ? lastGroupedQuery : undefined
            if (lastGroupedQuery) groupedByClose.set(i, lastGroupedQuery)
            const sub = pendingSubqueries.get(i)
            if (sub && lastGroupedQuery) sub.scope = lastGroupedQuery
            depth--
            while (scopes.length && scopes.at(-1)!.depth > depth) closeSelect(scopes.pop(), i)
        }
        // A parenthesized left operand may be the first SELECT at this query level.
        if (["UNION","INTERSECT","EXCEPT"].includes(key) && word(i - 1) === ")" && lastGroupedQuery && scopes.at(-1)?.depth !== depth) {
            scopes.push({depth, clause: key, parent: scopes.at(-1), firstArm: lastGroupedQuery, sources: new Map(), aliases: new Set()})
        }
        if (key !== ")") lastGroupedQuery = undefined
        if (key === "SELECT") {
            const preceding = scopes.at(-1)?.depth === depth ? scopes.pop() : undefined
            closeSelect(preceding, i)
            scopes.push({depth, clause: "SELECT", parent: scopes.at(-1), firstArm: preceding?.firstArm ?? preceding,
                sources: new Map(), aliases: new Set(), selectStart: i + 1})
        }
        const scope = scopes.at(-1)
        owners[i] = scope
        if (scope && scope.depth === depth) {
            const prevClause = scope.clause
            if (["SELECT","FROM","JOIN","WHERE","HAVING","LIMIT","OFFSET","UNION","INTERSECT","EXCEPT","WINDOW"].includes(key) ||
                (key === "ORDER" || key === "GROUP") && word(i + 1) === "BY") {
                if (prevClause === "SELECT" && key !== "SELECT") closeSelect(scope, i)
                scope.clause = key
            }
            const previous = word(i - 1), next = word(i + 1)
            const implicitAlias = [",","FROM",")","UNION","INTERSECT","EXCEPT","WHERE","GROUP","HAVING","ORDER","LIMIT","OFFSET","WINDOW",""].includes(next) && key !== "END" &&
                (previous === ")" || ["word","number","string"].includes(tokens[i - 1]?.kind)) &&
                !["SELECT","DISTINCT","ALL","THEN","ELSE","NOT","AND","OR","IS"].includes(previous)
            if (scope.clause === "SELECT" && tokens[i].kind === "word" && (previous === "AS" || implicitAlias)) {
                scope.aliases.add(key)
                aliases.add(i)
            }
            if ((scope.clause === "ORDER" || scope.clause === "GROUP") && ["BY",","].includes(previous)) {
                const end = ends.get(i) ?? i
                let left = i, right = end
                while (left < right && ends.get(left) === right) { left++; right-- }
                // Only a standalone output name is eligible. GROUP BY prefers a physical input name.
                if (left === right && tokens[left].kind === "word" &&
                    ["","ASC","DESC","NULLS",",",")","LIMIT","OFFSET","ORDER","HAVING","UNION","INTERSECT","EXCEPT","FETCH"].includes(word(end + 1)) &&
                    (scope.clause === "ORDER" || periodColumn$(word(left))?.toUpperCase() !== word(left))) {
                    sortKeys.set(left, (scope.clause === "ORDER" ? scope.firstArm : undefined) ?? scope)
                }
            }
            const fromItem = previous === "FROM" || previous === "JOIN" ||
                scope.clause === "FROM" && previous === "," ||
                previous === "LATERAL" && (["FROM","JOIN"].includes(word(i - 2)) || scope.clause === "FROM" && word(i - 2) === ",")
            if (fromItem && key !== "LATERAL") {
                let last = i
                while (tokens[last + 1]?.value === "." && tokens[last + 2]?.kind === "word") last += 2
                const op = tokens[i].kind === "word" && tokens[last + 1]?.value === "(" ? operation$(tokens[last].value) : undefined
                const virtual = op !== undefined
                const parenthesized = tokens[i].value === "("
                const end = ends.get(virtual ? last + 1 : i) ?? last
                if (virtual) for (let arg = i; arg <= end; arg++) sourceArgs.add(arg)
                const after = word(end + 1)
                let alias = last
                let hasAlias = false
                if (after === "AS") { alias = end + 2; hasAlias = true }
                else if (tokens[end + 1]?.kind === "word" &&
                    !["WHERE","JOIN","LEFT","RIGHT","INNER","OUTER","CROSS","FULL","ON","ORDER","GROUP","LIMIT","UNION","INTERSECT","EXCEPT","OFFSET","HAVING","USING","NATURAL","LATERAL"].includes(after)) {
                    alias = end + 1; hasAlias = true
                }
                let columnAliases: string[] | undefined
                if (hasAlias && tokens[alias + 1]?.value === "(") {
                    const colEnd = ends.get(alias + 1)
                    if (colEnd !== undefined) {
                        columnAliases = []
                        for (let c = alias + 2; c < colEnd; c++) {
                            if (tokens[c].kind === "word") {
                                columnAliases.push(word(c))
                                aliases.add(c)
                            }
                        }
                    }
                }
                const aliasName = word(alias)
                if (virtual) {
                    const regName = tokens[last - 2]?.value ?? ""
                    const {allPeriods, periods} = virtualSourcePeriods(op, last + 2, end, regName)
                    scope.sources.set(aliasName, {kind: "virtual", start: i, allPeriods, periods})
                } else if (parenthesized) {
                    const info: {kind: "subquery", scope?: Scope, columnAliases?: string[]} = {kind: "subquery", columnAliases}
                    pendingSubqueries.set(end, info)
                    scope.sources.set(aliasName, info)
                } else {
                    const tableType = types?.get(tokens[last].value)
                    const columns = tableType ? tableType.attributes.map(a => a.name.toUpperCase()) : undefined
                    scope.sources.set(aliasName, {kind: "table", columns, columnAliases})
                }
                aliases.add(alias)
            }
        }
        if (key === "(") depth++
    }
    while (scopes.length) closeSelect(scopes.pop(), tokens.length)

    const references = new Map<number, Set<number>>()
    const resolved = new Set<number>()
    const schemaCache = new Map<Scope, OutputSchema>()
    const schemaVisiting = new Set<Scope>()

    const buildSchema = (columns: OutputColumn[]): OutputSchema => {
        const ordinary = new Set<string>(), periods = new Set<string>()
        let allPeriods = false
        for (const col of columns) {
            if (col.kind === "ordinary") ordinary.add(col.name)
            else if (col.kind === "period") periods.add(col.col)
            else if (col.kind === "virtual_star") {
                if (col.allPeriods) allPeriods = true
                for (const p of col.periods) periods.add(p)
            }
        }
        return {columns, ordinary, periods, allPeriods}
    }

    const applyColumnAliases = (base: OutputColumn[], columnAliases?: string[]): OutputColumn[] => {
        if (!columnAliases?.length) return base
        if (!base.length) return columnAliases.map(name => ({kind: "ordinary", name}))
        const starIndex = base.findIndex(col => col.kind === "virtual_star")
        if (starIndex < 0 || columnAliases.length <= starIndex) {
            const result = base.slice()
            for (let k = 0; k < columnAliases.length; k++) {
                result[k] = {kind: "ordinary", name: columnAliases[k]}
            }
            return result
        }
        return [...columnAliases.map(name => ({kind: "ordinary" as const, name})), ...base.slice(starIndex)]
    }

    const getSourceSchema = (source: SourceInfo): OutputSchema => {
        if (source.kind === "virtual") {
            return buildSchema([{kind: "virtual_star", allPeriods: source.allPeriods, periods: source.periods}])
        }
        if (source.kind === "table") {
            const base: OutputColumn[] = (source.columns ?? []).map(name => ({kind: "ordinary", name}))
            return buildSchema(applyColumnAliases(base, source.columnAliases))
        }
        const base = source.scope ? getScopeSchema(source.scope).columns : []
        return buildSchema(applyColumnAliases(base, source.columnAliases))
    }

    const getScopeSchema = (scope: Scope): OutputSchema => {
        const cached = schemaCache.get(scope)
        if (cached) return cached
        const columns: OutputColumn[] = []
        if (schemaVisiting.has(scope) || scope.selectStart === undefined) return buildSchema(columns)
        schemaVisiting.add(scope)
        const start = scope.selectStart
        const end = scope.selectEnd ?? tokens.length
        let pos = start
        if (word(pos) === "ALL") pos++
        else if (word(pos) === "DISTINCT") {
            pos++
            if (word(pos) === "ON" && tokens[pos + 1]?.value === "(") pos = (ends.get(pos + 1) ?? pos) + 1
        }
        let itemStart = pos
        let itemDepth = 0
        const finishItem = (a: number, b: number) => {
            if (b <= a) return
            if (aliases.has(b - 1)) {
                columns.push({kind: "ordinary", name: word(b - 1)})
                return
            }
            let scalarScope: Scope | undefined
            while (true) {
                if (a < b && tokens[a].value === "(" && ends.get(a) === b - 1) {
                    scalarScope = groupedByClose.get(b - 1) ?? scalarScope
                    a++; b--
                    continue
                }
                if (b - a >= 3 && tokens[b - 2].value === "::" && tokens[b - 1].kind === "word") {
                    b -= 2
                    continue
                }
                break
            }
            if (scalarScope) {
                const sub = getScopeSchema(scalarScope)
                columns.push(sub.columns.length === 1 ? sub.columns[0] : {kind: "unknown"})
                return
            }
            if (b - a === 1 && tokens[a].value === "*") {
                for (const src of scope.sources.values()) columns.push(...getSourceSchema(src).columns)
            } else if (b - a === 3 && tokens[a].kind === "word" && tokens[a + 1].value === "." && tokens[a + 2].value === "*") {
                const src = scope.sources.get(word(a))
                if (src) columns.push(...getSourceSchema(src).columns)
            } else if (b - a === 1 && tokens[a].kind === "word") {
                resolveToken(a)
                const periodCol = references.has(a) ? periodColumn$(tokens[a].value) : undefined
                columns.push(periodCol ? {kind: "period", col: periodCol} : {kind: "ordinary", name: word(a)})
            } else if (b - a === 3 && tokens[a].kind === "word" && tokens[a + 1].value === "." && tokens[a + 2].kind === "word") {
                resolveToken(a + 2)
                const periodCol = references.has(a + 2) ? periodColumn$(tokens[a + 2].value) : undefined
                columns.push(periodCol ? {kind: "period", col: periodCol} : {kind: "ordinary", name: word(a + 2)})
            } else {
                columns.push({kind: "unknown"})
            }
        }
        for (let p = pos; p < end; p++) {
            if (tokens[p].value === "(") itemDepth++
            else if (tokens[p].value === ")") itemDepth--
            else if (itemDepth === 0 && tokens[p].value === ",") {
                finishItem(itemStart, p)
                itemStart = p + 1
            }
        }
        finishItem(itemStart, end)
        schemaVisiting.delete(scope)
        const schema = buildSchema(columns)
        schemaCache.set(scope, schema)
        return schema
    }

    const resolveToken = (i: number) => {
        if (resolved.has(i)) return
        resolved.add(i)
        let scope = sortKeys.get(i) ?? owners[i]
        if (!scope || sourceArgs.has(i) || aliases.has(i) || word(i - 1) === "AS" || tokens[i + 1]?.value === ".") return
        const isStar = tokens[i].value === "*" && [".","SELECT",",","DISTINCT","ALL"].includes(word(i - 1))
        const periodCol = tokens[i].kind === "word" ? periodColumn$(tokens[i].value) : undefined
        if (!periodCol && !isStar) return
        if (sortKeys.has(i) && scope.aliases.has(word(i))) return
        if (tokens[i - 1]?.value === ".") {
            const qualifier = word(i - 2)
            while (scope && !scope.sources.has(qualifier)) scope = scope.parent
            const source = scope?.sources.get(qualifier)
            if (!source) return
            if (source.kind === "virtual") {
                if (isStar || periodCol && (source.allPeriods || source.periods.has(periodCol))) {
                    references.set(i, new Set([source.start]))
                }
            } else if (source.kind === "subquery" && periodCol) {
                const schema = getSourceSchema(source)
                if (!schema.ordinary.has(word(i)) && (schema.allPeriods || schema.periods.has(periodCol))) {
                    references.set(i, new Set())
                }
            }
        } else if (isStar) {
            const sources = [...scope.sources.values()]
                .filter((s): s is {kind: "virtual", start: number, allPeriods: boolean, periods: Set<string>} => s.kind === "virtual")
                .map(s => s.start)
            if (sources.length) references.set(i, new Set(sources))
        } else if (periodCol) {
            const name = word(i)
            for (let cur: Scope | undefined = scope; cur; cur = cur.parent) {
                const virtuals: number[] = []
                let subqueryPeriod = false
                let localOrdinary = false
                for (const source of cur.sources.values()) {
                    if (source.kind === "virtual") {
                        if (source.allPeriods || source.periods.has(periodCol)) virtuals.push(source.start)
                    } else if (source.kind === "subquery") {
                        const schema = getSourceSchema(source)
                        if (schema.ordinary.has(name)) localOrdinary = true
                        else if (schema.allPeriods || schema.periods.has(periodCol)) subqueryPeriod = true
                    } else if (source.kind === "table") {
                        const schema = getSourceSchema(source)
                        if (schema.ordinary.has(name)) localOrdinary = true
                    }
                }
                if (localOrdinary) return
                if (virtuals.length) { references.set(i, new Set(virtuals)); return }
                if (subqueryPeriod) { references.set(i, new Set()); return }
            }
        }
    }
    for (let i = 0; i < tokens.length; i++) resolveToken(i)
    return references
}

function accountingReferencedFields$(
    tokens: readonly Token$[],
    virtualStart: number,
    closeAfterParen: number,
): ReadonlySet<string> | undefined {
    let aliasIdx = closeAfterParen
    if (tokens[aliasIdx]?.kind === "word" && ["AS", "КАК"].includes(keyword$(tokens[aliasIdx].value).toUpperCase())) {
        aliasIdx++
    }
    const aliasTok = tokens[aliasIdx]
    if (!aliasTok || aliasTok.kind !== "word") return undefined
    const clauseStop = new Set([
        "WHERE", "JOIN", "LEFT", "RIGHT", "INNER", "FULL", "CROSS", "NATURAL",
        "GROUP", "ORDER", "HAVING", "LIMIT", "OFFSET", "UNION", "EXCEPT", "INTERSECT", "ON", "USING",
        "ГДЕ", "СОЕДИНЕНИЕ", "ЛЕВОЕ", "ПРАВОЕ", "ВНУТРЕННЕЕ", "ПОЛНОЕ", "ПЕРЕКРЕСТНОЕ",
        "СГРУППИРОВАТЬ", "УПОРЯДОЧИТЬ", "ИМЕЮЩИЕ", "ОБЪЕДИНИТЬ", "ПО",
    ])
    if (clauseStop.has(keyword$(aliasTok.value).toUpperCase())) return undefined
    const aliasLower = aliasTok.value.toLowerCase()

    // Bound scan strictly to the owning SELECT block containing virtualStart
    let blockStart = 0
    let depth = 0
    for (let i = virtualStart - 1; i >= 0; i--) {
        const v = tokens[i].value
        if (v === ")") { depth++; continue }
        if (v === "(") {
            if (depth > 0) { depth--; continue }
            blockStart = i + 1
            break
        }
        if (depth === 0 && tokens[i].kind === "word") {
            const kw = keyword$(v).toUpperCase()
            if (["UNION", "EXCEPT", "INTERSECT"].includes(kw)) { blockStart = i + 1; break }
            if (kw === "SELECT") { blockStart = i; break }
        }
    }
    let blockEnd = tokens.length
    depth = 0
    for (let i = closeAfterParen; i < tokens.length; i++) {
        const v = tokens[i].value
        if (v === "(") { depth++; continue }
        if (v === ")") {
            if (depth > 0) { depth--; continue }
            blockEnd = i
            break
        }
        if (depth === 0 && tokens[i].kind === "word" && ["UNION", "EXCEPT", "INTERSECT"].includes(keyword$(v).toUpperCase())) {
            blockEnd = i
            break
        }
    }

    const sqlKeywords = new Set([
        "SELECT", "DISTINCT", "ALL", "FROM", "WHERE", "AND", "OR", "NOT", "IN", "IS", "NULL", "TRUE", "FALSE", "UNDEFINED", "НЕОПРЕДЕЛЕНО",
        "AS", "ON", "USING", "CASE", "WHEN", "THEN", "ELSE", "END", "CAST", "BETWEEN", "LIKE", "ILIKE", "SIMILAR",
        "TO", "EXISTS", "ANY", "SOME", "GROUP", "BY", "HAVING", "ORDER", "ASC", "DESC", "NULLS", "FIRST", "LAST",
        "LIMIT", "OFFSET", "JOIN", "LEFT", "RIGHT", "INNER", "OUTER", "FULL", "CROSS", "NATURAL", "LATERAL",
        "OVER", "PARTITION", "ROWS", "RANGE", "GROUPS", "UNBOUNDED", "PRECEDING", "FOLLOWING", "CURRENT", "ROW",
        "FILTER", "WITHIN", "HIERARCHY", "UUID", "TEXT", "INTEGER", "BIGINT", "SMALLINT", "NUMERIC", "BOOLEAN",
        "TIMESTAMP", "WITHOUT", "WITH", "TIME", "ZONE", "DATE", "INTERVAL", "DOUBLE", "PRECISION", "REAL",
    ])
    const outputAliases = new Set<string>()
    let relDepth = 0
    for (let i = blockStart; i < blockEnd; i++) {
        if (tokens[i].value === "(") { relDepth++; continue }
        if (tokens[i].value === ")") { relDepth--; continue }
        if (relDepth === 0 && tokens[i].kind === "word" && keyword$(tokens[i].value).toUpperCase() === "AS" && tokens[i + 1]?.kind === "word") {
            outputAliases.add(tokens[i + 1].value.toLowerCase())
        }
    }

    const referenced = new Set<string>()
    relDepth = 0
    for (let i = blockStart; i < blockEnd; i++) {
        if (i >= virtualStart && i < closeAfterParen) continue
        if (i === aliasIdx) continue
        const tok = tokens[i]
        if (tok.value === "(") { relDepth++; continue }
        if (tok.value === ")") { relDepth--; continue }
        if (tok.kind === "word") {
            const kw = keyword$(tok.value).toUpperCase()
            if (relDepth === 0 && kw === "SELECT") {
                const next = tokens[i + 1]
                const next2 = tokens[i + 2]
                if (next?.value === "*" || (next?.kind === "word" && keyword$(next.value).toUpperCase() === "DISTINCT" && next2?.value === "*")) {
                    return undefined
                }
            }
            if (tok.value.toLowerCase() === aliasLower && tokens[i + 1]?.value === ".") {
                const colTok = tokens[i + 2]
                if (colTok?.value === "*") return undefined
                if (colTok?.kind === "word") referenced.add(colTok.value.toLowerCase())
                continue
            }
            // Any bare unqualified identifier in the owning block outside function names/keywords/output aliases/table aliases could refer to a VT column
            const prev = tokens[i - 1]
            const next = tokens[i + 1]
            if (relDepth === 0 &&
                prev?.value !== "." &&
                prev?.value !== "::" &&
                next?.value !== "." &&
                next?.value !== "(" &&
                !(prev?.kind === "word" && ["AS", "FROM", "JOIN"].includes(keyword$(prev.value).toUpperCase())) &&
                tok.value.toLowerCase() !== aliasLower &&
                !sqlKeywords.has(kw) &&
                !outputAliases.has(tok.value.toLowerCase())) {
                return undefined
            }
        }
    }
    return referenced.size ? referenced : undefined
}

function autoFields$(tokens: readonly Token$[], references: ReadonlyMap<number, Set<number>>, start: number): AutoFields$ {
    const fields = new Set<string>()
    for (const [index, sources] of references) {
        if (sources.has(start)) fields.add(periodColumn$(tokens[index].value) ?? "*")
    }
    const star = fields.has("*")
    return {calendars: (Object.keys(calendarNames$) as Calendar$[]).filter(key => star || fields.has(key + "_period$")),
        recorder: star || fields.has("recorder$"), line: star || fields.has("rn$")}
}

// A physical balance row can survive cancellation with all resources zero.
// Suppress only that input, keeping the movements for historical balances.
function storedBalancePredicate$(resources: RegisterQueryType$["attributes"]): string {
    return resources.map(f => `source.${quoteIdentifier$(f.name)} <> 0`).join(" OR ") || "FALSE"
}

function turnoverTable$(type: RegisterQueryType$, periodicity: Periodicity$, auto: AutoFields$, boundaries: boolean,
                        balances: boolean, begin: Boundary$, end: Boundary$, condition: string) {
    const q = quoteIdentifier$, source = q(type.name), dims = type.attributes.filter(f => f.kind === "d")
    const resources = type.attributes.filter(f => f.kind === "r"), stock = type.kind === "md_accumulation_register"
    const calendars = periodicity === "auto" ? auto.calendars : []
    const line = periodicity === "auto" && auto.line
    const recorder = periodicity === "recorder" || periodicity === "auto" && (auto.recorder || line)
    const calendar = periodicity === "auto" ? line ? undefined : calendars[0]
        : periodicity === "none" || periodicity === "recorder" ? undefined : periodicity
    const flat = !calendar && !recorder
    const onlyRecorder = periodicity === "auto" && recorder && !line && !calendar
    const when = (period: string) => calendar ? calendarBucket$(calendar, period, begin.period) : period
    // ISO weeks can cross every larger calendar interval. Their intersection is
    // identified by the week and the smallest other selected calendar level.
    const splitCalendar = calendar === "week" ? calendars[1] : undefined
    const splitBucket = splitCalendar && ((period: string) => calendarBucket$(splitCalendar, period, begin.period))
    const splitColumn = (period: string) => splitBucket ? [splitBucket(period) + " AS calendar_bucket"] : []
    const periodExpr = flat ? `coalesce(${begin.period}, ${end.period}, timestamp '0001-01-01')` : when('source."period$"')
    const dimKeys = dims.map((_, i) => "d" + i)
    const dimCols = dims.map((f,i) => `source.${q(f.name)} AS d${i}`)
    const orders = ["bucket", ...(splitCalendar ? ["calendar_bucket"] : []), ...(recorder ? ["rec"] : []), ...(line ? ["line_no"] : [])]
    const parts = [...dimKeys, ...orders]
    const group = [...dimKeys, ...orders.filter(key => key !== "bucket" || !onlyRecorder && !flat)]
    const sum = (value: string) => `sum(${value})`
    const amounts = resources.map(f => {
        const col = "source." + q(f.name) + "::numeric"
        return stock ? [`CASE WHEN source."is_debit$" THEN ${col} ELSE 0::numeric END`, `CASE WHEN source."is_debit$" THEN 0::numeric ELSE ${col} END`]
            : [col, "0::numeric"]
    })
    const nonzero = (cols: string[]) => cols.map(c => `${c} <> 0`).join(" OR ") || "FALSE"
    const signed = amounts.map(([r,e]) => `(${r} - ${e})`)
    // A nullable parameter behind "IS NULL OR ..." prevents a period range
    // scan. Keep an indexable time bound even for a recorder position, then
    // apply the precise tuple comparison at the endpoint.
    const rangeBound = (bound: Boundary$, side: "lower" | "upper") => {
        if (bound.period === "NULL") return "TRUE"
        const lower = side === "lower"
        // Resolve COALESCE outside the protected scan so RLS sees a plain
        // comparison with a timestamp parameter.
        const limit = `(SELECT coalesce(${bound.period}::timestamp, '${lower ? "-" : ""}infinity'::timestamp))`
        const time = `source."period$" ${lower ? ">=" : "<="} ${limit}`
        if (bound.recorder === "NULL" && bound.inclusive === "TRUE") return `(${time})`
        return `(${time} AND ${boundaryPredicate$(bound.period, bound.recorder, bound.inclusive, side)})`
    }
    const lower = rangeBound(begin, "lower")
    const upper = rangeBound(end, "upper")
    const from = ` FROM ${source} AS source WHERE source."active$" AND (${condition})`
    const groupBy = (keys: string[]) => keys.length ? " GROUP BY " + keys.join(", ") : ""
    const movement = [...dimCols, (onlyRecorder ? `min(${periodExpr})` : periodExpr) + " AS bucket", ...splitColumn('source."period$"'),
        ...(recorder ? ['source."recorder$" AS rec'] : []), ...(line ? ['source."rn$" AS line_no'] : []),
        ...amounts.flatMap(([r,e],i) => [`sum(${r}) AS r${i}`, `sum(${e}) AS e${i}`])]
    const ctes = [`movements AS (SELECT ${movement.join(", ")}${from} AND ${lower} AND ${upper}${groupBy(group)} HAVING ${nonzero(amounts.flat().map(sum))})`]
    const resultFields: {name: string, type: string, expr: string}[] = []
    const std = (name: string) => domainSql$(type.attributes.find(f => f.name === name)!)
    const bucketStart = splitCalendar ? "greatest(p.bucket, p.calendar_bucket)" : "p.bucket"
    if (periodicity !== "auto" || auto.includeBucket) resultFields.push({name:"period$", type:std("period$"), expr:bucketStart})
    for (const cal of calendars) {
        const base = splitCalendar && cal !== "week" ? "p.calendar_bucket" : "p.bucket"
        resultFields.push({name:cal + "_period$", type:std("period$"), expr:calendarBucket$(cal, base, begin.period)})
    }
    if (recorder) resultFields.push({name:"recorder$", type:std("recorder$"), expr:"p.rec"})
    if (line) resultFields.push({name:"rn$", type:std("rn$"), expr:"p.line_no"})
    for (const [i,f] of dims.entries()) resultFields.push({name:f.name, type:domainSql$(f), expr:"p.d" + i})
    let points = "movements"
    if (balances) {
        const totals = q(type.name + "$balance")
        const registerOid = quoteLiteral$(source) + "::regclass", totalsOid = quoteLiteral$(totals) + "::regclass"
        // The opening balance ends immediately before the lower movement boundary.
        ctes.push(`opening_period AS MATERIALIZED (SELECT * FROM a_register_balance_period(${registerOid}, ${totalsOid}, ` +
            `(${begin.period})::timestamp, ${begin.recorder}::uuid, NOT ${begin.inclusive}) WHERE ${begin.period} IS NOT NULL)`)
        const opening = (exprs: string[]) => [...dimCols, ...exprs.map((v,i) => v + " AS o" + i)].join(", ")
        const dimGroup = groupBy(dimKeys)
        ctes.push(`opening_parts AS (SELECT ${opening(signed.map(sum))}${from} AND (SELECT use_forward FROM opening_period) ` +
            `AND source."period$" >= (SELECT lo_ts FROM opening_period) AND source."period$" <= (SELECT at_ts FROM opening_period) ` +
            `AND NOT ${lower}${dimGroup} UNION ALL ` +
            `SELECT ${opening(resources.map(f => "source." + q(f.name)))} FROM ${totals} AS source ` +
            `WHERE (SELECT anchor IS NOT NULL FROM opening_period) AND source."period$" = (SELECT anchor FROM opening_period) ` +
            `AND (${storedBalancePredicate$(resources)}) AND (${condition}) UNION ALL ` +
            `SELECT ${opening(signed.map(v => "-" + sum(v)))}${from} AND (SELECT use_tail FROM opening_period) ` +
            `AND ${lower} AND source."period$" < (SELECT hi_ts FROM opening_period)${dimGroup})`)

        const openSums = resources.map((_,i) => `sum(o${i})`)
        ctes.push(`opening AS (SELECT ${[...dimKeys,...openSums.map((v,i) => v + " AS o" + i)].join(", ")} FROM opening_parts${dimGroup} HAVING ${nonzero(openSums)})`)
        const point = (alias: string, time: string, bucket: string) => [...dimKeys.map(k => alias + "." + k),
            bucket + " AS bucket", ...splitColumn(time), ...(recorder ? ["NULL::uuid AS rec"] : []),
            ...(line ? ["NULL::integer AS line_no"] : []), ...resources.flatMap((_,i) => ["0 AS r"+i,"0 AS e"+i])].join(", ")
        const rows = ["SELECT * FROM movements"]
        if (flat || boundaries) {
            rows.push(`SELECT ${point("o", begin.period, flat ? periodExpr : begin.period)} FROM opening o WHERE ${begin.period} IS NOT NULL`)
            if (!flat) {
                const sameBucket = [`m.bucket = ${when(end.period)}`]
                if (splitBucket) sameBucket.push(`m.calendar_bucket = ${splitBucket(end.period)}`)
                const closingCols = [...dimKeys, `${when(end.period)} AS bucket`, ...splitColumn(end.period),
                    ...(recorder ? ["NULL::uuid AS rec"] : []), ...(line ? ["NULL::integer AS line_no"] : []),
                    ...resources.flatMap((_,i) => ["0 AS r" + i, "0 AS e" + i])]
                const closingInputs = [
                    `SELECT ${[...dimKeys, ...resources.map((_,i) => `o${i} AS b${i}`), "FALSE AS has_end"].join(", ")} FROM opening`,
                    `SELECT ${[...dimKeys, ...resources.map((_,i) => `(r${i}-e${i}) AS b${i}`), `coalesce(${sameBucket.join(" AND ")}, FALSE) AS has_end`].join(", ")} FROM movements m`,
                ]
                rows.push(`SELECT ${closingCols.join(", ")} FROM (${closingInputs.join(" UNION ALL ")}) closing_check WHERE ${end.period} IS NOT NULL${dimGroup} HAVING (${nonzero(resources.map((_,i) => `sum(b${i})`))}) AND NOT coalesce(bool_or(has_end), FALSE)`)
            }
        }
        const pointSource = rows.length === 1 ? "movements" : "points"
        if (rows.length > 1) {
            ctes.push(`points AS (SELECT ${[...parts,...resources.flatMap((_,i) => [`sum(r${i}) AS r${i}`, `sum(e${i}) AS e${i}`])].join(", ")} FROM (${rows.join(" UNION ALL ")}) items GROUP BY ${parts.join(", ")})`)
        }
        const runningStream = [
            `SELECT ${[...parts.map(k => "p." + k), "FALSE AS is_open", ...resources.flatMap((_,i) => [`(p.r${i}-p.e${i}) AS d_open${i}`, "p.r" + i, "p.e" + i])].join(", ")} FROM ${pointSource} p`,
            `SELECT ${[...dimKeys.map(k => "o." + k), "NULL::timestamp AS bucket", ...(splitCalendar ? ["NULL::timestamp AS calendar_bucket"] : []), ...(recorder ? ["NULL::uuid AS rec"] : []), ...(line ? ["NULL::integer AS line_no"] : []), "TRUE AS is_open", ...resources.flatMap((_,i) => [`o.o${i} AS d_open${i}`, "0::numeric AS r" + i, "0::numeric AS e" + i])].join(", ")} FROM opening o`,
        ]
        const window = `(${dimKeys.length ? "PARTITION BY " + dimKeys.map(k => "p."+k).join(", ") + " " : ""}ORDER BY ${orders.map(k => "p."+k+" NULLS FIRST").join(", ")}, p.is_open DESC ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)`
        ctes.push(`running_stream AS (${runningStream.join(" UNION ALL ")})`,
            `running_window AS (SELECT p.*, ${resources.map((_,i) => `coalesce(sum(p.d_open${i}) OVER w, 0) AS o${i}`).join(", ")} FROM running_stream p WINDOW w AS ${window})`,
            `running AS (SELECT * FROM running_window WHERE NOT is_open)`)
        points = "running"
    }
    for (const [i,f] of resources.entries()) {
        const base = f.name.replace(/\$$/, "")
        const add = (suffix: string, expr: string) => resultFields.push({name:base + suffix + "$",type:domainSql$(f),expr})
        if (!stock) add("", "p.r"+i)
        else {
            if (balances) add("_opening_balance", "p.o"+i)
            add("_receipt", "p.r"+i); add("_expense", "p.e"+i); add("_turnover", `p.r${i}-p.e${i}`)
            if (balances) add("_closing_balance", `p.o${i}+p.r${i}-p.e${i}`)
        }
    }
    if (resultFields.some(f => f.name.length > 63) || new Set(resultFields.map(f=>f.name)).size !== resultFields.length)
        throw new Error("Ambiguous or oversized virtual register column in " + type.name)
    // An open bound is unbounded. At equal timestamps an unqualified inclusive
    // endpoint includes every recorder on its side.
    const orderedBounds = balances && begin.period !== "NULL" && end.period !== "NULL"
        ? ` WHERE ${begin.period} IS NULL OR ${end.period} IS NULL OR ${begin.period} < ${end.period} OR (${begin.period} = ${end.period} AND CASE ` +
          `WHEN ${begin.recorder} IS NULL AND ${end.recorder} IS NULL THEN ${begin.inclusive} AND ${end.inclusive} ` +
          `WHEN ${begin.recorder} IS NULL THEN ${begin.inclusive} WHEN ${end.recorder} IS NULL THEN ${end.inclusive} ` +
          `ELSE ${begin.recorder} < ${end.recorder} OR (${begin.recorder} = ${end.recorder} AND ${begin.inclusive} AND ${end.inclusive}) END)`
        : ""
    return {returns: `TABLE (${resultFields.map(f=>q(f.name)+" "+f.type).join(", ")})`,
        body: `WITH ${ctes.join(", ")} SELECT ${resultFields.map(f=>`(${f.expr})::${f.type} AS ${q(f.name)}`).join(", ")} FROM ${points} p${orderedBounds}`}
}

function registerFunctionSql$(functionName: string, sourceType: RegisterQueryType$,
                              resultType: RegisterQueryType$, operation: ReturnType<typeof operation$>,
                              periodicity: Periodicity$, condition: string,
                              arguments_: readonly {name: string, typeName: string, typeSchema?: string, isList?: boolean}[],
                              atArg: string | undefined, beginArg: string | undefined, endArg: string | undefined,
                              atType: string | undefined, beginType: string | undefined, endType: string | undefined,
                              discriminatorName?: string, sliceStorage?: RegisterQueryType$, boundaries = false,
                              auto: AutoFields$ = {calendars: [], recorder: false, line: false},
                              filterOpenExpr?: string): string {
    const source = quoteIdentifier$(sourceType.name)
    const result = quoteIdentifier$(resultType.name)
    const recorderField = sourceType.attributes.find(field => field.name === "recorder$")
    const independent = sourceType.kind === "md_independent_info_register"
    if (!independent && !recorderField) throw new Error(`Register ${sourceType.name} has no typed recorder`)
    const recorderType = recorderField ? domainSql$(recorderField) : "uuid"
    const predicates = [`(${condition})`]
    if (!independent) predicates.unshift(`source.${quoteIdentifier$("active$")}`)
    if (independent && atArg) {
        const boundary = boundaryParts$(atArg, atType, true, recorderType)
        const strict = operation === "slice_last" ? "<" : ">"
        const period = atType === "sys_register_boundary"
            ? `a_independent_slice_boundary_period(${boundary.period}, (${atArg})."recorder$"::uuid)` : boundary.period
        predicates.push(`(${period} IS NULL OR CASE WHEN ${boundary.inclusive} THEN source."period$" ${strict}= ${period} ELSE source."period$" ${strict} ${period} END)`)
    } else if (!independent && (operation === "balance" || operation === "slice_last" || operation === "slice_first")) {
        const boundary = boundaryParts$(atArg, atType, operation !== "balance", recorderType)
        predicates.push(boundaryPredicate$(boundary.period, boundary.recorder, boundary.inclusive,
            operation === "slice_first" ? "lower" : "upper"))
    } else if (operation === "turnovers") {
        const begin = boundaryParts$(beginArg, beginType, true, recorderType)
        const end = boundaryParts$(endArg, endType, true, recorderType)
        predicates.push(boundaryPredicate$(begin.period, begin.recorder, begin.inclusive, "lower"))
        predicates.push(boundaryPredicate$(end.period, end.recorder, end.inclusive, "upper"))
    }
    let body: string
    let returns = "SETOF " + result
    if (operation === "balance_and_turnovers" || operation === "turnovers" &&
        (sourceType.kind === "md_accumulation_register" || periodicity === "recorder" || periodicity === "auto")) {
        const plan = turnoverTable$(sourceType, periodicity, auto, boundaries, operation === "balance_and_turnovers",
            boundaryParts$(beginArg,beginType,true,recorderType), boundaryParts$(endArg,endType,true,recorderType), condition)
        body = plan.body
        returns = plan.returns
    } else if (operation === "slice_last" || operation === "slice_first") {
        const dimensions = sourceType.attributes.filter(field => field.kind === "d")
            .map(field => `source.${quoteIdentifier$(field.name)}`)
        const direction = operation === "slice_last" ? "DESC" : "ASC"
        body = `SELECT ${dimensions.length ? `DISTINCT ON (${dimensions.join(", ")}) ` : ""}source.* FROM ${source} AS source WHERE ${predicates.join(" AND ")} ` +
            (dimensions.length ? `ORDER BY ${dimensions.join(", ")}, ` : "ORDER BY ") +
            `source.${quoteIdentifier$("period$")} ${direction}` +
            (independent ? "" : `, source.${quoteIdentifier$("recorder$")} ${direction}, source.${quoteIdentifier$("rn$")} ${direction}`) +
            (dimensions.length ? "" : " LIMIT 1")
        if (sliceStorage) {
            const stored = quoteIdentifier$(sliceStorage.name)
            const gate = "(SELECT use_totals FROM slice_source)"
            const sliceColumns = sourceType.attributes.map(field =>
                !independent && field.name === "active$"
                    ? `TRUE::${domainSql$(field)} AS ${quoteIdentifier$(field.name)}`
                    : `source.${quoteIdentifier$(field.name)}`
            ).join(", ")
            const unbounded = atArg ? "(" + atArg + " IS NOT DISTINCT FROM NULL) AND " : ""
            body = "WITH slice_source AS MATERIALIZED (SELECT " + unbounded + "a_register_balance_totals_eligible(" +
                quoteLiteral$(source) + "::regclass," + quoteLiteral$(stored) + "::regclass) AS use_totals) " +
                "SELECT /*slice_columns*/ " + sliceColumns + " /*end_slice_columns*/ FROM " + stored + " AS source WHERE " + gate +
                " AND (" + condition + ") UNION ALL SELECT movement.* FROM (" + body + ") AS movement WHERE NOT " + gate
        }
    } else {
        const dims = resultType.attributes.filter(field => field.kind === "d")
        const resources = resultType.attributes.filter(field => field.kind === "r")
        const dimensions = dims.map(field => `source.${quoteIdentifier$(field.name)}`)
        const begin = boundaryParts$(beginArg, beginType, true, recorderType)
        const end = boundaryParts$(endArg, endType, true, recorderType)
        const bucket = periodicity === "none" || periodicity === "auto" || periodicity === "recorder"
            ? `COALESCE(${begin.period}, ${end.period}, timestamp '0001-01-01')`
            : calendarBucket$(periodicity, 'source."period$"', begin.period)
        // Project typed columns directly (no per-row jsonb_populate_record). Save to PG
        // rewrites /*result_columns*/ in physical pg_attribute.attnum order of resultType.
        const resultColumns = resultType.attributes.map(field => `result_rows.${quoteIdentifier$(field.name)}`).join(", ")
        const projectResult = (innerSql: string) =>
            `SELECT /*result_columns*/ ${resultColumns} /*end_result_columns*/ FROM (${innerSql}) AS result_rows`
        if (operation === "balance") {
            const types = `${quoteLiteral$(source)}::regclass, ${quoteLiteral$(result)}::regclass`
            const at = atArg && atType !== "sys_timestamp" ? `(${atArg})."period$"` : atArg || "NULL::timestamp"
            const rec = !atArg || atType === "sys_timestamp" ? "NULL::uuid"
                : atType === "sys_register_document_position"
                    ? `CASE WHEN ${at} IS NULL AND (${atArg})."recorder$" IS NULL THEN NULL::uuid ELSE a_register_recorder_value((${atArg})."recorder$"::uuid, NULL::${recorderType}, TRUE)::uuid END`
                    : `a_register_recorder_value((${atArg})."recorder$"::uuid, NULL::${recorderType}, FALSE)::uuid`
            const inc = atType === "sys_register_boundary" ? `COALESCE((${atArg})."inclusive$", FALSE)` : "FALSE"
            const period = `coalesce((SELECT at_ts FROM balance_source), timestamp '3999-11-01')`
            const direct = resultType.attributes.map(f => f.name === "period$"
                ? `${period}::${domainSql$(f)} AS "period$"`
                : `source.${quoteIdentifier$(f.name)}`)
            const aggregate = resultType.attributes.map(f => {
                const col = quoteIdentifier$(f.name)
                if (f.name === "period$") return `${period}::${domainSql$(f)} AS ${col}`
                if (f.kind === "d") return `parts.${col}`
                return `sum(parts.${col})::${domainSql$(f)} AS ${col}`
            })
            const totalColumns = [...dims, ...resources].map(f => `source.${quoteIdentifier$(f.name)}`)
            const movement = (reverse: boolean, pred: string, gate: string) => {
                const amounts = resources.map(f => {
                    const val = `source.${quoteIdentifier$(f.name)}::numeric`
                    return reverse ? `CASE WHEN source."is_debit$" THEN -(${val}) ELSE ${val} END`
                        : `CASE WHEN source."is_debit$" THEN ${val} ELSE -(${val}) END`
                })
                return `SELECT ${[...dimensions, ...amounts].join(", ")} FROM balance_source AS bs JOIN ${source} AS source ` +
                    `ON source."active$" AND (${condition}) AND (${pred}) WHERE (SELECT ${gate} FROM balance_source AS bs)`
            }
            const storedWhere = `source."period$" = (SELECT anchor FROM balance_source) AND (${storedBalancePredicate$(resources)}) AND (${condition})`
            const parts = [
                `SELECT ${totalColumns.join(", ")} FROM ${result} AS source WHERE ${storedWhere} ` +
                    `AND (SELECT anchor IS NOT NULL AND (use_tail OR use_forward) FROM balance_source)`,
                movement(false, 'source."period$" >= bs.lo_ts', 'bs.use_forward AND bs.at_ts IS NULL'),
            ]
            if (atArg) {
                for (const spec of balanceTailLegs$(atType)) parts.push(movement(true, spec.pred, spec.gate))
                for (const spec of balanceForwardLegs$(atType)) parts.push(movement(false, spec.pred, spec.gate))
            }
            const group = dims.map(f => `parts.${quoteIdentifier$(f.name)}`)
            const having = resources.map(f => `sum(parts.${quoteIdentifier$(f.name)}) <> 0`)
            // One window per call. A contradictory list filter never invokes the selector.
            body = `WITH balance_eligible AS MATERIALIZED (SELECT (${at})::timestamp AS at_ts, (${rec}) AS rec, ${inc} AS inc` +
                (filterOpenExpr ? ` WHERE ${filterOpenExpr}` : "") + `), balance_source AS MATERIALIZED (` +
                `SELECT bp.* FROM balance_eligible e CROSS JOIN LATERAL a_register_balance_period(${types}, e.at_ts, e.rec, e.inc) bp) ` +
                projectResult(`SELECT ${direct.join(", ")} FROM ${result} AS source WHERE ${storedWhere} ` +
                    `AND (SELECT NOT use_tail AND NOT use_forward FROM balance_source)`) +
                ` UNION ALL ` + projectResult(`SELECT ${aggregate.join(", ")} FROM (${parts.join(" UNION ALL ")}) parts` +
                    (group.length ? ` GROUP BY ${group.join(", ")}` : "") + ` HAVING ${having.join(" OR ")}`)

        } else {
            const directFields = resultType.attributes.map(field => {
                const col = quoteIdentifier$(field.name)
                if (field.name === "period$") return `(${bucket})::${domainSql$(field)} AS ${col}`
                if (field.kind === "d") return `source.${col} AS ${col}`
                if (field.kind === "r") return `sum(source.${col})::${domainSql$(field)} AS ${col}`
                throw new Error(`Unsupported result field ${resultType.name}.${field.name}`)
            })
            const nonzero = resources.map(field => `sum(source.${quoteIdentifier$(field.name)}) <> 0`)
            const groups = periodicity !== "none" ? [bucket, ...dimensions] : dimensions
            body = projectResult(
                `SELECT ${directFields.join(", ")} FROM ${source} AS source ` +
                `WHERE ${predicates.join(" AND ")}` +
                (groups.length ? ` GROUP BY ${groups.join(", ")}` : "") +
                (nonzero.length ? ` HAVING ${nonzero.join(" OR ")}` : "")
            )
        }
    }
    const signature = [`register_type ${source}`, ...arguments_.map(argument =>
        `${quoteIdentifier$(argument.name)} ${domainSql$(argument)}${argument.isList ? "[]" : ""}`),
        ...(discriminatorName ? [`shape ${quoteIdentifier$(discriminatorName)}`] : [])].join(", ")
    return `CREATE OR REPLACE FUNCTION ${quoteIdentifier$(functionName)}(${signature}) RETURNS ${returns} ` +
        `LANGUAGE sql STABLE SECURITY INVOKER BEGIN ATOMIC ${body}; END`
}

export function compileRegisterQuery$(source: string, schema: string,
                                     declaredParameters: readonly RegisterQueryParameter$[],
                                     types: readonly RegisterQueryType$[], includeAutoBucket = false,
                                     invocation: "query" | "manager" | "report" = "query"): {query: string, movementQuery?: string, hasBalanceBoundaries?: boolean, functions: RegisterQueryFunction$[], boundarySources: Map<string, string[]>, warnings: string[]} {
    const tokens = tokenize$(source)
    if (keyword$(tokens[0]?.value ?? "").toUpperCase() !== "SELECT")
        errorAt$(source, tokens[0]?.offset ?? 0, "Register query must start with SELECT")
    const allowed = tokens[1]?.kind === "word" && /^(?:ALLOWED|РАЗРЕШЕННЫЕ)$/iu.test(tokens[1].value)
    if (allowed) tokens.splice(1, 1)
    let accountingOperation = false
    const declared = new Map(declaredParameters.map(parameter => [parameter.name, parameter]))
    const byName = new Map(types.map(type => [type.name, type]))
    const byId = new Map(types.map(type => [type.id, type]))
    const periodReferences = registerPeriodReferences$(tokens, byName)
    const accountingRecorder = (i: number) => periodColumn$(tokens[i]?.value ?? "") === "recorder$" &&
        [...(periodReferences.get(i) ?? [])].some(start => {
            const first = start + (tokens[start + 3]?.value === "." ? 2 : 0)
            return byName.get(tokens[first].value)?.kind === "md_accounting_register"
        })
    const functions: RegisterQueryFunction$[] = []
    const boundarySources = new Map<string, string[]>()
    const output: string[] = []
    const movementOutput: string[] = []
    let hasBalanceBoundaries = false
    const emitBoth = (chunk: string) => {
        output.push(chunk)
        movementOutput.push(chunk)
    }
    let accountingJournal = false
    let hasDirectSource = false
    const warnings = new Set<string>()
    const helpers = {
        invocation: invocation === "report" ? "query" as const : invocation,
        quoteIdentifier: quoteIdentifier$,
        quoteLiteral: quoteLiteral$,
        qualified: qualified$,
        domainSql: domainSql$,
        queryShapeName: queryShapeName$,
        calendarBucket: (name: string, period: string, begin: string) => calendarBucket$(name as Calendar$, period, begin, true),
    }
    const accountAccess = tokens.some((t,i) => t.kind === "word" &&
        byName.get(t.value)?.kind === "md_accounting_register" && tokens[i+1]?.value === "." ||
        /^(?:AccountingRegister|РегистрБухгалтерии)$/iu.test(t.value) && tokens[i+1]?.value === ".")
    const chartFields = new Map([["code$","code"], ["off_balance$","off_balance"], ["account_type$","account_type"]])
    for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index]
        const previous = keyword$(tokens[index - 1]?.value ?? "").toUpperCase()
        if (accountAccess && token.kind === "word" && tokens[index+1]?.value === "." && tokens[index+3]?.value === "."
            && /^(?:account(?:_dr|_cr)?|balanced_account)\$$/i.test(tokens[index+2]?.value ?? "")) {
            const field = chartFields.get(tokens[index+4]?.value.toLowerCase() ?? "")
            if (!field) errorAt$(source, token.offset, "Unsupported account attribute")
            const ref = quoteIdentifier$(token.value.toLowerCase()) + "." + quoteIdentifier$(tokens[index+2].value.toLowerCase())
            emitBoth(`(a_accounting_read_account(${ref}::uuid, ${allowed})).${field}`)
            index += 4
            continue
        }
        if ((previous === "FROM" || previous === "JOIN") && token.kind === "word") {
            const family = tokens[index + 1]?.value === "." && tokens[index + 3]?.value === "." ? token.value : undefined
            const nameIndex = family ? index + 2 : index
            const operationIndex = nameIndex + 2
            const op = tokens[nameIndex + 1]?.value === "." ? operation$(tokens[operationIndex]?.value ?? "") : undefined
            if (op && tokens[operationIndex + 1]?.value === "(") {
                const sourceType = byName.get(tokens[nameIndex].value)
                if (!sourceType || !/^1[0-9a-f]{4}$/u.test(sourceType.id))
                    errorAt$(source, token.offset, `Unknown register ${tokens[nameIndex].value}`)
                if (family && !(["накопления", "сведений", "бухгалтерии", "оборотов", "accumulationregister", "informationregister", "accountingregister", "turnoverregister"]
                    .some(part => family.toLowerCase().endsWith(part))))
                    errorAt$(source, token.offset, `Unsupported register family ${family}`)
                if (family && (
                    (/сведений|informationregister/iu.test(family) && !op.startsWith("slice_")) ||
                    (/накопления|accumulationregister/iu.test(family) && !["balance", "turnovers", "balance_and_turnovers"].includes(op)) ||
                    (/оборотов|turnoverregister/iu.test(family) && op !== "turnovers") ||
                    (/бухгалтерии|accountingregister/iu.test(family) && !["balance", "turnovers", "balance_and_turnovers", "drcr_turnovers", "records_with_ext_dimensions"].includes(op))
                ))
                    errorAt$(source, token.offset, `Register family does not support ${tokens[operationIndex].value}`)
                if (sourceType.kind === "md_accounting_register") {
                    if (!["balance", "turnovers", "balance_and_turnovers", "drcr_turnovers", "records_with_ext_dimensions"].includes(op) ||
                        (op === "drcr_turnovers" && !sourceType.accounting?.correspondence))
                        errorAt$(source, token.offset, `Accounting register ${sourceType.name} does not support ${tokens[operationIndex].value}`)
                    let close = operationIndex + 2, depth = 1
                    while (close < tokens.length && depth) {
                        if (tokens[close].value === "(") depth++
                        if (tokens[close].value === ")") depth--
                        close++
                    }
                    if (depth) errorAt$(source, token.offset, "Unclosed accounting register call")
                    const args = splitArguments$(tokens.slice(operationIndex + 2, close - 1), source)
                    const arity = op === "balance" ? 4 : op === "turnovers" ? (sourceType.accounting?.correspondence ? 8 : 6) : op === "balance_and_turnovers" ? 7 : op === "drcr_turnovers" ? 8 : 3
                    if (args.length > arity) errorAt$(source, token.offset, `${op} accepts at most ${arity} arguments`)

                    const functionArgs: {name: string, typeName: string, typeSchema?: string, isList?: boolean}[] = []
                    const used = new Map<string, string>()
                    const addParameter = (name: string) => {
                        const existing = used.get(name)
                        if (existing) return existing
                        const declaration = declared.get(name)
                        if (!declaration) errorAt$(source, token.offset, `Unknown parameter ${name}`)
                        const argName = `a${functionArgs.length}`
                        functionArgs.push({name: argName, typeName: declaration.typeName, typeSchema: declaration.typeSchema, isList: declaration.isList})
                        used.set(name, argName)
                        return argName
                    }

                    const parseBoundarySlot = (slotIdx: number): AccountingBoundaryArg$ | undefined => {
                        const value = args[slotIdx] ?? []
                        if (!value.length) return undefined
                        if (value.length !== 1 || value[0].kind !== "parameter")
                            errorAt$(source, value[0].offset, "Register boundary must be a named parameter")
                        const declaration = declared.get(value[0].value)
                        if (!declaration || declaration.isList || ![
                            "sys_timestamp", "sys_register_boundary", "sys_register_document_position",
                            "sys_accounting_boundary", "sys_accounting_position",
                        ].includes(declaration.typeName))
                            errorAt$(source, value[0].offset, `Invalid boundary parameter ${value[0].value}`)
                        if (!meta.periodAdjustmentLength && declaration.typeName === "sys_accounting_position")
                            errorAt$(source, value[0].offset, "Period adjustment is unavailable for this register")
                        const sources = boundarySources.get(declaration.name) ?? []
                        if (!sources.includes(sourceType.id)) sources.push(sourceType.id)
                        boundarySources.set(declaration.name, sources)
                        return {argument: addParameter(value[0].value), typeName: declaration.typeName}
                    }

                    const meta = sourceType.accounting!
                    const parseExtDimsSlot = (slotIdx: number): string | undefined => {
                        const label = tokens[operationIndex].value + " parameter " + (slotIdx + 1)
                        let toks = args[slotIdx] ?? []
                        if (!toks.length) return undefined
                        if (toks.length >= 2 && toks[0].value === "(" && toks[toks.length - 1].value === ")") {
                            toks = toks.slice(1, -1)
                        }
                        if (!toks.length) return undefined
                        if (toks.length === 1 && toks[0].kind === "parameter") {
                            const decl = declared.get(toks[0].value)
                            if (!decl || (meta.planRefTypeId && decl.typeId !== meta.planRefTypeId && decl.typeId !== meta.planTypeId))
                                errorAt$(source, toks[0].offset, `${label}: Invalid ExtDimensions parameter ${toks[0].value}`)
                            const argName = addParameter(toks[0].value)
                            return decl.isList ? `${argName}::uuid[]` : `ARRAY[${argName}::uuid]`
                        }
                        const items = splitArguments$(toks, source)
                        if (items.length > meta.maxExtDimensionCount)
                            errorAt$(source, toks[0].offset, `${label}: too many ExtDimensions`)
                        const elems = items.map(item => {
                            if (item.length !== 1 || item[0].kind !== "parameter")
                                errorAt$(source, item[0]?.offset ?? token.offset, `${label}: ExtDimensions items must be named parameters`)
                            const decl = declared.get(item[0].value)
                            if (!decl || decl.isList || (meta.planRefTypeId && decl.typeId !== meta.planRefTypeId && decl.typeId !== meta.planTypeId))
                                errorAt$(source, item[0].offset, `${label}: ExtDimensions item ${item[0].value} must be a single reference to the configured plan`)
                            return `${addParameter(item[0].value)}::uuid`
                        })
                        return `ARRAY[${elems.join(", ")}]`
                    }

                    const accCondType: RegisterQueryType$ = {
                        ...sourceType,
                        kind: "md_accumulation_register",
                        attributes: [
                            {name: "account$", kind: "d", typeId: meta.coaRefTypeId, typeName: meta.coaRefTypeName},
                            {name: "account_dr$", kind: "d", typeId: meta.coaRefTypeId, typeName: meta.coaRefTypeName},
                            {name: "account_cr$", kind: "d", typeId: meta.coaRefTypeId, typeName: meta.coaRefTypeName},
                            {name: "ref$", kind: "d", typeId: meta.coaRefTypeId, typeName: meta.coaRefTypeName},
                            {name: "code$", kind: "d", typeId: "text", typeName: "text"},
                            {name: "off_balance$", kind: "d", typeId: "boolean", typeName: "boolean"},
                            {name: "account_type$", kind: "d", typeId: "integer", typeName: "integer"},
                        ],
                    }
                    const dimensionValues = (prefix: string) => Array.from({length: meta.maxExtDimensionCount}, (_, i) => ({
                        name: prefix + (i + 1) + "$", kind: "d", typeId: meta.extDimUnionTypeId, typeName: meta.extDimUnionTypeName,
                    }))
                    const condDimType: RegisterQueryType$ = {
                        ...sourceType,
                        kind: "md_accumulation_register",
                        attributes: [
                            ...dimensionValues("ext_dimension"),
                            ...(op === "turnovers" && meta.correspondence ? [
                                ...dimensionValues("balanced_ext_dimension"),
                                ...meta.dimensions.filter(d => !d.balance).map(d => ({
                                    ...d, kind: "d", name: d.name.replace(/\$$/, "") + "_balanced$",
                                })),
                            ] : []),
                            ...meta.dimensions.map(d => ({
                                name: d.col ?? d.name, kind: "d", typeId: d.typeId,
                                typeName: d.typeName, typeSchema: d.typeSchema, memberTypeIds: d.memberTypeIds, baseType: d.baseType,
                            })),
                        ],
                    }
                    const extMemberIds = sourceType.attributes.find(a => a.typeId === meta.extDimUnionTypeId)?.memberTypeIds
                    const recExtAttrs = meta.correspondence
                        ? [
                            ...Array.from({length: meta.maxExtDimensionCount}, (_, i) => ({
                                name: `ext_dimension_dr${i + 1}$`, kind: "d",
                                typeId: meta.extDimUnionTypeId, typeName: meta.extDimUnionTypeName,
                                memberTypeIds: extMemberIds,
                            })),
                            ...Array.from({length: meta.maxExtDimensionCount}, (_, i) => ({
                                name: `ext_dimension_cr${i + 1}$`, kind: "d",
                                typeId: meta.extDimUnionTypeId, typeName: meta.extDimUnionTypeName,
                                memberTypeIds: extMemberIds,
                            })),
                        ]
                        : Array.from({length: meta.maxExtDimensionCount}, (_, i) => ({
                            name: `ext_dimension${i + 1}$`, kind: "d",
                            typeId: meta.extDimUnionTypeId, typeName: meta.extDimUnionTypeName,
                            memberTypeIds: extMemberIds,
                        }))
                    const drcrCondType: RegisterQueryType$ = {
                        ...sourceType,
                        kind: "md_accumulation_register",
                        attributes: [
                            ...recExtAttrs,
                            ...meta.dimensions.flatMap(d => d.balance
                                ? [{
                                    name: d.col!, kind: "d", typeId: d.typeId, typeName: d.typeName,
                                    typeSchema: d.typeSchema, memberTypeIds: d.memberTypeIds, baseType: d.baseType,
                                }]
                                : [
                                    {
                                        name: d.drCol!, kind: "d", typeId: d.typeId, typeName: d.typeName,
                                        typeSchema: d.typeSchema, memberTypeIds: d.memberTypeIds, baseType: d.baseType,
                                    },
                                    {
                                        name: d.crCol!, kind: "d", typeId: d.typeId, typeName: d.typeName,
                                        typeSchema: d.typeSchema, memberTypeIds: d.memberTypeIds, baseType: d.baseType,
                                    },
                                ]),
                        ],
                    }
                    const recCondType: RegisterQueryType$ = {
                        ...sourceType,
                        attributes: accountingRecordColumns$(sourceType, true).map(field => {
                            const attr = sourceType.attributes.find(a => a.name === field.column)
                            if (attr) return {...attr, name: field.name}
                            const typeId = field.name.startsWith("ext_dimension_type") ? meta.planRefTypeId : meta.extDimUnionTypeId
                            return {...field, typeId, kind: "d"}
                        }),
                    }

                    const isInterval = op !== "balance"
                    const bAt = op === "balance" ? parseBoundarySlot(0) : undefined
                    const bBegin = isInterval ? parseBoundarySlot(0) : undefined
                    const bEnd = isInterval ? parseBoundarySlot(1) : undefined

                    let periodicity: Periodicity$ | "record" = "none"
                    if (["turnovers", "balance_and_turnovers", "drcr_turnovers"].includes(op) && args[2]?.length) {
                        if (args[2].length !== 1 || args[2][0].kind !== "word") errorAt$(source, args[2][0].offset, "Periodicity must be a literal")
                        const value = /^(record|запись)$/iu.test(args[2][0].value) ? "record" : periodName$(args[2][0].value)
                        if (!value) errorAt$(source, args[2][0].offset, "Unsupported periodicity " + args[2][0].value)
                        periodicity = value
                    }
                    let boundaries = op === "balance_and_turnovers"
                    if (boundaries && args[3]?.length) {
                        const method = args[3][0].value.toLowerCase()
                        boundaries = method === "движенияиграницыпериода"
                        if (args[3].length !== 1 || !boundaries && method !== "движения")
                            errorAt$(source, args[3][0].offset, `BalanceAndTurnovers parameter 4: ${args[3][0].value}`)
                    }

                    const dummyNonDim = new Set<string>()
                    const sideAccountCondition = (idx: number, side: "dr" | "cr" | "balanced" | "main") => {
                        const name = side === "main" ? "account$" : side === "balanced" ? "balanced_account$" : `account_${side}$`
                        const attrs = side === "main" ? [...accCondType.attributes] :
                            side === "balanced" ? [{...accCondType.attributes[0], name}] : accCondType.attributes.filter(a => a.name === name)
                        const input = args[idx] ?? []
                        const filter: Token$[] = []
                        for (let i = 0; i < input.length; i++) {
                            const t = input[i]
                            if (t.kind === "word" && input[i + 1]?.value === "." && input[i + 2]?.kind === "word") {
                                const alias = t.value.toLowerCase()
                                const aliases = side === "main" ? ["account", "счет"] : side === "balanced" ? ["balancedaccount","корсчет"] : side === "dr" ? ["accountdr", "счетдт"] : ["accountcr", "счеткт"]
                                const field = input[i + 2].value.toLowerCase().replace(/\$$/, "") + "$"
                                const attr = accCondType.attributes.find(a => a.name === field)
                                if ((!aliases.includes(alias) && alias !== name) || !attr || field.startsWith("account_") && field !== "account_type$" || field === "account$")
                                    errorAt$(source, t.offset, `Condition field ${t.value}.${input[i + 2].value} is unavailable`)
                                const aliasAttr = "account_field_" + field
                                attrs.push({...attr, name: aliasAttr})
                                filter.push({...t, value: aliasAttr})
                                i += 2
                            } else filter.push(t)
                        }
                        return compileCondition$(filter, source, {...accCondType, attributes: attrs}, declared, addParameter, dummyNonDim, byName, false, allowed)
                            .replaceAll('source."account_field_', 'source."')
                    }
                    const accCond = op === "balance" ? sideAccountCondition(1, "main")
                        : op === "turnovers" ? sideAccountCondition(3, "main")
                        : op === "balance_and_turnovers" ? sideAccountCondition(4, "main") : "TRUE"
                    const accCondDr = op === "drcr_turnovers" ? sideAccountCondition(3, "dr") : "TRUE"
                    const accCondCr = op === "drcr_turnovers" ? sideAccountCondition(5, "cr") : "TRUE"
                    const counterpart = op === "turnovers" && meta.correspondence ? {
                        predicate: sideAccountCondition(6, "balanced"),
                        kinds: parseExtDimsSlot(7),
                    } : undefined

                    const extArg = op === "balance" ? parseExtDimsSlot(2)
                        : op === "turnovers" ? parseExtDimsSlot(4)
                        : op === "balance_and_turnovers" ? parseExtDimsSlot(5) : undefined
                    const extDrArg = op === "drcr_turnovers" ? parseExtDimsSlot(4) : undefined
                    const extCrArg = op === "drcr_turnovers" ? parseExtDimsSlot(6) : undefined

                    const condSlot = op === "balance" ? 3 : op === "turnovers" ? 5 : op === "balance_and_turnovers" ? 6 : op === "drcr_turnovers" ? 7 : 2
                    const condTarget = op === "records_with_ext_dimensions" ? recCondType : op === "drcr_turnovers" ? drcrCondType : condDimType
                    const condSql = compileCondition$(args[condSlot] ?? [], source, condTarget, declared, addParameter, dummyNonDim, byName)

                    const auto = {...autoFields$(tokens, periodReferences, index), includeBucket: includeAutoBucket}
                    const accOp = op as AccountingOperation$
                    const accReferenced = accountingReferencedFields$(tokens, index, close)

                    const unsigned = compileAccountingFunctionSql$(
                        accOp, sourceType, accOp, periodicity, boundaries,
                        accCond, condSql, accCondDr, accCondCr,
                        functionArgs, bAt, bBegin, bEnd, extArg, extDrArg, extCrArg,
                        auto, schema, undefined, helpers, accReferenced, counterpart,
                    )
                    const discriminatorName = queryShapeName$(allowed ? unsigned.sql : "strict\n" + unsigned.sql)
                    const finalFn = compileAccountingFunctionSql$(
                        accOp, sourceType, accOp, periodicity, boundaries,
                        accCond, condSql, accCondDr, accCondCr,
                        functionArgs, bAt, bBegin, bEnd, extArg, extDrArg, extCrArg,
                        auto, schema, discriminatorName, helpers, accReferenced, counterpart, allowed,
                    )
                    functions.push({
                        name: accOp,
                        signature: finalFn.signature,
                        sql: finalFn.sql,
                        sourceTypeId: sourceType.id,
                        resultTypeId: sourceType.id,
                        discriminatorName,
                        accessQuery: finalFn.accessQuery,
                    })
                    accountingOperation = true
                    const callArgs = `${used.size ? ", " : ""}${[...used.keys()].map(name => {
                        const declaration = declared.get(name)!
                        return `(($2::jsonb ->> ${quoteLiteral$(name)})::${domainSql$(declaration)}${declaration.isList ? "[]" : ""})`
                    }).join(", ")}`
                    const primaryCall = `${quoteIdentifier$(accOp)}(NULL::${quoteIdentifier$(sourceType.name)}${callArgs}, TRUE::${quoteIdentifier$(discriminatorName)})`
                    output.push(primaryCall)
                    if (invocation === "report" && accOp === "balance_and_turnovers" && boundaries) {
                        hasBalanceBoundaries = true
                        const unsignedMov = compileAccountingFunctionSql$(
                            accOp, sourceType, accOp, periodicity, false,
                            accCond, condSql, accCondDr, accCondCr,
                            functionArgs, bAt, bBegin, bEnd, extArg, extDrArg, extCrArg,
                            auto, schema, undefined, helpers, accReferenced, counterpart,
                        )
                        const movDisc = queryShapeName$(allowed ? unsignedMov.sql : "strict\n" + unsignedMov.sql)
                        const finalMovFn = compileAccountingFunctionSql$(
                            accOp, sourceType, accOp, periodicity, false,
                            accCond, condSql, accCondDr, accCondCr,
                            functionArgs, bAt, bBegin, bEnd, extArg, extDrArg, extCrArg,
                            auto, schema, movDisc, helpers, accReferenced, counterpart, allowed,
                        )
                        functions.push({
                            name: accOp,
                            signature: finalMovFn.signature,
                            sql: finalMovFn.sql,
                            sourceTypeId: sourceType.id,
                            resultTypeId: sourceType.id,
                            discriminatorName: movDisc,
                            accessQuery: finalMovFn.accessQuery,
                        })
                        movementOutput.push(`${quoteIdentifier$(accOp)}(NULL::${quoteIdentifier$(sourceType.name)}${callArgs}, TRUE::${quoteIdentifier$(movDisc)})`)
                    } else {
                        movementOutput.push(primaryCall)
                    }
                    index = close - 1
                    continue
                }
                if (family && ((op.startsWith("slice_") && !/сведений|informationregister/iu.test(family)) ||
                    (!op.startsWith("slice_") && !/накопления|accumulationregister|оборотов|turnoverregister/iu.test(family))))
                    errorAt$(source, token.offset, `Register family does not support ${tokens[operationIndex].value}`)
                if ((op === "balance" || op === "balance_and_turnovers") && sourceType.kind !== "md_accumulation_register" ||
                    op === "turnovers" && !["md_turnover_register","md_accumulation_register"].includes(sourceType.kind) ||
                    op.startsWith("slice_") && !supportsSlices$(sourceType))
                    errorAt$(source, token.offset, `Register ${sourceType.name} does not support ${tokens[operationIndex].value}`)
                let close = operationIndex + 2
                let depth = 1
                while (close < tokens.length && depth) {
                    if (tokens[close].value === "(") depth++
                    if (tokens[close].value === ")") depth--
                    close++
                }
                if (depth) errorAt$(source, token.offset, "Unclosed register call")
                const args = splitArguments$(tokens.slice(operationIndex + 2, close - 1), source)
                const interval = op === "turnovers" || op === "balance_and_turnovers"
                const arity = op === "balance_and_turnovers" ? 5 : interval ? 4 : 2
                if (args.length > arity) errorAt$(source, token.offset, `Too many arguments for ${op}`)
                const timeSlots = interval ? [0, 1] : [0]
                const functionArgs: {name: string, typeName: string, typeSchema?: string, isList?: boolean}[] = []
                const used = new Map<string, string>()
                const addParameter = (name: string) => {
                    const existing = used.get(name)
                    if (existing) return existing
                    const declaration = declared.get(name)
                    if (!declaration) errorAt$(source, token.offset, `Unknown parameter ${name}`)
                    const argName = `a${functionArgs.length}`
                    functionArgs.push({name: argName, typeName: declaration.typeName, typeSchema: declaration.typeSchema, isList: declaration.isList})
                    used.set(name, argName)
                    return argName
                }
                const times = timeSlots.map(slot => {
                    const value = args[slot] ?? []
                    if (!value.length) return undefined
                    if (value.length !== 1 || value[0].kind !== "parameter")
                        errorAt$(source, value[0].offset, "Register boundary must be a named parameter")
                    const declaration = declared.get(value[0].value)
                    if (!declaration || declaration.isList || !["sys_timestamp", "sys_register_boundary", "sys_register_document_position"].includes(declaration.typeName))
                        errorAt$(source, value[0].offset, `Invalid boundary parameter ${value[0].value}`)
                    if (sourceType.kind === "md_independent_info_register" && declaration.typeName === "sys_register_document_position")
                        errorAt$(source, value[0].offset, "Independent register slices accept only time boundaries")
                    const sources = boundarySources.get(declaration.name) ?? []
                    if (!sources.includes(sourceType.id)) sources.push(sourceType.id)
                    boundarySources.set(declaration.name, sources)
                    return {argument: addParameter(value[0].value), typeName: declaration.typeName}
                })
                let periodicity: Periodicity$ = "none"
                if (interval && args[2]?.length) {
                    if (args[2].length !== 1 || args[2][0].kind !== "word") errorAt$(source,args[2][0].offset,"Periodicity must be a literal")
                    const value = periodName$(args[2][0].value)
                    if (!value) errorAt$(source,args[2][0].offset,"Unsupported periodicity " + args[2][0].value)
                    periodicity = value
                }
                let boundaries = false
                if (op === "balance_and_turnovers" && args[3]?.length) {
                    const method = args[3][0].value.toLowerCase().replaceAll("_","")
                    boundaries = ["recordsandperiodboundaries","movementsandperiodboundaries","движенияиграницыпериода"].includes(method)
                    if (args[3].length !== 1 || !boundaries && !["records","movements","движения"].includes(method))
                        errorAt$(source,args[3][0].offset,"Unsupported period addition method")
                }
                const auto = {...autoFields$(tokens,periodReferences,index), includeBucket: includeAutoBucket}
                const nonDimensions = new Set<string>()
                const conditionTokens = args[arity-1] ?? []
                const condition = compileCondition$(conditionTokens, source, sourceType, declared, addParameter, nonDimensions, byName)
                const filterOpenExpr = listFilterOpenExpr$(conditionTokens, declared, used)
                if (op.startsWith("slice_") && nonDimensions.size)
                    warnings.add(`${sourceType.name}.${op} filters ${[...nonDimensions].join(", ")} before choosing the record. This reads register history. Use an outer WHERE to filter the resulting slice.`)
                const resultId = op === "balance" ? `5${sourceType.id.slice(1)}`
                    : op === "turnovers" && sourceType.kind === "md_turnover_register" && !["auto","recorder"].includes(periodicity) ? `6${sourceType.id.slice(1)}` : sourceType.id
                const resultType = byId.get(resultId)
                if (!resultType) errorAt$(source, token.offset, `Result type ${resultId} is unpublished`)
                const sliceStorage = op.startsWith("slice_") && !nonDimensions.size
                    ? byId.get((op === "slice_first" ? "3" : "4") + sourceType.id.slice(1)) : undefined
                const functionName = op
                const generate = (shape?: string) => registerFunctionSql$(functionName,sourceType,resultType,op,periodicity,
                    condition,functionArgs,times[0]?.argument,interval ? times[0]?.argument : undefined,
                    interval ? times[1]?.argument : undefined,interval ? undefined : times[0]?.typeName,
                    interval ? times[0]?.typeName : undefined,times[1]?.typeName,shape,sliceStorage,boundaries,auto,filterOpenExpr)
                const discriminatorName = queryShapeName$(generate())
                const sql = generate(discriminatorName)
                const signature = `${qualified$(schema, functionName)}(${[
                    qualified$(schema, sourceType.name),
                    ...functionArgs.map(argument => qualified$(argument.typeSchema ?? schema, argument.typeName) + (argument.isList ? "[]" : "")),
                    qualified$(schema, discriminatorName),
                ].join(", ")})`
                functions.push({name: functionName, signature, sql, sourceTypeId: sourceType.id,
                    resultTypeId: resultId, discriminatorName})
                const callArgs = `${used.size ? ", " : ""}${[...used.keys()].map(name => {
                    const declaration = declared.get(name)!
                    return `(($2::jsonb ->> ${quoteLiteral$(name)})::${domainSql$(declaration)}${declaration.isList ? "[]" : ""})`
                }).join(", ")}`
                const primaryCall = `${quoteIdentifier$(functionName)}(NULL::${quoteIdentifier$(sourceType.name)}${callArgs}, TRUE::${quoteIdentifier$(discriminatorName)})`
                output.push(primaryCall)
                if (invocation === "report" && op === "balance_and_turnovers" && boundaries) {
                    hasBalanceBoundaries = true
                    const generateMov = (shape?: string) => registerFunctionSql$(functionName,sourceType,resultType,op,periodicity,
                        condition,functionArgs,times[0]?.argument,interval ? times[0]?.argument : undefined,
                        interval ? times[1]?.argument : undefined,interval ? undefined : times[0]?.typeName,
                        interval ? times[0]?.typeName : undefined,times[1]?.typeName,shape,sliceStorage,false,auto,filterOpenExpr)
                    const movDisc = queryShapeName$(generateMov())
                    const movSql = generateMov(movDisc)
                    const movSig = `${qualified$(schema, functionName)}(${[
                        qualified$(schema, sourceType.name),
                        ...functionArgs.map(argument => qualified$(argument.typeSchema ?? schema, argument.typeName) + (argument.isList ? "[]" : "")),
                        qualified$(schema, movDisc),
                    ].join(", ")})`
                    functions.push({name: functionName, signature: movSig, sql: movSql, sourceTypeId: sourceType.id,
                        resultTypeId: resultId, discriminatorName: movDisc})
                    movementOutput.push(`${quoteIdentifier$(functionName)}(NULL::${quoteIdentifier$(sourceType.name)}${callArgs}, TRUE::${quoteIdentifier$(movDisc)})`)
                } else {
                    movementOutput.push(primaryCall)
                }
                index = close - 1
                continue
            }
            if (tokens[index + 1]?.value === "." && /^(?:AccountingRegister|РегистрБухгалтерии)$/iu.test(token.value)) {
                const register = byName.get(tokens[index + 2]?.value ?? "")
                if (!register?.accounting || register.kind !== "md_accounting_register")
                    errorAt$(source, token.offset, `Unknown accounting register ${tokens[index + 2]?.value ?? ""}`)
                accountingJournal = true
                const fields = accountingRecordColumns$(register, false).map(f => quoteIdentifier$(f.column))
                let relation = qualified$(schema, register.name)
                if (!allowed && !register.accounting.unconditionalRead) {
                    // The journal shares the record projection and its access guard.
                    // The outer query cannot see any of the physical dimension slots.
                    const name = "records_with_ext_dimensions"
                    const shape = queryShapeName$("strict journal\n" + relation + "\n" + fields.join(","))
                    const fn = compileAccountingFunctionSql$(name, register, name, "", false,
                        "TRUE", "TRUE", "TRUE", "TRUE", [], undefined, undefined, undefined,
                        undefined, undefined, undefined, {calendars:[], recorder:false, line:false},
                        schema, shape, {...helpers, journal:true})
                    functions.push({name, ...fn, sourceTypeId:register.id, resultTypeId:register.id, discriminatorName:shape})
                    relation = `${quoteIdentifier$(name)}(NULL::${relation}, TRUE::${quoteIdentifier$(shape)})`
                }
                emitBoth(`(SELECT ${fields.join(", ")} FROM ${relation})`)
                index += 2
                continue
            }
            if (tokens[index + 1]?.value === "." && [
                "Catalog", "Справочник",
                "Document", "Документ",
                "ChartOfAccounts", "ПланСчетов",
                "ChartOfCharacteristicTypes", "ПланВидовХарактеристик",
                "AccumulationRegister", "РегистрНакопления",
                "TurnoverRegister", "РегистрОборотов",
                "InformationRegister", "РегистрСведений",
            ].includes(token.value)) {
                const expectedKinds: string[] = ["ChartOfAccounts", "ПланСчетов"].includes(token.value)
                    ? ["md_chart_of_accounts"]
                    : ["ChartOfCharacteristicTypes", "ПланВидовХарактеристик"].includes(token.value)
                        ? ["md_characteristic_type_plan"]
                        : ["Document", "Документ"].includes(token.value)
                            ? ["md_document"]
                            : ["AccumulationRegister", "РегистрНакопления"].includes(token.value)
                                ? ["md_accumulation_register"]
                                : ["TurnoverRegister", "РегистрОборотов"].includes(token.value)
                                    ? ["md_turnover_register"]
                                    : ["InformationRegister", "РегистрСведений"].includes(token.value)
                                        ? ["md_info_register", "md_independent_info_register"]
                                        : ["md_catalog"]
                const target = byName.get(tokens[index + 2]?.value ?? "")
                if (!target || !expectedKinds.includes(target.kind))
                    errorAt$(source, token.offset, `Unknown ${token.value} ${tokens[index + 2]?.value ?? ""}`)
                hasDirectSource = true
                emitBoth(quoteIdentifier$(target.name))
                index += 2
                continue
            }
            if (tokens[index + 1]?.value !== ".") {
                const directTarget = byName.get(token.value)
                if (directTarget && [
                    "md_catalog", "md_document", "md_chart_of_accounts", "md_characteristic_type_plan",
                    "md_accumulation_register", "md_turnover_register", "md_info_register", "md_independent_info_register",
                ].includes(directTarget.kind)) {
                    hasDirectSource = true
                    emitBoth(quoteIdentifier$(directTarget.name))
                    continue
                }
            }
        }
        if (token.kind === "word" && keyword$(token.value).toUpperCase() === "IN" &&
            tokens[index + 1]?.kind === "word" &&
            ["hierarchy", "иерархии"].includes(tokens[index + 1].value.toLowerCase()) &&
            tokens[index + 2]?.value === "(") {
            let depth = 1, end = index + 3
            while (end < tokens.length && depth) {
                if (tokens[end].value === "(") depth++
                if (tokens[end].value === ")") depth--
                end++
            }
            if (depth) errorAt$(source, token.offset, "Unclosed IN HIERARCHY clause")
            const inner = tokens.slice(index + 3, end - 1)
            if (inner.length !== 1 || inner[0].kind !== "parameter") {
                errorAt$(source, token.offset, "IN HIERARCHY requires a single named parameter")
            }
            const decl = declared.get(inner[0].value)
            if (!decl) errorAt$(source, inner[0].offset, `Unknown parameter ${inner[0].value}`)
            const coaId = decl.typeId.length >= 4 ? `1${decl.typeId.slice(-4)}` : ""
            if (!/^1[0-9a-f]{4}$/u.test(coaId) || byId.get(coaId)?.kind !== "md_chart_of_accounts") {
                errorAt$(source, token.offset, "IN HIERARCHY parameter must reference a Chart of Accounts")
            }
            const negated = output[output.length - 1]?.toUpperCase() === "NOT"
            if (negated) {
                output.pop()
                movementOutput.pop()
            }
            const paramExpr = `(($2::jsonb ->> ${quoteLiteral$(decl.name)})::${domainSql$(decl)}${decl.isList ? "[]" : ""})`
            const arrExpr = decl.isList ? `${paramExpr}::uuid[]` : `ARRAY[${paramExpr}::uuid]`
            emitBoth(`::uuid ${negated ? "NOT IN" : "IN"} (SELECT account_ref FROM a_accounting_account_tree(${quoteLiteral$(coaId)}, ${arrExpr}))`)
            index = end - 1
            continue
        }
        if (token.kind === "parameter") {
            const declaration = declared.get(token.value)
            if (!declaration) errorAt$(source, token.offset, `Unknown parameter ${token.value}`)
            emitBoth(`(($2::jsonb ->> ${quoteLiteral$(token.value)})::${domainSql$(declaration)}${declaration.isList ? "[]" : ""})`)
        } else if (token.kind === "word" && /^(?:undefined|неопределено)$/iu.test(token.value) &&
                   (/^(?:=|<>|!=)$/.test(previous) && accountingRecorder(index - 2) ||
                    /^(?:=|<>|!=)$/.test(tokens[index + 1]?.value) &&
                    accountingRecorder(index + (tokens[index + 3]?.value === "." ? 4 : 2)))) {
            emitBoth(accountingUndefinedRecorder$)
        } else if (token.value === ";") {
            errorAt$(source, token.offset, "Multiple statements are unsupported")
        } else {
            emitBoth(token.kind === "word" ? ((periodReferences.has(index) ? periodColumn$(token.value) : undefined) ?? keyword$(token.value)) : token.value)
        }
    }
    // UNF-SKD-02: SELECT ALLOWED / ВЫБРАТЬ РАЗРЕШЕННЫЕ is supported for accounting registers,
    // accumulation/turnover/info registers (both virtual tables and direct record tables),
    // catalogs, documents, and charts — PostgreSQL RLS under r1_runtime silently filters rows.
    if (!functions.length && !accountingJournal && !(allowed && hasDirectSource)) {
        throw new Error("Register query contains no virtual register calls")
    }
    return {
        query: output.join(" "),
        ...(hasBalanceBoundaries ? {movementQuery: movementOutput.join(" "), hasBalanceBoundaries: true} : {hasBalanceBoundaries: false}),
        functions,
        boundarySources,
        warnings: [...warnings],
    }
}

/** Declarative lists need stable field ordinals even when the selected interval changes at runtime. */
export function compileTurnoverSource$(schema: string, sourceType: RegisterQueryType$, operation: "turnovers" | "balance_and_turnovers",
                                      types: readonly RegisterQueryType$[], dynamicPeriod: boolean, publishedFields: readonly string[] = []) {
    const cols: {name: string,type: string}[] = []
    const add = (name: string, type: string) => cols.push({name,type})
    const field = (name: string) => sourceType.attributes.find(f => f.name === name)!
    const calendars = Object.keys(calendarNames$) as Calendar$[]
    add("period$",domainSql$(field("period$")))
    for (const f of sourceType.attributes.filter(f=>f.kind === "d")) add(f.name,domainSql$(f))
    for (const f of sourceType.attributes.filter(f=>f.kind === "r")) {
        if (sourceType.kind === "md_turnover_register") add(f.name,domainSql$(f))
        else for (const suffix of operation === "turnovers" ? ["receipt","expense","turnover"] :
            ["opening_balance","receipt","expense","turnover","closing_balance"])
            add(f.name.slice(0,-1) + "_" + suffix + "$",domainSql$(f))
    }
    const common = cols.map(f=>f.name).slice(1)
    if (dynamicPeriod) {
        add("recorder$",domainSql$(field("recorder$"))); add("rn$",domainSql$(field("rn$")))
        for (const cal of calendars) add(cal + "_period$",domainSql$(field("period$")))
    }
    // Dynamic list paths and row keys address columns by ordinal. Retain the
    // declared projection across publication and append newly available fields.
    const ordinals = new Map(publishedFields.map((name, index) => [name, index]))
    cols.sort((a, b) => (ordinals.get(a.name) ?? cols.length) - (ordinals.get(b.name) ?? cols.length))
    const parameters = ["begin","end"].map(name=>({name,typeName:"sys_register_boundary",typeId:"boundary",required:false}))
    const plans: Record<string,string> = {}
    const functions: RegisterQueryFunction$[] = []
    const make = (key: string, period: Periodicity$, special: string[]) => {
        const fields = [...(period === "auto" ? ["period$"] : []),...special,...common]
        const select = fields.map(name=>"v."+name).join(", ")
        const meta = compileRegisterQuery$(`SELECT ${select} FROM ${sourceType.name}.${operation}(&begin,&end,${period}) AS v`,schema,parameters,types,true)
        const visible = cols.map(f => (fields.includes(f.name) ? "r."+quoteIdentifier$(f.name) :
            "NULL::"+f.type)+" AS "+quoteIdentifier$(f.name))
        plans[key] = `SELECT ${visible.join(", ")} FROM (${meta.query}) r`
        functions.push(...meta.functions)
    }
    make("none","none",["period$"])
    if (dynamicPeriod) {
        make("recorder","recorder",["period$","recorder$"])
        make("auto","auto",[]); make("auto_recorder","auto",["recorder$"])
        make("auto_line","auto",["rn$","recorder$",...calendars.map(c=>c+"_period$")])
        const makeAuto = (name: string, grains: Calendar$[]) => {
            const levels = grains.map(cal => cal + "_period$")
            make("auto_" + name, "auto", levels)
            make("auto_" + name + "_recorder", "auto", [...levels, "recorder$"])
        }
        for (const [i, cal] of calendars.entries()) {
            make(cal, cal, ["period$"])
            if (cal === "week") {
                makeAuto(cal, [cal])
                for (let j = i + 1; j < calendars.length; j++)
                    makeAuto(cal + "_" + calendars[j], [cal, ...calendars.slice(j)])
            } else makeAuto(cal, calendars.slice(i))
        }
    }
    return {functions,query:plans.none,plans,boundarySources:new Map<string,string[]>(),warnings:[]}
}

export function compileRegisterBaseFunctions$(schema: string,
                                           types: readonly RegisterQueryType$[]): RegisterQueryFunction$[] {
    const byId = new Map(types.map(type => [type.id, type]))
    const functions: RegisterQueryFunction$[] = []
    for (const sourceType of types) {
        if (!/^1[0-9a-f]{4}$/u.test(sourceType.id)) continue
        if (sourceType.kind === "md_accounting_register" && sourceType.accounting) {
            const ops: AccountingOperation$[] = sourceType.accounting.correspondence
                ? ["balance", "turnovers", "balance_and_turnovers", "drcr_turnovers", "records_with_ext_dimensions"]
                : ["balance", "turnovers", "balance_and_turnovers", "records_with_ext_dimensions"]
            const helpers = {
                quoteIdentifier: quoteIdentifier$,
                quoteLiteral: quoteLiteral$,
                qualified: qualified$,
                domainSql: domainSql$,
                queryShapeName: queryShapeName$,
                calendarBucket: (name: string, period: string, begin: string) => calendarBucket$(name as Calendar$, period, begin, true),
            }
            for (const op of ops) {
                const fn = compileAccountingFunctionSql$(
                    op, sourceType, op, "none", op === "balance_and_turnovers",
                    "TRUE", "TRUE", "TRUE", "TRUE", [],
                    undefined, undefined, undefined, undefined, undefined, undefined,
                    {calendars: [], recorder: false, line: false},
                    schema, undefined, helpers,
                )
                functions.push({name: op, signature: fn.signature, sql: fn.sql, sourceTypeId: sourceType.id, resultTypeId: sourceType.id})
            }
            continue
        }
        const operations: ("balance" | "turnovers" | "balance_and_turnovers" | "slice_last" | "slice_first")[] =
            sourceType.kind === "md_accumulation_register" ? ["balance", "turnovers", "balance_and_turnovers"] :
                sourceType.kind === "md_turnover_register" ? ["turnovers"] :
                    supportsSlices$(sourceType)
                        ? ["slice_last", "slice_first"] : []
        for (const operation of operations) {
            const resultId = operation === "balance" ? `5${sourceType.id.slice(1)}` :
                operation === "turnovers" && sourceType.kind === "md_turnover_register" ? `6${sourceType.id.slice(1)}` : sourceType.id
            const resultType = byId.get(resultId)
            if (!resultType) throw new Error(`Register result type ${resultId} is unpublished`)
            const signature = `${qualified$(schema, operation)}(${qualified$(schema, sourceType.name)})`
            const sql = registerFunctionSql$(operation, sourceType, resultType, operation,
                "none", "TRUE", [], undefined, undefined, undefined, undefined, undefined, undefined, undefined,
                operation.startsWith("slice_") ? byId.get((operation === "slice_first" ? "3" : "4") + sourceType.id.slice(1)) : undefined)
            functions.push({name: operation, signature, sql, sourceTypeId: sourceType.id, resultTypeId: resultId})
        }
    }
    return functions
}
