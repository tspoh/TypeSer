import {MAX_SAFE_NUMBER_DIGITS$, formatNumber$, parseNumberFormat$, formatTemporal$, isTemporalFormatAuto$, temporalKind$} from "src/platform/core/format"
import {numberRuntimeQualifiers$} from "src/platform/metadata/impl-metadata"
import {
    md_boolean,
    md_document,
    md_enum,
    md_memory_object,
    md_number,
    md_persistent,
    md_root,
    md_string,
    md_temporal,
    md_union,
    sys_enum,
    sys_number_mode,
    type attr_field,
    type Md_boolean,
    type Md_memory_object,
    type Md_number,
    type Md_persistent,
    type Md_root,
    type Md_string,
    type Md_temporal,
    type Md_union,
} from "src/platform/metadata/metadata"
import {implicitPresentationPartSettings$, objectPresentation$} from "src/platform/metadata/metadata-representations"
import {isRef$, refTarget$} from "src/platform/runtime/impl-ref"

export type TypeWidthRole$ = "grid_column" | "field_input" | "embedded_content"
export type TypeWidthOrigin$ = "provided_report" | "source_only" | "measured_layout" | "platform_adaptation" | "platform_contract"

export type TypeWidthContext$ = {
    readonly role$: TypeWidthRole$
    readonly boolean_mode$?: "check" | "text"
    readonly reference_projection$?: attr_field
}

export type NominalUnionWidthInput$ = {
    /** Explicit width-trace identity; this is deliberately outside the metadata class-code namespace. */
    readonly trace_id$: number
    readonly trace_name$: string
    readonly member_types$: readonly Md_root[]
}

export type TypeWidthCandidate$ = {
    readonly kind$: "positive" | "negative" | "zero" | "false" | "true" | "temporal"
    readonly source_value$: number | boolean | string
    readonly display_text$: string
    readonly edit_text$: string
}

export type TypeWidthTemplatePartTrace$ = {
    readonly attribute_id$: number
    readonly attribute_name$: string
    readonly type_id$: number
    readonly field_budget$: number | null
    readonly prefix$: string
    readonly suffix$: string
    readonly literal_budget$: number
    readonly optional$: boolean
    readonly candidates$: readonly TypeWidthCandidate$[]
}

export type TypeWidthTrace$ = {
    readonly type_id$: number
    readonly type_name$: string
    readonly family$: "string" | "number" | "temporal" | "boolean" | "enum" | "reference" | "union" | "embedded" | "unsupported"
    readonly role$: TypeWidthRole$
    readonly rule_id$: string
    readonly origin$: TypeWidthOrigin$
    readonly logical_width$: number | null
    readonly raw_logical_width$: number | null
    readonly content_budget$: number | null
    readonly automatic_cap$: number | null
    readonly stretch$: "horizontal" | "none"
    readonly mode$: "text" | "check"
    readonly display_format$: unknown
    readonly edit_format$: unknown
    readonly candidates$: readonly TypeWidthCandidate$[]
    readonly member_type_ids$: readonly number[]
    readonly ordered_attribute_ids$: readonly number[]
    readonly template_parts$: readonly TypeWidthTemplatePartTrace$[]
    readonly fallback_reason$: string | null
}

function unicodeLength$(text$: string): number {
    return Array.from(text$).length
}

function isType$(type$: Md_root, base$: Md_root): boolean {
    return type$ === base$ || type$.prototype instanceof base$
}

function traceFormat$(value$: unknown): unknown {
    if (value$ == null || typeof value$ === "string" || typeof value$ === "number" || typeof value$ === "boolean") return value$ ?? null
    const serializable$ = value$ as {toJSON?: () => unknown}
    return typeof serializable$.toJSON === "function" ? serializable$.toJSON() : String(value$)
}

