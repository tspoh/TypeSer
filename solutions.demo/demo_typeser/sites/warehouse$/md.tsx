





import sku_stockTemplateSource from "../../templates/sku_stock.tsdoc.json?raw";




/*<<MD*/
import {attr_ref, attr_ref_union, attr_ref_union_list, attr_scalar, attr_scalar_ref_union, attr_standard, attr_table, md_accumulation_register, md_boolean, md_catalog, md_characteristic_type_plan, md_document, md_independent_info_register, md_info_register, md_memory_object, md_metadata, md_number, md_ref_union, md_scalar_ref_union, md_style, md_subsystem, md_template, md_trigger, sys_attribute_use, sys_bool, sys_data_time, sys_field_indexing, sys_include_in_interface, sys_info_register_field_kind, sys_info_register_periodicity, sys_integer, sys_number_mode, sys_string, sys_string100, sys_timestamp, sys_trigger_type} from "src/platform/metadata/metadata";
import type {Ref} from "src/platform/runtime/impl-ref";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import {attr_list_wrapper, attr_table_wrapper} from "src/platform/metadata/tree-wrappers";
import type {Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import mdStyles$ from "./md-styles.module.css";

export type Configuration = typeof configuration
export class configuration extends md_metadata {
    static override get templates_$() { return {sku_stock_template$: sku_stock_template} as const }
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 201, description$: "TypeSer — Warehouse"} as const satisfies SpecStaticValues<Configuration>),
        children$: () => ([
            demo_subsystems,
            low_stock,
            sku_stock_template,
            demo_stock_quantity,
            demo_money,
            demo_price,
            demo_stock_recorder,
            demo_warehouse_document_ref,
            demo_sku_property_value,
            demo_purchase_receipt_line,
            demo_sales_invoice_line,
            demo_stock_transfer_line,
            demo_stock_write_off_line,
            demo_warehouse_audit_line,
            demo_minimum_stock_line,
            demo_stock_balance_row,
            demo_print_request,
            demo_print_line,
            demo_print_document,
            demo_print_batch,
            demo_stock_balance_input,
            demo_stock_balance_result,
            demo_warehouse_summary,
            demo_warehouse_position,
            demo_warehouse_entry,
            demo_warehouse_overview,
            demo_warehouse,
            demo_uom,
            demo_sku_kind,
            demo_sku_kind_property,
            demo_sku,
            demo_counterparty,
            demo_expense_category,
            app_user,
            demo_purchase_receipt,
            demo_sales_invoice,
            demo_stock_transfer,
            demo_stock_write_off,
            demo_warehouse_audit,
            demo_minimum_stock,
            demo_sku_property,
            demo_sku_minimum,
            demo_sku_value,
            demo_sku_stock,
            trigger,
        ] satisfies SpecChildren<Configuration>),
    } as const satisfies MdModelClassSpec<Configuration>
}

export type Demo_subsystems = typeof demo_subsystems
export class demo_subsystems extends md_subsystem {
    declare static readonly warehouse$: demo_subsystems
    declare static readonly stock_documents$: demo_subsystems
    declare static readonly stock_catalogs$: demo_subsystems
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2121, description$: "Demo sections"} as const satisfies SpecStaticValues<Demo_subsystems>),
        values$: () => ({warehouse$: {description$: "Warehouse", navigation_text$: "Inventory, documents, catalogs, valuation, sales margin, and stock balances"}, stock_documents$: {description$: "Documents", navigation_text$: "Purchase receipts, sales invoices, transfers, write-offs, audits, minimums, and payments", parent$: demo_subsystems.warehouse$}, stock_catalogs$: {description$: "Catalogs", navigation_text$: "Warehouses, SKUs, suppliers, customers, expense categories, characteristics, attachments, and permissions", parent$: demo_subsystems.warehouse$}} as const satisfies SpecValues<Demo_subsystems>),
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

export type Demo_money = typeof demo_money
export class demo_money extends md_number {
    static spec_$: any = {
        staticFieldValues$: () => ({digit_count$: 15, precision$: 2, code$: 3501, description$: "Money (USD)"} as const satisfies SpecStaticValues<Demo_money>),
    } as const satisfies MdModelClassSpec<Demo_money>
}

export type Demo_price = typeof demo_price
export class demo_price extends md_number {
    static spec_$: any = {
        staticFieldValues$: () => ({digit_count$: 15, precision$: 2, mode$: sys_number_mode.unsigned$, code$: 3502, description$: "Unit price (USD)"} as const satisfies SpecStaticValues<Demo_price>),
    } as const satisfies MdModelClassSpec<Demo_price>
}

