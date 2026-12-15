import {formItemLayout$} from "src/platform/ui/group/group-usual/group-layout"
import buttonStyles from "src/platform/ui/common/buttons.module.css"
import {allowsAction$, showStandardCommand$, typeAllows$} from "src/platform/runtime/live-capabilities"
import {invalidateUI} from "src/platform/runtime/globals"
import {isSubtype$} from "src/platform/core/utils"
import type {ChoiceFixedInput$, ChoiceLinkInput$} from "src/platform/types/choice-parameters";
import type {attr_table_wrapper} from "src/platform/metadata/tree-wrappers";
import type {MdModelClassSpec, SpecCommands, SpecFields, SpecStatic, U} from "src/platform/types/types";
import type {TreeWindowController$} from "src/platform/ui/tree/tree-window-contract"
import {inlineMaterializedFormItem$, type MaterializedRuntimeFormItem} from "src/platform/ui/contracts/types-ui";
import type {RuntimeTreeCell, Sys_ui_command_event, Sys_ui_event, Sys_ui_f_tree_row_props, Sys_ui_standard_processing_event, UiFormItemComponent} from "src/platform/ui/contracts/types-ui";
import type {
    Sys_ui_f_field_input_auto_complete_event,
    Sys_ui_f_field_input_on_choice_processing_event,
    Sys_ui_f_field_input_on_edit_text_change_event,
    Sys_ui_f_field_input_on_start_choice_event,
    Sys_ui_f_field_input_on_start_list_choice_event,
    Sys_ui_f_field_input_on_text_edit_end_event,
    Sys_ui_f_field_input_on_tuning_event,
    Sys_ui_f_field_on_change_event,
    Sys_ui_f_group_pages_on_close_page_event,
    Sys_ui_f_group_pages_on_tab_activated_event,
    Sys_ui_f_tree_on_after_delete_row_event,
    Sys_ui_f_tree_on_before_add_row_event,
    Sys_ui_f_tree_on_before_delete_row_event,
    Sys_ui_f_tree_on_before_edit_end_event,
    Sys_ui_f_tree_on_start_edit_event,
    Sys_ui_f_tree_on_edit_end_event,
    Sys_ui_f_tree_on_before_row_change_event,
    Sys_ui_f_tree_on_selection_event,
    Sys_ui_f_tree_on_choice_processing_event,
    Sys_ui_f_tree_view_on_user_click_event,
} from "src/platform/ui/contracts/types-ui-events";
import type {sys_ui_form} from "src/platform/ui/model/ui-forms";
import type {DynamicSearchController$} from "src/platform/ui/search/search-contract";
import {DynamicSearchAddition$} from "src/platform/ui/search/DynamicSearchAddition";
import {TreeSearchAddition$} from "src/platform/ui/search/TreeSearchAddition";
import {ui_enum_search_on_input} from "src/platform/ui/model/ui-enums";
import {
    attr_data_path,
    attr_standard, md_catalog, md_characteristic_type_plan, md_document, type Md_document,
    attr_event,
    attr_memory,
    attr_scalar,
    attr_scalar_ref_union,
    attr_table,
    attr_type,
    attr_type_list,
    attr_unknown,
    md_object, md_object_with_empty, sys_command_parameter_usage_mode,
    Md_root,
    md_root,
    registerType,
    sys_bool,
    Sys_bool_null,
    sys_bool_null,
    sys_integer,
    sys_string,
    sys_string_null,
    type Sys_string_null,
    sys_todo,
    value_list_item_any
} from "src/platform/metadata/metadata";
import type {attr_table_wrapper as RuntimeAttrTable, attr_tree_wrapper as RuntimeAttrTree, attr_type_list_wrapper} from "src/platform/metadata/tree-wrappers";
import type {Row, TreeDataPathRow, TreeDataPathRuntimeRow} from "src/platform/metadata/impl-tree";
import {effectiveShortcut$, type Shortcut$} from "src/platform/ui/common/shortcut"
import {addTreeRow$, copyTreeRow$, addTreeSubRow$, deleteTreeRow$, editTreeRow$, sortTreeAscending$, sortTreeDescending$, sortTreeRecursiveAscending$, sortTreeRecursiveDescending$} from "src/platform/metadata/metadata-commands";
import sortAlphabeticalAscending from "@iconify-icons/mdi/sort-alphabetical-ascending";
import sortAlphabeticalDescending from "@iconify-icons/mdi/sort-alphabetical-descending";
import {entriesIncludingInherited} from "src/platform/core/helpers";
import {createButtonInteraction$} from "src/platform/ui/common/button-interaction";
import {runUiIntent$} from "src/platform/runtime/ui-intent";

type RuntimeTreeDataPath<DataPath$> = RuntimeAttrTree<TreeDataPathRow<DataPath$>>

import {
    ui_enum_appearance_variant_in_card,
    ui_enum_auto_capitalization_on_text_input,
    ui_enum_auto_correction_on_text_input,
    ui_enum_auto_show_open_button_mode,
    ui_enum_button_group_representation,
    ui_enum_button_location_in_command_bar,
    ui_enum_button_representation,
    ui_enum_button_shape,
    ui_enum_button_shape_representation,
    ui_enum_card_behavior_on_vertical_compression,
    ui_enum_card_representation_variant,
    ui_enum_cell_hyperlinks_representation,
    ui_enum_check_box_variant,
    ui_enum_choice_button_representation,
    ui_enum_choice_history_on_input,
    ui_enum_child_form_items_group,
    ui_enum_child_form_items_width,
    ui_enum_items_and_titles_align_variant,
    ui_enum_form_item_spacing,
    ui_enum_column_edit_mode,
    ui_enum_columns_group,
    ui_enum_current_row_use,
    ui_enum_display_importance,
    ui_enum_edit_text_update,
    ui_enum_fixing_in_table,
    ui_enum_folders_and_items,
    ui_enum_form_button_picture_location,
    ui_enum_form_button_type,
    ui_enum_form_command_bar_appearance_mode,
    ui_enum_form_command_bar_location,
    ui_enum_form_field_type,
    ui_enum_form_group_type,
    ui_enum_form_item_addition_type,
    ui_enum_form_item_title_location,
    ui_enum_form_pages_representation,
    ui_enum_form_pages_state,
    sys_ui_pages_mode,
    ui_enum_form_table_type,
    ui_enum_hierarchy_panel_location,
    ui_enum_incomplete_choice_mode,
    ui_enum_initial_list_view,
    ui_enum_initial_row_activation,
    ui_enum_initial_tree_view,
    ui_enum_item_height_control_variant,
    ui_enum_item_horizontal_location,
    ui_enum_item_vertical_align,
    ui_enum_on_main_server_unavalable_behavior,
    ui_enum_on_screen_keyboard_return_key_text,
    ui_enum_orientation,
    ui_enum_picture_background_show_mode,
    ui_enum_picture_representation_effect,
    ui_enum_picture_size,
    ui_enum_radio_button_variant,
    ui_enum_row_actions_show_type,
    ui_enum_scroll_bar_use,
    ui_enum_search_control_location,
    ui_enum_search_string_location,
    ui_enum_special_text_input_mode,
    ui_enum_spell_checking_on_text_input,
    ui_enum_table_behavior_on_horizontal_compression,
    ui_enum_table_representation,
    ui_enum_table_row_input_mode,
    ui_enum_table_row_selection_mode,
    ui_enum_table_selection_mode,
    ui_enum_through_align,
    ui_enum_tooltip_representation,
    ui_enum_tumbler_representation,
    ui_enum_use_output,
    ui_enum_usual_group_behavior,
    ui_enum_usual_group_control_representation,
    ui_enum_usual_group_representation,
    ui_enum_view_status_location,
    ui_enum_warning_on_edit_representation
} from "src/platform/ui/model/ui-enums";
import {STORE_PATH} from "src/platform/core/constants";
import {MaterializedTreeJSX} from "src/platform/ui/tree/tree";
import {MaterializedFieldInputJSX} from "src/platform/ui/field/field-input/FieldInputJSX";
export {sys_standard_period, sys_standard_period_variant, resolveStandardPeriod$, shiftStandardPeriod$, formatStandardPeriod$} from "src/platform/ui/field/field-period/standard-period";
import {MaterializedFieldRadioJSX} from "src/platform/ui/field/field-radio/FieldRadioJSX";
import {MaterializedFieldPeriodJSX} from "src/platform/ui/field/field-period/FieldPeriodJSX";
import {MaterializedFieldCheckBoxJSX} from "src/platform/ui/field/field-check-box/FieldCheckBoxJSX";
import {FormLabelJSX, formItemFontStyle$} from "src/platform/ui/field/form-label/FormLabelJSX";
import {FormGroupUsualJSX} from "src/platform/ui/group/group-usual/FormGroupUsualJSX";
import {GroupTab, GroupTabs} from "src/platform/ui/common/GroupTabs";
import {CorpMenu} from "src/platform/ui/common/CorpMenu";
import type {RuntimeForm, RuntimeItem} from "src/platform/ui/form/runtime-form";
import {GroupButtonsJSX} from "src/platform/ui/group/group-buttons/GroupButtons";
import {GroupPopupJSX} from "src/platform/ui/group/group-popup/GroupPopup";
import {CorpButton} from "src/platform/ui/common/CorpButton";
import {IconifyIcon} from "@iconify/types";
import type {ReactNode, Ref} from "react";

/// UI ITEM MEMORY OBJECT CLASSES ///

export type Sys_ui_f_item = typeof sys_ui_f_item
export class sys_ui_f_item extends md_object_with_empty {
    declare class_name$: string
    declare width$: number
    declare height$: number
    declare max_width$: number
    declare max_height$: number
    declare title_height$: number
    declare auto_max_width$: U<Sys_bool_null>
    declare auto_max_height$: U<Sys_bool_null>
    declare horizontal_stretch$: U<Sys_bool_null>
    declare vertical_stretch$: U<Sys_bool_null>
    declare font$: sys_ui_font
    declare horizontal_align$: ui_enum_item_horizontal_location
    declare vertical_align$: ui_enum_item_vertical_align
    declare title_location$: ui_enum_form_item_title_location
    declare readonly form$: RuntimeForm<any>
    declare readonly update_$: () => void
    declare parent$?: sys_ui_form | sys_ui_f_group | sys_ui_f_tree
    declare readonly child_items_$: readonly UiFormItemComponent[]
    declare readonly children$: readonly sys_ui_f_item[]
    declare vertical_align_in_group$: ui_enum_item_vertical_align
    declare visible$: U<Sys_bool_null>
    declare horizontal_align_in_group$: ui_enum_item_horizontal_location
    declare enabled$: U<Sys_bool_null>
    declare title$: string
    declare name$: string
    /** Committed, non-mangled identity for browser-owned settings of this form-item occurrence. */
    declare settings_identity$: string
    declare tooltip_representation$: ui_enum_tooltip_representation
    declare tooltip$: string
    declare extended_tooltip$: string //todo
    declare display_importance$: ui_enum_display_importance
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Item"} as const satisfies SpecStatic<Sys_ui_f_item>),
        instanceFields$: () => ({
            class_name$: {role: attr_scalar, type: sys_string},
            width$: {role: attr_scalar, type: sys_integer},
            height$: {role: attr_scalar, type: sys_integer},
            max_width$: {role: attr_scalar, type: sys_integer},
            max_height$: {role: attr_scalar, type: sys_integer},
            title_height$: {role: attr_scalar, type: sys_integer},
            auto_max_width$: {role: attr_scalar_ref_union, type: sys_bool_null},
            auto_max_height$: {role: attr_scalar_ref_union, type: sys_bool_null},
            horizontal_stretch$: {role: attr_scalar_ref_union, type: sys_bool_null},
            vertical_stretch$: {role: attr_scalar_ref_union, type: sys_bool_null},
            font$: {role: attr_memory, type: sys_ui_font},
            horizontal_align$: {role: attr_memory, type: ui_enum_item_horizontal_location},
            vertical_align$: {role: attr_memory, type: ui_enum_item_vertical_align},
            title_location$: {role: attr_memory, type: ui_enum_form_item_title_location},
            vertical_align_in_group$: {role: attr_memory, type: ui_enum_item_vertical_align}, visible$: {role: attr_scalar_ref_union, type: sys_bool_null}, horizontal_align_in_group$: {role: attr_memory, type: ui_enum_item_horizontal_location}, enabled$: {role: attr_scalar_ref_union, type: sys_bool_null}, title$: {role: attr_scalar, type: sys_string}, name$: {role: attr_scalar, type: sys_string}, settings_identity$: {role: attr_scalar, type: sys_string}, tooltip_representation$: {role: attr_memory, type: ui_enum_tooltip_representation}, tooltip$: {role: attr_scalar, type: sys_string}, extended_tooltip$: {role: attr_scalar, type: sys_string}, display_importance$: {role: attr_memory, type: ui_enum_display_importance}} as const satisfies SpecFields<Sys_ui_f_item>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_item>)
}

export type Sys_ui_f_decoration = typeof sys_ui_f_decoration
export class sys_ui_f_decoration extends sys_ui_f_item {

    declare link$: string
    declare onClick$: (event$: any) => void

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Decoration"} as const satisfies SpecStatic<Sys_ui_f_decoration>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_decoration>)
}
export type Sys_ui_picture = typeof sys_ui_picture
export class sys_ui_picture extends md_object {
    declare variant_set$: U<Sys_bool_null>
    declare icon$: IconifyIcon | string | readonly (IconifyIcon | string)[]

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Picture"} as const satisfies SpecStatic<Sys_ui_picture>),
        instanceFields$: () => ({variant_set$: {role: attr_scalar_ref_union, type: sys_bool_null}, icon$: {role: attr_unknown, type: null}} as const satisfies SpecFields<Sys_ui_picture>),
    } as const satisfies MdModelClassSpec<Sys_ui_picture>)
}

