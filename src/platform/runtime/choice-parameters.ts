import {metadataPathFromParts$, metadataPathParts$} from "src/platform/metadata/metadata-path";
import type {ChoiceFixedInput$, ChoiceLinkInput$, ChoicePathInput$, ChoiceTargetInput$} from "src/platform/types/choice-parameters";
import {attr_collection_list, attr_memory, attr_memory_union, attr_persistent, attr_ref, attr_ref_union, attr_scalar_ref_union, attr_standard, attr_table, attr_tree, isEmptyUuidValue$, md_boolean, md_independent_info_register, md_number, md_object, md_persistent, md_string, md_temporal, md_memory_union, md_ref_union, md_scalar_ref_union, sys_any_scalar_ref_union, sys_ui_characteristic_value_draft, sys_uuid, type attr_field, type Md_root} from "src/platform/metadata/metadata";
import {expandUnionMemberTypes$} from "src/platform/metadata/reference-family";
import {isSubtype$} from "src/platform/core/utils";
import {getProxyPrototype, valuesIncludingInherited} from "src/platform/core/helpers";
import {isRef$, strictPersistentGuidForType$} from "src/platform/runtime/impl-ref";
import {BlobValue$} from "src/platform/runtime/impl-blob";
import {metadataTypeRoot$, metadataPathToJSON$, metadataPathFromJSON$} from "src/platform/metadata/impl-attr";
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
    readonly runtime_source_type_$?: (path$: readonly string[]) => Md_root | undefined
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

/** A modal edits its row copy, while authored form paths continue to point at the owning form. */
export function rowEditorChoiceLink$(link$: ChoiceLinkInput$, rowType$: Md_root): ChoiceLinkInput$ {
    const path$ = choiceRuntimeSourcePath$(link$)
    if (!path$?.length) return link$
    if (path$[0] in {row$: 1}) return {...link$, scope$: "Local", source$: {root_type$: rowType$, path$: metadataPathFromParts$(path$.slice(1))}}
    const owner$ = (getProxyPrototype(PROXY_PATH) as {owner_form_$: Record<string, any>}).owner_form_$
    return {...link$, source$: path$.reduce((value$, key$) => value$[key$], owner$)}
}