export type Demo_stock_recorder = typeof demo_stock_recorder
export class demo_stock_recorder extends md_ref_union {
    declare static types$: (typeof demo_purchase_receipt | typeof demo_sales_invoice | typeof demo_stock_transfer | typeof demo_stock_write_off | typeof demo_warehouse_audit)
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3546, description$: "Stock and cost recorder"} as const satisfies SpecStaticValues<Demo_stock_recorder>),
        types$: () => ([demo_purchase_receipt, demo_sales_invoice, demo_stock_transfer, demo_stock_write_off, demo_warehouse_audit] as const satisfies SpecTypes<Demo_stock_recorder>),
    } as const satisfies MdModelClassSpec<Demo_stock_recorder>
}

export type Demo_warehouse_document_ref = typeof demo_warehouse_document_ref
export class demo_warehouse_document_ref extends md_ref_union {
    declare static types$: (typeof demo_purchase_receipt | typeof demo_sales_invoice | typeof demo_stock_transfer | typeof demo_stock_write_off | typeof demo_warehouse_audit | typeof demo_minimum_stock)
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3547, description$: "Warehouse document"} as const satisfies SpecStaticValues<Demo_warehouse_document_ref>),
        types$: () => ([demo_purchase_receipt, demo_sales_invoice, demo_stock_transfer, demo_stock_write_off, demo_warehouse_audit, demo_minimum_stock] as const satisfies SpecTypes<Demo_warehouse_document_ref>),
    } as const satisfies MdModelClassSpec<Demo_warehouse_document_ref>
}

export type Demo_sku_property_value = typeof demo_sku_property_value
export class demo_sku_property_value extends md_scalar_ref_union {
    declare static types$: (typeof sys_string | typeof sys_integer | typeof sys_bool)
    static spec_$: any = {
        staticFieldValues$: () => ({characteristic_string_types$: [], code$: 3445, description$: "Item property value"} as const satisfies SpecStaticValues<Demo_sku_property_value>),
        types$: () => ([sys_string, sys_integer, sys_bool] as const satisfies SpecTypes<Demo_sku_property_value>),
    } as const satisfies MdModelClassSpec<Demo_sku_property_value>
}

export type Demo_purchase_receipt_line = typeof demo_purchase_receipt_line
export class demo_purchase_receipt_line extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare quantity$: number
    declare price$: number
    declare amount$: number
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3540, description$: "Purchase receipt line"} as const satisfies SpecStaticValues<Demo_purchase_receipt_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU"}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 2, description$: "Quantity"}, price$: {role: attr_scalar, type: demo_price, code$: 3, description$: "Unit price"}, amount$: {role: attr_scalar, type: demo_money, code$: 4, description$: "Amount"}} as const satisfies SpecFields<Demo_purchase_receipt_line>),
    } as const satisfies MdModelClassSpec<Demo_purchase_receipt_line>
}

export type Demo_sales_invoice_line = typeof demo_sales_invoice_line
export class demo_sales_invoice_line extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare quantity$: number
    declare price$: number
    declare amount$: number
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3541, description$: "Sales invoice line"} as const satisfies SpecStaticValues<Demo_sales_invoice_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU"}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 2, description$: "Quantity"}, price$: {role: attr_scalar, type: demo_price, code$: 3, description$: "Unit price"}, amount$: {role: attr_scalar, type: demo_money, code$: 4, description$: "Amount"}} as const satisfies SpecFields<Demo_sales_invoice_line>),
    } as const satisfies MdModelClassSpec<Demo_sales_invoice_line>
}

export type Demo_stock_transfer_line = typeof demo_stock_transfer_line
export class demo_stock_transfer_line extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare quantity$: number
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3542, description$: "Stock transfer line"} as const satisfies SpecStaticValues<Demo_stock_transfer_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU"}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 2, description$: "Quantity"}} as const satisfies SpecFields<Demo_stock_transfer_line>),
    } as const satisfies MdModelClassSpec<Demo_stock_transfer_line>
}

export type Demo_stock_write_off_line = typeof demo_stock_write_off_line
export class demo_stock_write_off_line extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare expense_category$: Ref<demo_expense_category>
    declare quantity$: number
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3543, description$: "Stock write-off line"} as const satisfies SpecStaticValues<Demo_stock_write_off_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU"}, expense_category$: {role: attr_ref, type: demo_expense_category, code$: 2, description$: "Expense category"}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 3, description$: "Quantity"}} as const satisfies SpecFields<Demo_stock_write_off_line>),
    } as const satisfies MdModelClassSpec<Demo_stock_write_off_line>
}