export type Sys_ui_color = typeof sys_ui_color
export class sys_ui_color extends md_object {
    declare r$: number
    declare g$: number
    declare b$: number

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Color"} as const satisfies SpecStatic<Sys_ui_color>),
        instanceFields$: () => ({r$: {role: attr_scalar, type: sys_integer}, g$: {role: attr_scalar, type: sys_integer}, b$: {role: attr_scalar, type: sys_integer}} as const satisfies SpecFields<Sys_ui_color>),
    } as const satisfies MdModelClassSpec<Sys_ui_color>)
}

export type Sys_ui_font = typeof sys_ui_font
export class sys_ui_font extends md_object {
    declare strikeout$: boolean
    declare name$: string
    declare scale$: number
    declare italic$: boolean
    declare underline$: boolean
    declare bold$: boolean
    declare size$: number

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Font"} as const satisfies SpecStatic<Sys_ui_font>),
        instanceFields$: () => ({strikeout$: {role: attr_scalar, type: sys_bool, code$: 1}, name$: {role: attr_scalar, type: sys_string, code$: 2}, scale$: {role: attr_scalar, type: sys_integer, code$: 3}, italic$: {role: attr_scalar, type: sys_bool, code$: 4}, underline$: {role: attr_scalar, type: sys_bool, code$: 5}, bold$: {role: attr_scalar, type: sys_bool, code$: 6}, size$: {role: attr_scalar, type: sys_integer, code$: 7}} as const satisfies SpecFields<Sys_ui_font>),
    } as const satisfies MdModelClassSpec<Sys_ui_font>)
}

export type Sys_ui_border = typeof sys_ui_border
export class sys_ui_border extends md_object {
    declare width$: number

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Border"} as const satisfies SpecStatic<Sys_ui_border>),
        instanceFields$: () => ({width$: {role: attr_scalar, type: sys_integer}} as const satisfies SpecFields<Sys_ui_border>),
    } as const satisfies MdModelClassSpec<Sys_ui_border>)
}

export type Sys_ui_shortcut = typeof sys_ui_shortcut
export class sys_ui_shortcut extends md_object {
    declare alt$: boolean
    declare ctrl$: boolean
    declare shift$: boolean
    declare key$: string

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Shortcut"} as const satisfies SpecStatic<Sys_ui_shortcut>),
        instanceFields$: () => ({alt$: {role: attr_scalar, type: sys_bool}, ctrl$: {role: attr_scalar, type: sys_bool}, shift$: {role: attr_scalar, type: sys_bool}, key$: {role: attr_scalar, type: sys_string}} as const satisfies SpecFields<Sys_ui_shortcut>),
    } as const satisfies MdModelClassSpec<Sys_ui_shortcut>)
}

export type Sys_ui_form_command = typeof sys_ui_form_command
export class sys_ui_form_command<T extends object = any> extends md_object_with_empty {
    declare required_capability$?: import("src/platform/runtime/live-capabilities").CapabilityRequirement$
    declare action$?: Sys_ui_command_event<T>
    declare associated_table$?: RuntimeAttrTree<T>
    declare parameter_usage_mode$: sys_command_parameter_usage_mode
    declare current_row_use$: ui_enum_current_row_use
    declare modifies_stored_data$: U<Sys_bool_null>
    declare only_in_all_actions$: U<Sys_bool_null>
    declare picture$: sys_ui_picture
    declare representation$: ui_enum_button_representation
    declare shortcut$: sys_ui_shortcut
    declare title$: string
    declare tooltip$: string

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Command"} as const satisfies SpecStatic<Sys_ui_form_command>),
        instanceFields$: () => ({required_capability$: {role: attr_unknown, type: null}, action$: {role: attr_event, type: null}, associated_table$: {role: attr_data_path, type: sys_string}, parameter_usage_mode$: {role: attr_memory, type: sys_command_parameter_usage_mode}, current_row_use$: {role: attr_memory, type: ui_enum_current_row_use}, modifies_stored_data$: {role: attr_scalar_ref_union, type: sys_bool_null}, only_in_all_actions$: {role: attr_scalar_ref_union, type: sys_bool_null}, picture$: {role: attr_memory, type: sys_ui_picture}, representation$: {role: attr_memory, type: ui_enum_button_representation}, shortcut$: {role: attr_memory, type: sys_ui_shortcut}, title$: {role: attr_scalar, type: sys_string}, tooltip$: {role: attr_scalar, type: sys_string}} as const satisfies SpecFields<Sys_ui_form_command>),
    } as const satisfies MdModelClassSpec<Sys_ui_form_command>)
}

export type Sys_ui_auto_command_group = {
    print_group_$?: boolean
    key$: string
    title$: string
    options$: readonly {
        key$: string
        command$: sys_ui_form_command
        shortcut$?: Shortcut$
        checked$?: boolean
        divider_before_$?: boolean
        disabled$?: boolean
    }[]
}

export type TableCommandOption$ = Sys_ui_auto_command_group["options$"][number]

export type Sys_ui_addon = typeof sys_ui_addon
export class sys_ui_addon extends sys_ui_f_item {
    declare search_interaction_$?: import("src/platform/ui/contracts/ui-interaction").UiScalarInputInteraction$
    declare search_field_interaction_$?: {select_$(path$: readonly number[], signal$: AbortSignal): Promise<boolean>}
    declare search_actions_interaction_$?: import("src/platform/ui/contracts/ui-interaction").UiSearchActionsInteraction$
    declare type$: ui_enum_form_item_addition_type
    declare owner$: (sys_ui_f_item & {readonly search_controller_$: DynamicSearchController$ | undefined}) | undefined
    declare readonly set_element_$: (element$: HTMLElement | null) => void
    declare context_menu$: string //todo
    declare child_items$: string //todo

    render$() {
        const owner$ = this.owner$
        if (owner$ && !owner$.search_controller_$ && (owner$.metadata_$ === sys_ui_f_tree_view || owner$.metadata_$.prototype instanceof sys_ui_f_tree_view)) {
            const tree$ = owner$ as sys_ui_f_tree_view<any> & RuntimeItem<any>
            if (this.type$ !== ui_enum_form_item_addition_type.search_string_representation$ || !tree$.row_search_text$) {
                throw new Error("Tree search requires a search string addition and a row text provider")
            }
            ;(this as this & RuntimeItem<any>).depend_on_item_version_$(tree$)
            return <TreeSearchAddition$ item$={this} tree$={tree$}/>
        }
        return <DynamicSearchAddition$ item$={this}/>
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Item Addition"} as const satisfies SpecStatic<Sys_ui_addon>),
        instanceFields$: () => ({owner$: {role: attr_unknown, type: null}, type$: {role: attr_memory, type: ui_enum_form_item_addition_type}, context_menu$: {role: attr_scalar, type: sys_todo}, child_items$: {role: attr_scalar, type: sys_todo}} as const satisfies SpecFields<Sys_ui_addon>),
    } as const satisfies MdModelClassSpec<Sys_ui_addon>)
}


export type Sys_ui_f_tree = typeof sys_ui_f_tree
export class sys_ui_f_tree<DataPath$ = RuntimeAttrTree<any>> extends sys_ui_f_item {
    declare fixed_row_height$: number
    declare interaction_$?: import("src/platform/ui/contracts/ui-interaction").UiTreeInteraction$<TreeDataPathRuntimeRow<DataPath$>>
    get search_controller_$(): DynamicSearchController$ | undefined { return undefined }
    get window_controller_$(): TreeWindowController$ | undefined { return undefined }
    declare readonly rowPath_$: TreeDataPathRuntimeRow<DataPath$>
    /** Configure subscriptions for the detached copy edited by the standard row form. */
    declare on_row_editor_open$?: (editor$: {
        readonly row$: TreeDataPathRow<DataPath$>
        readonly path_$: TreeDataPathRow<DataPath$>
        readonly use$: <T extends unknown[]>(...paths$: T) => (listener$: (...values$: T) => void) => () => void
    }) => void
    declare dispatch_table_shortcut_$?: (event$: KeyboardEvent, current$: () => boolean, bound$: ReadonlySet<string>) => boolean
    declare add_row_$: (parameter$?: unknown, clone$?: boolean) => unknown
    declare delete_row_$?: () => unknown
    declare edit_row_$?: () => unknown
    declare sort_ascending_$?: () => unknown
    declare sort_descending_$?: () => unknown
    declare sort_recursive_ascending_$?: () => unknown
    declare sort_recursive_descending_$?: () => unknown
    declare has_sortable_columns_$?: () => boolean
    declare can_sort_current_column_$?: () => boolean
    declare sort_column_title_$?: () => string | undefined
    declare auto_add_incomplete$: U<Sys_bool_null>
    declare auto_insert_new_row$: U<Sys_bool_null>

    declare auto_max_height_in_table_rows$: U<Sys_bool_null>
    declare auto_max_card_height$: U<Sys_bool_null>

    declare auto_mark_incomplete$: U<Sys_bool_null>
    declare default_item$: U<Sys_bool_null>
    declare height_control_variant$: ui_enum_item_height_control_variant
    declare vertical_scroll_bar$: ui_enum_scroll_bar_use
    declare vertical_lines$: U<Sys_bool_null>
    declare mobile_device_table_type$: ui_enum_form_table_type
    declare output$: ui_enum_use_output
    /** Local collections expose row IDs; dynamic lists expose their complete server keys. */
    declare selected_rows$: readonly import("src/platform/ui/form/form-row-runtime").FormRowKey$[]

    declare height_in_table_rows$: number

    declare footer_height$: number
    declare header_height$: number
    declare horizontal_scroll_bar$: ui_enum_scroll_bar_use
    declare horizontal_lines$: U<Sys_bool_null>
    declare refresh_request$: string //todo
    declare change_row_order$: U<Sys_bool_null>
    declare change_row_set$: U<Sys_bool_null>
    declare current_row_use$: ui_enum_current_row_use
    declare rows_picture$: sys_ui_picture
    declare icon_colors_save_key$: string
    declare shape_colors_save_key$: string

    declare max_height_in_table_rows$: number
    declare max_card_height$: number

    declare multiple_choice$: U<Sys_bool_null>
    declare initial_row_activation$: ui_enum_initial_row_activation
    declare initial_tree_view$: ui_enum_initial_tree_view
    declare initial_list_view$: ui_enum_initial_list_view
    declare icon_color_palette_description$: string //todo
    declare shape_color_palette_description$: string //todo
    declare mark_incomplete$: U<Sys_bool_null>
    declare mark_required_complete$: U<Sys_bool_null>
    declare show_command_bar$: U<Sys_bool_null>
    declare representation$: ui_enum_table_representation
    declare cell_hyperlinks_representation$: ui_enum_cell_hyperlinks_representation
    declare view_status_representation$: sys_ui_addon
    declare search_string_representation$: sys_ui_addon
    declare card_behavior_on_vertical_compression$: ui_enum_card_behavior_on_vertical_compression
    declare on_main_server_unavalable_behavior$: ui_enum_on_main_server_unavalable_behavior
    declare behavior_on_horizontal_compression$: ui_enum_table_behavior_on_horizontal_compression
    declare footer$: U<Sys_bool_null>
    declare child_items$: string //todo
    declare search_on_input$: ui_enum_search_on_input

    declare command_bar_location$: ui_enum_form_command_bar_location
    declare hierarchy_panel_location$: ui_enum_hierarchy_panel_location
    declare view_status_location$: ui_enum_view_status_location
    declare search_string_location$: ui_enum_search_string_location
    declare search_control_location$: ui_enum_search_control_location
    declare data_path$: DataPath$

    declare row_picture_data_path$: string | number | boolean | sys_ui_picture
    declare enable_start_drag$: U<Sys_bool_null>
    declare enable_drag$: U<Sys_bool_null>

    declare row_input_mode$: ui_enum_table_row_input_mode
    declare choice_mode$: U<Sys_bool_null>
    declare selection_mode$: ui_enum_table_selection_mode
    declare row_selection_mode$: ui_enum_table_row_selection_mode
    declare save_colors$: U<Sys_bool_null>
    declare shortcut$: sys_ui_shortcut
    declare current_parent$: string //todo
    declare current_item$: sys_ui_f_field | undefined
    declare editing_$?: () => boolean
    declare end_edit_row_$?: (cancel_edit$: boolean) => Promise<boolean>
    declare invalidate_fill_check_marks_$?: () => void
    declare focus_fill_check_cell_$?: (row$: Row<any>, column$?: sys_ui_f_field, fieldName$?: string, current$?: () => boolean) => boolean
    declare on_start_edit$?: Sys_ui_f_tree_on_start_edit_event<this>
    declare on_edit_end$?: Sys_ui_f_tree_on_edit_end_event<this>
    declare on_activate_cell$?: Sys_ui_event<this>
    declare on_change$?: Sys_ui_event<this>
    declare skip_on_input$: U<Sys_bool_null>
    declare on_activate_row$?: Sys_ui_event<this>
    declare on_activate_field$?: Sys_ui_event<this>
    declare current_row$: TreeDataPathRuntimeRow<DataPath$> | undefined
    declare on_after_delete_row$?: Sys_ui_f_tree_on_after_delete_row_event<this>
    declare on_before_add_row$?: Sys_ui_f_tree_on_before_add_row_event<this>
    declare on_before_delete_row$?: Sys_ui_f_tree_on_before_delete_row_event<this>
    declare on_before_edit_end$?: Sys_ui_f_tree_on_before_edit_end_event<this>
    declare on_before_row_change$?: Sys_ui_f_tree_on_before_row_change_event<this>
    declare on_selection$?: Sys_ui_f_tree_on_selection_event<this>
    declare on_choice_processing$?: Sys_ui_f_tree_on_choice_processing_event<this>
    declare row_actions_show_type$: ui_enum_row_actions_show_type
    declare read_only$: U<Sys_bool_null>
    declare search_control$: sys_ui_addon
    declare border_color$: sys_ui_color
    declare text_color$: sys_ui_color
    declare title_text_color$: sys_ui_color
    declare back_color$: sys_ui_color
    declare use_alternation_row_color$: U<Sys_bool_null>
    declare header$: U<Sys_bool_null>