function traceBase$(
    type$: Md_root,
    context$: TypeWidthContext$,
    family$: TypeWidthTrace$["family$"],
    ruleId$: string,
    origin$: TypeWidthOrigin$,
): Omit<TypeWidthTrace$, "logical_width$" | "raw_logical_width$" | "content_budget$" | "automatic_cap$" | "stretch$" | "mode$" | "display_format$" | "edit_format$" | "candidates$" | "member_type_ids$" | "ordered_attribute_ids$" | "template_parts$" | "fallback_reason$"> {
    return {type_id$: type$.code$, type_name$: type$.name$, family$, role$: context$.role$, rule_id$: ruleId$, origin$}
}

function stringWidth$(type$: Md_string, context$: TypeWidthContext$): TypeWidthTrace$ {
    const length$ = type$.length$
    if (!Number.isInteger(length$) || length$ < 0) throw new Error(`${type$.name$}: invalid string length ${length$}`)
    const unlimited$ = length$ === 0
    const embedded$ = context$.role$ === "embedded_content"
    const column$ = context$.role$ === "grid_column"
    const raw$ = unlimited$ ? 15 : Math.max(1, length$)
    const logical$ = embedded$ && unlimited$ ? 40 : column$ ? Math.min(40, raw$) : raw$
    return {
        ...traceBase$(type$, context$, "string", embedded$ ? "R1-EMBEDDED-STRING-BUDGET" : "REF-S01", embedded$ ? "platform_contract" : "provided_report"),
        logical_width$: logical$,
        raw_logical_width$: raw$,
        content_budget$: unlimited$ ? null : length$,
        automatic_cap$: column$ || embedded$ ? 40 : null,
        stretch$: "none",
        mode$: "text",
        display_format$: null,
        edit_format$: null,
        candidates$: [],
        member_type_ids$: [],
        ordered_attribute_ids$: [],
        template_parts$: [],
        fallback_reason$: embedded$ && unlimited$ ? "unlimited_string" : null,
    }
}

function numberCandidates$(type$: Md_number): readonly TypeWidthCandidate$[] {
    const qualifiers$ = numberRuntimeQualifiers$(type$)
    const precision$ = qualifiers$.precision$
    const editFormat$ = parseNumberFormat$(type$.edit_format$)
    const minimum$ = qualifiers$.min_value$
    const maximum$ = qualifiers$.max_value$
    const unsigned$ = type$.mode$ === sys_number_mode.unsigned$ || minimum$ >= 0
    const values$: {kind$: TypeWidthCandidate$["kind$"], value$: number}[] = []
    if (!unsigned$ && minimum$ < 0) values$.push({kind$: "negative", value$: minimum$})
    if (maximum$ > 0) values$.push({kind$: "positive", value$: maximum$})
    if (minimum$ <= 0 && maximum$ >= 0) values$.push({kind$: "zero", value$: 0})
    return values$.map(({kind$, value$}) => ({
        kind$,
        source_value$: value$,
        display_text$: type$.format_value_$(value$),
        edit_text$: formatNumber$(value$, precision$, editFormat$),
    }))
}

/**
 * Auto width for numeric precision, scale and sign in the en-US display format.
 *
 * Experimentally exact for every (p, s) pair with 1 <= p <= 28, 0 <= s <= p,
 * both signed and nonnegative modes, and both grid/input roles: 1,736 observations.
 * The rule is inferred from server responses; it was not recovered from client code.
 */
export function numberQualifierLogicalWidth$(digitCount$: number, precision$: number, unsigned$: boolean): number {
    if (!Number.isInteger(digitCount$) || digitCount$ < 1 || digitCount$ > MAX_SAFE_NUMBER_DIGITS$) throw new Error(`Invalid number digit count ${digitCount$}`)
    if (!Number.isInteger(precision$) || precision$ < 0 || precision$ > digitCount$) throw new Error(`Invalid number precision ${precision$}/${digitCount$}`)
    const integerDigits$ = Math.max(1, digitCount$ - precision$)
    const groupingSeparators$ = Math.floor((integerDigits$ - 1) / 3)
    const characterBudget$ = digitCount$
        + groupingSeparators$
        + (precision$ > 0 ? 1 : 0)
        + (unsigned$ ? 0 : 1)
        + (precision$ === digitCount$ ? 1 : 0)
        + 1
    return Math.max(1, Math.floor((2 * characterBudget$ + 1) / 3))
}

