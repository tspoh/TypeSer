import minimumTemplateSource from "../../templates/demo_stock_document$minimum.tsdoc.json?raw";
import receiptTemplateSource from "../../templates/demo_stock_document$receipt.tsdoc.json?raw";
import expenseTemplateSource from "../../templates/demo_stock_document$expense.tsdoc.json?raw";
import transferTemplateSource from "../../templates/demo_stock_document$transfer.tsdoc.json?raw";
import auditTemplateSource from "../../templates/demo_stock_document$audit.tsdoc.json?raw";
import sku_stockTemplateSource from "../../templates/sku_stock.tsdoc.json?raw";

import {warehousePrint$} from "../../shared-ui/printing/warehouse-print";


/*<<MD*/
import {attr_memory, attr_ref, attr_ref_list, attr_scalar, attr_scalar_ref_union, attr_standard, attr_table, md_accumulation_register, md_blob, md_boolean, md_catalog, md_characteristic_type_plan, md_command, md_document, md_enum, md_independent_info_register, md_info_register, md_memory_object, md_memory_union, md_metadata, md_number, md_ref_union, md_scalar_ref_union, md_settings, md_string, md_style, md_subsystem, md_template, md_temporal, md_trigger, md_turnover_register, sys_any_scalar_ref_union, sys_attribute_use, sys_bool, sys_codes_series, sys_command_group, sys_command_parameter_usage_mode, sys_data_time, sys_field_indexing, sys_include_in_interface, sys_info_register_field_kind, sys_info_register_periodicity, sys_integer, sys_mime_type, sys_number_mode, sys_string, sys_string100, sys_string_mode, sys_temporal_kind, sys_timestamp, sys_trigger_type, ui_enum_folders_and_items} from "src/platform/metadata/metadata";
import type {CommandHandler$, CommandContext$} from "src/platform/metadata/metadata";
import type {Ref} from "src/platform/runtime/impl-ref";
import {sameRef$} from "src/platform/runtime/impl-ref";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {attr_type_list_wrapper} from "src/platform/metadata/tree-wrappers";
import {attr_list_wrapper, attr_table_wrapper} from "src/platform/metadata/tree-wrappers";
import type {Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import mdStyles$ from "./md-styles.module.css";

export type Configuration = typeof configuration
export class configuration extends md_metadata {
    static override get templates_$() { return {sku_stock_template$: sku_stock_template} as const }
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 201, description$: "Demo application — Demo application"} as const satisfies SpecStaticValues<Configuration>),
        children$: () => ([
            demo_subsystems,
            low_stock,
            sku_stock_template,
            demo_stock_quantity,
            demo_feat_decimal,
            demo_feat_ui_hours,
            demo_field_notes,
            demo_field_markdown,
            demo_field_short_text,
            demo_field_code,
            demo_attachment_name,
            demo_feat_ui_month,
            demo_feat_ui_date,
            demo_attachment_file,
            demo_attachment_owner,
            demo_feat_ui_action,
            demo_sku_property_value,
            demo_field_value,
            demo_stock_line,
            demo_stock_balance_row,
            demo_print_request,
            demo_print_line,
            demo_print_document,
            demo_print_batch,
            demo_stock_balance_input,
            demo_stock_balance_result,
            demo_stock_pack_input,
            demo_stock_pack_result,
            demo_link_input,
            demo_link_result,
            demo_feat_work_line,
            demo_feat_ledger_input,
            demo_feat_ledger_result,
            demo_feat_ui_step,
            demo_feat_workstream,
            demo_feat_release,
            demo_feat_ui_inspection,
            demo_feat_ui_review,
            demo_feat_ui_link,
            demo_feat_erp_line,
            demo_feat_cascade_line,
            demo_warehouse,
            demo_uom,
            demo_sku_kind,
            demo_sku_kind_property,
            demo_sku,
            demo_stock_access,
            demo_feature_ticket,
            app_user,
            demo_request,
            demo_attachment,
            demo_stock_document,
            demo_feat_work_entry,
            demo_stock_kind,
            demo_stock_pack_size,
            demo_feat_entry_kind,
            demo_request_state,
            demo_sku_property,
            demo_practice_settings,
            demo_feat_service_policy,
            demo_sku_minimum,
            demo_feat_tariff,
            demo_sku_value,
            app_web_socket,
            demo_sku_stock,
            demo_feat_capacity,
            demo_feat_time,
            trigger,
        ] satisfies SpecChildren<Configuration>),
    } as const satisfies MdModelClassSpec<Configuration>
}

export type Demo_subsystems = typeof demo_subsystems
export class demo_subsystems extends md_subsystem {
    declare static readonly warehouse$: demo_subsystems
    declare static readonly stock_documents$: demo_subsystems
    declare static readonly stock_catalogs$: demo_subsystems
    declare static readonly features$: demo_subsystems
    declare static readonly ledger$: demo_subsystems
    declare static readonly views$: demo_subsystems
    declare static readonly developer$: demo_subsystems
    declare static readonly security$: demo_subsystems
    declare static readonly model$: demo_subsystems
    declare static readonly forms$: demo_subsystems
    declare static readonly connections$: demo_subsystems
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2121, description$: "Demo sections"} as const satisfies SpecStaticValues<Demo_subsystems>),
        values$: () => ({warehouse$: {description$: "Warehouse", navigation_text$: "Inventory, documents, catalogs and stock balances"}, stock_documents$: {description$: "Documents", navigation_text$: "Posting, attachments, inventory close and printing", parent$: demo_subsystems.warehouse$}, stock_catalogs$: {description$: "Catalogs", navigation_text$: "SKUs, characteristics, attachments and permissions", parent$: demo_subsystems.warehouse$}, features$: {description$: "Platform features", navigation_text$: "Developer examples and source guides"}, ledger$: {description$: "Documents, registers & print", navigation_text$: "Follow a posted document into balances, turnovers, dated rates and a printable workbook.", parent$: demo_subsystems.features$}, views$: {description$: "Lists, queries & AI views", navigation_text$: "Page through large lists, group records and turn an instruction into checked view settings.", parent$: demo_subsystems.features$}, developer$: {description$: "Multi-site, MCP & real-time", navigation_text$: "Expose a warehouse portal, an MCP tool and a live notification from one configuration.", parent$: demo_subsystems.features$}, security$: {description$: "Access, RLS & files", navigation_text$: "Compare two managers, inspect folder grants and open files owned by a document.", parent$: demo_subsystems.features$}, model$: {description$: "Model, characteristics & PostgreSQL", navigation_text$: "Add a typed item property, inspect storage and reproduce a stale write.", parent$: demo_subsystems.features$}, forms$: {description$: "Managed forms, UX & maps", navigation_text$: "Edit union values, react to a field change, use a shortcut and locate a warehouse on a map.", parent$: demo_subsystems.features$}, connections$: {description$: "Integrations", navigation_text$: "Requests, OAuth and MCP Apps"}} as const satisfies SpecValues<Demo_subsystems>),
    } as const satisfies MdModelClassSpec<Demo_subsystems>
}

export type Low_stock = typeof low_stock
export class low_stock extends md_style {
    static spec_$: any = {
        staticFieldValues$: () => ({class_name$: mdStyles$.low_stock, code$: 3483} as const satisfies SpecStaticValues<Low_stock>),
    } as const satisfies MdModelClassSpec<Low_stock>
}

export type Sku_stock_template = typeof sku_stock_template
export class sku_stock_template extends md_template {
    static spec_$: any = {
        staticFieldValues$: () => ({read_type$: demo_sku, code$: 3480, description$: "SKU stock"} as const satisfies SpecStaticValues<Sku_stock_template>),
    } as const satisfies MdModelClassSpec<Sku_stock_template>
    static source$(): unknown {return JSON.parse(sku_stockTemplateSource)}
}

export type Demo_stock_quantity = typeof demo_stock_quantity
export class demo_stock_quantity extends md_number {
    static spec_$: any = {
        staticFieldValues$: () => ({digit_count$: 15, precision$: 3, code$: 3444, description$: "Stock quantity"} as const satisfies SpecStaticValues<Demo_stock_quantity>),
    } as const satisfies MdModelClassSpec<Demo_stock_quantity>
}

export type Demo_feat_decimal = typeof demo_feat_decimal
export class demo_feat_decimal extends md_number {
    static spec_$: any = {
        staticFieldValues$: () => ({digit_count$: 12, precision$: 2, code$: 2400, description$: "Hours and money"} as const satisfies SpecStaticValues<Demo_feat_decimal>),
    } as const satisfies MdModelClassSpec<Demo_feat_decimal>
}