    declare title_font$: sys_ui_font
    declare get_list_settings_auto_commands_$?: () => Record<string, sys_ui_form_command>
    declare get_list_settings_auto_command_groups_$?: () => readonly Sys_ui_auto_command_group[]

    get_auto_commands_$(): Record<string, sys_ui_form_command> {
        return {...Object.fromEntries(entriesIncludingInherited(this.metadata_$.commands_$ ?? {}).filter(([, command$]) => this.allows_standard_row_command_$(command$))),
            ...this.get_list_settings_auto_commands_$?.()}
    }

    get_auto_command_groups_$(): readonly Sys_ui_auto_command_group[] {
        if (this.choice_mode$ || this.form$.parameters$.choice_mode$ || this.form$.parameters$.check_mode$) return []
        return this.get_list_settings_auto_command_groups_$?.() ?? []
    }

    get row_actions_enabled_$() {
        return this.row_actions_show_type$ !== ui_enum_row_actions_show_type.dont_show$ &&
            !this.choice_mode$ && !this.form$.parameters$.choice_mode$
    }

    get rows_read_only_$() {
        return this.read_only$ || this.form$.item_read_only_$(this)
    }

    declare show_pager$?: boolean
    declare row_editor_available_$?: () => boolean

    allows_standard_row_command_$(command$: sys_ui_form_command) {
        const standard$ = this.metadata_$.commands_$
        if (command$ === standard$?.edit_row$ && (this.form$.parameters$.check_mode$ || this.row_editor_available_$?.() === false)) return false
        const isRecursiveSort$ = command$ === standard$?.sort_recursive_ascending$ || command$ === standard$?.sort_recursive_descending$
        const changesRowOrder$ = command$ === standard$?.sort_ascending$ || command$ === standard$?.sort_descending$ || isRecursiveSort$
        if (changesRowOrder$) {
            if (isRecursiveSort$ && !isSubtype$(this.metadata_$, sys_ui_f_tree_view)) return false
            if (this.choice_mode$ || this.form$.parameters$.choice_mode$ || this.form$.parameters$.check_mode$ ||
                this.change_row_order$ === false || this.has_sortable_columns_$?.() === false ||
                (this as this & {attributes$?: {data_path$?: {frozen$?: boolean}}}).attributes$?.data_path$?.frozen$ === true) return false
            if (this.form$.item_stored_data_$(this) && this.rows_read_only_$) return false
            return true
        }
        const changesRowSet$ = command$ === standard$?.add_row$ || command$ === standard$?.add_sub_row$ || command$ === standard$?.copy_row$ || command$ === standard$?.delete_row$
        if (!changesRowSet$ && command$ !== standard$?.edit_row$) return true
        return !(this.choice_mode$ || this.form$.parameters$.choice_mode$ || changesRowSet$ && this.change_row_set$ === false || this.rows_read_only_$)
    }

    authored_table_commands_$(standard$: readonly TableCommandOption$[] = []): TableCommandOption$[] {
        const options$: TableCommandOption$[] = []
        for (const member$ of Object.values(this.form$.items$) as sys_ui_f_button[]) {
            if (typeof member$.table_command_source_$ !== "function" ||
                member$.visible$ === false || member$.table_command_source_$() !== this) continue
            const command$ = member$.standard_command_key$ ? standard$.find(o$ => o$.key$ === member$.standard_command_key$)?.command$ : member$.command$
            if (command$?.current_row_use$ !== ui_enum_current_row_use.use$ &&
                command$?.parameter_usage_mode$ !== sys_command_parameter_usage_mode.multi_row$) continue
            if (!this.allows_standard_row_command_$(command$)) continue
            options$.push({key$: member$.standard_command_key$ || member$.name$, command$, shortcut$: effectiveShortcut$(member$.shortcut$, command$.shortcut$), disabled$: member$.enabled$ === false})
        }
        return options$
    }

    get_row_commands_$(row$: TreeDataPathRuntimeRow<DataPath$>): readonly TableCommandOption$[] {
        return Object.entries(this.get_auto_commands_$()).filter(([, command$]) =>
            command$.current_row_use$ === ui_enum_current_row_use.use$ && this.allows_standard_row_command_$(command$))
            .map(([key$, command$]) => ({key$, command$}))
    }

    get_bulk_commands_$(): readonly TableCommandOption$[] {
        return this.authored_table_commands_$().filter(o$ => o$.command$.parameter_usage_mode$ === sys_command_parameter_usage_mode.multi_row$)
    }

    depend_on_table_layout_$() {
        const runtime$ = this as this & RuntimeItem<any>
        const suppliers$ = new Set<{readonly version$: number}>([runtime$.form$.Form$])
        const collectWidthSuppliers$ = (item$: sys_ui_f_item & RuntimeItem<any>) => {
            const metadata$ = item$.metadata_$
            if (metadata$ === sys_ui_f_field || metadata$.prototype instanceof sys_ui_f_field ||
                metadata$ === sys_ui_f_group_columns || metadata$.prototype instanceof sys_ui_f_group_columns) {
                suppliers$.add(item$)
                item$.child_items_$.forEach(child$ => collectWidthSuppliers$(child$ as unknown as sys_ui_f_item & RuntimeItem<any>))
            }
        }
        runtime$.child_items_$.forEach(child$ => collectWidthSuppliers$(child$ as unknown as sys_ui_f_item & RuntimeItem<any>))
        runtime$.depend_on_item_version_$(...suppliers$)
    }

    render$() {
        this.depend_on_table_layout_$()
        return <MaterializedTreeJSX item$={this}/>
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Table"} as const satisfies SpecStatic<Sys_ui_f_tree>),
        commands$: () => ({
            add_row$: {title$: "Add row", action$: addTreeRow$, shortcut$: {key$: "Insert"}},
            copy_row$: {title$: "Copy row", action$: copyTreeRow$, shortcut$: {key$: "F9"}, current_row_use$: ui_enum_current_row_use.use$, only_in_all_actions$: true},
            delete_row$: {title$: "Delete row", action$: deleteTreeRow$, shortcut$: {key$: "Delete"}, current_row_use$: ui_enum_current_row_use.use$},
            edit_row$: {title$: "Edit row", action$: editTreeRow$, shortcut$: {key$: "F2"}, current_row_use$: ui_enum_current_row_use.use$},
            sort_ascending$: {title$: "Sort ascending", action$: sortTreeAscending$, picture$: {icon$: sortAlphabeticalAscending}, only_in_all_actions$: true},
            sort_descending$: {title$: "Sort descending", action$: sortTreeDescending$, picture$: {icon$: sortAlphabeticalDescending}, only_in_all_actions$: true},
            sort_recursive_ascending$: {title$: "Sort ascending (recursively)", action$: sortTreeRecursiveAscending$, picture$: {icon$: sortAlphabeticalAscending}, only_in_all_actions$: true},
            sort_recursive_descending$: {title$: "Sort descending (recursively)", action$: sortTreeRecursiveDescending$, picture$: {icon$: sortAlphabeticalDescending}, only_in_all_actions$: true},
        } as const satisfies SpecCommands),
        instanceFields$: () => ({fixed_row_height$: {role: attr_scalar, type: sys_integer}, auto_add_incomplete$: {role: attr_scalar_ref_union, type: sys_bool_null}, auto_insert_new_row$: {role: attr_scalar_ref_union, type: sys_bool_null}, auto_max_height_in_table_rows$: {role: attr_scalar_ref_union, type: sys_bool_null}, auto_max_card_height$: {role: attr_scalar_ref_union, type: sys_bool_null}, auto_mark_incomplete$: {role: attr_scalar_ref_union, type: sys_bool_null}, default_item$: {role: attr_scalar_ref_union, type: sys_bool_null}, height_control_variant$: {role: attr_memory, type: ui_enum_item_height_control_variant}, vertical_scroll_bar$: {role: attr_memory, type: ui_enum_scroll_bar_use}, vertical_lines$: {role: attr_scalar_ref_union, type: sys_bool_null}, mobile_device_table_type$: {role: attr_memory, type: ui_enum_form_table_type}, output$: {role: attr_memory, type: ui_enum_use_output}, selected_rows$: {role: attr_unknown, type: null}, height_in_table_rows$: {role: attr_scalar, type: sys_integer}, footer_height$: {role: attr_scalar, type: sys_integer}, header_height$: {role: attr_scalar, type: sys_integer}, horizontal_scroll_bar$: {role: attr_memory, type: ui_enum_scroll_bar_use}, horizontal_lines$: {role: attr_scalar_ref_union, type: sys_bool_null}, refresh_request$: {role: attr_scalar, type: sys_todo}, change_row_order$: {role: attr_scalar_ref_union, type: sys_bool_null}, change_row_set$: {role: attr_scalar_ref_union, type: sys_bool_null}, current_row_use$: {role: attr_memory, type: ui_enum_current_row_use}, rows_picture$: {role: attr_memory, type: sys_ui_picture}, icon_colors_save_key$: {role: attr_scalar, type: sys_string}, shape_colors_save_key$: {role: attr_scalar, type: sys_string}, max_height_in_table_rows$: {role: attr_scalar, type: sys_integer}, max_card_height$: {role: attr_scalar, type: sys_integer}, multiple_choice$: {role: attr_scalar_ref_union, type: sys_bool_null}, initial_row_activation$: {role: attr_memory, type: ui_enum_initial_row_activation}, initial_tree_view$: {role: attr_memory, type: ui_enum_initial_tree_view}, initial_list_view$: {role: attr_memory, type: ui_enum_initial_list_view}, icon_color_palette_description$: {role: attr_scalar, type: sys_todo}, shape_color_palette_description$: {role: attr_scalar, type: sys_todo}, mark_incomplete$: {role: attr_scalar_ref_union, type: sys_bool_null}, mark_required_complete$: {role: attr_scalar_ref_union, type: sys_bool_null}, show_command_bar$: {role: attr_scalar_ref_union, type: sys_bool_null}, representation$: {role: attr_memory, type: ui_enum_table_representation}, cell_hyperlinks_representation$: {role: attr_memory, type: ui_enum_cell_hyperlinks_representation}, view_status_representation$: {role: attr_memory, type: sys_ui_addon}, search_string_representation$: {role: attr_memory, type: sys_ui_addon}, card_behavior_on_vertical_compression$: {role: attr_memory, type: ui_enum_card_behavior_on_vertical_compression}, on_main_server_unavalable_behavior$: {role: attr_memory, type: ui_enum_on_main_server_unavalable_behavior}, behavior_on_horizontal_compression$: {role: attr_memory, type: ui_enum_table_behavior_on_horizontal_compression}, footer$: {role: attr_scalar_ref_union, type: sys_bool_null}, child_items$: {role: attr_scalar, type: sys_todo}, search_on_input$: {role: attr_memory, type: ui_enum_search_on_input}, command_bar_location$: {role: attr_memory, type: ui_enum_form_command_bar_location}, hierarchy_panel_location$: {role: attr_memory, type: ui_enum_hierarchy_panel_location}, view_status_location$: {role: attr_memory, type: ui_enum_view_status_location}, search_string_location$: {role: attr_memory, type: ui_enum_search_string_location}, search_control_location$: {role: attr_memory, type: ui_enum_search_control_location}, data_path$: {role: attr_unknown, type: null}, row_picture_data_path$: {role: attr_data_path, type: sys_string}, enable_start_drag$: {role: attr_scalar_ref_union, type: sys_bool_null}, enable_drag$: {role: attr_scalar_ref_union, type: sys_bool_null}, row_input_mode$: {role: attr_memory, type: ui_enum_table_row_input_mode}, choice_mode$: {role: attr_scalar_ref_union, type: sys_bool_null}, selection_mode$: {role: attr_memory, type: ui_enum_table_selection_mode}, row_selection_mode$: {role: attr_memory, type: ui_enum_table_row_selection_mode}, save_colors$: {role: attr_scalar_ref_union, type: sys_bool_null}, shortcut$: {role: attr_memory, type: sys_ui_shortcut}, current_parent$: {role: attr_scalar, type: sys_todo}, current_item$: {role: attr_unknown, type: null}, on_start_edit$: {role: attr_event, type: null}, on_edit_end$: {role: attr_event, type: null}, on_activate_cell$: {role: attr_event, type: null}, on_activate_row$: {role: attr_event, type: null}, on_change$: {role: attr_event, type: null}, skip_on_input$: {role: attr_scalar_ref_union, type: sys_bool_null}, on_activate_field$: {role: attr_event, type: null}, current_row$: {role: attr_unknown, type: null}, on_after_delete_row$: {role: attr_event, type: null}, on_before_add_row$: {role: attr_event, type: null}, on_before_delete_row$: {role: attr_event, type: null}, on_before_edit_end$: {role: attr_event, type: null}, on_before_row_change$: {role: attr_event, type: null}, on_selection$: {role: attr_event, type: null}, on_choice_processing$: {role: attr_event, type: null}, row_actions_show_type$: {role: attr_memory, type: ui_enum_row_actions_show_type}, read_only$: {role: attr_scalar_ref_union, type: sys_bool_null}, search_control$: {role: attr_memory, type: sys_ui_addon}, border_color$: {role: attr_memory, type: sys_ui_color}, text_color$: {role: attr_memory, type: sys_ui_color}, title_text_color$: {role: attr_memory, type: sys_ui_color}, back_color$: {role: attr_memory, type: sys_ui_color}, use_alternation_row_color$: {role: attr_scalar_ref_union, type: sys_bool_null}, header$: {role: attr_scalar_ref_union, type: sys_bool_null}, title_font$: {role: attr_memory, type: sys_ui_font}} as const satisfies SpecFields<Sys_ui_f_tree>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_tree>)
}

export type Sys_ui_f_tree_view = typeof sys_ui_f_tree_view
export class sys_ui_f_tree_view<DataPath$ = RuntimeAttrTree<any>> extends sys_ui_f_tree<DataPath$> {
    declare search_query$: string
    declare row_search_text$?: (row$: TreeDataPathRuntimeRow<DataPath$>) => string
    declare select_parent_on_search_collapse_$?: boolean
    declare toggle_current_group_on_click_$?: boolean
    declare select_on_enter_$?: boolean
    declare add_sub_row_$?: (parameter$?: unknown) => unknown
    declare initial_tree_view_level$: number
    declare on_user_click$: Sys_ui_f_tree_view_on_user_click_event<this>
    declare tr_props$: Sys_ui_f_tree_row_props<TreeDataPathRow<DataPath$>>