function numberWidth$(type$: Md_number, context$: TypeWidthContext$): TypeWidthTrace$ {
    const qualifiers$ = numberRuntimeQualifiers$(type$)
    const candidates$ = numberCandidates$(type$)
    const embedded$ = context$.role$ === "embedded_content"
    const check$ = type$.mode$ === sys_number_mode.checkbox$
    const displayBudget$ = candidates$.reduce((max$, candidate$) => Math.max(max$, unicodeLength$(candidate$.display_text$)), 0)
    const unsigned$ = type$.mode$ === sys_number_mode.unsigned$ || qualifiers$.min_value$ >= 0
    const qualifierWidth$ = numberQualifierLogicalWidth$(qualifiers$.digit_count$, qualifiers$.precision$, unsigned$)
    const raw$ = embedded$ ? displayBudget$ : qualifierWidth$
    return {
        ...traceBase$(type$, context$, "number", embedded$ ? "R1-EMBEDDED-NUMBER-BUDGET" : "NUMERIC-AUTO", embedded$ ? "platform_contract" : "measured_layout"),
        logical_width$: check$ && !embedded$ ? null : Math.max(1, raw$),
        raw_logical_width$: check$ && !embedded$ ? null : Math.max(1, raw$),
        content_budget$: displayBudget$,
        automatic_cap$: null,
        stretch$: "none",
        mode$: check$ && context$.boolean_mode$ !== "text" ? "check" : "text",
        display_format$: type$.format$ || "",
        edit_format$: type$.edit_format$ || "",
        candidates$,
        member_type_ids$: [],
        ordered_attribute_ids$: [],
        template_parts$: [],
        fallback_reason$: null,
    }
}

function temporalValues$(type$: Md_temporal): readonly Date[] {
    const kind$ = temporalKind$(type$)
    const kinds$ = kind$?.metadata_$.values_$
    if (kind$ !== undefined && kind$ === kinds$?.time$) return [new Date(Date.UTC(1, 0, 1, 0, 0, 0)), new Date(Date.UTC(1, 0, 1, 23, 59, 59))]
    if (kind$ !== undefined && kind$ === kinds$?.year$) return [new Date(Date.UTC(1, 0, 1)), new Date(Date.UTC(9999, 0, 1))]
    if (kind$ !== undefined && kind$ === kinds$?.month$) return Array.from({length: 12}, (_, month$) => new Date(Date.UTC(2006, month$, 1)))
    if (kind$ !== undefined && kind$ === kinds$?.quarter$) return [0, 3, 6, 9].map(month$ => new Date(Date.UTC(2006, month$, 1)))
    return [
        new Date(Date.UTC(2006, 0, 1, 0, 0, 0, 0)),
        new Date(Date.UTC(2006, 8, 23, 17, 48, 59, 123)),
        new Date(Date.UTC(9999, 11, 31, 23, 59, 59, 999)),
    ]
}

function temporalCandidates$(type$: Md_temporal): readonly TypeWidthCandidate$[] {
    return temporalValues$(type$).map(value$ => ({
        kind$: "temporal" as const,
        source_value$: value$.toISOString(),
        display_text$: type$.format_value_$(value$),
        edit_text$: formatTemporal$(value$, type$, true),
    }))
}

function temporalBaseWidth$(type$: Md_temporal): number {
    const kind$ = temporalKind$(type$)
    const kinds$ = kind$?.metadata_$.values_$
    return kind$ !== undefined && kind$ === kinds$?.date$ ? 9 : kind$ !== undefined && kind$ === kinds$?.time$ ? 8 : kind$ !== undefined && kind$ === kinds$?.year$ ? 4 : kind$ !== undefined && kind$ === kinds$?.month$ ? 7 : kind$ !== undefined && kind$ === kinds$?.quarter$ ? 7 : 15
}