export type Demo_warehouse_audit_line = typeof demo_warehouse_audit_line
export class demo_warehouse_audit_line extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare plan$: number
    declare actual$: number
    declare surplus_price$: number
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3544, description$: "Warehouse audit line"} as const satisfies SpecStaticValues<Demo_warehouse_audit_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU"}, plan$: {role: attr_scalar, type: demo_stock_quantity, code$: 2, description$: "Quantity plan"}, actual$: {role: attr_scalar, type: demo_stock_quantity, code$: 3, description$: "Quantity fact"}, surplus_price$: {role: attr_scalar, type: demo_price, code$: 4, description$: "Surplus price"}} as const satisfies SpecFields<Demo_warehouse_audit_line>),
    } as const satisfies MdModelClassSpec<Demo_warehouse_audit_line>
}

export type Demo_minimum_stock_line = typeof demo_minimum_stock_line
export class demo_minimum_stock_line extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare minimum$: number
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3545, description$: "Minimum stock line"} as const satisfies SpecStaticValues<Demo_minimum_stock_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU"}, minimum$: {role: attr_scalar, type: demo_stock_quantity, code$: 2, description$: "Minimum stock"}} as const satisfies SpecFields<Demo_minimum_stock_line>),
    } as const satisfies MdModelClassSpec<Demo_minimum_stock_line>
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
    declare documents$: attr_list_wrapper<typeof demo_warehouse_document_ref>
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3472, description$: "Warehouse print request"} as const satisfies SpecStaticValues<Demo_print_request>),
        instanceFields$: () => ({documents$: {role: attr_ref_union_list, type: demo_warehouse_document_ref, code$: 1}} as const satisfies SpecFields<Demo_print_request>),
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
    declare price$: number
    declare amount$: number
    declare cost$: number
    declare profit$: number
    declare surplus$: number
    declare expense_category$: string
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3473, description$: "Warehouse print line"} as const satisfies SpecStaticValues<Demo_print_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1}, sku_code$: {role: attr_scalar, type: sys_integer, code$: 2}, sku_name$: {role: attr_scalar, type: sys_string, code$: 3}, unit$: {role: attr_scalar, type: sys_string, code$: 4}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 5}, plan$: {role: attr_scalar, type: demo_stock_quantity, code$: 6}, actual$: {role: attr_scalar, type: demo_stock_quantity, code$: 7}, price$: {role: attr_scalar, type: demo_money, code$: 8}, amount$: {role: attr_scalar, type: demo_money, code$: 9}, cost$: {role: attr_scalar, type: demo_money, code$: 10}, profit$: {role: attr_scalar, type: demo_money, code$: 11}, surplus$: {role: attr_scalar, type: demo_money, code$: 12}, expense_category$: {role: attr_scalar, type: sys_string, code$: 13}} as const satisfies SpecFields<Demo_print_line>),
    } as const satisfies MdModelClassSpec<Demo_print_line>
}