    get current_data$(): TreeDataPathRuntimeRow<DataPath$> | undefined {
        return this.current_row$ && (this.data_path$ as RuntimeTreeDataPath<DataPath$>)?.resolve_current_data$(this.current_row$)
    }

    get_auto_commands_$() { return super.get_auto_commands_$() }
    get_auto_command_groups_$() { return super.get_auto_command_groups_$() }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Table Value Table Extension"} as const satisfies SpecStatic<Sys_ui_f_tree_view>),
        commands$: () => ({
            add_row$: {title$: "Add row", action$: addTreeRow$, shortcut$: {key$: "Insert"}},
            add_sub_row$: {title$: "Add sub row", action$: addTreeSubRow$, current_row_use$: ui_enum_current_row_use.use$},
        } as const satisfies SpecCommands),
        instanceFields$: () => ({
            search_query$: {role: attr_scalar, type: sys_string},
            row_search_text$: {role: attr_unknown, type: null},
            initial_tree_view_level$: {role: attr_scalar, type: sys_integer}, on_user_click$: {role: attr_event, type: null}, tr_props$: {role: attr_unknown, type: null}
        } as const satisfies SpecFields<Sys_ui_f_tree_view>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_tree_view>)
}

export type Sys_ui_f_list_view = typeof sys_ui_f_list_view
export class sys_ui_f_list_view<DataPath$ = RuntimeAttrTree<any>> extends sys_ui_f_tree<DataPath$> {
    get current_data$(): TreeDataPathRuntimeRow<DataPath$> | undefined {
        return this.current_row$ && (this.data_path$ as RuntimeTreeDataPath<DataPath$>)?.resolve_current_data$(this.current_row$)
    }
    get_auto_commands_$() { return super.get_auto_commands_$() }
    get_auto_command_groups_$() { return super.get_auto_command_groups_$() }
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form List View"} as const satisfies SpecStatic<Sys_ui_f_list_view>),
        instanceFields$: () => ({} as const satisfies SpecFields<Sys_ui_f_list_view>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_list_view>)
}

export type Sys_ui_f_table_view = typeof sys_ui_f_table_view
export class sys_ui_f_table_view<DataPath$ = RuntimeAttrTree<any>> extends sys_ui_f_tree<DataPath$> {
    declare row_filter$: string //todo

    get current_data$(): TreeDataPathRuntimeRow<DataPath$> | undefined {
        return this.current_row$ && (this.data_path$ as RuntimeTreeDataPath<DataPath$>)?.resolve_current_data$(this.current_row$)
    }
    get has_current_data_$(): boolean { return this.current_data$ != null }
    get_auto_commands_$() { return super.get_auto_commands_$() }
    get_auto_command_groups_$() { return super.get_auto_command_groups_$() }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Table Value Table Extension"} as const satisfies SpecStatic<Sys_ui_f_table_view>),
        instanceFields$: () => ({row_filter$: {role: attr_scalar, type: sys_todo}} as const satisfies SpecFields<Sys_ui_f_table_view>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_table_view>)
}

type EditWarningField$ = {
    warning_on_edit_representation$?: ui_enum_warning_on_edit_representation
    warning_on_edit$?: string
    attributes$?: {data_path$?: unknown}
    form$?: RuntimeForm<any>
}

export function editWarning$(item$: EditWarningField$) {
    const mode$ = item$.warning_on_edit_representation$
    if (mode$ === ui_enum_warning_on_edit_representation.dont_show$) return
    const field$ = item$.attributes$?.data_path$
    const main$ = item$.form$?.parameters$.main$
    const numbered$ = field$ instanceof attr_standard &&
        (main$ instanceof md_document || main$ instanceof md_catalog || main$ instanceof md_characteristic_type_plan) &&
        field$ === main$.metadata_$.fields_$.code$ &&
        (main$.metadata_$ as Md_document | typeof md_catalog | typeof md_characteristic_type_plan).auto_numbering$ !== false
    if (!numbered$ && mode$ !== ui_enum_warning_on_edit_representation.show$) return
    if (item$.warning_on_edit$) return item$.warning_on_edit$
    if (!numbered$) return "Continue editing?"
    return main$ instanceof md_document ? "Document numbers are assigned automatically.\nContinue editing?"
        : "Codes are assigned automatically.\nContinue editing?"
}

export function skipOnDataEntry$(item$: EditWarningField$ & {skip_on_input$?: U<Sys_bool_null>}) {
    return item$.skip_on_input$ ?? !!editWarning$(item$)
}

export type Sys_ui_f_field = typeof sys_ui_f_field
export class sys_ui_f_field extends sys_ui_f_item {
    declare password_mode$: U<Sys_bool_null>
    declare mark_negatives$: U<Sys_bool_null>
    declare sort_interaction_$?: import("src/platform/ui/contracts/ui-interaction").UiTreePressTarget$<HTMLButtonElement>

    declare use_always$: boolean
    declare choice_parameters$: readonly ChoiceFixedInput$[]
    declare choice_parameter_links$: readonly ChoiceLinkInput$[]
    declare html_id$: string
    declare on_change$?: Sys_ui_f_field_on_change_event<this>
    declare custom_table_cell$: RuntimeTreeCell<any> | null
    declare auto_cell_height$: U<Sys_bool_null>
    declare auto_width_in_table$: U<Sys_bool_null>
    declare default_item$: U<Sys_bool_null>
    declare cell_hyperlink_display_variant$: string //todo

    declare type$: ui_enum_form_field_type

    declare cell_hyperlink$: U<Sys_bool_null>

    declare footer_horizontal_align$: ui_enum_item_horizontal_location
    declare header_horizontal_align$: ui_enum_item_horizontal_location
    declare context_menu$: string //todo
    declare cell_mark$: string //todo
    declare show_in_card$: U<Sys_bool_null>
    declare show_in_footer$: U<Sys_bool_null>
    declare show_in_header$: U<Sys_bool_null>
    declare show_title_in_card$: U<Sys_bool_null>
    declare cell_hyperlink_representation$: string //todo
    declare warning_on_edit_representation$: ui_enum_warning_on_edit_representation
    declare appearance_in_card$: ui_enum_appearance_variant_in_card
    declare on_main_server_unavalable_behavior$: ui_enum_on_main_server_unavalable_behavior

    declare warning_on_edit$: string
    declare skip_on_input$: U<Sys_bool_null>
    declare data_path$: unknown
    declare footer_data_path$: unknown
    declare edit_mode$: ui_enum_column_edit_mode
    declare table$: string //todo
    declare footer_text$: string
    declare read_only$: U<Sys_bool_null>
    declare fixing_in_table$: ui_enum_fixing_in_table
    declare fix_in_card$: U<Sys_bool_null>
    declare width_in_card$: number
    declare footer_picture$: sys_ui_picture
    declare header_picture$: sys_ui_picture
    declare type_restriction$: Md_root
    declare shortcut$: sys_ui_shortcut
    declare title_text_color$: sys_ui_color
    declare footer_text_color$: sys_ui_color
    declare title_back_color$: sys_ui_color
    declare footer_back_color$: sys_ui_color
    declare title_font$: sys_ui_font
    declare footer_font$: sys_ui_font
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Field"} as const satisfies SpecStatic<Sys_ui_f_field>),
        instanceFields$: () => ({password_mode$: {role: attr_scalar_ref_union, type: sys_bool_null}, mark_negatives$: {role: attr_scalar_ref_union, type: sys_bool_null}, width$: {role: attr_scalar, type: sys_integer, code$: 2}, horizontal_stretch$: {role: attr_scalar_ref_union, type: sys_bool_null, code$: 3}, use_always$: {role: attr_scalar, type: sys_bool, code$: 1}, choice_parameters$: {role: attr_unknown, type: null}, choice_parameter_links$: {role: attr_unknown, type: null}, html_id$: {role: attr_scalar, type: sys_string}, custom_table_cell$: {role: attr_unknown, type: null}, auto_cell_height$: {role: attr_scalar_ref_union, type: sys_bool_null}, auto_width_in_table$: {role: attr_scalar_ref_union, type: sys_bool_null}, default_item$: {role: attr_scalar_ref_union, type: sys_bool_null}, cell_hyperlink_display_variant$: {role: attr_scalar, type: sys_todo}, type$: {role: attr_memory, type: ui_enum_form_field_type}, cell_hyperlink$: {role: attr_scalar_ref_union, type: sys_bool_null}, footer_horizontal_align$: {role: attr_memory, type: ui_enum_item_horizontal_location}, header_horizontal_align$: {role: attr_memory, type: ui_enum_item_horizontal_location}, context_menu$: {role: attr_scalar, type: sys_todo}, cell_mark$: {role: attr_scalar, type: sys_todo}, show_in_card$: {role: attr_scalar_ref_union, type: sys_bool_null}, show_in_footer$: {role: attr_scalar_ref_union, type: sys_bool_null}, show_in_header$: {role: attr_scalar_ref_union, type: sys_bool_null}, show_title_in_card$: {role: attr_scalar_ref_union, type: sys_bool_null}, cell_hyperlink_representation$: {role: attr_scalar, type: sys_todo}, warning_on_edit_representation$: {role: attr_memory, type: ui_enum_warning_on_edit_representation}, appearance_in_card$: {role: attr_memory, type: ui_enum_appearance_variant_in_card}, on_main_server_unavalable_behavior$: {role: attr_memory, type: ui_enum_on_main_server_unavalable_behavior}, warning_on_edit$: {role: attr_scalar, type: sys_string}, skip_on_input$: {role: attr_scalar_ref_union, type: sys_bool_null}, data_path$: {role: attr_data_path, type: sys_string}, footer_data_path$: {role: attr_data_path, type: sys_string}, edit_mode$: {role: attr_memory, type: ui_enum_column_edit_mode}, table$: {role: attr_scalar, type: sys_todo}, footer_text$: {role: attr_scalar, type: sys_string}, read_only$: {role: attr_scalar_ref_union, type: sys_bool_null}, fixing_in_table$: {role: attr_memory, type: ui_enum_fixing_in_table}, fix_in_card$: {role: attr_scalar_ref_union, type: sys_bool_null}, width_in_card$: {role: attr_scalar, type: sys_integer}, footer_picture$: {role: attr_memory, type: sys_ui_picture}, header_picture$: {role: attr_memory, type: sys_ui_picture}, type_restriction$: {role: attr_type, type: md_root}, shortcut$: {role: attr_memory, type: sys_ui_shortcut}, title_text_color$: {role: attr_memory, type: sys_ui_color}, footer_text_color$: {role: attr_memory, type: sys_ui_color}, title_back_color$: {role: attr_memory, type: sys_ui_color}, footer_back_color$: {role: attr_memory, type: sys_ui_color}, title_font$: {role: attr_memory, type: sys_ui_font}, footer_font$: {role: attr_memory, type: sys_ui_font}} as const satisfies SpecFields<Sys_ui_f_field>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_field>)

    render$(): ReactNode { return null }
}

export type Sys_ui_f_group = typeof sys_ui_f_group
export class sys_ui_f_group extends sys_ui_f_item {
    declare type$: ui_enum_form_group_type

    declare enable_content_change$: U<Sys_bool_null>

    declare shortcut$: sys_ui_shortcut
    declare read_only$: U<Sys_bool_null>
    declare title_text_color$: sys_ui_color

    declare title_font$: sys_ui_font

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Group"} as const satisfies SpecStatic<Sys_ui_f_group>),
        instanceFields$: () => ({type$: {role: attr_memory, type: ui_enum_form_group_type}, enable_content_change$: {role: attr_scalar_ref_union, type: sys_bool_null}, shortcut$: {role: attr_memory, type: sys_ui_shortcut}, read_only$: {role: attr_scalar_ref_union, type: sys_bool_null}, title_text_color$: {role: attr_memory, type: sys_ui_color}, title_font$: {role: attr_memory, type: sys_ui_font}} as const satisfies SpecFields<Sys_ui_f_group>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_group>)
}

export type Sys_ui_f_field_not_ready = typeof sys_ui_f_field_not_ready
export class sys_ui_f_field_not_ready extends sys_ui_f_field {
    declare not_ready_place_holder$: string

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Field Not Ready"} as const satisfies SpecStatic<Sys_ui_f_field_not_ready>),
        instanceFields$: () => ({not_ready_place_holder$: {role: attr_scalar, type: sys_string}} as const satisfies SpecFields<Sys_ui_f_field_not_ready>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_field_not_ready>)
}

export type Sys_ui_f_field_input = typeof sys_ui_f_field_input
export class sys_ui_f_field_input extends sys_ui_f_field {
    /** Mounted scalar renderer; excluded from metadata and persistence. */
    declare interaction_$?: import("src/platform/ui/contracts/ui-interaction").UiScalarInputInteraction$
    declare reference_interaction_$?: import("src/platform/ui/contracts/ui-interaction").UiReferenceInputInteraction$
    declare auxiliary_interaction_$?: import("src/platform/ui/contracts/ui-interaction").UiFieldAuxiliaryInteraction$
    declare auto_complete$?: Sys_ui_f_field_input_auto_complete_event<this>
    declare on_edit_text_change$?: Sys_ui_f_field_input_on_edit_text_change_event<this>
    declare on_start_choice$?: Sys_ui_f_field_input_on_start_choice_event<this>
    declare on_start_list_choice$?: Sys_ui_f_field_input_on_start_list_choice_event<this>
    declare on_choice_processing$?: Sys_ui_f_field_input_on_choice_processing_event<this>
    declare on_text_edit_end$?: Sys_ui_f_field_input_on_text_edit_end_event<this>
    declare on_opening$?: Sys_ui_standard_processing_event<this>
    declare on_clearing$?: Sys_ui_standard_processing_event<this>
    declare on_tuning$?: Sys_ui_f_field_input_on_tuning_event<this>
    declare creating$?: Sys_ui_standard_processing_event<this>
    declare auto_choice_incomplete$: U<Sys_bool_null>

