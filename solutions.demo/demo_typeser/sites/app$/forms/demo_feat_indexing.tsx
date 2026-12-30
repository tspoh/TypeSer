import {md_form, sys_include_in_interface} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {demo_feature_ticket, demo_link_input, demo_sku, demo_subsystems, demo_warehouse, trigger, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_trial_balance, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template} from "../md";
import type {Ref} from "typeser/ref";
import {Decoration} from "typeser/ui/decoration";
import {sys_ui_f_button, sys_ui_form_command} from "typeser/ui-items";
import {findReferencesForm$, referenceWindow$} from "src/platform/ui/form/reference-tools";
import {SystemCapability, TypeCapability} from "src/platform/runtime/live-capabilities";
import {formCommand$, withObjectCommandErrors$} from "typeser/commands"
import styles from "../../../shared-ui/feature-list.module.css"
import {featureGuide$} from "../../../shared-ui/feature-guide";

import {formApplicationContext$} from "src/platform/runtime/application-context";

import {callCustomTrigger$} from "src/platform/runtime/custom-trigger-runtime";
import {lockDataForEdit_$, unlockDataForEdit_$} from "src/platform/runtime/persistent-runtime-api";

// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_indexing
export class demo_feat_indexing extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-indexing", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.model$, navigation_text$: "PostgreSQL UUID domains, representation indexes, optimistic versions, pessimistic edit locks, Find references, Delete marked, settings", code$: 2633, description$: "PostgreSQL storage, metadata & admin tools"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form$
    const {Guide$, Result$, SettingsResult$, ConflictResult$, EditLockResult$} = createMaterializedItems_$(Decoration)
    const {Inspect$, Settings$, References$, Marked$, Conflict$, EditLock$} = createMaterializedItems_$(sys_ui_f_button)
    let ticket$: Ref<demo_feature_ticket> | undefined
    const ensureTicket$ = async () => {
        if (!ticket$) {
            const exercise$ = demo_feature_ticket.create_new_$()
            exercise$.description$ = "Storage showcase · version check"
            exercise$.owner$ = demo_warehouse.getRef$(demo_warehouse.north$.ref_guid_$)
            await exercise$.write_$()
            ticket$ = demo_feature_ticket.getRef$(exercise$.ref$.ref_guid_$)
        }
        return ticket$
    }
    const inspect$ = async () => {
        const reply$ = await callCustomTrigger$(trigger.feature_contracts$, demo_link_input.adjust_value$({key$: "sku-storage"}))
        const details$ = reply$.ok ? reply$.data.message$ : reply$.messages$.map(message$ => message$.text$).join("\n")
        Result$.title$ = "configuration_version   " + JSON.stringify(formApplicationContext$(form$)?.init$.configuration_version) + "\n\n" + details$
    }
    const readSettings$ = () => withObjectCommandErrors$(form$, async () => {
        SettingsResult$.title$ = "Reading practice settings…"
        try {
            const reply$ = await callCustomTrigger$(trigger.feature_contracts$, demo_link_input.adjust_value$({key$: "settings"}))
            if (form$.lifetime_signal_$.aborted) return
            SettingsResult$.title$ = reply$.ok ? reply$.data.message$
                : reply$.messages$.map(message$ => message$.text$).join("\n") || "Practice settings are unavailable for this account."
        } catch (error$) {
            if (!form$.lifetime_signal_$.aborted) SettingsResult$.title$ = "Could not read practice settings."
            throw error$
        }
    }, "Read practice settings")
    const compete$ = () => withObjectCommandErrors$(form$, async () => {
        await ensureTicket$()
        if (!ticket$) throw new Error("The practice ticket is unavailable.")
        const [first$, stale$] = await Promise.all([ticket$.get_object_$(), ticket$.get_object_$()])
        if (!first$ || !stale$) throw new Error("The practice ticket is unavailable.")
        const initial$ = stale$.version$
        first$.description$ = "Storage showcase · accepted edit from v" + initial$
        await first$.write_$()
        stale$.description$ = "Storage showcase · stale edit"
        try {
            await stale$.write_$()
        } catch (error$) {
            if (!(error$ instanceof Error) || !error$.message.includes("changed by another session")) throw error$
            const current$ = await ticket$.get_object_$()
            if (!current$ || current$.version$ !== first$.version$ || current$.description$ !== first$.description$)
                throw new Error("The saved practice ticket changed during this comparison.")
            ConflictResult$.title$ = "Both drafts read v" + initial$ + ". The first saved v" + current$.version$ + ". PostgreSQL rejected the stale draft. Stored summary: " + current$.description$
            return
        }
        throw new Error("The stale draft unexpectedly saved.")
    }, "Compare concurrent writes")
    const testEditLock$ = () => withObjectCommandErrors$(form$, async () => {
        const ref$ = await ensureTicket$()
        const current$ = await ref$.get_object_$()
        if (!current$) throw new Error("The practice ticket is unavailable.")
        const firstForm$ = crypto.randomUUID(), secondForm$ = crypto.randomUUID()
        await lockDataForEdit_$(demo_feature_ticket, ref$.ref_guid_$, firstForm$, current$.version$)
        try {
            let refused$ = ""
            try {
                await lockDataForEdit_$(demo_feature_ticket, ref$.ref_guid_$, secondForm$, current$.version$)
            } catch (error$) {
                refused$ = error$ instanceof Error ? error$.message : String(error$)
            }
            if (!refused$) throw new Error("The second form unexpectedly acquired an already held edit lock.")
            await unlockDataForEdit_$(demo_feature_ticket, firstForm$)
            await lockDataForEdit_$(demo_feature_ticket, ref$.ref_guid_$, secondForm$, current$.version$)
            await unlockDataForEdit_$(demo_feature_ticket, secondForm$)
            EditLockResult$.title$ = "Form A locked v" + current$.version$ + ". Form B was immediately refused (" + refused$ + "). After Form A unlocked, Form B acquired and released the edit lock cleanly."
        } finally {
            await unlockDataForEdit_$(demo_feature_ticket, firstForm$).catch(() => undefined)
            await unlockDataForEdit_$(demo_feature_ticket, secondForm$).catch(() => undefined)
        }
    }, "Test pessimistic edit lock")
    return <Form$>
        {featureGuide$(form$, {
            source$: "forms/demo_feat_indexing.tsx",
            proves$: "Inspect the physical storage behind an SKU, reproduce a stale-version write conflict and exercise pessimistic LockDataForEdit.",
            steps$: [
                "Choose **Inspect PostgreSQL** and compare the reference domains, index names and lookup plan.",
                "Choose **Open practice settings** to compare the work day and planning horizon. With create and edit access, choose **Test version conflict** and **Test edit lock**.",
            ],
            excerpt$: "indexing",
            contract$: "The database checks the saved version on update and tracks per-form edit locks in a_edit_lock with automatic session cleanup.",
        })}
        <Guide$ title$="Inspect the physical SKU columns and the query plan chosen by PostgreSQL. The version and edit-lock exercises create a practice ticket at North and verify concurrent writes and exclusive form locks."/>
        <Inspect$ command$={formCommand$("Inspect PostgreSQL", inspect$)}/>
        <Result$ class_name$={styles.output}/>
        <Settings$ command$={formCommand$("Open practice settings", readSettings$)}/>
        <SettingsResult$ class_name$={styles.output}/>
        <Conflict$ command$={sys_ui_form_command.adjust_value$({title$: "Test version conflict", required_capability$: {type$: demo_feature_ticket.code$, mask$: TypeCapability.create | TypeCapability.edit}, action$: compete$})}/>
        <ConflictResult$ class_name$={styles.output}/>
        <EditLock$ command$={sys_ui_form_command.adjust_value$({title$: "Test edit lock", required_capability$: {type$: demo_feature_ticket.code$, mask$: TypeCapability.create | TypeCapability.edit}, action$: testEditLock$})}/>
        <EditLockResult$ class_name$={styles.output}/>
        <References$ command$={sys_ui_form_command.adjust_value$({title$: "Find references to Rolled oats",required_capability$: {system$: SystemCapability.findReferences},
            action$: () => findReferencesForm$(form$,demo_sku.oats$.ref_guid_$,"Rolled oats")})}/>
        <Marked$ command$={sys_ui_form_command.adjust_value$({title$: "Delete marked objects…",required_capability$: {system$: SystemCapability.deleteMarked},
            action$: () => form$.layout_states_$.manager$?.form_class_$.standard_forms_$.sys_ui_delete_marked_objects.open_$(referenceWindow$(form$))})}/>

    </Form$>
}
