import type {MdTsSourceContext$, MdJsonMode, MdModelClassSpec, MdNewResult, SpecFields, SpecStatic, SpecStaticValues, SpecValues, U} from "src/platform/types/types"
import {metadataResolutionRoot$, metadataTypeRoot$} from "src/platform/metadata/impl-attr"
import {STORE_PATH} from "src/platform/core/constants"
import type {Guid} from "src/platform/core/constants"
import {
    attr_memory,
    attr_persistent,
    attr_ref,
    attr_ref_list,
    attr_ref_union,
    attr_ref_union_list,
    attr_scalar,
    attr_scalar_list,
    attr_scalar_ref_union,
    attr_scalar_ref_union_list,
    attr_standard,
    attr_table,
    attr_tree,
    attr_type,
    attr_type_list,
    md_catalog,
    md_enum,
    md_memory_object,
    md_object,
    md_number,
    isSharedScalar$,
    md_root,
    attr_unknown,
    type Md_object,
    type Md_persistent,
    type Md_root,
    md_persistent,
    registerType,
    sys_bool,
    sys_enum,
    sys_integer,
    sys_any_scalar_ref_union,
    sys_any_number,
    sys_multi_line_text,
    sys_string,
    sys_string100,
    sys_temporal_kind,
} from "src/platform/metadata/metadata"
import type {Attr_list_value, attr_list_wrapper, attr_table_wrapper, attr_tree_wrapper} from "src/platform/metadata/tree-wrappers"
import {isRef$, type Ref} from "src/platform/runtime/impl-ref"
import {
    q_available_field,
    q_data_parameter_values,
    q_parameter,
    q_parameter_value,
    q_field,
    q_filter,
    q_order,
    q_schema_data_set_fields$items,
    q_schema_parameter,
    q_settings,
} from "src/platform/query/query-metadata"

export function customQueryParameterWire$(type$: Md_root | null | undefined, value$: q_parameter_value["value$"]): unknown {
    if (isSharedScalar$(type$)) return [4, type$.adjust_value$(value$).toJSON("0")]
    if (type$?.prototype instanceof md_number && typeof value$ === "string" && /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/iu.test(value$))
        return [2, Number(value$)]
    return q_parameter_value.fields_$.value$.valueToJSON$(value$, "0")
}

type DynamicViewResultFieldName$<Field$> = Field$ extends {
    readonly field$: infer Name$ extends string
} ? Name$ : never

type DynamicViewSourceFieldName$<Field$> = Field$ extends {
    readonly source_field$: infer Name$ extends string
} ? Name$ : DynamicViewResultFieldName$<Field$>

type DynamicViewSourceType$<Definition$, Field$> = Field$ extends {
    readonly source_type$: infer SourceType$ extends Md_root
} ? SourceType$ : Definition$ extends {
    readonly main_table$: infer MainTable$ extends Md_root
} ? MainTable$ : never

type DynamicViewSourceValue$<Definition$, Field$> =
    DynamicViewSourceType$<Definition$, Field$> extends infer SourceType$ extends Md_root
        ? DynamicViewSourceFieldName$<Field$> extends infer Name$ extends keyof InstanceType<SourceType$>
            ? InstanceType<SourceType$>[Name$]
            : never
        : never

type DynamicViewDeclaredValue$<Role$, Type$ extends Md_root> =
    Role$ extends typeof attr_type ? Md_root :
    Role$ extends typeof attr_type_list ? Md_root[] :
    Role$ extends typeof attr_ref ? Type$ extends Md_persistent ? Ref<InstanceType<Type$>> : never :
    Role$ extends typeof attr_ref_list ? Type$ extends Md_persistent ? Ref<InstanceType<Type$>>[] : never :
    Role$ extends typeof attr_scalar_list ? Attr_list_value<Type$>[] :
    Role$ extends typeof attr_ref_union_list | typeof attr_scalar_ref_union_list ? MdNewResult<Type$>[] :
    Role$ extends typeof attr_table ? MdNewResult<Type$>[] :
    Role$ extends typeof attr_memory | typeof attr_persistent |
        typeof attr_ref_union | typeof attr_scalar_ref_union ? MdNewResult<Type$> :
    Attr_list_value<Type$>

type DynamicViewFieldValue$<Definition$, Field$> = Field$ extends {
    readonly value_role$: infer Role$
    readonly value_type$: infer Type$ extends Md_root
} ? DynamicViewDeclaredValue$<Role$, Type$> : DynamicViewSourceValue$<Definition$, Field$>

type DynamicViewCustomResultRow<Definition$, Fields$ extends readonly unknown[]> = {
    readonly [Field$ in Fields$[number] as Field$ extends {
        readonly field$: {readonly field$: infer Name$ extends string}
    } ? Name$ : never]: Field$ extends {readonly field$: infer SchemaField$}
        ? DynamicViewFieldValue$<Definition$, SchemaField$>
        : never
}

