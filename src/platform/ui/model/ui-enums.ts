import type {MdModelClassSpec, SpecStatic, SpecValues} from "src/platform/types/types";
import type {DollarKey} from "src/platform/core/constants";
import {registerType, sys_enum} from "src/platform/metadata/metadata";

/// UI ENUM METADATA CLASSES ///

export type Ui_enum_update_on_data_change = typeof ui_enum_update_on_data_change
export class ui_enum_update_on_data_change extends sys_enum {
    declare static readonly auto$: ui_enum_update_on_data_change
    declare static readonly dont_update$: ui_enum_update_on_data_change
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Update On Data Change"} as const satisfies SpecStatic<Ui_enum_update_on_data_change>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, dont_update$: {id$: 1, description$: "Do not update"}} as const satisfies SpecValues<Ui_enum_update_on_data_change>),
    } as const satisfies MdModelClassSpec<Ui_enum_update_on_data_change>)
}

export type Ui_enum = typeof ui_enum
export class ui_enum extends sys_enum {
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "UI Enumeration"} as const satisfies SpecStatic<Ui_enum>),
    } as const satisfies MdModelClassSpec<Ui_enum>)
}

export type Ui_enum_form_field_type = typeof ui_enum_form_field_type
export class ui_enum_form_field_type extends sys_enum {
    declare static readonly sys_ui_f_field_input$: ui_enum_form_field_type
    declare static readonly sys_ui_f_field_label$: ui_enum_form_field_type
    declare static readonly sys_ui_f_field_picture$: ui_enum_form_field_type
    declare static readonly sys_ui_f_field_radio$: ui_enum_form_field_type
    declare static readonly sys_ui_f_field_check_box$: ui_enum_form_field_type
    declare static readonly sys_ui_f_field_period$: ui_enum_form_field_type
    declare static readonly sys_ui_f_field_html_document$: ui_enum_form_field_type
    declare static readonly sys_ui_f_field_geographical_schema$: ui_enum_form_field_type
    declare static readonly sys_ui_f_field_graphical_schema$: ui_enum_form_field_type
    declare static readonly sys_ui_f_field_dendrogram$: ui_enum_form_field_type
    declare static readonly sys_ui_f_field_chart$: ui_enum_form_field_type
    declare static readonly sys_ui_f_field_gantt_chart$: ui_enum_form_field_type
    declare static readonly sys_ui_f_field_progress_bar$: ui_enum_form_field_type
    declare static readonly sys_ui_f_field_calendar$: ui_enum_form_field_type
    declare static readonly sys_ui_f_field_planner$: ui_enum_form_field_type
    declare static readonly sys_ui_f_field_track_bar$: ui_enum_form_field_type
    declare static readonly sys_ui_f_field_spreadsheet_document$: ui_enum_form_field_type
    declare static readonly sys_ui_f_field_text_document$: ui_enum_form_field_type
    declare static readonly sys_ui_f_field_formatted_document$: ui_enum_form_field_type
    declare static readonly values$: Record<DollarKey, ui_enum_form_field_type>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FormFieldType"} as const satisfies SpecStatic<Ui_enum_form_field_type>),
        values$: () => ({sys_ui_f_field_input$: {id$: 2, description$: "Input field"}, sys_ui_f_field_label$: {id$: 11, description$: "Label field"}, sys_ui_f_field_picture$: {id$: 10, description$: "Picture field"}, sys_ui_f_field_radio$: {id$: 12, description$: "Radio button field"}, sys_ui_f_field_check_box$: {id$: 18, description$: "Check box field"}, sys_ui_f_field_period$: {id$: 13, description$: "Period field"}, sys_ui_f_field_html_document$: {id$: 1, description$: "HTML document field"}, sys_ui_f_field_geographical_schema$: {id$: 3, description$: "Geographical schema field"}, sys_ui_f_field_graphical_schema$: {id$: 4, description$: "Graphical schema field"}, sys_ui_f_field_dendrogram$: {id$: 5, description$: "Dendrogram field"}, sys_ui_f_field_chart$: {id$: 6, description$: "Chart field"}, sys_ui_f_field_gantt_chart$: {id$: 7, description$: "Gantt chart field"}, sys_ui_f_field_progress_bar$: {id$: 8, description$: "Progress bar field"}, sys_ui_f_field_calendar$: {id$: 9, description$: "Calendar field"}, sys_ui_f_field_planner$: {id$: 14, description$: "Planner field"}, sys_ui_f_field_track_bar$: {id$: 15, description$: "Track bar field"}, sys_ui_f_field_spreadsheet_document$: {id$: 16, description$: "Spreadsheet document field"}, sys_ui_f_field_text_document$: {id$: 17, description$: "Text document field"}, sys_ui_f_field_formatted_document$: {id$: 19, description$: "Formatted document field"}} as const satisfies SpecValues<Ui_enum_form_field_type>),
    } as const satisfies MdModelClassSpec<Ui_enum_form_field_type>)
}

export type Ui_enum_form_group_type = typeof ui_enum_form_group_type
export class ui_enum_form_group_type extends sys_enum {
    declare static readonly sys_ui_f_group_usual$: ui_enum_form_group_type
    declare static readonly sys_ui_f_group_buttons$: ui_enum_form_group_type
    declare static readonly sys_ui_f_group_columns$: ui_enum_form_group_type
    declare static readonly sys_ui_f_group_command_bar$: ui_enum_form_group_type
    declare static readonly sys_ui_f_group_popup$: ui_enum_form_group_type
    declare static readonly sys_ui_f_group_pages$: ui_enum_form_group_type
    declare static readonly sys_ui_f_group_page$: ui_enum_form_group_type
    declare static readonly values$: Record<DollarKey, ui_enum_form_group_type>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FormGroupType"} as const satisfies SpecStatic<Ui_enum_form_group_type>),
        values$: () => ({sys_ui_f_group_usual$: {id$: 5, description$: "Usual group"}, sys_ui_f_group_buttons$: {id$: 1, description$: "Button group"}, sys_ui_f_group_columns$: {id$: 2, description$: "Column group"}, sys_ui_f_group_command_bar$: {id$: 3, description$: "Command bar"}, sys_ui_f_group_popup$: {id$: 6, description$: "Popup"}, sys_ui_f_group_pages$: {id$: 7, description$: "Pages"}, sys_ui_f_group_page$: {id$: 8, description$: "Page"}} as const satisfies SpecValues<Ui_enum_form_group_type>),
    } as const satisfies MdModelClassSpec<Ui_enum_form_group_type>)
}

export type Ui_enum_picture_type = typeof ui_enum_picture_type
export class ui_enum_picture_type extends sys_enum {
    declare static readonly empty$: ui_enum_picture_type
    declare static readonly absolute$: ui_enum_picture_type
    declare static readonly from_lib$: ui_enum_picture_type
    declare static readonly values$: Record<DollarKey, ui_enum_picture_type>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "PictureType"} as const satisfies SpecStatic<Ui_enum_picture_type>),
        values$: () => ({empty$: {id$: 0, description$: "Empty"}, absolute$: {id$: 1, description$: "Absolute"}, from_lib$: {id$: 2, description$: "From lib"}} as const satisfies SpecValues<Ui_enum_picture_type>),
    } as const satisfies MdModelClassSpec<Ui_enum_picture_type>)
}

export type Ui_enum_color_type = typeof ui_enum_color_type
export class ui_enum_color_type extends sys_enum {
    declare static readonly auto_color$: ui_enum_color_type
    declare static readonly web_color$: ui_enum_color_type
    declare static readonly windows_color$: ui_enum_color_type
    declare static readonly absolute$: ui_enum_color_type
    declare static readonly palette_color$: ui_enum_color_type
    declare static readonly style_item$: ui_enum_color_type
    declare static readonly values$: Record<DollarKey, ui_enum_color_type>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ColorType"} as const satisfies SpecStatic<Ui_enum_color_type>),
        values$: () => ({auto_color$: {id$: 0, description$: "Auto color"}, web_color$: {id$: 1, description$: "Web color"}, windows_color$: {id$: 2, description$: "Windows color"}, absolute$: {id$: 3, description$: "Absolute"}, palette_color$: {id$: 6, description$: "Palette color"}, style_item$: {id$: 5, description$: "Style item"}} as const satisfies SpecValues<Ui_enum_color_type>),
    } as const satisfies MdModelClassSpec<Ui_enum_color_type>)
}

export type Ui_enum_font_type = typeof ui_enum_font_type
export class ui_enum_font_type extends sys_enum {
    declare static readonly auto_font$: ui_enum_font_type
    declare static readonly windows_font$: ui_enum_font_type
    declare static readonly absolute$: ui_enum_font_type
    declare static readonly style_item$: ui_enum_font_type
    declare static readonly values$: Record<DollarKey, ui_enum_font_type>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FontType"} as const satisfies SpecStatic<Ui_enum_font_type>),
        values$: () => ({auto_font$: {id$: 0, description$: "Auto font"}, windows_font$: {id$: 1, description$: "Windows font"}, absolute$: {id$: 2, description$: "Absolute"}, style_item$: {id$: 4, description$: "Style item"}} as const satisfies SpecValues<Ui_enum_font_type>),
    } as const satisfies MdModelClassSpec<Ui_enum_font_type>)
}

export type Ui_enum_border_type = typeof ui_enum_border_type
export class ui_enum_border_type extends sys_enum {
    declare static readonly without_border$: ui_enum_border_type
    declare static readonly indented$: ui_enum_border_type
    declare static readonly embossed$: ui_enum_border_type
    declare static readonly double$: ui_enum_border_type
    declare static readonly double_underline$: ui_enum_border_type
    declare static readonly single$: ui_enum_border_type
    declare static readonly underline$: ui_enum_border_type
    declare static readonly rounded$: ui_enum_border_type
    declare static readonly overline$: ui_enum_border_type
    declare static readonly values$: Record<DollarKey, ui_enum_border_type>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ControlBorderType"} as const satisfies SpecStatic<Ui_enum_border_type>),
        values$: () => ({without_border$: {id$: 0, description$: "Without border"}, indented$: {id$: 2, description$: "Indented"}, embossed$: {id$: 3, description$: "Embossed"}, double$: {id$: 4, description$: "Double"}, double_underline$: {id$: 5, description$: "Double underline"}, single$: {id$: 6, description$: "Single"}, underline$: {id$: 7, description$: "Underline"}, rounded$: {id$: 8, description$: "Rounded"}, overline$: {id$: 9, description$: "Overline"}} as const satisfies SpecValues<Ui_enum_border_type>),
    } as const satisfies MdModelClassSpec<Ui_enum_border_type>)
}

export type Ui_enum_auto_capitalization_on_text_input = typeof ui_enum_auto_capitalization_on_text_input
export class ui_enum_auto_capitalization_on_text_input extends sys_enum {
    declare static readonly auto$: ui_enum_auto_capitalization_on_text_input
    declare static readonly all_characters$: ui_enum_auto_capitalization_on_text_input
    declare static readonly none$: ui_enum_auto_capitalization_on_text_input
    declare static readonly sentences$: ui_enum_auto_capitalization_on_text_input
    declare static readonly words$: ui_enum_auto_capitalization_on_text_input
    declare static readonly values$: Record<DollarKey, ui_enum_auto_capitalization_on_text_input>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "AutoCapitalizationOnTextInput"} as const satisfies SpecStatic<Ui_enum_auto_capitalization_on_text_input>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, all_characters$: {id$: 2, description$: "All characters"}, none$: {id$: 3, description$: "None"}, sentences$: {id$: 4, description$: "Sentences"}, words$: {id$: 5, description$: "Words"}} as const satisfies SpecValues<Ui_enum_auto_capitalization_on_text_input>),
    } as const satisfies MdModelClassSpec<Ui_enum_auto_capitalization_on_text_input>)
}

