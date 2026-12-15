import type {Sys_ui_event, Sys_ui_standard_processing_event} from "src/platform/ui/contracts/types-ui";
import type {sys_ui_f_field, sys_ui_f_field_input, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_tree, sys_ui_f_tree_view} from "src/platform/ui/model/ui-items";
import type {sys_ui_form} from "src/platform/ui/model/ui-forms";
import type {attr_field} from "src/platform/metadata/metadata";
import type {Row, TreeDataPathRuntimeRow} from "src/platform/metadata/impl-tree";

export type Sys_ui_form_on_before_close_event<Item extends sys_ui_form = sys_ui_form> = Sys_ui_standard_processing_event<Item, {
    cancel$: boolean
    readonly exit$: boolean
    warning_text$: string
}>

export type Sys_ui_form_on_close_event<Item extends sys_ui_form = sys_ui_form> = Sys_ui_event<Item, {
    readonly exit$: boolean
}>

// A typed form path intentionally has the static type of the value it addresses.
// The runtime verifies the hidden path marker before accepting it.
export type Sys_ui_fill_check_path = string | number | boolean | Date | object | null

export type Sys_ui_checked_attributes = Iterable<Sys_ui_fill_check_path> & {
    readonly size: number
    add(path$: Sys_ui_fill_check_path): Sys_ui_checked_attributes
    clear(): void
    delete(path$: Sys_ui_fill_check_path): boolean
    has(path$: Sys_ui_fill_check_path): boolean
}

export type Sys_ui_fill_check_table_target = Pick<sys_ui_f_tree<any>, "name$" | "title$" | "data_path$">
export type Sys_ui_fill_check_field_target =
    | Pick<sys_ui_f_field, "name$" | "title$" | "data_path$">
    | attr_field
    | Sys_ui_fill_check_path

export type Sys_ui_fill_check_table_cell<R extends object = any> = {
    readonly table$: Sys_ui_fill_check_table_target
    readonly row$: Row<R>
    readonly field$: Sys_ui_fill_check_field_target
    /** Outer table first. Each child must be bound through the preceding current_data$. */
    readonly parents$?: readonly {readonly table$: Sys_ui_fill_check_table_target, readonly row$: Row<any>}[]
}

export type Sys_ui_form_on_fill_check_processing_event<Item extends sys_ui_form = sys_ui_form> = (event$: {
    readonly item$: Item
    cancel$: boolean
    readonly checked_attributes$: Sys_ui_checked_attributes
    readonly report_error_$: (path$: Sys_ui_fill_check_path | Sys_ui_fill_check_table_cell, text$: string) => void
    readonly report_table_error_$: <R extends object = any>(
        table$: Sys_ui_fill_check_table_target,
        row$: Row<R>,
        field$: Sys_ui_fill_check_field_target,
        text$: string,
    ) => void
}) => void | Promise<void>

export type Sys_ui_operation_message_level = "error" | "warning" | "info" | "message" | "debug"

export type Sys_ui_operation_message = {
    readonly text$: string
    readonly level$: Sys_ui_operation_message_level
    /** Metadata field names decoded from the server's numeric typed path. */
    readonly path$?: readonly string[]
}

export type Sys_ui_operation_result = {
    readonly messages$: readonly Sys_ui_operation_message[]
    /** Client-local postcommit completion; settled handlers do not imply successful refresh.
     * Ordinary form acceptance consumes messages without waiting for this promise. */
    readonly notifications_settled_$?: Promise<void>
}

export type Sys_ui_operation_error = Error & {
    readonly operation_messages_$: readonly Sys_ui_operation_message[]
}

export type Sys_ui_f_field_on_change_event<Item extends sys_ui_f_field = sys_ui_f_field> = Sys_ui_event<Item>

export type Sys_ui_f_blob_field_on_change_event<Item = sys_ui_f_field> = Sys_ui_event<Item, {
    /** Always supplied by blob editors: the browser-selected file, or null after an explicit clear. */
    readonly file$?: File | null
}>

export type Sys_ui_choice_data = unknown[] | undefined
export type Sys_ui_choice_data_get_parameters = Record<string, unknown> | undefined

export type Sys_ui_f_field_input_auto_complete_event<Item extends sys_ui_f_field_input = sys_ui_f_field_input> = Sys_ui_standard_processing_event<Item, {
    readonly text$: string
    choice_data$: Sys_ui_choice_data
    data_get_parameters$: Sys_ui_choice_data_get_parameters
    readonly waiting$: number
}>

export type Sys_ui_f_field_input_on_edit_text_change_event<Item extends sys_ui_f_field_input = sys_ui_f_field_input> = Sys_ui_standard_processing_event<Item, {
    text$: string
}>