export type Demo_print_document = typeof demo_print_document
export class demo_print_document extends md_memory_object {
    declare document_ref$: RU<typeof demo_warehouse_document_ref>
    declare kind_name$: string
    declare number$: string
    declare date$: Date
    declare posted$: boolean
    declare warehouse_name$: string
    declare destination_name$: string
    declare lines$: attr_table_wrapper<demo_print_line>
    declare counterparty_name$: string
    declare comment$: string
    declare total_amount$: number
    declare total_cost$: number
    declare gross_profit$: number
    declare total_surplus$: number
    declare show_finance$: boolean
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3474, description$: "Warehouse print document"} as const satisfies SpecStaticValues<Demo_print_document>),
        instanceFields$: () => ({document_ref$: {role: attr_ref_union, type: demo_warehouse_document_ref, code$: 1}, kind_name$: {role: attr_scalar, type: sys_string, code$: 2}, number$: {role: attr_scalar, type: sys_string100, code$: 3}, date$: {role: attr_scalar, type: sys_data_time, code$: 4}, posted$: {role: attr_scalar, type: sys_bool, code$: 5}, warehouse_name$: {role: attr_scalar, type: sys_string, code$: 6}, destination_name$: {role: attr_scalar, type: sys_string, code$: 7}, lines$: {role: attr_table, type: demo_print_line, code$: 8}, counterparty_name$: {role: attr_scalar, type: sys_string, code$: 9}, comment$: {role: attr_scalar, type: sys_string, code$: 10}, total_amount$: {role: attr_scalar, type: demo_money, code$: 11}, total_cost$: {role: attr_scalar, type: demo_money, code$: 12}, gross_profit$: {role: attr_scalar, type: demo_money, code$: 13}, total_surplus$: {role: attr_scalar, type: demo_money, code$: 14}, show_finance$: {role: attr_scalar, type: sys_bool, code$: 15}} as const satisfies SpecFields<Demo_print_document>),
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
    declare audit$: Ref<demo_warehouse_audit>
    declare as_of$: Date
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3459, description$: "Stock selection"} as const satisfies SpecStaticValues<Demo_stock_balance_input>),
        instanceFields$: () => ({warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse"}, audit$: {role: attr_ref, type: demo_warehouse_audit, code$: 2, description$: "Exclude this audit"}, as_of$: {role: attr_scalar, type: sys_timestamp, code$: 3, description$: "Balance at"}} as const satisfies SpecFields<Demo_stock_balance_input>),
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

export type Demo_warehouse_summary = typeof demo_warehouse_summary
export class demo_warehouse_summary extends md_memory_object {
    declare warehouse$: Ref<demo_warehouse>
    declare label$: string
    declare public$: boolean
    declare items$: number
    declare shortages$: number
    declare documents$: number
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3486, description$: "Warehouse summary"} as const satisfies SpecStaticValues<Demo_warehouse_summary>),
        instanceFields$: () => ({warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1}, label$: {role: attr_scalar, type: sys_string100, code$: 2}, public$: {role: attr_scalar, type: sys_bool, code$: 3}, items$: {role: attr_scalar, type: sys_integer, code$: 4}, shortages$: {role: attr_scalar, type: sys_integer, code$: 5}, documents$: {role: attr_scalar, type: sys_integer, code$: 6}} as const satisfies SpecFields<Demo_warehouse_summary>),
    } as const satisfies MdModelClassSpec<Demo_warehouse_summary>
}

export type Demo_warehouse_position = typeof demo_warehouse_position
export class demo_warehouse_position extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare label$: string
    declare unit$: string
    declare quantity$: number
    declare minimum$: number
    declare has_minimum$: boolean
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3487, description$: "Warehouse position"} as const satisfies SpecStaticValues<Demo_warehouse_position>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1}, label$: {role: attr_scalar, type: sys_string100, code$: 2}, unit$: {role: attr_scalar, type: sys_string100, code$: 3}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 4}, minimum$: {role: attr_scalar, type: demo_stock_quantity, code$: 5}, has_minimum$: {role: attr_scalar, type: sys_bool, code$: 6}} as const satisfies SpecFields<Demo_warehouse_position>),
    } as const satisfies MdModelClassSpec<Demo_warehouse_position>
}

export type Demo_warehouse_entry = typeof demo_warehouse_entry
export class demo_warehouse_entry extends md_memory_object {
    declare document$: RU<typeof demo_warehouse_document_ref>
    declare number$: string
    declare kind$: string
    declare date$: Date
    declare warehouse$: string
    declare destination$: string
    declare posted$: boolean
    declare label$: string
    declare quantity$: number
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3488, description$: "Warehouse entry"} as const satisfies SpecStaticValues<Demo_warehouse_entry>),
        instanceFields$: () => ({document$: {role: attr_ref_union, type: demo_warehouse_document_ref, code$: 1}, number$: {role: attr_scalar, type: sys_string100, code$: 2}, kind$: {role: attr_scalar, type: sys_string100, code$: 3}, date$: {role: attr_scalar, type: sys_timestamp, code$: 4}, warehouse$: {role: attr_scalar, type: sys_string100, code$: 5}, destination$: {role: attr_scalar, type: sys_string100, code$: 6}, posted$: {role: attr_scalar, type: sys_bool, code$: 7}, label$: {role: attr_scalar, type: sys_string100, code$: 8}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 9}} as const satisfies SpecFields<Demo_warehouse_entry>),
    } as const satisfies MdModelClassSpec<Demo_warehouse_entry>
}