export type Demo_feat_ui_hours = typeof demo_feat_ui_hours
export class demo_feat_ui_hours extends md_number {
    static spec_$: any = {
        staticFieldValues$: () => ({digit_count$: 6, precision$: 2, mode$: sys_number_mode.unsigned$, code$: 2200, description$: "Hours and rates"} as const satisfies SpecStaticValues<Demo_feat_ui_hours>),
    } as const satisfies MdModelClassSpec<Demo_feat_ui_hours>
}

export type Demo_field_notes = typeof demo_field_notes
export class demo_field_notes extends md_string {
    static spec_$: any = {
        staticFieldValues$: () => ({multi_line$: true, code$: 2098, description$: "Multiline text"} as const satisfies SpecStaticValues<Demo_field_notes>),
    } as const satisfies MdModelClassSpec<Demo_field_notes>
}

export type Demo_field_markdown = typeof demo_field_markdown
export class demo_field_markdown extends md_string {
    static spec_$: any = {
        staticFieldValues$: () => ({mode$: sys_string_mode.markdown$, code$: 3442, description$: "Markdown text"} as const satisfies SpecStaticValues<Demo_field_markdown>),
    } as const satisfies MdModelClassSpec<Demo_field_markdown>
}

export type Demo_field_short_text = typeof demo_field_short_text
export class demo_field_short_text extends md_string {
    static spec_$: any = {
        staticFieldValues$: () => ({length$: 12, code$: 2099, description$: "Short text (up to 12 characters)"} as const satisfies SpecStaticValues<Demo_field_short_text>),
    } as const satisfies MdModelClassSpec<Demo_field_short_text>
}

export type Demo_field_code = typeof demo_field_code
export class demo_field_code extends md_string {
    static spec_$: any = {
        staticFieldValues$: () => ({length$: 6, fixed_char$: "0", code$: 2100, description$: "Fixed code (6 characters)"} as const satisfies SpecStaticValues<Demo_field_code>),
    } as const satisfies MdModelClassSpec<Demo_field_code>
}

export type Demo_attachment_name = typeof demo_attachment_name
export class demo_attachment_name extends md_string {
    static spec_$: any = {
        staticFieldValues$: () => ({length$: 255, code$: 2115, description$: "File name"} as const satisfies SpecStaticValues<Demo_attachment_name>),
    } as const satisfies MdModelClassSpec<Demo_attachment_name>
}

export type Demo_feat_ui_month = typeof demo_feat_ui_month
export class demo_feat_ui_month extends md_temporal {
    static spec_$: any = {
        staticFieldValues$: () => ({mode$: sys_temporal_kind.month$, code$: 2201, description$: "Calendar month"} as const satisfies SpecStaticValues<Demo_feat_ui_month>),
    } as const satisfies MdModelClassSpec<Demo_feat_ui_month>
}

export type Demo_feat_ui_date = typeof demo_feat_ui_date
export class demo_feat_ui_date extends md_temporal {
    static spec_$: any = {
        staticFieldValues$: () => ({mode$: sys_temporal_kind.date$, code$: 2207, description$: "Calendar date"} as const satisfies SpecStaticValues<Demo_feat_ui_date>),
    } as const satisfies MdModelClassSpec<Demo_feat_ui_date>
}

export type Demo_attachment_file = typeof demo_attachment_file
export class demo_attachment_file extends md_blob {
    static spec_$: any = {
        staticFieldValues$: () => ({max_length$: 16777216, mime$: sys_mime_type.binary$, code$: 2109, description$: "Attachment file"} as const satisfies SpecStaticValues<Demo_attachment_file>),
    } as const satisfies MdModelClassSpec<Demo_attachment_file>
}

export type Demo_attachment_owner = typeof demo_attachment_owner
export class demo_attachment_owner extends md_ref_union {
    declare static types$: (typeof demo_stock_document | typeof demo_sku)
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2108, description$: "Attachment owner"} as const satisfies SpecStaticValues<Demo_attachment_owner>),
        types$: () => ([demo_stock_document, demo_sku] as const satisfies SpecTypes<Demo_attachment_owner>),
    } as const satisfies MdModelClassSpec<Demo_attachment_owner>
}

export type Demo_feat_ui_action = typeof demo_feat_ui_action
export class demo_feat_ui_action extends md_memory_union {
    declare static types$: (typeof demo_feat_ui_link | typeof demo_feat_ui_step)
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2205, description$: "Proposed action"} as const satisfies SpecStaticValues<Demo_feat_ui_action>),
        types$: () => ([demo_feat_ui_link, demo_feat_ui_step] as const satisfies SpecTypes<Demo_feat_ui_action>),
    } as const satisfies MdModelClassSpec<Demo_feat_ui_action>
}

export type Demo_sku_property_value = typeof demo_sku_property_value
export class demo_sku_property_value extends md_scalar_ref_union {
    declare static types$: (typeof sys_string | typeof sys_integer | typeof sys_bool)
    static spec_$: any = {
        staticFieldValues$: () => ({characteristic_string_types$: [], code$: 3445, description$: "Item property value"} as const satisfies SpecStaticValues<Demo_sku_property_value>),
        types$: () => ([sys_string, sys_integer, sys_bool] as const satisfies SpecTypes<Demo_sku_property_value>),
    } as const satisfies MdModelClassSpec<Demo_sku_property_value>
}

export type Demo_field_value = typeof demo_field_value
export class demo_field_value extends md_scalar_ref_union {
    declare static types$: (typeof sys_string | typeof sys_integer | typeof sys_bool | typeof demo_sku_kind)
    static spec_$: any = {
        staticFieldValues$: () => ({characteristic_string_types$: [demo_field_notes, demo_field_short_text, demo_field_code], code$: 2101, description$: "Property value"} as const satisfies SpecStaticValues<Demo_field_value>),
        types$: () => ([sys_string, sys_integer, sys_bool, demo_sku_kind] as const satisfies SpecTypes<Demo_field_value>),
    } as const satisfies MdModelClassSpec<Demo_field_value>
}

export type Demo_stock_line = typeof demo_stock_line
export class demo_stock_line extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare quantity$: number
    declare plan$: number
    declare actual$: number
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3455, description$: "Warehouse document line"} as const satisfies SpecStaticValues<Demo_stock_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU"}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 2, description$: "Quantity"}, plan$: {role: attr_scalar, type: demo_stock_quantity, code$: 3, description$: "Quantity plan"}, actual$: {role: attr_scalar, type: demo_stock_quantity, code$: 4, description$: "Quantity fact"}} as const satisfies SpecFields<Demo_stock_line>),
    } as const satisfies MdModelClassSpec<Demo_stock_line>
}

export type Demo_stock_balance_row = typeof demo_stock_balance_row
export class demo_stock_balance_row extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare sku_code$: number
    declare uom$: Ref<demo_uom>
    declare quantity$: number
    declare folder$: Ref<demo_sku>
    declare folder_row$: boolean
    declare minimum$: number
    declare has_minimum$: boolean
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3458, description$: "SKU stock row"} as const satisfies SpecStaticValues<Demo_stock_balance_row>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU"}, sku_code$: {role: attr_scalar, type: sys_integer, code$: 2, description$: "SKU code"}, uom$: {role: attr_ref, type: demo_uom, code$: 3, description$: "Unit of measure"}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 4, description$: "Stock"}, folder$: {role: attr_ref, type: demo_sku, code$: 5, description$: "Parent folder"}, folder_row$: {role: attr_scalar, type: sys_bool, code$: 6, description$: "Folder"}, minimum$: {role: attr_scalar, type: demo_stock_quantity, code$: 7, description$: "Minimum stock"}, has_minimum$: {role: attr_scalar, type: sys_bool, code$: 8, description$: "Minimum is set"}} as const satisfies SpecFields<Demo_stock_balance_row>),
    } as const satisfies MdModelClassSpec<Demo_stock_balance_row>
}

export type Demo_print_request = typeof demo_print_request
export class demo_print_request extends md_memory_object {
    declare documents$: attr_list_wrapper<typeof demo_stock_document>
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3472, description$: "Warehouse print request"} as const satisfies SpecStaticValues<Demo_print_request>),
        instanceFields$: () => ({documents$: {role: attr_ref_list, type: demo_stock_document, code$: 1}} as const satisfies SpecFields<Demo_print_request>),
    } as const satisfies MdModelClassSpec<Demo_print_request>
}

