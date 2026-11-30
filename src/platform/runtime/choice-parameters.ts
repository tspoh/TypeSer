import {metadataPathFromParts$, metadataPathParts$} from "src/platform/metadata/metadata-path";
import type {ChoiceFixedInput$, ChoiceLinkInput$, ChoicePathInput$, ChoiceTargetInput$} from "src/platform/types/choice-parameters";
import {attr_collection_list, attr_ref, attr_standard, md_boolean, md_independent_info_register, md_number, md_object, md_persistent, md_string, md_temporal, md_union, sys_any_scalar_ref_union, sys_ui_characteristic_value_draft, type attr_field, type Md_root} from "src/platform/metadata/metadata";
import {valuesIncludingInherited} from "src/platform/core/helpers";
import {isRef$, strictPersistentGuidForType$} from "src/platform/runtime/impl-ref";
import {metadataPathToJSON$, metadataPathFromJSON$} from "src/platform/metadata/impl-attr";
import {Tree} from "src/platform/metadata/impl-tree";
import {fieldAppliesToObject$, objectIsFolder$} from "src/platform/metadata/hierarchy";
import {PROXY_PATH} from "src/platform/core/constants";

export type ChoicePolicy$ = {
    readonly choice_parameters$?: Iterable<ChoiceFixedInput$>
    readonly choice_parameter_links$?: Iterable<ChoiceLinkInput$>
}
export type ChoiceOccurrence$ = {
    readonly local$: md_object
    readonly local_type$?: Md_root
    readonly root$: md_object
    readonly form$: object
    readonly form_type$: Md_root
    readonly read_runtime_source_$?: (path$: readonly string[]) => unknown
}
export type EffectiveChoiceParameter$ = {
    readonly parameter$: ChoiceTargetInput$
    readonly values$: readonly unknown[]
    readonly list$: boolean
}

/** The active characteristic selects a concrete catalog whose choices belong to the definition. */
export function characteristicOwnerChoice$(record$: md_object, field$: attr_field | undefined, target$: Md_root | undefined): EffectiveChoiceParameter$ | undefined {
    if (!target$ || !field$) return
    let choices$, property$: unknown
    if (record$ instanceof sys_ui_characteristic_value_draft && field$ === sys_ui_characteristic_value_draft.fields_$.value$) {
        choices$ = record$.choices_type$
        property$ = record$.definition$
    } else if (record$.metadata_$.prototype instanceof md_independent_info_register) {
        const editor$ = (record$.metadata_$ as typeof md_independent_info_register).characteristic_editor_$?.()
        if (!editor$ || editor$.value$ !== field$) return
        choices$ = editor$.choices_type$
        property$ = Reflect.get(record$, editor$.property$.name$)
    }
    if (!choices$ || target$ !== choices$) return
    if (!isRef$(property$) || property$ === property$.metadata_$.empty_value_$) return
    return {
        parameter$: {field$: {root_type$: choices$, path$: metadataPathFromParts$([choices$.fields_$.owner$.name$])}},
        values$: [property$],
        list$: false,
    }
}

export type ChoiceWireParameter$ = {
    readonly name: string
    readonly type: number
    readonly target?: number
    readonly path?: readonly number[]
    readonly list: boolean
    readonly values: readonly unknown[]
}

export function effectiveChoicePolicy$(attribute$: ChoicePolicy$ | undefined, field$?: ChoicePolicy$) {
    const ownFixed$ = [...field$?.choice_parameters$ ?? []]
    const ownLinks$ = [...field$?.choice_parameter_links$ ?? []]
    return ownFixed$.length || ownLinks$.length
        ? {fixed$: ownFixed$, links$: ownLinks$}
        : {fixed$: [...attribute$?.choice_parameters$ ?? []], links$: [...attribute$?.choice_parameter_links$ ?? []]}
}

export function choiceRuntimeSourcePath$(link$: ChoiceLinkInput$): readonly string[] | undefined {
    const path$ = link$.source$ as {[PROXY_PATH]?: readonly string[]} | undefined
    return path$?.[PROXY_PATH]
}

export function choiceValueIsFilled$(value$: unknown): boolean {
    if (value$ == null) return false
    if (typeof value$ === "boolean") return true
    if (typeof value$ === "number") return value$ !== 0
    if (typeof value$ === "string") return value$.trim().length > 0
    if (isRef$(value$)) return value$ !== value$.metadata_$.empty_value_$
    if (value$ instanceof Date) return value$.getUTCFullYear() !== 1 || value$.getUTCMonth() !== 0 || value$.getUTCDate() !== 1 || value$.getUTCHours() !== 0 || value$.getUTCMinutes() !== 0 || value$.getUTCSeconds() !== 0 || value$.getUTCMilliseconds() !== 0
    if (value$ instanceof Tree) return !value$[Symbol.iterator]().next().done
    if (Array.isArray(value$)) return value$.length > 0
    return true
}