export type Demo_warehouse_overview = typeof demo_warehouse_overview
export class demo_warehouse_overview extends md_memory_object {
    declare warehouses$: attr_table_wrapper<demo_warehouse_summary>
    declare positions$: attr_table_wrapper<demo_warehouse_position>
    declare documents$: attr_table_wrapper<demo_warehouse_entry>
    declare movements$: attr_table_wrapper<demo_warehouse_entry>
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 3489, description$: "Warehouse overview"} as const satisfies SpecStaticValues<Demo_warehouse_overview>),
        instanceFields$: () => ({warehouses$: {role: attr_table, type: demo_warehouse_summary, code$: 1}, positions$: {role: attr_table, type: demo_warehouse_position, code$: 2}, documents$: {role: attr_table, type: demo_warehouse_entry, code$: 3}, movements$: {role: attr_table, type: demo_warehouse_entry, code$: 4}} as const satisfies SpecFields<Demo_warehouse_overview>),
    } as const satisfies MdModelClassSpec<Demo_warehouse_overview>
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
        static$: () => ({default_list_tree_level_$: () => -1} as const satisfies SpecStatic<Demo_warehouse>)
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
        static$: () => ({word_search_$: true} as const satisfies SpecStatic<Demo_sku_kind>)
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
    declare purchase_price$: number
    declare sales_price$: number
    declare static readonly pantry$: demo_sku
    declare static readonly supplies$: demo_sku
    declare static readonly oats$: demo_sku
    declare static readonly tea$: demo_sku
    declare static readonly carton$: demo_sku
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "SKU", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, characteristic_columns$: true, route_path$: "items", navigation_text$: "Hierarchy groups and items, runtime characteristics, tree filter", code$: 3451, description$: "Items (SKUs)"} as const satisfies SpecStaticValues<Demo_sku>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Item name", included_in_representation$: true}, code$: {role: attr_standard, type: sys_integer, description$: "SKU code", included_in_search_representation$: true}, parent$: {role: attr_standard, type: demo_sku, description$: "Item folder"}, is_group$: {role: attr_standard, type: sys_bool, description$: "Folder"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, kind$: {role: attr_ref, type: demo_sku_kind, code$: 1, description$: "Item kind"}, uom$: {role: attr_ref, type: demo_uom, code$: 2, description$: "Unit of measure"}, purchase_price$: {role: attr_scalar, type: demo_price, code$: 3, description$: "Default purchase price"}, sales_price$: {role: attr_scalar, type: demo_price, code$: 4, description$: "Default sales price"}} as const satisfies SpecFields<Demo_sku>),
        values$: () => ({pantry$: {ref$: 1}, supplies$: {ref$: 2}, oats$: {ref$: 3}, tea$: {ref$: 4}, carton$: {ref$: 5}} as const satisfies SpecValues<Demo_sku>),
        static$: () => ({navigation_order_$: -1, word_search_$: true, choice_empty_hint_$: "Try a word from the item name or the SKU code before creating an item.", default_list_guide_$: () => ({title$: "Search Item name by word, for example oats. To find 101, select SKU code in the search menu."})} as const satisfies SpecStatic<Demo_sku>)
    } as const satisfies MdModelClassSpec<Demo_sku>
}

export type Demo_counterparty = typeof demo_counterparty
export class demo_counterparty extends md_catalog {
    declare description$: string
    declare code$: string
    declare is_deleted$: boolean
    declare is_supplier$: boolean
    declare is_customer$: boolean
    declare public$: boolean
    declare scope_warehouse$: Ref<demo_warehouse>
    declare static readonly meadow_foods$: demo_counterparty
    declare static readonly northside_bakery$: demo_counterparty
    declare static readonly packworks_supply$: demo_counterparty
    declare static readonly west_supplier$: demo_counterparty
    declare static readonly west_customer$: demo_counterparty
    declare static readonly east_supplier$: demo_counterparty
    declare static readonly east_customer$: demo_counterparty
    declare static readonly owner$: demo_counterparty
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Counterparty", list_presentation$: "Counterparties", include_in_interface$: sys_include_in_interface.route_only$, route_path$: "counterparties", navigation_text$: "Suppliers and customers for purchases, sales, and settlements", code$: 3516, description$: "Counterparties"} as const satisfies SpecStaticValues<Demo_counterparty>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Counterparty name", included_in_representation$: true}, code$: {role: attr_standard, type: sys_string100, description$: "Code", indexing$: sys_field_indexing.yes$, included_in_search_representation$: true}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, is_supplier$: {role: attr_scalar, type: sys_bool, code$: 1, description$: "Supplier"}, is_customer$: {role: attr_scalar, type: sys_bool, code$: 2, description$: "Customer"}, public$: {role: attr_scalar, type: sys_bool, code$: 3, description$: "Public demo counterparty"}, scope_warehouse$: {role: attr_ref, type: demo_warehouse, code$: 4, description$: "Scope warehouse"}} as const satisfies SpecFields<Demo_counterparty>),
        values$: () => ({meadow_foods$: {ref$: 1}, northside_bakery$: {ref$: 2}, packworks_supply$: {ref$: 3}, west_supplier$: {ref$: 4}, west_customer$: {ref$: 5}, east_supplier$: {ref$: 6}, east_customer$: {ref$: 7}, owner$: {ref$: 8}} as const satisfies SpecValues<Demo_counterparty>),
    } as const satisfies MdModelClassSpec<Demo_counterparty>
}

