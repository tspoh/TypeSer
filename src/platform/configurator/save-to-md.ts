import {exchangeMainFilter$, validateExchangePlan$} from "src/platform/metadata/exchange-plan"
import {createMdTsSourceContext$} from "src/platform/configurator/class-source";
import {isReferenceUnionField$} from "src/platform/metadata/impl-attr";
import type {MdTsSourceContext$} from "src/platform/types/types";
import {
    attr_collection,
    attr_collection_list,
    attr_field,
    attr_ref,
    attr_ref_union,
    attr_standard,
    md_persistent,
    md_exchange_plan, md_independent_info_register,
    md_root,
    md_scalars,
    md_subsystem,
    md_union,
    type Md_root,
} from "src/platform/metadata/metadata";

type MetadataMarkdownRow$ = {
    readonly md$: Md_root | md_root
    readonly marked_deleted$: boolean
    readonly children: Iterable<MetadataMarkdownRow$>
}

type MetadataMarkdownEntry$ = {
    readonly type$: Md_root
    readonly fields$: readonly attr_field[]
    readonly values$: readonly md_root[]
    readonly system$: boolean
}

function isMetadataClassToken$(value$: Md_root | md_root): value$ is Md_root {
    return value$ === md_root || typeof value$ === "function" && value$.prototype instanceof md_root
}

function isSystemType$(type$: Md_root) {
    return type$.folder_$ === "sys" || type$.folder_$?.startsWith("sys/") === true
}

function activeFields$(row$: MetadataMarkdownRow$) {
    const result$: attr_field[] = []
    for (const groupRow$ of row$.children) {
        if (groupRow$.marked_deleted$ || !isMetadataClassToken$(groupRow$.md$)) continue
        if (groupRow$.md$ !== attr_field && groupRow$.md$.description$ !== "Standard") continue
        for (const fieldRow$ of groupRow$.children) {
            if (fieldRow$.marked_deleted$ || !(fieldRow$.md$ instanceof attr_field)) continue
            if (fieldRow$.md$ instanceof attr_standard && fieldRow$.md$.name$ in {ref$: 1}) continue
            result$.push(fieldRow$.md$)
        }
    }
    return result$
}

function activeValues$(row$: MetadataMarkdownRow$) {
    const result$: md_root[] = []
    for (const groupRow$ of row$.children) {
        if (groupRow$.marked_deleted$ || !isMetadataClassToken$(groupRow$.md$) ||
            groupRow$.md$.description$ !== "Value") continue
        for (const valueRow$ of groupRow$.children) {
            if (!valueRow$.marked_deleted$ && !isMetadataClassToken$(valueRow$.md$)) result$.push(valueRow$.md$)
        }
    }
    return result$
}

function collectReportRows$(
    rows$: Iterable<MetadataMarkdownRow$>,
    configuration$: Md_root,
    groupTokens$: ReadonlySet<Md_root>,
    subsystems$: md_subsystem[],
    types$: MetadataMarkdownEntry$[],
) {
    for (const row$ of rows$) {
        if (row$.marked_deleted$) continue
        const value$ = row$.md$
        if (value$ instanceof md_subsystem) subsystems$.push(value$)
        if (isMetadataClassToken$(value$) && value$ !== configuration$ && !groupTokens$.has(value$)) {
            types$.push({
                type$: value$,
                fields$: activeFields$(row$),
                values$: activeValues$(row$),
                system$: isSystemType$(value$),
            })
        }
        collectReportRows$(row$.children, configuration$, groupTokens$, subsystems$, types$)
    }
}

function readableName$(name$: string | undefined) {
    const source$ = name$?.endsWith("$") ? name$.slice(0, -1) : name$ ?? ""
    const text$ = source$.replaceAll("_", " ").replaceAll("$", " ").trim()
    return text$ ? text$.charAt(0).toUpperCase() + text$.slice(1) : "Unnamed"
}

function typeTitle$(type$: Md_root) {
    const description$ = type$.description$ || readableName$(type$.name$ || type$.name)
    if (!isSystemType$(type$) || !description$.startsWith("Sys ")) return description$
    const base$ = Object.getPrototypeOf(type$) as Md_root | null
    return base$?.description$ || description$.slice(4)
}

function fieldTitle$(field$: attr_field) {
    return field$.description$ || readableName$(field$.name$)
}

function valueTitle$(value$: md_root) {
    const displayValue$ = value$ as md_root & {readonly description$?: string, readonly predefined_name$?: string}
    return displayValue$.description$ || readableName$(displayValue$.predefined_name$) || String(value$)
}

