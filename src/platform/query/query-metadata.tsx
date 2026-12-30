import type {MdModelClassSpec, RU, SpecFields, SpecStaticValues, SpecValues, U} from "src/platform/types/types"
import {type Attr_field, attr_field, attr_memory, attr_ref, attr_ref_union, attr_scalar, attr_scalar_list, attr_scalar_ref_union, attr_scalar_ref_union_list, attr_table, attr_tree, attr_type, md_enum, md_memory_object, md_object, type Md_root, md_root, md_style, md_template, registerType, sys_accounting_boundary, sys_accounting_position, sys_any_scalar_ref_union, type Sys_any_scalar_ref_union, sys_characteristic_definition_ref, sys_bool, sys_bool_null, type Sys_bool_null, sys_integer, sys_register_boundary, sys_register_document_position, sys_string, sys_timestamp} from "src/platform/metadata/metadata"
import type {attr_list_wrapper, attr_table_wrapper, attr_tree_wrapper} from "src/platform/metadata/tree-wrappers"
import type {Ref} from "src/platform/runtime/impl-ref"

export type Q_settings_item_view_mode = typeof q_settings_item_view_mode
export class q_settings_item_view_mode extends md_enum {
    static readonly folder_$ = "sys/skd"
    declare static readonly auto$: q_settings_item_view_mode
    declare static readonly quick_access$: q_settings_item_view_mode
    declare static readonly inaccessible$: q_settings_item_view_mode
    declare static readonly normal$: q_settings_item_view_mode

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1182, description$: "Settings Item View Mode"} as const satisfies SpecStaticValues<Q_settings_item_view_mode>),
        values$: () => ({auto$: {ref$: 1, description$: "Auto"}, quick_access$: {ref$: 2, description$: "Quick access"}, inaccessible$: {ref$: 3, description$: "Inaccessible"}, normal$: {ref$: 4, description$: "Normal"}} as const satisfies SpecValues<Q_settings_item_view_mode>),
    } as const satisfies MdModelClassSpec<Q_settings_item_view_mode>)
}

export type Q_settings_item_state = typeof q_settings_item_state
export class q_settings_item_state extends md_enum {
    static readonly folder_$ = "sys/skd"
    declare static readonly enabled$: q_settings_item_state
    declare static readonly disabled$: q_settings_item_state
    declare static readonly deleted_by_user$: q_settings_item_state

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1183, description$: "Settings Item State"} as const satisfies SpecStaticValues<Q_settings_item_state>),
        values$: () => ({enabled$: {ref$: 1, description$: "Enabled"}, disabled$: {ref$: 2, description$: "Disabled"}, deleted_by_user$: {ref$: 3, description$: "Deleted by user"}} as const satisfies SpecValues<Q_settings_item_state>),
    } as const satisfies MdModelClassSpec<Q_settings_item_state>)
}

export type Q_field_placement = typeof q_field_placement
export class q_field_placement extends md_enum {
    static readonly folder_$ = "sys/skd"
    declare static readonly auto$: q_field_placement
    declare static readonly vertically$: q_field_placement
    declare static readonly together$: q_field_placement
    declare static readonly horizontally$: q_field_placement
    declare static readonly special_column$: q_field_placement

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1184, description$: "Field Placement"} as const satisfies SpecStaticValues<Q_field_placement>),
        values$: () => ({auto$: {ref$: 1, description$: "Auto"}, vertically$: {ref$: 2, description$: "Vertically"}, together$: {ref$: 3, description$: "Together"}, horizontally$: {ref$: 4, description$: "Horizontally"}, special_column$: {ref$: 5, description$: "Special column"}} as const satisfies SpecValues<Q_field_placement>),
    } as const satisfies MdModelClassSpec<Q_field_placement>)
}

export type Q_filter_application_type = typeof q_filter_application_type
export class q_filter_application_type extends md_enum {
    static readonly folder_$ = "sys/skd"
    declare static readonly hierarchy$: q_filter_application_type
    declare static readonly hierarchy_only$: q_filter_application_type
    declare static readonly items$: q_filter_application_type

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1185, description$: "Filter Application Type"} as const satisfies SpecStaticValues<Q_filter_application_type>),
        values$: () => ({hierarchy$: {ref$: 1, description$: "Hierarchy"}, hierarchy_only$: {ref$: 2, description$: "Hierarchy only"}, items$: {ref$: 3, description$: "Items"}} as const satisfies SpecValues<Q_filter_application_type>),
    } as const satisfies MdModelClassSpec<Q_filter_application_type>)
}

export type Q_comparison = typeof q_comparison
export class q_comparison extends md_enum {
    static readonly folder_$ = "sys/skd"
    declare static readonly greater$: q_comparison
    declare static readonly greater_or_equal$: q_comparison
    declare static readonly in_hierarchy$: q_comparison
    declare static readonly in_list$: q_comparison
    declare static readonly in_list_by_hierarchy$: q_comparison
    declare static readonly filled$: q_comparison
    declare static readonly less$: q_comparison
    declare static readonly less_or_equal$: q_comparison
    declare static readonly begins_with$: q_comparison
    declare static readonly not_in_hierarchy$: q_comparison
    declare static readonly not_in_list$: q_comparison
    declare static readonly not_in_list_by_hierarchy$: q_comparison
    declare static readonly not_filled$: q_comparison
    declare static readonly not_begins_with$: q_comparison
    declare static readonly not_like$: q_comparison
    declare static readonly not_equal$: q_comparison
    declare static readonly not_contains$: q_comparison
    declare static readonly like$: q_comparison
    declare static readonly equal$: q_comparison
    declare static readonly contains$: q_comparison

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1186, description$: "Comparison Type"} as const satisfies SpecStaticValues<Q_comparison>),
        values$: () => ({greater$: {ref$: 1, description$: "Greater"}, greater_or_equal$: {ref$: 2, description$: "Greater or equal"}, in_hierarchy$: {ref$: 3, description$: "In hierarchy"}, in_list$: {ref$: 4, description$: "In list"}, in_list_by_hierarchy$: {ref$: 5, description$: "In list by hierarchy"}, filled$: {ref$: 6, description$: "Filled"}, less$: {ref$: 7, description$: "Less"}, less_or_equal$: {ref$: 8, description$: "Less or equal"}, begins_with$: {ref$: 9, description$: "Begins with"}, not_in_hierarchy$: {ref$: 10, description$: "Not in hierarchy"}, not_in_list$: {ref$: 11, description$: "Not in list"}, not_in_list_by_hierarchy$: {ref$: 12, description$: "Not in list by hierarchy"}, not_filled$: {ref$: 13, description$: "Not filled"}, not_begins_with$: {ref$: 14, description$: "Not begins with"}, not_like$: {ref$: 15, description$: "Not like"}, not_equal$: {ref$: 16, description$: "Not equal"}, not_contains$: {ref$: 17, description$: "Not contains"}, like$: {ref$: 18, description$: "Like"}, equal$: {ref$: 19, description$: "Equal"}, contains$: {ref$: 20, description$: "Contains"}} as const satisfies SpecValues<Q_comparison>),
    } as const satisfies MdModelClassSpec<Q_comparison>)
}

export type Q_filter_items_group_type = typeof q_filter_items_group_type
export class q_filter_items_group_type extends md_enum {
    static readonly folder_$ = "sys/skd"
    declare static readonly and_group$: q_filter_items_group_type
    declare static readonly or_group$: q_filter_items_group_type
    declare static readonly not_group$: q_filter_items_group_type

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1187, description$: "Filter Items Group Type"} as const satisfies SpecStaticValues<Q_filter_items_group_type>),
        values$: () => ({and_group$: {ref$: 1, description$: "And group"}, or_group$: {ref$: 2, description$: "Or group"}, not_group$: {ref$: 3, description$: "Not group"}} as const satisfies SpecValues<Q_filter_items_group_type>),
    } as const satisfies MdModelClassSpec<Q_filter_items_group_type>)
}

export type Q_sort_direction = typeof q_sort_direction
export class q_sort_direction extends md_enum {
    static readonly folder_$ = "sys/skd"
    declare static readonly asc$: q_sort_direction
    declare static readonly desc$: q_sort_direction

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1188, description$: "Sort Direction"} as const satisfies SpecStaticValues<Q_sort_direction>),
        values$: () => ({asc$: {ref$: 1, description$: "Asc"}, desc$: {ref$: 2, description$: "Desc"}} as const satisfies SpecValues<Q_sort_direction>),
    } as const satisfies MdModelClassSpec<Q_sort_direction>)
}

export type Q_conditional_appearance_use = typeof q_conditional_appearance_use
export class q_conditional_appearance_use extends md_enum {
    static readonly folder_$ = "sys/skd"
    declare static readonly use$: q_conditional_appearance_use
    declare static readonly dont_use$: q_conditional_appearance_use

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1189, description$: "Conditional Appearance Use"} as const satisfies SpecStaticValues<Q_conditional_appearance_use>),
        values$: () => ({use$: {ref$: 1, description$: "Use"}, dont_use$: {ref$: 2, description$: "Do not use"}} as const satisfies SpecValues<Q_conditional_appearance_use>),
    } as const satisfies MdModelClassSpec<Q_conditional_appearance_use>)
}

export type Q_parameter_use = typeof q_parameter_use
export class q_parameter_use extends md_enum {
    static readonly folder_$ = "sys/skd"
    declare static readonly auto$: q_parameter_use
    declare static readonly always$: q_parameter_use

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1190, description$: "Parameter Use"} as const satisfies SpecStaticValues<Q_parameter_use>),
        values$: () => ({auto$: {ref$: 1, description$: "Auto"}, always$: {ref$: 2, description$: "Always"}} as const satisfies SpecValues<Q_parameter_use>),
    } as const satisfies MdModelClassSpec<Q_parameter_use>)
}

export type Q_register_turnover_periodicity = typeof q_register_turnover_periodicity
export class q_register_turnover_periodicity extends md_enum {
    static readonly folder_$ = "sys/skd"
    declare static readonly none$: q_register_turnover_periodicity
    declare static readonly day$: q_register_turnover_periodicity
    declare static readonly month$: q_register_turnover_periodicity
    declare static readonly second$: q_register_turnover_periodicity
    declare static readonly minute$: q_register_turnover_periodicity
    declare static readonly hour$: q_register_turnover_periodicity
    declare static readonly week$: q_register_turnover_periodicity
    declare static readonly ten_days$: q_register_turnover_periodicity
    declare static readonly quarter$: q_register_turnover_periodicity
    declare static readonly half_year$: q_register_turnover_periodicity
    declare static readonly year$: q_register_turnover_periodicity
    declare static readonly recorder$: q_register_turnover_periodicity
    declare static readonly auto$: q_register_turnover_periodicity

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1336, description$: "Register Turnover Periodicity"} as const satisfies SpecStaticValues<Q_register_turnover_periodicity>),
        values$: () => ({none$: {ref$: 0, description$: "None"}, day$: {ref$: 1, description$: "Day"},
            month$: {ref$: 2, description$: "Month"},
            second$: {ref$: 3, description$: "Second"},
            minute$: {ref$: 4, description$: "Minute"},
            hour$: {ref$: 5, description$: "Hour"},
            week$: {ref$: 6, description$: "Week"},
            ten_days$: {ref$: 7, description$: "Ten days"},
            quarter$: {ref$: 8, description$: "Quarter"},
            half_year$: {ref$: 9, description$: "Half year"},
            year$: {ref$: 10, description$: "Year"},
            recorder$: {ref$: 11, description$: "Recorder"},
            auto$: {ref$: 12, description$: "Auto"}} as const satisfies SpecValues<Q_register_turnover_periodicity>),
    } as const satisfies MdModelClassSpec<Q_register_turnover_periodicity>)
}

