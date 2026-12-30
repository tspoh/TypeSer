import {MdModelClassSpec, SpecCommands, SpecFields, SpecStatic, U} from "src/platform/types/types";
import type {ObjectCharacteristicValuesDraft$} from "src/platform/runtime/characteristic-object-runtime";
import type {PersistentWriteOptions$} from "src/platform/metadata/metadata";
import {attr_event, attr_memory, attr_scalar, attr_scalar_ref_union, attr_unknown, md_form, md_object, md_memory_object, registerType, Sys_bool_null, sys_bool_null, sys_integer, sys_string, sys_todo} from "src/platform/metadata/metadata";
import {
    ui_enum_auto_save_form_data_in_settings,
    ui_enum_child_form_items_group,
    ui_enum_client_application_form_scale_variant,
    ui_enum_collapse_form_items_by_importance,
    ui_enum_enter_key_behavior_type,
    ui_enum_form_command_bar_location,
    ui_enum_form_conversations_representation,
    ui_enum_form_item_spacing,
    ui_enum_form_item_title_location,
    ui_enum_form_view_mode,
    ui_enum_form_window_open_lock_mode,
    ui_enum_item_horizontal_location,
    ui_enum_item_vertical_align,
    ui_enum_items_and_titles_align_variant,
    ui_enum_save_form_data_in_settings,
    ui_enum_vertical_form_scroll
} from "src/platform/ui/model/ui-enums";
import type {Sys_ui_form_on_before_close_event, Sys_ui_form_on_close_event, Sys_ui_form_on_fill_check_processing_event, Sys_ui_operation_result} from "src/platform/ui/contracts/types-ui-events";
import type {FForm, UiFormItemComponent} from "src/platform/ui/contracts/types-ui";
import {sys_ui_picture, type sys_ui_f_field, type sys_ui_f_item} from "src/platform/ui/model/ui-items";
import {closeForm$} from "src/platform/metadata/metadata-commands";
import type {FormRowInput$} from "src/platform/ui/form/form-row-runtime";