type DynamicViewMainTableResultRow<MainTable$ extends Md_object> = {
    readonly [Field$ in keyof InstanceType<MainTable$> as Field$ extends `${string}$`
        ? Field$ extends "metadata_$" | "ref_guid_$" | "ref_target_$"
            ? never
            : Extract<InstanceType<MainTable$>[Field$], (...args$: any[]) => unknown> extends never
                ? Field$
                : never
        : never]: InstanceType<MainTable$>[Field$]
}

export type DynamicViewResultRow<Definition$> = (Definition$ extends {
    readonly custom_query$: true
    readonly fields$: infer Fields$ extends readonly unknown[]
} ? DynamicViewCustomResultRow<Definition$, Fields$> : Definition$ extends {
    readonly main_table$: infer MainTable$ extends Md_object
} ? DynamicViewMainTableResultRow<MainTable$> : Record<never, never>) &
    (Definition$ extends {readonly main_table$: Md_persistent}
        ? {readonly presentation: string; readonly default_picture_$: number}
        : Record<never, never>)

/** Resolve one logical path from a runtime field key. For named property access use dynamicViewFieldPaths$. */
export function dynamicViewFieldPath$<const Fields$ extends readonly {readonly field$: {readonly field$: string, readonly logical_id$: number}}[]>(
    definition$: {readonly fields$: Fields$}, name$: Fields$[number]["field$"]["field$"],
) {
    const field$ = definition$.fields$.find(entry$ => entry$.field$.field$ === name$)
    if (!field$) throw new Error("Unknown projected field: " + name$)
    return {path$: [field$.field$.logical_id$]}
}

/** Access logical paths by property so the lookup and its field are renamed together in production. */
export function dynamicViewFieldPaths$<const Name$ extends string>(definition$: {
    readonly fields$: readonly {readonly field$: {readonly field$: Name$, readonly logical_id$: number}}[]
}) {
    return Object.fromEntries(definition$.fields$.map(({field$}) => [
        field$.field$, {path$: [field$.logical_id$]},
    ])) as {readonly [Key$ in Name$]: {path$: number[]}}
}

export type Q_dynamic_view_api_column = readonly number[] | {
    readonly path: readonly number[]
    readonly definition: Guid
    readonly binding: number
}
export type Q_dynamic_view_api_data_row = readonly [level$: number, key$: string | number | boolean | readonly unknown[], ...column_values$: unknown[]]
export type Q_dynamic_view_api_ref = Readonly<Record<string, unknown>>

/** ID-mode branch extension. The mode is mapped from q_dynamic_view_effective_mode. */
export type Q_dynamic_view_api_branch_request = Readonly<{
    "1": 1 | 2
    "2": readonly (readonly number[])[]
    "3": null | string | readonly (readonly [readonly number[], string, unknown])[]
    /** Resolve the published main-table key against the effective View. */
    "4"?: string | readonly unknown[] | null
    /** One toggle set relative to the initial tree level, independent of cached rows. */
    "5"?: readonly (string | readonly (readonly [readonly number[], string, unknown])[])[]
    "6"?: 0 | 1 | -1
    /** Opening focus: return bounded ancestor/detail windows with the focus response. */
    "7"?: number
    /** Previously loaded open parents whose compact positions must be refreshed. */
    "8"?: readonly (string | readonly (readonly [readonly number[], string, unknown])[])[]
}>

/** Branch rows keep structural keys and positional projection in separate slots. */
export type Q_dynamic_view_api_branch_row =
    readonly [kind$: 1, key$: unknown, has_children$: boolean, values$: readonly unknown[]] |
    readonly [kind$: 2, key$: unknown, has_children$: boolean, values$: readonly unknown[], caption$: string | null]

export type Q_dynamic_view_api_branch_response = Readonly<{
    "1": 1 | 2
    "2": Q_dynamic_view_api_branch_request["3"]
    "3": readonly Q_dynamic_view_api_branch_row[]
}>

/** Null means the target is absent after the effective filter, search, parameters and RLS. */
export type Q_dynamic_view_api_branch_focus = null | readonly string[] |
    readonly (readonly [readonly number[], string, unknown])[]

export type Q_dynamic_view_effective_mode = typeof q_dynamic_view_effective_mode
export class q_dynamic_view_effective_mode extends sys_enum {
    declare static readonly flat$: q_dynamic_view_effective_mode
    declare static readonly source_tree$: q_dynamic_view_effective_mode
    declare static readonly grouped$: q_dynamic_view_effective_mode
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Dynamic View effective mode"} as const satisfies SpecStatic<Q_dynamic_view_effective_mode>),
        values$: () => ({flat$: {id$: 0, description$: "Flat"}, source_tree$: {id$: 0, description$: "Source tree"}, grouped$: {id$: 0, description$: "Grouped"}} as const satisfies SpecValues<Q_dynamic_view_effective_mode>),
    } as const satisfies MdModelClassSpec<Q_dynamic_view_effective_mode>)
}