export type Q_period_addition_type = typeof q_period_addition_type
export class q_period_addition_type extends md_enum {
    static readonly folder_$ = "sys/skd/settings/grouping"
    declare static readonly none$: q_period_addition_type
    declare static readonly day$: q_period_addition_type
    declare static readonly day_since_begin_of_period$: q_period_addition_type
    declare static readonly half_year$: q_period_addition_type
    declare static readonly half_year_since_begin_of_period$: q_period_addition_type
    declare static readonly half_year_since_begin_of_period_445$: q_period_addition_type
    declare static readonly hour$: q_period_addition_type
    declare static readonly hour_since_begin_of_period$: q_period_addition_type
    declare static readonly minute$: q_period_addition_type
    declare static readonly minute_since_begin_of_period$: q_period_addition_type
    declare static readonly month$: q_period_addition_type
    declare static readonly month_since_begin_of_period$: q_period_addition_type
    declare static readonly month_since_begin_of_period_445$: q_period_addition_type
    declare static readonly quarter$: q_period_addition_type
    declare static readonly quarter_since_begin_of_period$: q_period_addition_type
    declare static readonly quarter_since_begin_of_period_445$: q_period_addition_type
    declare static readonly second$: q_period_addition_type
    declare static readonly ten_days$: q_period_addition_type
    declare static readonly week$: q_period_addition_type
    declare static readonly week_since_begin_of_period$: q_period_addition_type
    declare static readonly year$: q_period_addition_type
    declare static readonly year_since_begin_of_period$: q_period_addition_type
    declare static readonly year_since_begin_of_period_445$: q_period_addition_type

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1328, description$: "Period Addition Type"} as const satisfies SpecStaticValues<Q_period_addition_type>),
        values$: () => ({none$: {ref$: 0, description$: "None"}, day$: {ref$: 1, description$: "Day"}, day_since_begin_of_period$: {ref$: 2, description$: "Day since begin of period"}, half_year$: {ref$: 3, description$: "Half year"}, half_year_since_begin_of_period$: {ref$: 4, description$: "Half year since begin of period"}, half_year_since_begin_of_period_445$: {ref$: 5, description$: "Half year since begin of period 4-4-5"}, hour$: {ref$: 6, description$: "Hour"}, hour_since_begin_of_period$: {ref$: 7, description$: "Hour since begin of period"}, minute$: {ref$: 8, description$: "Minute"}, minute_since_begin_of_period$: {ref$: 9, description$: "Minute since begin of period"}, month$: {ref$: 10, description$: "Month"}, month_since_begin_of_period$: {ref$: 11, description$: "Month since begin of period"}, month_since_begin_of_period_445$: {ref$: 12, description$: "Month since begin of period 4-4-5"}, quarter$: {ref$: 13, description$: "Quarter"}, quarter_since_begin_of_period$: {ref$: 14, description$: "Quarter since begin of period"}, quarter_since_begin_of_period_445$: {ref$: 15, description$: "Quarter since begin of period 4-4-5"}, second$: {ref$: 16, description$: "Second"}, ten_days$: {ref$: 17, description$: "Ten days"}, week$: {ref$: 18, description$: "Week"}, week_since_begin_of_period$: {ref$: 19, description$: "Week since begin of period"}, year$: {ref$: 20, description$: "Year"}, year_since_begin_of_period$: {ref$: 21, description$: "Year since begin of period"}, year_since_begin_of_period_445$: {ref$: 22, description$: "Year since begin of period 4-4-5"}} as const satisfies SpecValues<Q_period_addition_type>),
    } as const satisfies MdModelClassSpec<Q_period_addition_type>)
}

export type Q_group_type = typeof q_group_type
export class q_group_type extends md_enum {
    static readonly folder_$ = "sys/skd/settings/grouping"
    declare static readonly items$: q_group_type
    declare static readonly hierarchy$: q_group_type
    declare static readonly hierarchy_only$: q_group_type

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1329, description$: "Group Type"} as const satisfies SpecStaticValues<Q_group_type>),
        values$: () => ({items$: {ref$: 0, description$: "Items"}, hierarchy$: {ref$: 1, description$: "Hierarchy"}, hierarchy_only$: {ref$: 2, description$: "Hierarchy only"}} as const satisfies SpecValues<Q_group_type>),
    } as const satisfies MdModelClassSpec<Q_group_type>)
}

export type Q_accounting_balance_type = typeof q_accounting_balance_type
export class q_accounting_balance_type extends md_enum {
    static readonly folder_$ = "sys/skd/schema/enums"
    declare static readonly none$: q_accounting_balance_type
    declare static readonly credit$: q_accounting_balance_type
    declare static readonly debit$: q_accounting_balance_type

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1324, description$: "Accounting Balance Type"} as const satisfies SpecStaticValues<Q_accounting_balance_type>),
        values$: () => ({none$: {ref$: 0, description$: "None"}, credit$: {ref$: 1, description$: "Credit"}, debit$: {ref$: 2, description$: "Debit"}} as const satisfies SpecValues<Q_accounting_balance_type>),
    } as const satisfies MdModelClassSpec<Q_accounting_balance_type>)
}

export type Q_balance_type = typeof q_balance_type
export class q_balance_type extends md_enum {
    static readonly folder_$ = "sys/skd/schema/enums"
    declare static readonly none$: q_balance_type
    declare static readonly opening_balance$: q_balance_type
    declare static readonly closing_balance$: q_balance_type

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1325, description$: "Balance Type"} as const satisfies SpecStaticValues<Q_balance_type>),
        values$: () => ({none$: {ref$: 0, description$: "None"}, opening_balance$: {ref$: 1, description$: "Opening Balance"}, closing_balance$: {ref$: 2, description$: "Closing Balance"}} as const satisfies SpecValues<Q_balance_type>),
    } as const satisfies MdModelClassSpec<Q_balance_type>)
}

export type Q_period_type = typeof q_period_type
export class q_period_type extends md_enum {
    static readonly folder_$ = "sys/skd/schema/enums"
    declare static readonly additional$: q_period_type
    declare static readonly main$: q_period_type

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1326, description$: "Period Type"} as const satisfies SpecStaticValues<Q_period_type>),
        values$: () => ({additional$: {ref$: 1, description$: "Additional"}, main$: {ref$: 2, description$: "Main"}} as const satisfies SpecValues<Q_period_type>),
    } as const satisfies MdModelClassSpec<Q_period_type>)
}

export type Q_area_template_type = typeof q_area_template_type
export class q_area_template_type extends md_enum {
    static readonly folder_$ = "sys/skd/schema/enums"
    declare static readonly footer$: q_area_template_type
    declare static readonly header$: q_area_template_type
    declare static readonly hierarchical_footer$: q_area_template_type
    declare static readonly hierarchical_header$: q_area_template_type
    declare static readonly overall_footer$: q_area_template_type
    declare static readonly overall_header$: q_area_template_type

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1327, description$: "Area Template Type"} as const satisfies SpecStaticValues<Q_area_template_type>),
        values$: () => ({footer$: {ref$: 1, description$: "Footer"}, header$: {ref$: 2, description$: "Header"}, hierarchical_footer$: {ref$: 3, description$: "Hierarchical Footer"}, hierarchical_header$: {ref$: 4, description$: "Hierarchical Header"}, overall_footer$: {ref$: 5, description$: "Overall Footer"}, overall_header$: {ref$: 6, description$: "Overall Header"}} as const satisfies SpecValues<Q_area_template_type>),
    } as const satisfies MdModelClassSpec<Q_area_template_type>)
}

export type Q_selected_fields = typeof q_selected_fields
export class q_selected_fields extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/selection"
    declare user_setting_id$: string
    declare user_setting_presentation$: string
    declare view_mode$: Ref<q_settings_item_view_mode>
    declare items$: attr_tree_wrapper<q_selected_fields$items>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1138, description$: "Selected Fields"} as const satisfies SpecStaticValues<Q_selected_fields>),
        instanceFields$: () => ({user_setting_id$: {role: attr_scalar, type: sys_string, code$: 1}, user_setting_presentation$: {role: attr_scalar, type: sys_string, code$: 2}, view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 3}, items$: {role: attr_tree, type: q_selected_fields$items, code$: 5}} as const satisfies SpecFields<Q_selected_fields>),
    } as const satisfies MdModelClassSpec<Q_selected_fields>)
}

export type Q_selected_fields$items = typeof q_selected_fields$items
export class q_selected_fields$items extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/selection"
    declare selected_field$: q_selected_field
    declare selected_field_group$: q_selected_field_group
    declare auto_selected_field$: q_auto_selected_field

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1088, single_field$: true} as const satisfies SpecStaticValues<Q_selected_fields$items>),
        instanceFields$: () => ({selected_field$: {role: attr_memory, type: q_selected_field, code$: 1, single_field_prevent_children$: true}, selected_field_group$: {role: attr_memory, type: q_selected_field_group, code$: 2}, auto_selected_field$: {role: attr_memory, type: q_auto_selected_field, code$: 3, single_field_prevent_children$: true}} as const satisfies SpecFields<Q_selected_fields$items>),
    } as const satisfies MdModelClassSpec<Q_selected_fields$items>)
}

export type Q_additional_properties = typeof q_additional_properties
export class q_additional_properties extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/additional_properties"
    declare items$: attr_table_wrapper<q_additional_properties$items>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1139, description$: __IS_DEV__ ? "Additional Properties" : ""} as const satisfies SpecStaticValues<Q_additional_properties>),
        instanceFields$: () => ({items$: {role: attr_table, type: q_additional_properties$items, code$: 1}} as const satisfies SpecFields<Q_additional_properties>),
    } as const satisfies MdModelClassSpec<Q_additional_properties>)
}

export type Q_additional_properties$items = typeof q_additional_properties$items
export class q_additional_properties$items extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/additional_properties"
    declare name$: string
    declare value$: U<Sys_any_scalar_ref_union>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1056} as const satisfies SpecStaticValues<Q_additional_properties$items>),
        instanceFields$: () => ({name$: {role: attr_scalar, type: sys_string, code$: 1}, value$: {role: attr_scalar_ref_union, type: sys_any_scalar_ref_union, code$: 2}} as const satisfies SpecFields<Q_additional_properties$items>),
    } as const satisfies MdModelClassSpec<Q_additional_properties$items>)
}

export type Q_conditional_appearance = typeof q_conditional_appearance
export class q_conditional_appearance extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/appearance"
    declare user_setting_id$: string
    declare user_setting_presentation$: string
    declare view_mode$: Ref<q_settings_item_view_mode>
    declare items$: attr_table_wrapper<q_conditional_appearance$items>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1140, description$: "Conditional Appearance"} as const satisfies SpecStaticValues<Q_conditional_appearance>),
        instanceFields$: () => ({user_setting_id$: {role: attr_scalar, type: sys_string, code$: 1}, user_setting_presentation$: {role: attr_scalar, type: sys_string, code$: 2}, view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 3}, items$: {role: attr_table, type: q_conditional_appearance$items, code$: 6}} as const satisfies SpecFields<Q_conditional_appearance>),
    } as const satisfies MdModelClassSpec<Q_conditional_appearance>)
}

export type Q_conditional_appearance$items = typeof q_conditional_appearance$items
export class q_conditional_appearance$items extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/appearance"
    declare item$: q_conditional_appearance_item

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1058} as const satisfies SpecStaticValues<Q_conditional_appearance$items>),
        instanceFields$: () => ({item$: {role: attr_memory, type: q_conditional_appearance_item, code$: 1}} as const satisfies SpecFields<Q_conditional_appearance$items>),
    } as const satisfies MdModelClassSpec<Q_conditional_appearance$items>)
}

export type Q_data_parameter_values = typeof q_data_parameter_values
export class q_data_parameter_values extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/parameters"
    declare items$: attr_tree_wrapper<q_parameter_value>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1141, description$: __IS_DEV__ ? "Data Parameter Values" : ""} as const satisfies SpecStaticValues<Q_data_parameter_values>),
        instanceFields$: () => ({items$: {role: attr_tree, type: q_parameter_value, code$: 3}} as const satisfies SpecFields<Q_data_parameter_values>),
    } as const satisfies MdModelClassSpec<Q_data_parameter_values>)
}

export type Q_filter = typeof q_filter
export class q_filter extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/filter"
    declare user_setting_id$: string
    declare user_setting_presentation$: string
    declare view_mode$: Ref<q_settings_item_view_mode>
    declare items$: attr_tree_wrapper<q_filter$items>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1142, description$: "Filter"} as const satisfies SpecStaticValues<Q_filter>),
        instanceFields$: () => ({user_setting_id$: {role: attr_scalar, type: sys_string, code$: 1}, user_setting_presentation$: {role: attr_scalar, type: sys_string, code$: 2}, view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 3}, items$: {role: attr_tree, type: q_filter$items, code$: 5}} as const satisfies SpecFields<Q_filter>),
    } as const satisfies MdModelClassSpec<Q_filter>)
}

export type Q_filter$items = typeof q_filter$items
export class q_filter$items extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/filter"
    declare filter_item$: q_filter_item
    declare filter_item_group$: q_filter_item_group

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1092, single_field$: true} as const satisfies SpecStaticValues<Q_filter$items>),
        instanceFields$: () => ({filter_item$: {role: attr_memory, type: q_filter_item, code$: 1, single_field_prevent_children$: true}, filter_item_group$: {role: attr_memory, type: q_filter_item_group, code$: 2}} as const satisfies SpecFields<Q_filter$items>),
    } as const satisfies MdModelClassSpec<Q_filter$items>)
}

export type Q_order = typeof q_order
export class q_order extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/order"
    declare user_setting_id$: string
    declare user_setting_presentation$: string
    declare view_mode$: Ref<q_settings_item_view_mode>
    declare items$: attr_table_wrapper<q_order$items>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1143, description$: "Order"} as const satisfies SpecStaticValues<Q_order>),
        instanceFields$: () => ({user_setting_id$: {role: attr_scalar, type: sys_string, code$: 1}, user_setting_presentation$: {role: attr_scalar, type: sys_string, code$: 2}, view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 3}, items$: {role: attr_table, type: q_order$items, code$: 5}} as const satisfies SpecFields<Q_order>),
    } as const satisfies MdModelClassSpec<Q_order>)
}

export type Q_order$items = typeof q_order$items
export class q_order$items extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/order"
    declare order_item$: q_order_item
    declare auto_order_item$: q_auto_order_item

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1063, single_field$: true} as const satisfies SpecStaticValues<Q_order$items>),
        instanceFields$: () => ({order_item$: {role: attr_memory, type: q_order_item, code$: 1}, auto_order_item$: {role: attr_memory, type: q_auto_order_item, code$: 2}} as const satisfies SpecFields<Q_order$items>),
    } as const satisfies MdModelClassSpec<Q_order$items>)
}

export type Q_output_parameter_values = typeof q_output_parameter_values
export class q_output_parameter_values extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/parameters"
    declare items$: attr_tree_wrapper<q_parameter_value>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1144, description$: __IS_DEV__ ? "Output Parameter Values" : ""} as const satisfies SpecStaticValues<Q_output_parameter_values>),
        instanceFields$: () => ({items$: {role: attr_tree, type: q_parameter_value, code$: 2}} as const satisfies SpecFields<Q_output_parameter_values>),
    } as const satisfies MdModelClassSpec<Q_output_parameter_values>)
}