export function choiceParameterKey$(parameter$: ChoiceTargetInput$): string {
    return parameter$.field$?.root_type$
        ? `Filter:${parameter$.field$.root_type$.code$}:${JSON.stringify(metadataPathToJSON$(choicePathResolved$(parameter$.field$), parameter$.field$.root_type$))}`
        : choiceParameterName$(parameter$)
}

export function validateChoiceValue$(type$: Md_root, value$: unknown): void {
    if (type$.prototype instanceof md_persistent) {
        if (!isRef$(value$) || value$.metadata_$ !== type$ && !(value$.metadata_$.prototype instanceof type$)) throw new Error(`Choice value must be a reference to ${type$.name}`)
        if (value$ === value$.metadata_$.empty_value_$) return
        strictPersistentGuidForType$(value$.metadata_$ as typeof md_persistent, value$.ref_guid_$, "Choice parameter")
        return
    }
    if (type$.prototype instanceof md_boolean && typeof value$ === "boolean") return
    if (type$.prototype instanceof md_string && typeof value$ === "string") {
        if (type$.adjust_value$(value$) !== value$) throw new Error(`Choice text exceeds ${type$.name}`)
        return
    }
    if (type$.prototype instanceof md_number && typeof value$ === "number" && Number.isFinite(value$)) {
        if (type$.adjust_value$(value$) !== value$) throw new Error(`Choice number exceeds ${type$.name}`)
        return
    }
    if (type$.prototype instanceof md_temporal && value$ instanceof Date && Number.isFinite(value$.getTime())) {
        if ((type$.adjust_value$(value$) as Date).getTime() !== value$.getTime()) throw new Error(`Choice date exceeds ${type$.name}`)
        return
    }
    throw new Error(`Incompatible choice value for ${type$.name}`)
}

export function choiceSourceType$(field$: attr_field): Md_root {
    const type$ = field$.value_type$
    const result$ = field$ instanceof attr_collection_list ? type$?.fields_$.value$?.value_type$ : type$
    if (!result$) throw new Error("Choice source has no value type")
    return result$
}

export function choiceTypeAssignable$(source$: Md_root, target$: Md_root): boolean {
    if (source$.prototype instanceof md_union || target$.prototype instanceof md_union) return false
    if (source$ === target$ || target$.prototype.isPrototypeOf(source$.prototype)) return true
    return [md_boolean, md_number, md_string, md_temporal].some(type$ => (source$ === type$ || source$.prototype instanceof type$) && (target$ === type$ || target$.prototype instanceof type$))
}

export function validateChoicePolicy$(policy$: ChoicePolicy$, owner$?: Md_root) {
    const {fixed$, links$} = effectiveChoicePolicy$(policy$)
    if ((fixed$.length || links$.length) && (policy$ as attr_field).value_type$?.prototype instanceof md_union) throw new Error("Choice policies on union fields are not supported")
    const fixedKeys$ = new Set<string>(), linkKeys$ = new Set<string>()
    for (const entry$ of fixed$) {
        const key$ = choiceParameterKey$(entry$.parameter$)
        if (fixedKeys$.has(key$)) throw new Error(`Duplicate choice parameter: ${choiceParameterName$(entry$.parameter$)}`)
        fixedKeys$.add(key$)
        const type$ = choiceParameterType$(entry$.parameter$)
        const values$ = entry$.list$ ? entry$.values$ : [entry$.value$]
        if (values$.length > 256) throw new Error("Choice parameter list exceeds 256 values")
        for (const value$ of values$) validateChoiceValue$(type$, value$)
    }
    for (const link$ of links$) {
        const key$ = choiceParameterKey$(link$.parameter$)
        if (linkKeys$.has(key$)) throw new Error(`Duplicate choice link: ${choiceParameterName$(link$.parameter$)}`)
        linkKeys$.add(key$)
        if (!["Local", "Root", "Form"].includes((link$.scope$ || "Local")) || !["Clear", "DontChange"].includes((link$.change_mode$ || "Clear"))) throw new Error("Invalid choice link scope or change mode")
        if (choiceRuntimeSourcePath$(link$)) {
            if (owner$) throw new Error("Attribute choice links require metadata paths; form paths are resolved by the form field")
            continue
        }
        const source$ = choicePathLeaf$(link$.source$ as ChoicePathInput$)
        if (!choiceTypeAssignable$(choiceSourceType$(source$), choiceParameterType$(link$.parameter$))) throw new Error(`Incompatible choice link: ${choiceParameterName$(link$.parameter$)}`)
        const fallback$ = fixed$.find(fixed$ => choiceParameterKey$(fixed$.parameter$) === key$)
        if (fallback$ && choiceParameterType$(fallback$.parameter$) !== choiceParameterType$(link$.parameter$)) throw new Error(`Choice fallback type mismatch: ${choiceParameterName$(link$.parameter$)}`)
        if (owner$ && (link$.scope$ || "Local") === "Local" && (link$.source$ as ChoicePathInput$).root_type$ !== owner$) throw new Error(`Choice source must belong to ${owner$.name}`)
    }
}