export type Ui_enum_auto_correction_on_text_input = typeof ui_enum_auto_correction_on_text_input
export class ui_enum_auto_correction_on_text_input extends sys_enum {
    declare static readonly auto$: ui_enum_auto_correction_on_text_input
    declare static readonly use$: ui_enum_auto_correction_on_text_input
    declare static readonly dont_use$: ui_enum_auto_correction_on_text_input
    declare static readonly values$: Record<DollarKey, ui_enum_auto_correction_on_text_input>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "AutoCorrectionOnTextInput"} as const satisfies SpecStatic<Ui_enum_auto_correction_on_text_input>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, use$: {id$: 2, description$: "Use"}, dont_use$: {id$: 3, description$: "Do not use"}} as const satisfies SpecValues<Ui_enum_auto_correction_on_text_input>),
    } as const satisfies MdModelClassSpec<Ui_enum_auto_correction_on_text_input>)
}

export type Ui_enum_auto_show_open_button_mode = typeof ui_enum_auto_show_open_button_mode
export class ui_enum_auto_show_open_button_mode extends sys_enum {
    declare static readonly auto$: ui_enum_auto_show_open_button_mode
    declare static readonly always$: ui_enum_auto_show_open_button_mode
    declare static readonly filled_only$: ui_enum_auto_show_open_button_mode
    declare static readonly values$: Record<DollarKey, ui_enum_auto_show_open_button_mode>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "AutoShowOpenButtonMode"} as const satisfies SpecStatic<Ui_enum_auto_show_open_button_mode>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, always$: {id$: 2, description$: "Always"}, filled_only$: {id$: 3, description$: "Filled only"}} as const satisfies SpecValues<Ui_enum_auto_show_open_button_mode>),
    } as const satisfies MdModelClassSpec<Ui_enum_auto_show_open_button_mode>)
}

export type Ui_enum_item_height_control_variant = typeof ui_enum_item_height_control_variant
export class ui_enum_item_height_control_variant extends sys_enum {
    declare static readonly auto$: ui_enum_item_height_control_variant
    declare static readonly use_height_in_table_rows$: ui_enum_item_height_control_variant
    declare static readonly use_height_in_form_rows$: ui_enum_item_height_control_variant
    declare static readonly use_content_height$: ui_enum_item_height_control_variant
    declare static readonly values$: Record<DollarKey, ui_enum_item_height_control_variant>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ItemHeightControlVariant"} as const satisfies SpecStatic<Ui_enum_item_height_control_variant>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, use_height_in_table_rows$: {id$: 1, description$: "Use height in table rows"}, use_height_in_form_rows$: {id$: 2, description$: "Use height in form rows"}, use_content_height$: {id$: 3, description$: "Use content height"}} as const satisfies SpecValues<Ui_enum_item_height_control_variant>),
    } as const satisfies MdModelClassSpec<Ui_enum_item_height_control_variant>)
}

export {ui_enum_folders_and_items, type Ui_enum_folders_and_items} from "src/platform/metadata/metadata"

export type Ui_enum_choice_history_on_input = typeof ui_enum_choice_history_on_input
export class ui_enum_choice_history_on_input extends sys_enum {
    declare static readonly auto$: ui_enum_choice_history_on_input
    declare static readonly dont_use$: ui_enum_choice_history_on_input
    declare static readonly values$: Record<DollarKey, ui_enum_choice_history_on_input>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ChoiceHistoryOnInput"} as const satisfies SpecStatic<Ui_enum_choice_history_on_input>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, dont_use$: {id$: 2, description$: "Do not use"}} as const satisfies SpecValues<Ui_enum_choice_history_on_input>),
    } as const satisfies MdModelClassSpec<Ui_enum_choice_history_on_input>)
}

export type Ui_enum_edit_text_update = typeof ui_enum_edit_text_update
export class ui_enum_edit_text_update extends sys_enum {
    declare static readonly auto$: ui_enum_edit_text_update
    declare static readonly always$: ui_enum_edit_text_update
    declare static readonly dont_use$: ui_enum_edit_text_update
    declare static readonly on_value_change$: ui_enum_edit_text_update
    declare static readonly values$: Record<DollarKey, ui_enum_edit_text_update>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "EditTextUpdate"} as const satisfies SpecStatic<Ui_enum_edit_text_update>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, always$: {id$: 2, description$: "Always"}, dont_use$: {id$: 3, description$: "Do not use"}, on_value_change$: {id$: 4, description$: "On value change"}} as const satisfies SpecValues<Ui_enum_edit_text_update>),
    } as const satisfies MdModelClassSpec<Ui_enum_edit_text_update>)
}

export type Ui_enum_choice_button_representation = typeof ui_enum_choice_button_representation
export class ui_enum_choice_button_representation extends sys_enum {
    declare static readonly auto$: ui_enum_choice_button_representation
    declare static readonly show_in_drop_list$: ui_enum_choice_button_representation
    declare static readonly show_in_drop_list_and_in_input_field$: ui_enum_choice_button_representation
    declare static readonly show_in_input_field$: ui_enum_choice_button_representation
    declare static readonly values$: Record<DollarKey, ui_enum_choice_button_representation>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ChoiceButtonRepresentation"} as const satisfies SpecStatic<Ui_enum_choice_button_representation>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, show_in_drop_list$: {id$: 2, description$: "Show in drop list"}, show_in_drop_list_and_in_input_field$: {id$: 3, description$: "Show in drop list and input field"}, show_in_input_field$: {id$: 4, description$: "Show in input field"}} as const satisfies SpecValues<Ui_enum_choice_button_representation>),
    } as const satisfies MdModelClassSpec<Ui_enum_choice_button_representation>)
}

export type Ui_enum_incomplete_choice_mode = typeof ui_enum_incomplete_choice_mode
export class ui_enum_incomplete_choice_mode extends sys_enum {
    declare static readonly on_activate$: ui_enum_incomplete_choice_mode
    declare static readonly on_enter_pressed$: ui_enum_incomplete_choice_mode
    declare static readonly values$: Record<DollarKey, ui_enum_incomplete_choice_mode>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "IncompleteChoiceMode"} as const satisfies SpecStatic<Ui_enum_incomplete_choice_mode>),
        values$: () => ({on_activate$: {id$: 1, description$: "On activate"}, on_enter_pressed$: {id$: 2, description$: "On Enter pressed"}} as const satisfies SpecValues<Ui_enum_incomplete_choice_mode>),
    } as const satisfies MdModelClassSpec<Ui_enum_incomplete_choice_mode>)
}

export type Ui_enum_spell_checking_on_text_input = typeof ui_enum_spell_checking_on_text_input
export class ui_enum_spell_checking_on_text_input extends sys_enum {
    declare static readonly auto$: ui_enum_spell_checking_on_text_input
    declare static readonly use$: ui_enum_spell_checking_on_text_input
    declare static readonly dont_use$: ui_enum_spell_checking_on_text_input
    declare static readonly values$: Record<DollarKey, ui_enum_spell_checking_on_text_input>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "SpellCheckingOnTextInput"} as const satisfies SpecStatic<Ui_enum_spell_checking_on_text_input>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, use$: {id$: 2, description$: "Use"}, dont_use$: {id$: 3, description$: "Do not use"}} as const satisfies SpecValues<Ui_enum_spell_checking_on_text_input>),
    } as const satisfies MdModelClassSpec<Ui_enum_spell_checking_on_text_input>)
}

export type Ui_enum_special_text_input_mode = typeof ui_enum_special_text_input_mode
export class ui_enum_special_text_input_mode extends sys_enum {
    declare static readonly auto$: ui_enum_special_text_input_mode
    declare static readonly email$: ui_enum_special_text_input_mode
    declare static readonly url$: ui_enum_special_text_input_mode
    declare static readonly none$: ui_enum_special_text_input_mode
    declare static readonly phone_number$: ui_enum_special_text_input_mode
    declare static readonly digits$: ui_enum_special_text_input_mode
    declare static readonly digits_and_punctuation$: ui_enum_special_text_input_mode
    declare static readonly values$: Record<DollarKey, ui_enum_special_text_input_mode>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "SpecialTextInputMode"} as const satisfies SpecStatic<Ui_enum_special_text_input_mode>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, email$: {id$: 1, description$: "Email"}, url$: {id$: 2, description$: "URL"}, none$: {id$: 4, description$: "None"}, phone_number$: {id$: 5, description$: "Phone number"}, digits$: {id$: 6, description$: "Digits"}, digits_and_punctuation$: {id$: 7, description$: "Digits and punctuation"}} as const satisfies SpecValues<Ui_enum_special_text_input_mode>),
    } as const satisfies MdModelClassSpec<Ui_enum_special_text_input_mode>)
}

export type Ui_enum_on_screen_keyboard_return_key_text = typeof ui_enum_on_screen_keyboard_return_key_text
export class ui_enum_on_screen_keyboard_return_key_text extends sys_enum {
    declare static readonly auto$: ui_enum_on_screen_keyboard_return_key_text
    declare static readonly return$: ui_enum_on_screen_keyboard_return_key_text
    declare static readonly done$: ui_enum_on_screen_keyboard_return_key_text
    declare static readonly next$: ui_enum_on_screen_keyboard_return_key_text
    declare static readonly search$: ui_enum_on_screen_keyboard_return_key_text
    declare static readonly send$: ui_enum_on_screen_keyboard_return_key_text
    declare static readonly go$: ui_enum_on_screen_keyboard_return_key_text
    declare static readonly join$: ui_enum_on_screen_keyboard_return_key_text
    declare static readonly continue$: ui_enum_on_screen_keyboard_return_key_text
    declare static readonly values$: Record<DollarKey, ui_enum_on_screen_keyboard_return_key_text>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "OnScreenKeyboardReturnKeyText"} as const satisfies SpecStatic<Ui_enum_on_screen_keyboard_return_key_text>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, return$: {id$: 2, description$: "Return"}, done$: {id$: 3, description$: "Done"}, next$: {id$: 4, description$: "Next"}, search$: {id$: 5, description$: "Search"}, send$: {id$: 6, description$: "Send"}, go$: {id$: 7, description$: "Go"}, join$: {id$: 8, description$: "Join"}, continue$: {id$: 9, description$: "Continue"}} as const satisfies SpecValues<Ui_enum_on_screen_keyboard_return_key_text>),
    } as const satisfies MdModelClassSpec<Ui_enum_on_screen_keyboard_return_key_text>)
}

export type Ui_enum_border_variant = typeof ui_enum_border_variant
export class ui_enum_border_variant extends sys_enum {
    declare static readonly absolute$: ui_enum_border_variant
    declare static readonly style_item$: ui_enum_border_variant
    declare static readonly values$: Record<DollarKey, ui_enum_border_variant>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "BorderType"} as const satisfies SpecStatic<Ui_enum_border_variant>),
        values$: () => ({absolute$: {id$: 0, description$: "Absolute"}, style_item$: {id$: 2, description$: "Style item"}} as const satisfies SpecValues<Ui_enum_border_variant>),
    } as const satisfies MdModelClassSpec<Ui_enum_border_variant>)
}