export type Q_setting_structure_item_collection = typeof q_setting_structure_item_collection
export class q_setting_structure_item_collection extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/structure"
    declare user_setting_id$: string
    declare user_setting_presentation$: string
    declare view_mode$: Ref<q_settings_item_view_mode>
    declare items$: attr_tree_wrapper<q_setting_structure_item_collection$items>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1145, description$: __IS_DEV__ ? "Setting Structure Item Collection" : ""} as const satisfies SpecStaticValues<Q_setting_structure_item_collection>),
        instanceFields$: () => ({user_setting_id$: {role: attr_scalar, type: sys_string, code$: 1}, user_setting_presentation$: {role: attr_scalar, type: sys_string, code$: 2}, view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 3}, items$: {role: attr_tree, type: q_setting_structure_item_collection$items, code$: 4}} as const satisfies SpecFields<Q_setting_structure_item_collection>),
    } as const satisfies MdModelClassSpec<Q_setting_structure_item_collection>)
}

export type Q_setting_structure_item_collection$items = typeof q_setting_structure_item_collection$items
export class q_setting_structure_item_collection$items extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/structure"
    declare group$: q_group
    declare table$: q_table
    declare nested_object_settings$: q_nested_object_settings
    declare chart$: q_chart

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1117, single_field$: true} as const satisfies SpecStaticValues<Q_setting_structure_item_collection$items>),
        instanceFields$: () => ({group$: {role: attr_memory, type: q_group, code$: 1}, table$: {role: attr_memory, type: q_table, code$: 2, single_field_prevent_children$: true}, nested_object_settings$: {role: attr_memory, type: q_nested_object_settings, code$: 3, single_field_prevent_children$: true}, chart$: {role: attr_memory, type: q_chart, code$: 4, single_field_prevent_children$: true}} as const satisfies SpecFields<Q_setting_structure_item_collection$items>),
    } as const satisfies MdModelClassSpec<Q_setting_structure_item_collection$items>)
}

export type Q_structure_collection_settings = typeof q_structure_collection_settings
export class q_structure_collection_settings extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/structure"
    declare user_setting_id$: string
    declare user_setting_presentation$: string
    declare view_mode$: Ref<q_settings_item_view_mode>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1191, description$: __IS_DEV__ ? "Structure Collection Settings" : ""} as const satisfies SpecStaticValues<Q_structure_collection_settings>),
        instanceFields$: () => ({user_setting_id$: {role: attr_scalar, type: sys_string, code$: 1}, user_setting_presentation$: {role: attr_scalar, type: sys_string, code$: 2}, view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 3}} as const satisfies SpecFields<Q_structure_collection_settings>),
    } as const satisfies MdModelClassSpec<Q_structure_collection_settings>)
}

export type Q_user_fields = typeof q_user_fields
export class q_user_fields extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/user_fields"
    declare items$: attr_table_wrapper<q_user_fields$items>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1146, description$: __IS_DEV__ ? "User Fields" : ""} as const satisfies SpecStaticValues<Q_user_fields>),
        instanceFields$: () => ({items$: {role: attr_table, type: q_user_fields$items, code$: 3}} as const satisfies SpecFields<Q_user_fields>),
    } as const satisfies MdModelClassSpec<Q_user_fields>)
}

export type Q_user_fields$items = typeof q_user_fields$items
export class q_user_fields$items extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/user_fields"
    declare expression$: q_user_field_expression
    declare case_field$: q_user_field_case

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1068, single_field$: true} as const satisfies SpecStaticValues<Q_user_fields$items>),
        instanceFields$: () => ({expression$: {role: attr_memory, type: q_user_field_expression, code$: 1}, case_field$: {role: attr_memory, type: q_user_field_case, code$: 2}} as const satisfies SpecFields<Q_user_fields$items>),
    } as const satisfies MdModelClassSpec<Q_user_fields$items>)
}

export type Q_schema_data_set_field = typeof q_schema_data_set_field
export class q_schema_data_set_field extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/data_set_fields"
    declare field$: string
    declare title$: string
    declare data_path$: string
    declare value_type$: Md_root | null
    declare source_type$: Md_root | null
    declare source_field$: string
    /** Stable positive identity for persisted settings; result ordinal remains a request-layout concern. */
    declare logical_id$: number
    declare value_role$: Attr_field | null
    declare presentation_expression$: string
    declare order_expressions$: attr_table_wrapper<q_schema_order_expression>
    declare hierarchy_check_data_set$: string
    declare use_restriction$: q_schema_field_use_restriction
    declare attribute_use_restriction$: q_schema_field_use_restriction
    declare appearance$: q_appearance
    declare hierarchy_check_data_set_parameter$: string
    declare edit_parameters$: q_schema_edit_parameters
    declare role$: q_schema_data_set_field_role

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1147, description$: __IS_DEV__ ? "Schema Data Set Field" : ""} as const satisfies SpecStaticValues<Q_schema_data_set_field>),
        instanceFields$: () => ({field$: {role: attr_scalar, type: sys_string, code$: 1}, title$: {role: attr_scalar, type: sys_string, code$: 2}, data_path$: {role: attr_scalar, type: sys_string, code$: 3}, value_type$: {role: attr_type, type: md_root, code$: 4}, presentation_expression$: {role: attr_scalar, type: sys_string, code$: 5}, order_expressions$: {role: attr_table, type: q_schema_order_expression, code$: 6}, hierarchy_check_data_set$: {role: attr_scalar, type: sys_string, code$: 7}, use_restriction$: {role: attr_memory, type: q_schema_field_use_restriction, code$: 8}, attribute_use_restriction$: {role: attr_memory, type: q_schema_field_use_restriction, code$: 9}, appearance$: {role: attr_memory, type: q_appearance, code$: 10}, hierarchy_check_data_set_parameter$: {role: attr_scalar, type: sys_string, code$: 11}, edit_parameters$: {role: attr_memory, type: q_schema_edit_parameters, code$: 12}, role$: {role: attr_memory, type: q_schema_data_set_field_role, code$: 13}, source_type$: {role: attr_type, type: md_root, code$: 14}, source_field$: {role: attr_scalar, type: sys_string, code$: 15}, value_role$: {role: attr_type, type: attr_field, code$: 16}, logical_id$: {role: attr_scalar, type: sys_integer, code$: 17}} as const satisfies SpecFields<Q_schema_data_set_field>),
    } as const satisfies MdModelClassSpec<Q_schema_data_set_field>)
}

export type Q_schema_data_sets$items = typeof q_schema_data_sets$items
export class q_schema_data_sets$items extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/data_sets"
    declare query$: q_schema_data_set_query
    declare object$: q_schema_data_set_object
    declare union$: q_schema_data_set_union

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1300, description$: __IS_DEV__ ? "Schema Data Sets Item" : "", single_field$: true} as const satisfies SpecStaticValues<Q_schema_data_sets$items>),
        instanceFields$: () => ({query$: {role: attr_memory, type: q_schema_data_set_query, code$: 1, single_field_prevent_children$: true}, object$: {role: attr_memory, type: q_schema_data_set_object, code$: 2, single_field_prevent_children$: true}, union$: {role: attr_memory, type: q_schema_data_set_union, code$: 3}} as const satisfies SpecFields<Q_schema_data_sets$items>),
    } as const satisfies MdModelClassSpec<Q_schema_data_sets$items>)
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

export type Q_details_action = typeof q_details_action
export class q_details_action extends md_enum {
    static readonly folder_$ = "sys/skd/enums"
    declare static readonly none$: q_details_action
    declare static readonly drill_down$: q_details_action
    declare static readonly open_value$: q_details_action
    declare static readonly filter$: q_details_action
    declare static readonly order$: q_details_action
    declare static readonly group$: q_details_action
    declare static readonly apply_appearance$: q_details_action
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1340, description$: "Details Action"} as const satisfies SpecStaticValues<Q_details_action>),
        values$: () => ({none$: {ref$: 0, description$: "None"}, drill_down$: {ref$: 1, description$: "Drill down"}, open_value$: {ref$: 2, description$: "Open value"}, filter$: {ref$: 4, description$: "Filter"}, order$: {ref$: 5, description$: "Order"}, group$: {ref$: 6, description$: "Group"}, apply_appearance$: {ref$: 7, description$: "Apply appearance"}} as const satisfies SpecValues<Q_details_action>),
    } as const satisfies MdModelClassSpec<Q_details_action>)
}

export type Q_detail_mode = typeof q_detail_mode
export class q_detail_mode extends md_enum {
    static readonly folder_$ = "sys/skd/enums"
    declare static readonly records$: q_detail_mode
    declare static readonly aggregated$: q_detail_mode
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1344, description$: "Detail Mode"} as const satisfies SpecStaticValues<Q_detail_mode>),
        values$: () => ({records$: {ref$: 1, description$: "Detailed records"}, aggregated$: {ref$: 2, description$: "Aggregated rows"}} as const satisfies SpecValues<Q_detail_mode>),
    } as const satisfies MdModelClassSpec<Q_detail_mode>)
}

export type Sys_standard_period_variant = typeof sys_standard_period_variant
export class sys_standard_period_variant extends md_enum {
    static readonly folder_$ = "sys/skd/enums"
    declare static readonly custom$: sys_standard_period_variant
    declare static readonly today$: sys_standard_period_variant
    declare static readonly yesterday$: sys_standard_period_variant
    declare static readonly this_week$: sys_standard_period_variant
    declare static readonly last_week$: sys_standard_period_variant
    declare static readonly this_month$: sys_standard_period_variant
    declare static readonly last_month$: sys_standard_period_variant
    declare static readonly this_quarter$: sys_standard_period_variant
    declare static readonly last_quarter$: sys_standard_period_variant
    declare static readonly this_year$: sys_standard_period_variant
    declare static readonly last_year$: sys_standard_period_variant
    declare static readonly from_beginning_of_month$: sys_standard_period_variant
    declare static readonly from_beginning_of_quarter$: sys_standard_period_variant
    declare static readonly from_beginning_of_year$: sys_standard_period_variant

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1347, description$: "Standard Period Variant"} as const satisfies SpecStaticValues<Sys_standard_period_variant>),
        values$: () => ({
            custom$: {ref$: 0, description$: "Custom period"},
            today$: {ref$: 1, description$: "Today"},
            yesterday$: {ref$: 2, description$: "Yesterday"},
            this_week$: {ref$: 3, description$: "This week"},
            last_week$: {ref$: 4, description$: "Last week"},
            this_month$: {ref$: 5, description$: "This month"},
            last_month$: {ref$: 6, description$: "Last month"},
            this_quarter$: {ref$: 7, description$: "This quarter"},
            last_quarter$: {ref$: 8, description$: "Last quarter"},
            this_year$: {ref$: 9, description$: "This year"},
            last_year$: {ref$: 10, description$: "Last year"},
            from_beginning_of_month$: {ref$: 11, description$: "From beginning of month"},
            from_beginning_of_quarter$: {ref$: 12, description$: "From beginning of quarter"},
            from_beginning_of_year$: {ref$: 13, description$: "From beginning of year"},
        } as const satisfies SpecValues<Sys_standard_period_variant>),
    } as const satisfies MdModelClassSpec<Sys_standard_period_variant>)
}

export type Sys_standard_period = typeof sys_standard_period
export class sys_standard_period extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/parameters"
    declare variant$: Ref<sys_standard_period_variant>
    declare start_date$: Date
    declare end_date$: Date

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1348, description$: "Standard Period"} as const satisfies SpecStaticValues<Sys_standard_period>),
        instanceFields$: () => ({
            variant$: {role: attr_ref, type: sys_standard_period_variant, code$: 1},
            start_date$: {role: attr_scalar, type: sys_timestamp, code$: 2},
            end_date$: {role: attr_scalar, type: sys_timestamp, code$: 3},
        } as const satisfies SpecFields<Sys_standard_period>),
    } as const satisfies MdModelClassSpec<Sys_standard_period>)
}

export type Q_schema_calculated_field = typeof q_schema_calculated_field
export class q_schema_calculated_field extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/fields"
    declare data_path$: string
    declare expression$: string
    declare title$: string
    declare value_type$: Md_root | null
    declare use_restriction$: q_schema_field_use_restriction
    declare appearance$: q_appearance

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1349, description$: __IS_DEV__ ? "Schema Calculated Field" : ""} as const satisfies SpecStaticValues<Q_schema_calculated_field>),
        instanceFields$: () => ({
            data_path$: {role: attr_scalar, type: sys_string, code$: 1},
            expression$: {role: attr_scalar, type: sys_string, code$: 2},
            title$: {role: attr_scalar, type: sys_string, code$: 3},
            value_type$: {role: attr_type, type: md_root, code$: 4},
            use_restriction$: {role: attr_memory, type: q_schema_field_use_restriction, code$: 5},
            appearance$: {role: attr_memory, type: q_appearance, code$: 6},
        } as const satisfies SpecFields<Q_schema_calculated_field>),
    } as const satisfies MdModelClassSpec<Q_schema_calculated_field>)
}

