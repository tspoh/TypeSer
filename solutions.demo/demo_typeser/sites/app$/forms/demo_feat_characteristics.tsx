// auto imports here:
/*<<MD*/
import {md_form, sys_include_in_interface, sys_any_scalar_ref_union} from "typeser";
import {demo_subsystems, app_user, app_web_socket, configuration, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_link_input, demo_link_result, demo_practice_settings, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_request, demo_request_state, demo_sku, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_document, demo_stock_document$audit, demo_stock_document$expense, demo_stock_document$minimum, demo_stock_document$print, demo_stock_document$receipt, demo_stock_document$transfer, demo_stock_kind, demo_stock_line, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_uom, demo_warehouse, low_stock, sku_stock_template, trigger} from "../md";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {Decoration} from "typeser/ui/decoration";
import {sys_ui_f_button, sys_ui_f_group_command_bar} from "src/platform/ui/model/ui-items";
import type {Ref} from "typeser/ref";
/*MD>>*/
// custom imports here:
import styles from "../../../feature-list.module.css"
import {ObjectCharacteristicValuesDraft$} from "src/platform/runtime/characteristic-object-runtime"

import {openReferenceObject$} from "src/platform/ui/form/reference-tools"
import {recordView$, type RecordView$} from "../../../record-view"
import {formCommand$, withObjectCommandErrors$} from "typeser/commands"
import {featureGuide$} from "../../../feature-guide";

// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_characteristics
export class demo_feat_characteristics extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-characteristics", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.model$, navigation_text$: "Compare properties on two items, folder storage and characteristic filters", code$: 3494, description$: "SKU characteristics & hierarchy"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form$
    const {Intro$, Values$, OpenProperties$, OpenAssignments$, OpenItems$} = createMaterializedItems_$(Decoration)
    const {Actions$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Oats$, Tea$, Folder$, Open$} = createMaterializedItems_$(sys_ui_f_button)
    const {Rows$} = createMaterializedItems_$(sys_ui_f_dynamic_view<RecordView$<typeof demo_sku>>)
    let selected$ = demo_sku.oats$
    let selection$ = 0
    const inspect$ = (sample$: demo_sku) => withObjectCommandErrors$(form$, async () => {
        const revision$ = ++selection$
        selected$ = sample$
        Values$.title$ = "Reading item properties…"
        const ref$ = demo_sku.getRef$(sample$.ref_guid_$)
        const object$ = await ref$.get_object_$()
        if (!object$) throw new Error("This item is unavailable.")
        if (revision$ !== selection$ || form$.lifetime_signal_$.aborted) return
        if (object$.is_group$) {
            Rows$.visible$ = false
            Values$.title$ = "Pantry is a folder. Its item-only kind and unit are SQL NULL. The description and parent remain available."
            return
        }
        const draft$ = new ObjectCharacteristicValuesDraft$(object$)
        const values$ = await draft$.read_$(object$.kind$.ref_guid_$, form$.lifetime_signal_$)
        if (revision$ !== selection$ || form$.lifetime_signal_$.aborted) return
        Values$.title$ = [object$.description$ + " · " + object$.kind$.description$,
            ...values$.entries$.map(entry$ => entry$.title$ + " (" + entry$.value_type$.description$ + ") = " + (entry$.value$ == null ? "Not set" : String(entry$.value$)))].join("\n")
        Rows$.visible$ = true
        Rows$.characteristic_kind_$ = sys_any_scalar_ref_union.adjust_value$(object$.kind$)
    }, "Inspect item characteristics")
    return <Form$>
        <Intro$ title$="Compare the fields and stored values for two items and their folder. Choose an item kind in the list to add its characteristics as columns or filters."/>
        {featureGuide$(form$, {
            source$: "md.tsx",
            proves$: "Give ingredients and finished goods different typed properties while keeping their catalog in one table.",
            steps$: [
                "Choose **Inspect Rolled oats**, then **Inspect Black tea** and compare the property names, types and values.",
                "Inspect **Pantry** to see how a folder differs. Open **Items (SKUs)** and choose an item kind to filter by a characteristic.",
            ],
            excerpt$: "characteristics",
            contract$: "Assignments and values are rows. Item-only fields use SQL NULL on folders, while fields allowed on folders and items retain their typed values.",
        })}
        <Actions$ auto_fill$={false} hide_all_actions$>
            <Oats$ command$={formCommand$("Inspect Rolled oats", () => inspect$(demo_sku.oats$))}/>
            <Tea$ command$={formCommand$("Inspect Black tea", () => inspect$(demo_sku.tea$))}/>
            <Folder$ command$={formCommand$("Inspect Pantry folder", () => inspect$(demo_sku.pantry$))}/>
            <Open$ command$={formCommand$("Open selected card", () => openReferenceObject$(form$, selected$.ref_guid_$))}/>
        </Actions$>
        <Values$ class_name$={styles.output} title$="Choose a sample to read its stored values."/>
        <Rows$ data_path$={recordView$(demo_sku)} read_only$ horizontal_stretch$ height_in_table_rows$={7}/>
        <OpenProperties$ title$="Item properties" link$="/item-properties"/>
        <OpenAssignments$ title$="Properties by item kind" link$="/item-kind-properties"/>
        <OpenItems$ title$="Items (SKUs) · characteristic filters" link$="/items"/>
    </Form$>
}