function temporalWidth$(type$: Md_temporal, context$: TypeWidthContext$): TypeWidthTrace$ {
    const candidates$ = temporalCandidates$(type$)
    const displayBudget$ = candidates$.reduce((max$, candidate$) => Math.max(max$, unicodeLength$(candidate$.display_text$)), 0)
    const editBudget$ = candidates$.reduce((max$, candidate$) => Math.max(max$, unicodeLength$(candidate$.edit_text$)), 0)
    const embedded$ = context$.role$ === "embedded_content"
    const explicitDisplay$ = !isTemporalFormatAuto$(type$.format$)
    const explicitEdit$ = context$.role$ === "field_input" && !isTemporalFormatAuto$(type$.edit_format$)
    const grid$ = context$.role$ === "grid_column"
    const raw$ = embedded$ ? displayBudget$ : Math.max(temporalBaseWidth$(type$), grid$ || explicitDisplay$ ? displayBudget$ : 0, explicitEdit$ ? editBudget$ : 0)
    return {
        ...traceBase$(type$, context$, "temporal", embedded$ ? "R1-EMBEDDED-TEMPORAL-BUDGET" : grid$ ? "R1-GRID-TEMPORAL-DISPLAY-BUDGET" : "REF-TEMPORAL-DEFAULT", embedded$ ? "platform_contract" : grid$ || explicitDisplay$ || explicitEdit$ ? "platform_adaptation" : "provided_report"),
        logical_width$: Math.max(1, raw$),
        raw_logical_width$: Math.max(1, raw$),
        content_budget$: displayBudget$ || null,
        automatic_cap$: null,
        stretch$: "none",
        mode$: "text",
        display_format$: traceFormat$(type$.format$),
        edit_format$: traceFormat$(type$.edit_format$),
        candidates$,
        member_type_ids$: [],
        ordered_attribute_ids$: [],
        template_parts$: [],
        fallback_reason$: null,
    }
}

function booleanWidth$(type$: Md_boolean, context$: TypeWidthContext$): TypeWidthTrace$ {
    const candidates$: TypeWidthCandidate$[] = [false, true].map(value$ => ({
        kind$: value$ ? "true" : "false",
        source_value$: value$,
        display_text$: type$.format_value_$(value$),
        edit_text$: type$.format_value_$(value$),
    }))
    const budget$ = candidates$.reduce((max$, candidate$) => Math.max(max$, unicodeLength$(candidate$.display_text$)), 0)
    const text$ = context$.role$ === "embedded_content" || context$.boolean_mode$ === "text"
    return {
        ...traceBase$(type$, context$, "boolean", context$.role$ === "embedded_content" ? "R1-EMBEDDED-BOOLEAN-BUDGET" : "REF-BOOLEAN-CHECK", context$.role$ === "embedded_content" ? "platform_contract" : "provided_report"),
        logical_width$: text$ ? Math.max(1, budget$) : null,
        raw_logical_width$: text$ ? Math.max(1, budget$) : null,
        content_budget$: budget$,
        automatic_cap$: null,
        stretch$: "none",
        mode$: text$ ? "text" : "check",
        display_format$: {true_text$: type$.true_text$ || "Yes", false_text$: type$.false_text$ || "No"},
        edit_format$: {true_text$: type$.true_text$ || "Yes", false_text$: type$.false_text$ || "No"},
        candidates$,
        member_type_ids$: [],
        ordered_attribute_ids$: [],
        template_parts$: [],
        fallback_reason$: null,
    }
}

