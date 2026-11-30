import type {ChoiceFixedInput$, ChoiceLinkInput$, ChoiceTargetInput$} from "src/platform/types/choice-parameters";
import {md_root, md_object, md_persistent, md_scalars, attr_type, attr_unknown, attr_memory, attr_scalar, attr_scalar_ref_union, attr_scalar_ref_union_list, sys_string, sys_bool, sys_any_scalar_ref_union, registerType, type Md_root, type attr_field, type Sys_any_scalar_ref_union} from "src/platform/metadata/metadata";
import {assertMdJsonModeAvailable$, isMdTsSourceMode$, requireMdTsSourceContext$, type MdTsSourceContext$, type MdJsonMode, type MdModelClassSpec, type SpecStatic, type SpecFields, type U} from "src/platform/types/types";
import type {DollarKey} from "src/platform/core/constants";
import type {attr_list_wrapper} from "src/platform/metadata/tree-wrappers";
import {metadataPathFromJSON$, metadataPathToJSON$} from "src/platform/metadata/impl-attr";
import {metadataPathParts$} from "src/platform/metadata/metadata-path";
export type Sys_choice_path = typeof sys_choice_path
export class sys_choice_path extends md_object {
    declare root_type$: Md_root
    declare path$: unknown

    resolved_$() {
        if (!this.root_type$ || !(this.root_type$.prototype instanceof md_object)) throw new Error("Choice path requires an object class")
        const resolved$ = metadataPathFromJSON$(this.path$, this.root_type$, "Choice path")
        if (this.path$ !== resolved$) this.path$ = resolved$
        return resolved$
    }
    names_$() { return metadataPathParts$(this.resolved_$())! }
    override toString() { return this.root_type$ ? `${this.root_type$.description$ || this.root_type$.name}: ${this.names_$().join(".")}` : "" }
    leaf_$() {
        let type$ = this.root_type$
        let field$: attr_field | undefined
        for (const name$ of this.names_$()) {
            field$ = type$.fields_$[name$ as DollarKey]
            if (!field$?.value_type$) throw new Error(`Unavailable choice path ${type$.name}.${name$}`)
            type$ = field$.value_type$
        }
        return field$!
    }
    override toJSON(mode?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
        assertMdJsonModeAvailable$(mode)
        if (isMdTsSourceMode$(mode)) requireMdTsSourceContext$(context$)
        if (!this.root_type$ && this.path$ == null) return isMdTsSourceMode$(mode) ? "{}" : {}
        const resolved$ = this.resolved_$()
        if (isMdTsSourceMode$(mode)) return `{root_type$: ${requireMdTsSourceContext$(context$).metadataClassSourceName$(this.root_type$)}, path$: ${metadataPathToJSON$(resolved$, this.root_type$, mode, context$)}}`
        return mode === "0"
            ? {1: this.root_type$.code$, 2: metadataPathToJSON$(resolved$, this.root_type$)}
            : {root_type$: this.root_type$.code$, path$: metadataPathToJSON$(resolved$, this.root_type$)}
    }
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1420, description$: "Choice field path"} satisfies SpecStatic<Sys_choice_path>),
        instanceFields$: () => ({
            root_type$: {role: attr_type, type: md_object, code$: 1, description$: "Object class"},
            path$: {role: attr_unknown, type: null, code$: 2, description$: "Field path"},
        } satisfies SpecFields<Sys_choice_path>),
    } satisfies MdModelClassSpec<Sys_choice_path>)
}

export type Sys_choice_target = typeof sys_choice_target
export class sys_choice_target extends md_object {
    declare name$: string
    declare field$: sys_choice_path
    declare value_type$: Md_root | null
    parameter_name_$() { return this.name$ || (this.field$?.root_type$ ? `Filter.${this.field$.names_$().join(".")}` : "") }
    override toString() { return this.parameter_name_$() }

    type_$() {
        const type$ = this.field$?.root_type$ ? this.field$.leaf_$().value_type$ : this.value_type$
        if (!this.parameter_name_$().trim() || !type$) throw new Error("Choice parameter needs a name and a value type")
        if (!(type$.prototype instanceof md_persistent) && !(type$.prototype instanceof md_scalars)) throw new Error(`Unsupported choice parameter type: ${type$.name}`)
        return type$
    }
    override toJSON(mode?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
        assertMdJsonModeAvailable$(mode)
        if (isMdTsSourceMode$(mode)) requireMdTsSourceContext$(context$)
        this.type_$()
        if (isMdTsSourceMode$(mode)) return this.field$?.root_type$
            ? `{${this.name$ ? `name$: ${JSON.stringify(this.name$)}, ` : ""}field$: ${this.field$.toJSON(mode, context$)}}`
            : `{name$: ${JSON.stringify(this.name$)}, value_type$: ${requireMdTsSourceContext$(context$).metadataClassSourceName$(this.value_type$!)}}`
        return super.toJSON(mode, context$)
    }
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1421, description$: "Choice parameter"} satisfies SpecStatic<Sys_choice_target>),
        instanceFields$: () => ({
            name$: {role: attr_scalar, type: sys_string, code$: 1, description$: "Parameter"},
            field$: {role: attr_memory, type: sys_choice_path, code$: 2, description$: "Filter field"},
            value_type$: {role: attr_type, type: md_root, code$: 3, description$: "Value type"},
        } satisfies SpecFields<Sys_choice_target>),
    } satisfies MdModelClassSpec<Sys_choice_target>)
}