export class q_dynamic_query_language extends md_enum {
    static readonly folder_$ = "sys/skd/dynamic_view"
    declare static readonly sql$: q_dynamic_query_language
    declare static readonly onec$: q_dynamic_query_language
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1337, description$: "Dynamic query language"} as const satisfies SpecStaticValues<typeof q_dynamic_query_language>),
        values$: () => ({sql$: {ref$: 1, description$: "SQL"}, onec$: {ref$: 2, description$: "Register query"}} as const satisfies SpecValues<typeof q_dynamic_query_language>),
    } as const satisfies MdModelClassSpec<typeof q_dynamic_query_language>)
}

export class q_search_method extends md_enum {
    static readonly folder_$ = "sys/skd/search"
    declare static readonly begins_with$: q_search_method
    declare static readonly contains$: q_search_method
    declare static readonly exact$: q_search_method
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1406, description$: "Search method"} as const satisfies SpecStaticValues<typeof q_search_method>),
        values$: () => ({begins_with$: {ref$: 1, description$: "Beginning of text"}, contains$: {ref$: 2, description$: "Part of text"}, exact$: {ref$: 3, description$: "Exact match"}} as const satisfies SpecValues<typeof q_search_method>),
    } as const satisfies MdModelClassSpec<typeof q_search_method>)
}

export class q_search_condition extends md_memory_object {
    static readonly folder_$ = "sys/skd/search"
    declare field$: q_field
    declare method$: Ref<q_search_method>
    declare value$: U<typeof sys_any_scalar_ref_union>
    declare temporal_mode$: number
    get temporal_kind$() { const kind$ = Object.values(sys_temporal_kind.values$).find(kind$ => kind$.id$ === this.temporal_mode$); if (!kind$) throw new Error("Invalid search temporal mode"); return kind$ }
    declare value_type$: Md_root | null
    as_input_$() { return {field$: this.field$, method$: this.method$, value$: this.value$, temporal_mode$: this.temporal_mode$, value_type$: this.value_type$} }
    toJSON(mode$?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
        const json$ = super.toJSON(mode$, context$)
        if (mode$ === "0" && json$ && typeof json$ === "object" && !Array.isArray(json$)) {
            const record$ = json$ as Record<string, unknown>
            // Concrete editor selection belongs to UI/history, never to the SQL operand identity.
            delete record$[String(q_search_condition.fields_$.value_type$.code$)]
            if (!(this.value$ instanceof Date)) delete record$[String(q_search_condition.fields_$.temporal_mode$.code$)]
        }
        return json$
    }
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1407, description$: "Search condition"} as const satisfies SpecStaticValues<typeof q_search_condition>),
        instanceFields$: () => ({field$: {role: attr_memory, type: q_field, code$: 1}, method$: {role: attr_ref, type: q_search_method, code$: 2}, value$: {role: attr_scalar_ref_union, type: sys_any_scalar_ref_union, code$: 3}, temporal_mode$: {role: attr_scalar, type: sys_integer, code$: 4}, value_type$: {role: attr_type, type: md_root, code$: 5}} as const satisfies SpecFields<typeof q_search_condition>),
    } as const satisfies MdModelClassSpec<typeof q_search_condition>)
}

export class q_search extends md_memory_object {
    static readonly folder_$ = "sys/skd/search"
    declare field$: q_field
    declare text$: string
    declare conditions$: attr_table_wrapper<q_search_condition>
    declare quick_value$: U<typeof sys_any_scalar_ref_union>
    declare word_search$: boolean
    declare temporal_mode$: number
    get temporal_kind$() { const kind$ = Object.values(sys_temporal_kind.values$).find(kind$ => kind$.id$ === this.temporal_mode$); if (!kind$) throw new Error("Invalid search temporal mode"); return kind$ }
    toJSON(mode$?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
        const json$ = super.toJSON(mode$, context$)
        if (mode$ === "0" && json$ && typeof json$ === "object" && !Array.isArray(json$)) {
            const record$ = json$ as Record<string, unknown>
            const conditionsKey$ = String(q_search.fields_$.conditions$.code$)
            const conditions$ = record$[conditionsKey$]
            // Collection rows own their serialization; strip editor-only selection at the request boundary too.
            if (Array.isArray(conditions$)) for (const condition$ of conditions$) {
                delete condition$[String(q_search_condition.fields_$.value_type$.code$)]
                if (condition$[String(q_search_condition.fields_$.value$.code$)]?.[0] !== 4) delete condition$[String(q_search_condition.fields_$.temporal_mode$.code$)]
            }
            // Reading a lazy empty collection in the UI must not change the request.
            if (Array.isArray(conditions$) && conditions$.length === 0) delete record$[conditionsKey$]
            if (!this.word_search$ || !this.text$?.trim()) delete record$[String(q_search.fields_$.word_search$.code$)]
            if (this.quick_value$ == null) delete record$[String(q_search.fields_$.quick_value$.code$)]
            if (!(this.quick_value$ instanceof Date)) delete record$[String(q_search.fields_$.temporal_mode$.code$)]
        }
        return json$
    }
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1408, description$: "Dynamic list search"} as const satisfies SpecStaticValues<typeof q_search>),
        instanceFields$: () => ({field$: {role: attr_memory, type: q_field, code$: 1}, text$: {role: attr_scalar, type: sys_string, code$: 2}, conditions$: {role: attr_table, type: q_search_condition, code$: 3}, quick_value$: {role: attr_scalar_ref_union, type: sys_any_scalar_ref_union, code$: 4}, temporal_mode$: {role: attr_scalar, type: sys_integer, code$: 5}, word_search$: {role: attr_scalar, type: sys_bool, code$: 6}} as const satisfies SpecFields<typeof q_search>),
    } as const satisfies MdModelClassSpec<typeof q_search>)
}

