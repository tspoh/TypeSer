/*<<MD*/
import {attr_ref, attr_ref_union, attr_register_resource, attr_scalar, attr_standard, md_accounting_register, md_accumulation_register, md_chart_of_accounts, md_catalog, md_document, md_metadata, md_number, md_ref_union, md_report, md_site, md_template, md_trigger, sys_account_type, sys_bool, sys_data_time, sys_include_in_interface, sys_info_register_field_kind, sys_integer, sys_string100, sys_timestamp, sys_trigger_type} from "typeser";
import type {Ref} from "typeser/ref";
import type {MdModelClassSpec, SpecFields, SpecStaticValues, SpecTypes, SpecValues} from "typeser/types";
import summary_template_raw$ from "./templates/skd_summary_template.tsdoc.json?raw";
import summary_report_raw$ from "./reports/skd_summary_report.skd.json?raw";
import operations_report_raw$ from "./reports/skd_operations_report.skd.json?raw";
import register_balance_report_raw$ from "./reports/skd_register_balance_report.skd.json?raw";
import stock_bt_report_raw$ from "./reports/skd_stock_bt_report.skd.json?raw";
import join_demo_report_raw$ from "./reports/skd_join_demo_report.skd.json?raw";
import named_first_report_raw$ from "./reports/skd_named_first_report.skd.json?raw";
import variantless_report_raw$ from "./reports/skd_variantless_report.skd.json?raw";
import skd_ledger_report_raw$ from "./reports/skd_ledger_report.skd.json?raw";
import skd_ledger_entries_raw$ from "./reports/skd_ledger_entries.skd.json?raw";
import skd_require_begin_raw$ from "./reports/skd_require_begin.skd.json?raw";
import skd_require_end_raw$ from "./reports/skd_require_end.skd.json?raw";
import skd_ref_tree_report_raw$ from "./reports/skd_ref_tree_report.skd.json?raw";
import skd_accounts_rls_handler$ from "./triggers/skd_accounts$read-rls_select_permissive.sql?raw";
import skd_ledger_rls_handler$ from "./triggers/skd_ledger$read-rls_select_permissive.sql?raw";
import initialize_handler$ from "./triggers/initialize-on_configuration_saved.sql?raw";
import allow_local_substitution_handler$ from "./triggers/allow_local_substitution-on_user_request.sql?raw";
import skd_operation_rls_handler$ from "./triggers/skd_operation$read-rls_select_permissive.sql?raw";
import skd_warehouse_rls_handler$ from "./triggers/skd_warehouse$read-rls_select_permissive.sql?raw";
import skd_stock_reg_rls_handler$ from "./triggers/skd_stock_reg$read-rls_select_permissive.sql?raw";
import skd_report_capabilities_handler$ from "./triggers/skd_report_capabilities-on_configuration_pre_policies.sql?raw";
import skd_ref_entry_rls_handler$ from "./triggers/skd_ref_entry$read-rls_select_permissive.sql?raw";

export type Configuration = typeof configuration;
export class configuration extends md_metadata {
    static spec_$: MdModelClassSpec<Configuration> = {
        staticFieldValues$: () => ({code$: 101, description$: "SKD Test Configuration"} as const satisfies SpecStaticValues<Configuration>),
        children$: () => [
            app_site,
            app_user,
            skd_qty_num,
            skd_warehouse,
            skd_product,
            skd_operation,
            skd_stock_move,
            skd_stock_reg,
            skd_accounts,
            skd_ledger,
            skd_summary_report,
            skd_operations_report,
            skd_register_balance_report,
            skd_stock_bt_report,
            skd_join_demo_report,
            skd_named_first_report,
            skd_variantless_report,
            skd_ledger_report,
            skd_ledger_entries,
            skd_require_begin,
            skd_require_end,
            skd_any_ref_union,
            skd_ref_entry,
            skd_ref_tree_report,
            trigger,
        ],
    } as const satisfies MdModelClassSpec<Configuration>;
}

export type App_site = typeof app_site;
export class app_site extends md_site {
    declare static readonly admin$: app_site;
    declare static readonly app$: app_site;
    static spec_$: MdModelClassSpec<App_site> = {
        staticFieldValues$: () => ({code$: 102, description$: "Sites"} as const satisfies SpecStaticValues<App_site>),
        values$: () => ({admin$: {ref$: 1, description$: "Configurator"}, app$: {ref$: 2, description$: "SKD Application"}} as const satisfies SpecValues<App_site>),
    } as const satisfies MdModelClassSpec<App_site>;
}