    declare auto_mark_incomplete$: U<Sys_bool_null>
    declare auto_show_clear_button$: U<Sys_bool_null>
    declare wrap$: U<Sys_bool_null>
    declare quick_choice$: U<Sys_bool_null>
    declare choose_type$: U<Sys_bool_null>
    declare selected_text$: string

    declare choice_list_height$: number
    declare multiple_values_hyperlink$: U<Sys_bool_null>
    declare choice_button_title$: string
    declare choice_button$: U<Sys_bool_null>
    declare drop_list_button$: U<Sys_bool_null>
    declare open_button$: U<Sys_bool_null>
    declare clear_button$: U<Sys_bool_null>
    declare spin_button$: U<Sys_bool_null>
    declare create_button$: U<Sys_bool_null>
    declare choice_list_button$: U<Sys_bool_null>

    declare max_value$: number
    declare mask$: string
    declare regexp$?: string
    declare min_value$: number
    declare multi_line$: U<Sys_bool_null>
    declare mark_incomplete$: U<Sys_bool_null>
    declare mark_required_complete$: U<Sys_bool_null>
    declare show_check_boxes_in_drop_list_when_input_multiple_values$: U<Sys_bool_null>

    declare auto_fill_hint$: string
    declare input_hint$: string
    declare drop_list_hint$: string
    declare multiple_value_value_data_path$: string
    declare multiple_value_picture_data_path$: string
    declare multiple_value_presentation_data_path$: string
    declare text_size$: number
    declare allow_input_empty_multiple_values$: U<Sys_bool_null>
    declare allow_multiple_values_duplicates$: U<Sys_bool_null>
    declare type_domain_enabled$: U<Sys_bool_null>

    declare extended_edit$: U<Sys_bool_null>
    declare multiple_values_extended_edit$: U<Sys_bool_null>
    declare text_edit$: U<Sys_bool_null>
    declare time_choice_mode$: string //todo
    declare list_choice_mode$: U<Sys_bool_null>

    declare type_link$: string //todo
    declare choice_list$: RuntimeAttrTable<value_list_item_any>
    declare multiple_value_picture_shape$: string //todo
    declare choice_form$: string
    declare format$: string
    declare edit_format$: string

    declare drop_list_width$: number
    declare available_types$: attr_type_list_wrapper
    declare picture$: sys_ui_picture
    declare choice_button_picture$: sys_ui_picture
    declare multiple_values_picture$: sys_ui_picture
    declare border_color$: sys_ui_color
    declare text_color$: sys_ui_color
    declare multiple_values_text_color$: sys_ui_color
    declare back_color$: sys_ui_color
    declare multiple_values_back_color$: sys_ui_color

    declare multiple_values_font$: sys_ui_font
    declare multiple_value_picture_size$: ui_enum_picture_size
    declare auto_capitalization_on_text_input$: ui_enum_auto_capitalization_on_text_input
    declare auto_correction_on_text_input$: ui_enum_auto_correction_on_text_input
    declare auto_show_open_button$: ui_enum_auto_show_open_button_mode
    declare height_control_variant$: ui_enum_item_height_control_variant
    declare choice_folders_and_items$: ui_enum_folders_and_items
    declare choice_history_on_input$: ui_enum_choice_history_on_input
    declare edit_text_update$: ui_enum_edit_text_update
    declare choice_button_representation$: ui_enum_choice_button_representation
    declare spell_checking_on_text_input$: ui_enum_spell_checking_on_text_input
    declare incomplete_choice_mode$: ui_enum_incomplete_choice_mode
    declare special_text_input_mode$: ui_enum_special_text_input_mode
    declare on_screen_keyboard_return_key_text$: ui_enum_on_screen_keyboard_return_key_text
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Field Text Box"} as const satisfies SpecStatic<Sys_ui_f_field_input>),
        instanceFields$: () => ({auto_complete$: {role: attr_event, type: null, code$: 6}, on_choice_processing$: {role: attr_event, type: null, code$: 7}, auto_choice_incomplete$: {role: attr_scalar_ref_union, type: sys_bool_null}, auto_max_width$: {role: attr_scalar_ref_union, type: sys_bool_null, code$: 4}, auto_mark_incomplete$: {role: attr_scalar_ref_union, type: sys_bool_null}, auto_show_clear_button$: {role: attr_scalar_ref_union, type: sys_bool_null}, wrap$: {role: attr_scalar_ref_union, type: sys_bool_null}, quick_choice$: {role: attr_scalar_ref_union, type: sys_bool_null}, choose_type$: {role: attr_scalar_ref_union, type: sys_bool_null}, selected_text$: {role: attr_scalar, type: sys_string}, choice_list_height$: {role: attr_scalar, type: sys_integer}, multiple_values_hyperlink$: {role: attr_scalar_ref_union, type: sys_bool_null}, choice_button_title$: {role: attr_scalar, type: sys_string}, choice_button$: {role: attr_scalar_ref_union, type: sys_bool_null}, drop_list_button$: {role: attr_scalar_ref_union, type: sys_bool_null}, open_button$: {role: attr_scalar_ref_union, type: sys_bool_null}, clear_button$: {role: attr_scalar_ref_union, type: sys_bool_null}, spin_button$: {role: attr_scalar_ref_union, type: sys_bool_null}, create_button$: {role: attr_scalar_ref_union, type: sys_bool_null}, choice_list_button$: {role: attr_scalar_ref_union, type: sys_bool_null}, max_width$: {role: attr_scalar, type: sys_integer, code$: 3}, max_value$: {role: attr_scalar, type: sys_integer}, mask$: {role: attr_scalar, type: sys_string}, min_value$: {role: attr_scalar, type: sys_integer}, multi_line$: {role: attr_scalar_ref_union, type: sys_bool_null}, mark_incomplete$: {role: attr_scalar_ref_union, type: sys_bool_null}, mark_required_complete$: {role: attr_scalar_ref_union, type: sys_bool_null}, show_check_boxes_in_drop_list_when_input_multiple_values$: {role: attr_scalar_ref_union, type: sys_bool_null}, auto_fill_hint$: {role: attr_scalar, type: sys_string}, input_hint$: {role: attr_scalar, type: sys_string}, drop_list_hint$: {role: attr_scalar, type: sys_string}, multiple_value_value_data_path$: {role: attr_data_path, type: sys_string}, multiple_value_picture_data_path$: {role: attr_data_path, type: sys_string}, multiple_value_presentation_data_path$: {role: attr_data_path, type: sys_string}, text_size$: {role: attr_scalar, type: sys_integer}, allow_input_empty_multiple_values$: {role: attr_scalar_ref_union, type: sys_bool_null}, allow_multiple_values_duplicates$: {role: attr_scalar_ref_union, type: sys_bool_null}, type_domain_enabled$: {role: attr_scalar_ref_union, type: sys_bool_null}, horizontal_stretch$: {role: attr_scalar_ref_union, type: sys_bool_null, code$: 5}, extended_edit$: {role: attr_scalar_ref_union, type: sys_bool_null}, multiple_values_extended_edit$: {role: attr_scalar_ref_union, type: sys_bool_null}, text_edit$: {role: attr_scalar_ref_union, type: sys_bool_null}, time_choice_mode$: {role: attr_scalar, type: sys_todo}, list_choice_mode$: {role: attr_scalar_ref_union, type: sys_bool_null}, type_link$: {role: attr_scalar, type: sys_todo}, choice_list$: {role: attr_table, type: value_list_item_any}, multiple_value_picture_shape$: {role: attr_scalar, type: sys_todo}, choice_form$: {role: attr_scalar, type: sys_string}, format$: {role: attr_scalar, type: sys_string}, edit_format$: {role: attr_scalar, type: sys_string}, width$: {role: attr_scalar, type: sys_integer, code$: 1}, drop_list_width$: {role: attr_scalar, type: sys_integer}, available_types$: {role: attr_type_list, type: md_root}, picture$: {role: attr_memory, type: sys_ui_picture}, choice_button_picture$: {role: attr_memory, type: sys_ui_picture}, multiple_values_picture$: {role: attr_memory, type: sys_ui_picture}, border_color$: {role: attr_memory, type: sys_ui_color}, text_color$: {role: attr_memory, type: sys_ui_color}, multiple_values_text_color$: {role: attr_memory, type: sys_ui_color}, back_color$: {role: attr_memory, type: sys_ui_color}, multiple_values_back_color$: {role: attr_memory, type: sys_ui_color}, font$: {role: attr_memory, type: sys_ui_font, code$: 2}, multiple_values_font$: {role: attr_memory, type: sys_ui_font}, multiple_value_picture_size$: {role: attr_memory, type: ui_enum_picture_size}, auto_capitalization_on_text_input$: {role: attr_memory, type: ui_enum_auto_capitalization_on_text_input}, auto_correction_on_text_input$: {role: attr_memory, type: ui_enum_auto_correction_on_text_input}, auto_show_open_button$: {role: attr_memory, type: ui_enum_auto_show_open_button_mode}, height_control_variant$: {role: attr_memory, type: ui_enum_item_height_control_variant}, choice_folders_and_items$: {role: attr_memory, type: ui_enum_folders_and_items}, choice_history_on_input$: {role: attr_memory, type: ui_enum_choice_history_on_input}, edit_text_update$: {role: attr_memory, type: ui_enum_edit_text_update}, choice_button_representation$: {role: attr_memory, type: ui_enum_choice_button_representation}, spell_checking_on_text_input$: {role: attr_memory, type: ui_enum_spell_checking_on_text_input}, incomplete_choice_mode$: {role: attr_memory, type: ui_enum_incomplete_choice_mode}, special_text_input_mode$: {role: attr_memory, type: ui_enum_special_text_input_mode}, on_screen_keyboard_return_key_text$: {role: attr_memory, type: ui_enum_on_screen_keyboard_return_key_text}} as const satisfies SpecFields<Sys_ui_f_field_input>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_field_input>)

    render$() {
        const runtime$ = this as this & RuntimeItem<any>
        const suppliers$ = new Set<{readonly version$: number, readonly parent$?: unknown}>([runtime$.form$.Form$])
        let parent$ = runtime$.parent$ as {readonly version$: number, readonly parent$?: unknown} | undefined
        while (parent$) {
            // External functional composition has no materialized version contract.
            if (parent$.version$ !== undefined) suppliers$.add(parent$)
            parent$ = parent$.parent$ as typeof parent$
        }
        runtime$.depend_on_item_version_$(...suppliers$)
        const contextVersion$ = [runtime$, ...suppliers$]
            .map(item$ => `${(item$ as typeof item$ & {readonly name$?: string}).name$ ?? ""}:${item$.version$}`).join("|")
        return <MaterializedFieldInputJSX item$={this} form_scale$={runtime$.form$.Form$.scale$} font_context_version$={contextVersion$}/>
    }
}

export type Sys_ui_f_field_label = typeof sys_ui_f_field_label
export class sys_ui_f_field_label extends sys_ui_f_field {
    declare formatted_value$?: import("src/platform/ui/field/decoration/formatted-string").FormattedString$
    declare markdown$: U<Sys_bool_null>


    declare hyperlink$: U<Sys_bool_null>
    declare use_copy$: U<Sys_bool_null>

    declare format$: string

    declare border$: sys_ui_border
    declare border_color$: sys_ui_color
    declare text_color$: sys_ui_color
    declare back_color$: sys_ui_color

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Field Label"} as const satisfies SpecStatic<Sys_ui_f_field_label>),
        instanceFields$: () => ({formatted_value$: {role: attr_unknown, type: null}, markdown$: {role: attr_scalar_ref_union, type: sys_bool_null, code$: 3}, hyperlink$: {role: attr_scalar_ref_union, type: sys_bool_null}, use_copy$: {role: attr_scalar_ref_union, type: sys_bool_null}, format$: {role: attr_scalar, type: sys_string}, width$: {role: attr_scalar, type: sys_integer, code$: 1}, border$: {role: attr_memory, type: sys_ui_border}, border_color$: {role: attr_memory, type: sys_ui_color}, text_color$: {role: attr_memory, type: sys_ui_color}, back_color$: {role: attr_memory, type: sys_ui_color}, font$: {role: attr_memory, type: sys_ui_font, code$: 2}} as const satisfies SpecFields<Sys_ui_f_field_label>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_field_label>)

    render$() {
        const runtime$ = this as this & RuntimeItem<any>
        const inheritedItems$ = new Set<{readonly version$: number, readonly parent$?: unknown}>([runtime$.form$.Form$])
        const font$ = this.font$
        const usesInheritedFontContext$ = this.data_path$ !== undefined && !!(
            font$.name$ || font$.size$ || font$.scale$ || font$.bold$ || font$.italic$ || font$.underline$ || font$.strikeout$
        )
        if (this.data_path$ !== undefined) {
            let parent$ = runtime$.parent$ as {readonly version$: number, readonly parent$?: unknown} | undefined
            while (parent$) {
                if (parent$.version$ !== undefined) inheritedItems$.add(parent$)
                parent$ = parent$.parent$ as typeof parent$
            }
        }
        runtime$.depend_on_item_version_$(...inheritedItems$)
        const fontContextVersion$ = usesInheritedFontContext$ ? [runtime$, ...inheritedItems$]
            .map(item$ => `${(item$ as typeof item$ & {readonly name$?: string}).name$ ?? ""}:${item$.version$}`).join("|") : undefined
        return <FormLabelJSX item$={this} form_scale$={runtime$.form$.Form$.scale$} font_context_version$={fontContextVersion$}/>
    }
}

export type Sys_ui_f_field_picture = typeof sys_ui_f_field_picture
export class sys_ui_f_field_picture extends sys_ui_f_field {

