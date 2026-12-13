import {ui_enum_row_actions_show_type, ui_enum_table_selection_mode} from "src/platform/ui/model/ui-enums";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {sys_ui_f_field, sys_ui_f_field_label, sys_ui_f_group_command_bar} from "src/platform/ui/model/ui-items";
import type {FForm} from "src/platform/ui/contracts/types-ui";
import type {md_form} from "src/platform/metadata/metadata";
import type {demo_counterparty} from "../md";
import {recordView$, type RecordView$} from "./record-view";
import {isReadOnlySession$} from "./commerce-format";

type ListForm$ = Pick<FForm<typeof md_form>, "Form$" | "createMaterializedItems_$" | "set_main_item_$">

export function counterpartyList$(form$: ListForm$, catalog$: typeof demo_counterparty, role$: "supplier" | "customer") {
    const {Form$, createMaterializedItems_$} = form$
    const {Commands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Entries$} = createMaterializedItems_$(sys_ui_f_dynamic_view<RecordView$<typeof demo_counterparty>>)
    const {Code$, Name$, IsSupplier$, IsCustomer$, ScopeWarehouse$, Deleted$} = createMaterializedItems_$(sys_ui_f_field)
    const {Guide$} = createMaterializedItems_$(sys_ui_f_field_label)
    form$.set_main_item_$(Entries$)
    const fields$ = catalog$.fields_$
    const view$ = recordView$(catalog$, {
        field$: role$ === "supplier" ? fields$.is_supplier$ : fields$.is_customer$,
        value$: true,
    })
    Entries$.data_path$ = view$
    Entries$.on_create_object$ = draft$ => {
        if (!(draft$ instanceof catalog$)) throw new Error("Expected a counterparty")
        draft$.is_supplier$ = role$ === "supplier"
        draft$.is_customer$ = role$ === "customer"
    }
    const readOnly$ = isReadOnlySession$(form$ as any, catalog$)
    return <Form$>
        <Commands$ command_source$={Entries$}/>
        <Entries$ use_alternation_row_color$ settings_identity$={"counterparties-" + role$} horizontal_stretch$ vertical_stretch$
            row_actions_show_type$={ui_enum_row_actions_show_type.show_on_hover$}
            selection_mode$={ui_enum_table_selection_mode.single_row$}>
            <Code$ title$="Code" data_path$={Entries$.rowPath_$.code$}/>
            <Name$ title$="Name" data_path$={Entries$.rowPath_$.description$}/>
            <IsSupplier$ title$="Supplier" data_path$={Entries$.rowPath_$.is_supplier$}/>
            <IsCustomer$ title$="Customer" data_path$={Entries$.rowPath_$.is_customer$}/>
            <ScopeWarehouse$ title$="Scope warehouse" data_path$={Entries$.rowPath_$.scope_warehouse$}/>
            <Deleted$ title$="Marked for deletion" data_path$={Entries$.rowPath_$.is_deleted$}/>
        </Entries$>
        {!readOnly$ && <Guide$ markdown$ title$={role$ === "supplier"
            ? "Suppliers can also be marked as customers on their card; receivable and payable balances always stay separate."
            : "Customers can also be marked as suppliers on their card; receivable and payable balances always stay separate."}/>}
    </Form$>
}