export type Ui_enum_display_importance = typeof ui_enum_display_importance
export class ui_enum_display_importance extends sys_enum {
    declare static readonly auto$: ui_enum_display_importance
    declare static readonly high$: ui_enum_display_importance
    declare static readonly low$: ui_enum_display_importance
    declare static readonly usual$: ui_enum_display_importance
    declare static readonly very_high$: ui_enum_display_importance
    declare static readonly very_low$: ui_enum_display_importance
    declare static readonly values$: Record<DollarKey, ui_enum_display_importance>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "DisplayImportance"} as const satisfies SpecStatic<Ui_enum_display_importance>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, high$: {id$: 2, description$: "High"}, low$: {id$: 3, description$: "Low"}, usual$: {id$: 4, description$: "Usual"}, very_high$: {id$: 5, description$: "Very high"}, very_low$: {id$: 6, description$: "Very low"}} as const satisfies SpecValues<Ui_enum_display_importance>),
    } as const satisfies MdModelClassSpec<Ui_enum_display_importance>)
}

export type Ui_enum_item_vertical_align = typeof ui_enum_item_vertical_align
export class ui_enum_item_vertical_align extends sys_enum {
    declare static readonly auto$: ui_enum_item_vertical_align
    declare static readonly top$: ui_enum_item_vertical_align
    declare static readonly bottom$: ui_enum_item_vertical_align
    declare static readonly center$: ui_enum_item_vertical_align
    declare static readonly values$: Record<DollarKey, ui_enum_item_vertical_align>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ItemVerticalAlign"} as const satisfies SpecStatic<Ui_enum_item_vertical_align>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, top$: {id$: 2, description$: "Top"}, bottom$: {id$: 3, description$: "Bottom"}, center$: {id$: 4, description$: "Center"}} as const satisfies SpecValues<Ui_enum_item_vertical_align>),
    } as const satisfies MdModelClassSpec<Ui_enum_item_vertical_align>)
}

export type Ui_enum_item_horizontal_location = typeof ui_enum_item_horizontal_location
export class ui_enum_item_horizontal_location extends sys_enum {
    declare static readonly auto$: ui_enum_item_horizontal_location
    declare static readonly left$: ui_enum_item_horizontal_location
    declare static readonly right$: ui_enum_item_horizontal_location
    declare static readonly center$: ui_enum_item_horizontal_location
    declare static readonly values$: Record<DollarKey, ui_enum_item_horizontal_location>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ItemHorizontalLocation"} as const satisfies SpecStatic<Ui_enum_item_horizontal_location>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, left$: {id$: 2, description$: "Left"}, right$: {id$: 3, description$: "Right"}, center$: {id$: 4, description$: "Center"}} as const satisfies SpecValues<Ui_enum_item_horizontal_location>),
    } as const satisfies MdModelClassSpec<Ui_enum_item_horizontal_location>)
}

export type Ui_enum_form_item_title_location = typeof ui_enum_form_item_title_location
export class ui_enum_form_item_title_location extends sys_enum {
    declare static readonly auto$: ui_enum_form_item_title_location
    declare static readonly top$: ui_enum_form_item_title_location
    declare static readonly left$: ui_enum_form_item_title_location
    declare static readonly none$: ui_enum_form_item_title_location
    declare static readonly bottom$: ui_enum_form_item_title_location
    declare static readonly right$: ui_enum_form_item_title_location
    declare static readonly inside$: ui_enum_form_item_title_location
    declare static readonly border$: ui_enum_form_item_title_location
    declare static readonly values$: Record<DollarKey, ui_enum_form_item_title_location>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FormItemTitleLocation"} as const satisfies SpecStatic<Ui_enum_form_item_title_location>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, top$: {id$: 2, description$: "Top"}, left$: {id$: 3, description$: "Left"}, none$: {id$: 4, description$: "None"}, bottom$: {id$: 5, description$: "Bottom"}, right$: {id$: 6, description$: "Right"}, inside$: {id$: 7, description$: "Inside"}, border$: {id$: 8, description$: "Border"}} as const satisfies SpecValues<Ui_enum_form_item_title_location>),
    } as const satisfies MdModelClassSpec<Ui_enum_form_item_title_location>)
}

export type Ui_enum_column_edit_mode = typeof ui_enum_column_edit_mode
export class ui_enum_column_edit_mode extends sys_enum {
    declare static readonly enter$: ui_enum_column_edit_mode
    declare static readonly enter_on_input$: ui_enum_column_edit_mode
    declare static readonly directly$: ui_enum_column_edit_mode
    declare static readonly values$: Record<DollarKey, ui_enum_column_edit_mode>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ColumnEditMode"} as const satisfies SpecStatic<Ui_enum_column_edit_mode>),
        values$: () => ({enter$: {id$: 1, description$: "Enter"}, enter_on_input$: {id$: 2, description$: "Enter on input"}, directly$: {id$: 3, description$: "Directly"}} as const satisfies SpecValues<Ui_enum_column_edit_mode>),
    } as const satisfies MdModelClassSpec<Ui_enum_column_edit_mode>)
}

export type Ui_enum_fixing_in_table = typeof ui_enum_fixing_in_table
export class ui_enum_fixing_in_table extends sys_enum {
    declare static readonly none$: ui_enum_fixing_in_table
    declare static readonly left$: ui_enum_fixing_in_table
    declare static readonly right$: ui_enum_fixing_in_table
    declare static readonly values$: Record<DollarKey, ui_enum_fixing_in_table>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FixingInTable"} as const satisfies SpecStatic<Ui_enum_fixing_in_table>),
        values$: () => ({none$: {id$: 0, description$: "None"}, left$: {id$: 1, description$: "Left"}, right$: {id$: 3, description$: "Right"}} as const satisfies SpecValues<Ui_enum_fixing_in_table>),
    } as const satisfies MdModelClassSpec<Ui_enum_fixing_in_table>)
}

export type Ui_enum_warning_on_edit_representation = typeof ui_enum_warning_on_edit_representation
export class ui_enum_warning_on_edit_representation extends sys_enum {
    declare static readonly auto$: ui_enum_warning_on_edit_representation
    declare static readonly dont_show$: ui_enum_warning_on_edit_representation
    declare static readonly show$: ui_enum_warning_on_edit_representation
    declare static readonly values$: Record<DollarKey, ui_enum_warning_on_edit_representation>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "WarningOnEditRepresentation"} as const satisfies SpecStatic<Ui_enum_warning_on_edit_representation>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, dont_show$: {id$: 2, description$: "Do not show"}, show$: {id$: 3, description$: "Show"}} as const satisfies SpecValues<Ui_enum_warning_on_edit_representation>),
    } as const satisfies MdModelClassSpec<Ui_enum_warning_on_edit_representation>)
}

export type Ui_enum_on_main_server_unavalable_behavior = typeof ui_enum_on_main_server_unavalable_behavior
export class ui_enum_on_main_server_unavalable_behavior extends sys_enum {
    declare static readonly auto$: ui_enum_on_main_server_unavalable_behavior
    declare static readonly dont_change_behavior$: ui_enum_on_main_server_unavalable_behavior
    declare static readonly make_disable$: ui_enum_on_main_server_unavalable_behavior
    declare static readonly values$: Record<DollarKey, ui_enum_on_main_server_unavalable_behavior>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "OnMainServerUnavalableBehavior"} as const satisfies SpecStatic<Ui_enum_on_main_server_unavalable_behavior>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, dont_change_behavior$: {id$: 2, description$: "Do not change behavior"}, make_disable$: {id$: 3, description$: "Make disable"}} as const satisfies SpecValues<Ui_enum_on_main_server_unavalable_behavior>),
    } as const satisfies MdModelClassSpec<Ui_enum_on_main_server_unavalable_behavior>)
}

export type Ui_enum_appearance_variant_in_card = typeof ui_enum_appearance_variant_in_card
export class ui_enum_appearance_variant_in_card extends sys_enum {
    declare static readonly auto$: ui_enum_appearance_variant_in_card
    declare static readonly extended$: ui_enum_appearance_variant_in_card
    declare static readonly values$: Record<DollarKey, ui_enum_appearance_variant_in_card>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "AppearanceVariantInCard"} as const satisfies SpecStatic<Ui_enum_appearance_variant_in_card>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, extended$: {id$: 2, description$: "Extended"}} as const satisfies SpecValues<Ui_enum_appearance_variant_in_card>),
    } as const satisfies MdModelClassSpec<Ui_enum_appearance_variant_in_card>)
}

export type Ui_enum_tooltip_representation = typeof ui_enum_tooltip_representation
export class ui_enum_tooltip_representation extends sys_enum {
    declare static readonly auto$: ui_enum_tooltip_representation
    declare static readonly balloon$: ui_enum_tooltip_representation
    declare static readonly button$: ui_enum_tooltip_representation
    declare static readonly none$: ui_enum_tooltip_representation
    declare static readonly show_auto$: ui_enum_tooltip_representation
    declare static readonly show_top$: ui_enum_tooltip_representation
    declare static readonly show_left$: ui_enum_tooltip_representation
    declare static readonly show_bottom$: ui_enum_tooltip_representation
    declare static readonly show_right$: ui_enum_tooltip_representation
    declare static readonly values$: Record<DollarKey, ui_enum_tooltip_representation>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ToolTipRepresentation"} as const satisfies SpecStatic<Ui_enum_tooltip_representation>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, balloon$: {id$: 2, description$: "Balloon"}, button$: {id$: 3, description$: "Button"}, none$: {id$: 4, description$: "None"}, show_auto$: {id$: 5, description$: "Show auto"}, show_top$: {id$: 6, description$: "Show top"}, show_left$: {id$: 7, description$: "Show left"}, show_bottom$: {id$: 8, description$: "Show bottom"}, show_right$: {id$: 9, description$: "Show right"}} as const satisfies SpecValues<Ui_enum_tooltip_representation>),
    } as const satisfies MdModelClassSpec<Ui_enum_tooltip_representation>)
}

export type Ui_enum_picture_size = typeof ui_enum_picture_size
export class ui_enum_picture_size extends sys_enum {
    declare static readonly auto_size$: ui_enum_picture_size
    declare static readonly auto_size_ignore_scale$: ui_enum_picture_size
    declare static readonly proportionally$: ui_enum_picture_size
    declare static readonly stretch$: ui_enum_picture_size
    declare static readonly real_size$: ui_enum_picture_size
    declare static readonly real_size_ignore_scale$: ui_enum_picture_size
    declare static readonly tile$: ui_enum_picture_size
    declare static readonly values$: Record<DollarKey, ui_enum_picture_size>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "PictureSize"} as const satisfies SpecStatic<Ui_enum_picture_size>),
        values$: () => ({auto_size$: {id$: 0, description$: "Auto size"}, auto_size_ignore_scale$: {id$: 2, description$: "Auto size ignore scale"}, proportionally$: {id$: 3, description$: "Proportionally"}, stretch$: {id$: 4, description$: "Stretch"}, real_size$: {id$: 5, description$: "Real size"}, real_size_ignore_scale$: {id$: 6, description$: "Real size ignore scale"}, tile$: {id$: 7, description$: "Tile"}} as const satisfies SpecValues<Ui_enum_picture_size>),
    } as const satisfies MdModelClassSpec<Ui_enum_picture_size>)
}