function enumValues$(type$: Md_root): readonly md_root[] {
    const values$: md_root[] = []
    const seen$ = new Set<md_root>()
    const ownValuesKey$ = Object.keys({values_$: true})[0]
    const append$ = (value$: unknown) => {
        const target$ = isRef$(value$) ? refTarget$(value$) : value$
        if (!(target$ instanceof md_root) || seen$.has(target$)) return
        seen$.add(target$)
        values$.push(target$)
    }
    if (isType$(type$, md_enum)) {
        const instances$ = (type$ as typeof md_persistent).instances_$
        for (const value$ of instances$.values()) {
            const target$ = refTarget$(value$)
            if (target$.metadata_$ === type$) append$(value$)
        }
        for (let current$: Md_root | null = type$; current$ && current$ !== md_enum; current$ = current$.parent_$) {
            if (!Object.hasOwn(current$, ownValuesKey$)) continue
            for (const value$ of Object.values(current$.values_$)) {
                if (value$ === current$.empty_value_$) append$(value$)
                else if (current$ !== type$) append$(value$)
            }
        }
    } else {
        for (let current$: Md_root | null = type$; current$ && current$ !== sys_enum; current$ = current$.parent_$) {
            if (!Object.hasOwn(current$, ownValuesKey$)) continue
            Object.values(current$.values_$).forEach(append$)
        }
    }
    return values$
}

function enumWidth$(type$: Md_root, context$: TypeWidthContext$): TypeWidthTrace$ {
    const presentations$ = enumValues$(type$)
        .map(value$ => typeof (value$ as {description$?: unknown}).description$ === "string"
            ? (value$ as unknown as {description$: string}).description$ : "")
        .filter(Boolean)
    const budget$ = presentations$.reduce((max$, presentation$) => Math.max(max$, unicodeLength$(presentation$)), 0)
    const logical$ = Math.max(1, budget$)
    return {
        ...traceBase$(type$, context$, "enum", "R1-ENUM-CONTENT-2026-09-20", "platform_contract"),
        logical_width$: logical$,
        raw_logical_width$: logical$,
        content_budget$: budget$,
        automatic_cap$: null,
        stretch$: "none",
        mode$: "text",
        display_format$: "descriptionRepresentation$ over effective selectable values",
        edit_format$: null,
        candidates$: [],
        member_type_ids$: [],
        ordered_attribute_ids$: [],
        template_parts$: [],
        fallback_reason$: null,
    }
}

