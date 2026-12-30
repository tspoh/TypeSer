import type {DollarKey} from "src/platform/core/constants";
import {md_document, md_exchange_plan, sys_uuid, type attr_field, type md_object} from "src/platform/metadata/metadata";
import {fieldAppliesToObject$, objectIsFolder$} from "./hierarchy";
import {STORE_PATH, STR_conf_mode_$} from "src/platform/core/constants";

export type PresentationTemplatePart$ = {
    readonly prefix$?: string
    readonly suffix$?: string
    readonly optional$?: 1
}

export type PresentationTemplate$ = Readonly<Partial<Record<DollarKey, PresentationTemplatePart$>>>

/** An inherited null/empty setting is absence, not a user-defined template. */
export function assertNoEnumPresentationTemplate$(template$: unknown, ownerName$: string): void {
    if (template$ == null || typeof template$ === "object" && !Array.isArray(template$) && Object.keys(template$).length === 0) return
    throw new Error(`${ownerName$}: presentation_template$ is not supported for md_enum or its descendants`)
}

type PresentationField$ = {
    readonly name$: string
    readonly included_in_representation$?: boolean | null
    readonly value_type$?: {format_value_$(value$: unknown): string} | null
}

type PresentationMetadata$ = MetadataPresentationSource$ & {
    readonly presentation_template$?: PresentationTemplate$ | null
    readonly fields_$?: Readonly<Record<DollarKey, PresentationField$>>
    readonly codes_periodicity$?: unknown
    readonly [STORE_PATH]?: {readonly presentation_runtime_$?: PresentationRuntime$; readonly [STR_conf_mode_$]?: boolean}
}

type PresentationPlanPart$ = {
    readonly field$: PresentationField$
    readonly prefix$: string
    readonly suffix$: string
    readonly optional$: boolean
}

export type PresentationRuntime$ = {plan_$?: readonly PresentationPlanPart$[]}

/** The implicit document caption joins its number to its date. The
 * declaration order of standard attributes can vary across imports. */
export function orderDocumentPresentation$<Part extends {readonly field$: {readonly name$: string}}>(parts$: Part[]): void {
    const date$ = parts$.findIndex(p$ => p$.field$.name$ in {date$: 1})
    if (date$ < 0) return
    const code$ = parts$.findIndex(p$ => p$.field$.name$ in {code$: 1})
    if (code$ > date$) parts$.splice(date$, 0, ...parts$.splice(code$, 1))
}

function compilePresentationPlan$(metadata$: PresentationMetadata$, template$?: PresentationTemplate$ | null): readonly PresentationPlanPart$[] {
    const parts$: PresentationPlanPart$[] = []
    const fields$ = metadata$.fields_$ ?? {}
    const add$ = (field$: PresentationField$, settings$: PresentationTemplatePart$) => {
        if (!field$.value_type$ || typeof field$.value_type$.format_value_$ !== "function") {
            throw new Error(`${metadata$.name$}.${field$.name$}: presentation field has no scalar formatter`)
        }
        parts$.push(Object.freeze({field$, prefix$: settings$.prefix$ ?? "", suffix$: settings$.suffix$ ?? "", optional$: settings$.optional$ === 1}))
    }
    if (template$ != null) {
        for (const name$ of Object.keys(template$) as DollarKey[]) {
            const settings$ = template$[name$]
            if (!settings$ || typeof settings$ !== "object" || Array.isArray(settings$)) {
                throw new Error(`${metadata$.name$}.${name$}: invalid presentation template part`)
            }
            const field$ = fields$[name$]
            if (!field$) throw new Error(`${metadata$.name$}.${name$}: presentation field is unavailable`)
            add$(field$, settings$)
        }
    } else {
        const hasDescription$ = !!fields$.description$
        const isDocument$ = "prototype" in metadata$ && metadata$.prototype instanceof md_document
        for (const name$ in fields$) {
            const field$ = fields$[name$ as DollarKey]
            const included$ = typeof field$.included_in_representation$ === "boolean"
                ? field$.included_in_representation$
                : hasDescription$ ? name$ in {description$: 1} : isDocument$ && name$ in {code$: 1, date$: 1}
            if (included$) add$(field$, implicitPresentationPartSettings$(metadata$, name$))
        }
        if (isDocument$) orderDocumentPresentation$(parts$)
    }
    return Object.freeze(parts$)
}

/** Called after descriptors/static values are ready, before committed class storage is frozen. */
export function preparePresentationPlan$(metadata$: PresentationMetadata$): void {
    const storage$ = metadata$[STORE_PATH]
    if (!storage$?.presentation_runtime_$) throw new Error(`${metadata$.name$}: presentation runtime is not initialized`)
    if (__IS_DEV__ && storage$[STR_conf_mode_$]) return
    storage$.presentation_runtime_$.plan_$ = compilePresentationPlan$(metadata$, metadata$.presentation_template$)
}