export type Ui_enum_radio_button_variant = typeof ui_enum_radio_button_variant
export class ui_enum_radio_button_variant extends sys_enum {
    declare static readonly auto$: ui_enum_radio_button_variant
    declare static readonly radio_button$: ui_enum_radio_button_variant
    declare static readonly tumbler$: ui_enum_radio_button_variant
    declare static readonly values$: Record<DollarKey, ui_enum_radio_button_variant>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "RadioButtonType"} as const satisfies SpecStatic<Ui_enum_radio_button_variant>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, radio_button$: {id$: 2, description$: "Radio button"}, tumbler$: {id$: 3, description$: "Tumbler"}} as const satisfies SpecValues<Ui_enum_radio_button_variant>),
    } as const satisfies MdModelClassSpec<Ui_enum_radio_button_variant>)
}

export type Ui_enum_check_box_variant = typeof ui_enum_check_box_variant
export class ui_enum_check_box_variant extends sys_enum {
    declare static readonly check_box$: ui_enum_check_box_variant
    declare static readonly switch$: ui_enum_check_box_variant
    declare static readonly tumbler$: ui_enum_check_box_variant
    declare static readonly values$: Record<DollarKey, ui_enum_check_box_variant>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "CheckBoxType"} as const satisfies SpecStatic<Ui_enum_check_box_variant>),
        values$: () => ({check_box$: {id$: 0, description$: "Check box"}, switch$: {id$: 1, description$: "Switch"}, tumbler$: {id$: 2, description$: "Tumbler"}} as const satisfies SpecValues<Ui_enum_check_box_variant>),
    } as const satisfies MdModelClassSpec<Ui_enum_check_box_variant>)
}

export type Ui_enum_orientation = typeof ui_enum_orientation
export class ui_enum_orientation extends sys_enum {
    declare static readonly horizontal$: ui_enum_orientation
    declare static readonly vertical$: ui_enum_orientation
    declare static readonly values$: Record<DollarKey, ui_enum_orientation>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Orientation"} as const satisfies SpecStatic<Ui_enum_orientation>),
        values$: () => ({horizontal$: {id$: 0, description$: "Horizontal"}, vertical$: {id$: 2, description$: "Vertical"}} as const satisfies SpecValues<Ui_enum_orientation>),
    } as const satisfies MdModelClassSpec<Ui_enum_orientation>)
}

export type Ui_enum_client_application_form_scale_variant = typeof ui_enum_client_application_form_scale_variant
export class ui_enum_client_application_form_scale_variant extends sys_enum {
    declare static readonly auto$: ui_enum_client_application_form_scale_variant
    declare static readonly compact$: ui_enum_client_application_form_scale_variant
    declare static readonly normal$: ui_enum_client_application_form_scale_variant
    declare static readonly normal_if_possible$: ui_enum_client_application_form_scale_variant
    declare static readonly values$: Record<DollarKey, ui_enum_client_application_form_scale_variant>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ClientApplicationFormScaleVariant"} as const satisfies SpecStatic<Ui_enum_client_application_form_scale_variant>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, compact$: {id$: 2, description$: "Compact"}, normal$: {id$: 3, description$: "Normal"}, normal_if_possible$: {id$: 4, description$: "Normal if possible"}} as const satisfies SpecValues<Ui_enum_client_application_form_scale_variant>),
    } as const satisfies MdModelClassSpec<Ui_enum_client_application_form_scale_variant>)
}

export type Ui_enum_auto_save_form_data_in_settings = typeof ui_enum_auto_save_form_data_in_settings
export class ui_enum_auto_save_form_data_in_settings extends sys_enum {
    declare static readonly auto$: ui_enum_auto_save_form_data_in_settings
    declare static readonly use$: ui_enum_auto_save_form_data_in_settings
    declare static readonly dont_use$: ui_enum_auto_save_form_data_in_settings
    declare static readonly values$: Record<DollarKey, ui_enum_auto_save_form_data_in_settings>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "AutoSaveFormDataInSettings"} as const satisfies SpecStatic<Ui_enum_auto_save_form_data_in_settings>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, use$: {id$: 2, description$: "Use"}, dont_use$: {id$: 3, description$: "Do not use"}} as const satisfies SpecValues<Ui_enum_auto_save_form_data_in_settings>),
    } as const satisfies MdModelClassSpec<Ui_enum_auto_save_form_data_in_settings>)
}

export type Ui_enum_save_form_data_in_settings = typeof ui_enum_save_form_data_in_settings
export class ui_enum_save_form_data_in_settings extends sys_enum {
    declare static readonly auto$: ui_enum_save_form_data_in_settings
    declare static readonly use_list$: ui_enum_save_form_data_in_settings
    declare static readonly dont_use$: ui_enum_save_form_data_in_settings
    declare static readonly values$: Record<DollarKey, ui_enum_save_form_data_in_settings>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "SaveFormDataInSettings"} as const satisfies SpecStatic<Ui_enum_save_form_data_in_settings>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, use_list$: {id$: 2, description$: "Use list"}, dont_use$: {id$: 3, description$: "Do not use"}} as const satisfies SpecValues<Ui_enum_save_form_data_in_settings>),
    } as const satisfies MdModelClassSpec<Ui_enum_save_form_data_in_settings>)
}

export type Ui_enum_vertical_form_scroll = typeof ui_enum_vertical_form_scroll
export class ui_enum_vertical_form_scroll extends sys_enum {
    declare static readonly auto$: ui_enum_vertical_form_scroll
    declare static readonly use$: ui_enum_vertical_form_scroll
    declare static readonly use_without_stretch$: ui_enum_vertical_form_scroll
    declare static readonly use_if_necessary$: ui_enum_vertical_form_scroll
    declare static readonly values$: Record<DollarKey, ui_enum_vertical_form_scroll>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "VerticalFormScroll"} as const satisfies SpecStatic<Ui_enum_vertical_form_scroll>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, use$: {id$: 2, description$: "Use"}, use_without_stretch$: {id$: 3, description$: "Use without stretch"}, use_if_necessary$: {id$: 4, description$: "Use if necessary"}} as const satisfies SpecValues<Ui_enum_vertical_form_scroll>),
    } as const satisfies MdModelClassSpec<Ui_enum_vertical_form_scroll>)
}

export type Ui_enum_items_and_titles_align_variant = typeof ui_enum_items_and_titles_align_variant
export class ui_enum_items_and_titles_align_variant extends sys_enum {
    declare static readonly auto$: ui_enum_items_and_titles_align_variant
    declare static readonly none$: ui_enum_items_and_titles_align_variant
    declare static readonly items_left_titles_left$: ui_enum_items_and_titles_align_variant
    declare static readonly items_left_titles_right$: ui_enum_items_and_titles_align_variant
    declare static readonly items_right_titles_left$: ui_enum_items_and_titles_align_variant
    declare static readonly items_right_titles_right$: ui_enum_items_and_titles_align_variant
    declare static readonly values$: Record<DollarKey, ui_enum_items_and_titles_align_variant>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ItemsAndTitlesAlignVariant"} as const satisfies SpecStatic<Ui_enum_items_and_titles_align_variant>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, none$: {id$: 1, description$: "None"}, items_left_titles_left$: {id$: 2, description$: "Items left, titles left"}, items_left_titles_right$: {id$: 3, description$: "Items left, titles right"}, items_right_titles_left$: {id$: 4, description$: "Items right, titles left"}, items_right_titles_right$: {id$: 5, description$: "Items right, titles right"}} as const satisfies SpecValues<Ui_enum_items_and_titles_align_variant>),
    } as const satisfies MdModelClassSpec<Ui_enum_items_and_titles_align_variant>)
}

export type Ui_enum_form_item_spacing = typeof ui_enum_form_item_spacing
export class ui_enum_form_item_spacing extends sys_enum {
    declare static readonly auto$: ui_enum_form_item_spacing
    declare static readonly double$: ui_enum_form_item_spacing
    declare static readonly none$: ui_enum_form_item_spacing
    declare static readonly single$: ui_enum_form_item_spacing
    declare static readonly half$: ui_enum_form_item_spacing
    declare static readonly one_and_half$: ui_enum_form_item_spacing
    declare static readonly values$: Record<DollarKey, ui_enum_form_item_spacing>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FormItemSpacing"} as const satisfies SpecStatic<Ui_enum_form_item_spacing>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, double$: {id$: 2, description$: "Double"}, none$: {id$: 3, description$: "None"}, single$: {id$: 4, description$: "Single"}, half$: {id$: 5, description$: "Half"}, one_and_half$: {id$: 6, description$: "One and half"}} as const satisfies SpecValues<Ui_enum_form_item_spacing>),
    } as const satisfies MdModelClassSpec<Ui_enum_form_item_spacing>)
}

export type Ui_enum_form_conversations_representation = typeof ui_enum_form_conversations_representation
export class ui_enum_form_conversations_representation extends sys_enum {
    declare static readonly auto$: ui_enum_form_conversations_representation
    declare static readonly dont_show$: ui_enum_form_conversations_representation
    declare static readonly show$: ui_enum_form_conversations_representation
    declare static readonly values$: Record<DollarKey, ui_enum_form_conversations_representation>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FormConversationsRepresentation"} as const satisfies SpecStatic<Ui_enum_form_conversations_representation>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, dont_show$: {id$: 2, description$: "Do not show"}, show$: {id$: 3, description$: "Show"}} as const satisfies SpecValues<Ui_enum_form_conversations_representation>),
    } as const satisfies MdModelClassSpec<Ui_enum_form_conversations_representation>)
}

export type Ui_enum_enter_key_behavior_type = typeof ui_enum_enter_key_behavior_type
export class ui_enum_enter_key_behavior_type extends sys_enum {
    declare static readonly auto$: ui_enum_enter_key_behavior_type
    declare static readonly default_button$: ui_enum_enter_key_behavior_type
    declare static readonly control_navigation$: ui_enum_enter_key_behavior_type
    declare static readonly values$: Record<DollarKey, ui_enum_enter_key_behavior_type>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "EnterKeyBehaviorType"} as const satisfies SpecStatic<Ui_enum_enter_key_behavior_type>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, default_button$: {id$: 2, description$: "Default button"}, control_navigation$: {id$: 3, description$: "Control navigation"}} as const satisfies SpecValues<Ui_enum_enter_key_behavior_type>),
    } as const satisfies MdModelClassSpec<Ui_enum_enter_key_behavior_type>)
}

export type Ui_enum_form_command_bar_location = typeof ui_enum_form_command_bar_location
export class ui_enum_form_command_bar_location extends sys_enum {
    declare static readonly auto$: ui_enum_form_command_bar_location
    declare static readonly top$: ui_enum_form_command_bar_location
    declare static readonly none$: ui_enum_form_command_bar_location
    declare static readonly bottom$: ui_enum_form_command_bar_location
    declare static readonly values$: Record<DollarKey, ui_enum_form_command_bar_location>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FormCommandBarLocation"} as const satisfies SpecStatic<Ui_enum_form_command_bar_location>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, top$: {id$: 2, description$: "Top"}, none$: {id$: 3, description$: "None"}, bottom$: {id$: 4, description$: "Bottom"}} as const satisfies SpecValues<Ui_enum_form_command_bar_location>),
    } as const satisfies MdModelClassSpec<Ui_enum_form_command_bar_location>)
}

