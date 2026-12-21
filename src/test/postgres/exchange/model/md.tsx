/*<<MD*/
import type {Ref} from "typeser/ref";
import type {attr_list_wrapper, attr_table_wrapper, attr_type_list_wrapper} from "typeser/tree-wrappers";
import {attr_scalar, attr_standard, md_catalog, md_exchange_plan, md_memory_object, md_metadata, md_site, md_trigger, sys_auto_change_record, sys_bool, sys_exchange_number, sys_exchange_operation, sys_include_in_interface, sys_string, sys_string100, sys_timestamp, sys_trigger_type, sys_uuid, attr_ref, attr_ref_list, attr_type, attr_type_list, attr_scalar_list, attr_memory, attr_table, attr_ref_union, attr_scalar_ref_union, md_scalar_ref_union, md_ref_union, md_number, md_temporal, md_document, md_settings, md_enum, md_characteristic_type_plan, md_independent_info_register, md_info_register, md_accumulation_register, md_turnover_register, md_root, sys_info_register_periodicity, sys_info_register_field_kind, sys_integer, sys_temporal_kind, sys_data_time, sys_allowed_message_no, sys_attribute_use} from "typeser";
import type {ExchangePlanBinding$, ObjectCharacteristicsBinding$, Md_root} from "typeser";
import type {MdModelClassSpec, SpecFields, SpecStaticValues, SpecValues, SpecTypes, U} from "typeser/types";
import exch_export_handler$ from "./triggers/exch_export-custom_trigger.sql?raw";
import exch_import_handler$ from "./triggers/exch_import-custom_trigger.sql?raw";
import ordinary_handler$ from "./triggers/ordinary-custom_trigger.sql?raw";
import fixture_handler$ from "./triggers/fixture-on_configuration_pre_policies.sql?raw";
import init_exchange_handler$ from "./triggers/init_exchange-on_configuration_saved.sql?raw";
import admit_handler$ from "./triggers/admit-on_user_request.sql?raw";
import app_user$read_handler$ from "./triggers/app_user$read-rls_select_permissive.sql?raw";
import test_partner$read_handler$ from "./triggers/test_partner$read-rls_select_permissive.sql?raw";
import manual_item$read_handler$ from "./triggers/manual_item$read-rls_select_permissive.sql?raw";
import test_document$read_handler$ from "./triggers/test_document$read-rls_select_permissive.sql?raw";
import test_folder$read_handler$ from "./triggers/test_folder$read-rls_select_permissive.sql?raw";
import test_wire$read_handler$ from "./triggers/test_wire$read-rls_select_permissive.sql?raw";
import exchange_nodes$read_handler$ from "./triggers/exchange_nodes$read-rls_select_permissive.sql?raw";
import other_nodes$read_handler$ from "./triggers/other_nodes$read-rls_select_permissive.sql?raw";
import test_property$read_handler$ from "./triggers/test_property$read-rls_select_permissive.sql?raw";
import test_settings$read_handler$ from "./triggers/test_settings$read-rls_select_permissive.sql?raw";
import assignments$read_handler$ from "./triggers/assignments$read-rls_select_permissive.sql?raw";
import test_rates$read_handler$ from "./triggers/test_rates$read-rls_select_permissive.sql?raw";
import test_full$read_handler$ from "./triggers/test_full$read-rls_select_permissive.sql?raw";
import test_calendar$read_handler$ from "./triggers/test_calendar$read-rls_select_permissive.sql?raw";
import test_period$read_handler$ from "./triggers/test_period$read-rls_select_permissive.sql?raw";
import test_nodes$read_handler$ from "./triggers/test_nodes$read-rls_select_permissive.sql?raw";
import test_links$read_handler$ from "./triggers/test_links$read-rls_select_permissive.sql?raw";
import test_sort$read_handler$ from "./triggers/test_sort$read-rls_select_permissive.sql?raw";
import test_nested$read_handler$ from "./triggers/test_nested$read-rls_select_permissive.sql?raw";
import test_union$read_handler$ from "./triggers/test_union$read-rls_select_permissive.sql?raw";
import test_movements$read_handler$ from "./triggers/test_movements$read-rls_select_permissive.sql?raw";
import test_prices$read_handler$ from "./triggers/test_prices$read-rls_select_permissive.sql?raw";
import test_stock$read_handler$ from "./triggers/test_stock$read-rls_select_permissive.sql?raw";
import test_sales$read_handler$ from "./triggers/test_sales$read-rls_select_permissive.sql?raw";
import assignments$insert_handler$ from "./triggers/assignments$insert-rls_insert_permissive.sql?raw";
import assignments$update_handler$ from "./triggers/assignments$update-rls_update_permissive.sql?raw";
import assignments$delete_handler$ from "./triggers/assignments$delete-rls_delete_permissive.sql?raw";
import test_rates$insert_handler$ from "./triggers/test_rates$insert-rls_insert_permissive.sql?raw";
import test_rates$update_handler$ from "./triggers/test_rates$update-rls_update_permissive.sql?raw";
import test_rates$delete_handler$ from "./triggers/test_rates$delete-rls_delete_permissive.sql?raw";
import test_full$insert_handler$ from "./triggers/test_full$insert-rls_insert_permissive.sql?raw";
import test_full$update_handler$ from "./triggers/test_full$update-rls_update_permissive.sql?raw";
import test_full$delete_handler$ from "./triggers/test_full$delete-rls_delete_permissive.sql?raw";
import test_calendar$insert_handler$ from "./triggers/test_calendar$insert-rls_insert_permissive.sql?raw";
import test_calendar$update_handler$ from "./triggers/test_calendar$update-rls_update_permissive.sql?raw";
import test_calendar$delete_handler$ from "./triggers/test_calendar$delete-rls_delete_permissive.sql?raw";
import test_period$insert_handler$ from "./triggers/test_period$insert-rls_insert_permissive.sql?raw";
import test_period$update_handler$ from "./triggers/test_period$update-rls_update_permissive.sql?raw";
import test_period$delete_handler$ from "./triggers/test_period$delete-rls_delete_permissive.sql?raw";
import test_nodes$insert_handler$ from "./triggers/test_nodes$insert-rls_insert_permissive.sql?raw";
import test_nodes$update_handler$ from "./triggers/test_nodes$update-rls_update_permissive.sql?raw";
import test_nodes$delete_handler$ from "./triggers/test_nodes$delete-rls_delete_permissive.sql?raw";
import test_links$insert_handler$ from "./triggers/test_links$insert-rls_insert_permissive.sql?raw";
import test_links$update_handler$ from "./triggers/test_links$update-rls_update_permissive.sql?raw";
import test_links$delete_handler$ from "./triggers/test_links$delete-rls_delete_permissive.sql?raw";
import test_sort$insert_handler$ from "./triggers/test_sort$insert-rls_insert_permissive.sql?raw";
import test_sort$update_handler$ from "./triggers/test_sort$update-rls_update_permissive.sql?raw";
import test_sort$delete_handler$ from "./triggers/test_sort$delete-rls_delete_permissive.sql?raw";
import test_nested$insert_handler$ from "./triggers/test_nested$insert-rls_insert_permissive.sql?raw";
import test_nested$update_handler$ from "./triggers/test_nested$update-rls_update_permissive.sql?raw";
import test_nested$delete_handler$ from "./triggers/test_nested$delete-rls_delete_permissive.sql?raw";
import test_union$insert_handler$ from "./triggers/test_union$insert-rls_insert_permissive.sql?raw";
import test_union$update_handler$ from "./triggers/test_union$update-rls_update_permissive.sql?raw";
import test_union$delete_handler$ from "./triggers/test_union$delete-rls_delete_permissive.sql?raw";
import object_before_write_handler$ from "./triggers/object_before_write-before_write.sql?raw";
import records_before_write_handler$ from "./triggers/records_before_write-before_write.sql?raw";
import object_on_write_handler$ from "./triggers/object_on_write-on_write.sql?raw";
import records_on_write_handler$ from "./triggers/records_on_write-on_write.sql?raw";
import object_before_delete_handler$ from "./triggers/object_before_delete-before_delete.sql?raw";
import object_on_delete_handler$ from "./triggers/object_on_delete-on_delete.sql?raw";