export type Demo_print_line = typeof demo_print_line
export class demo_print_line extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare sku_code$: number
    declare sku_name$: string
    declare unit$: string
    declare quantity$: number
    declare plan$: number
    declare actual$: number
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3473, description$: "Warehouse print line"} as const satisfies SpecStaticValues<Demo_print_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1}, sku_code$: {role: attr_scalar, type: sys_integer, code$: 2}, sku_name$: {role: attr_scalar, type: sys_string, code$: 3}, unit$: {role: attr_scalar, type: sys_string, code$: 4}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 5}, plan$: {role: attr_scalar, type: demo_stock_quantity, code$: 6}, actual$: {role: attr_scalar, type: demo_stock_quantity, code$: 7}} as const satisfies SpecFields<Demo_print_line>),
    } as const satisfies MdModelClassSpec<Demo_print_line>
}

export type Demo_print_document = typeof demo_print_document
export class demo_print_document extends md_memory_object {
    declare document_ref$: Ref<demo_stock_document>
    declare kind_name$: string
    declare number$: string
    declare date$: Date
    declare posted$: boolean
    declare warehouse_name$: string
    declare destination_name$: string
    declare lines$: attr_table_wrapper<demo_print_line>
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3474, description$: "Warehouse print document"} as const satisfies SpecStaticValues<Demo_print_document>),
        instanceFields$: () => ({document_ref$: {role: attr_ref, type: demo_stock_document, code$: 1}, kind_name$: {role: attr_scalar, type: sys_string, code$: 2}, number$: {role: attr_scalar, type: sys_string100, code$: 3}, date$: {role: attr_scalar, type: sys_data_time, code$: 4}, posted$: {role: attr_scalar, type: sys_bool, code$: 5}, warehouse_name$: {role: attr_scalar, type: sys_string, code$: 6}, destination_name$: {role: attr_scalar, type: sys_string, code$: 7}, lines$: {role: attr_table, type: demo_print_line, code$: 8}} as const satisfies SpecFields<Demo_print_document>),
    } as const satisfies MdModelClassSpec<Demo_print_document>
}

export type Demo_print_batch = typeof demo_print_batch
export class demo_print_batch extends md_memory_object {
    declare documents$: attr_table_wrapper<demo_print_document>
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3475, description$: "Warehouse print batch"} as const satisfies SpecStaticValues<Demo_print_batch>),
        instanceFields$: () => ({documents$: {role: attr_table, type: demo_print_document, code$: 1}} as const satisfies SpecFields<Demo_print_batch>),
    } as const satisfies MdModelClassSpec<Demo_print_batch>
}

export type Demo_stock_balance_input = typeof demo_stock_balance_input
export class demo_stock_balance_input extends md_memory_object {
    declare warehouse$: Ref<demo_warehouse>
    declare audit$: Ref<demo_stock_document>
    declare as_of$: Date
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3459, description$: "Stock selection"} as const satisfies SpecStaticValues<Demo_stock_balance_input>),
        instanceFields$: () => ({warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse"}, audit$: {role: attr_ref, type: demo_stock_document, code$: 2, description$: "Exclude this audit"}, as_of$: {role: attr_scalar, type: sys_timestamp, code$: 3, description$: "Balance at"}} as const satisfies SpecFields<Demo_stock_balance_input>),
    } as const satisfies MdModelClassSpec<Demo_stock_balance_input>
}

export type Demo_stock_balance_result = typeof demo_stock_balance_result
export class demo_stock_balance_result extends md_memory_object {
    declare rows$: attr_table_wrapper<demo_stock_balance_row>
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3460, description$: "Warehouse stock balances"} as const satisfies SpecStaticValues<Demo_stock_balance_result>),
        instanceFields$: () => ({rows$: {role: attr_table, type: demo_stock_balance_row, code$: 1, description$: "Stock"}} as const satisfies SpecFields<Demo_stock_balance_result>),
    } as const satisfies MdModelClassSpec<Demo_stock_balance_result>
}

export type Demo_stock_pack_input = typeof demo_stock_pack_input
export class demo_stock_pack_input extends md_memory_object {
    declare pack$: Ref<demo_stock_pack_size>
    declare restart_minimums$: boolean
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3469, description$: "Warehouse pack selection"} as const satisfies SpecStaticValues<Demo_stock_pack_input>),
        instanceFields$: () => ({pack$: {role: attr_ref, type: demo_stock_pack_size, code$: 1, description$: "Pack size"}, restart_minimums$: {role: attr_scalar, type: sys_bool, code$: 2, description$: "Rebuild minimum stock documents"}} as const satisfies SpecFields<Demo_stock_pack_input>),
    } as const satisfies MdModelClassSpec<Demo_stock_pack_input>
}

export type Demo_stock_pack_result = typeof demo_stock_pack_result
export class demo_stock_pack_result extends md_memory_object {
    declare small_kinds$: number
    declare large_kinds$: number
    declare documents$: number
    declare can_load$: boolean
    declare minimum_documents$: number
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3470, description$: "Warehouse pack progress"} as const satisfies SpecStaticValues<Demo_stock_pack_result>),
        instanceFields$: () => ({small_kinds$: {role: attr_scalar, type: sys_integer, code$: 1, description$: "Kinds with the small assortment"}, large_kinds$: {role: attr_scalar, type: sys_integer, code$: 2, description$: "Kinds with the full assortment"}, documents$: {role: attr_scalar, type: sys_integer, code$: 3, description$: "Documents loaded"}, can_load$: {role: attr_scalar, type: sys_bool, code$: 4, description$: "Can load a pack"}, minimum_documents$: {role: attr_scalar, type: sys_integer, code$: 5, description$: "Minimum stock documents loaded"}} as const satisfies SpecFields<Demo_stock_pack_result>),
    } as const satisfies MdModelClassSpec<Demo_stock_pack_result>
}

export type Demo_link_input = typeof demo_link_input
export class demo_link_input extends md_memory_object {
    declare key$: string
    declare text$: string
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2510, description$: "Example input"} as const satisfies SpecStaticValues<Demo_link_input>),
        instanceFields$: () => ({key$: {role: attr_scalar, type: sys_string100, code$: 1}, text$: {role: attr_scalar, type: sys_string, code$: 2}} as const satisfies SpecFields<Demo_link_input>),
    } as const satisfies MdModelClassSpec<Demo_link_input>
}

export type Demo_link_result = typeof demo_link_result
export class demo_link_result extends md_memory_object {
    declare message$: string
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2511, description$: "Example result"} as const satisfies SpecStaticValues<Demo_link_result>),
        instanceFields$: () => ({message$: {role: attr_scalar, type: sys_string, code$: 1}} as const satisfies SpecFields<Demo_link_result>),
    } as const satisfies MdModelClassSpec<Demo_link_result>
}

export type Demo_feat_work_line = typeof demo_feat_work_line
export class demo_feat_work_line extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare hours$: number
    declare rate$: number
    declare amount$: number
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2402, description$: "Work line"} as const satisfies SpecStaticValues<Demo_feat_work_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU"}, hours$: {role: attr_scalar, type: demo_feat_decimal, code$: 2, description$: "Hours"}, rate$: {role: attr_scalar, type: demo_feat_decimal, code$: 3, description$: "Hourly rate"}, amount$: {role: attr_scalar, type: demo_feat_decimal, code$: 4, description$: "Line amount"}} as const satisfies SpecFields<Demo_feat_work_line>),
    } as const satisfies MdModelClassSpec<Demo_feat_work_line>
}

export type Demo_feat_ledger_input = typeof demo_feat_ledger_input
export class demo_feat_ledger_input extends md_memory_object {
    declare warehouse$: Ref<demo_warehouse>
    declare begin$: Date
    declare end$: Date
    declare monthly$: boolean
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2407, description$: "Work report parameters"} as const satisfies SpecStaticValues<Demo_feat_ledger_input>),
        instanceFields$: () => ({warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse"}, begin$: {role: attr_scalar, type: sys_timestamp, code$: 2, description$: "Period start"}, end$: {role: attr_scalar, type: sys_timestamp, code$: 3, description$: "Period end"}, monthly$: {role: attr_scalar, type: sys_bool, code$: 4, description$: "Group by month"}} as const satisfies SpecFields<Demo_feat_ledger_input>),
    } as const satisfies MdModelClassSpec<Demo_feat_ledger_input>
}