export type Ui_enum_collapse_form_items_by_importance = typeof ui_enum_collapse_form_items_by_importance
export class ui_enum_collapse_form_items_by_importance extends sys_enum {
    declare static readonly auto$: ui_enum_collapse_form_items_by_importance
    declare static readonly use$: ui_enum_collapse_form_items_by_importance
    declare static readonly dont_use$: ui_enum_collapse_form_items_by_importance
    declare static readonly values$: Record<DollarKey, ui_enum_collapse_form_items_by_importance>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "CollapseFormItemsByImportance"} as const satisfies SpecStatic<Ui_enum_collapse_form_items_by_importance>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, use$: {id$: 2, description$: "Use"}, dont_use$: {id$: 3, description$: "Do not use"}} as const satisfies SpecValues<Ui_enum_collapse_form_items_by_importance>),
    } as const satisfies MdModelClassSpec<Ui_enum_collapse_form_items_by_importance>)
}

export type Ui_enum_child_form_items_width = typeof ui_enum_child_form_items_width
export class ui_enum_child_form_items_width extends sys_enum {
    declare static readonly auto$: ui_enum_child_form_items_width
    declare static readonly equal$: ui_enum_child_form_items_width
    declare static readonly left_widest$: ui_enum_child_form_items_width
    declare static readonly left_narrowest$: ui_enum_child_form_items_width
    declare static readonly left_wide$: ui_enum_child_form_items_width
    declare static readonly left_narrow$: ui_enum_child_form_items_width
    declare static readonly values$: Record<DollarKey, ui_enum_child_form_items_width>
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Child items width"} as const satisfies SpecStatic<Ui_enum_child_form_items_width>),
        values$: () => ({
            auto$: {id$: 0, description$: "Auto"},
            equal$: {id$: 1, description$: "Equal"},
            left_widest$: {id$: 2, description$: "Left widest"},
            left_narrowest$: {id$: 3, description$: "Left narrowest"},
            left_wide$: {id$: 4, description$: "Left wide"},
            left_narrow$: {id$: 5, description$: "Left narrow"},
        } as const satisfies SpecValues<Ui_enum_child_form_items_width>),
    } as const satisfies MdModelClassSpec<Ui_enum_child_form_items_width>)
}

export type Ui_enum_child_form_items_group = typeof ui_enum_child_form_items_group
export class ui_enum_child_form_items_group extends sys_enum {
    declare static readonly auto$: ui_enum_child_form_items_group
    declare static readonly auto_screen_type_sensitive$: ui_enum_child_form_items_group
    declare static readonly vertical$: ui_enum_child_form_items_group
    declare static readonly horizontal$: ui_enum_child_form_items_group
    declare static readonly always_horizontal$: ui_enum_child_form_items_group
    declare static readonly horizontal_if_possible$: ui_enum_child_form_items_group
    declare static readonly values$: Record<DollarKey, ui_enum_child_form_items_group>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ChildFormItemsGroup"} as const satisfies SpecStatic<Ui_enum_child_form_items_group>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, auto_screen_type_sensitive$: {id$: 2, description$: "Auto screen type sensitive"}, vertical$: {id$: 3, description$: "Vertical"}, horizontal$: {id$: 4, description$: "Horizontal"}, always_horizontal$: {id$: 5, description$: "Always horizontal"}, horizontal_if_possible$: {id$: 6, description$: "Horizontal if possible"}} as const satisfies SpecValues<Ui_enum_child_form_items_group>),
    } as const satisfies MdModelClassSpec<Ui_enum_child_form_items_group>)
}

export type Ui_enum_button_group_representation = typeof ui_enum_button_group_representation
export class ui_enum_button_group_representation extends sys_enum {
    declare static readonly auto$: ui_enum_button_group_representation
    declare static readonly compact$: ui_enum_button_group_representation
    declare static readonly usual$: ui_enum_button_group_representation
    declare static readonly values$: Record<DollarKey, ui_enum_button_group_representation>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ButtonGroupRepresentation"} as const satisfies SpecStatic<Ui_enum_button_group_representation>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, compact$: {id$: 2, description$: "Compact"}, usual$: {id$: 3, description$: "Usual"}} as const satisfies SpecValues<Ui_enum_button_group_representation>),
    } as const satisfies MdModelClassSpec<Ui_enum_button_group_representation>)
}

export type Ui_enum_columns_group = typeof ui_enum_columns_group
export class ui_enum_columns_group extends sys_enum {
    declare static readonly in_cell$: ui_enum_columns_group
    declare static readonly horizontal$: ui_enum_columns_group
    declare static readonly vertical$: ui_enum_columns_group
    declare static readonly values$: Record<DollarKey, ui_enum_columns_group>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ColumnsGroup"} as const satisfies SpecStatic<Ui_enum_columns_group>),
        values$: () => ({in_cell$: {id$: 0, description$: "In cell"}, horizontal$: {id$: 1, description$: "Horizontal"}, vertical$: {id$: 2, description$: "Vertical"}} as const satisfies SpecValues<Ui_enum_columns_group>),
    } as const satisfies MdModelClassSpec<Ui_enum_columns_group>)
}

export type Ui_enum_usual_group_representation = typeof ui_enum_usual_group_representation
export class ui_enum_usual_group_representation extends sys_enum {
    declare static readonly none$: ui_enum_usual_group_representation
    declare static readonly normal_separation$: ui_enum_usual_group_representation
    declare static readonly strong_separation$: ui_enum_usual_group_representation
    declare static readonly weak_separation$: ui_enum_usual_group_representation
    declare static readonly values$: Record<DollarKey, ui_enum_usual_group_representation>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "UsualGroupRepresentation"} as const satisfies SpecStatic<Ui_enum_usual_group_representation>),
        values$: () => ({none$: {id$: 0, description$: "None"}, normal_separation$: {id$: 1, description$: "Normal separation"}, strong_separation$: {id$: 2, description$: "Strong separation"}, weak_separation$: {id$: 3, description$: "Weak separation"}} as const satisfies SpecValues<Ui_enum_usual_group_representation>),
    } as const satisfies MdModelClassSpec<Ui_enum_usual_group_representation>)
}

export type Ui_enum_form_pages_state = typeof ui_enum_form_pages_state
export class ui_enum_form_pages_state extends sys_enum {
    declare static readonly titles_and_current_page$: ui_enum_form_pages_state
    declare static readonly titles$: ui_enum_form_pages_state
    declare static readonly current_page$: ui_enum_form_pages_state
    declare static readonly values$: Record<DollarKey, ui_enum_form_pages_state>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FormPagesState"} as const satisfies SpecStatic<Ui_enum_form_pages_state>),
        values$: () => ({titles_and_current_page$: {id$: 0, description$: "Titles and current page"}, titles$: {id$: 1, description$: "Titles"}, current_page$: {id$: 2, description$: "Current page"}} as const satisfies SpecValues<Ui_enum_form_pages_state>),
    } as const satisfies MdModelClassSpec<Ui_enum_form_pages_state>)
}

export type Sys_ui_pages_mode = typeof sys_ui_pages_mode
export class sys_ui_pages_mode extends sys_enum {
    declare static readonly pages_and_tabs$: sys_ui_pages_mode
    declare static readonly single_page$: sys_ui_pages_mode
    declare static readonly only_tabs$: sys_ui_pages_mode
    declare static readonly pages_only$: sys_ui_pages_mode
    declare static readonly values$: Record<DollarKey, sys_ui_pages_mode>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Pages mode"} as const satisfies SpecStatic<Sys_ui_pages_mode>),
        values$: () => ({pages_and_tabs$: {id$: 0, description$: "Pages and tabs"}, single_page$: {id$: 1, description$: "Single page"}, only_tabs$: {id$: 2, description$: "Only tabs"}, pages_only$: {id$: 3, description$: "Pages only"}} as const satisfies SpecValues<Sys_ui_pages_mode>),
    } as const satisfies MdModelClassSpec<Sys_ui_pages_mode>)
}

export type Ui_enum_through_align = typeof ui_enum_through_align
export class ui_enum_through_align extends sys_enum {
    declare static readonly auto$: ui_enum_through_align
    declare static readonly use$: ui_enum_through_align
    declare static readonly dont_use$: ui_enum_through_align
    declare static readonly values$: Record<DollarKey, ui_enum_through_align>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ThroughAlign"} as const satisfies SpecStatic<Ui_enum_through_align>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, use$: {id$: 2, description$: "Use"}, dont_use$: {id$: 3, description$: "Do not use"}} as const satisfies SpecValues<Ui_enum_through_align>),
    } as const satisfies MdModelClassSpec<Ui_enum_through_align>)
}

export type Ui_enum_form_pages_representation = typeof ui_enum_form_pages_representation
export class ui_enum_form_pages_representation extends sys_enum {
    declare static readonly auto$: ui_enum_form_pages_representation
    declare static readonly tabs_on_top$: ui_enum_form_pages_representation
    declare static readonly tabs_on_left_horizontal$: ui_enum_form_pages_representation
    declare static readonly tabs_on_bottom$: ui_enum_form_pages_representation
    declare static readonly tabs_on_right_horizontal$: ui_enum_form_pages_representation
    declare static readonly none$: ui_enum_form_pages_representation
    declare static readonly swipe$: ui_enum_form_pages_representation
    declare static readonly values$: Record<DollarKey, ui_enum_form_pages_representation>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FormPagesRepresentation"} as const satisfies SpecStatic<Ui_enum_form_pages_representation>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, tabs_on_top$: {id$: 2, description$: "Tabs on top"}, tabs_on_left_horizontal$: {id$: 3, description$: "Tabs on left horizontal"}, tabs_on_bottom$: {id$: 4, description$: "Tabs on bottom"}, tabs_on_right_horizontal$: {id$: 5, description$: "Tabs on right horizontal"}, none$: {id$: 6, description$: "None"}, swipe$: {id$: 7, description$: "Swipe"}} as const satisfies SpecValues<Ui_enum_form_pages_representation>),
    } as const satisfies MdModelClassSpec<Ui_enum_form_pages_representation>)
}

export type Ui_enum_current_row_use = typeof ui_enum_current_row_use
export class ui_enum_current_row_use extends sys_enum {
    declare static readonly auto$: ui_enum_current_row_use
    declare static readonly use$: ui_enum_current_row_use
    declare static readonly dont_use$: ui_enum_current_row_use
    declare static readonly values$: Record<DollarKey, ui_enum_current_row_use>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "CurrentRowUse"} as const satisfies SpecStatic<Ui_enum_current_row_use>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, use$: {id$: 2, description$: "Use"}, dont_use$: {id$: 3, description$: "Do not use"}} as const satisfies SpecValues<Ui_enum_current_row_use>),
    } as const satisfies MdModelClassSpec<Ui_enum_current_row_use>)
}

