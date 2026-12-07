// auto imports here:
/*<<MD*/
import {md_form, sys_include_in_interface} from "src/platform/metadata/metadata";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import {demo_subsystems, app_user, app_web_socket, configuration, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_link_input, demo_link_result, demo_practice_settings, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_request, demo_request_state, demo_sku, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_document, demo_stock_document$audit, demo_stock_document$expense, demo_stock_document$minimum, demo_stock_document$print, demo_stock_document$receipt, demo_stock_document$transfer, demo_stock_kind, demo_stock_line, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_uom, demo_warehouse, low_stock, sku_stock_template, trigger} from "../md";
import {Decoration} from "src/platform/ui/field/decoration/Decoration";
import {app_manager} from "src/platform/runtime/app-manager";
import type {Ref} from "src/platform/runtime/impl-ref";
import {sys_ui_f_group_usual} from "src/platform/ui/model/ui-items";
/*MD>>*/
// custom imports here:


import {withNavigationContext$} from "src/platform/auth/requested-user";
import styles from "../../../feature-list.module.css";


// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_index
export class demo_feat_index extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "demo-features", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.features$, navigation_text$: "Developer examples, working forms and source guides", code$: 2123, description$: "Developer guide"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form$
    const {Intro$} = createMaterializedItems_$(Decoration)
    const manager$ = () => form$.layout_states_$.manager$ as FForm<typeof app_manager> | undefined
    const pages$ = Object.values(configuration.children).filter((type$): type$ is typeof md_form =>
        type$.prototype instanceof md_form && type$ !== demo_feat_index && (type$ as typeof md_form).sub_system$?.parent$ === demo_subsystems.features$)
    const sections$ = [
        {group$: demo_subsystems.ledger$, related$: [["SKU stock", "/sku-stock"], ["Goods receipts", "/goods-receipts"]]},
        {group$: demo_subsystems.views$, related$: [["Items (SKUs)", "/items"], ["SKU stock", "/sku-stock"]]},
        {group$: demo_subsystems.developer$, related$: [["Warehouse Portal", "/api/sites/public/4/home"], ["Requests", "/requests"]]},
        {group$: demo_subsystems.security$, related$: [["Warehouse access", "/warehouse-access"], ["Attachments", "/attachments"]]},
        {group$: demo_subsystems.model$, related$: [["Properties by item kind", "/item-kind-properties"], ["Items (SKUs)", "/items"]]},
        {group$: demo_subsystems.forms$, related$: [["Goods receipts", "/goods-receipts"], ["Warehouses", "/warehouses"]]},
    ]
    const groups$ = createMaterializedItems_$(sys_ui_f_group_usual)
    const labels$ = createMaterializedItems_$(Decoration)
    const link$ = (id$: string, title$: string, href$: string) => {
        const Link$ = labels$[`Link${id$}$`]
        const external$ = href$.startsWith("/api/sites/")
        const route$ = external$ ? href$ : withNavigationContext$(href$)
        return <Link$ key={id$} title$={title$} link$={route$} target$={external$ ? "_blank" : undefined}
            rel$={external$ ? "noopener" : undefined} onNavigate$={external$ ? undefined : () => { void manager$()?.navigate_$?.(route$) }}/>
    }
    return <Form$>
        <Intro$ title$="Choose a working example, try it, then open Guide & source to see the implementation. The warehouse links take you to the same mechanisms in daily use." class_name$={styles.exercise}/>
        {sections$.map(({group$, related$}, index$) => {
            const Section$ = groups$[`Section${index$}$`], Cards$ = groups$[`Cards${index$}$`]
            const Purpose$ = labels$[`Purpose${index$}$`], Related$ = groups$[`Related${index$}$`]
            return <Section$ key={index$} title$={group$.description$} show_title$ horizontal_stretch$>
                <Purpose$ title$={group$.navigation_text$} class_name$={styles.observation}/>
                <Cards$ class_name$={styles.cards}>
                    {pages$.filter(page$ => page$.sub_system$ === group$).map(page$ => {
                        const Card$ = groups$[`Card${page$.code$}$`], Summary$ = labels$[`Summary${page$.code$}$`]
                        return <Card$ key={page$.name$} class_name$={styles.card}>
                            {link$(String(page$.code$), page$.description$, "/" + page$.route_path$)}
                            <Summary$ title$={page$.navigation_text$}/>
                        </Card$>
                    })}
                </Cards$>
                <Related$ class_name$={styles.related}>{related$.map(([title$, path$], at$) => link$(`Related${index$}_${at$}`, title$, path$))}</Related$>
            </Section$>
        })}
    </Form$>
}