    declare hyperlink$: U<Sys_bool_null>

    declare scale$: number
    declare zoomable$: U<Sys_bool_null>
    declare current_frame_number$: number
    declare enable_start_drag$: U<Sys_bool_null>
    declare enable_drag$: U<Sys_bool_null>

    declare file_drag_mode$: string //todo
    declare nonselected_picture_text$: string

    declare values_picture$: sys_ui_picture
    declare border$: sys_ui_border
    declare picture_color$: sys_ui_color
    declare border_color$: sys_ui_color
    declare text_color$: sys_ui_color

    declare background_show_mode$: ui_enum_picture_background_show_mode
    declare picture_size$: ui_enum_picture_size

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Field Picture"} as const satisfies SpecStatic<Sys_ui_f_field_picture>),
        instanceFields$: () => ({hyperlink$: {role: attr_scalar_ref_union, type: sys_bool_null}, scale$: {role: attr_scalar, type: sys_integer}, zoomable$: {role: attr_scalar_ref_union, type: sys_bool_null}, current_frame_number$: {role: attr_scalar, type: sys_integer}, enable_start_drag$: {role: attr_scalar_ref_union, type: sys_bool_null}, enable_drag$: {role: attr_scalar_ref_union, type: sys_bool_null}, file_drag_mode$: {role: attr_scalar, type: sys_todo}, nonselected_picture_text$: {role: attr_scalar, type: sys_string}, width$: {role: attr_scalar, type: sys_integer, code$: 1}, values_picture$: {role: attr_memory, type: sys_ui_picture}, border$: {role: attr_memory, type: sys_ui_border}, picture_color$: {role: attr_memory, type: sys_ui_color}, border_color$: {role: attr_memory, type: sys_ui_color}, text_color$: {role: attr_memory, type: sys_ui_color}, font$: {role: attr_memory, type: sys_ui_font, code$: 2}, background_show_mode$: {role: attr_memory, type: ui_enum_picture_background_show_mode}, picture_size$: {role: attr_memory, type: ui_enum_picture_size}} as const satisfies SpecFields<Sys_ui_f_field_picture>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_field_picture>)
}

export type Sys_ui_f_field_radio = typeof sys_ui_f_field_radio
export class sys_ui_f_field_radio extends sys_ui_f_field {
    declare item_title_height$: number
    declare item_height$: number
    declare columns_count$: number
    declare equal_columns_width$: U<Sys_bool_null>

    declare choice_list$: RuntimeAttrTable<value_list_item_any>
    declare item_width$: number
    declare border_color$: sys_ui_color
    declare text_color$: sys_ui_color
    declare back_color$: sys_ui_color

    declare radio_button_variant$: ui_enum_radio_button_variant
    declare tumbler_representation$: ui_enum_tumbler_representation
    declare orientation$: ui_enum_orientation

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Field Radio Button"} as const satisfies SpecStatic<Sys_ui_f_field_radio>),
        instanceFields$: () => ({item_title_height$: {role: attr_scalar, type: sys_integer}, item_height$: {role: attr_scalar, type: sys_integer}, columns_count$: {role: attr_scalar, type: sys_integer}, equal_columns_width$: {role: attr_scalar_ref_union, type: sys_bool_null}, choice_list$: {role: attr_table, type: value_list_item_any}, item_width$: {role: attr_scalar, type: sys_integer}, border_color$: {role: attr_memory, type: sys_ui_color}, text_color$: {role: attr_memory, type: sys_ui_color}, back_color$: {role: attr_memory, type: sys_ui_color}, radio_button_variant$: {role: attr_memory, type: ui_enum_radio_button_variant}, tumbler_representation$: {role: attr_memory, type: ui_enum_tumbler_representation}, orientation$: {role: attr_memory, type: ui_enum_orientation}} as const satisfies SpecFields<Sys_ui_f_field_radio>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_field_radio>)

    render$() { return <MaterializedFieldRadioJSX item$={this}/> }
}

export type Sys_ui_f_field_check_box = typeof sys_ui_f_field_check_box
export class sys_ui_f_field_check_box extends sys_ui_f_field {

    declare item_title_height$: number
    declare item_height$: number
    declare equal_items_width$: U<Sys_bool_null>

    declare three_state$: U<Sys_bool_null>
    declare edit_format$: string
    declare item_width$: number
    declare border_color$: sys_ui_color
    declare text_color$: sys_ui_color
    declare back_color$: sys_ui_color

    declare check_box_variant$: ui_enum_check_box_variant
    declare tumbler_representation$: ui_enum_tumbler_representation

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Field Check Box"} as const satisfies SpecStatic<Sys_ui_f_field_check_box>),
        instanceFields$: () => ({item_title_height$: {role: attr_scalar, type: sys_integer}, item_height$: {role: attr_scalar, type: sys_integer}, equal_items_width$: {role: attr_scalar_ref_union, type: sys_bool_null}, three_state$: {role: attr_scalar_ref_union, type: sys_bool_null}, edit_format$: {role: attr_scalar, type: sys_string}, item_width$: {role: attr_scalar, type: sys_integer}, border_color$: {role: attr_memory, type: sys_ui_color}, text_color$: {role: attr_memory, type: sys_ui_color}, back_color$: {role: attr_memory, type: sys_ui_color}, check_box_variant$: {role: attr_memory, type: ui_enum_check_box_variant}, tumbler_representation$: {role: attr_memory, type: ui_enum_tumbler_representation}} as const satisfies SpecFields<Sys_ui_f_field_check_box>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_field_check_box>)

    render$() { return <MaterializedFieldCheckBoxJSX item$={this}/> }
}

export type Sys_ui_f_field_period = typeof sys_ui_f_field_period
export class sys_ui_f_field_period extends sys_ui_f_field {

    declare empty_caption$: string
    declare border$: sys_ui_border
    declare border_color$: sys_ui_color

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Field Period"} as const satisfies SpecStatic<Sys_ui_f_field_period>),
        instanceFields$: () => ({border$: {role: attr_memory, type: sys_ui_border}, border_color$: {role: attr_memory, type: sys_ui_color}, empty_caption$: {role: attr_scalar, type: sys_string}} as const satisfies SpecFields<Sys_ui_f_field_period>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_field_period>)

    render$() { return <MaterializedFieldPeriodJSX item$={this}/> }
}

// Geometry reads descendant settings during React layout. Register those same dependencies
// with the materialized renderer so visibility and stretch changes update the enclosing groups.
function dependOnGroupLayout$(owner$: RuntimeItem<any>, container$: sys_ui_f_item) {
    for (const child$ of container$.child_items_$) {
        owner$.depend_on_item_version_$(child$ as typeof child$ & {readonly version$: number})
        if (child$.visible$ === false) continue
        const type$ = child$.metadata_$
        const usual$ = isSubtype$(type$, sys_ui_f_group_usual)
        if ((child$ as unknown as sys_ui_f_item).class_name$) continue
        if (usual$ || isSubtype$(type$, sys_ui_f_group_pages) || isSubtype$(type$, sys_ui_f_group_page))
            dependOnGroupLayout$(owner$, child$)
    }
}

export type Sys_ui_f_group_usual = typeof sys_ui_f_group_usual
export class sys_ui_f_group_usual extends sys_ui_f_group {
    declare keep_mounted_when_hidden_$?: boolean
    /** Runtime popover visibility managed by FormGroupUsualJSX; intentionally excluded from instanceFields$. */
    declare private popup_open_value_$?: boolean

    get popup_open_$(): boolean {
        return !!this.popup_open_value_$
    }

    set popup_open_$(value$: boolean) {
        const next$ = !!value$
        if (this.popup_open_value_$ === next$) return
        this.popup_open_value_$ = next$
        invalidateUI()
    }

    declare padding_enabled$: boolean

    declare vertical_scroll_on_reduce_size$: U<Sys_bool_null>

    declare child_items_vertical_align$: ui_enum_item_vertical_align
    declare vertical_spacing$: ui_enum_form_item_spacing
    declare representation_type$: ui_enum_card_representation_variant
    declare items_and_titles_align$: ui_enum_items_and_titles_align_variant
    declare hyperlink$: U<Sys_bool_null>
    declare child_items_horizontal_align$: ui_enum_item_horizontal_location
    declare horizontal_spacing$: ui_enum_form_item_spacing
    declare group$: ui_enum_child_form_items_group
    declare collapsed$: U<Sys_bool_null>
    declare collapsed_representation_title$: string
    declare current_row_use$: ui_enum_current_row_use
    declare associated_table$: string //todo
    declare united$: U<Sys_bool_null>
    declare show_title$: U<Sys_bool_null>
    declare show_as_card$: U<Sys_bool_null>
    declare show_left_margin$: U<Sys_bool_null>
    declare representation$: ui_enum_usual_group_representation
    declare control_representation$: ui_enum_usual_group_control_representation
    declare behavior$: ui_enum_usual_group_behavior
    declare child_items_title_location$: ui_enum_form_item_title_location
    declare title_data_path$: string
    declare through_align$: ui_enum_through_align
    declare background_picture$: sys_ui_picture
    declare format$: string
    declare back_color$: sys_ui_color
    declare hidden_representation_title_back_color$: sys_ui_color
    declare child_items_width$: ui_enum_child_form_items_width
    declare collapsed_representation_item$: string //todo
    declare background_picture_representation_effect$: ui_enum_picture_representation_effect

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Group Usual Group"} as const satisfies SpecStatic<Sys_ui_f_group_usual>),
        instanceFields$: () => ({
            padding_enabled$: {role: attr_scalar, type: sys_bool, code$: 1001},
            vertical_scroll_on_reduce_size$: {role: attr_scalar_ref_union, type: sys_bool_null},
            child_items_vertical_align$: {role: attr_memory, type: ui_enum_item_vertical_align},
            vertical_spacing$: {role: attr_memory, type: ui_enum_form_item_spacing},
            representation_type$: {role: attr_memory, type: ui_enum_card_representation_variant},
            items_and_titles_align$: {role: attr_memory, type: ui_enum_items_and_titles_align_variant},
            hyperlink$: {role: attr_scalar_ref_union, type: sys_bool_null},
            child_items_horizontal_align$: {role: attr_memory, type: ui_enum_item_horizontal_location},
            horizontal_spacing$: {role: attr_memory, type: ui_enum_form_item_spacing},
            group$: {role: attr_memory, type: ui_enum_child_form_items_group},
            collapsed$: {role: attr_scalar_ref_union, type: sys_bool_null},
            collapsed_representation_title$: {role: attr_scalar, type: sys_string},
            current_row_use$: {role: attr_memory, type: ui_enum_current_row_use},
            associated_table$: {role: attr_scalar, type: sys_todo},
            united$: {role: attr_scalar_ref_union, type: sys_bool_null},
            show_title$: {role: attr_scalar_ref_union, type: sys_bool_null},
            show_as_card$: {role: attr_scalar_ref_union, type: sys_bool_null},
            show_left_margin$: {role: attr_scalar_ref_union, type: sys_bool_null},
            representation$: {role: attr_memory, type: ui_enum_usual_group_representation},
            control_representation$: {role: attr_memory, type: ui_enum_usual_group_control_representation},
            behavior$: {role: attr_memory, type: ui_enum_usual_group_behavior},
            child_items_title_location$: {role: attr_memory, type: ui_enum_form_item_title_location},
            title_data_path$: {role: attr_data_path, type: sys_string},
            through_align$: {role: attr_memory, type: ui_enum_through_align},
            background_picture$: {role: attr_memory, type: sys_ui_picture},
            format$: {role: attr_scalar, type: sys_string},
            back_color$: {role: attr_memory, type: sys_ui_color},
            hidden_representation_title_back_color$: {role: attr_memory, type: sys_ui_color},
            child_items_width$: {role: attr_memory, type: ui_enum_child_form_items_width},
            collapsed_representation_item$: {role: attr_scalar, type: sys_todo},
            background_picture_representation_effect$: {role: attr_memory, type: ui_enum_picture_representation_effect}
        } as const satisfies SpecFields<Sys_ui_f_group_usual>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_group_usual>)

    render$() {
        if (!this.class_name$) dependOnGroupLayout$(this as this & RuntimeItem<any>, this)
        return <FormGroupUsualJSX item$={this}/>
    }
}

export type Sys_ui_f_group_columns = typeof sys_ui_f_group_columns
export class sys_ui_f_group_columns extends sys_ui_f_group {
    // This component has no top-level render$. It is always rendered as part of another element.
    declare header_horizontal_align$: ui_enum_item_horizontal_location
    declare group$: ui_enum_columns_group
    declare header_picture$: sys_ui_picture
    declare show_in_card$: U<Sys_bool_null>
    declare show_in_header$: U<Sys_bool_null>
    declare show_title$: U<Sys_bool_null>
    declare show_title_in_card$: U<Sys_bool_null>
    declare header_data_path$: string
    declare fixing_in_table$: ui_enum_fixing_in_table
    declare fix_in_card$: U<Sys_bool_null>
    declare header_format$: string
    declare title_back_color$: sys_ui_color

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Group Column Group"} as const satisfies SpecStatic<Sys_ui_f_group_columns>),
        instanceFields$: () => ({header_horizontal_align$: {role: attr_memory, type: ui_enum_item_horizontal_location}, group$: {role: attr_memory, type: ui_enum_columns_group}, header_picture$: {role: attr_memory, type: sys_ui_picture}, show_in_card$: {role: attr_scalar_ref_union, type: sys_bool_null}, show_in_header$: {role: attr_scalar_ref_union, type: sys_bool_null}, show_title$: {role: attr_scalar_ref_union, type: sys_bool_null}, show_title_in_card$: {role: attr_scalar_ref_union, type: sys_bool_null}, header_data_path$: {role: attr_data_path, type: sys_string}, fixing_in_table$: {role: attr_memory, type: ui_enum_fixing_in_table}, fix_in_card$: {role: attr_scalar_ref_union, type: sys_bool_null}, header_format$: {role: attr_scalar, type: sys_string}, title_back_color$: {role: attr_memory, type: sys_ui_color}} as const satisfies SpecFields<Sys_ui_f_group_columns>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_group_columns>)
}

export type Sys_ui_f_group_pages = typeof sys_ui_f_group_pages
export class sys_ui_f_group_pages extends sys_ui_f_group {
    /** Mounted renderer interaction only; intentionally excluded from instanceFields$. */
    declare interaction_$?: import("src/platform/ui/contracts/ui-tabs-interaction").UiPagesInteraction$
    declare all_actions_text$: U<Sys_string_null>