export function readChoicePath$(path$: ChoicePathInput$, source$: object, type$?: Md_root): unknown {
    if ((type$ ?? (source$ as md_object).metadata_$) !== path$.root_type$) throw new Error(`Choice context ${path$.root_type$.name} is unavailable`)
    let value$: unknown = source$
    const names$ = choicePathNames$(path$)
    for (let index$ = 0; index$ < names$.length; index$++) {
        if (value$ === null) return null
        if (!value$ || typeof value$ !== "object" || isRef$(value$)) throw new Error("Choice source requires an available embedded object; reference loading is not implicit")
        if (value$ instanceof md_persistent) {
            const owner$ = value$.metadata_$
            const field$ = owner$.fields_$[names$[index$] as keyof typeof owner$.fields_$]
            if (field$ && !fieldAppliesToObject$(field$, owner$, objectIsFolder$(value$))) return null
        }
        value$ = Reflect.get(value$, names$[index$])
        if (value$ === undefined) throw new Error(`Choice source field is unavailable: ${names$[index$]}`)
    }
    return value$
}

export function resolveChoiceParameters$(policy$: ReturnType<typeof effectiveChoicePolicy$>, occurrence$: ChoiceOccurrence$): EffectiveChoiceParameter$[] {
    const result$ = new Map<string, EffectiveChoiceParameter$>()
    for (const fixed$ of policy$.fixed$) result$.set(choiceParameterKey$(fixed$.parameter$), {
        parameter$: fixed$.parameter$, list$: fixed$.list$ === true,
        values$: fixed$.list$ ? fixed$.values$ : [fixed$.value$],
    })
    for (const link$ of policy$.links$) {
        const source$ = (link$.scope$ || "Local") === "Local" ? occurrence$.local$ : (link$.scope$ || "Local") === "Root" ? occurrence$.root$ : occurrence$.form$
        const runtimePath$ = choiceRuntimeSourcePath$(link$)
        const value$ = runtimePath$
            ? occurrence$.read_runtime_source_$ ? occurrence$.read_runtime_source_$(runtimePath$) : (() => {throw new Error("A form path requires its form field context")})()
            : readChoicePath$(link$.source$ as ChoicePathInput$, source$, (link$.scope$ || "Local") === "Form" ? occurrence$.form_type$ : (link$.scope$ || "Local") === "Local" ? occurrence$.local_type$ : undefined)
        const key$ = choiceParameterKey$(link$.parameter$)
        if (value$ == null || !choiceValueIsFilled$(value$) && result$.has(key$)) continue
        const list$ = value$ instanceof Tree || Array.isArray(value$)
        result$.set(key$, {parameter$: link$.parameter$, list$, values$: value$ instanceof Tree
            ? [...value$].map(row$ => Reflect.get(row$, Object.keys({value$: 1})[0])) : Array.isArray(value$) ? value$ : [value$]})
    }
    for (const result of result$.values()) {
        if (result.values$.length > 256) throw new Error("Choice parameter list exceeds 256 values")
        for (const value$ of result.values$) validateChoiceValue$(choiceParameterType$(result.parameter$), value$)
    }
    return [...result$.values()]
}

export function choiceParametersToWire$(parameters$: readonly EffectiveChoiceParameter$[]): ChoiceWireParameter$[] {
    return parameters$.map(({parameter$, list$, values$}) => ({
        name: choiceParameterName$(parameter$), type: choiceParameterType$(parameter$).code$, list: list$,
        ...parameter$.field$?.root_type$ ? {
            target: parameter$.field$.root_type$.code$,
            path: metadataPathToJSON$(choicePathResolved$(parameter$.field$), parameter$.field$.root_type$) as number[],
        } : {},
        values: values$.map(value$ => choiceParameterValueWire$(value$)),
    }))
}

function choiceParameterValueWire$(value$: unknown): unknown {
    const normalized$ = sys_any_scalar_ref_union.adjust_value$(value$)
    if (normalized$ === null) return null
    if (isRef$(normalized$)) return [0, normalized$.ref_guid_$]
    if (typeof normalized$ === "boolean") return [1, normalized$ ? 1 : 0]
    if (typeof normalized$ === "number") return [2, normalized$]
    if (typeof normalized$ === "string") return [3, normalized$]
    if (normalized$ instanceof Date) return [4, normalized$.toISOString()]
    throw new Error("Unsupported choice value")
}