function presentationPlan$(metadata$: PresentationMetadata$, template$?: PresentationTemplate$ | null): readonly PresentationPlanPart$[] {
    const storage$ = metadata$[STORE_PATH]
    // Draft descriptors and nested template settings may mutate without replacing their identity.
    const plan$ = !(__IS_DEV__ && storage$?.[STR_conf_mode_$]) && template$ === metadata$.presentation_template$
        ? storage$?.presentation_runtime_$?.plan_$ : undefined
    return plan$ || compilePresentationPlan$(metadata$, template$)
}

function renderPresentationPlan$(value$: md_object, plan$: readonly PresentationPlanPart$[]): string {
    let result$ = ""
    for (const part$ of plan$) {
        if (!fieldAppliesToObject$(part$.field$ as attr_field, value$.metadata_$, objectIsFolder$(value$))) continue
        const type$ = part$.field$.value_type$!
        const raw$ = (value$ as unknown as Record<string, unknown>)[part$.field$.name$]
        const text$ = type$ === sys_uuid && raw$ === sys_uuid.empty_value_$ ? "" : type$.format_value_$(raw$)
        if (!text$) {
            if (part$.optional$) continue
            return ""
        }
        result$ += part$.prefix$ + text$ + part$.suffix$
    }
    return result$
}

export function presentationTemplateRepresentation$(value$: md_object, template$: PresentationTemplate$): string {
    const metadata$ = value$.metadata_$ as PresentationMetadata$
    return renderPresentationPlan$(value$, presentationPlan$(metadata$, template$))
}

export type MetadataPresentationSource$ = {
    readonly name?: string
    readonly name$?: string
    readonly description$?: string
    readonly object_presentation$?: string
    readonly extended_object_presentation$?: string
    readonly list_presentation$?: string
    readonly extended_list_presentation$?: string
}

export function identifierCaption$(name$ = ""): string {
    const words$ = name$.replace(/[$_]+$/, "").replace(/_+/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    return words$.charAt(0).toUpperCase() + words$.slice(1)
}

export function metadataPresentation$(metadata$: MetadataPresentationSource$): string {
    return metadata$.description$ || identifierCaption$(metadata$.name$ || metadata$.name)
}

export function objectPresentation$(metadata$: MetadataPresentationSource$): string {
    return metadata$.object_presentation$ || metadataPresentation$(metadata$)
}

export function implicitPresentationPartSettings$(
    metadata$: MetadataPresentationSource$ & {readonly codes_periodicity$?: unknown},
    fieldName$: string,
): PresentationTemplatePart$ {
    if ("prototype" in metadata$ && metadata$.prototype instanceof md_document && fieldName$ in {code$: 1}) {
        return {prefix$: `${objectPresentation$(metadata$)} `, suffix$: " dated ", optional$: 1}
    }
    return {optional$: 1}
}

export function extendedObjectPresentation$(metadata$: MetadataPresentationSource$): string {
    return metadata$.extended_object_presentation$ || objectPresentation$(metadata$)
}

export function listPresentation$(metadata$: MetadataPresentationSource$): string {
    return metadata$.list_presentation$ || metadataPresentation$(metadata$)
}

export function extendedListPresentation$(metadata$: MetadataPresentationSource$): string {
    return metadata$.extended_list_presentation$ || listPresentation$(metadata$)
}

export function descriptionRepresentation$(value$: md_object & {description$?: string}): string {
    return value$.description$ || ""
}

export function nameRepresentation$(value$: md_object & {name$?: string}): string {
    return value$.name$ || ""
}

export function subsystemRepresentation$(value$: md_object & {description$?: string, predefined_name$?: string}): string {
    return value$.description$ || value$.predefined_name$ || ""
}

export function siteRepresentation$(value$: md_object & {description$?: string, predefined_name$?: string}): string {
    return value$.description$ || value$.predefined_name$ || ""
}

export function persistentRepresentation$(value$: md_object): string {
    const persistent$ = value$ as md_object & {
        ref$: unknown
        metadata_$: PresentationMetadata$ & {empty_value_$?: unknown}
    }
    const template$ = persistent$.metadata_$.presentation_template$
    if (template$ != null) return presentationTemplateRepresentation$(value$, template$)
    const plan$ = presentationPlan$(persistent$.metadata_$, template$)
    const text$ = renderPresentationPlan$(value$, plan$)
    if (!text$ && value$ instanceof md_exchange_plan && persistent$.ref$ !== persistent$.metadata_$.empty_value_$ &&
        plan$.length === 1 && plan$[0].field$.name$ in {description$: 1} &&
        typeof plan$[0].field$.included_in_representation$ !== "boolean") return "<>"
    return text$
}

export function valueListItemRepresentation$(value$: md_object & {presentation$?: string, value$?: unknown}): string {
    return value$.presentation$ || String(value$.value$ ?? "")
}
