import {attr_memory, attr_ref, attr_scalar, attr_standard, attr_table, md_enum, md_form, md_memory_object, md_metadata, sys_bool, sys_integer, sys_string, sys_string100, sys_uuid, value_list_item_any} from "src/platform/metadata/metadata"
import {metadataPathFromParts$} from "src/platform/metadata/metadata-path"
import {attr_table_wrapper} from "src/platform/metadata/tree-wrappers"
import type {Ref} from "src/platform/runtime/impl-ref"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import {Decoration, formattedString$} from "src/platform/ui/field/decoration/Decoration"
import {sys_standard_period as Period, sys_standard_period_variant as variant} from "src/platform/ui/field/field-period/standard-period"
import {sys_ui_f_field, sys_ui_f_field_check_box, sys_ui_f_field_input, sys_ui_f_field_label, sys_ui_f_field_period, sys_ui_f_field_radio, sys_ui_f_group_columns, sys_ui_f_table_view} from "src/platform/ui/model/ui-items"
import {ui_enum_child_form_items_group, ui_enum_fixing_in_table as fix, ui_enum_form_item_title_location as title, ui_enum_orientation, ui_enum_radio_button_variant as radio, ui_enum_table_selection_mode, ui_enum_tooltip_representation as tip} from "src/platform/ui/model/ui-enums"