export class q_search_ui_state extends md_memory_object {
    static readonly folder_$ = "sys/skd/search"
    declare applied$: q_search
    declare selected$: q_field
    declare text$: string
    declare editor$: q_search_condition
    declare editor_open$: boolean
    declare editor_text$: string
    declare editor_family$: string
    declare quick_type$: Md_root | null
    declare editor_type$: Md_root | null
    declare history$: attr_table_wrapper<q_search_condition>
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1409, description$: "Dynamic list search UI state"} as const satisfies SpecStaticValues<typeof q_search_ui_state>),
        instanceFields$: () => ({applied$: {role: attr_memory, type: q_search, code$: 1}, selected$: {role: attr_memory, type: q_field, code$: 2}, text$: {role: attr_scalar, type: sys_string, code$: 3}, editor$: {role: attr_memory, type: q_search_condition, code$: 4}, editor_open$: {role: attr_scalar, type: sys_bool, code$: 5}, editor_text$: {role: attr_scalar, type: sys_string, code$: 6}, history$: {role: attr_table, type: q_search_condition, code$: 7}, editor_family$: {role: attr_scalar, type: sys_string, code$: 8}, quick_type$: {role: attr_type, type: md_root, code$: 9}, editor_type$: {role: attr_type, type: md_root, code$: 10}} as const satisfies SpecFields<typeof q_search_ui_state>),
    } as const satisfies MdModelClassSpec<typeof q_search_ui_state>)
}

export class q_window_mode extends md_enum {
    static readonly folder_$ = "sys/skd/dynamic_view"
    declare static readonly first$: q_window_mode
    declare static readonly last$: q_window_mode
    declare static readonly around$: q_window_mode
    declare static readonly before$: q_window_mode
    declare static readonly after$: q_window_mode
    declare static readonly position$: q_window_mode
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1430, description$: "List window mode"} as const satisfies SpecStaticValues<typeof q_window_mode>),
        values$: () => ({first$: {ref$: 1}, last$: {ref$: 2}, around$: {ref$: 3}, before$: {ref$: 4}, after$: {ref$: 5}, position$: {ref$: 6}} as const satisfies SpecValues<typeof q_window_mode>),
    } as const satisfies MdModelClassSpec<typeof q_window_mode>)
}

export class q_window_request extends md_memory_object {
    static readonly folder_$ = "sys/skd/dynamic_view"
    declare mode$: Ref<q_window_mode>
    declare anchor$: Ref<md_persistent> | string | number | boolean | readonly unknown[]
    declare position$: number
    declare size$: number
    declare before$: number
    toJSON(mode$?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
        const result$ = super.toJSON(mode$, context$) as Record<string, unknown> | undefined
        // A persistent Ref is encoded as its GUID; scalar and composite row keys
        // retain their JSON transport shape for SQL key validation.
        if (mode$ === "0" && this.anchor$ !== undefined && this.anchor$ !== null) {
            return {...result$, [q_window_request.fields_$.anchor$.code$]:
                isRef$(this.anchor$) ? this.anchor$.ref_guid_$ : this.anchor$}
        }
        return result$
    }
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1431, description$: "List window request"} as const satisfies SpecStaticValues<typeof q_window_request>),
        instanceFields$: () => ({mode$: {role: attr_ref, type: q_window_mode, code$: 1}, anchor$: {role: attr_unknown, type: null, code$: 2}, position$: {role: attr_scalar, type: sys_integer, code$: 3}, size$: {role: attr_scalar, type: sys_integer, code$: 4}, before$: {role: attr_scalar, type: sys_integer, code$: 5}} as const satisfies SpecFields<typeof q_window_request>),
    } as const satisfies MdModelClassSpec<typeof q_window_request>)
}

