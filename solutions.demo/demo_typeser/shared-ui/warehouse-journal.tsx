import {ui_enum_row_actions_show_type, ui_enum_table_selection_mode} from "src/platform/ui/model/ui-enums";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {sys_ui_f_field, sys_ui_f_field_label, sys_ui_f_group_command_bar} from "src/platform/ui/model/ui-items";
import type {FForm} from "src/platform/ui/contracts/types-ui";
import type {Ref} from "src/platform/runtime/impl-ref";
import type {demo_stock_document, demo_stock_kind} from "../md";
import type {attr_field, md_form} from "src/platform/metadata/metadata";
import {recordView$, type RecordView$} from "./record-view";
import {q_schema_data_set_field, type q_schema_field_use_restriction} from "src/platform/query/query-metadata";

type JournalForm$ = Pick<FForm<typeof md_form>, "Form$" | "createMaterializedItems_$" | "set_main_item_$">

export function warehouseJournal$(form$: JournalForm$, documents$: typeof demo_stock_document, kind$: Ref<demo_stock_kind>, transfer$: boolean) {
    const {Form$, createMaterializedItems_$} = form$
    const {Commands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Entries$} = createMaterializedItems_$(sys_ui_f_dynamic_view<RecordView$<typeof demo_stock_document>>)
    const {Number$, Date$, Posted$, Deleted$, Warehouse$, Destination$} = createMaterializedItems_$(sys_ui_f_field)
    const {JournalGuide$} = createMaterializedItems_$(sys_ui_f_field_label)
    form$.set_main_item_$(Entries$)
    const fields$ = documents$.fields_$
    const journal$ = recordView$(documents$, {field$: fields$.kind$, ref$: kind$})
    journal$.auto_fill_available_fields$ = false
    const addField$ = (field$: attr_field, restriction$: Partial<Pick<q_schema_field_use_restriction, "group$" | "order$" | "field$" | "condition$">> = {}) => {
        journal$.fields$.addLast({field$: q_schema_data_set_field.adjust_value$({field$: field$.name$, use_restriction$: restriction$})})
    }
    addField$(fields$.code$, {group$: true})
    addField$(fields$.date$, {group$: true})
    addField$(fields$.posted$, {order$: true})
    addField$(fields$.is_deleted$, {group$: true, order$: true})
    addField$(fields$.warehouse$)
    if (transfer$) addField$(fields$.destination$)
    // The fixed journal filter uses the document kind.
    addField$(fields$.kind$, {field$: true, condition$: true, group$: true, order$: true})
    Entries$.data_path$ = journal$
    Entries$.on_create_object$ = draft$ => {
        if (!(draft$ instanceof documents$)) throw new Error("Expected a warehouse document")
        draft$.kind$ = kind$
        draft$.date$ = new Date()
    }
    return <Form$>
        <Commands$ command_source$={Entries$}/>
        <Entries$ use_alternation_row_color$ settings_identity$="warehouse-journal" horizontal_stretch$ vertical_stretch$ row_actions_show_type$={ui_enum_row_actions_show_type.show_on_hover$}
            selection_mode$={ui_enum_table_selection_mode.multi_row$}>
            <Number$ title$="Number" data_path$={Entries$.rowPath_$.code$}/>
            <Date$ title$="Date" data_path$={Entries$.rowPath_$.date$}/>
            <Posted$ title$="Posted" data_path$={Entries$.rowPath_$.posted$}/>
            <Deleted$ title$="Marked for deletion" data_path$={Entries$.rowPath_$.is_deleted$}/>
            <Warehouse$ title$={transfer$ ? "From warehouse" : "Warehouse"} data_path$={Entries$.rowPath_$.warehouse$}/>
            {transfer$ && <Destination$ title$="To warehouse" data_path$={Entries$.rowPath_$.destination$}/>}
        </Entries$>
        <JournalGuide$ markdown$ title$={transfer$
            ? "Open **All actions → Configure list…**. On **Filter**, select **Date**, choose **Between** and enter both bounds. On **Grouping**, choose **From warehouse**, **To warehouse** or **Posted**. On **Order**, add fields in priority order. Choose **Finish editing** to apply. **Group by** and the sort arrows also change these settings."
            : "Open **All actions → Configure list…**. On **Filter**, select **Date**, choose **Between** and enter both bounds. On **Grouping**, choose **Warehouse** or **Posted**. On **Order**, add fields in priority order. Choose **Finish editing** to apply. **Group by** and the sort arrows also change these settings."}/>
    </Form$>
}