export type Demo_feat_ledger_result = typeof demo_feat_ledger_result
export class demo_feat_ledger_result extends md_memory_object {
    declare balance$: number
    declare as_of$: number
    declare worked$: number
    declare buckets$: string
    declare previous$: string
    declare next$: string
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2408, description$: "Work report"} as const satisfies SpecStaticValues<Demo_feat_ledger_result>),
        instanceFields$: () => ({balance$: {role: attr_scalar, type: demo_feat_decimal, code$: 1, description$: "Current balance"}, as_of$: {role: attr_scalar, type: demo_feat_decimal, code$: 2, description$: "Balance at end"}, worked$: {role: attr_scalar, type: demo_feat_decimal, code$: 3, description$: "Hours in period"}, buckets$: {role: attr_scalar, type: sys_string, code$: 4, description$: "Hours by period and SKU"}, previous$: {role: attr_scalar, type: sys_string, code$: 5, description$: "Policy at or before end"}, next$: {role: attr_scalar, type: sys_string, code$: 6, description$: "Policy at or after end"}} as const satisfies SpecFields<Demo_feat_ledger_result>),
    } as const satisfies MdModelClassSpec<Demo_feat_ledger_result>
}

export type Demo_feat_ui_step = typeof demo_feat_ui_step
export class demo_feat_ui_step extends md_memory_object {
    declare summary$: string
    declare done$: boolean
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2202, description$: "Checklist step"} as const satisfies SpecStaticValues<Demo_feat_ui_step>),
        instanceFields$: () => ({summary$: {role: attr_scalar, type: sys_string100, code$: 1, description$: "Step"}, done$: {role: attr_scalar, type: sys_bool, code$: 2, description$: "Done"}} as const satisfies SpecFields<Demo_feat_ui_step>),
        static$: () => ({to_string$: value$ => (value$ as demo_feat_ui_step).summary$} as const satisfies SpecStatic<Demo_feat_ui_step>)
    } as const satisfies MdModelClassSpec<Demo_feat_ui_step>
}

export type Demo_feat_workstream = typeof demo_feat_workstream
export class demo_feat_workstream extends md_memory_object {
    declare name$: string
    declare owner$: string
    declare hours$: number
    declare checks$: attr_table_wrapper<demo_feat_ui_step>
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3495, description$: "Release workstream"} as const satisfies SpecStaticValues<Demo_feat_workstream>),
        instanceFields$: () => ({name$: {role: attr_scalar, type: sys_string100, code$: 1, description$: "Workstream"}, owner$: {role: attr_scalar, type: sys_string100, code$: 2, description$: "Owner"}, hours$: {role: attr_scalar, type: demo_feat_ui_hours, code$: 3, description$: "Hours"}, checks$: {role: attr_table, type: demo_feat_ui_step, code$: 4, description$: "Acceptance checks"}} as const satisfies SpecFields<Demo_feat_workstream>),
    } as const satisfies MdModelClassSpec<Demo_feat_workstream>
}

export type Demo_feat_release = typeof demo_feat_release
export class demo_feat_release extends md_memory_object {
    declare name$: string
    declare lead$: string
    declare workstreams$: attr_table_wrapper<demo_feat_workstream>
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3496, description$: "Release draft"} as const satisfies SpecStaticValues<Demo_feat_release>),
        instanceFields$: () => ({name$: {role: attr_scalar, type: sys_string100, code$: 1, description$: "Release"}, lead$: {role: attr_scalar, type: sys_string100, code$: 2, description$: "Lead"}, workstreams$: {role: attr_table, type: demo_feat_workstream, code$: 3, description$: "Workstreams"}} as const satisfies SpecFields<Demo_feat_release>),
    } as const satisfies MdModelClassSpec<Demo_feat_release>
}

export type Demo_feat_ui_inspection = typeof demo_feat_ui_inspection
export class demo_feat_ui_inspection extends md_memory_object {
    declare area$: string
    declare assignee$: string
    declare step$: demo_feat_ui_step
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2206, description$: "Inspection"} as const satisfies SpecStaticValues<Demo_feat_ui_inspection>),
        instanceFields$: () => ({area$: {role: attr_scalar, type: sys_string100, code$: 1, description$: "Work area"}, assignee$: {role: attr_scalar, type: sys_string100, code$: 2, description$: "Assigned to"}, step$: {role: attr_memory, type: demo_feat_ui_step, code$: 3, description$: "Checklist step"}} as const satisfies SpecFields<Demo_feat_ui_inspection>),
        static$: () => ({to_string$: value$ => (value$ as demo_feat_ui_inspection).area$} as const satisfies SpecStatic<Demo_feat_ui_inspection>)
    } as const satisfies MdModelClassSpec<Demo_feat_ui_inspection>
}

export type Demo_feat_ui_review = typeof demo_feat_ui_review
export class demo_feat_ui_review extends md_memory_object {
    declare reviewer$: string
    declare month$: Date
    declare inspection$: demo_feat_ui_inspection
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2203, description$: "Review sign-off"} as const satisfies SpecStaticValues<Demo_feat_ui_review>),
        instanceFields$: () => ({reviewer$: {role: attr_scalar, type: sys_string100, code$: 1, description$: "Reviewer"}, month$: {role: attr_scalar, type: demo_feat_ui_month, code$: 2, description$: "Review month"}, inspection$: {role: attr_memory, type: demo_feat_ui_inspection, code$: 3, description$: "Inspection"}} as const satisfies SpecFields<Demo_feat_ui_review>),
    } as const satisfies MdModelClassSpec<Demo_feat_ui_review>
}

export type Demo_feat_ui_link = typeof demo_feat_ui_link
export class demo_feat_ui_link extends md_memory_object {
    declare sku$: Ref<demo_sku>
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2204, description$: "Link SKU"} as const satisfies SpecStaticValues<Demo_feat_ui_link>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "Existing SKU"}} as const satisfies SpecFields<Demo_feat_ui_link>),
    } as const satisfies MdModelClassSpec<Demo_feat_ui_link>
}

export type Demo_feat_erp_line = typeof demo_feat_erp_line
export class demo_feat_erp_line extends md_memory_object {
    declare sku$: string
    declare secret$: string
    declare zone$: string
    declare note$: string
    declare delta$: number
    declare balance$: number
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3497, description$: "ERP variance row"} as const satisfies SpecStaticValues<Demo_feat_erp_line>),
        instanceFields$: () => ({sku$: {role: attr_scalar, type: sys_string100, code$: 1, description$: "SKU"}, secret$: {role: attr_scalar, type: sys_string100, code$: 2, description$: "Lot key"}, zone$: {role: attr_scalar, type: sys_string100, code$: 3, description$: "Storage zone"}, note$: {role: attr_scalar, type: sys_string100, code$: 4, description$: "Inspection note"}, delta$: {role: attr_scalar, type: demo_feat_decimal, code$: 5, description$: "Variance"}, balance$: {role: attr_scalar, type: demo_feat_decimal, code$: 6, description$: "Balance"}} as const satisfies SpecFields<Demo_feat_erp_line>),
    } as const satisfies MdModelClassSpec<Demo_feat_erp_line>
}

export type Demo_feat_cascade_line = typeof demo_feat_cascade_line
export class demo_feat_cascade_line extends md_memory_object {
    declare label$: string
    declare cleared_sku$: Ref<demo_sku>
    declare kept_sku$: Ref<demo_sku>
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3498, description$: "Cascade choice line"} as const satisfies SpecStaticValues<Demo_feat_cascade_line>),
        instanceFields$: () => ({label$: {role: attr_scalar, type: sys_string100, code$: 1, description$: "Line"}, cleared_sku$: {role: attr_ref, type: demo_sku, code$: 2, description$: "Cleared on kind change"}, kept_sku$: {role: attr_ref, type: demo_sku, code$: 3, description$: "Kept on kind change"}} as const satisfies SpecFields<Demo_feat_cascade_line>),
    } as const satisfies MdModelClassSpec<Demo_feat_cascade_line>
}

export type Demo_warehouse = typeof demo_warehouse
export class demo_warehouse extends md_catalog {
    declare description$: string
    declare code$: string
    declare parent$: Ref<demo_warehouse>
    declare is_group$: boolean
    declare is_deleted$: boolean
    declare public$: boolean
    declare static readonly operations$: demo_warehouse
    declare static readonly north$: demo_warehouse
    declare static readonly south$: demo_warehouse
    declare static readonly west$: demo_warehouse
    declare static readonly east$: demo_warehouse
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, auto_numbering$: false, check_unique$: false, route_path$: "warehouses", navigation_text$: "Warehouse folder hierarchy, public and private locations", code$: 3446, description$: "Warehouses"} as const satisfies SpecStaticValues<Demo_warehouse>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Warehouse or department", included_in_representation$: true}, code$: {role: attr_standard, type: sys_string100, description$: "Document prefix", indexing$: sys_field_indexing.yes$, included_in_search_representation$: true}, parent$: {role: attr_standard, type: demo_warehouse, description$: "Department"}, is_group$: {role: attr_standard, type: sys_bool, description$: "Department folder"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, public$: {role: attr_scalar, type: sys_bool, code$: 1, description$: "Public warehouse", use_for$: sys_attribute_use.for_folder_and_item$}} as const satisfies SpecFields<Demo_warehouse>),
        values$: () => ({operations$: {ref$: 1}, north$: {ref$: 2}, south$: {ref$: 3}, west$: {ref$: 4}, east$: {ref$: 5}} as const satisfies SpecValues<Demo_warehouse>),
    } as const satisfies MdModelClassSpec<Demo_warehouse>
}