export class q_window_result extends md_memory_object {
    static readonly folder_$ = "sys/skd/dynamic_view"
    declare before$: number
    declare after$: number
    declare anchor_found$: boolean
    declare anchor_position$: number
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1432, description$: "List window result"} as const satisfies SpecStaticValues<typeof q_window_result>),
        instanceFields$: () => ({before$: {role: attr_scalar, type: sys_integer, code$: 1}, after$: {role: attr_scalar, type: sys_integer, code$: 2}, anchor_found$: {role: attr_scalar, type: sys_bool, code$: 3}, anchor_position$: {role: attr_scalar, type: sys_integer, code$: 4}} as const satisfies SpecFields<typeof q_window_result>),
    } as const satisfies MdModelClassSpec<typeof q_window_result>)
}

/** One request input; it is never a persistent View setting. */
export class q_view_text_command extends md_memory_object {
    static readonly folder_$ = "sys/skd/dynamic_view"
    declare text$: string
    declare operation_id$: string
    declare revision$: number
    declare original_text$: string
    declare question$: string
    declare reply$: string
    declare clarification_id$: string
    declare settings$: q_settings
    toJSON(mode$?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
        const result$ = super.toJSON(mode$, context$) as Record<string, unknown> | undefined
        return mode$ === "0" ? {...result$, [q_view_text_command.fields_$.revision$.code$]: this.revision$} : result$
    }
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1433, description$: "View text command"} as const satisfies SpecStaticValues<typeof q_view_text_command>),
        instanceFields$: () => ({text$: {role: attr_scalar, type: sys_string, code$: 1}, operation_id$: {role: attr_scalar, type: sys_string100, code$: 2}, revision$: {role: attr_scalar, type: sys_integer, code$: 3}, original_text$: {role: attr_scalar, type: sys_string, code$: 4}, question$: {role: attr_scalar, type: sys_string, code$: 5}, reply$: {role: attr_scalar, type: sys_string, code$: 6}, clarification_id$: {role: attr_scalar, type: sys_string100, code$: 7}, settings$: {role: attr_memory, type: q_settings, code$: 8}} as const satisfies SpecFields<typeof q_view_text_command>),
    } as const satisfies MdModelClassSpec<typeof q_view_text_command>)
}

export class q_view_text_outcome extends sys_enum {
    declare static readonly applied$: q_view_text_outcome
    declare static readonly clarification$: q_view_text_outcome
    declare static readonly refusal$: q_view_text_outcome
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1434, description$: "View text outcome"} as const satisfies SpecStaticValues<typeof q_view_text_outcome>),
        values$: () => ({applied$: {id$: 0, description$: "Applied"}, clarification$: {id$: 1, description$: "Clarification"}, refusal$: {id$: 2, description$: "Refusal"}} as const satisfies SpecValues<typeof q_view_text_outcome>),
    } as const satisfies MdModelClassSpec<typeof q_view_text_outcome>)
}

export class q_view_text_result extends md_memory_object {
    static readonly folder_$ = "sys/skd/dynamic_view"
    declare outcome$: q_view_text_outcome
    declare operation_id$: string
    declare revision$: number
    declare summary$: string
    declare question$: string
    declare clarification_id$: string
    declare cache_hit$: boolean
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1435, description$: "View text result"} as const satisfies SpecStaticValues<typeof q_view_text_result>),
        instanceFields$: () => ({outcome$: {role: attr_memory, type: q_view_text_outcome, code$: 1}, operation_id$: {role: attr_scalar, type: sys_string100, code$: 2}, revision$: {role: attr_scalar, type: sys_integer, code$: 3}, summary$: {role: attr_scalar, type: sys_string, code$: 4}, question$: {role: attr_scalar, type: sys_string, code$: 5}, clarification_id$: {role: attr_scalar, type: sys_string100, code$: 6}, cache_hit$: {role: attr_scalar, type: sys_bool, code$: 7}} as const satisfies SpecFields<typeof q_view_text_result>),
    } as const satisfies MdModelClassSpec<typeof q_view_text_result>)
}