export type Q_schema_template_parameter = typeof q_schema_template_parameter
export class q_schema_template_parameter extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/templates"
    declare name$: string
    declare expression$: string
    declare is_details$: boolean
    declare details_field$: string
    declare action$: Ref<q_details_action>
    declare target_report$: typeof md_object
    declare target_variant$: string
    declare required$: boolean
    declare expected_type$: Md_root

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1341, description$: __IS_DEV__ ? "Schema Template Parameter" : ""} as const satisfies SpecStaticValues<Q_schema_template_parameter>),
        instanceFields$: () => ({name$: {role: attr_scalar, type: sys_string, code$: 1}, expression$: {role: attr_scalar, type: sys_string, code$: 2}, is_details$: {role: attr_scalar, type: sys_bool, code$: 3}, details_field$: {role: attr_scalar, type: sys_string, code$: 4}, action$: {role: attr_ref, type: q_details_action, code$: 5}, target_report$: {role: attr_type, type: md_object, code$: 6}, target_variant$: {role: attr_scalar, type: sys_string, code$: 7}, required$: {role: attr_scalar, type: sys_bool, code$: 8}, expected_type$: {role: attr_type, type: md_root, code$: 9}} as const satisfies SpecFields<Q_schema_template_parameter>),
    } as const satisfies MdModelClassSpec<Q_schema_template_parameter>)
}

// Retired system type codes -1342 and -1343 (removed drillDownTargets from platform per SKB-01).

export type Q_schema_data_set_query = typeof q_schema_data_set_query
export class q_schema_data_set_query extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/data_sets"
    declare auto_fill_available_fields$: boolean
    declare query$: string
    declare name$: string
    declare use_query_group_if_possible$: boolean
    declare data_source$: string
    declare fields$: attr_tree_wrapper<q_schema_data_set_fields$items>
    declare record_key_fields$: attr_list_wrapper<typeof sys_string>
    declare query_language$: Ref<q_dynamic_query_language>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1301, description$: __IS_DEV__ ? "Schema Query Data Set" : ""} as const satisfies SpecStaticValues<Q_schema_data_set_query>),
        instanceFields$: () => ({auto_fill_available_fields$: {role: attr_scalar, type: sys_bool, code$: 1}, query$: {role: attr_scalar, type: sys_string, code$: 2}, name$: {role: attr_scalar, type: sys_string, code$: 3}, use_query_group_if_possible$: {role: attr_scalar, type: sys_bool, code$: 4}, data_source$: {role: attr_scalar, type: sys_string, code$: 5}, fields$: {role: attr_tree, type: q_schema_data_set_fields$items, code$: 6}, record_key_fields$: {role: attr_scalar_list, type: sys_string, code$: 7}, query_language$: {role: attr_ref, type: q_dynamic_query_language, code$: 8}} as const satisfies SpecFields<Q_schema_data_set_query>),
    } as const satisfies MdModelClassSpec<Q_schema_data_set_query>)
}

export type Q_schema_data_set_object = typeof q_schema_data_set_object
export class q_schema_data_set_object extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/data_sets"
    declare name$: string
    declare object_name$: string
    declare data_source$: string
    declare fields$: attr_tree_wrapper<q_schema_data_set_fields$items>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1302, description$: __IS_DEV__ ? "Schema Object Data Set" : ""} as const satisfies SpecStaticValues<Q_schema_data_set_object>),
        instanceFields$: () => ({name$: {role: attr_scalar, type: sys_string, code$: 1}, object_name$: {role: attr_scalar, type: sys_string, code$: 2}, data_source$: {role: attr_scalar, type: sys_string, code$: 3}, fields$: {role: attr_tree, type: q_schema_data_set_fields$items, code$: 4}} as const satisfies SpecFields<Q_schema_data_set_object>),
    } as const satisfies MdModelClassSpec<Q_schema_data_set_object>)
}

export type Q_schema_data_set_union = typeof q_schema_data_set_union
export class q_schema_data_set_union extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/data_sets"
    declare name$: string
    declare fields$: attr_tree_wrapper<q_schema_data_set_fields$items>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1303, description$: __IS_DEV__ ? "Schema Union Data Set" : ""} as const satisfies SpecStaticValues<Q_schema_data_set_union>),
        instanceFields$: () => ({name$: {role: attr_scalar, type: sys_string, code$: 1}, fields$: {role: attr_tree, type: q_schema_data_set_fields$items, code$: 2}} as const satisfies SpecFields<Q_schema_data_set_union>),
    } as const satisfies MdModelClassSpec<Q_schema_data_set_union>)
}

export type Q_schema_data_set_fields$items = typeof q_schema_data_set_fields$items
export class q_schema_data_set_fields$items extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/data_set_fields"
    declare field$: q_schema_data_set_field
    declare folder$: q_schema_data_set_field_folder
    declare nested_data_set$: q_schema_nested_data_set

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1304, description$: __IS_DEV__ ? "Schema Data Set Fields Item" : "", single_field$: true} as const satisfies SpecStaticValues<Q_schema_data_set_fields$items>),
        instanceFields$: () => ({field$: {role: attr_memory, type: q_schema_data_set_field, code$: 1, single_field_prevent_children$: true}, folder$: {role: attr_memory, type: q_schema_data_set_field_folder, code$: 2}, nested_data_set$: {role: attr_memory, type: q_schema_nested_data_set, code$: 3, single_field_prevent_children$: true}} as const satisfies SpecFields<Q_schema_data_set_fields$items>),
    } as const satisfies MdModelClassSpec<Q_schema_data_set_fields$items>)
}

export type Q_schema_data_set_field_folder = typeof q_schema_data_set_field_folder
export class q_schema_data_set_field_folder extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/data_set_fields"
    declare title$: string
    declare use_restriction$: q_schema_field_use_restriction
    declare data_path$: string

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1305, description$: __IS_DEV__ ? "Schema Data Set Field Folder" : ""} as const satisfies SpecStaticValues<Q_schema_data_set_field_folder>),
        instanceFields$: () => ({title$: {role: attr_scalar, type: sys_string, code$: 1}, use_restriction$: {role: attr_memory, type: q_schema_field_use_restriction, code$: 2}, data_path$: {role: attr_scalar, type: sys_string, code$: 3}} as const satisfies SpecFields<Q_schema_data_set_field_folder>),
    } as const satisfies MdModelClassSpec<Q_schema_data_set_field_folder>)
}

export type Q_schema_nested_data_set = typeof q_schema_nested_data_set
export class q_schema_nested_data_set extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/data_set_fields"
    declare title$: string
    declare field$: string
    declare data_path$: string

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1306, description$: __IS_DEV__ ? "Schema Nested Data Set" : ""} as const satisfies SpecStaticValues<Q_schema_nested_data_set>),
        instanceFields$: () => ({title$: {role: attr_scalar, type: sys_string, code$: 1}, field$: {role: attr_scalar, type: sys_string, code$: 2}, data_path$: {role: attr_scalar, type: sys_string, code$: 3}} as const satisfies SpecFields<Q_schema_nested_data_set>),
    } as const satisfies MdModelClassSpec<Q_schema_nested_data_set>)
}

export type Q_schema_data_set_link = typeof q_schema_data_set_link
export class q_schema_data_set_link extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/data_set_links"
    declare source_expression$: string
    declare destination_expression$: string
    declare source_data_set$: string
    declare destination_data_set$: string
    declare start_expression$: string
    declare required$: boolean
    declare parameter$: string
    declare parameter_list_allowed$: boolean
    declare link_condition_expression$: string

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1307, description$: __IS_DEV__ ? "Schema Data Set Link" : ""} as const satisfies SpecStaticValues<Q_schema_data_set_link>),
        instanceFields$: () => ({source_expression$: {role: attr_scalar, type: sys_string, code$: 1}, destination_expression$: {role: attr_scalar, type: sys_string, code$: 2}, source_data_set$: {role: attr_scalar, type: sys_string, code$: 3}, destination_data_set$: {role: attr_scalar, type: sys_string, code$: 4}, start_expression$: {role: attr_scalar, type: sys_string, code$: 5}, required$: {role: attr_scalar, type: sys_bool, code$: 6}, parameter$: {role: attr_scalar, type: sys_string, code$: 7}, parameter_list_allowed$: {role: attr_scalar, type: sys_bool, code$: 8}, link_condition_expression$: {role: attr_scalar, type: sys_string, code$: 9}} as const satisfies SpecFields<Q_schema_data_set_link>),
    } as const satisfies MdModelClassSpec<Q_schema_data_set_link>)
}

export type Q_schema_data_source = typeof q_schema_data_source
export class q_schema_data_source extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/data_sources"
    declare name$: string
    declare connection_string$: string
    declare data_source_type$: string

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1308, description$: __IS_DEV__ ? "Schema Data Source" : ""} as const satisfies SpecStaticValues<Q_schema_data_source>),
        instanceFields$: () => ({name$: {role: attr_scalar, type: sys_string, code$: 1}, connection_string$: {role: attr_scalar, type: sys_string, code$: 2}, data_source_type$: {role: attr_scalar, type: sys_string, code$: 3}} as const satisfies SpecFields<Q_schema_data_source>),
    } as const satisfies MdModelClassSpec<Q_schema_data_source>)
}

export type Q_schema_order_expression = typeof q_schema_order_expression
export class q_schema_order_expression extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/fields"
    declare auto_order$: boolean
    declare expression$: string
    declare order_type$: Ref<q_sort_direction>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1309, description$: __IS_DEV__ ? "Schema Order Expression" : ""} as const satisfies SpecStaticValues<Q_schema_order_expression>),
        instanceFields$: () => ({auto_order$: {role: attr_scalar, type: sys_bool, code$: 1}, expression$: {role: attr_scalar, type: sys_string, code$: 2}, order_type$: {role: attr_ref, type: q_sort_direction, code$: 3}} as const satisfies SpecFields<Q_schema_order_expression>),
    } as const satisfies MdModelClassSpec<Q_schema_order_expression>)
}

export type Q_schema_field_use_restriction = typeof q_schema_field_use_restriction
export class q_schema_field_use_restriction extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/fields"
    declare group$: U<Sys_bool_null>
    declare field$: U<Sys_bool_null>
    declare order$: U<Sys_bool_null>
    declare condition$: U<Sys_bool_null>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1310, description$: __IS_DEV__ ? "Schema Field Use Restriction" : ""} as const satisfies SpecStaticValues<Q_schema_field_use_restriction>),
        instanceFields$: () => ({group$: {role: attr_scalar_ref_union, type: sys_bool_null, code$: 1}, field$: {role: attr_scalar_ref_union, type: sys_bool_null, code$: 2}, order$: {role: attr_scalar_ref_union, type: sys_bool_null, code$: 3}, condition$: {role: attr_scalar_ref_union, type: sys_bool_null, code$: 4}} as const satisfies SpecFields<Q_schema_field_use_restriction>),
    } as const satisfies MdModelClassSpec<Q_schema_field_use_restriction>)
}

export type Q_schema_parameter_value = typeof q_schema_parameter_value
export class q_schema_parameter_value extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/parameters"
    declare parameter$: q_parameter
    declare value$: U<Sys_any_scalar_ref_union>
    declare boundary_value$: sys_register_boundary | null
    declare position_value$: sys_register_document_position | null
    declare accounting_boundary_value$: sys_accounting_boundary | null
    declare accounting_position_value$: sys_accounting_position | null
    declare use$: boolean

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1311, description$: __IS_DEV__ ? "Schema Parameter Value" : ""} as const satisfies SpecStaticValues<Q_schema_parameter_value>),
        instanceFields$: () => ({parameter$: {role: attr_memory, type: q_parameter, code$: 1}, value$: {role: attr_scalar_ref_union, type: sys_any_scalar_ref_union, code$: 2}, use$: {role: attr_scalar, type: sys_bool, code$: 3}, boundary_value$: {role: attr_memory, type: sys_register_boundary, code$: 4}, position_value$: {role: attr_memory, type: sys_register_document_position, code$: 5}, accounting_boundary_value$: {role: attr_memory, type: sys_accounting_boundary, code$: 6}, accounting_position_value$: {role: attr_memory, type: sys_accounting_position, code$: 7}} as const satisfies SpecFields<Q_schema_parameter_value>),
    } as const satisfies MdModelClassSpec<Q_schema_parameter_value>)
}

export type Q_schema_edit_parameters = typeof q_schema_edit_parameters
export class q_schema_edit_parameters extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/parameters"
    declare elements$: attr_tree_wrapper<q_schema_parameter_value>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1312, description$: __IS_DEV__ ? "Schema Edit Parameters" : ""} as const satisfies SpecStaticValues<Q_schema_edit_parameters>),
        instanceFields$: () => ({elements$: {role: attr_tree, type: q_schema_parameter_value, code$: 3}} as const satisfies SpecFields<Q_schema_edit_parameters>),
    } as const satisfies MdModelClassSpec<Q_schema_edit_parameters>)
}