export type App_user = typeof app_user;
export class app_user extends md_catalog {
    declare description$: string;
    static spec_$: MdModelClassSpec<App_user> = {
        staticFieldValues$: () => ({code$: 1, description$: "Application user", sites$: [], include_in_interface$: sys_include_in_interface.no$} as const satisfies SpecStaticValues<App_user>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<App_user>),
    } as const satisfies MdModelClassSpec<App_user>;
}

export type Skd_qty_num = typeof skd_qty_num;
export class skd_qty_num extends md_number {
    static spec_$: MdModelClassSpec<Skd_qty_num> = {
        staticFieldValues$: () => ({code$: 104, description$: "SKD Quantity", digit_count$: 15, precision$: 3} as const satisfies SpecStaticValues<Skd_qty_num>),
    } as const satisfies MdModelClassSpec<Skd_qty_num>;
}

export type Skd_warehouse = typeof skd_warehouse;
export class skd_warehouse extends md_catalog {
    declare description$: string;
    declare code$: string;
    declare parent$: Ref<skd_warehouse>;
    static spec_$: MdModelClassSpec<Skd_warehouse> = {
        staticFieldValues$: () => ({code$: 105, description$: "SKD Warehouses", sites$: []} as const satisfies SpecStaticValues<Skd_warehouse>),
        instanceFields$: () => ({
            description$: {role: attr_standard, type: sys_string100},
            code$: {role: attr_standard, type: sys_string100},
            parent$: {role: attr_standard, type: skd_warehouse},
        } as const satisfies SpecFields<Skd_warehouse>),
    } as const satisfies MdModelClassSpec<Skd_warehouse>;
}

export type Skd_product = typeof skd_product;
export class skd_product extends md_catalog {
    declare description$: string;
    declare code$: string;
    static spec_$: MdModelClassSpec<Skd_product> = {
        staticFieldValues$: () => ({code$: 106, description$: "SKD Products", sites$: []} as const satisfies SpecStaticValues<Skd_product>),
        instanceFields$: () => ({
            description$: {role: attr_standard, type: sys_string100},
            code$: {role: attr_standard, type: sys_string100},
        } as const satisfies SpecFields<Skd_product>),
    } as const satisfies MdModelClassSpec<Skd_product>;
}

export type Skd_operation = typeof skd_operation;
export class skd_operation extends md_document {
    declare code$: string;
    declare date$: Date;
    declare op_no$: number;
    declare warehouse$: string;
    declare product$: string;
    declare quantity$: number;
    declare amount$: number;
    static spec_$: MdModelClassSpec<Skd_operation> = {
        staticFieldValues$: () => ({code$: 107, description$: "SKD Operations", sites$: []} as const satisfies SpecStaticValues<Skd_operation>),
        instanceFields$: () => ({
            code$: {role: attr_standard, type: sys_string100},
            date$: {role: attr_standard, type: sys_data_time},
            op_no$: {role: attr_scalar, type: skd_qty_num, code$: 1},
            warehouse$: {role: attr_scalar, type: sys_string100, code$: 2},
            product$: {role: attr_scalar, type: sys_string100, code$: 3},
            quantity$: {role: attr_scalar, type: skd_qty_num, code$: 4},
            amount$: {role: attr_scalar, type: skd_qty_num, code$: 5},
        } as const satisfies SpecFields<Skd_operation>),
    } as const satisfies MdModelClassSpec<Skd_operation>;
}

export type Skd_stock_move = typeof skd_stock_move;
export class skd_stock_move extends md_document {
    declare code$: string;
    declare date$: Date;
    static spec_$: MdModelClassSpec<Skd_stock_move> = {
        staticFieldValues$: () => ({code$: 108, description$: "SKD Stock Move", sites$: []} as const satisfies SpecStaticValues<Skd_stock_move>),
        instanceFields$: () => ({
            code$: {role: attr_standard, type: sys_string100},
            date$: {role: attr_standard, type: sys_data_time},
        } as const satisfies SpecFields<Skd_stock_move>),
    } as const satisfies MdModelClassSpec<Skd_stock_move>;
}