export type Demo_uom = typeof demo_uom
export class demo_uom extends md_catalog {
    declare description$: string
    declare code$: string
    declare is_deleted$: boolean
    declare static readonly kg$: demo_uom
    declare static readonly box$: demo_uom
    declare static readonly piece$: demo_uom
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, auto_numbering$: false, route_path$: "units-of-measure", navigation_text$: "Units and typed SKU references", code$: 3447, description$: "Units of measure"} as const satisfies SpecStaticValues<Demo_uom>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Unit of measure", included_in_representation$: true}, code$: {role: attr_standard, type: sys_string100, description$: "Symbol", indexing$: sys_field_indexing.yes$, included_in_search_representation$: true}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}} as const satisfies SpecFields<Demo_uom>),
        values$: () => ({kg$: {ref$: 1}, box$: {ref$: 2}, piece$: {ref$: 3}} as const satisfies SpecValues<Demo_uom>),
    } as const satisfies MdModelClassSpec<Demo_uom>
}

export type Demo_sku_kind = typeof demo_sku_kind
export class demo_sku_kind extends md_catalog {
    declare description$: string
    declare static readonly ingredient$: demo_sku_kind
    declare static readonly product$: demo_sku_kind
    declare static readonly material$: demo_sku_kind
    declare static readonly good$: demo_sku_kind
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, route_path$: "item-kinds", navigation_text$: "Item classification, properties by kind", code$: 3448, description$: "Item kinds"} as const satisfies SpecStaticValues<Demo_sku_kind>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Item kind", included_in_representation$: true}} as const satisfies SpecFields<Demo_sku_kind>),
        values$: () => ({ingredient$: {ref$: 1}, product$: {ref$: 2}, material$: {ref$: 3}, good$: {ref$: 4}} as const satisfies SpecValues<Demo_sku_kind>),
    } as const satisfies MdModelClassSpec<Demo_sku_kind>
}

export type Demo_sku_kind_property = typeof demo_sku_kind_property
export class demo_sku_kind_property extends md_catalog {
    declare description$: string
    declare owner$: Ref<demo_sku_kind>
    declare property$: Ref<demo_sku_property>
    declare static readonly ingredient_life$: demo_sku_kind_property
    declare static readonly product_origin$: demo_sku_kind_property
    declare static readonly product_organic$: demo_sku_kind_property
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, route_path$: "item-kind-properties", navigation_text$: "Item kind membership, reference picker", code$: 3450, description$: "Properties by item kind"} as const satisfies SpecStaticValues<Demo_sku_kind_property>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Assignment name", included_in_representation$: true}, owner$: {role: attr_standard, type: demo_sku_kind, description$: "Item kind"}, property$: {role: attr_ref, type: demo_sku_property, code$: 1, description$: "Property"}} as const satisfies SpecFields<Demo_sku_kind_property>),
        values$: () => ({ingredient_life$: {ref$: 1}, product_origin$: {ref$: 2}, product_organic$: {ref$: 3}} as const satisfies SpecValues<Demo_sku_kind_property>),
        static$: () => ({default_list_group_fields_$: () => [demo_sku_kind_property.fields_$.owner$]} as const satisfies SpecStatic<Demo_sku_kind_property>)
    } as const satisfies MdModelClassSpec<Demo_sku_kind_property>
}

export type Demo_sku = typeof demo_sku
export class demo_sku extends md_catalog {
    declare description$: string
    declare code$: number
    declare parent$: Ref<demo_sku>
    declare is_group$: boolean
    declare is_deleted$: boolean
    declare kind$: Ref<demo_sku_kind>
    declare uom$: Ref<demo_uom>
    declare static readonly pantry$: demo_sku
    declare static readonly supplies$: demo_sku
    declare static readonly oats$: demo_sku
    declare static readonly tea$: demo_sku
    declare static readonly carton$: demo_sku
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "SKU", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, characteristic_columns$: true, route_path$: "items", navigation_text$: "Hierarchy groups and items, runtime characteristics, tree filter", code$: 3451, description$: "Items (SKUs)"} as const satisfies SpecStaticValues<Demo_sku>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Item name", included_in_representation$: true}, code$: {role: attr_standard, type: sys_integer, description$: "SKU code"}, parent$: {role: attr_standard, type: demo_sku, description$: "Item folder"}, is_group$: {role: attr_standard, type: sys_bool, description$: "Folder"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, kind$: {role: attr_ref, type: demo_sku_kind, code$: 1, description$: "Item kind"}, uom$: {role: attr_ref, type: demo_uom, code$: 2, description$: "Unit of measure"}} as const satisfies SpecFields<Demo_sku>),
        values$: () => ({pantry$: {ref$: 1}, supplies$: {ref$: 2}, oats$: {ref$: 3}, tea$: {ref$: 4}, carton$: {ref$: 5}} as const satisfies SpecValues<Demo_sku>),
    } as const satisfies MdModelClassSpec<Demo_sku>
}

export type Demo_stock_access = typeof demo_stock_access
export class demo_stock_access extends md_catalog {
    declare description$: string
    declare account$: Ref<app_user>
    declare catalogs$: boolean
    declare documents$: boolean
    declare group$: boolean
    declare members$: attr_list_wrapper<typeof app_user>
    declare warehouses$: attr_list_wrapper<typeof demo_warehouse>
    declare all_warehouses$: boolean
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, route_path$: "warehouse-access", navigation_text$: "PostgreSQL RLS, folder grants, live capabilities", code$: 3453, description$: "Warehouse access"} as const satisfies SpecStaticValues<Demo_stock_access>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Account or group", included_in_representation$: true}, account$: {role: attr_ref, type: app_user, code$: 1, description$: "Account"}, catalogs$: {role: attr_scalar, type: sys_bool, code$: 2, description$: "Edit warehouse catalogs"}, documents$: {role: attr_scalar, type: sys_bool, code$: 3, description$: "Edit warehouse documents"}, group$: {role: attr_scalar, type: sys_bool, code$: 4, description$: "Access group"}, members$: {role: attr_ref_list, type: app_user, code$: 5, description$: "Group members"}, warehouses$: {role: attr_ref_list, type: demo_warehouse, code$: 6, description$: "Warehouses and folders", choice_folders_and_items$: ui_enum_folders_and_items.folders_and_items$}, all_warehouses$: {role: attr_scalar, type: sys_bool, code$: 7, description$: "Access all warehouses"}} as const satisfies SpecFields<Demo_stock_access>),
    } as const satisfies MdModelClassSpec<Demo_stock_access>
}

export type Demo_feature_ticket = typeof demo_feature_ticket
export class demo_feature_ticket extends md_catalog {
    declare description$: string
    declare code$: number
    declare owner$: Ref<demo_warehouse>
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, codes_series$: sys_codes_series.within_owner$, code$: 2122, description$: "Practice tickets"} as const satisfies SpecStaticValues<Demo_feature_ticket>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Summary", indexing$: sys_field_indexing.yes$, included_in_representation$: true}, code$: {role: attr_standard, type: sys_integer, description$: "Ticket number"}, owner$: {role: attr_standard, type: demo_warehouse, description$: "Warehouse"}} as const satisfies SpecFields<Demo_feature_ticket>),
    } as const satisfies MdModelClassSpec<Demo_feature_ticket>
}

export type App_user = typeof app_user
export class app_user extends md_catalog {
    declare description$: string
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, code$: 1, description$: "Application user"} as const satisfies SpecStaticValues<App_user>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<App_user>),
    } as const satisfies MdModelClassSpec<App_user>
}