export type Ui_enum_form_command_bar_appearance_mode = typeof ui_enum_form_command_bar_appearance_mode
export class ui_enum_form_command_bar_appearance_mode extends sys_enum {
    declare static readonly auto$: ui_enum_form_command_bar_appearance_mode
    declare static readonly command_bar$: ui_enum_form_command_bar_appearance_mode
    declare static readonly usual_group$: ui_enum_form_command_bar_appearance_mode
    declare static readonly values$: Record<DollarKey, ui_enum_form_command_bar_appearance_mode>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FormCommandBarAppearanceMode"} as const satisfies SpecStatic<Ui_enum_form_command_bar_appearance_mode>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, command_bar$: {id$: 2, description$: "Command bar"}, usual_group$: {id$: 3, description$: "Usual group"}} as const satisfies SpecValues<Ui_enum_form_command_bar_appearance_mode>),
    } as const satisfies MdModelClassSpec<Ui_enum_form_command_bar_appearance_mode>)
}

export type Ui_enum_usual_group_control_representation = typeof ui_enum_usual_group_control_representation
export class ui_enum_usual_group_control_representation extends sys_enum {
    declare static readonly title_hyperlink$: ui_enum_usual_group_control_representation
    declare static readonly picture$: ui_enum_usual_group_control_representation
    declare static readonly button$: ui_enum_usual_group_control_representation
    declare static readonly button_in_parent_element$: ui_enum_usual_group_control_representation
    declare static readonly values$: Record<DollarKey, ui_enum_usual_group_control_representation>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "UsualGroupControlRepresentation"} as const satisfies SpecStatic<Ui_enum_usual_group_control_representation>),
        values$: () => ({title_hyperlink$: {id$: 0, description$: "Title hyperlink"}, picture$: {id$: 1, description$: "Picture"}, button$: {id$: 2, description$: "Button"}, button_in_parent_element$: {id$: 3, description$: "Button in parent element"}} as const satisfies SpecValues<Ui_enum_usual_group_control_representation>),
    } as const satisfies MdModelClassSpec<Ui_enum_usual_group_control_representation>)
}

export type Ui_enum_usual_group_behavior = typeof ui_enum_usual_group_behavior
export class ui_enum_usual_group_behavior extends sys_enum {
    declare static readonly auto$: ui_enum_usual_group_behavior
    declare static readonly pop_up$: ui_enum_usual_group_behavior
    declare static readonly usual$: ui_enum_usual_group_behavior
    declare static readonly collapsible$: ui_enum_usual_group_behavior
    declare static readonly values$: Record<DollarKey, ui_enum_usual_group_behavior>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "UsualGroupBehavior"} as const satisfies SpecStatic<Ui_enum_usual_group_behavior>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, pop_up$: {id$: 2, description$: "Popup"}, usual$: {id$: 3, description$: "Usual"}, collapsible$: {id$: 4, description$: "Collapsible"}} as const satisfies SpecValues<Ui_enum_usual_group_behavior>),
    } as const satisfies MdModelClassSpec<Ui_enum_usual_group_behavior>)
}

export type Ui_enum_card_representation_variant = typeof ui_enum_card_representation_variant
export class ui_enum_card_representation_variant extends sys_enum {
    declare static readonly usual$: ui_enum_card_representation_variant
    declare static readonly group$: ui_enum_card_representation_variant
    declare static readonly values$: Record<DollarKey, ui_enum_card_representation_variant>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "CardRepresentationType"} as const satisfies SpecStatic<Ui_enum_card_representation_variant>),
        values$: () => ({usual$: {id$: 0, description$: "Usual"}, group$: {id$: 1, description$: "Group"}} as const satisfies SpecValues<Ui_enum_card_representation_variant>),
    } as const satisfies MdModelClassSpec<Ui_enum_card_representation_variant>)
}

export type Ui_enum_button_representation = typeof ui_enum_button_representation
export class ui_enum_button_representation extends sys_enum {
    declare static readonly auto$: ui_enum_button_representation
    declare static readonly picture$: ui_enum_button_representation
    declare static readonly picture_and_text$: ui_enum_button_representation
    declare static readonly text$: ui_enum_button_representation
    declare static readonly values$: Record<DollarKey, ui_enum_button_representation>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ButtonRepresentation"} as const satisfies SpecStatic<Ui_enum_button_representation>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, picture$: {id$: 2, description$: "Picture"}, picture_and_text$: {id$: 3, description$: "Picture and text"}, text$: {id$: 4, description$: "Text"}} as const satisfies SpecValues<Ui_enum_button_representation>),
    } as const satisfies MdModelClassSpec<Ui_enum_button_representation>)
}

export type Ui_enum_form_button_type = typeof ui_enum_form_button_type
export class ui_enum_form_button_type extends sys_enum {
    declare static readonly command_bar_button$: ui_enum_form_button_type
    declare static readonly command_bar_hyperlink$: ui_enum_form_button_type
    declare static readonly hyperlink$: ui_enum_form_button_type
    declare static readonly usual_button$: ui_enum_form_button_type
    declare static readonly values$: Record<DollarKey, ui_enum_form_button_type>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FormButtonType"} as const satisfies SpecStatic<Ui_enum_form_button_type>),
        values$: () => ({command_bar_button$: {id$: 2, description$: "Command bar button"}, command_bar_hyperlink$: {id$: 3, description$: "Command bar hyperlink"}, hyperlink$: {id$: 4, description$: "Hyperlink"}, usual_button$: {id$: 5, description$: "Usual button"}} as const satisfies SpecValues<Ui_enum_form_button_type>),
    } as const satisfies MdModelClassSpec<Ui_enum_form_button_type>)
}

export type Ui_enum_form_button_picture_location = typeof ui_enum_form_button_picture_location
export class ui_enum_form_button_picture_location extends sys_enum {
    declare static readonly auto$: ui_enum_form_button_picture_location
    declare static readonly left$: ui_enum_form_button_picture_location
    declare static readonly right$: ui_enum_form_button_picture_location
    declare static readonly values$: Record<DollarKey, ui_enum_form_button_picture_location>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FormButtonPictureLocation"} as const satisfies SpecStatic<Ui_enum_form_button_picture_location>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, left$: {id$: 2, description$: "Left"}, right$: {id$: 3, description$: "Right"}} as const satisfies SpecValues<Ui_enum_form_button_picture_location>),
    } as const satisfies MdModelClassSpec<Ui_enum_form_button_picture_location>)
}

export type Ui_enum_button_location_in_command_bar = typeof ui_enum_button_location_in_command_bar
export class ui_enum_button_location_in_command_bar extends sys_enum {
    declare static readonly auto$: ui_enum_button_location_in_command_bar
    declare static readonly in_additional_submenu$: ui_enum_button_location_in_command_bar
    declare static readonly in_command_bar$: ui_enum_button_location_in_command_bar
    declare static readonly in_command_bar_and_in_additional_submenu$: ui_enum_button_location_in_command_bar
    declare static readonly values$: Record<DollarKey, ui_enum_button_location_in_command_bar>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ButtonLocationInCommandBar"} as const satisfies SpecStatic<Ui_enum_button_location_in_command_bar>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, in_additional_submenu$: {id$: 2, description$: "In additional submenu"}, in_command_bar$: {id$: 3, description$: "In command bar"}, in_command_bar_and_in_additional_submenu$: {id$: 4, description$: "In command bar and in additional submenu"}} as const satisfies SpecValues<Ui_enum_button_location_in_command_bar>),
    } as const satisfies MdModelClassSpec<Ui_enum_button_location_in_command_bar>)
}

export type Ui_enum_button_shape = typeof ui_enum_button_shape
export class ui_enum_button_shape extends sys_enum {
    declare static readonly auto$: ui_enum_button_shape
    declare static readonly usual$: ui_enum_button_shape
    declare static readonly oval$: ui_enum_button_shape
    declare static readonly values$: Record<DollarKey, ui_enum_button_shape>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ButtonShape"} as const satisfies SpecStatic<Ui_enum_button_shape>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, usual$: {id$: 2, description$: "Usual"}, oval$: {id$: 3, description$: "Oval"}} as const satisfies SpecValues<Ui_enum_button_shape>),
    } as const satisfies MdModelClassSpec<Ui_enum_button_shape>)
}

export type Ui_enum_button_shape_representation = typeof ui_enum_button_shape_representation
export class ui_enum_button_shape_representation extends sys_enum {
    declare static readonly auto$: ui_enum_button_shape_representation
    declare static readonly always$: ui_enum_button_shape_representation
    declare static readonly none$: ui_enum_button_shape_representation
    declare static readonly when_active$: ui_enum_button_shape_representation
    declare static readonly values$: Record<DollarKey, ui_enum_button_shape_representation>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ButtonShapeRepresentation"} as const satisfies SpecStatic<Ui_enum_button_shape_representation>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, always$: {id$: 2, description$: "Always"}, none$: {id$: 3, description$: "None"}, when_active$: {id$: 4, description$: "When active"}} as const satisfies SpecValues<Ui_enum_button_shape_representation>),
    } as const satisfies MdModelClassSpec<Ui_enum_button_shape_representation>)
}

export type Ui_enum_picture_background_show_mode = typeof ui_enum_picture_background_show_mode
export class ui_enum_picture_background_show_mode extends sys_enum {
    declare static readonly auto$: ui_enum_picture_background_show_mode
    declare static readonly dont_show$: ui_enum_picture_background_show_mode
    declare static readonly show_and_dont_increase_size$: ui_enum_picture_background_show_mode
    declare static readonly show_and_increase_size$: ui_enum_picture_background_show_mode
    declare static readonly values$: Record<DollarKey, ui_enum_picture_background_show_mode>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "PictureBackgroundShowMode"} as const satisfies SpecStatic<Ui_enum_picture_background_show_mode>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, dont_show$: {id$: 2, description$: "Do not show"}, show_and_dont_increase_size$: {id$: 3, description$: "Show and do not increase size"}, show_and_increase_size$: {id$: 4, description$: "Show and increase size"}} as const satisfies SpecValues<Ui_enum_picture_background_show_mode>),
    } as const satisfies MdModelClassSpec<Ui_enum_picture_background_show_mode>)
}

export type Ui_enum_tumbler_representation = typeof ui_enum_tumbler_representation
export class ui_enum_tumbler_representation extends sys_enum {
    declare static readonly auto$: ui_enum_tumbler_representation
    declare static readonly picture$: ui_enum_tumbler_representation
    declare static readonly text$: ui_enum_tumbler_representation
    declare static readonly values$: Record<DollarKey, ui_enum_tumbler_representation>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "TumblerRepresentation"} as const satisfies SpecStatic<Ui_enum_tumbler_representation>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, picture$: {id$: 2, description$: "Picture"}, text$: {id$: 3, description$: "Text"}} as const satisfies SpecValues<Ui_enum_tumbler_representation>),
    } as const satisfies MdModelClassSpec<Ui_enum_tumbler_representation>)
}

export type Ui_enum_picture_representation_effect = typeof ui_enum_picture_representation_effect
export class ui_enum_picture_representation_effect extends sys_enum {
    declare static readonly auto$: ui_enum_picture_representation_effect
    declare static readonly none$: ui_enum_picture_representation_effect
    declare static readonly semitransparency$: ui_enum_picture_representation_effect
    declare static readonly semitransparency_and_blur$: ui_enum_picture_representation_effect
    declare static readonly values$: Record<DollarKey, ui_enum_picture_representation_effect>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "PictureRepresentationEffect"} as const satisfies SpecStatic<Ui_enum_picture_representation_effect>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, none$: {id$: 2, description$: "None"}, semitransparency$: {id$: 3, description$: "Semitransparency"}, semitransparency_and_blur$: {id$: 4, description$: "Semitransparency and blur"}} as const satisfies SpecValues<Ui_enum_picture_representation_effect>),
    } as const satisfies MdModelClassSpec<Ui_enum_picture_representation_effect>)
}

