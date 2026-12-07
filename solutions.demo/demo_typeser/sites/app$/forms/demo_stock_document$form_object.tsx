// auto imports here:
/*<<MD*/
import {md_form, sys_include_in_interface} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {demo_stock_document, app_user, app_web_socket, configuration, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_link_input, demo_link_result, demo_practice_settings, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_request, demo_request_state, demo_sku, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_document$audit, demo_stock_document$expense, demo_stock_document$minimum, demo_stock_document$print, demo_stock_document$receipt, demo_stock_document$transfer, demo_stock_kind, demo_stock_line, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_subsystems, demo_uom, demo_warehouse, low_stock, sku_stock_template, trigger} from "../md";
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import {sys_ui_f_button, sys_ui_f_field_input, sys_ui_f_field_label, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_usual, sys_ui_f_table_view} from "src/platform/ui/model/ui-items";
import {Decoration} from "typeser/ui/decoration";
import type {Ref} from "typeser/ref";
import {ui_enum_column_edit_mode} from "src/platform/ui/model/ui-enums";
/*MD>>*/
// custom imports here:
import {isEmptyRef$, refGuid$, sameRef$} from "typeser/ref";
import {formCommand$} from "typeser/commands";

import {useEffect, useState} from "react";

import {attachmentFilesTab$} from "../../../attachments";
import {readWarehouseStock$} from "../../../warehouse-stock";
import styles from "../../../work-features.module.css";