function referenceWidth$(type$: Md_root, context$: TypeWidthContext$): TypeWidthTrace$ {
    if (context$.reference_projection$?.value_type$) return typeDefaultWidth$(context$.reference_projection$.value_type$, {...context$, reference_projection$: undefined})
    if (isType$(type$, md_enum) || isType$(type$, sys_enum)) return enumWidth$(type$, context$)
    if (context$.role$ === "grid_column" && isType$(type$, md_document) && (type$ as Md_persistent).presentation_template$ == null) {
        const document$ = type$ as Md_persistent
        const candidates$: TypeWidthCandidate$[] = []
        let raw$ = 0
        for (const [name$, field$] of Object.entries({
            code$: document$.fields_$?.code$, date$: document$.fields_$?.date$,
        })) {
            const fieldType$ = field$?.value_type$
            if (!field$ || !fieldType$ || !scalarFormatterIsKnown$(fieldType$)) continue
            const fieldTrace$ = typeDefaultWidth$(fieldType$, {role$: "embedded_content"})
            const settings$ = implicitPresentationPartSettings$(document$, name$)
            const prefix$ = settings$.prefix$ ?? ""
            const suffix$ = settings$.suffix$ ?? ""
            const literalBudget$ = unicodeLength$(prefix$) + unicodeLength$(suffix$)
            candidates$.push(...fieldTrace$.candidates$)
            if (fieldTrace$.content_budget$ == null) {
                return {
                    ...traceBase$(type$, context$, "reference", "R1-DOCUMENT-GRID-PRESENTATION", "platform_adaptation"),
                    logical_width$: 40,
                    raw_logical_width$: null,
                    content_budget$: null,
                    automatic_cap$: 40,
                    stretch$: "horizontal",
                    mode$: "text",
                    display_format$: "implicit persistent document presentation",
                    edit_format$: null,
                    candidates$,
                    member_type_ids$: [],
                    ordered_attribute_ids$: [],
                    template_parts$: [],
                    fallback_reason$: fieldTrace$.fallback_reason$ ?? "unknown_document_presentation_part",
                }
            }
            raw$ += fieldTrace$.content_budget$ + literalBudget$
        }
        if (raw$ > 0) {
            const logical$ = Math.min(40, Math.max(15, raw$))
            return {
                ...traceBase$(type$, context$, "reference", "R1-DOCUMENT-GRID-PRESENTATION", "platform_adaptation"),
                logical_width$: logical$,
                raw_logical_width$: raw$,
                content_budget$: raw$,
                automatic_cap$: 40,
                stretch$: "horizontal",
                mode$: "text",
                display_format$: `${objectPresentation$(document$)} code/date presentation`,
                edit_format$: null,
                candidates$,
                member_type_ids$: [],
                ordered_attribute_ids$: [],
                template_parts$: [],
                fallback_reason$: null,
            }
        }
    }
    const descriptionType$ = type$.fields_$?.description$?.value_type$
    const shortDescription$ = descriptionType$ && isType$(descriptionType$, md_string) && (descriptionType$ as Md_string).length$ > 0 && (descriptionType$ as Md_string).length$ <= 10
    const logical$ = shortDescription$ ? (descriptionType$ as Md_string).length$ : 15
    return {
        ...traceBase$(type$, context$, "reference", shortDescription$ ? "REF-REFERENCE-SHORT" : "REF-REFERENCE-DEFAULT-15", "provided_report"),
        logical_width$: logical$,
        raw_logical_width$: logical$,
        content_budget$: null,
        automatic_cap$: null,
        stretch$: "horizontal",
        mode$: "text",
        display_format$: "persistent presentation descriptor (values are not scanned)",
        edit_format$: null,
        candidates$: [],
        member_type_ids$: [],
        ordered_attribute_ids$: [],
        template_parts$: [],
        fallback_reason$: null,
    }
}

function unionTrace$(typeId$: number, typeName$: string, members$: readonly Md_root[], context$: TypeWidthContext$, origin$: TypeWidthOrigin$): TypeWidthTrace$ {
    if (context$.role$ === "embedded_content") throw new Error(`${typeName$}: union is not allowed in an embedded presentation template`)
    if (!Number.isInteger(typeId$) || typeId$ === 0) throw new Error(`${typeName$}: union width trace requires an explicit nonzero id`)
    if (!members$.length || members$.some(member$ => !Number.isInteger(member$.code$) || member$.code$ === 0)) throw new Error(`${typeName$}: union width trace requires stable member ids`)
    const memberTraces$ = members$.map(member$ => typeDefaultWidth$(member$, context$))
    return {
        type_id$: typeId$,
        type_name$: typeName$,
        family$: "union",
        role$: context$.role$,
        rule_id$: "REF-U02-DEFAULT-15",
        origin$,
        logical_width$: 15,
        raw_logical_width$: 15,
        content_budget$: null,
        automatic_cap$: null,
        stretch$: memberTraces$.some(trace$ => trace$.stretch$ === "horizontal") ? "horizontal" : "none",
        mode$: "text",
        display_format$: "concrete member format_value_$",
        edit_format$: "concrete member edit format",
        candidates$: memberTraces$.flatMap(trace$ => trace$.candidates$),
        member_type_ids$: members$.map(member$ => member$.code$),
        ordered_attribute_ids$: [],
        template_parts$: [],
        fallback_reason$: "nominal member formats are retained; mixed types use a width of 15",
    }
}

function unionWidth$(type$: Md_union, context$: TypeWidthContext$): TypeWidthTrace$ {
    return unionTrace$(type$.code$, type$.name$, type$.types_$, context$, "provided_report")
}

/**
 * Width-only normalization for a nominal union that cannot be materialized by the current scalar storage
 * union because it contains two descriptors of the same primitive family. Member policies stay shared.
 */