    declare on_close_page$?: Sys_ui_f_group_pages_on_close_page_event<this>
    declare onTabActivated$?: Sys_ui_f_group_pages_on_tab_activated_event<this>
    declare current_page$: sys_ui_f_group_page
    declare current_row_use$: ui_enum_current_row_use
    declare associated_table$: string //todo
    declare pages_representation$: ui_enum_form_pages_representation
    declare current_pages_state$: ui_enum_form_pages_state
    declare pages_mode$: sys_ui_pages_mode
    declare show_titles$: U<Sys_bool_null>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Group Pages"} as const satisfies SpecStatic<Sys_ui_f_group_pages>),
        instanceFields$: () => ({all_actions_text$: {role: attr_scalar_ref_union, type: sys_string_null}, on_close_page$: {role: attr_event, type: null}, onTabActivated$: {role: attr_event, type: null}, current_page$: {role: attr_unknown, type: null}, current_row_use$: {role: attr_memory, type: ui_enum_current_row_use}, associated_table$: {role: attr_scalar, type: sys_todo}, pages_representation$: {role: attr_memory, type: ui_enum_form_pages_representation}, current_pages_state$: {role: attr_memory, type: ui_enum_form_pages_state}, pages_mode$: {role: attr_memory, type: sys_ui_pages_mode}, show_titles$: {role: attr_scalar_ref_union, type: sys_bool_null}} as const satisfies SpecFields<Sys_ui_f_group_pages>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_group_pages>)

    effective_visible_page_$(): sys_ui_f_group_page | undefined {
        if (this.visible$ === false || this.pages_mode$ === sys_ui_pages_mode.only_tabs$ ||
            this.current_pages_state$ === ui_enum_form_pages_state.titles$) return undefined
        const visiblePages$ = this.child_items_$.filter(child$ =>
            child$.visible$ !== false && isSubtype$(child$.metadata_$, sys_ui_f_group_page)) as unknown as sys_ui_f_group_page[]
        if (this.pages_mode$ === sys_ui_pages_mode.single_page$) return visiblePages$[0]
        return visiblePages$.find(page$ => page$ === this.current_page$) ?? visiblePages$[0]
    }

    after_set_value_$(key$: string, previous$: any, value$: any) {
        if (key$ in {current_page$: 1}) {
            previous$?.update_$()
            value$?.update_$()
        }
        if (key$ in {pages_mode$: 1, show_titles$: 1, current_pages_state$: 1})
            for (const child$ of this.child_items_$) (child$ as typeof child$ & {update_$(): void}).update_$()
    }

    render$() {
        dependOnGroupLayout$(this as this & RuntimeItem<any>, this)
        return <GroupTabs item$={this}/>
    }
}

export type Sys_ui_f_group_page = typeof sys_ui_f_group_page
export class sys_ui_f_group_page extends sys_ui_f_group {

    declare close_owner_$?: RuntimeForm<any>
    declare closeable$: U<Sys_bool_null>
    declare only_in_all_actions$: U<Sys_bool_null>
    declare representation$: ui_enum_button_representation
    declare vertical_scroll_on_reduce_size$: U<Sys_bool_null>

    declare child_items_vertical_align$: ui_enum_item_vertical_align
    declare vertical_spacing$: ui_enum_form_item_spacing
    declare items_and_titles_align$: ui_enum_items_and_titles_align_variant
    declare child_items_horizontal_align$: ui_enum_item_horizontal_location
    declare horizontal_spacing$: ui_enum_form_item_spacing
    declare group$: ui_enum_child_form_items_group
    declare picture$: sys_ui_picture
    declare show_title$: U<Sys_bool_null>
    declare child_items_title_location$: ui_enum_form_item_title_location
    declare title_data_path$: string
    declare format$: string
    declare back_color$: sys_ui_color
    declare child_items_width$: ui_enum_child_form_items_width

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Group Page"} as const satisfies SpecStatic<Sys_ui_f_group_page>),
        instanceFields$: () => ({closeable$: {role: attr_scalar_ref_union, type: sys_bool_null}, only_in_all_actions$: {role: attr_scalar_ref_union, type: sys_bool_null}, representation$: {role: attr_memory, type: ui_enum_button_representation}, vertical_scroll_on_reduce_size$: {role: attr_scalar_ref_union, type: sys_bool_null}, child_items_vertical_align$: {role: attr_memory, type: ui_enum_item_vertical_align}, vertical_spacing$: {role: attr_memory, type: ui_enum_form_item_spacing}, items_and_titles_align$: {role: attr_memory, type: ui_enum_items_and_titles_align_variant}, child_items_horizontal_align$: {role: attr_memory, type: ui_enum_item_horizontal_location}, horizontal_spacing$: {role: attr_memory, type: ui_enum_form_item_spacing}, group$: {role: attr_memory, type: ui_enum_child_form_items_group}, picture$: {role: attr_memory, type: sys_ui_picture}, show_title$: {role: attr_scalar_ref_union, type: sys_bool_null}, child_items_title_location$: {role: attr_memory, type: ui_enum_form_item_title_location}, title_data_path$: {role: attr_data_path, type: sys_string}, format$: {role: attr_scalar, type: sys_string}, back_color$: {role: attr_memory, type: sys_ui_color}, child_items_width$: {role: attr_memory, type: ui_enum_child_form_items_width}} as const satisfies SpecFields<Sys_ui_f_group_page>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_group_page>)

    get active$() {
        return (this.parent$ as sys_ui_f_group_pages | undefined)?.current_page$ === this
    }

    set active$(value$: boolean) {
        const parent$ = this.parent$ as sys_ui_f_group_pages | undefined
        if (value$ && parent$ && parent$.current_page$ !== this) parent$.current_page$ = this
    }

    after_set_value_$(key$: string) {
        if (key$ in {visible$: 1} && this.parent$ && isSubtype$(this.parent$.metadata_$, sys_ui_f_group_pages)) {
            const parent$ = this.parent$ as sys_ui_f_group_pages & {update_$(): void}
            parent$.update_$()
            for (const child$ of parent$.child_items_$)
                if (child$ as unknown !== this) (child$ as typeof child$ & {update_$(): void}).update_$()
        }
    }

    render$() { return <GroupTab item$={this}/> }
}
// Menu-only buttons have no toolbar element. Follow their materialized state and row sources directly.
function dependOnCommandItems$(owner$: RuntimeItem<any>, group$: sys_ui_f_item, sources$ = new Set<sys_ui_f_tree<unknown>>()) {
    for (const child$ of group$.child_items_$) {
        const item$ = child$ as typeof child$ & {readonly version$?: number}
        if (item$.version$ !== undefined) owner$.depend_on_item_version_$(item$ as {readonly version$: number})
        if (isSubtype$(child$.metadata_$, sys_ui_f_button)) {
            const button$ = child$ as unknown as sys_ui_f_button
            const source$ = (button$.table_command_source_$?.() ?? (isSubtype$(button$.command_source$?.metadata_$, sys_ui_f_tree)
                ? button$.command_source$ : undefined)) as (RuntimeItem<any> & MaterializedRuntimeFormItem<typeof sys_ui_f_tree>) | undefined
            if (source$?.version$ !== undefined && !sources$.has(source$)) {
                sources$.add(source$)
                owner$.depend_on_item_version_$(source$)
                owner$.depend_on_paths_$(source$.path$.current_row$)
            }
        } else if (isSubtype$(child$.metadata_$, sys_ui_f_group)) {
            dependOnCommandItems$(owner$, child$, sources$)
        }
    }
}

export type Sys_ui_f_group_command_bar = typeof sys_ui_f_group_command_bar
export class sys_ui_f_group_command_bar extends sys_ui_f_group {
    declare interaction_$?: import("src/platform/ui/contracts/ui-interaction").UiCommandBarInteraction$
    declare all_actions_text$: U<Sys_string_null>
    declare auto_fill$: U<Sys_bool_null>
    declare command_source$: md_object | null
    declare hidden$: U<Sys_bool_null>
    declare hide_all_actions$: U<Sys_bool_null>

    declare appearance_mode$: ui_enum_form_command_bar_appearance_mode

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Group Command Bar"} as const satisfies SpecStatic<Sys_ui_f_group_command_bar>),
        instanceFields$: () => ({all_actions_text$: {role: attr_scalar_ref_union, type: sys_string_null}, auto_fill$: {role: attr_scalar_ref_union, type: sys_bool_null}, command_source$: {role: attr_unknown, type: null}, hidden$: {role: attr_scalar_ref_union, type: sys_bool_null}, hide_all_actions$: {role: attr_scalar_ref_union, type: sys_bool_null}, appearance_mode$: {role: attr_memory, type: ui_enum_form_command_bar_appearance_mode}} as const satisfies SpecFields<Sys_ui_f_group_command_bar>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_group_command_bar>)

    render$() {
        const runtime$ = this as this & RuntimeItem<any>
        const parent$ = runtime$.parent$
        const source$ = this.command_source$ ?? (parent$ === runtime$.form$.Form$
            ? runtime$.form$.main_field_$ ?? parent$ : parent$)
        if (this.auto_fill$ !== false && source$ && (source$ as {version$?: number}).version$ !== undefined)
            runtime$.depend_on_item_version_$(source$ as typeof source$ & {readonly version$: number})
        dependOnCommandItems$(runtime$, this)
        return <CorpMenu item$={this}/>
    }
}

export type Sys_ui_f_group_buttons = typeof sys_ui_f_group_buttons
export class sys_ui_f_group_buttons extends sys_ui_f_group {
    declare representation$: ui_enum_button_group_representation

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Group Button Group"} as const satisfies SpecStatic<Sys_ui_f_group_buttons>),
        instanceFields$: () => ({representation$: {role: attr_memory, type: ui_enum_button_group_representation}} as const satisfies SpecFields<Sys_ui_f_group_buttons>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_group_buttons>)

    render$() { return <GroupButtonsJSX item$={this}/> }
}

export type Sys_ui_f_group_popup = typeof sys_ui_f_group_popup
export class sys_ui_f_group_popup extends sys_ui_f_group {
    declare keyboard_focusable_$?: boolean
    declare importance$: ui_enum_display_importance
    declare picture$: sys_ui_picture
    declare representation$: ui_enum_button_representation
    declare shape_representation$: ui_enum_button_shape_representation
    declare shape$: ui_enum_button_shape
    declare border_color$: sys_ui_color
    declare back_color$: sys_ui_color

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Group Popup"} as const satisfies SpecStatic<Sys_ui_f_group_popup>),
        instanceFields$: () => ({importance$: {role: attr_memory, type: ui_enum_display_importance}, picture$: {role: attr_memory, type: sys_ui_picture}, representation$: {role: attr_memory, type: ui_enum_button_representation}, shape_representation$: {role: attr_memory, type: ui_enum_button_shape_representation}, shape$: {role: attr_memory, type: ui_enum_button_shape}, border_color$: {role: attr_memory, type: sys_ui_color}, back_color$: {role: attr_memory, type: sys_ui_color}} as const satisfies SpecFields<Sys_ui_f_group_popup>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_group_popup>)

    render$() {
        const runtime$ = this as this & RuntimeItem<any>
        dependOnCommandItems$(runtime$, this)
        const available$ = (child$: sys_ui_f_item): boolean => {
            if (child$.visible$ === false || child$.enabled$ === false) return false
            if (isSubtype$(child$.metadata_$, sys_ui_f_button))
                return (child$ as sys_ui_f_button).resolve_activation_$?.()?.disabled === false
            return !isSubtype$(child$.metadata_$, sys_ui_f_group) || child$.child_items_$.some(available$)
        }
        return <GroupPopupJSX item$={this} available$={this.visible$ !== false && this.child_items_$.some(available$)}/>
    }
}

  export type Sys_ui_f_button = typeof sys_ui_f_button
  export class sys_ui_f_button<T extends object = any> extends sys_ui_f_item {
      declare interaction_$?: import("src/platform/ui/contracts/ui-interaction").UiButtonInteraction$

      declare back_color$: sys_ui_color
      declare border_color$: sys_ui_color
      declare check$: U<Sys_bool_null>
      declare command$: sys_ui_form_command
      declare standard_command_key$: string
      declare close_action$?: Sys_ui_command_event<T>
      declare command_source$: md_object
      declare current_source$: unknown
      declare command_uniqueness$: U<Sys_bool_null>
      declare default_button$: U<Sys_bool_null>
      declare default_item$: U<Sys_bool_null>

      declare keep_menu_portal_open_on_click$: U<Sys_bool_null>
      declare link$: string
      declare location_in_command_bar$: ui_enum_button_location_in_command_bar

      declare only_in_all_actions$: U<Sys_bool_null>
      declare on_main_server_unavalable_behavior$: ui_enum_on_main_server_unavalable_behavior
      declare picture$: sys_ui_picture
      declare picture_location$: ui_enum_form_button_picture_location
      declare representation$: ui_enum_button_representation
      declare shape$: ui_enum_button_shape
      declare shape_representation$: ui_enum_button_shape_representation
      declare shortcut$: sys_ui_shortcut
      declare skip_on_input$: U<Sys_bool_null>
      declare text_color$: sys_ui_color

      declare type$: ui_enum_form_button_type

