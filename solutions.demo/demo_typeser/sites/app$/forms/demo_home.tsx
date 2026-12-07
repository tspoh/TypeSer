// auto imports here:
/*<<MD*/
import {md_form} from "src/platform/metadata/metadata";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import {app_user, app_web_socket, configuration, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_link_input, demo_link_result, demo_practice_settings, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_request, demo_request_state, demo_sku, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_document, demo_stock_document$audit, demo_stock_document$expense, demo_stock_document$minimum, demo_stock_document$print, demo_stock_document$receipt, demo_stock_document$transfer, demo_stock_kind, demo_stock_line, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_subsystems, demo_uom, demo_warehouse, low_stock, sku_stock_template, trigger} from "../md";
import {Decoration} from "src/platform/ui/field/decoration/Decoration";
import {sys_ui_f_button, sys_ui_f_field_label, sys_ui_f_group_usual, sys_ui_form_command} from "src/platform/ui/model/ui-items";
import type {Ref} from "src/platform/runtime/impl-ref";
/*MD>>*/
// custom imports here:
import {FormWarehousePerspectives} from "../../../warehouse-perspectives"
import {openApplicationSite$} from "src/platform/ui/form/application-site-command";

import styles from "../../../demo-home.module.css";

// auto code here:
/*<<MD*/
export type Form = typeof demo_home
export class demo_home extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "home", main_home_form$: true, navigation_text$: "Warehouse ERP, developer feature search, Warehouse Portal and MCP integration", code$: 204, description$: "Home"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form;
    const {Welcome$, Warehouse$, Features$, SitesGuide$, Local$, Philosophy$} = createMaterializedItems_$(sys_ui_f_field_label);
    const {Header$, Sections$, Sites$, LocalSection$} = createMaterializedItems_$(sys_ui_f_group_usual);
    const {About$, LocalSetup$, FullPhilosophy$} = createMaterializedItems_$(Decoration);
    const {OpenIntegration$} = createMaterializedItems_$(sys_ui_f_button);
    const {Perspectives$} = form.createItems_$(FormWarehousePerspectives);
    return <Form$ class_name$={styles.home}>
        <Header$ class_name$={styles.header}>
            <Welcome$ markdown$ title$="# Explore the TypeSer warehouse"/>
            <About$ title$="About TypeSer" link$="/" target$="_blank" rel$="noopener"/>
        </Header$>
        <Sections$ class_name$={styles.sections}>
            <Warehouse$ class_name$={styles.section} markdown$ title$={[
                "## Start with Warehouse ERP",
                "- [SKU stock](/sku-stock) — expand Pantry. North holds 71 kg of rolled oats against an 80 kg minimum. Print the report or export it to Excel.",
                "- [Items (SKUs)](/items) — open Rolled oats to see the shelf life inherited from its item kind.",
                "- [Goods receipts](/goods-receipts) — open NTH000001 for its receiving note, stock lines and print form.",
                "- [Stock movements](/stock-movements) — trace a quantity back to its posting document.",
            ].join("\n")}/>
            <Features$ class_name$={styles.section} markdown$ title$={[
                "## Interactive platform examples",
                "- [Balance, turnovers & periods](/feature-turnovers)",
                "- [ERP controls, periods & pinned columns](/feature-erp-controls)",
                "- [Print, spreadsheets and XLSX](/feature-print)",
                "- [Grouping, filters and appearance](/feature-grouping)",
                "- [Text-to-View](/feature-text-view)",
                "- [One model, three sites](/feature-sites)",
                "- [Browse all 17 examples](/demo-features)",
            ].join("\n")}/>
            <Sites$ class_name$={styles.section}>
                <SitesGuide$ markdown$ title$={[
                    "## One model, three sites",
                    "The workspace and Warehouse Portal share stock and warehouse permissions. Sign in to compare the West and East managers. After signing in, open [Requests](/requests) to see your own requests. The integration site exposes the same workflow over MCP.",
                ].join("\n\n")}/>
                <Perspectives$ form={form}/>
                <OpenIntegration$ class_name$={styles.integration} title$="Open Integration / MCP ↗" command$={sys_ui_form_command.adjust_value$({title$: "Open integration site", action$: () => openApplicationSite$(form, 3, "www")})}/>
            </Sites$>
            <LocalSection$ class_name$={styles.section}>
                <Local$ markdown$ title$={[
                    "## Try editing locally",
                    "Visitors can explore the online demo in read-only mode. Run a local copy to post a receipt, edit a form or change a stock policy. Use **Search navigation** to find each example by name.",
                    "[Showroom](https://showroom.click/) runs another application built on TypeSer.",
                ].join("\n\n")}/>
                <LocalSetup$ class_name$={styles.localSetup} title$="Run the demo locally ↗" link$="/#local-setup" target$="_blank" rel$="noopener"/>
            </LocalSection$>
        </Sections$>
        <Philosophy$ markdown$ title$={[
            "### Why TypeSer",
            "A field keeps its TypeScript name in PostgreSQL. The dollar suffix lets production builds shorten browser properties. PostgreSQL applies the same posting rules for a form, API or MCP tool.",
        ].join("\n\n")}/>
        <FullPhilosophy$ title$="Read the full TypeSer philosophy ↗" link$="/philosophy.html" target$="_blank" rel$="noopener"/>
    </Form$>;
}