export type Q_schema_data_set_field_role = typeof q_schema_data_set_field_role
export class q_schema_data_set_field_role extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/fields"
    declare account_type_expression$: string
    declare balance_group$: string
    declare ignore_null_values$: boolean
    declare dimension$: boolean
    declare period_number$: number
    declare required$: boolean
    declare balance$: boolean
    declare account_field$: string
    declare dimension_attribute$: boolean
    declare parent_dimension$: string
    declare account$: boolean
    declare accounting_balance_type$: Ref<q_accounting_balance_type>
    declare balance_type$: Ref<q_balance_type>
    declare period_type$: Ref<q_period_type>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1313, description$: __IS_DEV__ ? "Schema Data Set Field Role" : ""} as const satisfies SpecStaticValues<Q_schema_data_set_field_role>),
        instanceFields$: () => ({account_type_expression$: {role: attr_scalar, type: sys_string, code$: 1}, balance_group$: {role: attr_scalar, type: sys_string, code$: 2}, ignore_null_values$: {role: attr_scalar, type: sys_bool, code$: 3}, dimension$: {role: attr_scalar, type: sys_bool, code$: 4}, period_number$: {role: attr_scalar, type: sys_integer, code$: 5}, required$: {role: attr_scalar, type: sys_bool, code$: 6}, balance$: {role: attr_scalar, type: sys_bool, code$: 7}, account_field$: {role: attr_scalar, type: sys_string, code$: 8}, dimension_attribute$: {role: attr_scalar, type: sys_bool, code$: 9}, parent_dimension$: {role: attr_scalar, type: sys_string, code$: 10}, account$: {role: attr_scalar, type: sys_bool, code$: 11}, accounting_balance_type$: {role: attr_ref, type: q_accounting_balance_type, code$: 12}, balance_type$: {role: attr_ref, type: q_balance_type, code$: 13}, period_type$: {role: attr_ref, type: q_period_type, code$: 14}} as const satisfies SpecFields<Q_schema_data_set_field_role>),
    } as const satisfies MdModelClassSpec<Q_schema_data_set_field_role>)
}

export type Q_schema_parameter = typeof q_schema_parameter
export class q_schema_parameter extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/parameters"
    declare include_in_available_fields$: boolean
    declare expression$: string
    declare value_list_allowed$: boolean
    declare title$: string
    declare deny_incomplete_values$: boolean
    declare value$: U<Sys_any_scalar_ref_union>
    declare boundary_value$: sys_register_boundary | null
    declare position_value$: sys_register_document_position | null
    declare accounting_boundary_value$: sys_accounting_boundary | null
    declare accounting_position_value$: sys_accounting_position | null
    declare standard_period_value$: sys_standard_period | null
    declare name$: string
    declare use$: Ref<q_parameter_use>
    declare use_restriction$: boolean
    declare functional_options_parameter$: string
    declare edit_parameters$: q_schema_edit_parameters
    declare value_type$: Md_root | null

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1315, description$: __IS_DEV__ ? "Schema Parameter" : ""} as const satisfies SpecStaticValues<Q_schema_parameter>),
        instanceFields$: () => ({include_in_available_fields$: {role: attr_scalar, type: sys_bool, code$: 1}, expression$: {role: attr_scalar, type: sys_string, code$: 2}, value_list_allowed$: {role: attr_scalar, type: sys_bool, code$: 3}, title$: {role: attr_scalar, type: sys_string, code$: 4}, deny_incomplete_values$: {role: attr_scalar, type: sys_bool, code$: 5}, value$: {role: attr_scalar_ref_union, type: sys_any_scalar_ref_union, code$: 6}, name$: {role: attr_scalar, type: sys_string, code$: 7}, use$: {role: attr_ref, type: q_parameter_use, code$: 8}, use_restriction$: {role: attr_scalar, type: sys_bool, code$: 9}, functional_options_parameter$: {role: attr_scalar, type: sys_string, code$: 10}, edit_parameters$: {role: attr_memory, type: q_schema_edit_parameters, code$: 11}, value_type$: {role: attr_type, type: md_root, code$: 12}, boundary_value$: {role: attr_memory, type: sys_register_boundary, code$: 13}, position_value$: {role: attr_memory, type: sys_register_document_position, code$: 14}, accounting_boundary_value$: {role: attr_memory, type: sys_accounting_boundary, code$: 15}, accounting_position_value$: {role: attr_memory, type: sys_accounting_position, code$: 16}, standard_period_value$: {role: attr_memory, type: sys_standard_period, code$: 17}} as const satisfies SpecFields<Q_schema_parameter>),
    } as const satisfies MdModelClassSpec<Q_schema_parameter>)
}

export type Q_schema_field_template = typeof q_schema_field_template
export class q_schema_field_template extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/templates"
    declare template$: string
    declare field$: string

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1316, description$: __IS_DEV__ ? "Schema Field Template" : ""} as const satisfies SpecStaticValues<Q_schema_field_template>),
        instanceFields$: () => ({template$: {role: attr_scalar, type: sys_string, code$: 1}, field$: {role: attr_scalar, type: sys_string, code$: 2}} as const satisfies SpecFields<Q_schema_field_template>),
    } as const satisfies MdModelClassSpec<Q_schema_field_template>)
}

export type Q_schema_group_template = typeof q_schema_group_template
export class q_schema_group_template extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/templates"
    declare group_name$: string
    declare template$: string
    declare group_fields$: attr_list_wrapper<typeof sys_string>
    declare template_type$: Ref<q_area_template_type>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1317, description$: __IS_DEV__ ? "Schema Group Template" : ""} as const satisfies SpecStaticValues<Q_schema_group_template>),
        instanceFields$: () => ({group_name$: {role: attr_scalar, type: sys_string, code$: 1}, template$: {role: attr_scalar, type: sys_string, code$: 2}, group_fields$: {role: attr_scalar_list, type: sys_string, code$: 3}, template_type$: {role: attr_ref, type: q_area_template_type, code$: 4}} as const satisfies SpecFields<Q_schema_group_template>),
    } as const satisfies MdModelClassSpec<Q_schema_group_template>)
}

export type Q_schema_nested_schema = typeof q_schema_nested_schema
export class q_schema_nested_schema extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/nested_schemas"
    declare title$: string
    declare name$: string
    declare settings$: attr_tree_wrapper<q_settings>
    declare schema$: string

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1318, description$: __IS_DEV__ ? "Nested Data Composition Schema" : ""} as const satisfies SpecStaticValues<Q_schema_nested_schema>),
        instanceFields$: () => ({title$: {role: attr_scalar, type: sys_string, code$: 1}, name$: {role: attr_scalar, type: sys_string, code$: 2}, settings$: {role: attr_tree, type: q_settings, code$: 3}, schema$: {role: attr_scalar, type: sys_string, code$: 4}} as const satisfies SpecFields<Q_schema_nested_schema>),
    } as const satisfies MdModelClassSpec<Q_schema_nested_schema>)
}

export type Q_schema_settings_variant = typeof q_schema_settings_variant
export class q_schema_settings_variant extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/settings_variants"
    declare name$: string
    declare presentation$: string
    declare settings$: attr_tree_wrapper<q_settings>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1319, description$: __IS_DEV__ ? "Schema Settings Variant" : ""} as const satisfies SpecStaticValues<Q_schema_settings_variant>),
        instanceFields$: () => ({name$: {role: attr_scalar, type: sys_string, code$: 1}, presentation$: {role: attr_scalar, type: sys_string, code$: 2}, settings$: {role: attr_tree, type: q_settings, code$: 3}} as const satisfies SpecFields<Q_schema_settings_variant>),
    } as const satisfies MdModelClassSpec<Q_schema_settings_variant>)
}

export type Q_schema_template_description = typeof q_schema_template_description
export class q_schema_template_description extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/templates"
    declare name$: string
    declare template$: typeof md_template
    declare parameters$: attr_table_wrapper<q_schema_template_parameter>
    declare section$: string

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1320, description$: __IS_DEV__ ? "Schema Template Description" : ""} as const satisfies SpecStaticValues<Q_schema_template_description>),
        instanceFields$: () => ({name$: {role: attr_scalar, type: sys_string, code$: 1}, template$: {role: attr_type, type: md_template, code$: 2}, parameters$: {role: attr_table, type: q_schema_template_parameter, code$: 3}, section$: {role: attr_scalar, type: sys_string, code$: 4}} as const satisfies SpecFields<Q_schema_template_description>),
    } as const satisfies MdModelClassSpec<Q_schema_template_description>)
}

export type Q_schema_total_field = typeof q_schema_total_field
export class q_schema_total_field extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/fields"
    declare expression$: string
    declare groups$: attr_list_wrapper<typeof sys_string>
    declare data_path$: string

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1321, description$: __IS_DEV__ ? "Schema Total Field" : ""} as const satisfies SpecStaticValues<Q_schema_total_field>),
        instanceFields$: () => ({expression$: {role: attr_scalar, type: sys_string, code$: 1}, groups$: {role: attr_scalar_list, type: sys_string, code$: 2}, data_path$: {role: attr_scalar, type: sys_string, code$: 3}} as const satisfies SpecFields<Q_schema_total_field>),
    } as const satisfies MdModelClassSpec<Q_schema_total_field>)
}

export type Q_schema_total_fields_template = typeof q_schema_total_fields_template
export class q_schema_total_fields_template extends md_memory_object {
    static readonly folder_$ = "sys/skd/schema/templates"
    declare group_name1$: string
    declare group_name2$: string
    declare template$: string
    declare group_fields1$: attr_list_wrapper<typeof sys_string>
    declare group_fields2$: attr_list_wrapper<typeof sys_string>
    declare template_type1$: Ref<q_area_template_type>
    declare template_type2$: Ref<q_area_template_type>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1322, description$: __IS_DEV__ ? "Schema Total Fields Template" : ""} as const satisfies SpecStaticValues<Q_schema_total_fields_template>),
        instanceFields$: () => ({group_name1$: {role: attr_scalar, type: sys_string, code$: 1}, group_name2$: {role: attr_scalar, type: sys_string, code$: 2}, template$: {role: attr_scalar, type: sys_string, code$: 3}, group_fields1$: {role: attr_scalar_list, type: sys_string, code$: 4}, group_fields2$: {role: attr_scalar_list, type: sys_string, code$: 5}, template_type1$: {role: attr_ref, type: q_area_template_type, code$: 6}, template_type2$: {role: attr_ref, type: q_area_template_type, code$: 7}} as const satisfies SpecFields<Q_schema_total_fields_template>),
    } as const satisfies MdModelClassSpec<Q_schema_total_fields_template>)
}

export type Q_available_field = typeof q_available_field
export class q_available_field extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/available"
    declare title$: string
    declare folder$: boolean
    declare resource$: boolean
    declare table$: boolean
    declare field$: q_field
    declare value_type$: Md_root | null

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1150, description$: __IS_DEV__ ? "Available Field" : ""} as const satisfies SpecStaticValues<Q_available_field>),
        instanceFields$: () => ({title$: {role: attr_scalar, type: sys_string, code$: 1}, folder$: {role: attr_scalar, type: sys_bool, code$: 2}, resource$: {role: attr_scalar, type: sys_bool, code$: 3}, table$: {role: attr_scalar, type: sys_bool, code$: 4}, field$: {role: attr_memory, type: q_field, code$: 5}, value_type$: {role: attr_type, type: md_root, code$: 6}} as const satisfies SpecFields<Q_available_field>),
    } as const satisfies MdModelClassSpec<Q_available_field>)
}

export type Q_available_parameter = typeof q_available_parameter
export class q_available_parameter extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/available"
    declare title$: string
    declare use$: Ref<q_parameter_use>
    declare visible$: boolean
    declare quick_choice$: boolean
    declare value_list_allowed$: boolean
    declare deny_incomplete_values$: boolean
    declare mask$: string
    declare edit_format$: string
    declare choice_form$: string
    declare parameter$: q_parameter
    declare value_type$: Md_root | null

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1152, description$: __IS_DEV__ ? "Available Parameter" : ""} as const satisfies SpecStaticValues<Q_available_parameter>),
        instanceFields$: () => ({title$: {role: attr_scalar, type: sys_string, code$: 1}, use$: {role: attr_ref, type: q_parameter_use, code$: 2}, visible$: {role: attr_scalar, type: sys_bool, code$: 3}, quick_choice$: {role: attr_scalar, type: sys_bool, code$: 4}, value_list_allowed$: {role: attr_scalar, type: sys_bool, code$: 5}, deny_incomplete_values$: {role: attr_scalar, type: sys_bool, code$: 6}, mask$: {role: attr_scalar, type: sys_string, code$: 7}, edit_format$: {role: attr_scalar, type: sys_string, code$: 8}, choice_form$: {role: attr_scalar, type: sys_string, code$: 9}, parameter$: {role: attr_memory, type: q_parameter, code$: 10}, value_type$: {role: attr_type, type: md_root, code$: 11}} as const satisfies SpecFields<Q_available_parameter>),
    } as const satisfies MdModelClassSpec<Q_available_parameter>)
}

export type Q_available_settings_object = typeof q_available_settings_object
export class q_available_settings_object extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/available"
    declare title$: string

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1154, description$: __IS_DEV__ ? "Available Settings Object" : ""} as const satisfies SpecStaticValues<Q_available_settings_object>),
        instanceFields$: () => ({title$: {role: attr_scalar, type: sys_string, code$: 1}} as const satisfies SpecFields<Q_available_settings_object>),
    } as const satisfies MdModelClassSpec<Q_available_settings_object>)
}

export type Q_field = typeof q_field
export class q_field extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/common"
    declare path$: number[]
    declare characteristic_definition$: RU<typeof sys_characteristic_definition_ref>
    declare characteristic_binding$: number

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1155, description$: "Field"} as const satisfies SpecStaticValues<Q_field>),
        instanceFields$: () => ({
            path$: {role: attr_scalar_list, type: sys_integer, code$: 1},
            characteristic_definition$: {role: attr_ref_union, type: sys_characteristic_definition_ref, code$: 2},
            characteristic_binding$: {role: attr_scalar, type: sys_integer, code$: 3},
        } as const satisfies SpecFields<Q_field>),
    } as const satisfies MdModelClassSpec<Q_field>)
}