export type Demo_expense_category = typeof demo_expense_category
export class demo_expense_category extends md_catalog {
    declare description$: string
    declare code$: string
    declare is_deleted$: boolean
    declare static readonly inventory_shortages$: demo_expense_category
    declare static readonly damaged_goods$: demo_expense_category
    declare static readonly customer_samples$: demo_expense_category
    declare static readonly internal_consumption$: demo_expense_category
    declare static readonly marketing$: demo_expense_category
    declare static readonly other_expenses$: demo_expense_category
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Expense category", list_presentation$: "Expense categories", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, route_path$: "expense-categories", navigation_text$: "Categories for stock write-offs and inventory shortages", code$: 3517, description$: "Expense categories"} as const satisfies SpecStaticValues<Demo_expense_category>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Expense category", included_in_representation$: true}, code$: {role: attr_standard, type: sys_string100, description$: "Code", indexing$: sys_field_indexing.yes$, included_in_search_representation$: true}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}} as const satisfies SpecFields<Demo_expense_category>),
        values$: () => ({inventory_shortages$: {ref$: 1}, damaged_goods$: {ref$: 2}, customer_samples$: {ref$: 3}, internal_consumption$: {ref$: 4}, marketing$: {ref$: 5}, other_expenses$: {ref$: 6}} as const satisfies SpecValues<Demo_expense_category>),
    } as const satisfies MdModelClassSpec<Demo_expense_category>
}

export type App_user = typeof app_user
export class app_user extends md_catalog {
    declare description$: string
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, code$: 1, description$: "Application user"} as const satisfies SpecStaticValues<App_user>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<App_user>),
    } as const satisfies MdModelClassSpec<App_user>
}

export type Demo_purchase_receipt = typeof demo_purchase_receipt
export class demo_purchase_receipt extends md_document {
    declare code$: string
    declare date$: Date
    declare is_deleted$: boolean
    declare supplier$: Ref<demo_counterparty>
    declare warehouse$: Ref<demo_warehouse>
    declare total_amount$: number
    declare posted$: boolean
    declare comment$: string
    declare lines$: attr_table_wrapper<demo_purchase_receipt_line>
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Purchase receipt", list_presentation$: "Purchase receipts", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_documents$, route_path$: "goods-receipts", navigation_text$: "Supplier goods receipts with purchase prices, inventory valuation, and payables", code$: 3550, description$: "Purchase receipts"} as const satisfies SpecStaticValues<Demo_purchase_receipt>),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_string100, description$: "Number"}, date$: {role: attr_standard, type: sys_data_time, description$: "Date"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, supplier$: {role: attr_ref, type: demo_counterparty, code$: 1, description$: "Supplier"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 2, description$: "Warehouse"}, total_amount$: {role: attr_scalar, type: demo_money, code$: 3, description$: "Total (USD)"}, posted$: {role: attr_scalar, type: sys_bool, code$: 4, description$: "Posted"}, comment$: {role: attr_scalar, type: sys_string, code$: 5, description$: "Comment"}, lines$: {role: attr_table, type: demo_purchase_receipt_line, code$: 6, description$: "Items"}} as const satisfies SpecFields<Demo_purchase_receipt>),
    } as const satisfies MdModelClassSpec<Demo_purchase_receipt>
}

export type Demo_sales_invoice = typeof demo_sales_invoice
export class demo_sales_invoice extends md_document {
    declare code$: string
    declare date$: Date
    declare is_deleted$: boolean
    declare customer$: Ref<demo_counterparty>
    declare warehouse$: Ref<demo_warehouse>
    declare total_amount$: number
    declare posted$: boolean
    declare comment$: string
    declare lines$: attr_table_wrapper<demo_sales_invoice_line>
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Sales invoice", list_presentation$: "Sales invoices", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_documents$, route_path$: "goods-expenses", navigation_text$: "Customer sales invoices with moving-average COGS, gross profit, and receivables", code$: 3553, description$: "Sales invoices"} as const satisfies SpecStaticValues<Demo_sales_invoice>),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_string100, description$: "Number"}, date$: {role: attr_standard, type: sys_data_time, description$: "Date"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, customer$: {role: attr_ref, type: demo_counterparty, code$: 1, description$: "Customer"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 2, description$: "Warehouse"}, total_amount$: {role: attr_scalar, type: demo_money, code$: 3, description$: "Total (USD)"}, posted$: {role: attr_scalar, type: sys_bool, code$: 4, description$: "Posted"}, comment$: {role: attr_scalar, type: sys_string, code$: 5, description$: "Comment"}, lines$: {role: attr_table, type: demo_sales_invoice_line, code$: 6, description$: "Items"}} as const satisfies SpecFields<Demo_sales_invoice>),
    } as const satisfies MdModelClassSpec<Demo_sales_invoice>
}