/** Private continuation codec. JSON compiler/subscriber documents stay opaque text. */
export class q_before_view_ctx extends md_memory_object {
    static readonly folder_$ = "sys/skd/dynamic_view"
    declare view_ref$: Ref<md_dynamic_view>
    declare request_json$: string
    declare settings$: q_settings
    declare command$: q_view_text_command
    declare subscriber$: number
    declare outcome$: q_view_text_outcome
    declare summary$: string
    declare question$: string
    declare clarification_id$: string
    declare cache_hit$: boolean
    declare subscriber_state_json$: string
    declare query_context_json$: string
    toJSON(mode$?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
        const result$ = super.toJSON(mode$, context$) as Record<string, unknown> | undefined
        return mode$ === "0" ? {...result$, [q_before_view_ctx.fields_$.subscriber$.code$]: this.subscriber$} : result$
    }
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1437, description$: "View continuation context"} as const satisfies SpecStaticValues<typeof q_before_view_ctx>),
        instanceFields$: () => ({view_ref$: {role: attr_ref, type: md_dynamic_view, code$: 1}, request_json$: {role: attr_scalar, type: sys_string, code$: 2}, settings$: {role: attr_memory, type: q_settings, code$: 3}, command$: {role: attr_memory, type: q_view_text_command, code$: 4}, subscriber$: {role: attr_scalar, type: sys_integer, code$: 5}, outcome$: {role: attr_memory, type: q_view_text_outcome, code$: 6}, summary$: {role: attr_scalar, type: sys_string, code$: 7}, question$: {role: attr_scalar, type: sys_string, code$: 8}, clarification_id$: {role: attr_scalar, type: sys_string100, code$: 9}, cache_hit$: {role: attr_scalar, type: sys_bool, code$: 10}, subscriber_state_json$: {role: attr_scalar, type: sys_string, code$: 11}, query_context_json$: {role: attr_scalar, type: sys_string, code$: 12}} as const satisfies SpecFields<typeof q_before_view_ctx>),
    } as const satisfies MdModelClassSpec<typeof q_before_view_ctx>)
}

export type Q_dynamic_view_api_req = typeof q_dynamic_view_api_req
export class q_dynamic_view_api_req extends md_memory_object {
    static readonly folder_$ = "sys/skd/dynamic_view"
    declare view$: Ref<md_dynamic_view>
    /** Include rows, then a SUM flag for each projected column. */
    declare report$?: readonly [boolean, ...boolean[]]
    declare columns$: Q_dynamic_view_api_column[]
    declare filter$: q_filter
    declare order$: q_order
    declare search$: q_search
    declare window$: q_window_request
    declare branch$: Q_dynamic_view_api_branch_request
    declare parameters$: q_data_parameter_values
    declare text_command$: q_view_text_command
    declare characteristic_capabilities$: boolean
    declare characteristic_kind$: string
    /** Selected references keyed by the published object field IDs. */
    declare characteristic_filters$: Readonly<Record<string, string>>
    declare folder_choice$: ReturnType<typeof import("src/platform/metadata/hierarchy").hierarchyChoiceWire$>

    toJSON(mode$?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
        const result$ = super.toJSON(mode$, context$) as Record<string, unknown> | undefined
        if (mode$ === "0" && this.branch$ !== undefined)
            return {...result$, [q_dynamic_view_api_req.fields_$.branch$.code$]: this.branch$}
        return result$
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1400, description$: "Dynamic View API Request"} as const satisfies SpecStaticValues<Q_dynamic_view_api_req>),
        instanceFields$: () => ({
            view$: {role: attr_ref, type: md_dynamic_view, code$: 1},
            columns$: {role: attr_unknown, type: null, code$: 2},
            filter$: {role: attr_memory, type: q_filter, code$: 3},
            order$: {role: attr_memory, type: q_order, code$: 4},
            search$: {role: attr_memory, type: q_search, code$: 5},
            window$: {role: attr_memory, type: q_window_request, code$: 6},
            branch$: {role: attr_unknown, type: null, code$: 7},
            parameters$: {role: attr_memory, type: q_data_parameter_values, code$: 8},
            text_command$: {role: attr_memory, type: q_view_text_command, code$: 9},
            characteristic_capabilities$: {role: attr_scalar, type: sys_bool, code$: 10},
            characteristic_kind$: {role: attr_scalar, type: sys_string, code$: 11},
            characteristic_filters$: {role: attr_unknown, type: null, code$: 12},
            folder_choice$: {role: attr_unknown, type: null, code$: 13},
            report$: {role: attr_unknown, type: null, code$: 14},
        } as const satisfies SpecFields<Q_dynamic_view_api_req>),
    } as const satisfies MdModelClassSpec<Q_dynamic_view_api_req>)
}