export type Q_parameter = typeof q_parameter
export class q_parameter extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/common"
    declare name$: string
    declare title$: string

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1156, description$: __IS_DEV__ ? "Parameter" : ""} as const satisfies SpecStaticValues<Q_parameter>),
        instanceFields$: () => ({name$: {role: attr_scalar, type: sys_string, code$: 1}, title$: {role: attr_scalar, type: sys_string, code$: 2}} as const satisfies SpecFields<Q_parameter>),
    } as const satisfies MdModelClassSpec<Q_parameter>)
}

export type Q_selected_field = typeof q_selected_field
export class q_selected_field extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/selection"
    declare title$: string
    declare use$: boolean
    declare view_mode$: Ref<q_settings_item_view_mode>
    declare field$: q_field

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1159, description$: "Selected Field"} as const satisfies SpecStaticValues<Q_selected_field>),
        instanceFields$: () => ({title$: {role: attr_scalar, type: sys_string, code$: 1}, use$: {role: attr_scalar, type: sys_bool, code$: 2}, view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 3}, field$: {role: attr_memory, type: q_field, code$: 4}} as const satisfies SpecFields<Q_selected_field>),
    } as const satisfies MdModelClassSpec<Q_selected_field>)
}

export type Q_selected_field_group = typeof q_selected_field_group
export class q_selected_field_group extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/selection"
    declare title$: string
    declare use$: boolean
    declare placement$: Ref<q_field_placement>
    declare view_mode$: Ref<q_settings_item_view_mode>
    declare field$: q_field

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1160, description$: __IS_DEV__ ? "Selected Field Group" : ""} as const satisfies SpecStaticValues<Q_selected_field_group>),
        instanceFields$: () => ({title$: {role: attr_scalar, type: sys_string, code$: 1}, use$: {role: attr_scalar, type: sys_bool, code$: 2}, placement$: {role: attr_ref, type: q_field_placement, code$: 3}, view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 4}, field$: {role: attr_memory, type: q_field, code$: 5}} as const satisfies SpecFields<Q_selected_field_group>),
    } as const satisfies MdModelClassSpec<Q_selected_field_group>)
}

export type Q_auto_selected_field = typeof q_auto_selected_field
export class q_auto_selected_field extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/selection"
    declare use$: boolean

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1161, description$: __IS_DEV__ ? "Auto Selected Field" : ""} as const satisfies SpecStaticValues<Q_auto_selected_field>),
        instanceFields$: () => ({use$: {role: attr_scalar, type: sys_bool, code$: 1}} as const satisfies SpecFields<Q_auto_selected_field>),
    } as const satisfies MdModelClassSpec<Q_auto_selected_field>)
}

export type Q_filter_item = typeof q_filter_item
export class q_filter_item extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/filter"
    declare comparison_type$: Ref<q_comparison>
    declare application$: Ref<q_filter_application_type>
    declare presentation$: string
    declare use$: boolean
    declare user_setting_id$: string
    declare user_setting_presentation$: string
    declare view_mode$: Ref<q_settings_item_view_mode>
    declare left_value$: q_field
    declare right_value$: q_filter_right_value

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1162, description$: "Filter Item"} as const satisfies SpecStaticValues<Q_filter_item>),
        instanceFields$: () => ({comparison_type$: {role: attr_ref, type: q_comparison, code$: 1}, application$: {role: attr_ref, type: q_filter_application_type, code$: 2}, presentation$: {role: attr_scalar, type: sys_string, code$: 3}, use$: {role: attr_scalar, type: sys_bool, code$: 4}, user_setting_id$: {role: attr_scalar, type: sys_string, code$: 5}, user_setting_presentation$: {role: attr_scalar, type: sys_string, code$: 6}, view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 7}, left_value$: {role: attr_memory, type: q_field, code$: 8}, right_value$: {role: attr_memory, type: q_filter_right_value, code$: 9}} as const satisfies SpecFields<Q_filter_item>),
    } as const satisfies MdModelClassSpec<Q_filter_item>)
}

export type Q_filter_right_value = typeof q_filter_right_value
export class q_filter_right_value extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/filter"
    declare value$: U<Sys_any_scalar_ref_union>
    declare field$: q_field
    declare values$: attr_list_wrapper<typeof sys_any_scalar_ref_union>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1330, description$: "Filter Right Value", single_field$: true} as const satisfies SpecStaticValues<Q_filter_right_value>),
        instanceFields$: () => ({value$: {role: attr_scalar_ref_union, type: sys_any_scalar_ref_union, code$: 1}, field$: {role: attr_memory, type: q_field, code$: 2}, values$: {role: attr_scalar_ref_union_list, type: sys_any_scalar_ref_union, code$: 3}} as const satisfies SpecFields<Q_filter_right_value>),
    } as const satisfies MdModelClassSpec<Q_filter_right_value>)
}

export type Q_filter_item_group = typeof q_filter_item_group
export class q_filter_item_group extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/filter"
    declare group_type$: Ref<q_filter_items_group_type>
    declare application$: Ref<q_filter_application_type>
    declare presentation$: string
    declare use$: boolean
    declare user_setting_id$: string
    declare user_setting_presentation$: string
    declare view_mode$: Ref<q_settings_item_view_mode>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1163, description$: "Filter Items Group"} as const satisfies SpecStaticValues<Q_filter_item_group>),
        instanceFields$: () => ({group_type$: {role: attr_ref, type: q_filter_items_group_type, code$: 1}, application$: {role: attr_ref, type: q_filter_application_type, code$: 2}, presentation$: {role: attr_scalar, type: sys_string, code$: 3}, use$: {role: attr_scalar, type: sys_bool, code$: 4}, user_setting_id$: {role: attr_scalar, type: sys_string, code$: 5}, user_setting_presentation$: {role: attr_scalar, type: sys_string, code$: 6}, view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 7}} as const satisfies SpecFields<Q_filter_item_group>),
    } as const satisfies MdModelClassSpec<Q_filter_item_group>)
}

export type Q_order_item = typeof q_order_item
export class q_order_item extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/order"
    declare order_type$: Ref<q_sort_direction>
    declare use$: boolean
    declare view_mode$: Ref<q_settings_item_view_mode>
    declare field$: q_field

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1164, description$: "Order Item"} as const satisfies SpecStaticValues<Q_order_item>),
        instanceFields$: () => ({order_type$: {role: attr_ref, type: q_sort_direction, code$: 1}, use$: {role: attr_scalar, type: sys_bool, code$: 2}, view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 3}, field$: {role: attr_memory, type: q_field, code$: 4}} as const satisfies SpecFields<Q_order_item>),
    } as const satisfies MdModelClassSpec<Q_order_item>)
}

export type Q_auto_order_item = typeof q_auto_order_item
export class q_auto_order_item extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/order"
    declare use$: boolean

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1165, description$: __IS_DEV__ ? "Auto Order Item" : ""} as const satisfies SpecStaticValues<Q_auto_order_item>),
        instanceFields$: () => ({use$: {role: attr_scalar, type: sys_bool, code$: 1}} as const satisfies SpecFields<Q_auto_order_item>),
    } as const satisfies MdModelClassSpec<Q_auto_order_item>)
}

export type Q_parameter_value = typeof q_parameter_value
export class q_parameter_value extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/parameters"
    declare use$: boolean
    declare user_setting_id$: string
    declare user_setting_presentation$: string
    declare view_mode$: Ref<q_settings_item_view_mode>
    declare parameter$: q_parameter
    declare value$: U<Sys_any_scalar_ref_union>
    declare boundary_value$: sys_register_boundary | null
    declare position_value$: sys_register_document_position | null
    declare accounting_boundary_value$: sys_accounting_boundary | null
    declare accounting_position_value$: sys_accounting_position | null
    declare standard_period_value$: sys_standard_period | null
    declare source_filter_value$: q_filter | null
    declare periodicity_value$: Ref<q_register_turnover_periodicity> | null
    declare value_list$: attr_list_wrapper<typeof sys_any_scalar_ref_union>
    // Retired field codes 11 and 12 are reserved; do not reuse them.

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1166, description$: __IS_DEV__ ? "Parameter Value" : ""} as const satisfies SpecStaticValues<Q_parameter_value>),
        instanceFields$: () => ({use$: {role: attr_scalar, type: sys_bool, code$: 1}, user_setting_id$: {role: attr_scalar, type: sys_string, code$: 2}, user_setting_presentation$: {role: attr_scalar, type: sys_string, code$: 3}, view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 4}, parameter$: {role: attr_memory, type: q_parameter, code$: 5}, value$: {role: attr_scalar_ref_union, type: sys_any_scalar_ref_union, code$: 6}, boundary_value$: {role: attr_memory, type: sys_register_boundary, code$: 7}, position_value$: {role: attr_memory, type: sys_register_document_position, code$: 8}, accounting_boundary_value$: {role: attr_memory, type: sys_accounting_boundary, code$: 14}, accounting_position_value$: {role: attr_memory, type: sys_accounting_position, code$: 15}, standard_period_value$: {role: attr_memory, type: sys_standard_period, code$: 16}, source_filter_value$: {role: attr_memory, type: q_filter, code$: 9}, periodicity_value$: {role: attr_ref, type: q_register_turnover_periodicity, code$: 10}, value_list$: {role: attr_scalar_ref_union_list, type: sys_any_scalar_ref_union, code$: 13}} as const satisfies SpecFields<Q_parameter_value>),
    } as const satisfies MdModelClassSpec<Q_parameter_value>)
}

export type Q_conditional_appearance_item = typeof q_conditional_appearance_item
export class q_conditional_appearance_item extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/appearance"
    declare presentation$: string
    declare use$: boolean
    declare use_in_group$: Ref<q_conditional_appearance_use>
    declare use_in_header$: Ref<q_conditional_appearance_use>
    declare use_in_overall_header$: Ref<q_conditional_appearance_use>
    declare use_in_fields_header$: Ref<q_conditional_appearance_use>
    declare use_in_resource_fields_header$: Ref<q_conditional_appearance_use>
    declare use_in_overall_resource_fields_header$: Ref<q_conditional_appearance_use>
    declare use_in_hierarchical_group$: Ref<q_conditional_appearance_use>
    declare use_in_overall$: Ref<q_conditional_appearance_use>
    declare use_in_filter$: Ref<q_conditional_appearance_use>
    declare use_in_parameters$: Ref<q_conditional_appearance_use>
    declare user_setting_id$: string
    declare user_setting_presentation$: string
    declare view_mode$: Ref<q_settings_item_view_mode>
    declare filter$: q_filter
    declare appearance$: q_appearance
    declare fields$: q_appearance_fields

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1167, description$: "Conditional Appearance Item"} as const satisfies SpecStaticValues<Q_conditional_appearance_item>),
        instanceFields$: () => ({presentation$: {role: attr_scalar, type: sys_string, code$: 1}, use$: {role: attr_scalar, type: sys_bool, code$: 2}, use_in_group$: {role: attr_ref, type: q_conditional_appearance_use, code$: 3}, use_in_header$: {role: attr_ref, type: q_conditional_appearance_use, code$: 4}, use_in_overall_header$: {role: attr_ref, type: q_conditional_appearance_use, code$: 5}, use_in_fields_header$: {role: attr_ref, type: q_conditional_appearance_use, code$: 6}, use_in_resource_fields_header$: {role: attr_ref, type: q_conditional_appearance_use, code$: 7}, use_in_overall_resource_fields_header$: {role: attr_ref, type: q_conditional_appearance_use, code$: 8}, use_in_hierarchical_group$: {role: attr_ref, type: q_conditional_appearance_use, code$: 9}, use_in_overall$: {role: attr_ref, type: q_conditional_appearance_use, code$: 10}, use_in_filter$: {role: attr_ref, type: q_conditional_appearance_use, code$: 11}, use_in_parameters$: {role: attr_ref, type: q_conditional_appearance_use, code$: 12}, user_setting_id$: {role: attr_scalar, type: sys_string, code$: 13}, user_setting_presentation$: {role: attr_scalar, type: sys_string, code$: 14}, view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 15}, filter$: {role: attr_memory, type: q_filter, code$: 16}, appearance$: {role: attr_memory, type: q_appearance, code$: 17}, fields$: {role: attr_memory, type: q_appearance_fields, code$: 18}} as const satisfies SpecFields<Q_conditional_appearance_item>),
    } as const satisfies MdModelClassSpec<Q_conditional_appearance_item>)
}

export type Q_appearance = typeof q_appearance
export class q_appearance extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/appearance"
    declare class_name$: string
    declare named_style$: typeof md_style | null
    declare css_text$: string
    declare items$: attr_tree_wrapper<q_schema_parameter_value>

    set_style$(style$: typeof md_style | string) {
        const text$ = typeof style$ === "string" ? style$.trim() : ""
        this.named_style$ = typeof style$ === "string" ? null : style$
        this.css_text$ = text$.includes(":") ? text$ : ""
        this.class_name$ = this.css_text$ ? "" : text$
        this.items$.clear()
        return this
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1168, description$: "Appearance"} as const satisfies SpecStaticValues<Q_appearance>),
        instanceFields$: () => ({items$: {role: attr_tree, type: q_schema_parameter_value, code$: 3}, class_name$: {role: attr_scalar, type: sys_string, code$: 4}, named_style$: {role: attr_type, type: md_style, code$: 5}, css_text$: {role: attr_scalar, type: sys_string, code$: 6}} as const satisfies SpecFields<Q_appearance>),
    } as const satisfies MdModelClassSpec<Q_appearance>)
}