function reportFieldValueType$(field$: attr_field) {
    const type$ = field$.value_type$
    return field$ instanceof attr_collection_list
        ? type$?.fields_$?.value$?.value_type$ ?? type$
        : type$
}

function isReferenceField$(field$: attr_field, type$: Md_root | null) {
    if (field$ instanceof attr_ref || isReferenceUnionField$(field$)) return true
    if (field$ instanceof attr_standard && type$ &&
        (type$ === md_persistent || type$.prototype instanceof md_persistent)) return true
    if (!(field$ instanceof attr_collection_list)) return false
    const valueRole$ = (field$.metadata_$ as typeof attr_collection_list).value_role$
    return valueRole$ === attr_ref || valueRole$ === attr_ref_union
}

function fieldTypeTitle$(field$: attr_field) {
    const type$ = reportFieldValueType$(field$)
    let title$ = type$ ? typeTitle$(type$) : field$.metadata_$.description$ || "Value"
    if (isReferenceField$(field$, type$)) title$ = `Ref<${title$}>`
    return field$ instanceof attr_collection ? `List<${title$}>` : title$
}

function markdownText$(value$: string) {
    return value$.replaceAll("\\", "\\\\").replaceAll("|", "\\|").replaceAll("\r", " ").replaceAll("\n", " ")
}

function markdownCell$(value$: string) {
    return markdownText$(value$)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
}

function typeKind$(entry$: MetadataMarkdownEntry$) {
    const base$ = Object.getPrototypeOf(entry$.type$) as Md_root | null
    return base$ ? typeTitle$(base$) : "Type"
}

function splitTopLevelTsFields$(source$: string) {
    const result$: string[] = []
    let start$ = 0
    let depth$ = 0
    let quote$: string | undefined
    let escaped$ = false
    for (let index$ = 0; index$ < source$.length; index$++) {
        const char$ = source$[index$]
        if (quote$) {
            if (escaped$) escaped$ = false
            else if (char$ === "\\") escaped$ = true
            else if (char$ === quote$) quote$ = undefined
            continue
        }
        if (char$ === "\"" || char$ === "'" || char$ === "`") {
            quote$ = char$
            continue
        }
        if (char$ === "{" || char$ === "[" || char$ === "(") depth$++
        else if (char$ === "}" || char$ === "]" || char$ === ")") depth$--
        else if (char$ === "," && depth$ === 0) {
            result$.push(source$.slice(start$, index$).trim())
            start$ = index$ + 1
        }
    }
    const last$ = source$.slice(start$).trim()
    if (last$) result$.push(last$)
    return result$
}

function scalarDetails$(type$: Md_root, context$: MdTsSourceContext$) {
    const source$ = type$.toJSON("TS_demo", context$)
    if (typeof source$ !== "string" || !source$.startsWith("{") || !source$.endsWith("}")) {
        throw new Error(`Invalid TypeScript metadata details for ${type$.name}`)
    }
    const details$ = splitTopLevelTsFields$(source$.slice(1, -1))
    return details$.length
        ? details$.map(detail$ => markdownCell$(
            detail$.replace(/([A-Za-z_][A-Za-z0-9_]*)\$(?=\s*:|\s*(?:[,}\]]|$))/g, "$1"),
        )).join(" &#x20; ")
        : "—"
}

function typeRow$(entry$: MetadataMarkdownEntry$, includeValues$: boolean, scalar$: boolean, union$: boolean, context$: MdTsSourceContext$) {
    const details$ = union$
        ? ((entry$.type$ as typeof md_union).types_$ ?? []).length
            ? ((entry$.type$ as typeof md_union).types_$ ?? [])
                .map(type$ => markdownCell$(typeTitle$(type$))).join(", ")
            : "—"
        : scalar$
            ? scalarDetails$(entry$.type$, context$)
            : entry$.fields$.length
                ? entry$.fields$.map(field$ =>
                `**${markdownCell$(fieldTitle$(field$))}**: ${markdownCell$(fieldTypeTitle$(field$))} &#x20;`).join("<br>")
                : "—"
    const target$ = entry$.type$
    const exchange$ = target$.prototype instanceof md_exchange_plan
        ? validateExchangePlan$(target$ as typeof md_exchange_plan, new Set(Object.values(target$.parent_$?.children ?? {}))).map(({type$, auto_record}) =>
            markdownCell$(typeTitle$(type$)) + (auto_record === "allow" ? " (automatic)" : " (manual)")).join(", ") || "Empty"
        : target$.prototype instanceof md_independent_info_register
            ? exchangeMainFilter$(target$ as typeof md_independent_info_register).map(f$ => markdownCell$(fieldTitle$(f$))).join(", ") || "Empty (whole register)"
            : undefined
    const summary$ = !exchange$ ? details$ : details$ + (target$.prototype instanceof md_exchange_plan ? "<br>Content — " : "<br>Main filter — ") + exchange$
    const values$ = entry$.values$.length
        ? entry$.values$.map(value$ => markdownCell$(valueTitle$(value$))).join(", ")
        : "—"
    return includeValues$
        ? `| ${markdownCell$(typeTitle$(entry$.type$))} | ${summary$} | ${values$} |`
        : `| ${markdownCell$(typeTitle$(entry$.type$))} | ${summary$} |`
}