export type Configuration = typeof configuration;
export class configuration extends md_metadata {
    static spec_$: MdModelClassSpec<Configuration> = {
        staticFieldValues$: () => ({code$: 101, description$: "Configuration"} as const satisfies SpecStaticValues<Configuration>),
        children$: () => [app_site, app_user, amount, calendar_date, clock_time, payment_kind, test_settings, test_value, test_ref, test_property, test_partner, manual_item, test_folder, test_line, test_embedded, test_wire, assignments, test_rates, test_full, test_calendar, test_period, test_nodes, test_links, test_sort, test_nested, test_union, test_document, test_movements, test_private_movements, test_prices, test_stock, test_sales, exchange_nodes, other_nodes, exch_export_in, exch_export_out, exch_import_in, exch_import_out, trigger],
    } as const satisfies MdModelClassSpec<Configuration>;
}

export type App_site = typeof app_site;
export class app_site extends md_site {
    declare static readonly admin$: app_site;
    declare static readonly app$: app_site;
    static spec_$: MdModelClassSpec<App_site> = {
        staticFieldValues$: () => ({code$: 102, description$: "App site"} as const satisfies SpecStaticValues<App_site>),
        values$: () => ({
            admin$: {ref$: 1, description$: "Configurator"},
            app$: {ref$: 2, description$: "Exchange"},
        } as const satisfies SpecValues<App_site>),
    } as const satisfies MdModelClassSpec<App_site>;
}

export type App_user = typeof app_user;
export class app_user extends md_catalog {
    declare description$: string;
    static spec_$: MdModelClassSpec<App_user> = {
        staticFieldValues$: () => ({code$: 1, description$: "App user", sites$: [], include_in_interface$: sys_include_in_interface.no$} as const satisfies SpecStaticValues<App_user>),
        instanceFields$: () => ({
            description$: {role: attr_standard, type: sys_string100},
        } as const satisfies SpecFields<App_user>),
    } as const satisfies MdModelClassSpec<App_user>;
}

export type Amount = typeof amount;
export class amount extends md_number {
    static spec_$: MdModelClassSpec<Amount> = {
        staticFieldValues$: () => ({code$: 103, description$: "Amount", sites$: [app_site.app$], digit_count$: 15, precision$: 2} as const satisfies SpecStaticValues<Amount>),
    } as const satisfies MdModelClassSpec<Amount>;
}

export type Calendar_date = typeof calendar_date;
export class calendar_date extends md_temporal {
    static spec_$: MdModelClassSpec<Calendar_date> = {
        staticFieldValues$: () => ({code$: 104, description$: "Calendar date", sites$: [app_site.app$], mode$: sys_temporal_kind.date$} as const satisfies SpecStaticValues<Calendar_date>),
    } as const satisfies MdModelClassSpec<Calendar_date>;
}

export type Clock_time = typeof clock_time;
export class clock_time extends md_temporal {
    static spec_$: MdModelClassSpec<Clock_time> = {
        staticFieldValues$: () => ({code$: 105, description$: "Clock time", sites$: [app_site.app$], mode$: sys_temporal_kind.time$} as const satisfies SpecStaticValues<Clock_time>),
    } as const satisfies MdModelClassSpec<Clock_time>;
}