/// UI FORM MEMORY OBJECT CLASSES ///
export type Sys_ui_form_parameters = {
    /** Initial page of the group registered with bind_route_tabs_$. */
    tab_index_$?: number
    /** Route query string forwarded by an application's route_parameters_$ hook. */
    route_search_$?: string
    object_characteristics_$?: ObjectCharacteristicValuesDraft$
    row$?: FormRowInput$
    /** URL boundary value; decoded against the main Dynamic View's key contract. */
    row_url_$?: string
    /** Route boundary: open the selected persistent object or independent-register record. */
    open_row_$?: boolean
    /** Open the main list's ordinary Add form, without a selected row. */
    new_row_$?: boolean
    /** Originating main-list item for an existing object's or register record's standard form. */
    write_capability_$?: import("src/platform/runtime/live-capabilities").CapabilityRequirement$
    row_object_item_$?: sys_ui_f_item
    choice_fields_$?: ReadonlyMap<string, Pick<sys_ui_f_field, "choice_parameters$" | "choice_parameter_links$" | "type_restriction$"> & import("src/platform/metadata/hierarchy").FolderChoiceScope$>
    choice_context_$?: {
        readonly root$: () => md_object
        readonly valid$: () => boolean
    }
    main$?: md_object
    read_only$?: boolean
    /** Return the new object to the reference field after its first successful save. */
    close_on_save_$?: boolean
    /** Edits a copy owned by another object, including an embedded persistent value. */
    embedded_object_$?: boolean
    auto_fill_check$?: boolean
    initialize_editor_$?: (form$: Pick<FForm<typeof md_form>, "use$" | "accept_$" | "request_close_$"> & {readonly path_$: md_object}) => void
    /** Called on the discard path after any unsaved-changes question. Returning false keeps the draft open. */
    before_discard_$?: () => boolean
    before_accept$?: (
        value$: md_object,
        form$?: {readonly modified$: boolean, readonly lifetime_signal_$?: AbortSignal},
        options$?: Pick<PersistentWriteOptions$, "params$" | "document_write_mode$">,
    ) => boolean | Sys_ui_operation_result | Promise<boolean | Sys_ui_operation_result>
    title$?: string
    parent$?: unknown
    owner$?: unknown
    window_opening_mode$?: ui_enum_form_window_open_lock_mode
    view_mode$?: ui_enum_form_view_mode
    unique$?: unknown
    close_on_owner_close$?: md_form
}
export type Sys_ui_form = typeof sys_ui_form
export class sys_ui_form extends md_object {
    declare readonly form_instance_id_$: string
    declare lock_data_for_edit_$: () => Promise<boolean>
    declare unlock_data_for_edit_$: () => Promise<void>
    declare readonly child_items_$: readonly UiFormItemComponent[]
    declare class_name$?: string
    declare theme_class_name$?: string
    declare on_before_close$?: Sys_ui_form_on_before_close_event<this>
    declare on_close$?: Sys_ui_form_on_close_event<this>
    declare on_fill_check_processing$?: Sys_ui_form_on_fill_check_processing_event<this>
    declare auto_title$: U<Sys_bool_null>
    declare auto_save_data_in_settings$: ui_enum_auto_save_form_data_in_settings
    declare scale_variant$: ui_enum_client_application_form_scale_variant
    declare vertical_scroll$: ui_enum_vertical_form_scroll
    declare child_items_vertical_align$: ui_enum_item_vertical_align
    declare vertical_spacing$: ui_enum_form_item_spacing
    declare items_and_titles_align$: ui_enum_items_and_titles_align_variant
    declare height$: number
    declare child_items_horizontal_align$: ui_enum_item_horizontal_location
    declare horizontal_spacing$: ui_enum_form_item_spacing
    declare group$: ui_enum_child_form_items_group
    declare enabled$: U<Sys_bool_null>
    declare title$: string
    declare create_buttons_group_title$: string
    declare close_on_choice$: U<Sys_bool_null>
    declare create_buttons_group_picture$: sys_ui_picture
    declare commands$: string //todo
    declare scale$: number
    declare show_title$: U<Sys_bool_null>
    declare maximizable$: U<Sys_bool_null>
    declare resizable$: U<Sys_bool_null>
    declare show_close_button$: U<Sys_bool_null>
    declare show_command_bar$: U<Sys_bool_null>
    declare conversations_representation$: ui_enum_form_conversations_representation
    declare parameters$: Sys_ui_form_parameters
    declare enter_key_behavior$: ui_enum_enter_key_behavior_type
    declare child_items_title_location$: ui_enum_form_item_title_location
    declare command_bar_location$: ui_enum_form_command_bar_location
    declare auto_fill_check$: U<Sys_bool_null>
    declare collapse_items_by_importance$: ui_enum_collapse_form_items_by_importance
    declare mobile_device_command_bar_content$: string //todo
    declare save_data_in_settings$: ui_enum_save_form_data_in_settings
    declare read_only$: U<Sys_bool_null>
    declare conditional_appearance$: string //todo
    declare width$: number
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Client Application Form"} as const satisfies SpecStatic<Sys_ui_form>),
        commands$: () => ({close_form$: {title$: "Close form", shortcut$: {key$: "Escape"}, action$: closeForm$, only_in_all_actions$: true}} as const satisfies SpecCommands),
        instanceFields$: () => ({
            class_name$: {role: attr_scalar, type: sys_string},
            theme_class_name$: {role: attr_scalar, type: sys_string},
            auto_title$: {role: attr_scalar_ref_union, type: sys_bool_null},
            on_fill_check_processing$: {role: attr_event, type: null},
            auto_save_data_in_settings$: {role: attr_memory, type: ui_enum_auto_save_form_data_in_settings},
            scale_variant$: {role: attr_memory, type: ui_enum_client_application_form_scale_variant},
            vertical_scroll$: {role: attr_memory, type: ui_enum_vertical_form_scroll},
            child_items_vertical_align$: {role: attr_memory, type: ui_enum_item_vertical_align},
            vertical_spacing$: {role: attr_memory, type: ui_enum_form_item_spacing},
            items_and_titles_align$: {role: attr_memory, type: ui_enum_items_and_titles_align_variant},
            height$: {role: attr_scalar, type: sys_integer},
            child_items_horizontal_align$: {role: attr_memory, type: ui_enum_item_horizontal_location},
            horizontal_spacing$: {role: attr_memory, type: ui_enum_form_item_spacing},
            group$: {role: attr_memory, type: ui_enum_child_form_items_group},
            enabled$: {role: attr_scalar_ref_union, type: sys_bool_null},
            title$: {role: attr_scalar, type: sys_string},
            create_buttons_group_title$: {role: attr_scalar, type: sys_string},
            close_on_choice$: {role: attr_scalar_ref_union, type: sys_bool_null},
            create_buttons_group_picture$: {role: attr_memory, type: sys_ui_picture},
            commands$: {role: attr_scalar, type: sys_todo},
            scale$: {role: attr_scalar, type: sys_integer, code$: 1},
            show_title$: {role: attr_scalar_ref_union, type: sys_bool_null},
            maximizable$: {role: attr_scalar_ref_union, type: sys_bool_null},
            resizable$: {role: attr_scalar_ref_union, type: sys_bool_null},
            show_close_button$: {role: attr_scalar_ref_union, type: sys_bool_null},
            show_command_bar$: {role: attr_scalar_ref_union, type: sys_bool_null},
            conversations_representation$: {role: attr_memory, type: ui_enum_form_conversations_representation},
            parameters$: {role: attr_unknown, type: null},
            enter_key_behavior$: {role: attr_memory, type: ui_enum_enter_key_behavior_type},
            child_items_title_location$: {role: attr_memory, type: ui_enum_form_item_title_location},
            command_bar_location$: {role: attr_memory, type: ui_enum_form_command_bar_location},
            auto_fill_check$: {role: attr_scalar_ref_union, type: sys_bool_null},
            collapse_items_by_importance$: {role: attr_memory, type: ui_enum_collapse_form_items_by_importance},
            mobile_device_command_bar_content$: {role: attr_scalar, type: sys_todo},
            save_data_in_settings$: {role: attr_memory, type: ui_enum_save_form_data_in_settings},
            read_only$: {role: attr_scalar_ref_union, type: sys_bool_null},
            conditional_appearance$: {role: attr_scalar, type: sys_todo},
            width$: {role: attr_scalar, type: sys_integer}
        } as const satisfies SpecFields<Sys_ui_form>),
    } as const satisfies MdModelClassSpec<Sys_ui_form>)
}