export type Demo_stock_transfer = typeof demo_stock_transfer
export class demo_stock_transfer extends md_document {
    declare code$: string
    declare date$: Date
    declare is_deleted$: boolean
    declare warehouse$: Ref<demo_warehouse>
    declare destination$: Ref<demo_warehouse>
    declare posted$: boolean
    declare comment$: string
    declare lines$: attr_table_wrapper<demo_stock_transfer_line>
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Stock transfer", list_presentation$: "Stock transfers", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_documents$, route_path$: "warehouse-transfers", navigation_text$: "Inter-warehouse stock and moving-average cost transfers", code$: 3556, description$: "Stock transfers"} as const satisfies SpecStaticValues<Demo_stock_transfer>),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_string100, description$: "Number"}, date$: {role: attr_standard, type: sys_data_time, description$: "Date"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "From warehouse"}, destination$: {role: attr_ref, type: demo_warehouse, code$: 2, description$: "To warehouse"}, posted$: {role: attr_scalar, type: sys_bool, code$: 3, description$: "Posted"}, comment$: {role: attr_scalar, type: sys_string, code$: 4, description$: "Comment"}, lines$: {role: attr_table, type: demo_stock_transfer_line, code$: 5, description$: "Items"}} as const satisfies SpecFields<Demo_stock_transfer>),
    } as const satisfies MdModelClassSpec<Demo_stock_transfer>
}

export type Demo_stock_write_off = typeof demo_stock_write_off
export class demo_stock_write_off extends md_document {
    declare code$: string
    declare date$: Date
    declare is_deleted$: boolean
    declare warehouse$: Ref<demo_warehouse>
    declare posted$: boolean
    declare comment$: string
    declare lines$: attr_table_wrapper<demo_stock_write_off_line>
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Stock write-off", list_presentation$: "Stock write-offs", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_documents$, route_path$: "stock-write-offs", navigation_text$: "Internal consumption, sample, and damage stock write-offs by expense category", code$: 3559, description$: "Stock write-offs"} as const satisfies SpecStaticValues<Demo_stock_write_off>),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_string100, description$: "Number"}, date$: {role: attr_standard, type: sys_data_time, description$: "Date"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse"}, posted$: {role: attr_scalar, type: sys_bool, code$: 2, description$: "Posted"}, comment$: {role: attr_scalar, type: sys_string, code$: 3, description$: "Comment"}, lines$: {role: attr_table, type: demo_stock_write_off_line, code$: 4, description$: "Items"}} as const satisfies SpecFields<Demo_stock_write_off>),
    } as const satisfies MdModelClassSpec<Demo_stock_write_off>
}

export type Demo_warehouse_audit = typeof demo_warehouse_audit
export class demo_warehouse_audit extends md_document {
    declare code$: string
    declare date$: Date
    declare is_deleted$: boolean
    declare warehouse$: Ref<demo_warehouse>
    declare posted$: boolean
    declare comment$: string
    declare lines$: attr_table_wrapper<demo_warehouse_audit_line>
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Warehouse audit", list_presentation$: "Warehouse audits", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_documents$, route_path$: "warehouse-audits", navigation_text$: "Stock count documents posting inventory shortages and surpluses and closing earlier periods", code$: 3562, description$: "Warehouse audits"} as const satisfies SpecStaticValues<Demo_warehouse_audit>),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_string100, description$: "Number"}, date$: {role: attr_standard, type: sys_data_time, description$: "Date"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse"}, posted$: {role: attr_scalar, type: sys_bool, code$: 2, description$: "Posted"}, comment$: {role: attr_scalar, type: sys_string, code$: 3, description$: "Comment"}, lines$: {role: attr_table, type: demo_warehouse_audit_line, code$: 4, description$: "Items"}} as const satisfies SpecFields<Demo_warehouse_audit>),
    } as const satisfies MdModelClassSpec<Demo_warehouse_audit>
}