export type Sys_ui_f_field_input_on_start_choice_event<Item extends sys_ui_f_field_input = sys_ui_f_field_input> = Sys_ui_standard_processing_event<Item, {
    choice_data$: Sys_ui_choice_data
    choice_by_adding$: boolean | undefined
}>

export type Sys_ui_f_field_input_on_start_list_choice_event<Item extends sys_ui_f_field_input = sys_ui_f_field_input> = Sys_ui_standard_processing_event<Item>

export type Sys_ui_f_field_input_on_choice_processing_event<Item extends sys_ui_f_field_input = sys_ui_f_field_input> = (event$: {
    readonly item$: Item
    selected_value$: unknown
    additional_data$: unknown
    readonly choice_by_adding$: boolean
    standard_processing$: boolean
}) => void | Promise<void>

export type Sys_ui_f_field_input_on_text_edit_end_event<Item extends sys_ui_f_field_input = sys_ui_f_field_input> = (event$: {
    readonly item$: Item
    text$: string
    choice_data$: Sys_ui_choice_data
    data_get_parameters$: Sys_ui_choice_data_get_parameters
    validation_error$?: string
    standard_processing$: boolean
}) => void | Promise<void>

export type Sys_ui_f_group_pages_on_tab_activated_event<Item extends sys_ui_f_group_pages = sys_ui_f_group_pages> = (event$: {
    readonly item$: Item
    activePage$: sys_ui_f_group_page
    standard_processing$: boolean
}) => void | Promise<void>

export type Sys_ui_f_group_pages_on_close_page_event<Item extends sys_ui_f_group_pages = sys_ui_f_group_pages> = Sys_ui_event<Item, {
    readonly page$: sys_ui_f_group_page
    readonly next_page$: sys_ui_f_group_page | undefined
    cancel$: boolean
}>

export type Sys_ui_f_field_input_on_tuning_event<Item extends sys_ui_f_field_input = sys_ui_f_field_input> = Sys_ui_standard_processing_event<Item, {
    readonly direction$: -1 | 1
    /** Positive amount applied by ordinary numeric tuning; handlers may replace the default 1. */
    step$: number
}>

export type Sys_ui_f_tree_on_after_delete_row_event<Item extends sys_ui_f_tree<any> = sys_ui_f_tree> = Sys_ui_event<Item>

export type Sys_ui_f_tree_on_before_add_row_event<Item extends sys_ui_f_tree<any> = sys_ui_f_tree> = Sys_ui_event<Item, {
    cancel$: boolean
    clone$: boolean
    parent$: unknown
    is_folder$: boolean
    parameter$: unknown
}>

export type Sys_ui_f_tree_on_before_delete_row_event<Item extends sys_ui_f_tree<any> = sys_ui_f_tree> = Sys_ui_event<Item, {
    cancel$: boolean
}>

export type Sys_ui_f_tree_on_start_edit_event<Item extends sys_ui_f_tree<any> = sys_ui_f_tree> = Sys_ui_event<Item, {
    readonly new_row$: boolean
    readonly clone$: boolean
}>
export type Sys_ui_f_tree_on_edit_end_event<Item extends sys_ui_f_tree<any> = sys_ui_f_tree> = Sys_ui_event<Item, {
    readonly new_row$: boolean
    readonly cancel_edit$: boolean
}>
export type Sys_ui_f_tree_on_before_edit_end_event<Item extends sys_ui_f_tree<any> = sys_ui_f_tree> = Sys_ui_event<Item, {
    readonly new_row$: boolean
    readonly cancel_edit$: boolean
    cancel$: boolean
}>

export type Sys_ui_f_tree_on_before_row_change_event<Item extends sys_ui_f_tree<any> = sys_ui_f_tree> = Sys_ui_event<Item, {
    cancel$: boolean
}>

export type Sys_ui_f_tree_on_selection_event<Item extends sys_ui_f_tree<any> = sys_ui_f_tree> = Sys_ui_standard_processing_event<Item, {
    readonly current_row$: TreeDataPathRuntimeRow<Item["data_path$"]>
}>

export type Sys_ui_f_tree_on_choice_processing_event<Item extends sys_ui_f_tree<any> = sys_ui_f_tree> = (event$: {
    readonly item$: Item
    selected_value$: TreeDataPathRuntimeRow<Item["data_path$"]>
    standard_processing$: boolean
}) => void | Promise<void>

export type Sys_ui_f_tree_view_on_user_click_event<
    Item extends sys_ui_f_tree_view<any> = sys_ui_f_tree_view,
> = Sys_ui_event<Item, {
    readonly current_row$: TreeDataPathRuntimeRow<Item["data_path$"]>
    readonly current_data$: TreeDataPathRuntimeRow<Item["data_path$"]>
}>