export type Ui_enum_scroll_bar_use = typeof ui_enum_scroll_bar_use
export class ui_enum_scroll_bar_use extends sys_enum {
    declare static readonly auto_use$: ui_enum_scroll_bar_use
    declare static readonly use_always$: ui_enum_scroll_bar_use
    declare static readonly dont_use$: ui_enum_scroll_bar_use
    declare static readonly values$: Record<DollarKey, ui_enum_scroll_bar_use>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ScrollBarUse"} as const satisfies SpecStatic<Ui_enum_scroll_bar_use>),
        values$: () => ({auto_use$: {id$: 0, description$: "Auto use"}, use_always$: {id$: 1, description$: "Use always"}, dont_use$: {id$: 2, description$: "Do not use"}} as const satisfies SpecValues<Ui_enum_scroll_bar_use>),
    } as const satisfies MdModelClassSpec<Ui_enum_scroll_bar_use>)
}

export type Ui_enum_form_table_type = typeof ui_enum_form_table_type
export class ui_enum_form_table_type extends sys_enum {
    declare static readonly auto$: ui_enum_form_table_type
    declare static readonly cards$: ui_enum_form_table_type
    declare static readonly list$: ui_enum_form_table_type
    declare static readonly values$: Record<DollarKey, ui_enum_form_table_type>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FormTableType"} as const satisfies SpecStatic<Ui_enum_form_table_type>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, cards$: {id$: 1, description$: "Cards"}, list$: {id$: 2, description$: "List"}} as const satisfies SpecValues<Ui_enum_form_table_type>),
    } as const satisfies MdModelClassSpec<Ui_enum_form_table_type>)
}

export type Ui_enum_use_output = typeof ui_enum_use_output
export class ui_enum_use_output extends sys_enum {
    declare static readonly auto$: ui_enum_use_output
    declare static readonly disable$: ui_enum_use_output
    declare static readonly enable$: ui_enum_use_output
    declare static readonly values$: Record<DollarKey, ui_enum_use_output>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "UseOutput"} as const satisfies SpecStatic<Ui_enum_use_output>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, disable$: {id$: 1, description$: "Disable"}, enable$: {id$: 2, description$: "Enable"}} as const satisfies SpecValues<Ui_enum_use_output>),
    } as const satisfies MdModelClassSpec<Ui_enum_use_output>)
}

export type Ui_enum_initial_row_activation = typeof ui_enum_initial_row_activation
export class ui_enum_initial_row_activation extends sys_enum {
    declare static readonly auto$: ui_enum_initial_row_activation
    declare static readonly activate$: ui_enum_initial_row_activation
    declare static readonly dont_activate$: ui_enum_initial_row_activation
    declare static readonly values$: Record<DollarKey, ui_enum_initial_row_activation>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "InitialRowActivation"} as const satisfies SpecStatic<Ui_enum_initial_row_activation>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, activate$: {id$: 1, description$: "Activate"}, dont_activate$: {id$: 2, description$: "Do not activate"}} as const satisfies SpecValues<Ui_enum_initial_row_activation>),
    } as const satisfies MdModelClassSpec<Ui_enum_initial_row_activation>)
}

export type Ui_enum_initial_tree_view = typeof ui_enum_initial_tree_view
export class ui_enum_initial_tree_view extends sys_enum {
    declare static readonly no_expand$: ui_enum_initial_tree_view
    declare static readonly expand_top_level$: ui_enum_initial_tree_view
    declare static readonly expand_all_levels$: ui_enum_initial_tree_view
    declare static readonly values$: Record<DollarKey, ui_enum_initial_tree_view>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "InitialTreeView"} as const satisfies SpecStatic<Ui_enum_initial_tree_view>),
        values$: () => ({no_expand$: {id$: 0, description$: "No expand"}, expand_top_level$: {id$: 1, description$: "Expand top level"}, expand_all_levels$: {id$: 2, description$: "Expand all levels"}} as const satisfies SpecValues<Ui_enum_initial_tree_view>),
    } as const satisfies MdModelClassSpec<Ui_enum_initial_tree_view>)
}

export type Ui_enum_initial_list_view = typeof ui_enum_initial_list_view
export class ui_enum_initial_list_view extends sys_enum {
    declare static readonly auto$: ui_enum_initial_list_view
    declare static readonly end$: ui_enum_initial_list_view
    declare static readonly beginning$: ui_enum_initial_list_view
    declare static readonly values$: Record<DollarKey, ui_enum_initial_list_view>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "InitialListView"} as const satisfies SpecStatic<Ui_enum_initial_list_view>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, end$: {id$: 1, description$: "End"}, beginning$: {id$: 2, description$: "Beginning"}} as const satisfies SpecValues<Ui_enum_initial_list_view>),
    } as const satisfies MdModelClassSpec<Ui_enum_initial_list_view>)
}

export type Ui_enum_table_representation = typeof ui_enum_table_representation
export class ui_enum_table_representation extends sys_enum {
    declare static readonly tree$: ui_enum_table_representation
    declare static readonly hierarchical_list$: ui_enum_table_representation
    declare static readonly list$: ui_enum_table_representation
    declare static readonly values$: Record<DollarKey, ui_enum_table_representation>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "TableRepresentation"} as const satisfies SpecStatic<Ui_enum_table_representation>),
        values$: () => ({tree$: {id$: 0, description$: "Tree"}, hierarchical_list$: {id$: 1, description$: "Hierarchical list"}, list$: {id$: 2, description$: "List"}} as const satisfies SpecValues<Ui_enum_table_representation>),
    } as const satisfies MdModelClassSpec<Ui_enum_table_representation>)
}

export type Ui_enum_cell_hyperlinks_representation = typeof ui_enum_cell_hyperlinks_representation
export class ui_enum_cell_hyperlinks_representation extends sys_enum {
    declare static readonly auto$: ui_enum_cell_hyperlinks_representation
    declare static readonly for_all$: ui_enum_cell_hyperlinks_representation
    declare static readonly auto_for_single$: ui_enum_cell_hyperlinks_representation
    declare static readonly dont_show$: ui_enum_cell_hyperlinks_representation
    declare static readonly values$: Record<DollarKey, ui_enum_cell_hyperlinks_representation>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "CellHyperlinksRepresentation"} as const satisfies SpecStatic<Ui_enum_cell_hyperlinks_representation>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, for_all$: {id$: 1, description$: "For all"}, auto_for_single$: {id$: 2, description$: "Auto for single"}, dont_show$: {id$: 3, description$: "Do not show"}} as const satisfies SpecValues<Ui_enum_cell_hyperlinks_representation>),
    } as const satisfies MdModelClassSpec<Ui_enum_cell_hyperlinks_representation>)
}

export type Ui_enum_card_behavior_on_vertical_compression = typeof ui_enum_card_behavior_on_vertical_compression
export class ui_enum_card_behavior_on_vertical_compression extends sys_enum {
    declare static readonly auto$: ui_enum_card_behavior_on_vertical_compression
    declare static readonly move_items_to_swipeable_pages$: ui_enum_card_behavior_on_vertical_compression
    declare static readonly hide_items$: ui_enum_card_behavior_on_vertical_compression
    declare static readonly values$: Record<DollarKey, ui_enum_card_behavior_on_vertical_compression>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "CardBehaviorOnVerticalCompression"} as const satisfies SpecStatic<Ui_enum_card_behavior_on_vertical_compression>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, move_items_to_swipeable_pages$: {id$: 1, description$: "Move items to swipeable pages"}, hide_items$: {id$: 2, description$: "Hide items"}} as const satisfies SpecValues<Ui_enum_card_behavior_on_vertical_compression>),
    } as const satisfies MdModelClassSpec<Ui_enum_card_behavior_on_vertical_compression>)
}

export type Ui_enum_table_behavior_on_horizontal_compression = typeof ui_enum_table_behavior_on_horizontal_compression
export class ui_enum_table_behavior_on_horizontal_compression extends sys_enum {
    declare static readonly auto$: ui_enum_table_behavior_on_horizontal_compression
    declare static readonly move_items_by_importance$: ui_enum_table_behavior_on_horizontal_compression
    declare static readonly hide_items_by_importance$: ui_enum_table_behavior_on_horizontal_compression
    declare static readonly values$: Record<DollarKey, ui_enum_table_behavior_on_horizontal_compression>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "TableBehaviorOnHorizontalCompression"} as const satisfies SpecStatic<Ui_enum_table_behavior_on_horizontal_compression>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, move_items_by_importance$: {id$: 1, description$: "Move items by importance"}, hide_items_by_importance$: {id$: 2, description$: "Hide items by importance"}} as const satisfies SpecValues<Ui_enum_table_behavior_on_horizontal_compression>),
    } as const satisfies MdModelClassSpec<Ui_enum_table_behavior_on_horizontal_compression>)
}

export type Ui_enum_hierarchy_panel_location = typeof ui_enum_hierarchy_panel_location
export class ui_enum_hierarchy_panel_location extends sys_enum {
    declare static readonly auto$: ui_enum_hierarchy_panel_location
    declare static readonly none$: ui_enum_hierarchy_panel_location
    declare static readonly values$: Record<DollarKey, ui_enum_hierarchy_panel_location>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "HierarchyPanelLocation"} as const satisfies SpecStatic<Ui_enum_hierarchy_panel_location>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, none$: {id$: 1, description$: "None"}} as const satisfies SpecValues<Ui_enum_hierarchy_panel_location>),
    } as const satisfies MdModelClassSpec<Ui_enum_hierarchy_panel_location>)
}

export type Ui_enum_view_status_location = typeof ui_enum_view_status_location
export class ui_enum_view_status_location extends sys_enum {
    declare static readonly auto$: ui_enum_view_status_location
    declare static readonly top$: ui_enum_view_status_location
    declare static readonly none$: ui_enum_view_status_location
    declare static readonly bottom$: ui_enum_view_status_location
    declare static readonly values$: Record<DollarKey, ui_enum_view_status_location>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "ViewStatusLocation"} as const satisfies SpecStatic<Ui_enum_view_status_location>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, top$: {id$: 1, description$: "Top"}, none$: {id$: 2, description$: "None"}, bottom$: {id$: 3, description$: "Bottom"}} as const satisfies SpecValues<Ui_enum_view_status_location>),
    } as const satisfies MdModelClassSpec<Ui_enum_view_status_location>)
}

export type Ui_enum_search_string_location = typeof ui_enum_search_string_location
export class ui_enum_search_string_location extends sys_enum {
    declare static readonly auto$: ui_enum_search_string_location
    declare static readonly top$: ui_enum_search_string_location
    declare static readonly form_caption$: ui_enum_search_string_location
    declare static readonly command_bar$: ui_enum_search_string_location
    declare static readonly bottom$: ui_enum_search_string_location
    declare static readonly pull_from_top$: ui_enum_search_string_location
    declare static readonly values$: Record<DollarKey, ui_enum_search_string_location>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "SearchStringLocation"} as const satisfies SpecStatic<Ui_enum_search_string_location>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, top$: {id$: 1, description$: "Top"}, form_caption$: {id$: 2, description$: "Form caption"}, command_bar$: {id$: 3, description$: "Command bar"}, bottom$: {id$: 4, description$: "Bottom"}, pull_from_top$: {id$: 5, description$: "Pull from top"}} as const satisfies SpecValues<Ui_enum_search_string_location>),
    } as const satisfies MdModelClassSpec<Ui_enum_search_string_location>)
}