export type Payment_kind = typeof payment_kind;
export class payment_kind extends md_enum {
    declare description$: string;
    declare static readonly cash$: payment_kind;
    declare static readonly card$: payment_kind;
    static spec_$: MdModelClassSpec<Payment_kind> = {
        staticFieldValues$: () => ({code$: 106, description$: "Payment kind", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Payment_kind>),
        instanceFields$: () => ({
            description$: {role: attr_standard, type: sys_string100},
        } as const satisfies SpecFields<Payment_kind>),
        values$: () => ({
            cash$: {ref$: 1, description$: "Cash"},
            card$: {ref$: 2, description$: "Card"},
        } as const satisfies SpecValues<Payment_kind>),
    } as const satisfies MdModelClassSpec<Payment_kind>;
}

export type Test_settings = typeof test_settings;
export class test_settings extends md_settings {
    declare note$: string;
    declare enabled$: boolean;
    declare static readonly value$: test_settings;
    static spec_$: MdModelClassSpec<Test_settings> = {
        staticFieldValues$: () => ({code$: 107, description$: "Test settings", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Test_settings>),
        instanceFields$: () => ({
            note$: {role: attr_scalar, type: sys_string100, code$: 1},
            enabled$: {role: attr_scalar, type: sys_bool, code$: 2},
        } as const satisfies SpecFields<Test_settings>),
        values$: () => ({
            value$: {},
        } as const satisfies SpecValues<Test_settings>),
    } as const satisfies MdModelClassSpec<Test_settings>;
}

export type Test_value = typeof test_value;
export class test_value extends md_scalar_ref_union {
    declare static types$: typeof test_partner | typeof payment_kind | typeof exchange_nodes | typeof amount | typeof sys_string100 | typeof sys_bool | typeof sys_timestamp;
    static spec_$: MdModelClassSpec<Test_value> = {
        staticFieldValues$: () => ({code$: 108, description$: "Test value", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Test_value>),
        types$: () => ([test_partner, payment_kind, exchange_nodes, amount, sys_string100, sys_bool, sys_timestamp] as const satisfies SpecTypes<Test_value>),
    } as const satisfies MdModelClassSpec<Test_value>;
}

export type Test_ref = typeof test_ref;
export class test_ref extends md_ref_union {
    declare static types$: typeof test_partner | typeof payment_kind | typeof exchange_nodes;
    static spec_$: MdModelClassSpec<Test_ref> = {
        staticFieldValues$: () => ({code$: 109, description$: "Test ref", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Test_ref>),
        types$: () => ([test_partner, payment_kind, exchange_nodes] as const satisfies SpecTypes<Test_ref>),
    } as const satisfies MdModelClassSpec<Test_ref>;
}

export type Test_property = typeof test_property;
export class test_property extends md_characteristic_type_plan {
    declare description$: string;
    declare type$: typeof test_value.types$;
    static spec_$: MdModelClassSpec<Test_property> = {
        staticFieldValues$: () => ({code$: 110, description$: "Test property", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Test_property>),
        instanceFields$: () => ({
            description$: {role: attr_standard, type: sys_string100},
            type$: {role: attr_standard, type: test_value},
        } as const satisfies SpecFields<Test_property>),
    } as const satisfies MdModelClassSpec<Test_property>;
}

export type Test_partner = typeof test_partner;
export class test_partner extends md_catalog {
    declare code$: string;
    declare description$: string;
    declare is_deleted$: boolean;
    declare vat$: string;
    declare static readonly house$: test_partner;
    declare static readonly remote$: test_partner;
    static characteristics_binding_$(): ObjectCharacteristicsBinding$ {
        return {id$: 1, definition_type$: test_property, value_register$: assignments,
            definition_key$: test_property.fields_$.ref$, register_object$: assignments.fields_$.entity$,
            register_property$: assignments.fields_$.property$, register_value$: assignments.fields_$.value$}
    }
    static spec_$: MdModelClassSpec<Test_partner> = {
        staticFieldValues$: () => ({code$: 111, description$: "Test partner", sites$: [app_site.app$], auto_numbering$: false, check_unique$: true} as const satisfies SpecStaticValues<Test_partner>),
        instanceFields$: () => ({
            code$: {role: attr_standard, type: sys_string100},
            description$: {role: attr_standard, type: sys_string100},
            is_deleted$: {role: attr_standard, type: sys_bool},
            vat$: {role: attr_scalar, type: sys_string100, code$: 1},
        } as const satisfies SpecFields<Test_partner>),
        values$: () => ({
            house$: {ref$: 1, code$: "BASE", description$: "Local partner"},
            remote$: {ref$: 2, code$: "BASE2", description$: "Partner two"},
        } as const satisfies SpecValues<Test_partner>),
    } as const satisfies MdModelClassSpec<Test_partner>;
}

export type Manual_item = typeof manual_item;
export class manual_item extends md_catalog {
    declare code$: string;
    declare description$: string;
    declare is_deleted$: boolean;
    static spec_$: MdModelClassSpec<Manual_item> = {
        staticFieldValues$: () => ({code$: 112, description$: "Manual item", sites$: [app_site.app$], auto_numbering$: false} as const satisfies SpecStaticValues<Manual_item>),
        instanceFields$: () => ({
            code$: {role: attr_standard, type: sys_string100},
            description$: {role: attr_standard, type: sys_string100},
            is_deleted$: {role: attr_standard, type: sys_bool},
        } as const satisfies SpecFields<Manual_item>),
    } as const satisfies MdModelClassSpec<Manual_item>;
}

export type Test_folder = typeof test_folder;
export class test_folder extends md_catalog {
    declare code$: string;
    declare description$: string;
    declare is_deleted$: boolean;
    declare parent$: Ref<test_folder>;
    declare is_group$: boolean;
    declare owner$: Ref<test_partner>;
    declare item_note$: string;
    declare folder_note$: string;
    declare other$: Ref<test_folder>;
    declare item_partner$: Ref<test_partner>;
    declare folder_partner$: Ref<test_partner>;
    declare item_lines$: attr_table_wrapper<test_line>;
    static spec_$: MdModelClassSpec<Test_folder> = {
        staticFieldValues$: () => ({code$: 113, description$: "Test folder", sites$: [app_site.app$], auto_numbering$: false} as const satisfies SpecStaticValues<Test_folder>),
        instanceFields$: () => ({
            code$: {role: attr_standard, type: sys_string100},
            description$: {role: attr_standard, type: sys_string100},
            is_deleted$: {role: attr_standard, type: sys_bool},
            parent$: {role: attr_standard, type: test_folder},
            is_group$: {role: attr_standard, type: sys_bool},
            owner$: {role: attr_standard, type: test_partner},
            item_note$: {role: attr_scalar, type: sys_string100, code$: 1},
            folder_note$: {role: attr_scalar, type: sys_string100, code$: 2, use_for$: sys_attribute_use.for_folder$},
            other$: {role: attr_ref, type: test_folder, code$: 3, use_for$: sys_attribute_use.for_folder_and_item$},
            item_partner$: {role: attr_ref, type: test_partner, code$: 4, use_for$: sys_attribute_use.for_item$},
            folder_partner$: {role: attr_ref, type: test_partner, code$: 5, use_for$: sys_attribute_use.for_folder$},
            item_lines$: {role: attr_table, type: test_line, code$: 6, use_for$: sys_attribute_use.for_item$},
        } as const satisfies SpecFields<Test_folder>),
    } as const satisfies MdModelClassSpec<Test_folder>;
}

export type Test_line = typeof test_line;
export class test_line extends md_memory_object {
    declare partner$: Ref<test_partner>;
    declare payment$: Ref<payment_kind>;
    declare member$: Ref<exchange_nodes>;
    declare price$: number;
    declare text$: string;
    static spec_$: MdModelClassSpec<Test_line> = {
        staticFieldValues$: () => ({code$: 114, description$: "Test line", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Test_line>),
        instanceFields$: () => ({
            partner$: {role: attr_ref, type: test_partner, code$: 1},
            payment$: {role: attr_ref, type: payment_kind, code$: 2},
            member$: {role: attr_ref, type: exchange_nodes, code$: 3},
            price$: {role: attr_scalar, type: amount, code$: 4},
            text$: {role: attr_scalar, type: sys_string100, code$: 5},
        } as const satisfies SpecFields<Test_line>),
    } as const satisfies MdModelClassSpec<Test_line>;
}

export type Test_embedded = typeof test_embedded;
export class test_embedded extends md_memory_object {
    declare unit$: string;
    declare partner$: Ref<test_partner>;
    declare known$: attr_type_list_wrapper<Md_root>;
    declare selected$: Md_root;
    declare parties$: attr_list_wrapper<typeof test_partner>;
    declare codes$: attr_list_wrapper<typeof sys_string100>;
    declare mode$: sys_allowed_message_no;
    static spec_$: MdModelClassSpec<Test_embedded> = {
        staticFieldValues$: () => ({code$: 115, description$: "Test embedded", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Test_embedded>),
        instanceFields$: () => ({
            unit$: {role: attr_scalar, type: sys_string100, code$: 1},
            partner$: {role: attr_ref, type: test_partner, code$: 2},
            known$: {role: attr_type_list, type: md_root, code$: 3},
            selected$: {role: attr_type, type: md_root, code$: 7},
            parties$: {role: attr_ref_list, type: test_partner, code$: 4},
            codes$: {role: attr_scalar_list, type: sys_string100, code$: 5},
            mode$: {role: attr_memory, type: sys_allowed_message_no, code$: 6},
        } as const satisfies SpecFields<Test_embedded>),
    } as const satisfies MdModelClassSpec<Test_embedded>;
}

export type Test_wire = typeof test_wire;
export class test_wire extends md_catalog {
    declare description$: string;
    declare value$: number;
    declare flag$: boolean;
    declare day$: Date;
    declare time$: Date;
    declare moment$: Date;
    declare token$: string;
    declare choice$: U<typeof test_value>;
    declare link$: Ref<test_partner | payment_kind | exchange_nodes>;
    declare partner$: Ref<test_partner>;
    declare payment$: Ref<payment_kind>;
    declare member$: Ref<exchange_nodes>;
    declare lines$: attr_table_wrapper<test_line>;
    static spec_$: MdModelClassSpec<Test_wire> = {
        staticFieldValues$: () => ({code$: 116, description$: "Test wire", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Test_wire>),
        instanceFields$: () => ({
            description$: {role: attr_standard, type: sys_string100},
            value$: {role: attr_scalar, type: amount, code$: 1},
            flag$: {role: attr_scalar, type: sys_bool, code$: 2},
            day$: {role: attr_scalar, type: calendar_date, code$: 3},
            time$: {role: attr_scalar, type: clock_time, code$: 4},
            moment$: {role: attr_scalar, type: sys_timestamp, code$: 5},
            token$: {role: attr_scalar, type: sys_uuid, code$: 6},
            choice$: {role: attr_scalar_ref_union, type: test_value, code$: 7},
            link$: {role: attr_ref_union, type: test_ref, code$: 8},
            partner$: {role: attr_ref, type: test_partner, code$: 9},
            payment$: {role: attr_ref, type: payment_kind, code$: 10},
            member$: {role: attr_ref, type: exchange_nodes, code$: 11},
            lines$: {role: attr_table, type: test_line, code$: 12},
        } as const satisfies SpecFields<Test_wire>),
    } as const satisfies MdModelClassSpec<Test_wire>;
}

export type Assignments = typeof assignments;
export class assignments extends md_independent_info_register {
    declare entity$: Ref<test_partner>;
    declare property$: Ref<test_property>;
    declare value$: U<typeof test_value>;
    static spec_$: MdModelClassSpec<Assignments> = {
        staticFieldValues$: () => ({code$: 117, description$: "Assignments", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Assignments>),
        instanceFields$: () => ({
            entity$: {role: attr_ref, type: test_partner, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
            property$: {role: attr_ref, type: test_property, code$: 2, info_register_kind$: sys_info_register_field_kind.dimension$},
            value$: {role: attr_scalar_ref_union, type: test_value, code$: 3, info_register_kind$: sys_info_register_field_kind.resource$},
        } as const satisfies SpecFields<Assignments>),
    } as const satisfies MdModelClassSpec<Assignments>;
}

export type Test_rates = typeof test_rates;
export class test_rates extends md_independent_info_register {
    declare org$: string;
    declare key_code$: string;
    declare value$: number;
    static spec_$: MdModelClassSpec<Test_rates> = {
        staticFieldValues$: () => ({code$: 118, description$: "Test rates", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Test_rates>),
        instanceFields$: () => ({
            org$: {role: attr_scalar, type: sys_string100, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
            key_code$: {role: attr_scalar, type: sys_string100, code$: 2, info_register_kind$: sys_info_register_field_kind.dimension$, main_filter$: false},
            value$: {role: attr_scalar, type: amount, code$: 3, info_register_kind$: sys_info_register_field_kind.resource$},
        } as const satisfies SpecFields<Test_rates>),
    } as const satisfies MdModelClassSpec<Test_rates>;
}

export type Test_full = typeof test_full;
export class test_full extends md_independent_info_register {
    declare org$: string;
    declare key_code$: string;
    declare value$: number;
    static spec_$: MdModelClassSpec<Test_full> = {
        staticFieldValues$: () => ({code$: 119, description$: "Test full", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Test_full>),
        instanceFields$: () => ({
            org$: {role: attr_scalar, type: sys_string100, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
            key_code$: {role: attr_scalar, type: sys_string100, code$: 2, info_register_kind$: sys_info_register_field_kind.dimension$},
            value$: {role: attr_scalar, type: amount, code$: 3, info_register_kind$: sys_info_register_field_kind.resource$},
        } as const satisfies SpecFields<Test_full>),
    } as const satisfies MdModelClassSpec<Test_full>;
}

export type Test_calendar = typeof test_calendar;
export class test_calendar extends md_independent_info_register {
    declare period$: Date;
    declare org$: string;
    declare key_code$: string;
    declare value$: number;
    static spec_$: MdModelClassSpec<Test_calendar> = {
        staticFieldValues$: () => ({code$: 120, description$: "Test calendar", sites$: [app_site.app$], periodicity$: sys_info_register_periodicity.day$, main_filter_on_period$: false, enable_totals_slice_first$: true, enable_totals_slice_last$: true} as const satisfies SpecStaticValues<Test_calendar>),
        instanceFields$: () => ({
            period$: {role: attr_standard, type: sys_timestamp},
            org$: {role: attr_scalar, type: sys_string100, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
            key_code$: {role: attr_scalar, type: sys_string100, code$: 2, info_register_kind$: sys_info_register_field_kind.dimension$, main_filter$: false},
            value$: {role: attr_scalar, type: amount, code$: 3, info_register_kind$: sys_info_register_field_kind.resource$},
        } as const satisfies SpecFields<Test_calendar>),
    } as const satisfies MdModelClassSpec<Test_calendar>;
}

export type Test_period = typeof test_period;
export class test_period extends md_independent_info_register {
    declare period$: Date;
    declare value$: number;
    static spec_$: MdModelClassSpec<Test_period> = {
        staticFieldValues$: () => ({code$: 121, description$: "Test period", sites$: [app_site.app$], periodicity$: sys_info_register_periodicity.month$} as const satisfies SpecStaticValues<Test_period>),
        instanceFields$: () => ({
            period$: {role: attr_standard, type: sys_timestamp},
            value$: {role: attr_scalar, type: amount, code$: 1, info_register_kind$: sys_info_register_field_kind.resource$},
        } as const satisfies SpecFields<Test_period>),
    } as const satisfies MdModelClassSpec<Test_period>;
}

export type Test_nodes = typeof test_nodes;
export class test_nodes extends md_independent_info_register {
    declare member$: Ref<exchange_nodes>;
    declare value$: number;
    static spec_$: MdModelClassSpec<Test_nodes> = {
        staticFieldValues$: () => ({code$: 122, description$: "Test nodes", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Test_nodes>),
        instanceFields$: () => ({
            member$: {role: attr_ref, type: exchange_nodes, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$, master$: true},
            value$: {role: attr_scalar, type: amount, code$: 2, info_register_kind$: sys_info_register_field_kind.resource$},
        } as const satisfies SpecFields<Test_nodes>),
    } as const satisfies MdModelClassSpec<Test_nodes>;
}

export type Test_links = typeof test_links;
export class test_links extends md_independent_info_register {
    declare org$: string;
    declare member$: Ref<exchange_nodes>;
    declare value$: number;
    declare blocker$: Ref<exchange_nodes>;
    static spec_$: MdModelClassSpec<Test_links> = {
        staticFieldValues$: () => ({code$: 123, description$: "Test links", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Test_links>),
        instanceFields$: () => ({
            org$: {role: attr_scalar, type: sys_string100, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
            member$: {role: attr_ref, type: exchange_nodes, code$: 2, info_register_kind$: sys_info_register_field_kind.dimension$, master$: true, main_filter$: false},
            value$: {role: attr_scalar, type: amount, code$: 3, info_register_kind$: sys_info_register_field_kind.resource$},
            blocker$: {role: attr_ref, type: exchange_nodes, code$: 4, info_register_kind$: sys_info_register_field_kind.attribute$},
        } as const satisfies SpecFields<Test_links>),
    } as const satisfies MdModelClassSpec<Test_links>;
}

export type Test_sort = typeof test_sort;
export class test_sort extends md_independent_info_register {
    declare org$: string;
    declare partner$: Ref<test_partner>;
    declare key_code$: string;
    declare value$: number;
    static spec_$: MdModelClassSpec<Test_sort> = {
        staticFieldValues$: () => ({code$: 124, description$: "Test sort", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Test_sort>),
        instanceFields$: () => ({
            org$: {role: attr_scalar, type: sys_string100, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
            partner$: {role: attr_ref, type: test_partner, code$: 2, info_register_kind$: sys_info_register_field_kind.dimension$, master$: true, main_filter$: false},
            key_code$: {role: attr_scalar, type: sys_string100, code$: 3, info_register_kind$: sys_info_register_field_kind.dimension$, main_filter$: false},
            value$: {role: attr_scalar, type: amount, code$: 4, info_register_kind$: sys_info_register_field_kind.resource$},
        } as const satisfies SpecFields<Test_sort>),
    } as const satisfies MdModelClassSpec<Test_sort>;
}

export type Test_nested = typeof test_nested;
export class test_nested extends md_independent_info_register {
    declare org$: string;
    declare info$: test_embedded;
    static spec_$: MdModelClassSpec<Test_nested> = {
        staticFieldValues$: () => ({code$: 125, description$: "Test nested", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Test_nested>),
        instanceFields$: () => ({
            org$: {role: attr_scalar, type: sys_string100, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
            info$: {role: attr_memory, type: test_embedded, code$: 2},
        } as const satisfies SpecFields<Test_nested>),
    } as const satisfies MdModelClassSpec<Test_nested>;
}

export type Test_union = typeof test_union;
export class test_union extends md_independent_info_register {
    declare choice$: U<typeof test_value>;
    declare value$: number;
    static spec_$: MdModelClassSpec<Test_union> = {
        staticFieldValues$: () => ({code$: 126, description$: "Test union", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Test_union>),
        instanceFields$: () => ({
            choice$: {role: attr_scalar_ref_union, type: test_value, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
            value$: {role: attr_scalar, type: amount, code$: 2, info_register_kind$: sys_info_register_field_kind.resource$},
        } as const satisfies SpecFields<Test_union>),
    } as const satisfies MdModelClassSpec<Test_union>;
}

export type Test_document = typeof test_document;
export class test_document extends md_document {
    declare code$: string;
    declare date$: Date;
    declare is_deleted$: boolean;
    declare posted$: boolean;
    declare note$: string;
    static spec_$: MdModelClassSpec<Test_document> = {
        staticFieldValues$: () => ({code$: 127, description$: "Test document", sites$: [app_site.app$], auto_numbering$: false} as const satisfies SpecStaticValues<Test_document>),
        instanceFields$: () => ({
            code$: {role: attr_standard, type: sys_string100},
            date$: {role: attr_standard, type: sys_data_time},
            is_deleted$: {role: attr_standard, type: sys_bool},
            posted$: {role: attr_standard, type: sys_bool},
            note$: {role: attr_scalar, type: sys_string100, code$: 1},
        } as const satisfies SpecFields<Test_document>),
    } as const satisfies MdModelClassSpec<Test_document>;
}

export type Test_movements = typeof test_movements;
export class test_movements extends md_info_register {
    declare active$: boolean;
    declare rn$: number;
    declare recorder$: Ref<test_document>;
    declare key$: Ref<test_document>;
    declare value$: number;
    static spec_$: MdModelClassSpec<Test_movements> = {
        staticFieldValues$: () => ({code$: 128, description$: "Test movements", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Test_movements>),
        instanceFields$: () => ({
            active$: {role: attr_standard, type: sys_bool},
            rn$: {role: attr_standard, type: sys_integer},
            recorder$: {role: attr_standard, type: test_document},
            key$: {role: attr_ref, type: test_document, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
            value$: {role: attr_scalar, type: sys_integer, code$: 2, info_register_kind$: sys_info_register_field_kind.resource$},
        } as const satisfies SpecFields<Test_movements>),
    } as const satisfies MdModelClassSpec<Test_movements>;
}

export type Test_private_movements = typeof test_private_movements;
export class test_private_movements extends md_info_register {
    declare active$: boolean;
    declare rn$: number;
    declare recorder$: Ref<test_document>;
    declare key$: Ref<test_document>;
    declare value$: number;
    static spec_$: MdModelClassSpec<Test_private_movements> = {
        staticFieldValues$: () => ({code$: 139, description$: "Private movements", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Test_private_movements>),
        instanceFields$: () => ({
            active$: {role: attr_standard, type: sys_bool},
            rn$: {role: attr_standard, type: sys_integer},
            recorder$: {role: attr_standard, type: test_document},
            key$: {role: attr_ref, type: test_document, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
            value$: {role: attr_scalar, type: sys_integer, code$: 2, info_register_kind$: sys_info_register_field_kind.resource$},
        } as const satisfies SpecFields<Test_private_movements>),
    } as const satisfies MdModelClassSpec<Test_private_movements>;
}

export type Test_prices = typeof test_prices;
export class test_prices extends md_info_register {
    declare active$: boolean;
    declare rn$: number;
    declare recorder$: Ref<test_document>;
    declare period$: Date;
    declare article$: string;
    declare value$: number;
    static spec_$: MdModelClassSpec<Test_prices> = {
        staticFieldValues$: () => ({code$: 129, description$: "Test prices", sites$: [app_site.app$], periodicity$: sys_info_register_periodicity.day$, enable_totals_slice_first$: true, enable_totals_slice_last$: true} as const satisfies SpecStaticValues<Test_prices>),
        instanceFields$: () => ({
            active$: {role: attr_standard, type: sys_bool},
            rn$: {role: attr_standard, type: sys_integer},
            recorder$: {role: attr_standard, type: test_document},
            period$: {role: attr_standard, type: sys_timestamp},
            article$: {role: attr_scalar, type: sys_string100, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
            value$: {role: attr_scalar, type: amount, code$: 2, info_register_kind$: sys_info_register_field_kind.resource$},
        } as const satisfies SpecFields<Test_prices>),
    } as const satisfies MdModelClassSpec<Test_prices>;
}

export type Test_stock = typeof test_stock;
export class test_stock extends md_accumulation_register {
    declare active$: boolean;
    declare rn$: number;
    declare recorder$: Ref<test_document>;
    declare period$: Date;
    declare is_debit$: boolean;
    declare article$: string;
    declare value$: number;
    static spec_$: MdModelClassSpec<Test_stock> = {
        staticFieldValues$: () => ({code$: 130, description$: "Test stock", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Test_stock>),
        instanceFields$: () => ({
            active$: {role: attr_standard, type: sys_bool},
            rn$: {role: attr_standard, type: sys_integer},
            recorder$: {role: attr_standard, type: test_document},
            period$: {role: attr_standard, type: sys_timestamp},
            is_debit$: {role: attr_standard, type: sys_bool},
            article$: {role: attr_scalar, type: sys_string100, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
            value$: {role: attr_scalar, type: amount, code$: 2, info_register_kind$: sys_info_register_field_kind.resource$},
        } as const satisfies SpecFields<Test_stock>),
    } as const satisfies MdModelClassSpec<Test_stock>;
}

export type Test_sales = typeof test_sales;
export class test_sales extends md_turnover_register {
    declare active$: boolean;
    declare rn$: number;
    declare recorder$: Ref<test_document>;
    declare period$: Date;
    declare article$: string;
    declare value$: number;
    static spec_$: MdModelClassSpec<Test_sales> = {
        staticFieldValues$: () => ({code$: 131, description$: "Test sales", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Test_sales>),
        instanceFields$: () => ({
            active$: {role: attr_standard, type: sys_bool},
            rn$: {role: attr_standard, type: sys_integer},
            recorder$: {role: attr_standard, type: test_document},
            period$: {role: attr_standard, type: sys_timestamp},
            article$: {role: attr_scalar, type: sys_string100, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
            value$: {role: attr_scalar, type: amount, code$: 2, info_register_kind$: sys_info_register_field_kind.resource$},
        } as const satisfies SpecFields<Test_sales>),
    } as const satisfies MdModelClassSpec<Test_sales>;
}

export type Exchange_nodes = typeof exchange_nodes;
export class exchange_nodes extends md_exchange_plan {
    declare code$: string;
    declare description$: string;
    declare is_deleted$: boolean;
    declare sent_no$: number;
    declare received_no$: number;
    declare exchange_date$: Date;
    declare note$: string;
    declare partner$: Ref<test_partner>;
    declare contact$: Ref<exchange_nodes>;
    declare lines$: attr_table_wrapper<test_line>;
    static exchange_plan_binding_$(): ExchangePlanBinding$ {
        return {content$: [
            {type$: test_settings, auto_record$: sys_auto_change_record.allow$},
            {type$: test_property, auto_record$: sys_auto_change_record.allow$},
            {type$: test_partner, auto_record$: sys_auto_change_record.allow$},
            {type$: manual_item, auto_record$: sys_auto_change_record.deny$},
            {type$: test_folder, auto_record$: sys_auto_change_record.allow$},
            {type$: test_wire, auto_record$: sys_auto_change_record.allow$},
            {type$: test_document, auto_record$: sys_auto_change_record.allow$},
            {type$: assignments, auto_record$: sys_auto_change_record.allow$},
            {type$: test_rates, auto_record$: sys_auto_change_record.allow$},
            {type$: test_full, auto_record$: sys_auto_change_record.allow$},
            {type$: test_calendar, auto_record$: sys_auto_change_record.allow$},
            {type$: test_period, auto_record$: sys_auto_change_record.allow$},
            {type$: test_nodes, auto_record$: sys_auto_change_record.allow$},
            {type$: test_links, auto_record$: sys_auto_change_record.allow$},
            {type$: test_sort, auto_record$: sys_auto_change_record.allow$},
            {type$: test_nested, auto_record$: sys_auto_change_record.allow$},
            {type$: test_union, auto_record$: sys_auto_change_record.allow$},
            {type$: test_movements, auto_record$: sys_auto_change_record.allow$},
            {type$: test_prices, auto_record$: sys_auto_change_record.allow$},
            {type$: test_stock, auto_record$: sys_auto_change_record.allow$},
            {type$: test_sales, auto_record$: sys_auto_change_record.allow$},
        ]}
    }
    static spec_$: MdModelClassSpec<Exchange_nodes> = {
        staticFieldValues$: () => ({code$: 132, description$: "Exchange nodes", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Exchange_nodes>),
        instanceFields$: () => ({
            code$: {role: attr_standard, type: sys_string100},
            description$: {role: attr_standard, type: sys_string100},
            is_deleted$: {role: attr_standard, type: sys_bool},
            sent_no$: {role: attr_standard, type: sys_exchange_number},
            received_no$: {role: attr_standard, type: sys_exchange_number},
            exchange_date$: {role: attr_standard, type: sys_timestamp},
            note$: {role: attr_scalar, type: sys_string100, code$: 1},
            partner$: {role: attr_ref, type: test_partner, code$: 2},
            contact$: {role: attr_ref, type: exchange_nodes, code$: 3},
            lines$: {role: attr_table, type: test_line, code$: 4},
        } as const satisfies SpecFields<Exchange_nodes>),
    } as const satisfies MdModelClassSpec<Exchange_nodes>;
}

export type Other_nodes = typeof other_nodes;
export class other_nodes extends md_exchange_plan {
    declare code$: string;
    declare description$: string;
    declare is_deleted$: boolean;
    declare sent_no$: number;
    declare received_no$: number;
    declare exchange_date$: Date;
    static exchange_plan_binding_$(): ExchangePlanBinding$ {
        return {content$: [
            {type$: test_partner, auto_record$: sys_auto_change_record.allow$},
            {type$: test_rates, auto_record$: sys_auto_change_record.deny$},
        ]}
    }
    static spec_$: MdModelClassSpec<Other_nodes> = {
        staticFieldValues$: () => ({code$: 133, description$: "Other nodes", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Other_nodes>),
        instanceFields$: () => ({
            code$: {role: attr_standard, type: sys_string100},
            description$: {role: attr_standard, type: sys_string100},
            is_deleted$: {role: attr_standard, type: sys_bool},
            sent_no$: {role: attr_standard, type: sys_exchange_number},
            received_no$: {role: attr_standard, type: sys_exchange_number},
            exchange_date$: {role: attr_standard, type: sys_timestamp},
        } as const satisfies SpecFields<Other_nodes>),
    } as const satisfies MdModelClassSpec<Other_nodes>;
}

export type Exch_export_in = typeof exch_export_in;
export class exch_export_in extends md_memory_object {
    declare node_code$: string;
    declare expected_channel_id$: string;
    declare export_id$: string;
    declare retry_message_no$: number;
    static spec_$: MdModelClassSpec<Exch_export_in> = {
        staticFieldValues$: () => ({code$: 134, description$: "Exch export in", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Exch_export_in>),
        instanceFields$: () => ({
            node_code$: {role: attr_scalar, type: sys_string, code$: 1},
            expected_channel_id$: {role: attr_scalar, type: sys_uuid, code$: 2},
            export_id$: {role: attr_scalar, type: sys_uuid, code$: 3},
            retry_message_no$: {role: attr_scalar, type: sys_exchange_number, code$: 4},
        } as const satisfies SpecFields<Exch_export_in>),
    } as const satisfies MdModelClassSpec<Exch_export_in>;
}

export type Exch_export_out = typeof exch_export_out;
export class exch_export_out extends md_memory_object {
    declare message_json$: string;
    static spec_$: MdModelClassSpec<Exch_export_out> = {
        staticFieldValues$: () => ({code$: 135, description$: "Exch export out", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Exch_export_out>),
        instanceFields$: () => ({
            message_json$: {role: attr_scalar, type: sys_string, code$: 1},
        } as const satisfies SpecFields<Exch_export_out>),
    } as const satisfies MdModelClassSpec<Exch_export_out>;
}

export type Exch_import_in = typeof exch_import_in;
export class exch_import_in extends md_memory_object {
    declare message_json$: string;
    declare allowed_mode$: string;
    static spec_$: MdModelClassSpec<Exch_import_in> = {
        staticFieldValues$: () => ({code$: 136, description$: "Exch import in", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Exch_import_in>),
        instanceFields$: () => ({
            message_json$: {role: attr_scalar, type: sys_string, code$: 1},
            allowed_mode$: {role: attr_scalar, type: sys_string, code$: 2},
        } as const satisfies SpecFields<Exch_import_in>),
    } as const satisfies MdModelClassSpec<Exch_import_in>;
}

export type Exch_import_out = typeof exch_import_out;
export class exch_import_out extends md_memory_object {
    declare result_json$: string;
    static spec_$: MdModelClassSpec<Exch_import_out> = {
        staticFieldValues$: () => ({code$: 137, description$: "Exch import out", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Exch_import_out>),
        instanceFields$: () => ({
            result_json$: {role: attr_scalar, type: sys_string, code$: 1},
        } as const satisfies SpecFields<Exch_import_out>),
    } as const satisfies MdModelClassSpec<Exch_import_out>;
}

export type Trigger = typeof trigger;
export class trigger extends md_trigger {
    declare static readonly exch_export$: trigger;
    declare static readonly exch_import$: trigger;
    declare static readonly ordinary$: trigger;
    declare static readonly fixture$: trigger;
    declare static readonly init_exchange$: trigger;
    declare static readonly admit$: trigger;
    declare static readonly app_user$read$: trigger;
    declare static readonly test_partner$read$: trigger;
    declare static readonly manual_item$read$: trigger;
    declare static readonly test_document$read$: trigger;
    declare static readonly test_folder$read$: trigger;
    declare static readonly test_wire$read$: trigger;
    declare static readonly exchange_nodes$read$: trigger;
    declare static readonly other_nodes$read$: trigger;
    declare static readonly test_property$read$: trigger;
    declare static readonly test_settings$read$: trigger;
    declare static readonly assignments$read$: trigger;
    declare static readonly test_rates$read$: trigger;
    declare static readonly test_full$read$: trigger;
    declare static readonly test_calendar$read$: trigger;
    declare static readonly test_period$read$: trigger;
    declare static readonly test_nodes$read$: trigger;
    declare static readonly test_links$read$: trigger;
    declare static readonly test_sort$read$: trigger;
    declare static readonly test_nested$read$: trigger;
    declare static readonly test_union$read$: trigger;
    declare static readonly test_movements$read$: trigger;
    declare static readonly test_prices$read$: trigger;
    declare static readonly test_stock$read$: trigger;
    declare static readonly test_sales$read$: trigger;
    declare static readonly assignments$insert$: trigger;
    declare static readonly assignments$update$: trigger;
    declare static readonly assignments$delete$: trigger;
    declare static readonly test_rates$insert$: trigger;
    declare static readonly test_rates$update$: trigger;
    declare static readonly test_rates$delete$: trigger;
    declare static readonly test_full$insert$: trigger;
    declare static readonly test_full$update$: trigger;
    declare static readonly test_full$delete$: trigger;
    declare static readonly test_calendar$insert$: trigger;
    declare static readonly test_calendar$update$: trigger;
    declare static readonly test_calendar$delete$: trigger;
    declare static readonly test_period$insert$: trigger;
    declare static readonly test_period$update$: trigger;
    declare static readonly test_period$delete$: trigger;
    declare static readonly test_nodes$insert$: trigger;
    declare static readonly test_nodes$update$: trigger;
    declare static readonly test_nodes$delete$: trigger;
    declare static readonly test_links$insert$: trigger;
    declare static readonly test_links$update$: trigger;
    declare static readonly test_links$delete$: trigger;
    declare static readonly test_sort$insert$: trigger;
    declare static readonly test_sort$update$: trigger;
    declare static readonly test_sort$delete$: trigger;
    declare static readonly test_nested$insert$: trigger;
    declare static readonly test_nested$update$: trigger;
    declare static readonly test_nested$delete$: trigger;
    declare static readonly test_union$insert$: trigger;
    declare static readonly test_union$update$: trigger;
    declare static readonly test_union$delete$: trigger;
    declare static readonly object_before_write$: trigger;
    declare static readonly records_before_write$: trigger;
    declare static readonly object_on_write$: trigger;
    declare static readonly records_on_write$: trigger;
    declare static readonly object_before_delete$: trigger;
    declare static readonly object_on_delete$: trigger;
    static spec_$: MdModelClassSpec<Trigger> = {
        staticFieldValues$: () => ({code$: 138, description$: "Trigger"} as const satisfies SpecStaticValues<Trigger>),
        values$: () => ({
            exch_export$: {code$: 1, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], sites$: [app_site.app$], exchange_operation$: sys_exchange_operation.export$, in_type$: exch_export_in, out_type$: exch_export_out, handler$: __IS_DEV__ ? exch_export_handler$ : ""},
            exch_import$: {code$: 2, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], sites$: [app_site.app$], exchange_operation$: sys_exchange_operation.import$, in_type$: exch_import_in, out_type$: exch_import_out, handler$: __IS_DEV__ ? exch_import_handler$ : ""},
            ordinary$: {code$: 3, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], sites$: [app_site.app$], in_type$: exch_import_in, out_type$: exch_import_out, handler$: __IS_DEV__ ? ordinary_handler$ : ""},
            fixture$: {code$: 4, trigger_type$: sys_trigger_type.on_configuration_pre_policies$, event_source$: [], sites$: [], handler$: __IS_DEV__ ? fixture_handler$ : ""},
            init_exchange$: {code$: 5, trigger_type$: sys_trigger_type.on_configuration_saved$, event_source$: [], sites$: [], handler$: __IS_DEV__ ? init_exchange_handler$ : ""},
            admit$: {code$: 6, trigger_type$: sys_trigger_type.on_user_request$, event_source$: [], sites$: [app_site.app$], handler$: __IS_DEV__ ? admit_handler$ : ""},
            app_user$read$: {code$: 7, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [app_user], sites$: [], handler$: __IS_DEV__ ? app_user$read_handler$ : ""},
            test_partner$read$: {code$: 8, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_partner], sites$: [], handler$: __IS_DEV__ ? test_partner$read_handler$ : ""},
            manual_item$read$: {code$: 9, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [manual_item], sites$: [], handler$: __IS_DEV__ ? manual_item$read_handler$ : ""},
            test_document$read$: {code$: 10, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_document], sites$: [], handler$: __IS_DEV__ ? test_document$read_handler$ : ""},
            test_folder$read$: {code$: 11, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_folder], sites$: [], handler$: __IS_DEV__ ? test_folder$read_handler$ : ""},
            test_wire$read$: {code$: 12, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_wire], sites$: [], handler$: __IS_DEV__ ? test_wire$read_handler$ : ""},
            exchange_nodes$read$: {code$: 13, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [exchange_nodes], sites$: [], handler$: __IS_DEV__ ? exchange_nodes$read_handler$ : ""},
            other_nodes$read$: {code$: 14, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [other_nodes], sites$: [], handler$: __IS_DEV__ ? other_nodes$read_handler$ : ""},
            test_property$read$: {code$: 15, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_property], sites$: [], handler$: __IS_DEV__ ? test_property$read_handler$ : ""},
            test_settings$read$: {code$: 16, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_settings], sites$: [], handler$: __IS_DEV__ ? test_settings$read_handler$ : ""},
            assignments$read$: {code$: 17, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [assignments], sites$: [], handler$: __IS_DEV__ ? assignments$read_handler$ : ""},
            test_rates$read$: {code$: 18, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_rates], sites$: [], handler$: __IS_DEV__ ? test_rates$read_handler$ : ""},
            test_full$read$: {code$: 19, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_full], sites$: [], handler$: __IS_DEV__ ? test_full$read_handler$ : ""},
            test_calendar$read$: {code$: 20, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_calendar], sites$: [], handler$: __IS_DEV__ ? test_calendar$read_handler$ : ""},
            test_period$read$: {code$: 21, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_period], sites$: [], handler$: __IS_DEV__ ? test_period$read_handler$ : ""},
            test_nodes$read$: {code$: 22, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_nodes], sites$: [], handler$: __IS_DEV__ ? test_nodes$read_handler$ : ""},
            test_links$read$: {code$: 23, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_links], sites$: [], handler$: __IS_DEV__ ? test_links$read_handler$ : ""},
            test_sort$read$: {code$: 24, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_sort], sites$: [], handler$: __IS_DEV__ ? test_sort$read_handler$ : ""},
            test_nested$read$: {code$: 25, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_nested], sites$: [], handler$: __IS_DEV__ ? test_nested$read_handler$ : ""},
            test_union$read$: {code$: 26, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_union], sites$: [], handler$: __IS_DEV__ ? test_union$read_handler$ : ""},
            test_movements$read$: {code$: 27, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_movements], sites$: [], handler$: __IS_DEV__ ? test_movements$read_handler$ : ""},
            test_prices$read$: {code$: 28, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_prices], sites$: [], handler$: __IS_DEV__ ? test_prices$read_handler$ : ""},
            test_stock$read$: {code$: 29, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_stock], sites$: [], handler$: __IS_DEV__ ? test_stock$read_handler$ : ""},
            test_sales$read$: {code$: 30, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [test_sales], sites$: [], handler$: __IS_DEV__ ? test_sales$read_handler$ : ""},
            assignments$insert$: {code$: 31, trigger_type$: sys_trigger_type.rls_insert_permissive$, event_source$: [assignments], sites$: [], handler$: __IS_DEV__ ? assignments$insert_handler$ : ""},
            assignments$update$: {code$: 32, trigger_type$: sys_trigger_type.rls_update_permissive$, event_source$: [assignments], sites$: [], handler$: __IS_DEV__ ? assignments$update_handler$ : ""},
            assignments$delete$: {code$: 33, trigger_type$: sys_trigger_type.rls_delete_permissive$, event_source$: [assignments], sites$: [], handler$: __IS_DEV__ ? assignments$delete_handler$ : ""},
            test_rates$insert$: {code$: 34, trigger_type$: sys_trigger_type.rls_insert_permissive$, event_source$: [test_rates], sites$: [], handler$: __IS_DEV__ ? test_rates$insert_handler$ : ""},
            test_rates$update$: {code$: 35, trigger_type$: sys_trigger_type.rls_update_permissive$, event_source$: [test_rates], sites$: [], handler$: __IS_DEV__ ? test_rates$update_handler$ : ""},
            test_rates$delete$: {code$: 36, trigger_type$: sys_trigger_type.rls_delete_permissive$, event_source$: [test_rates], sites$: [], handler$: __IS_DEV__ ? test_rates$delete_handler$ : ""},
            test_full$insert$: {code$: 37, trigger_type$: sys_trigger_type.rls_insert_permissive$, event_source$: [test_full], sites$: [], handler$: __IS_DEV__ ? test_full$insert_handler$ : ""},
            test_full$update$: {code$: 38, trigger_type$: sys_trigger_type.rls_update_permissive$, event_source$: [test_full], sites$: [], handler$: __IS_DEV__ ? test_full$update_handler$ : ""},
            test_full$delete$: {code$: 39, trigger_type$: sys_trigger_type.rls_delete_permissive$, event_source$: [test_full], sites$: [], handler$: __IS_DEV__ ? test_full$delete_handler$ : ""},
            test_calendar$insert$: {code$: 40, trigger_type$: sys_trigger_type.rls_insert_permissive$, event_source$: [test_calendar], sites$: [], handler$: __IS_DEV__ ? test_calendar$insert_handler$ : ""},
            test_calendar$update$: {code$: 41, trigger_type$: sys_trigger_type.rls_update_permissive$, event_source$: [test_calendar], sites$: [], handler$: __IS_DEV__ ? test_calendar$update_handler$ : ""},
            test_calendar$delete$: {code$: 42, trigger_type$: sys_trigger_type.rls_delete_permissive$, event_source$: [test_calendar], sites$: [], handler$: __IS_DEV__ ? test_calendar$delete_handler$ : ""},
            test_period$insert$: {code$: 43, trigger_type$: sys_trigger_type.rls_insert_permissive$, event_source$: [test_period], sites$: [], handler$: __IS_DEV__ ? test_period$insert_handler$ : ""},
            test_period$update$: {code$: 44, trigger_type$: sys_trigger_type.rls_update_permissive$, event_source$: [test_period], sites$: [], handler$: __IS_DEV__ ? test_period$update_handler$ : ""},
            test_period$delete$: {code$: 45, trigger_type$: sys_trigger_type.rls_delete_permissive$, event_source$: [test_period], sites$: [], handler$: __IS_DEV__ ? test_period$delete_handler$ : ""},
            test_nodes$insert$: {code$: 46, trigger_type$: sys_trigger_type.rls_insert_permissive$, event_source$: [test_nodes], sites$: [], handler$: __IS_DEV__ ? test_nodes$insert_handler$ : ""},
            test_nodes$update$: {code$: 47, trigger_type$: sys_trigger_type.rls_update_permissive$, event_source$: [test_nodes], sites$: [], handler$: __IS_DEV__ ? test_nodes$update_handler$ : ""},
            test_nodes$delete$: {code$: 48, trigger_type$: sys_trigger_type.rls_delete_permissive$, event_source$: [test_nodes], sites$: [], handler$: __IS_DEV__ ? test_nodes$delete_handler$ : ""},
            test_links$insert$: {code$: 49, trigger_type$: sys_trigger_type.rls_insert_permissive$, event_source$: [test_links], sites$: [], handler$: __IS_DEV__ ? test_links$insert_handler$ : ""},
            test_links$update$: {code$: 50, trigger_type$: sys_trigger_type.rls_update_permissive$, event_source$: [test_links], sites$: [], handler$: __IS_DEV__ ? test_links$update_handler$ : ""},
            test_links$delete$: {code$: 51, trigger_type$: sys_trigger_type.rls_delete_permissive$, event_source$: [test_links], sites$: [], handler$: __IS_DEV__ ? test_links$delete_handler$ : ""},
            test_sort$insert$: {code$: 52, trigger_type$: sys_trigger_type.rls_insert_permissive$, event_source$: [test_sort], sites$: [], handler$: __IS_DEV__ ? test_sort$insert_handler$ : ""},
            test_sort$update$: {code$: 53, trigger_type$: sys_trigger_type.rls_update_permissive$, event_source$: [test_sort], sites$: [], handler$: __IS_DEV__ ? test_sort$update_handler$ : ""},
            test_sort$delete$: {code$: 54, trigger_type$: sys_trigger_type.rls_delete_permissive$, event_source$: [test_sort], sites$: [], handler$: __IS_DEV__ ? test_sort$delete_handler$ : ""},
            test_nested$insert$: {code$: 55, trigger_type$: sys_trigger_type.rls_insert_permissive$, event_source$: [test_nested], sites$: [], handler$: __IS_DEV__ ? test_nested$insert_handler$ : ""},
            test_nested$update$: {code$: 56, trigger_type$: sys_trigger_type.rls_update_permissive$, event_source$: [test_nested], sites$: [], handler$: __IS_DEV__ ? test_nested$update_handler$ : ""},
            test_nested$delete$: {code$: 57, trigger_type$: sys_trigger_type.rls_delete_permissive$, event_source$: [test_nested], sites$: [], handler$: __IS_DEV__ ? test_nested$delete_handler$ : ""},
            test_union$insert$: {code$: 58, trigger_type$: sys_trigger_type.rls_insert_permissive$, event_source$: [test_union], sites$: [], handler$: __IS_DEV__ ? test_union$insert_handler$ : ""},
            test_union$update$: {code$: 59, trigger_type$: sys_trigger_type.rls_update_permissive$, event_source$: [test_union], sites$: [], handler$: __IS_DEV__ ? test_union$update_handler$ : ""},
            test_union$delete$: {code$: 60, trigger_type$: sys_trigger_type.rls_delete_permissive$, event_source$: [test_union], sites$: [], handler$: __IS_DEV__ ? test_union$delete_handler$ : ""},
            object_before_write$: {code$: 61, trigger_type$: sys_trigger_type.before_write$, event_source$: [test_partner, manual_item, test_document, test_folder, test_wire, exchange_nodes, other_nodes, test_property, test_settings], sites$: [], handler$: __IS_DEV__ ? object_before_write_handler$ : ""},
            records_before_write$: {code$: 62, trigger_type$: sys_trigger_type.before_write$, event_source$: [assignments, test_rates, test_full, test_calendar, test_period, test_nodes, test_links, test_sort, test_nested, test_union, test_movements, test_private_movements, test_prices, test_stock, test_sales], sites$: [], handler$: __IS_DEV__ ? records_before_write_handler$ : ""},
            object_on_write$: {code$: 63, trigger_type$: sys_trigger_type.on_write$, event_source$: [test_partner, manual_item, test_document, test_folder, test_wire, exchange_nodes, other_nodes, test_property, test_settings], sites$: [], handler$: __IS_DEV__ ? object_on_write_handler$ : ""},
            records_on_write$: {code$: 64, trigger_type$: sys_trigger_type.on_write$, event_source$: [assignments, test_rates, test_full, test_calendar, test_period, test_nodes, test_links, test_sort, test_nested, test_union, test_movements, test_private_movements, test_prices, test_stock, test_sales], sites$: [], handler$: __IS_DEV__ ? records_on_write_handler$ : ""},
            object_before_delete$: {code$: 65, trigger_type$: sys_trigger_type.before_delete$, event_source$: [test_partner, manual_item, test_document, test_folder, test_wire, exchange_nodes, other_nodes, test_property, test_settings], sites$: [], handler$: __IS_DEV__ ? object_before_delete_handler$ : ""},
            object_on_delete$: {code$: 66, trigger_type$: sys_trigger_type.on_delete$, event_source$: [test_partner, manual_item, test_document, test_folder, test_wire, exchange_nodes, other_nodes, test_property, test_settings], sites$: [], handler$: __IS_DEV__ ? object_on_delete_handler$ : ""},
        } as const satisfies SpecValues<Trigger>),
    } as const satisfies MdModelClassSpec<Trigger>;
}
/*MD>>*/