export function nominalUnionDefaultWidth$(input$: NominalUnionWidthInput$, context$: TypeWidthContext$): TypeWidthTrace$ {
    return unionTrace$(input$.trace_id$, input$.trace_name$, input$.member_types$, context$, "platform_adaptation")
}

function scalarFormatterIsKnown$(type$: Md_root): boolean {
    if (isType$(type$, md_string)) return type$.format_value_$ === md_root.format_value_$
    if (isType$(type$, md_number)) return type$.format_value_$ === md_number.format_value_$
    if (isType$(type$, md_temporal)) return type$.format_value_$ === md_temporal.format_value_$
    if (isType$(type$, md_boolean)) return type$.format_value_$ === md_boolean.format_value_$
    return false
}

function embeddedWidth$(type$: Md_memory_object, context$: TypeWidthContext$): TypeWidthTrace$ {
    const template$ = type$.presentation_template$
    if (template$ == null) return {
        ...traceBase$(type$, context$, "embedded", "R1-EMBEDDED-DEFAULT-2026-09-20", "platform_contract"),
        logical_width$: 40,
        raw_logical_width$: null,
        content_budget$: null,
        automatic_cap$: 40,
        stretch$: "none",
        mode$: "text",
        display_format$: null,
        edit_format$: null,
        candidates$: [],
        member_type_ids$: [],
        ordered_attribute_ids$: [],
        template_parts$: [],
        fallback_reason$: "missing_template",
    }
    const parts$: TypeWidthTemplatePartTrace$[] = []
    let raw$ = 0
    for (const name$ of Object.keys(template$)) {
        const settings$ = template$[name$ as keyof typeof template$]
        if (!settings$ || typeof settings$ !== "object" || Array.isArray(settings$)) throw new Error(`${type$.name$}.${name$}: invalid presentation template part`)
        const field$ = type$.fields_$?.[name$ as keyof typeof type$.fields_$]
        if (!field$) throw new Error(`${type$.name$}.${name$}: presentation field is unavailable`)
        const fieldType$ = field$.value_type$
        if (!fieldType$ || !scalarFormatterIsKnown$(fieldType$)) return {
            ...traceBase$(type$, context$, "embedded", "R1-EMBEDDED-DEFAULT-2026-09-20", "platform_contract"),
            logical_width$: 40,
            raw_logical_width$: null,
            content_budget$: null,
            automatic_cap$: 40,
            stretch$: "none",
            mode$: "text",
            display_format$: null,
            edit_format$: null,
            candidates$: [],
            member_type_ids$: [],
            ordered_attribute_ids$: parts$.map(part$ => part$.attribute_id$).concat(field$.code$),
            template_parts$: parts$,
            fallback_reason$: !fieldType$ ? "missing_scalar_type" : "opaque_or_unsupported_formatter",
        }
        const fieldTrace$ = typeDefaultWidth$(fieldType$, {role$: "embedded_content"})
        const prefix$ = settings$.prefix$ ?? ""
        const suffix$ = settings$.suffix$ ?? ""
        const literalBudget$ = unicodeLength$(prefix$) + unicodeLength$(suffix$)
        const part$: TypeWidthTemplatePartTrace$ = {
            attribute_id$: field$.code$,
            attribute_name$: field$.name$,
            type_id$: fieldType$.code$,
            field_budget$: fieldTrace$.content_budget$,
            prefix$,
            suffix$,
            literal_budget$: literalBudget$,
            optional$: settings$.optional$ === 1,
            candidates$: fieldTrace$.candidates$,
        }
        parts$.push(part$)
        if (fieldTrace$.content_budget$ == null) return {
            ...traceBase$(type$, context$, "embedded", "R1-EMBEDDED-DEFAULT-2026-09-20", "platform_contract"),
            logical_width$: 40,
            raw_logical_width$: null,
            content_budget$: null,
            automatic_cap$: 40,
            stretch$: "none",
            mode$: "text",
            display_format$: null,
            edit_format$: null,
            candidates$: parts$.flatMap(entry$ => entry$.candidates$),
            member_type_ids$: [],
            ordered_attribute_ids$: parts$.map(entry$ => entry$.attribute_id$),
            template_parts$: parts$,
            fallback_reason$: fieldTrace$.fallback_reason$ ?? "unknown_scalar_estimate",
        }
        raw$ += fieldTrace$.content_budget$ + literalBudget$
    }
    const logical$ = Math.min(40, Math.max(1, raw$))
    return {
        ...traceBase$(type$, context$, "embedded", "R1-EMBEDDED-DEFAULT-2026-09-20", "platform_contract"),
        logical_width$: logical$,
        raw_logical_width$: raw$,
        content_budget$: raw$,
        automatic_cap$: 40,
        stretch$: "none",
        mode$: "text",
        display_format$: "presentation_template$ display formatter",
        edit_format$: null,
        candidates$: parts$.flatMap(part$ => part$.candidates$),
        member_type_ids$: [],
        ordered_attribute_ids$: parts$.map(part$ => part$.attribute_id$),
        template_parts$: parts$,
        fallback_reason$: null,
    }
}