export function buildConfigurationMarkdown$(
    configuration$: Md_root,
    tree$: Iterable<MetadataMarkdownRow$>,
    groupTokens$: ReadonlySet<Md_root>,
) {
    const context$ = createMdTsSourceContext$()
    const subsystems$: md_subsystem[] = []
    const types$: MetadataMarkdownEntry$[] = []
    collectReportRows$(tree$, configuration$, groupTokens$, subsystems$, types$)
    const lines$: string[] = [
        `# ${markdownText$(typeTitle$(configuration$))}`,
        "",
        "## Subsystems",
        "",
        "| Subsystem |",
        "| --- |",
    ]
    for (const subsystem$ of subsystems$) {
        lines$.push(`| ${markdownCell$(subsystem$.fullName$())} |`)
    }
    const typesByKind$ = new Map<string, MetadataMarkdownEntry$[]>()
    for (const entry$ of types$) {
        if (entry$.system$) continue
        const kind$ = typeKind$(entry$)
        const kindTypes$ = typesByKind$.get(kind$) ?? []
        kindTypes$.push(entry$)
        typesByKind$.set(kind$, kindTypes$)
    }
    for (const [kind$, kindTypes$] of typesByKind$) {
        const includeValues$ = kindTypes$.some(entry$ => entry$.values$.length > 0)
        const scalar$ = kindTypes$.every(entry$ => entry$.type$.prototype instanceof md_scalars)
        const union$ = kindTypes$.every(entry$ => entry$.type$.prototype instanceof md_union)
        const detailTitle$ = union$ ? "Composition" : scalar$ ? "Details" : "Fields"
        lines$.push(
            "",
            `## ${markdownText$(kind$)}`,
            "",
            includeValues$ ? `| Name | ${detailTitle$} | Values |` : `| Name | ${detailTitle$} |`,
            includeValues$ ? "| --- | --- | --- |" : "| --- | --- |",
        )
        for (const entry$ of kindTypes$) lines$.push(typeRow$(entry$, includeValues$, scalar$, union$, context$))
    }
    return `${lines$.join("\n").trimEnd()}\n`
}

export function saveConfigurationToMarkdown$(
    configuration$: Md_root,
    tree$: Iterable<MetadataMarkdownRow$>,
    groupTokens$: ReadonlySet<Md_root>,
) {
    const content$ = buildConfigurationMarkdown$(configuration$, tree$, groupTokens$)
    const sourceName$ = (configuration$.name$ || configuration$.name || "configuration")
        .replaceAll(/[^A-Za-z0-9_-]+/g, "-")
        .replaceAll(/^-+|-+$/g, "")
        .toLowerCase() || "configuration"
    const now$ = new Date()
    const dateTime$ = [
        now$.getFullYear(),
        String(now$.getMonth() + 1).padStart(2, "0"),
        String(now$.getDate()).padStart(2, "0"),
    ].join("-") + "-" + [
        String(now$.getHours()).padStart(2, "0"),
        String(now$.getMinutes()).padStart(2, "0"),
        String(now$.getSeconds()).padStart(2, "0"),
    ].join("")
    const fileName$ = `${sourceName$}-metadata-${dateTime$}.md`
    const url$ = URL.createObjectURL(new Blob([content$], {type: "text/markdown;charset=utf-8"}))
    const link$ = document.createElement("a")
    link$.href = url$
    link$.download = fileName$
    link$.click()
    setTimeout(() => URL.revokeObjectURL(url$))
    return {fileName$, content$}
}