export type Q_appearance_fields = typeof q_appearance_fields
export class q_appearance_fields extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/appearance"
    declare items$: attr_table_wrapper<q_appearance_fields$items>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1169, description$: "Appearance Fields"} as const satisfies SpecStaticValues<Q_appearance_fields>),
        instanceFields$: () => ({items$: {role: attr_table, type: q_appearance_fields$items, code$: 1}} as const satisfies SpecFields<Q_appearance_fields>),
    } as const satisfies MdModelClassSpec<Q_appearance_fields>)
}

export type Q_appearance_fields$items = typeof q_appearance_fields$items
export class q_appearance_fields$items extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/appearance"
    declare field$: q_field
    declare use$: boolean

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1099} as const satisfies SpecStaticValues<Q_appearance_fields$items>),
        instanceFields$: () => ({field$: {role: attr_memory, type: q_field, code$: 1}, use$: {role: attr_scalar, type: sys_bool, code$: 2}} as const satisfies SpecFields<Q_appearance_fields$items>),
    } as const satisfies MdModelClassSpec<Q_appearance_fields$items>)
}

export type Q_user_field_expression = typeof q_user_field_expression
export class q_user_field_expression extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/user_fields"
    declare data_path$: string
    declare title$: string
    declare use$: boolean

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1170, description$: __IS_DEV__ ? "User Field Expression" : ""} as const satisfies SpecStaticValues<Q_user_field_expression>),
        instanceFields$: () => ({data_path$: {role: attr_scalar, type: sys_string, code$: 1}, title$: {role: attr_scalar, type: sys_string, code$: 2}, use$: {role: attr_scalar, type: sys_bool, code$: 3}} as const satisfies SpecFields<Q_user_field_expression>),
    } as const satisfies MdModelClassSpec<Q_user_field_expression>)
}

export type Q_user_field_case = typeof q_user_field_case
export class q_user_field_case extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/user_fields"
    declare data_path$: string
    declare title$: string
    declare use$: boolean
    declare variants$: q_user_field_case_variants

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1171, description$: __IS_DEV__ ? "User Field Case" : ""} as const satisfies SpecStaticValues<Q_user_field_case>),
        instanceFields$: () => ({data_path$: {role: attr_scalar, type: sys_string, code$: 1}, title$: {role: attr_scalar, type: sys_string, code$: 2}, use$: {role: attr_scalar, type: sys_bool, code$: 3}, variants$: {role: attr_memory, type: q_user_field_case_variants, code$: 4}} as const satisfies SpecFields<Q_user_field_case>),
    } as const satisfies MdModelClassSpec<Q_user_field_case>)
}

export type Q_user_field_case_variants = typeof q_user_field_case_variants
export class q_user_field_case_variants extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/user_fields"
    declare items$: attr_table_wrapper<q_user_field_case_variants$items>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1172, description$: __IS_DEV__ ? "User Fields Case Variants" : ""} as const satisfies SpecStaticValues<Q_user_field_case_variants>),
        instanceFields$: () => ({items$: {role: attr_table, type: q_user_field_case_variants$items, code$: 3}} as const satisfies SpecFields<Q_user_field_case_variants>),
    } as const satisfies MdModelClassSpec<Q_user_field_case_variants>)
}

export type Q_user_field_case_variants$items = typeof q_user_field_case_variants$items
export class q_user_field_case_variants$items extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/user_fields"
    declare variant$: q_user_field_case_variant

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1103} as const satisfies SpecStaticValues<Q_user_field_case_variants$items>),
        instanceFields$: () => ({variant$: {role: attr_memory, type: q_user_field_case_variant, code$: 1}} as const satisfies SpecFields<Q_user_field_case_variants$items>),
    } as const satisfies MdModelClassSpec<Q_user_field_case_variants$items>)
}

export type Q_user_field_case_variant = typeof q_user_field_case_variant
export class q_user_field_case_variant extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/user_fields"
    declare presentation$: string
    declare use$: boolean
    declare filter$: q_filter
    declare value$: U<Sys_any_scalar_ref_union>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1173, description$: __IS_DEV__ ? "User Field Case Variant" : ""} as const satisfies SpecStaticValues<Q_user_field_case_variant>),
        instanceFields$: () => ({presentation$: {role: attr_scalar, type: sys_string, code$: 1}, use$: {role: attr_scalar, type: sys_bool, code$: 2}, filter$: {role: attr_memory, type: q_filter, code$: 3}, value$: {role: attr_scalar_ref_union, type: sys_any_scalar_ref_union, code$: 4}} as const satisfies SpecFields<Q_user_field_case_variant>),
    } as const satisfies MdModelClassSpec<Q_user_field_case_variant>)
}

export type Q_nested_object_settings = typeof q_nested_object_settings
export class q_nested_object_settings extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/structure"
    declare id$: string
    declare name$: string
    declare object_id$: string
    declare use$: boolean
    declare user_setting_id$: string
    declare user_setting_presentation$: string
    declare view_mode$: Ref<q_settings_item_view_mode>
    declare settings_id$: number

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1175, description$: __IS_DEV__ ? "Nested Object Settings" : ""} as const satisfies SpecStaticValues<Q_nested_object_settings>),
        instanceFields$: () => ({id$: {role: attr_scalar, type: sys_string, code$: 1}, name$: {role: attr_scalar, type: sys_string, code$: 2}, object_id$: {role: attr_scalar, type: sys_string, code$: 3}, use$: {role: attr_scalar, type: sys_bool, code$: 4}, user_setting_id$: {role: attr_scalar, type: sys_string, code$: 5}, user_setting_presentation$: {role: attr_scalar, type: sys_string, code$: 6}, view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 7}, settings_id$: {role: attr_scalar, type: sys_integer, code$: 8}} as const satisfies SpecFields<Q_nested_object_settings>),
    } as const satisfies MdModelClassSpec<Q_nested_object_settings>)
}

export type Q_group = typeof q_group
export class q_group extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/structure"
    declare id$: string
    declare name$: string
    declare use$: boolean
    declare state$: Ref<q_settings_item_state>
    declare user_setting_id$: string
    declare user_setting_presentation$: string
    declare view_mode$: Ref<q_settings_item_view_mode>
    declare selection$: q_selected_fields
    declare filter$: q_filter
    declare order$: q_order
    declare output_parameters$: q_group_output_parameter_values
    declare conditional_appearance$: q_conditional_appearance
    declare group_fields$: q_group_fields
    declare structure_settings$: q_structure_collection_settings
    declare detail_mode$: Ref<q_detail_mode>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1176, description$: "Group"} as const satisfies SpecStaticValues<Q_group>),
        instanceFields$: () => ({id$: {role: attr_scalar, type: sys_string, code$: 1}, name$: {role: attr_scalar, type: sys_string, code$: 2}, use$: {role: attr_scalar, type: sys_bool, code$: 3}, state$: {role: attr_ref, type: q_settings_item_state, code$: 4}, user_setting_id$: {role: attr_scalar, type: sys_string, code$: 5}, user_setting_presentation$: {role: attr_scalar, type: sys_string, code$: 6}, view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 7}, selection$: {role: attr_memory, type: q_selected_fields, code$: 8}, filter$: {role: attr_memory, type: q_filter, code$: 9}, order$: {role: attr_memory, type: q_order, code$: 10}, output_parameters$: {role: attr_memory, type: q_group_output_parameter_values, code$: 11}, conditional_appearance$: {role: attr_memory, type: q_conditional_appearance, code$: 12}, group_fields$: {role: attr_memory, type: q_group_fields, code$: 13}, structure_settings$: {role: attr_memory, type: q_structure_collection_settings, code$: 14}, detail_mode$: {role: attr_ref, type: q_detail_mode, code$: 15}} as const satisfies SpecFields<Q_group>),
    } as const satisfies MdModelClassSpec<Q_group>)
}

export type Q_table_structure_item_collection = typeof q_table_structure_item_collection
export class q_table_structure_item_collection extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/structure"
    declare user_setting_id$: string
    declare user_setting_presentation$: string
    declare view_mode$: Ref<q_settings_item_view_mode>
    declare items$: attr_tree_wrapper<q_table_group>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1192, description$: __IS_DEV__ ? "Table Structure Item Collection" : ""} as const satisfies SpecStaticValues<Q_table_structure_item_collection>),
        instanceFields$: () => ({user_setting_id$: {role: attr_scalar, type: sys_string, code$: 1}, user_setting_presentation$: {role: attr_scalar, type: sys_string, code$: 2}, view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 3}, items$: {role: attr_tree, type: q_table_group, code$: 4}} as const satisfies SpecFields<Q_table_structure_item_collection>),
    } as const satisfies MdModelClassSpec<Q_table_structure_item_collection>)
}

export type Q_table = typeof q_table
export class q_table extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/structure"
    declare id$: string
    declare name$: string
    declare use$: boolean
    declare user_setting_id$: string
    declare user_setting_presentation$: string
    declare view_mode$: Ref<q_settings_item_view_mode>
    declare selection$: q_selected_fields
    declare output_parameters$: q_table_output_parameter_values
    declare conditional_appearance$: q_conditional_appearance
    declare rows$: q_table_structure_item_collection
    declare columns$: q_table_structure_item_collection

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1177, description$: __IS_DEV__ ? "Table" : ""} as const satisfies SpecStaticValues<Q_table>),
        instanceFields$: () => ({id$: {role: attr_scalar, type: sys_string, code$: 1}, name$: {role: attr_scalar, type: sys_string, code$: 2}, use$: {role: attr_scalar, type: sys_bool, code$: 3}, user_setting_id$: {role: attr_scalar, type: sys_string, code$: 4}, user_setting_presentation$: {role: attr_scalar, type: sys_string, code$: 5}, view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 6}, selection$: {role: attr_memory, type: q_selected_fields, code$: 7}, output_parameters$: {role: attr_memory, type: q_table_output_parameter_values, code$: 8}, conditional_appearance$: {role: attr_memory, type: q_conditional_appearance, code$: 9}, rows$: {role: attr_memory, type: q_table_structure_item_collection, code$: 10}, columns$: {role: attr_memory, type: q_table_structure_item_collection, code$: 11}} as const satisfies SpecFields<Q_table>),
    } as const satisfies MdModelClassSpec<Q_table>)
}

export type Q_chart_type = typeof q_chart_type
export class q_chart_type extends md_enum {
    static readonly folder_$ = "sys/skd/enums"
    declare static readonly bar$: q_chart_type
    declare static readonly stacked_bar$: q_chart_type
    declare static readonly line$: q_chart_type
    declare static readonly pie$: q_chart_type
    declare static readonly funnel$: q_chart_type

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1350, description$: "Chart Type"} as const satisfies SpecStaticValues<Q_chart_type>),
        values$: () => ({
            bar$: {ref$: 1, description$: "Bar"},
            stacked_bar$: {ref$: 2, description$: "Stacked bar"},
            line$: {ref$: 3, description$: "Line"},
            pie$: {ref$: 4, description$: "Pie"},
            funnel$: {ref$: 5, description$: "Funnel"},
        } as const satisfies SpecValues<Q_chart_type>),
    } as const satisfies MdModelClassSpec<Q_chart_type>)
}

export type Q_chart = typeof q_chart
export class q_chart extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/structure"
    declare id$: string
    declare name$: string
    declare use$: boolean
    declare user_setting_id$: string
    declare user_setting_presentation$: string
    declare view_mode$: Ref<q_settings_item_view_mode>
    declare chart_type$: Ref<q_chart_type>
    declare title$: string
    declare show_legend$: boolean
    declare show_values$: boolean
    declare series_fields$: q_group_fields
    declare points_fields$: q_group_fields
    declare values_fields$: q_selected_fields
    declare filter$: q_filter
    declare order$: q_order
    declare conditional_appearance$: q_conditional_appearance

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1351, description$: __IS_DEV__ ? "Chart" : ""} as const satisfies SpecStaticValues<Q_chart>),
        instanceFields$: () => ({
            id$: {role: attr_scalar, type: sys_string, code$: 1},
            name$: {role: attr_scalar, type: sys_string, code$: 2},
            use$: {role: attr_scalar, type: sys_bool, code$: 3},
            user_setting_id$: {role: attr_scalar, type: sys_string, code$: 4},
            user_setting_presentation$: {role: attr_scalar, type: sys_string, code$: 5},
            view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 6},
            chart_type$: {role: attr_ref, type: q_chart_type, code$: 7},
            title$: {role: attr_scalar, type: sys_string, code$: 8},
            show_legend$: {role: attr_scalar, type: sys_bool, code$: 9},
            show_values$: {role: attr_scalar, type: sys_bool, code$: 10},
            series_fields$: {role: attr_memory, type: q_group_fields, code$: 11},
            points_fields$: {role: attr_memory, type: q_group_fields, code$: 12},
            values_fields$: {role: attr_memory, type: q_selected_fields, code$: 13},
            filter$: {role: attr_memory, type: q_filter, code$: 14},
            order$: {role: attr_memory, type: q_order, code$: 15},
            conditional_appearance$: {role: attr_memory, type: q_conditional_appearance, code$: 16},
        } as const satisfies SpecFields<Q_chart>),
    } as const satisfies MdModelClassSpec<Q_chart>)
}

