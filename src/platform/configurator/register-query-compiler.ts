/** Publication-only compiler for the bounded register-query language. */
export type RegisterQueryType$ = Readonly<{
    id: string
    name: string
    kind: string
    periodicity?: string
    attributes: readonly Readonly<{name: string, kind: string, typeId: string, typeName: string}>[]
}>

export type RegisterQueryParameter$ = Readonly<{
    name: string
    typeId: string
    typeName: string
    required: boolean
}>

export type RegisterQueryFunction$ = Readonly<{
    name: string, signature: string, sql: string, sourceTypeId: string, resultTypeId: string,
    discriminatorName?: string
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
        "выбрать": "SELECT", "из": "FROM", "как": "AS", "левое": "LEFT", "внутреннее": "INNER",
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

function operation$(word: string): "balance" | "turnovers" | "slice_last" | "slice_first" | undefined {
    switch (word.toLowerCase()) {
        case "balance": case "остатки": return "balance"
        case "turnovers": case "обороты": return "turnovers"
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
    if (typeName === "sys_timestamp") return {
        period: argument, recorder: "NULL", inclusive: defaultInclusive ? "TRUE" : "FALSE",
    }
    const period = `(${argument}).${quoteIdentifier$("period$")}`
    const recorder = `NULLIF(((${argument}).${quoteIdentifier$("recorder$")})::uuid, '00000000-0000-0000-0000-000000000000'::uuid)::${recorderType}`
    if (typeName === "sys_register_document_position") return {
        period, recorder, inclusive: defaultInclusive ? "TRUE" : "FALSE",
    }
    if (typeName === "sys_register_boundary") return {
        period, recorder,
        inclusive: `COALESCE((${argument}).${quoteIdentifier$("inclusive$")}, FALSE)`,
    }
    throw new Error(`Unsupported register boundary parameter type ${typeName}`)
}

function boundaryPredicate$(period: string, recorder: string, inclusive: string,
                            direction: "upper" | "lower"): string {
    const strict = direction === "upper" ? "<" : ">"
    const including = direction === "upper" ? "<=" : ">="
    const sourcePeriod = `source.${quoteIdentifier$("period$")}`
    const sourceRecorder = `source.${quoteIdentifier$("recorder$")}`
    return `(${period} IS NULL OR (CASE WHEN ${recorder} IS NULL THEN ` +
        `(CASE WHEN ${inclusive} THEN ${sourcePeriod} ${including} ${period} ELSE ${sourcePeriod} ${strict} ${period} END) ` +
        `ELSE (CASE WHEN ${inclusive} THEN (${sourcePeriod}, ${sourceRecorder}) ${including} (${period}, ${recorder}) ` +
        `ELSE (${sourcePeriod}, ${sourceRecorder}) ${strict} (${period}, ${recorder}) END) END))`
}

function compileCondition$(tokens: readonly Token$[], source: string, sourceType: RegisterQueryType$,
                           declared: ReadonlyMap<string, RegisterQueryParameter$>,
                           addParameter: (name: string) => string, nonDimensions: Set<string>): string {
    if (!tokens.length) return "TRUE"
    const parts: string[] = []
    let lastField: RegisterQueryType$["attributes"][number] | undefined
    for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index]
        const upper = keyword$(token.value).toUpperCase()
        if (token.kind === "parameter") {
            const parameter = declared.get(token.value)
            if (!parameter) errorAt$(source, token.offset, `Condition parameter ${token.value} is undeclared`)
            if (!lastField || lastField.typeId !== parameter.typeId)
                errorAt$(source, token.offset, `Condition parameter ${token.value} does not match a register field type`)
            // Keep the checked input independent of protected rows, so PostgreSQL can use it as an index key under RLS.
            parts.push(`(SELECT ${addParameter(token.value)})`)
        } else if (token.kind === "word" && ["AND", "OR", "NOT", "IN", "IS", "NULL", "TRUE", "FALSE"].includes(upper)) {
            parts.push(upper)
            if (upper === "AND" || upper === "OR") lastField = undefined
        } else if (token.kind === "word" && upper === "UUID" && tokens[index + 1]?.kind === "string") {
            parts.push(upper)
        } else if (token.kind === "word") {
            const fieldName = token.value.endsWith("$") ? token.value : `${token.value}$`
            const field = sourceType.attributes.find(candidate => candidate.name.toLowerCase() === fieldName.toLowerCase())
            if (!field || !(sourceType.kind === "md_info_register" || sourceType.kind === "md_independent_info_register"
                ? ["d", "i", "a"].includes(field.kind) || sourceType.kind === "md_independent_info_register" && field.name === "period$"
                : field.kind === "d")) {
                errorAt$(source, token.offset, `Condition field ${token.value} is unavailable in ${sourceType.name}`)
            }
            if (field.kind !== "d") nonDimensions.add(field.name)
            lastField = field
            parts.push(`source.${quoteIdentifier$(field.name)}`)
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

function registerFunctionSql$(functionName: string, sourceType: RegisterQueryType$,
                              resultType: RegisterQueryType$, operation: ReturnType<typeof operation$>,
                              periodicity: "none" | "day" | "month", condition: string,
                              arguments_: readonly {name: string, typeName: string}[],
                              atArg: string | undefined, beginArg: string | undefined, endArg: string | undefined,
                              atType: string | undefined, beginType: string | undefined, endType: string | undefined,
                              discriminatorName?: string, sliceStorage?: RegisterQueryType$): string {
    const source = quoteIdentifier$(sourceType.name)
    const result = quoteIdentifier$(resultType.name)
    const recorderField = sourceType.attributes.find(field => field.name === "recorder$")
    const independent = sourceType.kind === "md_independent_info_register"
    if (!independent && !recorderField) throw new Error(`Register ${sourceType.name} has no typed recorder`)
    const recorderType = recorderField ? quoteIdentifier$(recorderField.typeName) : "uuid"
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
    if (operation === "slice_last" || operation === "slice_first") {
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
                    ? `TRUE::${quoteIdentifier$(field.typeName)} AS ${quoteIdentifier$(field.name)}`
                    : `source.${quoteIdentifier$(field.name)}`
            ).join(", ")
            const unbounded = atArg ? "(" + atArg + " IS NOT DISTINCT FROM NULL) AND " : ""
            body = "WITH slice_source AS MATERIALIZED (SELECT " + unbounded + "a_register_balance_totals_eligible(" +
                quoteLiteral$(source) + "::regclass," + quoteLiteral$(stored) + "::regclass) AS use_totals) " +
                "SELECT /*slice_columns*/ " + sliceColumns + " /*end_slice_columns*/ FROM " + stored + " AS source WHERE " + gate +
                " AND (" + condition + ") UNION ALL SELECT movement.* FROM (" + body + ") AS movement WHERE NOT " + gate
        }
    } else {
        const dimensions = resultType.attributes.filter(field => field.kind === "d")
            .map(field => `source.${quoteIdentifier$(field.name)}`)
        const begin = boundaryParts$(beginArg, beginType, true, recorderType)
        const end = boundaryParts$(endArg, endType, true, recorderType)
        const calendarBucket = `date_trunc(${quoteLiteral$(periodicity)}, source.${quoteIdentifier$("period$")})`
        const bucket = periodicity === "none"
            ? `COALESCE(${begin.period}, ${end.period}, timestamp '0001-01-01')`
            : periodicity === "day"
                ? `CASE WHEN ${begin.period} IS NOT NULL AND ${calendarBucket} < ${begin.period} ` +
                    `THEN ${begin.period} ELSE ${calendarBucket} END`
                : calendarBucket
        const periodValue = operation === "balance"
            ? `COALESCE(${boundaryParts$(atArg, atType, false, recorderType).period}, timestamp '3999-11-01')`
            : bucket
        const values = resultType.attributes.map(field => {
            let value: string | undefined
            if (field.name === "period$") value = `${periodValue}::${quoteIdentifier$(field.typeName)}`
            else if (field.kind === "d") value = `source.${quoteIdentifier$(field.name)}`
            if (field.kind === "r") {
                const quantity = `source.${quoteIdentifier$(field.name)}`
                const aggregate = operation === "balance"
                    ? `sum(CASE WHEN source.${quoteIdentifier$("is_debit$")} THEN ${quantity} ELSE -${quantity} END)`
                    : `sum(${quantity})`
                value = `${aggregate}::${quoteIdentifier$(field.typeName)}`
            }
            if (!value) throw new Error(`Unsupported result field ${resultType.name}.${field.name}`)
            return `${quoteLiteral$(field.name)}, ${value}`
        })
        const resources = resultType.attributes.filter(field => field.kind === "r")
        const nonzero = resources.map(field => operation === "balance"
            ? `sum(CASE WHEN source.${quoteIdentifier$("is_debit$")} THEN source.${quoteIdentifier$(field.name)} ELSE -source.${quoteIdentifier$(field.name)} END) <> 0`
            : `sum(source.${quoteIdentifier$(field.name)}) <> 0`)
        const groups = operation === "turnovers" && periodicity !== "none" ? [bucket, ...dimensions] : dimensions
        body = `SELECT (jsonb_populate_record(NULL::${result}, jsonb_build_object(${values.join(", ")}))).* FROM ${source} AS source ` +
            `WHERE ${predicates.join(" AND ")}` +
            (groups.length ? ` GROUP BY ${groups.join(", ")}` : "") +
            (nonzero.length ? ` HAVING ${nonzero.join(" OR ")}` : "")
        if (operation === "balance") {
            const at = boundaryParts$(atArg, atType, false, recorderType).period
            const eligible = `a_register_balance_totals_eligible(${quoteLiteral$(source)}::regclass, ${quoteLiteral$(result)}::regclass)`
            const useTotals = atArg ? `(${at}) IS NULL AND ${eligible}` : eligible
            // Decide once for this register call. Both data branches keep the caller's RLS.
            const gate = "(SELECT use_totals FROM balance_source)"
            body = `WITH balance_source AS MATERIALIZED (SELECT ${useTotals} AS use_totals) ` +
                `SELECT source.* FROM ${result} AS source WHERE ${gate} ` +
                `AND source."period$" = timestamp '3999-11-01' AND (${condition}) UNION ALL ` +
                `SELECT movement_balance.* FROM (${body}) AS movement_balance WHERE NOT ${gate}`
        }
    }
    const signature = [`register_type ${source}`, ...arguments_.map(argument =>
        `${quoteIdentifier$(argument.name)} ${quoteIdentifier$(argument.typeName)}`),
        ...(discriminatorName ? [`shape ${quoteIdentifier$(discriminatorName)}`] : [])].join(", ")
    return `CREATE OR REPLACE FUNCTION ${quoteIdentifier$(functionName)}(${signature}) RETURNS SETOF ${result} ` +
        `LANGUAGE sql STABLE SECURITY INVOKER BEGIN ATOMIC ${body}; END`
}

export function compileRegisterQuery$(source: string, schema: string,
                                     declaredParameters: readonly RegisterQueryParameter$[],
                                     types: readonly RegisterQueryType$[]): {query: string, functions: RegisterQueryFunction$[], boundarySources: Map<string, string[]>, warnings: string[]} {
    const tokens = tokenize$(source)
    if (keyword$(tokens[0]?.value ?? "").toUpperCase() !== "SELECT")
        errorAt$(source, tokens[0]?.offset ?? 0, "Register query must start with SELECT")
    const declared = new Map(declaredParameters.map(parameter => [parameter.name, parameter]))
    const byName = new Map(types.map(type => [type.name, type]))
    const byId = new Map(types.map(type => [type.id, type]))
    const functions: RegisterQueryFunction$[] = []
    const boundarySources = new Map<string, string[]>()
    const output: string[] = []
    const warnings = new Set<string>()
    for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index]
        const previous = keyword$(tokens[index - 1]?.value ?? "").toUpperCase()
        if ((previous === "FROM" || previous === "JOIN") && token.kind === "word") {
            const family = tokens[index + 1]?.value === "." && tokens[index + 3]?.value === "." ? token.value : undefined
            const nameIndex = family ? index + 2 : index
            const operationIndex = nameIndex + 2
            const op = tokens[nameIndex + 1]?.value === "." ? operation$(tokens[operationIndex]?.value ?? "") : undefined
            if (op && tokens[operationIndex + 1]?.value === "(") {
                const sourceType = byName.get(tokens[nameIndex].value)
                if (!sourceType || !/^1[0-9a-f]{4}$/u.test(sourceType.id))
                    errorAt$(source, token.offset, `Unknown register ${tokens[nameIndex].value}`)
                if (family && !(["накопления", "сведений", "accumulationregister", "informationregister"]
                    .some(part => family.toLowerCase().endsWith(part))))
                    errorAt$(source, token.offset, `Unsupported register family ${family}`)
                if (family && ((op.startsWith("slice_") && !/сведений|informationregister/iu.test(family)) ||
                    (!op.startsWith("slice_") && !/накопления|accumulationregister/iu.test(family))))
                    errorAt$(source, token.offset, `Register family does not support ${tokens[operationIndex].value}`)
                if (op === "balance" && sourceType.kind !== "md_accumulation_register" ||
                    op === "turnovers" && sourceType.kind !== "md_turnover_register" ||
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
                const arity = op === "turnovers" ? 4 : 2
                if (args.length > arity) errorAt$(source, token.offset, `Too many arguments for ${op}`)
                const timeSlots = op === "turnovers" ? [0, 1] : [0]
                const functionArgs: {name: string, typeName: string}[] = []
                const used = new Map<string, string>()
                const addParameter = (name: string) => {
                    const existing = used.get(name)
                    if (existing) return existing
                    const declaration = declared.get(name)
                    if (!declaration) errorAt$(source, token.offset, `Unknown parameter ${name}`)
                    const argName = `a${functionArgs.length}`
                    functionArgs.push({name: argName, typeName: declaration.typeName})
                    used.set(name, argName)
                    return argName
                }
                const times = timeSlots.map(slot => {
                    const value = args[slot] ?? []
                    if (!value.length) return undefined
                    if (value.length !== 1 || value[0].kind !== "parameter")
                        errorAt$(source, value[0].offset, "Register boundary must be a named parameter")
                    const declaration = declared.get(value[0].value)
                    if (!declaration || !["sys_timestamp", "sys_register_boundary", "sys_register_document_position"].includes(declaration.typeName))
                        errorAt$(source, value[0].offset, `Invalid boundary parameter ${value[0].value}`)
                    if (sourceType.kind === "md_independent_info_register" && declaration.typeName === "sys_register_document_position")
                        errorAt$(source, value[0].offset, "Independent register slices accept only time boundaries")
                    const sources = boundarySources.get(declaration.name) ?? []
                    if (!sources.includes(sourceType.id)) sources.push(sourceType.id)
                    boundarySources.set(declaration.name, sources)
                    return {argument: addParameter(value[0].value), typeName: declaration.typeName}
                })
                let periodicity: "none" | "day" | "month" = "none"
                if (op === "turnovers" && args[2]?.length) {
                    if (args[2].length !== 1 || args[2][0].kind !== "word")
                        errorAt$(source, args[2][0].offset, "Periodicity must be a literal")
                    const value = keyword$(args[2][0].value).toLowerCase()
                    if (value !== "period" && value !== "none" && value !== "day" && value !== "month")
                        errorAt$(source, args[2][0].offset, `Unsupported periodicity ${value}`)
                    periodicity = value === "period" ? "none" : value
                }
                const nonDimensions = new Set<string>()
                const condition = compileCondition$(args[op === "turnovers" ? 3 : 1] ?? [], source,
                    sourceType, declared, addParameter, nonDimensions)
                if (op.startsWith("slice_") && nonDimensions.size)
                    warnings.add(`${sourceType.name}.${op} filters ${[...nonDimensions].join(", ")} before choosing the record. This reads register history. Use an outer WHERE to filter the resulting slice.`)
                const resultId = op === "balance" ? `5${sourceType.id.slice(1)}`
                    : op === "turnovers" ? `6${sourceType.id.slice(1)}` : sourceType.id
                const resultType = byId.get(resultId)
                if (!resultType) errorAt$(source, token.offset, `Result type ${resultId} is unpublished`)
                const sliceStorage = op.startsWith("slice_") && !nonDimensions.size
                    ? byId.get((op === "slice_first" ? "3" : "4") + sourceType.id.slice(1)) : undefined
                const functionName = op
                const shapeSql = registerFunctionSql$(functionName, sourceType, resultType, op, periodicity,
                    condition, functionArgs, times[0]?.argument, op === "turnovers" ? times[0]?.argument : undefined,
                    op === "turnovers" ? times[1]?.argument : undefined,
                    op === "turnovers" ? undefined : times[0]?.typeName,
                    op === "turnovers" ? times[0]?.typeName : undefined,
                    op === "turnovers" ? times[1]?.typeName : undefined, undefined, sliceStorage)
                const discriminatorName = queryShapeName$(shapeSql)
                const sql = registerFunctionSql$(functionName, sourceType, resultType, op, periodicity,
                    condition, functionArgs, times[0]?.argument, op === "turnovers" ? times[0]?.argument : undefined,
                    op === "turnovers" ? times[1]?.argument : undefined,
                    op === "turnovers" ? undefined : times[0]?.typeName,
                    op === "turnovers" ? times[0]?.typeName : undefined,
                    op === "turnovers" ? times[1]?.typeName : undefined, discriminatorName, sliceStorage)
                const signature = `${qualified$(schema, functionName)}(${[
                    qualified$(schema, sourceType.name),
                    ...functionArgs.map(argument => qualified$(schema, argument.typeName)),
                    qualified$(schema, discriminatorName),
                ].join(", ")})`
                functions.push({name: functionName, signature, sql, sourceTypeId: sourceType.id,
                    resultTypeId: resultId, discriminatorName})
                output.push(`${quoteIdentifier$(functionName)}(NULL::${quoteIdentifier$(sourceType.name)}${used.size ? ", " : ""}${[...used.keys()].map(name => {
                    const declaration = declared.get(name)!
                    return `(($2::jsonb ->> ${quoteLiteral$(name)})::${quoteIdentifier$(declaration.typeName)})`
                }).join(", ")}, TRUE::${quoteIdentifier$(discriminatorName)})`)
                index = close - 1
                continue
            }
            if (tokens[index + 1]?.value === "." && ["Catalog", "Справочник"].includes(token.value)) {
                const catalog = byName.get(tokens[index + 2]?.value ?? "")
                if (!catalog || catalog.kind !== "md_catalog")
                    errorAt$(source, token.offset, `Unknown catalog ${tokens[index + 2]?.value ?? ""}`)
                output.push(quoteIdentifier$(catalog.name))
                index += 2
                continue
            }
        }
        if (token.kind === "parameter") {
            const declaration = declared.get(token.value)
            if (!declaration) errorAt$(source, token.offset, `Unknown parameter ${token.value}`)
            output.push(`(($2::jsonb ->> ${quoteLiteral$(token.value)})::${quoteIdentifier$(declaration.typeName)})`)
        } else if (token.value === ";") {
            errorAt$(source, token.offset, "Multiple statements are unsupported")
        } else {
            output.push(token.kind === "word" ? keyword$(token.value) : token.value)
        }
    }
    if (!functions.length) throw new Error("Register query contains no virtual register calls")
    return {query: output.join(" "), functions, boundarySources, warnings: [...warnings]}
}

export function compileRegisterBaseFunctions$(schema: string,
                                           types: readonly RegisterQueryType$[]): RegisterQueryFunction$[] {
    const byId = new Map(types.map(type => [type.id, type]))
    const functions: RegisterQueryFunction$[] = []
    for (const sourceType of types) {
        if (!/^1[0-9a-f]{4}$/u.test(sourceType.id)) continue
        const operations: ("balance" | "turnovers" | "slice_last" | "slice_first")[] =
            sourceType.kind === "md_accumulation_register" ? ["balance"] :
                sourceType.kind === "md_turnover_register" ? ["turnovers"] :
                    supportsSlices$(sourceType)
                        ? ["slice_last", "slice_first"] : []
        for (const operation of operations) {
            const resultId = operation === "balance" ? `5${sourceType.id.slice(1)}` :
                operation === "turnovers" ? `6${sourceType.id.slice(1)}` : sourceType.id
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