export type Demo_request = typeof demo_request
export class demo_request extends md_catalog {
    declare description$: string
    declare state$: Ref<demo_request_state>
    declare requested_by$: Ref<app_user>
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Request", list_presentation$: "Requests", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.connections$, route_path$: "requests", navigation_text$: "Idempotent requests, OAuth and MCP widget", code$: 206, description$: "Requests"} as const satisfies SpecStaticValues<Demo_request>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Title", included_in_representation$: true}, state$: {role: attr_ref, type: demo_request_state, code$: 1, description$: "Status", default_value$: sys_any_scalar_ref_union.adjust_value$(demo_request_state.new$.ref$)}, requested_by$: {role: attr_ref, type: app_user, code$: 2, description$: "Requested by"}} as const satisfies SpecFields<Demo_request>),
    } as const satisfies MdModelClassSpec<Demo_request>
}

export type Demo_attachment = typeof demo_attachment
export class demo_attachment extends md_catalog {
    declare description$: string
    declare owner$: RU<typeof demo_attachment_owner>
    declare file$: BL
    declare file_name$: string
    declare created_by$: Ref<app_user>
    declare created_at$: Date
    declare updated_by$: Ref<app_user>
    declare updated_at$: Date
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Attachment", list_presentation$: "Attachments", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, route_path$: "attachments", navigation_text$: "Typed BLOB storage, PDF and image preview, reference union owner, inherited RLS", code$: 2110, description$: "Attachments"} as const satisfies SpecStaticValues<Demo_attachment>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Name", included_in_representation$: true}, owner$: {role: attr_standard, type: demo_attachment_owner, description$: "Attached to"}, file$: {role: attr_scalar, type: demo_attachment_file, code$: 1, description$: "File"}, file_name$: {role: attr_scalar, type: demo_attachment_name, code$: 6, description$: "File name"}, created_by$: {role: attr_ref, type: app_user, code$: 2, description$: "Added by"}, created_at$: {role: attr_scalar, type: sys_timestamp, code$: 3, description$: "Added at"}, updated_by$: {role: attr_ref, type: app_user, code$: 4, description$: "Last changed by"}, updated_at$: {role: attr_scalar, type: sys_timestamp, code$: 5, description$: "Last changed at"}} as const satisfies SpecFields<Demo_attachment>),
    } as const satisfies MdModelClassSpec<Demo_attachment>
}

export type Demo_stock_document$print = typeof demo_stock_document$print
export class demo_stock_document$print extends md_command {
    declare static readonly parameter_types$: attr_type_list_wrapper<typeof demo_stock_document>
    declare static readonly parameter_usage_mode$: typeof sys_command_parameter_usage_mode.multi_row$
    static spec_$: any = {
        staticFieldValues$: () => ({group$: sys_command_group.print$, parameter_types$: [demo_stock_document], parameter_usage_mode$: sys_command_parameter_usage_mode.multi_row$, code$: 3481, description$: "Warehouse document"} as const satisfies SpecStaticValues<Demo_stock_document$print>),
    } as const satisfies MdModelClassSpec<Demo_stock_document$print>
    static templateForKind$(kind: string | demo_stock_document["kind$"]) {
        const templates = demo_stock_document.templates_$
        const bindings = [
            ["receipt$", demo_stock_kind.receipt$, templates.receipt$],
            ["expense$", demo_stock_kind.expense$, templates.expense$],
            ["transfer$", demo_stock_kind.transfer$, templates.transfer$],
            ["audit$", demo_stock_kind.audit$, templates.audit$],
            ["minimum$", demo_stock_kind.minimum$, templates.minimum$],
        ] as const
        return bindings.find(([name, ref]) => typeof kind === "string" ? kind === name : sameRef$(kind, ref))?.[2]
    }
    static title_for$(ctx: CommandContext$) {
        const object=ctx.form$.parameters$.main$
        const titles: Record<string,string>={"goods-receipts":"Goods receipt note","goods-expenses":"Goods issue note","warehouse-transfers":"Warehouse transfer note","warehouse-audits":"Warehouse audit sheet","minimum-stock-levels":"Minimum stock levels"}
        return object instanceof demo_stock_document ? demo_stock_document$print.templateForKind$(object.kind$)?.description$ ?? "Warehouse document" : titles[ctx.form$.form_class_$.route_path$] ?? "Warehouse documents"
    }
    static execute$: CommandHandler$<typeof demo_stock_document$print> = (refs,ctx) => warehousePrint$(refs,ctx.form$,demo_print_request,trigger.demo_stock_print$,demo_stock_document$print.templateForKind$)
}

export type Demo_stock_document$receipt = typeof demo_stock_document$receipt
export class demo_stock_document$receipt extends md_template {
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3476, description$: "Goods receipt note"} as const satisfies SpecStaticValues<Demo_stock_document$receipt>),
    } as const satisfies MdModelClassSpec<Demo_stock_document$receipt>
    static source$(): unknown {return JSON.parse(receiptTemplateSource)}
}

export type Demo_stock_document$expense = typeof demo_stock_document$expense
export class demo_stock_document$expense extends md_template {
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3477, description$: "Goods issue note"} as const satisfies SpecStaticValues<Demo_stock_document$expense>),
    } as const satisfies MdModelClassSpec<Demo_stock_document$expense>
    static source$(): unknown {return JSON.parse(expenseTemplateSource)}
}

export type Demo_stock_document$transfer = typeof demo_stock_document$transfer
export class demo_stock_document$transfer extends md_template {
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3478, description$: "Warehouse transfer note"} as const satisfies SpecStaticValues<Demo_stock_document$transfer>),
    } as const satisfies MdModelClassSpec<Demo_stock_document$transfer>
    static source$(): unknown {return JSON.parse(transferTemplateSource)}
}

export type Demo_stock_document$audit = typeof demo_stock_document$audit
export class demo_stock_document$audit extends md_template {
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3479, description$: "Warehouse audit sheet"} as const satisfies SpecStaticValues<Demo_stock_document$audit>),
    } as const satisfies MdModelClassSpec<Demo_stock_document$audit>
    static source$(): unknown {return JSON.parse(auditTemplateSource)}
}

export type Demo_stock_document$minimum = typeof demo_stock_document$minimum
export class demo_stock_document$minimum extends md_template {
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3482, description$: "Goods minimum note"} as const satisfies SpecStaticValues<Demo_stock_document$minimum>),
    } as const satisfies MdModelClassSpec<Demo_stock_document$minimum>
    static source$(): unknown {return JSON.parse(minimumTemplateSource)}
}

export type Demo_stock_document = typeof demo_stock_document
export class demo_stock_document extends md_document {
    static override get templates_$() { return {receipt$: demo_stock_document$receipt, expense$: demo_stock_document$expense, transfer$: demo_stock_document$transfer, audit$: demo_stock_document$audit, minimum$: demo_stock_document$minimum} as const }
    declare code$: string
    declare date$: Date
    declare is_deleted$: boolean
    declare kind$: Ref<demo_stock_kind>
    declare warehouse$: Ref<demo_warehouse>
    declare destination$: Ref<demo_warehouse>
    declare posted$: boolean
    declare lines$: attr_table_wrapper<demo_stock_line>
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, route_path$: "warehouse-documents", code$: 3456, description$: "Warehouse document"} as const satisfies SpecStaticValues<Demo_stock_document>),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_string100, description$: "Document number"}, date$: {role: attr_standard, type: sys_data_time, description$: "Date"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, kind$: {role: attr_ref, type: demo_stock_kind, code$: 1, description$: "Document type"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 2, description$: "Warehouse"}, destination$: {role: attr_ref, type: demo_warehouse, code$: 3, description$: "To warehouse"}, posted$: {role: attr_scalar, type: sys_bool, code$: 4, description$: "Posted"}, lines$: {role: attr_table, type: demo_stock_line, code$: 5, description$: "Items"}} as const satisfies SpecFields<Demo_stock_document>),
        children$: () => ([
            demo_stock_document$print,
            demo_stock_document$receipt,
            demo_stock_document$expense,
            demo_stock_document$transfer,
            demo_stock_document$audit,
            demo_stock_document$minimum,
        ] satisfies SpecChildren<Demo_stock_document>),
    } as const satisfies MdModelClassSpec<Demo_stock_document>
}