export type Demo_minimum_stock = typeof demo_minimum_stock
export class demo_minimum_stock extends md_document {
    declare code$: string
    declare date$: Date
    declare is_deleted$: boolean
    declare warehouse$: Ref<demo_warehouse>
    declare posted$: boolean
    declare comment$: string
    declare lines$: attr_table_wrapper<demo_minimum_stock_line>
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Minimum stock level", list_presentation$: "Minimum stock levels", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_documents$, route_path$: "minimum-stock-levels", navigation_text$: "Dated minimum stock thresholds per warehouse and SKU", code$: 3565, description$: "Minimum stock levels"} as const satisfies SpecStaticValues<Demo_minimum_stock>),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_string100, description$: "Number"}, date$: {role: attr_standard, type: sys_data_time, description$: "Date"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse"}, posted$: {role: attr_scalar, type: sys_bool, code$: 2, description$: "Posted"}, comment$: {role: attr_scalar, type: sys_string, code$: 3, description$: "Comment"}, lines$: {role: attr_table, type: demo_minimum_stock_line, code$: 4, description$: "Items"}} as const satisfies SpecFields<Demo_minimum_stock>),
    } as const satisfies MdModelClassSpec<Demo_minimum_stock>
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

export type Demo_sku_minimum = typeof demo_sku_minimum
export class demo_sku_minimum extends md_info_register {
    declare active$: boolean
    declare rn$: number
    declare period$: Date
    declare recorder$: Ref<demo_minimum_stock>
    declare warehouse$: Ref<demo_warehouse>
    declare sku$: Ref<demo_sku>
    declare minimum$: number
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "-", periodicity$: sys_info_register_periodicity.day$, enable_totals_slice_last$: true, code$: 3484, description$: "Minimum stock by warehouse and SKU"} as const satisfies SpecStaticValues<Demo_sku_minimum>),
        instanceFields$: () => ({active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer}, period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: demo_minimum_stock}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse", info_register_kind$: sys_info_register_field_kind.dimension$}, sku$: {role: attr_ref, type: demo_sku, code$: 2, description$: "SKU", info_register_kind$: sys_info_register_field_kind.dimension$}, minimum$: {role: attr_scalar, type: demo_stock_quantity, code$: 3, description$: "Minimum stock", info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<Demo_sku_minimum>),
    } as const satisfies MdModelClassSpec<Demo_sku_minimum>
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

export type Demo_sku_stock = typeof demo_sku_stock
export class demo_sku_stock extends md_accumulation_register {
    declare is_debit$: boolean
    declare active$: boolean
    declare rn$: number
    declare period$: Date
    declare recorder$: RU<typeof demo_stock_recorder>
    declare warehouse$: Ref<demo_warehouse>
    declare sku$: Ref<demo_sku>
    declare quantity$: number
    declare line_no$: number
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "stock-movements", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.warehouse$, navigation_text$: "Accumulation register ledger, recorder drill-down", code$: 3457, description$: "Stock movements"} as const satisfies SpecStaticValues<Demo_sku_stock>),
        instanceFields$: () => ({is_debit$: {role: attr_standard, type: md_boolean}, active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer}, period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: demo_stock_recorder, description$: "Document"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse", info_register_kind$: sys_info_register_field_kind.dimension$}, sku$: {role: attr_ref, type: demo_sku, code$: 2, description$: "SKU", info_register_kind$: sys_info_register_field_kind.dimension$}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 3, description$: "Quantity", info_register_kind$: sys_info_register_field_kind.resource$}, line_no$: {role: attr_scalar, type: sys_integer, code$: 4, description$: "Line"}} as const satisfies SpecFields<Demo_sku_stock>),
    } as const satisfies MdModelClassSpec<Demo_sku_stock>
}

export type Trigger = typeof trigger
export class trigger extends md_trigger {
    declare static readonly demo_stock_print$: trigger & {readonly in_type$: typeof demo_print_request; readonly out_type$: typeof demo_print_batch}
    declare static readonly demo_warehouse_overview$: trigger & {readonly in_type$: typeof demo_stock_balance_input; readonly out_type$: typeof demo_warehouse_overview}
    declare static readonly demo_stock_balance$: trigger & {readonly in_type$: typeof demo_stock_balance_input; readonly out_type$: typeof demo_stock_balance_result}
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 203, description$: "Configuration triggers"} as const satisfies SpecStaticValues<Trigger>),
        values$: () => ({demo_stock_print$: {code$: 121, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], in_type$: demo_print_request, out_type$: demo_print_batch, handler$: ""}, demo_warehouse_overview$: {code$: 124, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], in_type$: demo_stock_balance_input, out_type$: demo_warehouse_overview, handler$: ""}, demo_stock_balance$: {code$: 116, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], in_type$: demo_stock_balance_input, out_type$: demo_stock_balance_result, handler$: ""}} as const satisfies SpecValues<Trigger>),
    } as const satisfies MdModelClassSpec<Trigger>
}
/*MD>>*/
