import {attr_scalar, attr_standard, md_boolean, md_catalog, md_exchange_plan, md_document, md_enum, md_settings, md_number, md_string, md_temporal, type attr_field, type Md_root} from "src/platform/metadata/metadata"
import {assertNoEnumPresentationTemplate$, implicitPresentationPartSettings$, orderDocumentPresentation$} from "src/platform/metadata/metadata-representations"
import type {PresentationTemplatePart$, PresentationTemplate$} from "src/platform/metadata/metadata-representations"
import {valuesIncludingInherited} from "src/platform/core/helpers"

export type EffectivePresentationPart$ = {
    readonly field$: attr_field
    readonly settings$: PresentationTemplatePart$
}

export function effectivePresentationTemplate$(owner$: Md_root): readonly EffectivePresentationPart$[] {
    const template$ = (owner$ as Md_root & {readonly presentation_template$?: PresentationTemplate$ | null}).presentation_template$
    if (owner$ === md_enum || owner$.prototype instanceof md_enum) {
        assertNoEnumPresentationTemplate$(template$, owner$.name$ || owner$.name)
        // Enum presentation is built in, never a user-authored template.
        return []
    }
    if (template$ != null) {
        if (typeof template$ !== "object" || Array.isArray(template$)) {
            throw new Error(`${owner$.name$ || owner$.name}: presentation_template$ must be an object`)
        }
        return Object.entries(template$).map(([name$, settings$]) => {
            const field$ = owner$.fields_$?.[name$ as keyof typeof owner$.fields_$]
            if (!field$) throw new Error(`${owner$.name$ || owner$.name}.${name$}: presentation field is unavailable`)
            if (!settings$ || typeof settings$ !== "object" || Array.isArray(settings$)) {
                throw new Error(`${owner$.name$ || owner$.name}.${name$}: presentation template part must be an object`)
            }
            const keys$ = Object.keys(settings$)
            if (keys$.some(key$ => !(key$ in {prefix$: 1, suffix$: 1, optional$: 1}))) {
                throw new Error(`${owner$.name$ || owner$.name}.${name$}: presentation template part contains an unknown setting`)
            }
            if (settings$.prefix$ !== undefined && (typeof settings$.prefix$ !== "string" || [...settings$.prefix$].length > 32) ||
                settings$.suffix$ !== undefined && (typeof settings$.suffix$ !== "string" || [...settings$.suffix$].length > 32)) {
                throw new Error(`${owner$.name$ || owner$.name}.${name$}: presentation prefix and suffix must contain at most 32 characters`)
            }
            if (settings$.optional$ !== undefined && settings$.optional$ !== 1) {
                throw new Error(`${owner$.name$ || owner$.name}.${name$}: optional$ must be the literal 1 or absent`)
            }
            assertRepresentationField$(owner$, field$)
            return {field$, settings$}
        })
    }
    const parts$ = valuesIncludingInherited(owner$.fields_$ ?? {}).filter(field$ => isRepresentationField$(owner$, field$))
        .map(field$ => {
            assertRepresentationField$(owner$, field$)
            // The implicit sequence skips empty parts. Required parts belong to explicit templates.
            return {field$, settings$: implicitPresentationPartSettings$(owner$, field$.name$)}
        })
    if (owner$.prototype instanceof md_document) orderDocumentPresentation$(parts$)
    return parts$
}

/** Identity is transported separately; Auto selects only the standard presentation fields. */
export function isRepresentationField$(owner$: Md_root, field$: attr_field, included$: unknown = field$.included_in_representation$): boolean {
    if (field$.name$ in {ref$: 1}) return false
    if (owner$ === md_settings || owner$.prototype instanceof md_settings) return field$.name$ in {description$: 1}
    if (owner$ === md_enum || owner$.prototype instanceof md_enum) return field$.name$ in {description$: 1}
    const template$ = (owner$ as Md_root & {readonly presentation_template$?: PresentationTemplate$ | null}).presentation_template$
    if (template$ != null) {
        return typeof template$ === "object" && !Array.isArray(template$) && Object.hasOwn(template$, field$.name$)
    }
    return typeof included$ === "boolean" ? included$ :
        (owner$ === md_catalog || owner$.prototype instanceof md_catalog ||
            owner$ === md_exchange_plan || owner$.prototype instanceof md_exchange_plan) && field$.name$ in {description$: 1} ||
        (owner$ === md_document || owner$.prototype instanceof md_document) && field$.name$ in {code$: 1, date$: 1}
}

/** Descriptor semantics matter: a class token stored as text is not a scalar value. */
export function representationFieldError$(owner$: Md_root, field$: attr_field, type$: Md_root | null | undefined = field$.value_type$): string | undefined {
    if ((field$ instanceof attr_scalar || field$ instanceof attr_standard) && type$ &&
        (type$ === md_string || type$.prototype instanceof md_string ||
         type$ === md_number || type$.prototype instanceof md_number ||
         type$ === md_boolean || type$.prototype instanceof md_boolean ||
         type$ === md_temporal || type$.prototype instanceof md_temporal) && !(field$.name$ in {ref$: 1})) return
    return `${owner$.name$ || owner$.name}.${field$.name$}: scalar-only representation requires an ordinary String, Number, Boolean or Temporal field; role ${field$.metadata_$.name$ || field$.metadata_$.name}, value type ${type$?.name$ || type$?.name || "unknown"}`
}

export function assertRepresentationField$(owner$: Md_root, field$: attr_field): void {
    const error$ = representationFieldError$(owner$, field$)
    if (error$) throw new Error(error$)
}