export type Ui_enum_search_control_location = typeof ui_enum_search_control_location
export class ui_enum_search_control_location extends sys_enum {
    declare static readonly auto$: ui_enum_search_control_location
    declare static readonly command_bar$: ui_enum_search_control_location
    declare static readonly none$: ui_enum_search_control_location
    declare static readonly values$: Record<DollarKey, ui_enum_search_control_location>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "SearchControlLocation"} as const satisfies SpecStatic<Ui_enum_search_control_location>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, command_bar$: {id$: 1, description$: "Command bar"}, none$: {id$: 2, description$: "None"}} as const satisfies SpecValues<Ui_enum_search_control_location>),
    } as const satisfies MdModelClassSpec<Ui_enum_search_control_location>)
}

export type Ui_enum_table_row_input_mode = typeof ui_enum_table_row_input_mode
export class ui_enum_table_row_input_mode extends sys_enum {
    declare static readonly end_of_window$: ui_enum_table_row_input_mode
    declare static readonly end_of_list$: ui_enum_table_row_input_mode
    declare static readonly before_current_row$: ui_enum_table_row_input_mode
    declare static readonly after_current_row$: ui_enum_table_row_input_mode
    declare static readonly values$: Record<DollarKey, ui_enum_table_row_input_mode>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "TableRowInputMode"} as const satisfies SpecStatic<Ui_enum_table_row_input_mode>),
        values$: () => ({end_of_window$: {id$: 0, description$: "End of window"}, end_of_list$: {id$: 1, description$: "End of list"}, before_current_row$: {id$: 2, description$: "Before current row"}, after_current_row$: {id$: 3, description$: "After current row"}} as const satisfies SpecValues<Ui_enum_table_row_input_mode>),
    } as const satisfies MdModelClassSpec<Ui_enum_table_row_input_mode>)
}

export type Ui_enum_table_selection_mode = typeof ui_enum_table_selection_mode
export class ui_enum_table_selection_mode extends sys_enum {
    declare static readonly multi_row$: ui_enum_table_selection_mode
    declare static readonly single_row$: ui_enum_table_selection_mode
    declare static readonly values$: Record<DollarKey, ui_enum_table_selection_mode>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "TableSelectionMode"} as const satisfies SpecStatic<Ui_enum_table_selection_mode>),
        values$: () => ({multi_row$: {id$: 2, description$: "Multi row"}, single_row$: {id$: 1, description$: "Single row"}} as const satisfies SpecValues<Ui_enum_table_selection_mode>),
    } as const satisfies MdModelClassSpec<Ui_enum_table_selection_mode>)
}

export type Ui_enum_table_row_selection_mode = typeof ui_enum_table_row_selection_mode
export class ui_enum_table_row_selection_mode extends sys_enum {
    declare static readonly auto$: ui_enum_table_row_selection_mode
    declare static readonly row$: ui_enum_table_row_selection_mode
    declare static readonly cell$: ui_enum_table_row_selection_mode
    declare static readonly values$: Record<DollarKey, ui_enum_table_row_selection_mode>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "TableRowSelectionMode"} as const satisfies SpecStatic<Ui_enum_table_row_selection_mode>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, row$: {id$: 1, description$: "Row"}, cell$: {id$: 2, description$: "Cell"}} as const satisfies SpecValues<Ui_enum_table_row_selection_mode>),
    } as const satisfies MdModelClassSpec<Ui_enum_table_row_selection_mode>)
}

export type Ui_enum_file_drag_mode = typeof ui_enum_file_drag_mode
export class ui_enum_file_drag_mode extends sys_enum {
    declare static readonly as_file_ref$: ui_enum_file_drag_mode
    declare static readonly as_file$: ui_enum_file_drag_mode
    declare static readonly values$: Record<DollarKey, ui_enum_file_drag_mode>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FileDragMode"} as const satisfies SpecStatic<Ui_enum_file_drag_mode>),
        values$: () => ({as_file_ref$: {id$: 0, description$: "As file ref"}, as_file$: {id$: 1, description$: "As file"}} as const satisfies SpecValues<Ui_enum_file_drag_mode>),
    } as const satisfies MdModelClassSpec<Ui_enum_file_drag_mode>)
}

export type Ui_enum_row_actions_show_type = typeof ui_enum_row_actions_show_type
export class ui_enum_row_actions_show_type extends sys_enum {
    declare static readonly auto$: ui_enum_row_actions_show_type
    declare static readonly dont_show$: ui_enum_row_actions_show_type
    declare static readonly show_on_hover$: ui_enum_row_actions_show_type
    declare static readonly values$: Record<DollarKey, ui_enum_row_actions_show_type>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "RowActionsShowType"} as const satisfies SpecStatic<Ui_enum_row_actions_show_type>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, dont_show$: {id$: 1, description$: "Do not show"}, show_on_hover$: {id$: 2, description$: "Show on hover"}} as const satisfies SpecValues<Ui_enum_row_actions_show_type>),
    } as const satisfies MdModelClassSpec<Ui_enum_row_actions_show_type>)
}

export class ui_enum_search_on_input extends sys_enum {
    declare static readonly auto$: ui_enum_search_on_input
    declare static readonly use$: ui_enum_search_on_input
    declare static readonly dont_use$: ui_enum_search_on_input
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1412, description$: "Search on input"} as const satisfies SpecStatic<typeof ui_enum_search_on_input>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, use$: {id$: 1, description$: "Use"}, dont_use$: {id$: 2, description$: "Do not use"}} as const satisfies SpecValues<typeof ui_enum_search_on_input>),
    } as const satisfies MdModelClassSpec<typeof ui_enum_search_on_input>)
}

export type Ui_enum_form_item_addition_type = typeof ui_enum_form_item_addition_type
export class ui_enum_form_item_addition_type extends sys_enum {
    declare static readonly view_status_representation$: ui_enum_form_item_addition_type
    declare static readonly search_string_representation$: ui_enum_form_item_addition_type
    declare static readonly search_control$: ui_enum_form_item_addition_type
    declare static readonly values$: Record<DollarKey, ui_enum_form_item_addition_type>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FormItemAdditionType"} as const satisfies SpecStatic<Ui_enum_form_item_addition_type>),
        values$: () => ({view_status_representation$: {id$: 0, description$: "View status representation"}, search_string_representation$: {id$: 1, description$: "Search string representation"}, search_control$: {id$: 2, description$: "Search control"}} as const satisfies SpecValues<Ui_enum_form_item_addition_type>),
    } as const satisfies MdModelClassSpec<Ui_enum_form_item_addition_type>)
}

export type Ui_enum_form_window_open_lock_mode = typeof ui_enum_form_window_open_lock_mode
export class ui_enum_form_window_open_lock_mode extends sys_enum {
    declare static readonly auto$: ui_enum_form_window_open_lock_mode
    declare static readonly independent$: ui_enum_form_window_open_lock_mode
    declare static readonly lock_owner$: ui_enum_form_window_open_lock_mode
    declare static readonly lock_whole_interface$: ui_enum_form_window_open_lock_mode
    declare static readonly values$: Record<DollarKey, ui_enum_form_window_open_lock_mode>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FormWindowOpenLockMode"} as const satisfies SpecStatic<Ui_enum_form_window_open_lock_mode>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, independent$: {id$: 1, description$: "Independent"}, lock_owner$: {id$: 2, description$: "Lock owner"}, lock_whole_interface$: {id$: 3, description$: "Lock whole interface"}} as const satisfies SpecValues<Ui_enum_form_window_open_lock_mode>),
    } as const satisfies MdModelClassSpec<Ui_enum_form_window_open_lock_mode>)
}

export type Ui_enum_form_view_mode = typeof ui_enum_form_view_mode
export class ui_enum_form_view_mode extends sys_enum {
    declare static readonly auto$: ui_enum_form_view_mode
    declare static readonly floating$: ui_enum_form_view_mode
    declare static readonly workspace$: ui_enum_form_view_mode
    declare static readonly values$: Record<DollarKey, ui_enum_form_view_mode>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FormViewMode"} as const satisfies SpecStatic<Ui_enum_form_view_mode>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, floating$: {id$: 1, description$: "Floating"}, workspace$: {id$: 2, description$: "Workspace"}} as const satisfies SpecValues<Ui_enum_form_view_mode>),
    } as const satisfies MdModelClassSpec<Ui_enum_form_view_mode>)
}

export type Ui_enum_dialog_return_code = typeof ui_enum_dialog_return_code
export class ui_enum_dialog_return_code extends sys_enum {
    declare static readonly ok$: ui_enum_dialog_return_code
    declare static readonly cancel$: ui_enum_dialog_return_code
    declare static readonly yes$: ui_enum_dialog_return_code
    declare static readonly no$: ui_enum_dialog_return_code
    declare static readonly retry$: ui_enum_dialog_return_code
    declare static readonly timeout$: ui_enum_dialog_return_code
    declare static readonly values$: Record<DollarKey, ui_enum_dialog_return_code>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Dialog Return Code"} as const satisfies SpecStatic<Ui_enum_dialog_return_code>),
        values$: () => ({
            ok$: {id$: 0, description$: "OK"},
            cancel$: {id$: 1, description$: "Cancel"},
            yes$: {id$: 2, description$: "Yes"},
            no$: {id$: 3, description$: "No"},
            retry$: {id$: 4, description$: "Retry"},
            timeout$: {id$: 5, description$: "Timeout"},
        } as const satisfies SpecValues<Ui_enum_dialog_return_code>),
    } as const satisfies MdModelClassSpec<Ui_enum_dialog_return_code>)
}

export type Ui_enum_question_dialog_mode = typeof ui_enum_question_dialog_mode
export class ui_enum_question_dialog_mode extends sys_enum {
    declare static readonly ok$: ui_enum_question_dialog_mode
    declare static readonly ok_cancel$: ui_enum_question_dialog_mode
    declare static readonly yes_no$: ui_enum_question_dialog_mode
    declare static readonly yes_no_cancel$: ui_enum_question_dialog_mode
    declare static readonly retry_cancel$: ui_enum_question_dialog_mode
    declare static readonly values$: Record<DollarKey, ui_enum_question_dialog_mode>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Question Dialog Mode"} as const satisfies SpecStatic<Ui_enum_question_dialog_mode>),
        values$: () => ({
            ok$: {id$: 0, description$: "OK"},
            ok_cancel$: {id$: 1, description$: "OK / Cancel"},
            yes_no$: {id$: 2, description$: "Yes / No"},
            yes_no_cancel$: {id$: 3, description$: "Yes / No / Cancel"},
            retry_cancel$: {id$: 4, description$: "Retry / Cancel"},
        } as const satisfies SpecValues<Ui_enum_question_dialog_mode>),
    } as const satisfies MdModelClassSpec<Ui_enum_question_dialog_mode>)
}