export type Demo_feat_work_entry = typeof demo_feat_work_entry
export class demo_feat_work_entry extends md_document {
    declare code$: number
    declare date$: Date
    declare warehouse$: Ref<demo_warehouse>
    declare author$: Ref<app_user>
    declare kind$: Ref<demo_feat_entry_kind>
    declare lines$: attr_table_wrapper<demo_feat_work_line>
    declare target$: number
    declare total_hours$: number
    declare total_amount$: number
    declare posted$: boolean
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, route_path$: "work-entries", code$: 2403, description$: "Work entry"} as const satisfies SpecStaticValues<Demo_feat_work_entry>),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_integer}, date$: {role: attr_standard, type: sys_data_time}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse"}, author$: {role: attr_ref, type: app_user, code$: 2, description$: "Recorded by"}, kind$: {role: attr_ref, type: demo_feat_entry_kind, code$: 3, description$: "Entry type"}, lines$: {role: attr_table, type: demo_feat_work_line, code$: 4, description$: "Lines"}, target$: {role: attr_scalar, type: demo_feat_decimal, code$: 5, description$: "Response target (hours)"}, total_hours$: {role: attr_scalar, type: demo_feat_decimal, code$: 6, description$: "Total hours"}, total_amount$: {role: attr_scalar, type: demo_feat_decimal, code$: 7, description$: "Total amount"}, posted$: {role: attr_scalar, type: sys_bool, code$: 8, description$: "Posted"}} as const satisfies SpecFields<Demo_feat_work_entry>),
    } as const satisfies MdModelClassSpec<Demo_feat_work_entry>
}

export type Demo_stock_kind = typeof demo_stock_kind
export class demo_stock_kind extends md_enum {
    declare description$: string
    declare static readonly receipt$: demo_stock_kind
    declare static readonly expense$: demo_stock_kind
    declare static readonly transfer$: demo_stock_kind
    declare static readonly audit$: demo_stock_kind
    declare static readonly minimum$: demo_stock_kind
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3454, description$: "Warehouse document type"} as const satisfies SpecStaticValues<Demo_stock_kind>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<Demo_stock_kind>),
        values$: () => ({receipt$: {ref$: 1, description$: "Goods receipt"}, expense$: {ref$: 2, description$: "Goods expense"}, transfer$: {ref$: 3, description$: "Transfer between warehouses"}, audit$: {ref$: 4, description$: "Warehouse audit"}, minimum$: {ref$: 5, description$: "Minimum stock level"}} as const satisfies SpecValues<Demo_stock_kind>),
    } as const satisfies MdModelClassSpec<Demo_stock_kind>
}

export type Demo_stock_pack_size = typeof demo_stock_pack_size
export class demo_stock_pack_size extends md_enum {
    declare description$: string
    declare static readonly small$: demo_stock_pack_size
    declare static readonly large$: demo_stock_pack_size
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3468, description$: "Warehouse demo pack"} as const satisfies SpecStaticValues<Demo_stock_pack_size>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<Demo_stock_pack_size>),
        values$: () => ({small$: {ref$: 1, description$: "Small pack"}, large$: {ref$: 2, description$: "Large pack"}} as const satisfies SpecValues<Demo_stock_pack_size>),
    } as const satisfies MdModelClassSpec<Demo_stock_pack_size>
}

export type Demo_feat_entry_kind = typeof demo_feat_entry_kind
export class demo_feat_entry_kind extends md_enum {
    declare description$: string
    declare static readonly allocation$: demo_feat_entry_kind
    declare static readonly work$: demo_feat_entry_kind
    declare static readonly policy$: demo_feat_entry_kind
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2401, description$: "Work entry type"} as const satisfies SpecStaticValues<Demo_feat_entry_kind>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<Demo_feat_entry_kind>),
        values$: () => ({allocation$: {ref$: 1, description$: "Allocate capacity"}, work$: {ref$: 2, description$: "Log time"}, policy$: {ref$: 3, description$: "Change service target"}} as const satisfies SpecValues<Demo_feat_entry_kind>),
    } as const satisfies MdModelClassSpec<Demo_feat_entry_kind>
}

export type Demo_request_state = typeof demo_request_state
export class demo_request_state extends md_enum {
    declare description$: string
    declare static readonly new$: demo_request_state
    declare static readonly in_progress$: demo_request_state
    declare static readonly resolved$: demo_request_state
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 205, description$: "Request status"} as const satisfies SpecStaticValues<Demo_request_state>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<Demo_request_state>),
        values$: () => ({new$: {ref$: 1, description$: "New"}, in_progress$: {ref$: 2, description$: "In progress"}, resolved$: {ref$: 3, description$: "Resolved"}} as const satisfies SpecValues<Demo_request_state>),
    } as const satisfies MdModelClassSpec<Demo_request_state>
}

export type Demo_sku_property = typeof demo_sku_property
export class demo_sku_property extends md_characteristic_type_plan {
    declare description$: string
    declare type$: typeof sys_string | typeof sys_integer | typeof sys_bool
    declare static readonly shelf_life$: demo_sku_property
    declare static readonly origin$: demo_sku_property
    declare static readonly organic$: demo_sku_property
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, route_path$: "item-properties", navigation_text$: "Runtime characteristics, typed property definitions", code$: 3449, description$: "Item properties"} as const satisfies SpecStaticValues<Demo_sku_property>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Property", included_in_representation$: true}, type$: {role: attr_standard, type: demo_sku_property_value, description$: "Value type"}} as const satisfies SpecFields<Demo_sku_property>),
        values$: () => ({shelf_life$: {ref$: 1}, origin$: {ref$: 2}, organic$: {ref$: 3}} as const satisfies SpecValues<Demo_sku_property>),
    } as const satisfies MdModelClassSpec<Demo_sku_property>
}

export type Demo_practice_settings = typeof demo_practice_settings
export class demo_practice_settings extends md_settings {
    declare work_hours$: number
    declare horizon_days$: number
    declare static readonly value$: demo_practice_settings
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2632, description$: "Practice settings"} as const satisfies SpecStaticValues<Demo_practice_settings>),
        instanceFields$: () => ({work_hours$: {role: attr_scalar, type: sys_integer, code$: 1, description$: "Default work hours"}, horizon_days$: {role: attr_scalar, type: sys_integer, code$: 2, description$: "Planning horizon in days"}} as const satisfies SpecFields<Demo_practice_settings>),
        values$: () => ({value$: {ref$: 1}} as const satisfies SpecValues<Demo_practice_settings>),
    } as const satisfies MdModelClassSpec<Demo_practice_settings>
}

export type Demo_feat_service_policy = typeof demo_feat_service_policy
export class demo_feat_service_policy extends md_info_register {
    declare active$: boolean
    declare rn$: number
    declare period$: Date
    declare recorder$: Ref<demo_feat_work_entry>
    declare warehouse$: Ref<demo_warehouse>
    declare author$: Ref<app_user>
    declare target$: number
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "-", periodicity$: sys_info_register_periodicity.recorder_position$, enable_totals_slice_first$: true, enable_totals_slice_last$: true, code$: 2406, description$: "Dated service targets"} as const satisfies SpecStaticValues<Demo_feat_service_policy>),
        instanceFields$: () => ({active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer}, period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: demo_feat_work_entry}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse", info_register_kind$: sys_info_register_field_kind.dimension$}, author$: {role: attr_ref, type: app_user, code$: 2, description$: "Person", info_register_kind$: sys_info_register_field_kind.dimension$}, target$: {role: attr_scalar, type: demo_feat_decimal, code$: 3, description$: "Response target", info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<Demo_feat_service_policy>),
    } as const satisfies MdModelClassSpec<Demo_feat_service_policy>
}

export type Demo_sku_minimum = typeof demo_sku_minimum
export class demo_sku_minimum extends md_info_register {
    declare active$: boolean
    declare rn$: number
    declare period$: Date
    declare recorder$: Ref<demo_stock_document>
    declare warehouse$: Ref<demo_warehouse>
    declare sku$: Ref<demo_sku>
    declare minimum$: number
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "-", periodicity$: sys_info_register_periodicity.day$, enable_totals_slice_last$: true, code$: 3484, description$: "Minimum stock by warehouse and SKU"} as const satisfies SpecStaticValues<Demo_sku_minimum>),
        instanceFields$: () => ({active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer}, period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: demo_stock_document}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse", info_register_kind$: sys_info_register_field_kind.dimension$}, sku$: {role: attr_ref, type: demo_sku, code$: 2, description$: "SKU", info_register_kind$: sys_info_register_field_kind.dimension$}, minimum$: {role: attr_scalar, type: demo_stock_quantity, code$: 3, description$: "Minimum stock", info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<Demo_sku_minimum>),
    } as const satisfies MdModelClassSpec<Demo_sku_minimum>
}

