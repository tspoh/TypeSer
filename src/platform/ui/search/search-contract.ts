import {expandUnionMemberTypes$} from "src/platform/metadata/reference-family"
import type {KeyboardEvent} from "react"
import {type Md_root, type Md_persistent, md_union} from "src/platform/metadata/metadata"
import type {q_search_condition, q_search_ui_state} from "src/platform/query/dynamic-view"
import type {ui_enum_search_string_location, ui_enum_view_status_location} from "src/platform/ui/model/ui-enums"
import type {Sys_ui_operation_message} from "src/platform/ui/contracts/types-ui-events"
import type {UiSearchEditorInteraction$} from "src/platform/ui/contracts/ui-interaction"
import type {q_field} from "src/platform/query/query-metadata"

export interface DynamicSearchField$ {
    readonly resolution_root$?: Md_root
    readonly source_field$?: import("src/platform/metadata/metadata").attr_field
    readonly path$: readonly number[]
    readonly field$: q_field
    readonly name$: string
    readonly title$: string
    readonly value_type$: Md_root
    readonly families$: readonly ("string" | "number" | "date" | "boolean" | "reference")[]
}

export function searchFieldTypes$(field$: DynamicSearchField$): readonly Md_root[] {
    return field$.value_type$.prototype instanceof md_union
        ? expandUnionMemberTypes$(field$.value_type$ as typeof md_union, field$.resolution_root$) : [field$.value_type$]
}

export interface DynamicSearchController$ {
    search_editor_interaction_$?: UiSearchEditorInteraction$
    readonly search_state_$: q_search_ui_state
    readonly search_string_location$: ui_enum_search_string_location
    readonly view_status_location$: ui_enum_view_status_location
    readonly search_fields_$: readonly DynamicSearchField$[]
    readonly search_error_$: string
    readonly search_messages_$: readonly Sys_ui_operation_message[]
    readonly search_loading_$: boolean
    readonly search_empty_$: boolean
    readonly list_empty_$?: boolean
    search_action_allowed_$(): boolean
    search_editor_host_$(): HTMLElement | undefined
    select_search_field_$(path$: readonly number[] | q_field): void
    select_search_type_$(type$: Md_root): void
    set_search_text_$(text$: string, apply$?: boolean): void
    open_search_editor_$(condition$?: q_search_condition): void
    close_search_editor_$(): void
    select_search_editor_field_$(path$: readonly number[] | q_field): void
    select_search_editor_family_$(family$: string): void
    select_search_editor_type_$(type$: Md_root): void
    select_search_reference_type_$(type$: Md_persistent): void
    choose_search_reference_$(signal$?: AbortSignal): Promise<void>
    apply_search_editor_$(): void
    remove_search_condition_$(condition$: q_search_condition): void
    apply_search_condition_$(condition$: q_search_condition): void
    readonly can_search_current_value_$: boolean
    search_current_value_$(): void
    cancel_search_$(): void
    search_key_down_$(event$: KeyboardEvent<HTMLElement>): boolean
}