export type Q_dynamic_view_api_res = typeof q_dynamic_view_api_res
export class q_dynamic_view_api_res extends md_memory_object {
    static readonly folder_$ = "sys/skd/dynamic_view"
    declare data$: Q_dynamic_view_api_data_row[]
    declare refs$: Q_dynamic_view_api_ref[]
    declare window$: q_window_result
    declare branch$: Q_dynamic_view_api_branch_response
    declare focus$: Q_dynamic_view_api_branch_focus
    declare effective_settings$: q_settings
    declare text_result$: q_view_text_result
    declare characteristic_capabilities$: unknown
    declare characteristic_kind_scope$: unknown
    declare report$?: readonly [number, readonly number[]]

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1401, description$: "Dynamic View API Response"} as const satisfies SpecStaticValues<Q_dynamic_view_api_res>),
        instanceFields$: () => ({
            data$: {role: attr_unknown, type: null, code$: 1},
            refs$: {role: attr_unknown, type: null, code$: 2},
            window$: {role: attr_memory, type: q_window_result, code$: 3},
            branch$: {role: attr_unknown, type: null, code$: 4},
            focus$: {role: attr_unknown, type: null, code$: 5},
            effective_settings$: {role: attr_memory, type: q_settings, code$: 9},
            text_result$: {role: attr_memory, type: q_view_text_result, code$: 10},
            characteristic_capabilities$: {role: attr_unknown, type: null, code$: 11},
            characteristic_kind_scope$: {role: attr_unknown, type: null, code$: 12},
            report$: {role: attr_unknown, type: null, code$: 14},
        } as const satisfies SpecFields<Q_dynamic_view_api_res>),
    } as const satisfies MdModelClassSpec<Q_dynamic_view_api_res>)
}

export type Q_dynamic_list_key_type = typeof q_dynamic_list_key_type
export class q_dynamic_list_key_type extends md_enum {
    static readonly folder_$ = "sys/skd/dynamic_view"
    declare static readonly field_value$: q_dynamic_list_key_type
    declare static readonly row_key$: q_dynamic_list_key_type
    declare static readonly row_number$: q_dynamic_list_key_type

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1332, description$: "Dynamic List Key Type"} as const satisfies SpecStaticValues<Q_dynamic_list_key_type>),
        values$: () => ({field_value$: {ref$: 0, description$: "Field value"}, row_key$: {ref$: 1, description$: "Row key"}, row_number$: {ref$: 2, description$: "Row number"}} as const satisfies SpecValues<Q_dynamic_list_key_type>),
    } as const satisfies MdModelClassSpec<Q_dynamic_list_key_type>)
}

export type Q_register_virtual_operation = typeof q_register_virtual_operation
export class q_register_virtual_operation extends md_enum {
    static readonly folder_$ = "sys/skd"
    declare static readonly balance_and_turnovers$: q_register_virtual_operation
    declare static readonly balance$: q_register_virtual_operation
    declare static readonly turnovers$: q_register_virtual_operation
    declare static readonly slice_last$: q_register_virtual_operation
    declare static readonly slice_first$: q_register_virtual_operation

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1335, description$: "Register Virtual Operation"} as const satisfies SpecStaticValues<Q_register_virtual_operation>),
        values$: () => ({balance$: {ref$: 1, description$: "Balance"}, turnovers$: {ref$: 2, description$: "Turnovers"},
            slice_last$: {ref$: 3, description$: "Slice last"}, slice_first$: {ref$: 4, description$: "Slice first"},
            balance_and_turnovers$: {ref$: 5, description$: "Balance and turnovers"}} as const satisfies SpecValues<Q_register_virtual_operation>),
    } as const satisfies MdModelClassSpec<Q_register_virtual_operation>)
}

export type Md_dynamic_view = typeof md_dynamic_view
export class md_dynamic_view<ResultRow$ extends object = any> extends md_catalog {
    static readonly folder_$ = "sys/skd"
    declare readonly result_row_type_$?: ResultRow$
    declare characteristic_fields_$?: readonly q_available_field[]
    declare description$: string
    declare main_table$: Md_object | null
    declare custom_query$: boolean
    declare query_text$: string
    declare query_language$: Ref<q_dynamic_query_language>
    declare auto_fill_available_fields$: boolean
    declare fields$: attr_tree_wrapper<q_schema_data_set_fields$items>
    declare data_parameters$: attr_table_wrapper<q_schema_parameter>
    declare parameters$: q_data_parameter_values
    declare key_type$: Ref<q_dynamic_list_key_type>
    declare key_fields$: attr_table_wrapper<q_field>
    declare settings$: attr_tree_wrapper<q_settings>
    declare fixed_settings$: q_settings
    declare dynamic_data_read$: boolean
    declare get_invisible_field_presentations$: boolean
    declare auto_save_user_settings$: boolean
    declare full_text_search$: boolean
    declare register_source$: Md_object | null
    declare register_operation$: Ref<q_register_virtual_operation> | null