export function choiceValueIsFilled$(value$: unknown, type$?: Md_root | null): boolean {
    if (value$ == null || isEmptyUuidValue$(value$, type$)) return false
    if (typeof value$ === "boolean") return true
    if (typeof value$ === "number") return value$ !== 0
    if (typeof value$ === "string") return value$.trim().length > 0
    if (value$ instanceof BlobValue$) return value$.changed$ ? value$.pending_data$ != null : value$.version$ > 0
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

export function choiceUnionType$(type$: Md_root | null | undefined): type$ is typeof md_ref_union | typeof md_scalar_ref_union {
    return isSubtype$(type$, md_ref_union) || isSubtype$(type$, md_scalar_ref_union)
}

/** Explicit choice rows keep their authored values. A UUID field stores its canonical spelling. */
export function choiceValueMatchesField$(option$: unknown, stored$: unknown, type$?: Md_root | null): boolean {
    if (Object.is(option$, stored$)) return true
    const stringType$ = isSubtype$(type$, md_scalar_ref_union) ? type$.type_string_$ : type$
    return stringType$ === sys_uuid && typeof stored$ === "string" && typeof option$ === "string" &&
        (option$ === "" || option$.length === 36 && sys_uuid.pattern_$.test(option$)) &&
        sys_uuid.adjust_value$(option$) === stored$
}

function choiceValueBranch$(type$: Md_root, value$: unknown, root$?: Md_root): Md_root | undefined {
    const union$ = choiceUnionType$(type$)
    const members$ = union$ ? expandUnionMemberTypes$(type$, root$, isRef$(value$) ? value$.metadata_$ : undefined) : [type$]
    return members$.find(member$ => isRef$(value$) ? (union$ ? value$.metadata_$ === member$ : isSubtype$(value$.metadata_$, member$))
        : typeof value$ === "boolean" ? isSubtype$(member$, md_boolean)
        : typeof value$ === "number" ? isSubtype$(member$, md_number)
        : typeof value$ === "string" ? isSubtype$(member$, md_string)
        : value$ instanceof Date && isSubtype$(member$, md_temporal))
}

export function validateChoiceValue$(type$: Md_root, value$: unknown, root$?: Md_root): void {
    if (choiceUnionType$(type$)) {
        if (value$ === null) return
        const branch$ = choiceValueBranch$(type$, value$, root$)
        if (!branch$) throw new Error(`Incompatible choice value for ${type$.name}`)
        return validateChoiceValue$(branch$, value$, root$)
    }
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

export function choiceTypeAssignable$(source$: Md_root, target$: Md_root, root$?: Md_root): boolean {
    if (isSubtype$(source$, md_memory_union) || isSubtype$(target$, md_memory_union)) return false
    if (choiceUnionType$(source$)) return expandUnionMemberTypes$(source$, root$, target$).some(member$ => choiceTypeAssignable$(member$, target$, root$))
    if (choiceUnionType$(target$)) {
        const members$ = expandUnionMemberTypes$(target$, root$, source$)
        return isSubtype$(source$, md_persistent) ? members$.includes(source$) : members$.some(member$ => choiceTypeAssignable$(source$, member$, root$))
    }
    if (source$ === target$ || target$.prototype.isPrototypeOf(source$.prototype)) return true
    return [md_boolean, md_number, md_string, md_temporal].some(type$ => (source$ === type$ || source$.prototype instanceof type$) && (target$ === type$ || target$.prototype instanceof type$))
}

export function validateChoicePolicy$(policy$: ChoicePolicy$, owner$?: Md_root) {
    const {fixed$, links$} = effectiveChoicePolicy$(policy$)
    if (!fixed$.length && !links$.length) return
    if (isSubtype$((policy$ as attr_field).value_type$, md_memory_union)) throw new Error("Choice policies require a reference or scalar field")
    const root$ = owner$ && metadataTypeRoot$(owner$)
    const fixedKeys$ = new Set<string>(), linkKeys$ = new Set<string>()
    for (const entry$ of fixed$) {
        const key$ = choiceParameterKey$(entry$.parameter$)
        if (fixedKeys$.has(key$)) throw new Error(`Duplicate choice parameter: ${choiceParameterName$(entry$.parameter$)}`)
        fixedKeys$.add(key$)
        const type$ = choiceParameterType$(entry$.parameter$)
        const values$ = entry$.list$ ? entry$.values$ : [entry$.value$]
        if (values$.length > 256) throw new Error("Choice parameter list exceeds 256 values")
        for (const value$ of values$) validateChoiceValue$(type$, value$, root$)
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
        if (!choiceTypeAssignable$(choiceSourceType$(source$), choiceParameterType$(link$.parameter$), root$ ?? metadataTypeRoot$((link$.source$ as ChoicePathInput$).root_type$))) throw new Error(`Incompatible choice link: ${choiceParameterName$(link$.parameter$)}`)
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
        if (value$ == null || result$.has(key$) && !choiceValueIsFilled$(value$, choiceParameterType$(link$.parameter$))) continue
        const list$ = value$ instanceof Tree || Array.isArray(value$)
        const target$ = choiceParameterType$(link$.parameter$)
        const sourceType$ = runtimePath$ ? occurrence$.runtime_source_type_$?.(runtimePath$) : choiceSourceType$(choicePathLeaf$(link$.source$ as ChoicePathInput$))
        let values$ = value$ instanceof Tree ? [...value$].map(row$ => Reflect.get(row$, Object.keys({value$: 1})[0])) : Array.isArray(value$) ? value$ : [value$]
        if (choiceUnionType$(sourceType$)) {
            values$ = values$.filter(entry$ => choiceValueBranch$(target$, entry$, metadataTypeRoot$(occurrence$.form_type$)))
            if (!values$.length) continue
        }
        result$.set(key$, {parameter$: link$.parameter$, list$, values$})
    }
    for (const result of result$.values()) {
        if (result.values$.length > 256) throw new Error("Choice parameter list exceeds 256 values")
        for (const value$ of result.values$) validateChoiceValue$(choiceParameterType$(result.parameter$), value$, metadataTypeRoot$(occurrence$.form_type$))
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

type CascadeContext$ = {
    root$?: md_object
    form$?: md_object
    runtime_owner_$?: (path$: readonly string[], local$: md_object) => unknown
    cleared_$?: (object$: md_object, field$: attr_field, topField$?: attr_field) => void
}

/** Walk owned data only. Each row has its own Local scope, even when rows share metadata. */
export function clearLinkedChoices$(object$: md_object, sourceName$: string,
    override$: (name$: string, field$: attr_field, local$: md_object) => ChoicePolicy$ | undefined,
    ownerType$: Md_root = object$.metadata_$, context$: CascadeContext$ = {}): boolean {
    type Occurrence$ = {object$: md_object, type$: Md_root, topField$?: attr_field}
    const start$ = {object$, type$: ownerType$}
    const queue$: {source$: Occurrence$, name$: string}[] = [{source$: start$, name$: sourceName$}]
    const visited$ = new Map<md_object, Set<string>>()
    let descendants$: Occurrence$[] | undefined
    let changed$ = false
    function collect$() {
        const result$: Occurrence$[] = [], seen$ = new Set<md_object>()
        function visit$(local$: md_object, type$: Md_root, topField$?: attr_field) {
            if (seen$.has(local$)) return
            seen$.add(local$)
            result$.push({object$: local$, type$, topField$})
            for (const field$ of valuesIncludingInherited(type$.fields_$)) {
                const top$ = topField$ ?? (local$ === context$.form$ ? field$ : undefined)
                if (field$ instanceof attr_table || field$ instanceof attr_tree) {
                    const rows$ = Reflect.get(local$, field$.name$)
                    if (rows$ instanceof Tree) for (const row$ of rows$.iterate(true)) visit$(row$ as unknown as md_object, field$.value_type$, top$)
                } else if (field$ instanceof attr_memory || field$ instanceof attr_memory_union ||
                    local$ === context$.form$ && field$ instanceof attr_persistent) {
                    const child$ = Reflect.get(local$, field$.name$)
                    if (child$ instanceof md_object) visit$(child$, child$.metadata_$, top$)
                }
            }
        }
        visit$(object$, ownerType$)
        if (object$ === context$.form$ && context$.root$) visit$(context$.root$, context$.root$.metadata_$)
        return result$
    }
    for (const {source$, name$} of queue$) {
        let fields$ = visited$.get(source$.object$)
        if (!fields$) visited$.set(source$.object$, fields$ = new Set())
        if (fields$.has(name$)) continue
        fields$.add(name$)
        const rootChange$ = source$.object$ === context$.root$, formChange$ = source$.object$ === context$.form$
        const occurrences$ = rootChange$ || formChange$ ? descendants$ ??= collect$() : [source$]
        for (const target$ of occurrences$) {
            for (const field$ of valuesIncludingInherited(target$.type$.fields_$)) {
                if (!(field$ instanceof attr_ref || field$ instanceof attr_ref_union || field$ instanceof attr_scalar_ref_union ||
                    field$ instanceof attr_standard && (isSubtype$(field$.value_type$, md_persistent) || choiceUnionType$(field$.value_type$)))) continue
                const links$ = effectiveChoicePolicy$(field$, override$(field$.name$, field$, target$.object$)).links$
                const matches$ = links$.some(link$ => {
                    if (link$.change_mode$ === "DontChange") return false
                    const runtimePath$ = choiceRuntimeSourcePath$(link$)
                    if (runtimePath$) return runtimePath$.at(-1) === name$ && context$.runtime_owner_$?.(runtimePath$, target$.object$) === source$.object$
                    const path$ = link$.source$ as ChoicePathInput$
                    if (path$.root_type$ !== source$.type$) return false
                    const names$ = choicePathNames$(path$)
                    if (names$.length !== 1 || names$[0] !== name$) return false
                    if (link$.scope$ === "Root") return rootChange$
                    if (link$.scope$ === "Form") return formChange$
                    return target$.object$ === source$.object$
                })
                if (!matches$) continue
                const empty$ = field$.value_type$!.empty_value_$
                if (Object.is(Reflect.get(target$.object$, field$.name$), empty$)) continue
                Reflect.set(target$.object$, field$.name$, empty$)
                queue$.push({source$: target$, name$: field$.name$})
                context$.cleared_$?.(target$.object$, field$, target$.topField$)
                changed$ = true
            }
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
    if (!choiceUnionType$(type$) && ![md_persistent, md_boolean, md_number, md_string, md_temporal].some(base$ => type$.prototype instanceof base$)) throw new Error(`Unsupported choice parameter type: ${type$.name}`)
    return type$
}
