// auto imports here:
/*<<MD*/
import {md_form, sys_include_in_interface} from "src/platform/metadata/metadata";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import {demo_attachment, app_user, app_web_socket, configuration, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_link_input, demo_link_result, demo_practice_settings, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_request, demo_request_state, demo_sku, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_document, demo_stock_document$audit, demo_stock_document$expense, demo_stock_document$minimum, demo_stock_document$print, demo_stock_document$receipt, demo_stock_document$transfer, demo_stock_kind, demo_stock_line, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_subsystems, demo_uom, demo_warehouse, low_stock, sku_stock_template, trigger} from "../md";
import type {Ref} from "src/platform/runtime/impl-ref";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {sys_ui_f_group_command_bar} from "src/platform/ui/model/ui-items";
import {ui_enum_row_actions_show_type} from "src/platform/ui/model/ui-enums";
/*MD>>*/
// custom imports here:

import {attachmentActions$, attachmentView$} from "../../../attachments";
// auto code here:
/*<<MD*/
export type Form = typeof demo_owned_attachments
export class demo_owned_attachments extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({owner$: demo_attachment, render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, main_list_form$: true, code$: 2112, description$: "Attachments"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
export interface demo_owned_attachments {
    parameters$: Sys_ui_form_parameters & {attachment_owner$?: NonNullable<demo_attachment["owner$"]>}
}

function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form$
    const owner$ = demo_attachment_owner.adjust_value$(form$.parameters$.attachment_owner$)
    const view$ = attachmentView$(demo_attachment, owner$)
    const {List$} = createMaterializedItems_$(sys_ui_f_dynamic_view)
    const {Commands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    form$.set_main_item_$(List$)
    return <Form$>
        <Commands$ auto_fill$={!owner$} hide_all_actions$={!!owner$}>
            {owner$ && attachmentActions$(form$, demo_attachment, List$, () => owner$)}
        </Commands$>
        <List$ use_alternation_row_color$ row_actions_show_type$={owner$ ? ui_enum_row_actions_show_type.dont_show$ : ui_enum_row_actions_show_type.auto$} data_path$={view$} automatic_object_commands$={!owner$} read_only$={!!owner$}/>
    </Form$>
}