export function matchesChoiceParameters$(candidate$: unknown, type$: Md_root, parameters$: readonly EffectiveChoiceParameter$[]): boolean {
    for (const {parameter$, values$} of parameters$) {
        if (!parameter$.field$?.root_type$ || parameter$.field$.root_type$ !== type$) continue
        if (!(candidate$ instanceof md_object) && !isRef$(candidate$)) return false
        // Registered local references carry their available predefined object projection.
        let value$: unknown = candidate$
        for (const name$ of choicePathNames$(parameter$.field$)) {
            if (value$ == null || typeof value$ !== "object") throw new Error("Local choice field is unavailable")
            value$ = Reflect.get(value$, name$)
        }
        if (!values$.some(expected$ => value$ instanceof Date && expected$ instanceof Date
            ? value$.getTime() === expected$.getTime() : typeof value$ === "string" && typeof expected$ === "string"
                ? value$.replace(/ +$/u, "").toLocaleLowerCase("en-US") === expected$.replace(/ +$/u, "").toLocaleLowerCase("en-US") : Object.is(value$, expected$))) return false
    }
    return true
}

/** Clear only fields in the edited occurrence; it does not traverse embedded objects or rows. */
export function clearLinkedChoices$(object$: md_object, sourceName$: string, override$: (name$: string, field$: attr_field) => ChoicePolicy$ | undefined, ownerType$: Md_root = object$.metadata_$,
    matchesRuntimeSource$?: (link$: ChoiceLinkInput$, sourceName$: string) => boolean): boolean {
    let changed$ = false
    const queue$ = [sourceName$], visited$ = new Set<string>()
    while (queue$.length) {
        const source$ = queue$.shift()!
        if (visited$.has(source$)) continue
        visited$.add(source$)
        for (const field$ of valuesIncludingInherited(ownerType$.fields_$)) {
            if (!(field$ instanceof attr_ref) && !(field$ instanceof attr_standard && field$.value_type$?.prototype instanceof md_persistent)) continue
            const {links$} = effectiveChoicePolicy$(field$, override$(field$.name$, field$))
            if (!links$.some(link$ => (link$.change_mode$ || "Clear") === "Clear" && (choiceRuntimeSourcePath$(link$)
                ? matchesRuntimeSource$?.(link$, source$)
                : (link$.scope$ || "Local") === "Local" && (link$.source$ as ChoicePathInput$).root_type$ === ownerType$ && choicePathNames$(link$.source$ as ChoicePathInput$).length === 1 && choicePathNames$(link$.source$ as ChoicePathInput$)[0] === source$))) continue
            const empty$ = field$.value_type$!.empty_value_$
            if (Object.is(Reflect.get(object$, field$.name$), empty$)) continue
            Reflect.set(object$, field$.name$, empty$)
            changed$ = true
            queue$.push(field$.name$)
        }
    }
    return changed$
}

export function choicePathResolved$(path$: ChoicePathInput$) {
    if (!path$.root_type$ || !(path$.root_type$.prototype instanceof md_object)) throw new Error("Choice path requires an object class")
    return metadataPathFromJSON$(path$.path$, path$.root_type$, "Choice path")
}
export function choicePathNames$(path$: ChoicePathInput$) { return metadataPathParts$(choicePathResolved$(path$))! }
export function choicePathLeaf$(path$: ChoicePathInput$): attr_field {
    let type$ = path$.root_type$, field$: attr_field | undefined
    for (const name$ of choicePathNames$(path$)) {
        field$ = type$.fields_$[name$ as keyof typeof type$.fields_$]
        if (!field$?.value_type$) throw new Error(`Unavailable choice path ${type$.name}.${name$}`)
        type$ = field$.value_type$
    }
    return field$!
}
export function choiceParameterName$(parameter$: ChoiceTargetInput$) {
    return parameter$.name$ || (parameter$.field$?.root_type$ ? `Filter.${choicePathNames$(parameter$.field$).join(".")}` : "")
}
export function choiceParameterType$(parameter$: ChoiceTargetInput$): Md_root {
    const type$ = parameter$.field$?.root_type$ ? choicePathLeaf$(parameter$.field$).value_type$ : parameter$.value_type$
    if (!choiceParameterName$(parameter$).trim() || !type$) throw new Error("Choice parameter needs a name and a value type")
    if (![md_persistent, md_boolean, md_number, md_string, md_temporal].some(base$ => type$.prototype instanceof base$)) throw new Error(`Unsupported choice parameter type: ${type$.name}`)
    return type$
}