export type Sys_choice_parameter = typeof sys_choice_parameter
export class sys_choice_parameter extends md_object {
    declare parameter$: sys_choice_target
    declare value$: U<Sys_any_scalar_ref_union>
    declare values$: attr_list_wrapper<Sys_any_scalar_ref_union>
    declare list$: boolean
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1422, description$: "Choice parameter value"} satisfies SpecStatic<Sys_choice_parameter>),
        instanceFields$: () => ({
            parameter$: {role: attr_memory, type: sys_choice_target, code$: 1, description$: "Parameter"},
            value$: {role: attr_scalar_ref_union, type: sys_any_scalar_ref_union, code$: 2, description$: "Value"},
            values$: {role: attr_scalar_ref_union_list, type: sys_any_scalar_ref_union, code$: 3, description$: "Values"},
            list$: {role: attr_scalar, type: sys_bool, code$: 4, description$: "List"},
        } satisfies SpecFields<Sys_choice_parameter>),
    } satisfies MdModelClassSpec<Sys_choice_parameter>)
}

export type Sys_choice_parameter_link = typeof sys_choice_parameter_link
export class sys_choice_parameter_link extends md_object {
    declare parameter$: sys_choice_target
    declare source$: sys_choice_path
    declare scope$: "Local" | "Root" | "Form"
    declare change_mode$: "Clear" | "DontChange"

    scope_$() { return this.scope$ || "Local" }
    change_mode_$() { return this.change_mode$ || "Clear" }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1423, description$: "Choice parameter link"} satisfies SpecStatic<Sys_choice_parameter_link>),
        instanceFields$: () => ({
            parameter$: {role: attr_memory, type: sys_choice_target, code$: 1, description$: "Parameter"},
            source$: {role: attr_memory, type: sys_choice_path, code$: 2, description$: "Source path"},
            scope$: {role: attr_scalar, type: sys_string, code$: 3, description$: "Source scope"},
            change_mode$: {role: attr_scalar, type: sys_string, code$: 4, description$: "Value change"},
        } satisfies SpecFields<Sys_choice_parameter_link>),
    } satisfies MdModelClassSpec<Sys_choice_parameter_link>)
}


function choiceTargetFromDraft$(target$: sys_choice_target): ChoiceTargetInput$ {
    return target$.field$?.root_type$
        ? {field$: {root_type$: target$.field$.root_type$, path$: target$.field$.resolved_$()}, ...target$.name$ ? {name$: target$.name$} : {}}
        : {name$: target$.name$, value_type$: target$.value_type$!}
}
export function choicePolicyFromDraft$(draft$: {choice_parameters$: Iterable<sys_choice_parameter>, choice_parameter_links$: Iterable<sys_choice_parameter_link>}) {
    return {
        choice_parameters$: [...draft$.choice_parameters$].map((row$): ChoiceFixedInput$ => ({parameter$: choiceTargetFromDraft$(row$.parameter$),
            ...row$.list$ ? {list$: true, values$: [...row$.values$].map(value$ => value$.value$)} : {value$: row$.value$}})),
        choice_parameter_links$: [...draft$.choice_parameter_links$].map((row$): ChoiceLinkInput$ => ({parameter$: choiceTargetFromDraft$(row$.parameter$),
            source$: {root_type$: row$.source$.root_type$, path$: row$.source$.resolved_$()}, scope$: row$.scope_$(), change_mode$: row$.change_mode_$()})),
    }
}
export function choicePolicyToTs$(value$: unknown, links$: boolean, context$: MdTsSourceContext$): string {
    if (!Array.isArray(value$)) throw new Error("Choice policy must be an array")
    return `[${value$.map(entry$ => (links$ ? sys_choice_parameter_link.adjust_value$(entry$) : sys_choice_parameter.adjust_value$(entry$)).toJSON("TS", context$)).join(", ")}]`
}