export type Skd_stock_reg = typeof skd_stock_reg;
export class skd_stock_reg extends md_accumulation_register {
    declare is_debit$: boolean;
    declare active$: boolean;
    declare rn$: number;
    declare period$: Date;
    declare recorder$: unknown;
    declare warehouse$: string;
    declare product$: string;
    declare quantity$: number;
    static spec_$: MdModelClassSpec<Skd_stock_reg> = {
        staticFieldValues$: () => ({code$: 109, description$: "SKD Stock Balances", sites$: [], route_path$: "skd-stock-reg"} as const satisfies SpecStaticValues<Skd_stock_reg>),
        instanceFields$: () => ({
            is_debit$: {role: attr_standard, type: sys_bool},
            active$: {role: attr_standard, type: sys_bool},
            rn$: {role: attr_standard, type: sys_integer},
            period$: {role: attr_standard, type: sys_timestamp},
            recorder$: {role: attr_standard, type: skd_stock_move},
            warehouse$: {role: attr_scalar, type: sys_string100, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
            product$: {role: attr_scalar, type: sys_string100, code$: 2, info_register_kind$: sys_info_register_field_kind.dimension$},
            quantity$: {role: attr_scalar, type: skd_qty_num, code$: 3, info_register_kind$: sys_info_register_field_kind.resource$},
        } as const satisfies SpecFields<Skd_stock_reg>),
    } as const satisfies MdModelClassSpec<Skd_stock_reg>;
}

export type Skd_summary_report$summary_template = typeof skd_summary_report$summary_template;
export class skd_summary_report$summary_template extends md_template {
    static override source$(): unknown {
        return JSON.parse(summary_template_raw$);
    }
    static spec_$: MdModelClassSpec<Skd_summary_report$summary_template> = {
        staticFieldValues$: () => ({code$: 110, description$: "SKD Summary Template", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Skd_summary_report$summary_template>),
    } as const satisfies MdModelClassSpec<Skd_summary_report$summary_template>;
}

export type Skd_summary_report = typeof skd_summary_report;
export class skd_summary_report extends md_report {
    static override get templates_$() {
        return {summary_template$: skd_summary_report$summary_template} as const;
    }
    static override schema_json$() {
        return JSON.parse(summary_report_raw$);
    }
    static spec_$: MdModelClassSpec<Skd_summary_report> = {
        staticFieldValues$: () => ({code$: 111, description$: "Summary", sites$: [app_site.app$], include_in_interface$: sys_include_in_interface.yes$, navigation_text$: "Summary", route_path$: "skd-summary"} as const satisfies SpecStaticValues<Skd_summary_report>),
        children$: () => [skd_summary_report$summary_template],
    } as const satisfies MdModelClassSpec<Skd_summary_report>;
}

export type Skd_operations_report = typeof skd_operations_report;
export class skd_operations_report extends md_report {
    static override schema_json$() {
        return JSON.parse(operations_report_raw$);
    }
    static spec_$: MdModelClassSpec<Skd_operations_report> = {
        staticFieldValues$: () => ({code$: 112, description$: "Operations", sites$: [app_site.app$], include_in_interface$: sys_include_in_interface.yes$, navigation_text$: "Operations", route_path$: "skd-operations"} as const satisfies SpecStaticValues<Skd_operations_report>),
    } as const satisfies MdModelClassSpec<Skd_operations_report>;
}

export type Skd_register_balance_report = typeof skd_register_balance_report;
export class skd_register_balance_report extends md_report {
    static override schema_json$() {
        return JSON.parse(register_balance_report_raw$);
    }
    static spec_$: MdModelClassSpec<Skd_register_balance_report> = {
        staticFieldValues$: () => ({code$: 113, description$: "Stock Register Balances", sites$: [app_site.app$], include_in_interface$: sys_include_in_interface.yes$, navigation_text$: "Stock Balances", route_path$: "skd-stock-balances"} as const satisfies SpecStaticValues<Skd_register_balance_report>),
    } as const satisfies MdModelClassSpec<Skd_register_balance_report>;
}

export type Skd_stock_bt_report = typeof skd_stock_bt_report;
export class skd_stock_bt_report extends md_report {
    static override schema_json$() {
        return JSON.parse(stock_bt_report_raw$);
    }
    static spec_$: MdModelClassSpec<Skd_stock_bt_report> = {
        staticFieldValues$: () => ({code$: 121, description$: "Stock Balance and Turnovers", sites$: [app_site.app$], include_in_interface$: sys_include_in_interface.yes$, navigation_text$: "Stock B&T", route_path$: "skd-stock-bt"} as const satisfies SpecStaticValues<Skd_stock_bt_report>),
    } as const satisfies MdModelClassSpec<Skd_stock_bt_report>;
}

export type Skd_join_demo_report = typeof skd_join_demo_report;
export class skd_join_demo_report extends md_report {
    static override schema_json$() {
        return JSON.parse(join_demo_report_raw$);
    }
    static spec_$: MdModelClassSpec<Skd_join_demo_report> = {
        staticFieldValues$: () => ({code$: 122, description$: "Join Demo", sites$: [app_site.app$], include_in_interface$: sys_include_in_interface.no$, navigation_text$: "Join Demo", route_path$: "skd-join-demo"} as const satisfies SpecStaticValues<Skd_join_demo_report>),
    } as const satisfies MdModelClassSpec<Skd_join_demo_report>;
}

export type Skd_named_first_report = typeof skd_named_first_report;
export class skd_named_first_report extends md_report {
    static override schema_json$() {
        return JSON.parse(named_first_report_raw$);
    }
    static spec_$: MdModelClassSpec<Skd_named_first_report> = {
        staticFieldValues$: () => ({code$: 123, description$: "Primary Variant Report", sites$: [app_site.app$], include_in_interface$: sys_include_in_interface.no$, navigation_text$: "Primary Variant", route_path$: "skd-named-first"} as const satisfies SpecStaticValues<Skd_named_first_report>),
    } as const satisfies MdModelClassSpec<Skd_named_first_report>;
}

export type Skd_variantless_report = typeof skd_variantless_report;
export class skd_variantless_report extends md_report {
    static override schema_json$() {
        return JSON.parse(variantless_report_raw$);
    }
    static spec_$: MdModelClassSpec<Skd_variantless_report> = {
        staticFieldValues$: () => ({code$: 124, description$: "Variantless Report", sites$: [app_site.app$], include_in_interface$: sys_include_in_interface.no$, navigation_text$: "Variantless", route_path$: "skd-variantless"} as const satisfies SpecStaticValues<Skd_variantless_report>),
    } as const satisfies MdModelClassSpec<Skd_variantless_report>;
}

export type Skd_accounts = typeof skd_accounts;
export class skd_accounts extends md_chart_of_accounts {
    declare description$: string;
    declare parent$: Ref<skd_accounts>;
    declare is_deleted$: boolean;
    declare order$: string;
    declare off_balance$: boolean;
    declare static readonly goods$: skd_accounts;
    declare static readonly supplier$: skd_accounts;
    static spec_$: MdModelClassSpec<Skd_accounts> = {
        staticFieldValues$: () => ({
            code$: 125, description$: "Ledger accounts", sites$: [], code_mask$: "@@",
            auto_order_by_code$: true, order_length$: 100, max_ext_dimension_count$: 0,
            ext_dimension_types_plan$: null, auto_numbering$: false, check_unique$: true,
        } as const satisfies SpecStaticValues<Skd_accounts>),
        instanceFields$: () => ({
            code$: {role: attr_standard, type: sys_string100},
            description$: {role: attr_standard, type: sys_string100, included_in_representation$: true},
            parent$: {role: attr_standard, type: skd_accounts},
            is_deleted$: {role: attr_standard, type: sys_bool},
            order$: {role: attr_standard, type: sys_string100},
            account_type$: {role: attr_standard, type: sys_account_type},
            off_balance$: {role: attr_standard, type: sys_bool},
        } as const satisfies SpecFields<Skd_accounts>),
        values$: () => ({
            goods$: {ref$: 1, code$: "41", description$: "Goods", account_type$: sys_account_type.active$, off_balance$: false},
            supplier$: {ref$: 2, code$: "60", description$: "Supplier", account_type$: sys_account_type.passive$, off_balance$: false},
        } as const satisfies SpecValues<Skd_accounts>),
    } as const satisfies MdModelClassSpec<Skd_accounts>;
}

export type Skd_ledger = typeof skd_ledger;
export class skd_ledger extends md_accounting_register {
    declare period$: Date;
    declare recorder$: Ref<skd_stock_move>;
    declare rn$: number;
    declare active$: boolean;
    declare account_dr$: Ref<skd_accounts>;
    declare account_cr$: Ref<skd_accounts>;
    declare amount$: number;
    static spec_$: MdModelClassSpec<Skd_ledger> = {
        static$: () => ({
            accounting_binding_$: () => ({
                dimensions$: [],
                resources$: [{name$: "amount$", balance$: true, field$: skd_ledger.fields_$!.amount$}],
            }),
        }),
        staticFieldValues$: () => ({
            code$: 126, description$: "Test ledger", sites$: [], chart_of_accounts$: skd_accounts,
            correspondence$: true, period_adjustment_length$: 0, enable_totals_splitting$: false,
        } as const satisfies SpecStaticValues<Skd_ledger>),
        instanceFields$: () => ({
            period$: {role: attr_standard, type: sys_timestamp},
            recorder$: {role: attr_standard, type: skd_stock_move},
            rn$: {role: attr_standard, type: sys_integer},
            active$: {role: attr_standard, type: sys_bool},
            account_dr$: {role: attr_standard, type: skd_accounts},
            account_cr$: {role: attr_standard, type: skd_accounts},
            amount$: {role: attr_register_resource, type: skd_qty_num, code$: 1, description$: "Amount"},
        } as const satisfies SpecFields<Skd_ledger>),
    } as const satisfies MdModelClassSpec<Skd_ledger>;
}

export type Skd_ledger_report = typeof skd_ledger_report;
export class skd_ledger_report extends md_report {
    static override schema_json$() {
        return JSON.parse(skd_ledger_report_raw$);
    }
    static spec_$: MdModelClassSpec<Skd_ledger_report> = {
        staticFieldValues$: () => ({code$: 127, description$: "Ledger Balances", sites$: [app_site.app$], include_in_interface$: sys_include_in_interface.yes$, navigation_text$: "Ledger Balances", route_path$: "skd-ledger"} as const satisfies SpecStaticValues<Skd_ledger_report>),
    } as const satisfies MdModelClassSpec<Skd_ledger_report>;
}

export type Skd_ledger_entries = typeof skd_ledger_entries;
export class skd_ledger_entries extends md_report {
    static override schema_json$() {
        return JSON.parse(skd_ledger_entries_raw$);
    }
    static spec_$: MdModelClassSpec<Skd_ledger_entries> = {
        staticFieldValues$: () => ({code$: 128, description$: "Ledger Entries", sites$: [app_site.app$], include_in_interface$: sys_include_in_interface.no$, navigation_text$: "Ledger Entries", route_path$: "skd-ledger-entries"} as const satisfies SpecStaticValues<Skd_ledger_entries>),
    } as const satisfies MdModelClassSpec<Skd_ledger_entries>;
}

export type Skd_require_begin = typeof skd_require_begin;
export class skd_require_begin extends md_report {
    static override schema_json$() {
        return JSON.parse(skd_require_begin_raw$);
    }
    static spec_$: MdModelClassSpec<Skd_require_begin> = {
        staticFieldValues$: () => ({code$: 129, description$: "Required Begin", sites$: [app_site.app$], include_in_interface$: sys_include_in_interface.yes$, navigation_text$: "Required Begin", route_path$: "skd-require-begin"} as const satisfies SpecStaticValues<Skd_require_begin>),
    } as const satisfies MdModelClassSpec<Skd_require_begin>;
}

export type Skd_require_end = typeof skd_require_end;
export class skd_require_end extends md_report {
    static override schema_json$() {
        return JSON.parse(skd_require_end_raw$);
    }
    static spec_$: MdModelClassSpec<Skd_require_end> = {
        staticFieldValues$: () => ({code$: 130, description$: "Required End", sites$: [app_site.app$], include_in_interface$: sys_include_in_interface.yes$, navigation_text$: "Required End", route_path$: "skd-require-end"} as const satisfies SpecStaticValues<Skd_require_end>),
    } as const satisfies MdModelClassSpec<Skd_require_end>;
}

export type Skd_any_ref_union = typeof skd_any_ref_union;
export class skd_any_ref_union extends md_ref_union {
    declare static types$: Skd_warehouse | Skd_product;
    static spec_$: MdModelClassSpec<Skd_any_ref_union> = {
        staticFieldValues$: () => ({code$: 131, description$: "SKD Any Ref Union", sites$: []} as const satisfies SpecStaticValues<Skd_any_ref_union>),
        types$: () => ([skd_warehouse, skd_product] as const satisfies SpecTypes<Skd_any_ref_union>),
    } as const satisfies MdModelClassSpec<Skd_any_ref_union>;
}

export type Skd_ref_entry = typeof skd_ref_entry;
export class skd_ref_entry extends md_document {
    declare code$: string;
    declare date$: Date;
    declare warehouse_ref$: Ref<skd_warehouse>;
    declare subject_union$: Ref<skd_warehouse> | Ref<skd_product> | null;
    declare amount$: number;
    static spec_$: MdModelClassSpec<Skd_ref_entry> = {
        staticFieldValues$: () => ({code$: 132, description$: "SKD Reference Entry", sites$: []} as const satisfies SpecStaticValues<Skd_ref_entry>),
        instanceFields$: () => ({
            code$: {role: attr_standard, type: sys_string100},
            date$: {role: attr_standard, type: sys_data_time},
            warehouse_ref$: {role: attr_ref, type: skd_warehouse, code$: 1},
            subject_union$: {role: attr_ref_union, type: skd_any_ref_union, code$: 2},
            amount$: {role: attr_scalar, type: skd_qty_num, code$: 3},
        } as const satisfies SpecFields<Skd_ref_entry>),
    } as const satisfies MdModelClassSpec<Skd_ref_entry>;
}

export type Skd_ref_tree_report = typeof skd_ref_tree_report;
export class skd_ref_tree_report extends md_report {
    static override schema_json$() {
        return JSON.parse(skd_ref_tree_report_raw$);
    }
    static spec_$: MdModelClassSpec<Skd_ref_tree_report> = {
        staticFieldValues$: () => ({code$: 133, description$: "Reference Tree Demo", sites$: [app_site.app$], include_in_interface$: sys_include_in_interface.no$, navigation_text$: "Reference Tree Demo", route_path$: "skd-ref-tree"} as const satisfies SpecStaticValues<Skd_ref_tree_report>),
    } as const satisfies MdModelClassSpec<Skd_ref_tree_report>;
}

export type Trigger = typeof trigger;
export class trigger extends md_trigger {
    declare static readonly initialize$: trigger;
    declare static readonly allow_local_substitution$: trigger;
    declare static readonly skd_operation$read$: trigger;
    declare static readonly skd_warehouse$read$: trigger;
    declare static readonly skd_accounts$read$: trigger;
    declare static readonly skd_ledger$read$: trigger;
    declare static readonly skd_stock_reg$read$: trigger;
    declare static readonly skd_report_capabilities$: trigger;
    declare static readonly skd_ref_entry$read$: trigger;
    static spec_$: MdModelClassSpec<Trigger> = {
        staticFieldValues$: () => ({code$: 103, description$: "Configuration triggers"} as const satisfies SpecStaticValues<Trigger>),
        values$: () => ({
            initialize$: {code$: 1, trigger_type$: sys_trigger_type.on_configuration_saved$, event_source$: [], sites$: [], handler$: __IS_DEV__ ? initialize_handler$ : ""},
            allow_local_substitution$: {code$: 2, trigger_type$: sys_trigger_type.on_user_request$, event_source$: [], sites$: [], handler$: __IS_DEV__ ? allow_local_substitution_handler$ : ""},
            skd_operation$read$: {code$: 3, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [skd_operation], sites$: [], handler$: __IS_DEV__ ? skd_operation_rls_handler$ : ""},
            skd_warehouse$read$: {code$: 4, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [skd_warehouse], sites$: [], handler$: __IS_DEV__ ? skd_warehouse_rls_handler$ : ""},
            skd_accounts$read$: {code$: 6, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [skd_accounts], sites$: [], handler$: __IS_DEV__ ? skd_accounts_rls_handler$ : ""},
            skd_ledger$read$: {code$: 7, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [skd_ledger], sites$: [], handler$: __IS_DEV__ ? skd_ledger_rls_handler$ : ""},
            skd_stock_reg$read$: {code$: 5, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [skd_stock_reg], sites$: [], handler$: __IS_DEV__ ? skd_stock_reg_rls_handler$ : ""},
            skd_report_capabilities$: {code$: 8, trigger_type$: sys_trigger_type.on_configuration_pre_policies$, event_source$: [], sites$: [], handler$: __IS_DEV__ ? skd_report_capabilities_handler$ : ""},
            skd_ref_entry$read$: {code$: 9, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [skd_ref_entry], sites$: [], handler$: __IS_DEV__ ? skd_ref_entry_rls_handler$ : ""},
        } as const satisfies SpecValues<Trigger>),
    } as const satisfies MdModelClassSpec<Trigger>;
}
/*MD>>*/