    set_parameter$(name$: string, value$: Parameters<typeof sys_any_scalar_ref_union.adjust_value$>[0] | Parameters<typeof sys_any_scalar_ref_union.adjust_value$>[0][]) {
        const definition$ = [...this.data_parameters$].find(parameter$ => parameter$.name$ === name$)
        if (!definition$) throw new Error("Unknown list parameter " + name$)
        if (Array.isArray(value$) !== !!definition$.value_list_allowed$)
            throw new Error("Unexpected list parameter cardinality for " + name$)
        const type$ = definition$.value_type$
        const parameterValue$ = (value: Parameters<typeof sys_any_scalar_ref_union.adjust_value$>[0]) => {
            // The settings union's generic number has five decimal places. Keep the
            // declared domain's full precision until the typed wire value is built.
            if (type$?.prototype instanceof md_number) {
                if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("Query parameter requires a finite number")
                try { if (sys_any_number.adjust_value$(value) === value) return value }
                catch { /* A published number can exceed the generic settings number's range. */ }
                return String(value)
            }
            if (isSharedScalar$(type$)) return type$.adjust_value$(value).toJSON("0")
            const root$ = metadataResolutionRoot$(this,this.metadata_$)
            return sys_any_scalar_ref_union.adjust_value$(value, root$ && root$ !== md_root ? root$ :
                type$ ? metadataTypeRoot$(type$) : undefined)
        }
        const values = Array.isArray(value$) ? value$.map(value => ({value$: parameterValue$(value)})) : undefined
        const scalar = values ? undefined : parameterValue$(value$)
        const item = [...this.parameters$.items$].find(item$ => item$.parameter$.name$ === name$)
            ?? this.parameters$.items$.addLast({parameter$: q_parameter.adjust_value$({name$: name$})})
        if (values) {
            item.value_list$.clear()
            for (const value of values) item.value_list$.addLast(value)
        } else item.value$ = scalar
        item.use$ = true
    }

    get auto_fill_enabled_$(): boolean {
        return this[STORE_PATH].auto_fill_available_fields$ !== false
    }

    toString() {
        const mainTable$ = this.main_table$ ? String(this.main_table$) : ""
        if (this.custom_query$) return mainTable$ ? `${mainTable$} (custom query)` : "Custom query"
        return mainTable$ || "Dynamic View"
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({sites$: [], code$: -20, description$: "Dynamic View"} as const satisfies SpecStaticValues<Md_dynamic_view>),
        instanceFields$: () => ({
            characteristic_fields_$: {role: attr_unknown, type: null},
            description$: {role: attr_standard, type: sys_string100},
            main_table$: {role: attr_type, type: md_object, code$: 1},
            custom_query$: {role: attr_scalar, type: sys_bool, code$: 2},
            query_text$: {role: attr_scalar, type: sys_multi_line_text, code$: 3},
            query_language$: {role: attr_ref, type: q_dynamic_query_language, code$: 18},
            auto_fill_available_fields$: {role: attr_scalar, type: sys_bool, code$: 4, default_value$: true},
            fields$: {role: attr_tree, type: q_schema_data_set_fields$items, code$: 5},
            data_parameters$: {role: attr_table, type: q_schema_parameter, code$: 7},
            parameters$: {role: attr_memory, type: q_data_parameter_values, code$: 8},
            key_type$: {role: attr_ref, type: q_dynamic_list_key_type, code$: 9},
            key_fields$: {role: attr_table, type: q_field, code$: 10},
            settings$: {role: attr_tree, type: q_settings, code$: 11},
            fixed_settings$: {role: attr_memory, type: q_settings, code$: 19},
            dynamic_data_read$: {role: attr_scalar, type: sys_bool, code$: 12},
            get_invisible_field_presentations$: {role: attr_scalar, type: sys_bool, code$: 13},
            auto_save_user_settings$: {role: attr_scalar, type: sys_bool, code$: 14},
            full_text_search$: {role: attr_scalar, type: sys_bool, code$: 15},
            register_source$: {role: attr_type, type: md_object, code$: 16},
            register_operation$: {role: attr_ref, type: q_register_virtual_operation, code$: 17},
        } as const satisfies SpecFields<Md_dynamic_view>),
    } as const satisfies MdModelClassSpec<Md_dynamic_view>)
}

export function autoDynamicViewGuid$(mainTable$: Md_object): Guid {
    const mainTableCode$ = mainTable$.code$
    const dynamicViewCode$ = md_dynamic_view.code$
    if (!Number.isInteger(mainTableCode$) || mainTableCode$ === 0 || mainTableCode$ < -0x8000 || mainTableCode$ > 0xffff) {
        throw new Error(`Auto Dynamic View main table has no 16-bit type code: ${mainTable$.name$}`)
    }
    if (!Number.isInteger(dynamicViewCode$) || dynamicViewCode$ === 0 || dynamicViewCode$ < -0x8000 || dynamicViewCode$ > 0xffff) {
        throw new Error("Dynamic View has no 16-bit type code")
    }
    const mainTableHex$ = (mainTableCode$ & 0xffff).toString(16).padStart(4, "0")
    const dynamicViewHex$ = (dynamicViewCode$ & 0xffff).toString(16).padStart(4, "0")
    return `00000000-0000-0000-0000-0000${mainTableHex$}${dynamicViewHex$}` as Guid
}