export type Q_table_group = typeof q_table_group
export class q_table_group extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/structure"
    declare id$: string
    declare name$: string
    declare use$: boolean
    declare state$: Ref<q_settings_item_state>
    declare user_setting_id$: string
    declare user_setting_presentation$: string
    declare view_mode$: Ref<q_settings_item_view_mode>
    declare selection$: q_selected_fields
    declare filter$: q_filter
    declare order$: q_order
    declare output_parameters$: q_group_output_parameter_values
    declare conditional_appearance$: q_conditional_appearance
    declare group_fields$: q_group_fields
    declare structure_settings$: q_structure_collection_settings

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1193, description$: __IS_DEV__ ? "Table Group" : ""} as const satisfies SpecStaticValues<Q_table_group>),
        instanceFields$: () => ({id$: {role: attr_scalar, type: sys_string, code$: 1}, name$: {role: attr_scalar, type: sys_string, code$: 2}, use$: {role: attr_scalar, type: sys_bool, code$: 3}, state$: {role: attr_ref, type: q_settings_item_state, code$: 4}, user_setting_id$: {role: attr_scalar, type: sys_string, code$: 5}, user_setting_presentation$: {role: attr_scalar, type: sys_string, code$: 6}, view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 7}, selection$: {role: attr_memory, type: q_selected_fields, code$: 8}, filter$: {role: attr_memory, type: q_filter, code$: 9}, order$: {role: attr_memory, type: q_order, code$: 10}, output_parameters$: {role: attr_memory, type: q_group_output_parameter_values, code$: 11}, conditional_appearance$: {role: attr_memory, type: q_conditional_appearance, code$: 12}, group_fields$: {role: attr_memory, type: q_group_fields, code$: 13}, structure_settings$: {role: attr_memory, type: q_structure_collection_settings, code$: 14}} as const satisfies SpecFields<Q_table_group>),
    } as const satisfies MdModelClassSpec<Q_table_group>)
}

export type Q_group_fields = typeof q_group_fields
export class q_group_fields extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/grouping"
    declare items$: attr_table_wrapper<q_group_fields$items>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1178, description$: "Group Fields"} as const satisfies SpecStaticValues<Q_group_fields>),
        instanceFields$: () => ({items$: {role: attr_table, type: q_group_fields$items, code$: 3}} as const satisfies SpecFields<Q_group_fields>),
    } as const satisfies MdModelClassSpec<Q_group_fields>)
}

export type Q_group_period_boundary = typeof q_group_period_boundary
export class q_group_period_boundary extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/grouping"
    declare date$: Date
    declare field$: q_field

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1331, description$: __IS_DEV__ ? "Group Period Boundary" : "", single_field$: true} as const satisfies SpecStaticValues<Q_group_period_boundary>),
        instanceFields$: () => ({date$: {role: attr_scalar, type: sys_timestamp, code$: 1}, field$: {role: attr_memory, type: q_field, code$: 2}} as const satisfies SpecFields<Q_group_period_boundary>),
    } as const satisfies MdModelClassSpec<Q_group_period_boundary>)
}

export type Q_group_field = typeof q_group_field
export class q_group_field extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/grouping"
    declare addition_type$: Ref<q_period_addition_type>
    declare begin_of_period$: q_group_period_boundary
    declare end_of_period$: q_group_period_boundary
    declare field$: q_field
    declare group_type$: Ref<q_group_type>
    declare use$: boolean

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1114, description$: "Group Field"} as const satisfies SpecStaticValues<Q_group_field>),
        instanceFields$: () => ({addition_type$: {role: attr_ref, type: q_period_addition_type, code$: 1}, begin_of_period$: {role: attr_memory, type: q_group_period_boundary, code$: 2}, end_of_period$: {role: attr_memory, type: q_group_period_boundary, code$: 3}, field$: {role: attr_memory, type: q_field, code$: 4}, group_type$: {role: attr_ref, type: q_group_type, code$: 5}, use$: {role: attr_scalar, type: sys_bool, code$: 6}} as const satisfies SpecFields<Q_group_field>),
    } as const satisfies MdModelClassSpec<Q_group_field>)
}

export type Q_auto_group_field = typeof q_auto_group_field
export class q_auto_group_field extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/grouping"
    declare use$: boolean

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1333, description$: __IS_DEV__ ? "Auto Group Field" : ""} as const satisfies SpecStaticValues<Q_auto_group_field>),
        instanceFields$: () => ({use$: {role: attr_scalar, type: sys_bool, code$: 1}} as const satisfies SpecFields<Q_auto_group_field>),
    } as const satisfies MdModelClassSpec<Q_auto_group_field>)
}

export type Q_group_fields$items = typeof q_group_fields$items
export class q_group_fields$items extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/grouping"
    declare group_field$: q_group_field
    declare auto_group_field$: q_auto_group_field

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1334, description$: __IS_DEV__ ? "Group Fields Item" : "", single_field$: true} as const satisfies SpecStaticValues<Q_group_fields$items>),
        instanceFields$: () => ({group_field$: {role: attr_memory, type: q_group_field, code$: 1}, auto_group_field$: {role: attr_memory, type: q_auto_group_field, code$: 2}} as const satisfies SpecFields<Q_group_fields$items>),
    } as const satisfies MdModelClassSpec<Q_group_fields$items>)
}

export type Q_group_output_parameter_values = typeof q_group_output_parameter_values
export class q_group_output_parameter_values extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/structure"
    declare items$: attr_tree_wrapper<q_parameter_value>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1179, description$: __IS_DEV__ ? "Table Group Output Parameter Values" : ""} as const satisfies SpecStaticValues<Q_group_output_parameter_values>),
        instanceFields$: () => ({items$: {role: attr_tree, type: q_parameter_value, code$: 2}} as const satisfies SpecFields<Q_group_output_parameter_values>),
    } as const satisfies MdModelClassSpec<Q_group_output_parameter_values>)
}

export type Q_table_output_parameter_values = typeof q_table_output_parameter_values
export class q_table_output_parameter_values extends md_memory_object {
    static readonly folder_$ = "sys/skd/settings/structure"
    declare items$: attr_tree_wrapper<q_parameter_value>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1180, description$: __IS_DEV__ ? "Table Output Parameter Values" : ""} as const satisfies SpecStaticValues<Q_table_output_parameter_values>),
        instanceFields$: () => ({items$: {role: attr_tree, type: q_parameter_value, code$: 2}} as const satisfies SpecFields<Q_table_output_parameter_values>),
    } as const satisfies MdModelClassSpec<Q_table_output_parameter_values>)
}

export type Q_settings = typeof q_settings
export class q_settings extends md_memory_object {
    static readonly folder_$ = "sys/skd"
    declare selection$: q_selected_fields
    declare additional_properties$: q_additional_properties
    declare conditional_appearance$: q_conditional_appearance
    declare data_parameters$: q_data_parameter_values
    declare filter$: q_filter
    declare order$: q_order
    declare output_parameters$: q_output_parameter_values
    declare structure$: q_setting_structure_item_collection
    declare user_fields$: q_user_fields

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1181, description$: "Settings"} as const satisfies SpecStaticValues<Q_settings>),
        instanceFields$: () => ({selection$: {role: attr_memory, type: q_selected_fields, code$: 1}, additional_properties$: {role: attr_memory, type: q_additional_properties, code$: 2}, conditional_appearance$: {role: attr_memory, type: q_conditional_appearance, code$: 3}, data_parameters$: {role: attr_memory, type: q_data_parameter_values, code$: 4}, filter$: {role: attr_memory, type: q_filter, code$: 5}, order$: {role: attr_memory, type: q_order, code$: 6}, output_parameters$: {role: attr_memory, type: q_output_parameter_values, code$: 7}, structure$: {role: attr_memory, type: q_setting_structure_item_collection, code$: 8}, user_fields$: {role: attr_memory, type: q_user_fields, code$: 9}} as const satisfies SpecFields<Q_settings>),
    } as const satisfies MdModelClassSpec<Q_settings>)
}

export type Q_user_settings_item = typeof q_user_settings_item
export class q_user_settings_item extends md_memory_object {
    static readonly folder_$ = "sys/skd"
    declare user_setting_id$: string
    declare user_setting_presentation$: string
    declare view_mode$: Ref<q_settings_item_view_mode>
    declare state$: Ref<q_settings_item_state>
    declare use$: boolean
    declare filter_item$: q_filter_item | null
    declare filter_item_group$: q_filter_item_group | null
    declare filter$: q_filter | null
    declare order$: q_order | null
    declare selection$: q_selected_fields | null
    declare data_parameter$: q_parameter_value | null
    declare output_parameter$: q_parameter_value | null
    declare conditional_appearance_item$: q_conditional_appearance_item | null
    declare conditional_appearance$: q_conditional_appearance | null
    declare structure$: q_setting_structure_item_collection | null

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1345, description$: "User Settings Item"} as const satisfies SpecStaticValues<Q_user_settings_item>),
        instanceFields$: () => ({
            user_setting_id$: {role: attr_scalar, type: sys_string, code$: 1},
            user_setting_presentation$: {role: attr_scalar, type: sys_string, code$: 2},
            view_mode$: {role: attr_ref, type: q_settings_item_view_mode, code$: 3},
            state$: {role: attr_ref, type: q_settings_item_state, code$: 4},
            use$: {role: attr_scalar, type: sys_bool, code$: 5},
            filter_item$: {role: attr_memory, type: q_filter_item, code$: 6},
            filter_item_group$: {role: attr_memory, type: q_filter_item_group, code$: 7},
            filter$: {role: attr_memory, type: q_filter, code$: 8},
            order$: {role: attr_memory, type: q_order, code$: 9},
            selection$: {role: attr_memory, type: q_selected_fields, code$: 10},
            data_parameter$: {role: attr_memory, type: q_parameter_value, code$: 11},
            output_parameter$: {role: attr_memory, type: q_parameter_value, code$: 12},
            conditional_appearance_item$: {role: attr_memory, type: q_conditional_appearance_item, code$: 13},
            conditional_appearance$: {role: attr_memory, type: q_conditional_appearance, code$: 14},
            structure$: {role: attr_memory, type: q_setting_structure_item_collection, code$: 15},
        } as const satisfies SpecFields<Q_user_settings_item>),
    } as const satisfies MdModelClassSpec<Q_user_settings_item>)
}

export type Q_user_settings = typeof q_user_settings
export class q_user_settings extends md_memory_object {
    static readonly folder_$ = "sys/skd"
    declare items$: attr_table_wrapper<q_user_settings_item>
    declare additional_settings$: q_settings

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1346, description$: "User Settings"} as const satisfies SpecStaticValues<Q_user_settings>),
        instanceFields$: () => ({
            items$: {role: attr_table, type: q_user_settings_item, code$: 1},
            additional_settings$: {role: attr_memory, type: q_settings, code$: 2},
        } as const satisfies SpecFields<Q_user_settings>),
    } as const satisfies MdModelClassSpec<Q_user_settings>)
}

export type Q_schema = typeof q_schema
export class q_schema extends md_memory_object {
    static readonly folder_$ = "sys/skd"
    declare setting_variants$: attr_table_wrapper<q_schema_settings_variant>
    declare nested_data_composition_schemas$: attr_tree_wrapper<q_schema_nested_schema>
    declare data_sources$: attr_table_wrapper<q_schema_data_source>
    declare templates$: attr_table_wrapper<q_schema_template_description>
    declare group_templates$: attr_table_wrapper<q_schema_group_template>
    declare group_header_templates$: attr_table_wrapper<q_schema_group_template>
    declare field_templates$: attr_table_wrapper<q_schema_field_template>
    declare total_fields_templates$: attr_table_wrapper<q_schema_total_fields_template>
    declare data_sets$: attr_tree_wrapper<q_schema_data_sets$items>
    declare default_settings$: attr_tree_wrapper<q_settings>
    declare parameters$: attr_table_wrapper<q_schema_parameter>
    declare total_fields$: attr_table_wrapper<q_schema_total_field>
    declare data_set_links$: attr_table_wrapper<q_schema_data_set_link>
    declare calculated_fields$: attr_table_wrapper<q_schema_calculated_field>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1323, description$: __IS_DEV__ ? "Data Composition Schema" : ""} as const satisfies SpecStaticValues<Q_schema>),
        instanceFields$: () => ({setting_variants$: {role: attr_table, type: q_schema_settings_variant, code$: 1}, nested_data_composition_schemas$: {role: attr_tree, type: q_schema_nested_schema, code$: 2}, data_sources$: {role: attr_table, type: q_schema_data_source, code$: 4}, templates$: {role: attr_table, type: q_schema_template_description, code$: 5}, group_templates$: {role: attr_table, type: q_schema_group_template, code$: 6}, group_header_templates$: {role: attr_table, type: q_schema_group_template, code$: 7}, field_templates$: {role: attr_table, type: q_schema_field_template, code$: 8}, total_fields_templates$: {role: attr_table, type: q_schema_total_fields_template, code$: 9}, data_sets$: {role: attr_tree, type: q_schema_data_sets$items, code$: 10}, default_settings$: {role: attr_tree, type: q_settings, code$: 11}, parameters$: {role: attr_table, type: q_schema_parameter, code$: 12}, total_fields$: {role: attr_table, type: q_schema_total_field, code$: 13}, data_set_links$: {role: attr_table, type: q_schema_data_set_link, code$: 14}, calculated_fields$: {role: attr_table, type: q_schema_calculated_field, code$: 15}} as const satisfies SpecFields<Q_schema>),
    } as const satisfies MdModelClassSpec<Q_schema>)
}