// auto code here:
/*<<MD*/
export type Form = typeof demo_stock_document$form_object
export class demo_stock_document$form_object extends md_form {
    static readonly owner$: typeof demo_stock_document
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({owner$: demo_stock_document, render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, main_object_form$: true, code$: 3466, description$: "Warehouse document"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
export interface demo_stock_document$form_object extends demo_stock_document {
    parameters$: Sys_ui_form_parameters & {main$: demo_stock_document}
}

function SkuDetail({refValue, load, code}: {refValue: Ref<demo_sku>; load: (ref: Ref<demo_sku>) => Promise<demo_sku | undefined>; code: boolean}) {
    const [result, setResult] = useState<{ref: Ref<demo_sku>; item?: demo_sku; error?: string}>()
    useEffect(() => {
        let current = true
        if (!isEmptyRef$(refValue)) void load(refValue).then(
            item => {if (current) setResult({ref: refValue, item})},
            error => {if (current) setResult({ref: refValue, error: String(error)})})
        return () => {current = false}
    }, [refValue, load])
    if (result?.ref !== refValue) return null
    if (!result.item) return <span title={result.error}>Unavailable</span>
    return <>{code ? result.item.code$ : result.item.uom$.description$}</>
}

function FormJSX(form$: FForm<Form>) {
    const skuReads$ = new Map<Ref<demo_sku>, Promise<demo_sku | undefined>>()
    const loadSku$ = (ref$: Ref<demo_sku>) => {
        const existing$ = skuReads$.get(ref$)
        if (existing$) return existing$
        const loading$ = ref$.get_object_$().catch(error$ => {skuReads$.delete(ref$); throw error$})
        skuReads$.set(ref$, loading$)
        return loading$
    }
    const {Form$, path_$, use$, createMaterializedItems_$} = form$
    const {Commands$, LineCommands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Kind$, Number$, Date$, Warehouse$, Destination$, Sku$, Quantity$, Plan$, Fact$, Unit$, Code$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Lines$} = createMaterializedItems_$(sys_ui_f_table_view<typeof form$.lines$>)
    const {Pages$} = createMaterializedItems_$(sys_ui_f_group_pages)
    const {Items$} = createMaterializedItems_$(sys_ui_f_group_page)
    const {Header$, LineArea$} = createMaterializedItems_$(sys_ui_f_group_usual)
    const {Fill$} = createMaterializedItems_$(sys_ui_f_button)
    const {Message$, Prefix$} = createMaterializedItems_$(Decoration)
    const {LineGuide$} = createMaterializedItems_$(sys_ui_f_field_label)
    const minimum$ = sameRef$(form$.kind$, demo_stock_kind.minimum$)
    const audit$ = sameRef$(form$.kind$, demo_stock_kind.audit$)
    const transfer$ = sameRef$(form$.kind$, demo_stock_kind.transfer$)
    const originalWarehouse$ = form$.warehouse$
    let revision$ = 0
    const showPrefix$ = async () => {
        const selection$ = form$.warehouse$
        Prefix$.title$ = ""
        if (form$.code$ && originalWarehouse$ === selection$) return
        if (transfer$) { Prefix$.title$ = "Number series: TBW"; return }
        if (isEmptyRef$(selection$)) return
        try {
            const warehouse$ = await selection$.get_object_$()
            if (form$.warehouse$ === selection$ && warehouse$ && !warehouse$.is_group$) Prefix$.title$ = "Number series: " + warehouse$.code$
        } catch (error$) {
            if (form$.warehouse$ === selection$) Message$.title$ = error$ instanceof Error ? error$.message : String(error$)
        }
    }
    void showPrefix$()
    use$(path_$.warehouse$)(() => {
        revision$++
        if (audit$) form$.lines$.clear()
        Message$.title$ = ""
        void showPrefix$()
    })
    use$(path_$.date$)(() => { revision$++ })
    const fill$ = async () => {
        const current$ = ++revision$
        if (isEmptyRef$(form$.warehouse$)) { Message$.title$ = "Select a warehouse first."; return }
        try {
            const auditRef$ = demo_stock_document.getRef$(refGuid$(form$.parameters$.main$))
            const rows$ = await readWarehouseStock$(demo_stock_balance_input, trigger.demo_stock_balance$, form$.warehouse$, auditRef$, form$.date$)
            if (current$ !== revision$ || form$.lifetime_signal_$.aborted) return
            const counted$ = new Map([...form$.lines$].map(row$ => [refGuid$(row$.sku$), row$.actual$]))
            form$.lines$.clear()
            for (const row$ of rows$) {
                if (row$.folder_row$) continue
                const actual$ = counted$.get(refGuid$(row$.sku$)) ?? 0
                if (row$.quantity$ !== 0 || actual$ !== 0) form$.lines$.addLast({sku$: row$.sku$, plan$: row$.quantity$, actual$})
            }
            Message$.title$ = form$.lines$.firstRow ? "Plan filled. Enter the counted quantities." : "No stock at this warehouse."
        } catch (error$) {
            if (current$ === revision$) Message$.title$ = error$ instanceof Error ? error$.message : String(error$)
        }
    }
    return <Form$ auto_fill_check$>
        <Commands$/>
        <Header$ class_name$={styles.documentHeader} show_title$={false}>
        <Kind$ data_path$={path_$.kind$} read_only$/>
        <Number$ title$="Document number" data_path$={path_$.code$}/>
        <Prefix$/>
        <Date$ data_path$={path_$.date$} width$={26}/>
        <Warehouse$ title$={transfer$ ? "From warehouse" : "Warehouse"} data_path$={path_$.warehouse$} auto_mark_incomplete$/>
        {transfer$ && <Destination$ data_path$={path_$.destination$} auto_mark_incomplete$/>}
        </Header$>
        <Pages$ vertical_stretch$ horizontal_stretch$><Items$ title$="Lines" vertical_stretch$ horizontal_stretch$>
        <LineCommands$ command_source$={Lines$}>
            {audit$ && <Fill$ command$={formCommand$("Fill quantity plan", fill$, {modifies_stored_data$: true})}/>}
        </LineCommands$>
        <Message$/>
        <LineArea$ class_name$={styles.stockLineArea}>
            <Lines$ use_alternation_row_color$ data_path$={path_$.lines$} height_in_table_rows$={10} vertical_stretch$ footer$>
                <Sku$ title$="SKU" data_path$={Lines$.rowPath_$.sku$} edit_mode$={ui_enum_column_edit_mode.directly$} footer_text$="Total"/>
                {audit$ ? <Plan$ title$="Quantity plan" data_path$={Lines$.rowPath_$.plan$} read_only$ footer_data_path$={path_$.lines$.totals_$.plan$}/> : <Quantity$ title$={minimum$ ? "Minimum stock" : "Quantity"} data_path$={Lines$.rowPath_$.quantity$} edit_mode$={ui_enum_column_edit_mode.directly$} footer_data_path$={path_$.lines$.totals_$.quantity$}/>}
                {audit$ && <Fact$ title$="Quantity fact" data_path$={Lines$.rowPath_$.actual$} edit_mode$={ui_enum_column_edit_mode.directly$} footer_data_path$={path_$.lines$.totals_$.actual$}/>}
                <Unit$ title$="Unit of measure" data_path$={Lines$.rowPath_$.sku$.uom$} read_only$ custom_table_cell$={(use$, row$: demo_stock_line) => <SkuDetail refValue={use$(row$.sku$)[0]} load={loadSku$} code={false}/>}/>
                <Code$ title$="SKU code" data_path$={Lines$.rowPath_$.sku$.code$} read_only$ custom_table_cell$={(use$, row$: demo_stock_line) => <SkuDetail refValue={use$(row$.sku$)[0]} load={loadSku$} code/>}/>
            </Lines$>
        </LineArea$>
        <LineGuide$ markdown$ title$={audit$
            ? "**Counting stock.** Fill the plan, then enter what you counted in **Quantity fact**. The footer totals the planned and counted quantities separately. On a phone, open a line to enter its count."
            : minimum$ ? "**Setting a minimum.** Enter each SKU once and its minimum quantity for the selected warehouse. Posting sets the threshold from the document date. Open **SKU stock** to see which items are below it."
            : "**Entering lines.** Choose **Add row**, select an SKU, enter the quantity and press **Enter** to accept it. The footer adds the quantities as you work. On a phone, **Add row** opens a separate line editor."}/>
        </Items$>{attachmentFilesTab$(form$, demo_attachment, demo_attachment_owner)}</Pages$>
    </Form$>
}