      static spec_$ = /* @__PURE__ */ registerType(this, {
          staticFieldValues$: () => ({description$: "Form Button"} as const satisfies SpecStatic<Sys_ui_f_button>),
          instanceFields$: () => ({back_color$: {role: attr_memory, type: sys_ui_color}, border_color$: {role: attr_memory, type: sys_ui_color}, check$: {role: attr_scalar_ref_union, type: sys_bool_null}, close_action$: {role: attr_event, type: null}, command$: {role: attr_memory, type: sys_ui_form_command}, standard_command_key$: {role: attr_scalar, type: sys_string, code$: 1}, command_source$: {role: attr_memory, type: md_object}, current_source$: {role: attr_unknown, type: null}, command_uniqueness$: {role: attr_scalar_ref_union, type: sys_bool_null}, default_button$: {role: attr_scalar_ref_union, type: sys_bool_null}, default_item$: {role: attr_scalar_ref_union, type: sys_bool_null}, keep_menu_portal_open_on_click$: {role: attr_scalar_ref_union, type: sys_bool_null}, link$: {role: attr_scalar, type: sys_string}, location_in_command_bar$: {role: attr_memory, type: ui_enum_button_location_in_command_bar}, only_in_all_actions$: {role: attr_scalar_ref_union, type: sys_bool_null}, on_main_server_unavalable_behavior$: {role: attr_memory, type: ui_enum_on_main_server_unavalable_behavior}, picture$: {role: attr_memory, type: sys_ui_picture}, picture_location$: {role: attr_memory, type: ui_enum_form_button_picture_location}, representation$: {role: attr_memory, type: ui_enum_button_representation}, shape$: {role: attr_memory, type: ui_enum_button_shape}, shape_representation$: {role: attr_memory, type: ui_enum_button_shape_representation}, shortcut$: {role: attr_memory, type: sys_ui_shortcut}, skip_on_input$: {role: attr_scalar_ref_union, type: sys_bool_null}, text_color$: {role: attr_memory, type: sys_ui_color}, type$: {role: attr_memory, type: ui_enum_form_button_type}} as const satisfies SpecFields<Sys_ui_f_button>),
      } as const satisfies MdModelClassSpec<Sys_ui_f_button>)

      table_command_source_$(useMainField$ = true): sys_ui_f_tree | undefined {
          let parent$ = this.parent$
          while (parent$) {
              const item$ = parent$ as sys_ui_f_item
              if (item$.visible$ === false || item$.enabled$ === false) return
              if (isSubtype$(item$.metadata_$, sys_ui_f_group_command_bar)) break
              parent$ = item$.parent$
          }
          if (!parent$) return
          const bar$ = parent$ as sys_ui_f_group_command_bar
          if (bar$.hidden$) return
          const source$ = [this.command_source$, bar$.command_source$, bar$.parent$].find(item$ => item$ && (item$ === this.form$.Form$ || (item$ as sys_ui_f_item).form$))
          const table$ = source$ === this.form$.Form$ ? (useMainField$ ? this.form$.main_field_$ : undefined) : source$
          return isSubtype$(table$?.metadata_$, sys_ui_f_tree) ? table$ as sys_ui_f_tree : undefined
      }

      on_table_action_panel_$() {
          const table$ = this.table_command_source_$()
          if (!table$?.row_actions_enabled_$) return false
          const command$ = this.standard_command_key$ ? table$.get_auto_commands_$()[this.standard_command_key$] : this.command$
          return command$?.current_row_use$ === ui_enum_current_row_use.use$ ||
              command$?.parameter_usage_mode$ === sys_command_parameter_usage_mode.multi_row$ && table$.selection_mode$ !== ui_enum_table_selection_mode.single_row$
      }

      resolve_activation_$() {
          const store$ = this[STORE_PATH] as typeof this[typeof STORE_PATH] & {
              resolved_standard_command_$?: sys_ui_form_command
              resolved_standard_command_source_$?: md_object
          }
          const command$ = this.standard_command_key$ ? store$.resolved_standard_command_$ : this.command$
          if (!command$ || command$ === command$.metadata_$.empty_value_$ ||
              (command$.required_capability$ && !typeAllows$(this.form$,command$.required_capability$) &&
                  !showStandardCommand$(this.form$, command$.required_capability$))) return
          const commandSource$ = this.standard_command_key$ ? store$.resolved_standard_command_source_$ : this.command_source$
          const currentSource$ = this.current_source$ ?? (isSubtype$(commandSource$?.metadata_$, sys_ui_f_tree)
              ? (commandSource$ as sys_ui_f_tree_view).current_data$ : undefined)
          const rowCommands$ = commandSource$?.metadata_$.commands_$
          const isSortCommand$ = !!rowCommands$ && [rowCommands$.sort_ascending$, rowCommands$.sort_descending$,
              rowCommands$.sort_recursive_ascending$, rowCommands$.sort_recursive_descending$].includes(command$)
          const changesRow$ = rowCommands$ && [rowCommands$.add_row$, rowCommands$.copy_row$, rowCommands$.add_sub_row$, rowCommands$.edit_row$, rowCommands$.delete_row$,
              rowCommands$.sort_ascending$, rowCommands$.sort_descending$, rowCommands$.sort_recursive_ascending$, rowCommands$.sort_recursive_descending$]
              .includes(command$) && this.form$?.item_stored_data_$(commandSource$ as sys_ui_f_item)
          const tree$ = commandSource$ as (sys_ui_f_tree & {attributes$?: {data_path$?: {frozen$?: boolean}}}) | undefined
          const rowSetLocked$ = !!tree$ && tree$.change_row_set$ === false && !!rowCommands$ &&
              [rowCommands$.add_row$, rowCommands$.copy_row$, rowCommands$.add_sub_row$, rowCommands$.delete_row$].includes(command$)
          const rowLocked$ = tree$?.read_only$ && !!rowCommands$ &&
              [rowCommands$.add_row$, rowCommands$.copy_row$, rowCommands$.add_sub_row$, rowCommands$.edit_row$, rowCommands$.delete_row$].includes(command$)
          const treeSortAllowed$ = isSortCommand$ && !!tree$ && tree$.change_row_order$ !== false &&
              tree$.attributes$?.data_path$?.frozen$ !== true &&
              !(tree$.read_only$ && this.form$?.item_stored_data_$(tree$)) &&
              !(this.form$?.Form$.read_only$ === true && changesRow$) &&
              this.visible$ !== false && this.enabled$ !== false && !!command$.action$
          const sortLocked$ = isSortCommand$ && (!treeSortAllowed$ || tree$?.can_sort_current_column_$?.() === false)
          const changesData$ = command$.modifies_stored_data$ || changesRow$
          const write$ = changesData$ ? this.form$?.write_capability_$() : undefined
          if (write$ && !typeAllows$(this.form$,write$)) return
          const locked$ = !!write$ && !allowsAction$(this.form$,write$)
          const sortColumnTitle$ = isSortCommand$ && !sortLocked$ ? tree$?.sort_column_title_$?.() : undefined
          const disabled = this.visible$ === false || this.enabled$ === false || !command$.action$ ||
              !currentSource$ && command$.current_row_use$ === ui_enum_current_row_use.use$ ||
              !!command$.required_capability$ && !allowsAction$(this.form$,command$.required_capability$) ||
              this.form$?.Form$.read_only$ === true && changesData$ || locked$ || !!rowLocked$ || rowSetLocked$ || sortLocked$
          return {command$, commandSource$, currentSource$, disabled,
              keep_all_actions_$: treeSortAllowed$ && !locked$ && tree$?.has_sortable_columns_$?.() === true,
              reason$: locked$ ? write$?.object$?.object_capabilities_$?.reason : undefined,
              hint$: sortColumnTitle$ ? `${command$.title$} by ${sortColumnTitle$}` : undefined}
      }

      async activate_button_$(signal$?: AbortSignal, occurrence_current$: () => boolean = () => true) {
          const current$ = () => occurrence_current$() && !signal$?.aborted && !this.form$.lifetime_signal_$.aborted &&
              !this.form$.layout_states_$.blocked$ &&
              !(this.form$.layout_states_$.manager$ as {long_operation_active$?: boolean} | undefined)?.long_operation_active$
          const activation$ = this.resolve_activation_$()
          if (!current$() || !activation$ || activation$.disabled) return false
          const closeForm$ = activation$.command$ === this.form$.Form$.metadata_$.commands_$?.close_form$
          return runUiIntent$(this.form$, current$, async () => {
              const context$ = this.resolve_activation_$()
              if (!current$() || !context$ || context$.disabled || closeForm$ && context$.command$ !== activation$.command$) return false
              await this.form$.execute_command_$(context$.command$, {
                  item$: this, command_source$: context$.commandSource$, current_source$: context$.currentSource$,
              })
              return !signal$?.aborted
          }, signal$, undefined, closeForm$)
      }

      button_jsx_$(elementRef$?: Ref<HTMLButtonElement>, showInAllActionsOnly$?: boolean) {
          if (this.visible$ === false) return null
          const context$ = this.resolve_activation_$()
          if (!context$) return null
          const {command$, commandSource$, currentSource$, disabled} = context$
          const store$ = this[STORE_PATH] as typeof this[typeof STORE_PATH] & {
              button_interaction_$?: ReturnType<typeof createButtonInteraction$>
          }
          const interaction$ = store$.button_interaction_$ ??= createButtonInteraction$((signal$, current$) => this.activate_button_$(signal$, current$))
          this.interaction_$ = interaction$.controller$
          const title$ = store$.title$ ?? command$.title$
          const picture$ = store$.picture$ ?? command$.picture$
          const representation$ = store$.representation$ ?? command$.representation$
          const tooltip$ = context$.reason$ || store$.tooltip$ || command$.tooltip$ || context$.hint$
          const onlyInAllActions$ = store$.only_in_all_actions$ ?? command$.only_in_all_actions$
          const inBar$ = this.parent$ instanceof sys_ui_f_group_command_bar || this.on_table_action_panel_$()
          const geometry$ = this.class_name$ || inBar$ || showInAllActionsOnly$ ? undefined : formItemLayout$(this, "button")
          const caption$ = this.title_height$ > 0 && !this.class_name$ && !inBar$ && !showInAllActionsOnly$
              ? <span style={{display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: this.title_height$, overflow: "hidden", whiteSpace: "normal"}}>{title$}</span> : title$
          return <CorpButton
              intent_form_$={this.form$}
              close_form_$={command$ === this.form$.Form$.metadata_$.commands_$?.close_form$}
              intent_action_$={(signal$, current$) => this.activate_button_$(signal$, current$)}
              register_interaction_$={interaction$.register_$}
              elementRef$={elementRef$ ?? (this as typeof this & {set_element_$(element$: HTMLElement | null): void}).set_element_$}
              label$={caption$}
              aria-label={typeof title$ === "string" ? title$ : undefined}
              shortcut$={effectiveShortcut$(this.shortcut$, command$.shortcut$)}
              aria-pressed={this.check$ == null ? undefined : !!this.check$}
              checked$={this.check$ == null ? undefined : !!this.check$}
              picture$={picture$?.icon$ as IconifyIcon | string | undefined}
              buttonRepresentation$={representation$}
              showInAllActionOnly$={showInAllActionsOnly$ ?? onlyInAllActions$ === true}
              keepMenuPortalOpenOnClick$={!!this.keep_menu_portal_open_on_click$}
              link$={this.link$}
              isDefault$={!!this.default_button$}
              tooltip$={tooltip$}
              style={this.class_name$ ? undefined : {...geometry$, ...formItemFontStyle$(this.font$)}}
              className={this.class_name$ || (!inBar$ && !showInAllActionsOnly$ ? buttonStyles.formButton : undefined)}
              tabIndex={inBar$ || showInAllActionsOnly$ || onlyInAllActions$ ? undefined : 0}
              disabled={disabled}
              closeAction$={this.close_action$ && (() => this.close_action$?.({
                  item$: this as unknown as T,
                  command_source$: commandSource$,
                  current_source$: currentSource$,
              }))}
              onClick$={() => void this.activate_button_$()}
          />
      }

      render$() { return this.on_table_action_panel_$() ? null : this.button_jsx_$() }
  }

export const FormDecoration = inlineMaterializedFormItem$(sys_ui_f_decoration)
export const FormAddon = inlineMaterializedFormItem$(sys_ui_addon)
export const FormTreeView = inlineMaterializedFormItem$(sys_ui_f_tree_view)
export const FormListView = inlineMaterializedFormItem$(sys_ui_f_list_view)
export const FormTableView = inlineMaterializedFormItem$(sys_ui_f_table_view)
export const FormFieldNotReady = inlineMaterializedFormItem$(sys_ui_f_field_not_ready)
export const FormFieldInput = inlineMaterializedFormItem$(sys_ui_f_field_input)
export const FormFieldLabel = inlineMaterializedFormItem$(sys_ui_f_field_label)
export const FormFieldPicture = inlineMaterializedFormItem$(sys_ui_f_field_picture)
export const FormFieldRadio = inlineMaterializedFormItem$(sys_ui_f_field_radio)
export const FormFieldCheckBox = inlineMaterializedFormItem$(sys_ui_f_field_check_box)
export const FormFieldPeriod = inlineMaterializedFormItem$(sys_ui_f_field_period)
export const FormDiv = inlineMaterializedFormItem$(sys_ui_f_group_usual)
export const FormGroupColumns = inlineMaterializedFormItem$(sys_ui_f_group_columns)
export const FormGroupPages = inlineMaterializedFormItem$(sys_ui_f_group_pages)
export const FormPage = inlineMaterializedFormItem$(sys_ui_f_group_page)
export const FormGroupCommandBar = inlineMaterializedFormItem$(sys_ui_f_group_command_bar)
export const FormGroupButtons = inlineMaterializedFormItem$(sys_ui_f_group_buttons)
export const FormGroupPopup = inlineMaterializedFormItem$(sys_ui_f_group_popup)
export const FormButton = inlineMaterializedFormItem$(sys_ui_f_button)