class status extends md_enum {
    declare description$: string
    static spec_$ = {staticFieldValues$: () => ({code$: 64401}), instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}}),
        values$: () => ({draft$: {ref$: 1, description$: "Draft"}, active$: {ref$: 2, description$: "Active"}})}
}
class row extends md_memory_object {
    declare name$: string
    declare password$: string
    declare balance$: number
    declare related$: Ref<status>
    static spec_$ = {staticFieldValues$: () => ({code$: 64402}), instanceFields$: () => ({
        name$: {role: attr_scalar, type: sys_string, code$: 1}, password$: {role: attr_scalar, type: sys_string, code$: 2},
        balance$: {role: attr_scalar, type: sys_integer, code$: 3},
        related$: {role: attr_ref, type: status, code$: 4, choice_parameter_links$: [{
            parameter$: {name$: "ExternalId", value_type$: sys_uuid}, scope$: "Form",
            source$: {root_type$: erp_editor, path$: metadataPathFromParts$(["external_id$"])},
        }]},
    })}
}
export class erp_editor extends md_form {
    declare mode$: string
    declare status$: Ref<status>
    declare enabled$: boolean
    declare period$: Period
    declare variant$: variant
    declare comment$: string
    declare password$: string
    declare balance$: number
    declare message$: string
    declare rows$: attr_table_wrapper<row>
    declare external_id$: string
    static spec_$ = {staticFieldValues$: () => ({code$: 64403}), instanceFields$: () => ({
        mode$: {role: attr_scalar, type: sys_string, code$: 1, stored_data$: true}, status$: {role: attr_ref, type: status, code$: 2},
        enabled$: {role: attr_scalar, type: sys_bool, code$: 3}, period$: {role: attr_memory, type: Period, code$: 4},
        variant$: {role: attr_memory, type: variant, code$: 5}, comment$: {role: attr_scalar, type: sys_string, code$: 6},
        password$: {role: attr_scalar, type: sys_string, code$: 7}, balance$: {role: attr_scalar, type: sys_integer, code$: 8},
        message$: {role: attr_scalar, type: sys_string, code$: 9}, rows$: {role: attr_table, type: row, code$: 10},
        external_id$: {role: attr_scalar, type: sys_uuid, code$: 11, stored_data$: true},
    })}
    static render_form_$(form$: FForm<typeof erp_editor>) {
        const {Form$, path_$, createMaterializedItems_$: items$} = form$
        const {Mode$, Status$, Bool$, Locked$, Sys$, UuidRadio$} = items$(sys_ui_f_field_radio)
        const {Period$} = items$(sys_ui_f_field_period)
        const {Text$, Secret$, Input$, UuidChoice$} = items$(sys_ui_f_field_input)
        const {Masked$, Total$, Feedback$} = items$(sys_ui_f_field_label)
        const {Caption$} = items$(Decoration), {Check$} = items$(sys_ui_f_field_check_box)
        const {Ledger$} = items$(sys_ui_f_table_view<typeof form$.rows$>), {Group$} = items$(sys_ui_f_group_columns)
        const {Name$, Code$, Detail$, Amount$, Turnover$} = items$(sys_ui_f_field)
        form$.mode$ = "net"
        form$.password$ = "sample-value"
        form$.balance$ = -1
        form$.period$ = Period.adjust_value$({variant$: variant.this_month$})
        const uuidChoices$ = new attr_table_wrapper<value_list_item_any>([
            {value$: "550E8400-E29B-41D4-A716-446655440000", presentation$: "North"},
            {value$: "660E8400-E29B-41D4-A716-446655440000", presentation$: "South"},
        ])
        form$.external_id$ = "550e8400-e29b-41d4-a716-446655440000"
        for (const balance$ of [-1, 0, 1]) form$.rows$.addLast({name$: "Entry", password$: "sample-value", balance$,
            related$: balance$ <= 0 ? status.getRef$(2) : status.getRef$()})
        const choices$ = new attr_table_wrapper<value_list_item_any>([{value$: "net", presentation$: "Net"}, {value$: "gross", presentation$: "Gross"}])
        return <Form$ group$={ui_enum_child_form_items_group.vertical$}>
            <Mode$ html_id$="erp-mode" data_path$={path_$.mode$} choice_list$={choices$} radio_button_variant$={radio.tumbler$} columns_count$={2}
                on_change$={() => { form$.message$ = form$.mode$ + (form$.modified$ ? " modified" : "") }}/>
            <Status$ html_id$="erp-status" data_path$={path_$.status$}/>
            <Bool$ html_id$="erp-confirmed" data_path$={path_$.enabled$} orientation$={ui_enum_orientation.vertical$}/>
            <Locked$ html_id$="erp-locked" data_path$={path_$.enabled$} read_only$/>
            <Sys$ html_id$="erp-sys" data_path$={path_$.variant$} columns_count$={6}/>
            <Period$ html_id$="erp-period" data_path$={path_$.period$}/>
            <Caption$ formatted_title$={formattedString$({text$: "Net price", font$: {bold$: true}, text_color$: "blue", link$: "/prices", onClick$: () => { form$.message$ = "Price" }},
                {text$: "Tax <10%>", font$: {italic$: true}, text_color$: "red", link$: "/tax", onClick$: () => { form$.message$ = "Tax" }})}
                on_url_processing$={e$ => { e$.standard_processing$ = false; form$.message$ += " " + e$.url$ }}/>
            <Text$ html_id$="erp-comment" data_path$={path_$.comment$} title_location$={title.inside$} input_hint$="Enter comment"
                extended_tooltip$="Appears on the invoice" tooltip_representation$={tip.show_bottom$}/>
            <Secret$ html_id$="erp-password" data_path$={path_$.password$} password_mode$ drop_list_button$ choice_button$/>
            <Masked$ html_id$="erp-masked" data_path$={path_$.password$} password_mode$/>
            <Input$ html_id$="erp-amount" data_path$={path_$.balance$} mark_negatives$/>
            <Total$ html_id$="erp-total" data_path$={path_$.balance$} mark_negatives$/>
            <Check$ html_id$="erp-check" data_path$={path_$.enabled$} extended_tooltip$="Approval status" tooltip_representation$={tip.button$}/>
            <Feedback$ html_id$="erp-feedback" data_path$={path_$.message$}/>
            <Ledger$ title$="Ledger" footer$ data_path$={path_$.rows$} selection_mode$={ui_enum_table_selection_mode.multi_row$} vertical_stretch$={false} height_in_table_rows$={4}>
                <Name$ title$="Entry" data_path$={Ledger$.rowPath_$.name$} width$={18} fixing_in_table$={fix.left$}/>
                <Code$ title$="Code" data_path$={Ledger$.rowPath_$.password$} width$={16} fixing_in_table$={fix.left$} password_mode$/>
                <Detail$ title$="Description" data_path$={Ledger$.rowPath_$.name$} width$={90}/>
                <Group$ fixing_in_table$={fix.right$}><Amount$ title$="Balance" data_path$={Ledger$.rowPath_$.balance$} mark_negatives$ footer_data_path$={path_$.balance$}/></Group$>
                <Turnover$ title$="Turnover" data_path$={Ledger$.rowPath_$.balance$} width$={14} fixing_in_table$={fix.right$}/>
            </Ledger$>
            <UuidChoice$ html_id$="erp-uuid-choice" data_path$={path_$.external_id$} list_choice_mode$ drop_list_button$
                choice_list$={uuidChoices$} on_change$={() => { form$.message$ += "!" }}/>
            <UuidRadio$ html_id$="erp-uuid-radio" data_path$={path_$.external_id$} choice_list$={uuidChoices$}/>
        </Form$>
    }
}
export class erp_fixture extends md_metadata {
    static spec_$ = {children$: () => [status, row, erp_editor], staticFieldValues$: () => ({code$: 64400})}
}