function typeWidthCacheKey$(context$: TypeWidthContext$): string {
    const projectionTypeId$ = context$.reference_projection$?.value_type$?.code$ ?? 0
    return `${context$.role$}|${context$.boolean_mode$ ?? ""}|${projectionTypeId$}`
}

function calculateTypeDefaultWidth$(type$: Md_root, context$: TypeWidthContext$): TypeWidthTrace$ {
    if (!type$ || !Number.isInteger(type$.code$) || type$.code$ === 0) throw new Error("Type width policy requires a stable nonzero type id")
    if (isType$(type$, md_string)) return stringWidth$(type$ as Md_string, context$)
    if (isType$(type$, md_number)) return numberWidth$(type$ as Md_number, context$)
    if (isType$(type$, md_temporal)) return temporalWidth$(type$ as Md_temporal, context$)
    if (isType$(type$, md_boolean)) return booleanWidth$(type$ as Md_boolean, context$)
    if (isType$(type$, md_union)) return unionWidth$(type$ as Md_union, context$)
    if (isType$(type$, md_memory_object)) return embeddedWidth$(type$ as Md_memory_object, context$)
    if (isType$(type$, sys_enum)) return enumWidth$(type$, context$)
    if (isType$(type$, md_persistent)) return referenceWidth$(type$, context$)
    return {
        ...traceBase$(type$, context$, "unsupported", "R1-UNSUPPORTED-TYPE-FALLBACK", "platform_adaptation"),
        logical_width$: 15,
        raw_logical_width$: null,
        content_budget$: null,
        automatic_cap$: null,
        stretch$: "none",
        mode$: "text",
        display_format$: null,
        edit_format$: null,
        candidates$: [],
        member_type_ids$: [],
        ordered_attribute_ids$: [],
        template_parts$: [],
        fallback_reason$: "unsupported_type_family",
    }
}

export function typeDefaultWidth$(type$: Md_root, context$: TypeWidthContext$): TypeWidthTrace$ {
    return type$.type_default_width_$(
        typeWidthCacheKey$(context$),
        () => calculateTypeDefaultWidth$(type$, context$),
    )
}

/** Stable automatic identity uses metadata ids only; explicit item ids remain a separate caller contract. */
export function automaticWidthItemIdentity$(ownerTypeId$: number, attributeIds$: readonly number[], role$: "input" | "column"): string {
    if (!Number.isInteger(ownerTypeId$) || ownerTypeId$ === 0 || attributeIds$.some(id$ => !Number.isInteger(id$) || id$ === 0)) {
        throw new Error("Automatic width identity requires stable nonzero metadata ids")
    }
    return `auto-width:${ownerTypeId$}:${role$}:${attributeIds$.join("/")}`
}
