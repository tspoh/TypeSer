// auto imports here:
/*<<MD*/
import {attr_ref, attr_scalar, md_form, sys_bool, sys_include_in_interface, sys_timestamp} from "src/platform/metadata/metadata";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import type {Ref} from "src/platform/runtime/impl-ref";
import {demo_feat_decimal, demo_feat_ui_date, demo_subsystems, demo_warehouse, app_user, app_web_socket, configuration, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_feat_capacity, demo_feat_cascade_line, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_link_input, demo_link_result, demo_practice_settings, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_request, demo_request_state, demo_sku, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_document, demo_stock_document$audit, demo_stock_document$expense, demo_stock_document$minimum, demo_stock_document$print, demo_stock_document$receipt, demo_stock_document$transfer, demo_stock_kind, demo_stock_line, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_uom, low_stock, sku_stock_template, trigger} from "../md";
/*MD>>*/
// custom imports here:
import {workFeature$} from "../../../work-features";

// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_work_turnovers
export class demo_feat_work_turnovers extends md_form {
    declare warehouse$: Ref<demo_warehouse>
    declare begin$: Date
    declare end$: Date
    declare tariff_day$: Date
    declare rate$: number
    declare monthly$: boolean
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "features-work-turnovers", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.ledger$, navigation_text$: "Turnover register, daily storage rates, independent periodic SliceFirst and SliceLast, reservation locks", code$: 2415, description$: "Turnovers, slices & locks"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse"}, begin$: {role: attr_scalar, type: sys_timestamp, code$: 2, description$: "Period start"}, end$: {role: attr_scalar, type: sys_timestamp, code$: 3, description$: "Period end"}, tariff_day$: {role: attr_scalar, type: demo_feat_ui_date, code$: 5, description$: "Effective day / slice boundary"}, rate$: {role: attr_scalar, type: demo_feat_decimal, code$: 6, description$: "Rate per pallet per day"}, monthly$: {role: attr_scalar, type: sys_bool, code$: 4, description$: "Monthly buckets"}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    return workFeature$(form$, demo_warehouse, demo_feat_work_entry, demo_feat_entry_kind, demo_feat_ledger_input,
        trigger.demo_feat_work_summary$, demo_feat_tariff)
}