export type Demo_feat_tariff = typeof demo_feat_tariff
export class demo_feat_tariff extends md_independent_info_register {
    declare period$: Date
    declare warehouse$: Ref<demo_warehouse>
    declare rate$: number
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "storage-tariffs", include_in_interface$: sys_include_in_interface.route_only$, periodicity$: sys_info_register_periodicity.day$, enable_totals_slice_first$: true, enable_totals_slice_last$: true, code$: 3492, description$: "Daily storage rates"} as const satisfies SpecStaticValues<Demo_feat_tariff>),
        instanceFields$: () => ({period$: {role: attr_standard, type: sys_timestamp, description$: "Effective day"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse", info_register_kind$: sys_info_register_field_kind.dimension$}, rate$: {role: attr_scalar, type: demo_feat_ui_hours, code$: 2, description$: "Rate per pallet per day", info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<Demo_feat_tariff>),
    } as const satisfies MdModelClassSpec<Demo_feat_tariff>
}

export type Demo_sku_value = typeof demo_sku_value
export class demo_sku_value extends md_independent_info_register {
    declare sku$: Ref<demo_sku>
    declare property$: Ref<demo_sku_property>
    declare value$: U<typeof demo_sku_property_value>
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "sku-property-values", include_in_interface$: sys_include_in_interface.no$, code$: 3452, description$: "Item property values"} as const satisfies SpecStaticValues<Demo_sku_value>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU", info_register_kind$: sys_info_register_field_kind.dimension$}, property$: {role: attr_ref, type: demo_sku_property, code$: 2, description$: "Property", info_register_kind$: sys_info_register_field_kind.dimension$}, value$: {role: attr_scalar_ref_union, type: demo_sku_property_value, code$: 3, description$: "Value", info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<Demo_sku_value>),
    } as const satisfies MdModelClassSpec<Demo_sku_value>
    static readonly characteristic_editor_$ = () => ({property$: demo_sku_value.fields_$.property$, value$: demo_sku_value.fields_$.value$})
}

export type App_web_socket = typeof app_web_socket
export class app_web_socket extends md_independent_info_register {
    declare user$: Ref<app_user>
    declare message_id$: string
    declare text$: string
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "-", include_in_interface$: sys_include_in_interface.no$, code$: 2512, description$: "Personal notifications"} as const satisfies SpecStaticValues<App_web_socket>),
        instanceFields$: () => ({user$: {role: attr_ref, type: app_user, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$}, message_id$: {role: attr_scalar, type: sys_string100, code$: 2, info_register_kind$: sys_info_register_field_kind.dimension$}, text$: {role: attr_scalar, type: sys_string100, code$: 3, info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<App_web_socket>),
    } as const satisfies MdModelClassSpec<App_web_socket>
}

export type Demo_sku_stock = typeof demo_sku_stock
export class demo_sku_stock extends md_accumulation_register {
    declare is_debit$: boolean
    declare active$: boolean
    declare rn$: number
    declare period$: Date
    declare recorder$: Ref<demo_stock_document>
    declare warehouse$: Ref<demo_warehouse>
    declare sku$: Ref<demo_sku>
    declare quantity$: number
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "stock-movements", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.warehouse$, navigation_text$: "Accumulation register ledger, recorder drill-down", code$: 3457, description$: "Stock movements"} as const satisfies SpecStaticValues<Demo_sku_stock>),
        instanceFields$: () => ({is_debit$: {role: attr_standard, type: md_boolean}, active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer}, period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: demo_stock_document, description$: "Document"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse", info_register_kind$: sys_info_register_field_kind.dimension$}, sku$: {role: attr_ref, type: demo_sku, code$: 2, description$: "SKU", info_register_kind$: sys_info_register_field_kind.dimension$}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 3, description$: "Quantity", info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<Demo_sku_stock>),
    } as const satisfies MdModelClassSpec<Demo_sku_stock>
}

export type Demo_feat_capacity = typeof demo_feat_capacity
export class demo_feat_capacity extends md_accumulation_register {
    declare is_debit$: boolean
    declare active$: boolean
    declare rn$: number
    declare period$: Date
    declare recorder$: Ref<demo_feat_work_entry>
    declare warehouse$: Ref<demo_warehouse>
    declare author$: Ref<app_user>
    declare hours$: number
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "-", code$: 2404, description$: "Capacity movements"} as const satisfies SpecStaticValues<Demo_feat_capacity>),
        instanceFields$: () => ({is_debit$: {role: attr_standard, type: md_boolean}, active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer}, period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: demo_feat_work_entry}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse", info_register_kind$: sys_info_register_field_kind.dimension$}, author$: {role: attr_ref, type: app_user, code$: 2, description$: "Person", info_register_kind$: sys_info_register_field_kind.dimension$}, hours$: {role: attr_scalar, type: demo_feat_decimal, code$: 3, description$: "Hours", info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<Demo_feat_capacity>),
    } as const satisfies MdModelClassSpec<Demo_feat_capacity>
}

export type Demo_feat_time = typeof demo_feat_time
export class demo_feat_time extends md_turnover_register {
    declare active$: boolean
    declare rn$: number
    declare period$: Date
    declare recorder$: Ref<demo_feat_work_entry>
    declare warehouse$: Ref<demo_warehouse>
    declare author$: Ref<app_user>
    declare sku$: Ref<demo_sku>
    declare hours$: number
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "-", code$: 2405, description$: "Time movements"} as const satisfies SpecStaticValues<Demo_feat_time>),
        instanceFields$: () => ({active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer}, period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: demo_feat_work_entry}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse", info_register_kind$: sys_info_register_field_kind.dimension$}, author$: {role: attr_ref, type: app_user, code$: 2, description$: "Person", info_register_kind$: sys_info_register_field_kind.dimension$}, sku$: {role: attr_ref, type: demo_sku, code$: 3, description$: "SKU", info_register_kind$: sys_info_register_field_kind.dimension$}, hours$: {role: attr_scalar, type: demo_feat_decimal, code$: 4, description$: "Worked hours", info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<Demo_feat_time>),
    } as const satisfies MdModelClassSpec<Demo_feat_time>
}

export type Trigger = typeof trigger
export class trigger extends md_trigger {
    declare static readonly demo_stock_print$: trigger & {readonly in_type$: typeof demo_print_request; readonly out_type$: typeof demo_print_batch}
    declare static readonly demo_stock_balance$: trigger & {readonly in_type$: typeof demo_stock_balance_input; readonly out_type$: typeof demo_stock_balance_result}
    declare static readonly demo_stock_pack_load$: trigger & {readonly in_type$: typeof demo_stock_pack_input; readonly out_type$: typeof demo_stock_pack_result}
    declare static readonly demo_stock_pack_status$: trigger & {readonly in_type$: typeof demo_stock_pack_input; readonly out_type$: typeof demo_stock_pack_result}
    declare static readonly feature_socket$: trigger & {readonly in_type$: typeof demo_link_input; readonly out_type$: typeof demo_link_result}
    declare static readonly demo_feat_work_summary$: trigger & {readonly in_type$: typeof demo_feat_ledger_input; readonly out_type$: typeof demo_feat_ledger_result}
    declare static readonly feature_journal$: trigger & {readonly in_type$: typeof demo_link_input; readonly out_type$: typeof demo_link_result}
    declare static readonly feature_import$: trigger & {readonly in_type$: typeof demo_link_input; readonly out_type$: typeof demo_link_result}
    declare static readonly feature_contracts$: trigger & {readonly in_type$: typeof demo_link_input; readonly out_type$: typeof demo_link_result}
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 203, description$: "Configuration triggers"} as const satisfies SpecStaticValues<Trigger>),
        values$: () => ({demo_stock_print$: {code$: 121, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], in_type$: demo_print_request, out_type$: demo_print_batch, handler$: ""}, demo_stock_balance$: {code$: 116, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], in_type$: demo_stock_balance_input, out_type$: demo_stock_balance_result, handler$: ""}, demo_stock_pack_load$: {code$: 119, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], in_type$: demo_stock_pack_input, out_type$: demo_stock_pack_result, handler$: ""}, demo_stock_pack_status$: {code$: 120, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], in_type$: demo_stock_pack_input, out_type$: demo_stock_pack_result, handler$: ""}, feature_socket$: {code$: 80, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], in_type$: demo_link_input, out_type$: demo_link_result, handler$: ""}, demo_feat_work_summary$: {code$: 58, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], in_type$: demo_feat_ledger_input, out_type$: demo_feat_ledger_result, handler$: ""}, feature_journal$: {code$: 81, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], in_type$: demo_link_input, out_type$: demo_link_result, handler$: ""}, feature_import$: {code$: 82, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], in_type$: demo_link_input, out_type$: demo_link_result, handler$: ""}, feature_contracts$: {code$: 83, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], in_type$: demo_link_input, out_type$: demo_link_result, handler$: ""}} as const satisfies SpecValues<Trigger>),
    } as const satisfies MdModelClassSpec<Trigger>
}
/*MD>>*/
