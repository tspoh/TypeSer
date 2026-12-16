import {metadataPathFromParts$} from "src/platform/metadata/metadata-path"
import {isValidElement} from "react"
import {Tree, type Row} from "src/platform/metadata/impl-tree"
import {TreeTableState} from "src/platform/ui/tree/tree"
import type {FormRowKey$} from "src/platform/ui/form/form-row-runtime"
import {registerType, attr_ref, md_catalog, attr_scalar, attr_table, attr_tree, md_form, md_memory_object, md_metadata, sys_bool, sys_command_parameter_usage_mode, sys_integer, sys_string100, sys_timestamp, value_list_item_any} from "src/platform/metadata/metadata"
import {initMetadata} from "src/platform/metadata/metadata-init"
import {md_ref_union, sys_codes_series, attr_memory, attr_standard, attr_scalar_list, md_document, supportsRequiredField$, validateRequiredField$} from "src/platform/metadata/metadata"
import {md_accumulation_register, md_characteristic_type_plan, md_independent_info_register, md_info_register, md_turnover_register, standardFieldRequiredByDefault$} from "src/platform/metadata/metadata"
import {missingRequiredFields$, requireFilledForPosting$} from "src/platform/runtime/required-fields"
import {attr_list_wrapper, attr_table_wrapper, attr_tree_wrapper} from "src/platform/metadata/tree-wrappers"
import {sys_ui_memory_object_properties} from "src/platform/ui/form/system-forms"
import type {MdModelClassSpec} from "src/platform/types/types"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms"
import {RuntimeForm} from "src/platform/ui/form/runtime-form"
import {ui_enum_columns_group, ui_enum_current_row_use, ui_enum_item_horizontal_location as align, ui_enum_row_actions_show_type, ui_enum_table_selection_mode, ui_enum_column_edit_mode as edit, ui_enum_enter_key_behavior_type as enter, ui_enum_table_row_selection_mode as selection} from "src/platform/ui/model/ui-enums"
import {sys_ui_f_button, sys_ui_f_field, sys_ui_f_field_check_box, sys_ui_f_field_input, sys_ui_f_group_columns, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_usual, sys_ui_f_group_popup, sys_ui_f_table_view, sys_ui_f_tree_view, sys_ui_form_command, sys_ui_shortcut} from "src/platform/ui/model/ui-items"

class grid_choice extends md_catalog {
    static spec_$ = {staticFieldValues$: () => ({code$: 64005})}
}
class owner_union extends md_ref_union {
    static spec_$ = {types$: () => [grid_choice, required_card]}
}
export class owned_card extends md_catalog {
    declare owner$: ReturnType<typeof grid_choice.getRef$> | ReturnType<typeof required_card.getRef$> | null
    declare code$: string
    static spec_$ = {
        staticFieldValues$: () => ({code$: 64022, codes_series$: sys_codes_series.within_owner$, clear_code_on_owner_change$: true}),
        instanceFields$: () => ({
            owner$: {role: attr_standard, type: owner_union},
            code$: {role: attr_standard, type: sys_string100},
        }),
    }
}
class recursive_line extends md_memory_object {
    declare text$: string
    declare children$: attr_table_wrapper<recursive_line>
    declare groups$: attr_table_wrapper<recursive_group>
    static spec_$: MdModelClassSpec<typeof recursive_line> = {staticFieldValues$: () => ({code$: 64020}), instanceFields$: () => ({
        children$: {role: attr_table, type: recursive_line, code$: 1},
        groups$: {role: attr_table, type: recursive_group, code$: 2},
        text$: {role: attr_scalar, type: sys_string100, code$: 3, required$: true},
    })}
}
class recursive_group extends md_memory_object {
    declare lines$: attr_table_wrapper<recursive_line>
    static spec_$: MdModelClassSpec<typeof recursive_group> = {staticFieldValues$: () => ({code$: 64021}), instanceFields$: () => ({
        lines$: {role: attr_table, type: recursive_line, code$: 1},
    })}
}
class required_line extends md_memory_object {
    declare quantity$: number
    declare date$: Date
    static spec_$: MdModelClassSpec<typeof required_line> = {staticFieldValues$: () => ({code$: 64006}), instanceFields$: () => ({
        quantity$: {role: attr_scalar, type: sys_integer, code$: 1, required$: true},
        date$: {role: attr_scalar, type: sys_timestamp, code$: 2},
    })}
}
export class required_card extends md_catalog {
    declare description$: string
    declare code$: string
    declare vendor$: ReturnType<typeof grid_choice.getRef$>
    declare lines$: attr_table_wrapper<required_line>
    static spec_$: MdModelClassSpec<typeof required_card> = {staticFieldValues$: () => ({code$: 64007}), instanceFields$: () => ({
        description$: {role: attr_standard, type: sys_string100},
        code$: {role: attr_standard, type: sys_string100},
        vendor$: {role: attr_ref, type: grid_choice, code$: 1, required$: true},
        lines$: {role: attr_table, type: required_line, code$: 2, required$: true},
    })}
}
class required_document extends md_document {
    declare date$: Date
    declare posted$: boolean
    declare lines$: attr_table_wrapper<required_line>
    static spec_$: MdModelClassSpec<typeof required_document> = {staticFieldValues$: () => ({code$: 64009}), instanceFields$: () => ({
        date$: {role: attr_standard, type: sys_timestamp, required$: null},
        posted$: {role: attr_standard, type: sys_bool},
        lines$: {role: attr_table, type: required_line, code$: 1, required$: true},
    })}
}
class plain_document extends md_document {
    declare date$: Date
    declare comment$: string
    static spec_$: MdModelClassSpec<typeof plain_document> = {staticFieldValues$: () => ({code$: 64010}), instanceFields$: () => ({
        date$: {role: attr_standard, type: sys_timestamp, required$: false},
        comment$: {role: attr_scalar, type: sys_string100, code$: 1, required$: true},
    })}
}
class required_group extends md_memory_object {
    declare inner$: required_line
    declare children$: attr_tree_wrapper<required_line>
    declare tags$: attr_list_wrapper<typeof sys_string100>
    declare flag$: boolean
    declare moment$: Date
    static spec_$: MdModelClassSpec<typeof required_group> = {staticFieldValues$: () => ({code$: 64008}), instanceFields$: () => ({
        inner$: {role: attr_memory, type: required_line, code$: 1},
        children$: {role: attr_tree, type: required_line, code$: 2, required$: true},
        tags$: {role: attr_scalar_list, type: sys_string100, code$: 3, required$: true},
        flag$: {role: attr_scalar, type: sys_bool, code$: 4, required$: true},
        moment$: {role: attr_scalar, type: sys_timestamp, code$: 5, required$: true},
    })}
}
class line extends md_memory_object {
    declare label$: string
    declare typed$: string
    declare skip$: string
    declare quantity$: number
    declare date$: Date
    declare checked$: boolean
    declare tag$: string
    declare cleared_choice$: ReturnType<typeof grid_choice.getRef$>
    declare kept_choice$: ReturnType<typeof grid_choice.getRef$>
    static spec_$: MdModelClassSpec<typeof line> = {staticFieldValues$: () => ({code$: 63881}), instanceFields$: () => ({
        label$: {role: attr_scalar, type: sys_string100, code$: 1}, typed$: {role: attr_scalar, type: sys_string100, code$: 2},
        skip$: {role: attr_scalar, type: sys_string100, code$: 3}, quantity$: {role: attr_scalar, type: sys_integer, code$: 4},
        date$: {role: attr_scalar, type: sys_timestamp, code$: 5}, checked$: {role: attr_scalar, type: sys_bool, code$: 7},
        tag$: {role: attr_scalar, type: sys_string100, code$: 8},
        cleared_choice$: {role: attr_ref, type: grid_choice, code$: 9, choice_parameter_links$: [{
            parameter$: {name$: "Typed", value_type$: sys_string100}, scope$: "Local",
            source$: {root_type$: line, path$: metadataPathFromParts$(["typed$"])},
        }]},
        kept_choice$: {role: attr_ref, type: grid_choice, code$: 10, choice_parameter_links$: [{
            parameter$: {name$: "Typed", value_type$: sys_string100}, scope$: "Local", change_mode$: "DontChange",
            source$: {root_type$: line, path$: metadataPathFromParts$(["typed$"])},
        }]},
    })}
}
class pair_part extends md_memory_object {
    declare label$: string
    static spec_$: MdModelClassSpec<typeof pair_part> = {staticFieldValues$: () => ({code$: 64012}), instanceFields$: () => ({
        label$: {role: attr_scalar, type: sys_string100, code$: 1, required$: true},
    })}
}
class paired_line extends md_memory_object {
    declare left$: pair_part
    declare right$: pair_part
    static spec_$: MdModelClassSpec<typeof paired_line> = {staticFieldValues$: () => ({code$: 64011}), instanceFields$: () => ({
        left$: {role: attr_memory, type: pair_part, code$: 1}, right$: {role: attr_memory, type: pair_part, code$: 2},
    })}
}
class nested_line extends line {
    declare pairs$: attr_table_wrapper<paired_line>
    declare lots$: attr_table_wrapper<line>
    static spec_$: MdModelClassSpec<typeof nested_line> = {staticFieldValues$: () => ({code$: 63883}), instanceFields$: () => ({
        lots$: {role: attr_table, type: line, code$: 6}, pairs$: {role: attr_table, type: paired_line, code$: 11, required$: true},
    })}
}
class custom_row_line extends line {
    static spec_$: MdModelClassSpec<typeof custom_row_line> = {staticFieldValues$: () => ({code$: 63884, description$: "Custom row line"})}
}
export class theme_scope_editor extends md_form {
    declare choice_text$: string
    declare extra$: string
    declare parameters$: Sys_ui_form_parameters & {trace?: string[]}
    static spec_$: MdModelClassSpec<typeof theme_scope_editor> = {
        staticFieldValues$: () => ({code$: 63886, description$: "Theme scope editor"}),
        instanceFields$: () => ({
            choice_text$: {role: attr_scalar, type: sys_string100, code$: 1},
            extra$: {role: attr_scalar, type: sys_string100, code$: 2},
        }),
    }
    static render_form_$(form$: FForm<typeof theme_scope_editor>) {
        const {Form$, createMaterializedItems_$: items$, path_$} = form$
        const {Choice$, Extra$} = items$(sys_ui_f_field_input)
        const {MenuBar$} = items$(sys_ui_f_group_command_bar)
        const {MenuPopup$} = items$(sys_ui_f_group_popup)
        const {MenuAction$} = items$(sys_ui_f_button)
        const themeChoices$ = new attr_table_wrapper<value_list_item_any>([{value$: "Alpha"}, {value$: "Beta"}])
        return <Form$ title$="Themed form" theme_class_name$="custom-portal-theme" auto_fill_check$>
            <MenuBar$ auto_fill$={false}>
                <MenuPopup$ title$="Theme menu">
                    <MenuAction$ command$={sys_ui_form_command.adjust_value$({title$: "Scoped action", action$: () => form$.parameters$.trace?.push("scoped")})}/>
                </MenuPopup$>
            </MenuBar$>
            <Choice$ title$="Pick item" data_path$={path_$.choice_text$} auto_mark_incomplete$ list_choice_mode$ choice_list$={themeChoices$}/>
            <Extra$ title$="Extra" data_path$={path_$.extra$}/>
        </Form$>
    }
}
export class custom_row_line$editor extends md_form {
    declare label$: string
    declare typed$: string
    declare quantity$: number
    declare parameters$: Sys_ui_form_parameters & {main$: custom_row_line}
    static spec_$: MdModelClassSpec<typeof custom_row_line$editor> = {
        static$: () => ({owner$: custom_row_line, render_form_$: custom_row_line$editor.render_form_$}),
        staticFieldValues$: () => ({code$: 63885, main_object_form$: true}),
    }
    static render_form_$(form$: FForm<typeof custom_row_line$editor>) {
        const {Form$, createMaterializedItems_$: items$, path_$} = form$
        const {Label$, Typed$, Quantity$} = items$(sys_ui_f_field_input)
        const {CommandBar$} = items$(sys_ui_f_group_command_bar)
        return <Form$ title$="Custom row editor">
            <CommandBar$/>
            <Label$ title$="Custom Label" data_path$={path_$.label$} auto_mark_incomplete$/>
            <Typed$ title$="Custom Typed" data_path$={path_$.typed$}/>
            <Quantity$ title$="Custom Quantity" data_path$={path_$.quantity$}/>
        </Form$>
    }
}
class shortcut_button extends sys_ui_f_button {
    static spec_$ = registerType(this, {staticFieldValues$: () => ({description$: "Shortcut button"})} satisfies MdModelClassSpec<typeof shortcut_button>)
}

// Legacy forms register a React renderer with its metadata on the function.
const legacyAction$ = Object.assign(({title$}: {title$?: string}) => <button>{title$}</button>, {metadata_$: sys_ui_f_button})

export class grid_editor extends md_form {
    declare rows$: attr_table_wrapper<line>
    declare nested_rows$: attr_table_wrapper<nested_line>
    declare custom_rows$: attr_table_wrapper<custom_row_line>
    declare hidden_rows$: attr_table_wrapper<line>
    declare note$: string
    declare parameters$: Sys_ui_form_parameters & {trace: string[]; veto?: boolean; nested?: boolean; customRow?: boolean; staticSettings?: boolean; fillCheck?: boolean; testRawStringError?: boolean; defaultButton?: boolean; checkbox?: boolean; check_mode$?: boolean; choice_mode$?: boolean; actionScenario?: string; mainTable?: boolean}
    static spec_$: MdModelClassSpec<typeof grid_editor> = {staticFieldValues$: () => ({code$: 63882}), instanceFields$: () => ({
        nested_rows$: {role: attr_table, type: nested_line, code$: 3}, custom_rows$: {role: attr_table, type: custom_row_line, code$: 4, stored_data$: true}, hidden_rows$: {role: attr_table, type: line, code$: 5, stored_data$: true}, rows$: {role: attr_table, type: line, code$: 1, stored_data$: true}, note$: {role: attr_scalar, type: sys_string100, code$: 2},
    })}
    static render_form_$(form$: FForm<typeof grid_editor>) {
        const {Form$, createMaterializedItems_$: items$, path_$} = form$
        const {Grid$, HiddenGrid$} = items$(sys_ui_f_table_view<typeof form$.rows$ | typeof form$.nested_rows$ | typeof form$.custom_rows$ | typeof form$.hidden_rows$>)
        const {Label$, Typed$, Skip$, Quantity$, Date$, Note$, Next$, HiddenLabel$, InCellTag$} = items$(sys_ui_f_field_input)
        const {InCellGroup$} = items$(sys_ui_f_group_columns)
        const {Checked$} = items$(sys_ui_f_field_check_box)
        const {FillPages$} = items$(sys_ui_f_group_pages)
        const {MainTab$, HiddenTab$} = items$(sys_ui_f_group_page)
        const {Actions$, RowCommands$} = items$(sys_ui_f_group_command_bar)
        const {Standalone$} = items$(sys_ui_f_group_popup)
        const {SelectedRow$, Submit$, Inspect$, Process$, Save$, Copy$} = items$(sys_ui_f_button)
        const {Reread$} = items$(shortcut_button)
        const {LegacyAction$} = form$.createItems_$(legacyAction$)
        const {LegacyClassAction$} = form$.createItems_$(sys_ui_f_button)
        const scenario$ = form$.parameters$.actionScenario
        const trace$ = (value$: string) => form$.parameters$.trace.push(value$)
        const shortcuts$ = scenario$ === "shortcuts"
        if (form$.parameters$.mainTable) form$.set_main_item_$(Grid$)
        if (scenario$ === "dependent") {
            const {Parents$} = items$(sys_ui_f_table_view<typeof form$.nested_rows$>)
            const {Details$} = items$(sys_ui_f_table_view<nested_line["pairs$"]>)
            const {DetailGroup$} = items$(sys_ui_f_group_usual)
            const {HiddenLeft$, Left$, Right$} = items$(sys_ui_f_field_input)
            return <Form$ title$="Dependent tables" on_fill_check_processing$={event$ => {
                if (form$.parameters$.fillCheck) return
                for (const parent$ of form$.nested_rows$) for (const row$ of parent$.pairs$) {
                    const address$ = {parents$: [{table$: Parents$, row$: parent$}], table$: Details$, row$}
                    if (!row$.right$.label$) event$.report_error_$({...address$, field$: Details$.rowPath_$.right$.label$}, "Right missing")
                    if (!row$.left$.label$) event$.report_error_$({...address$, field$: Left$}, "Left missing")
                }
            }}>
                <Actions$ command_source$={Parents$}/>
                <Parents$ title$="Batches" data_path$={path_$.nested_rows$} height_in_table_rows$={3}>
                    <Label$ title$="Batch" data_path$={Parents$.rowPath_$.label$}/>
                </Parents$>
                <FillPages$><MainTab$ title$="Summary"><Note$ data_path$={path_$.note$}/></MainTab$>
                    <HiddenTab$ title$="Details">
                        <DetailGroup$ visible$={Parents$.path$.has_current_data_$}>
                        <Details$ title$="Pairs" data_path$={Parents$.path$.current_data$!.pairs$} height_in_table_rows$={4}>
                            <HiddenLeft$ visible$={false} data_path$={Details$.rowPath_$.left$.label$}/>
                            <Left$ title$="Left" auto_mark_incomplete$={form$.parameters$.fillCheck} data_path$={Details$.rowPath_$.left$.label$}/>
                            <Right$ title$="Right" data_path$={Details$.rowPath_$.right$.label$}/>
                        </Details$>
                        </DetailGroup$>
                    </HiddenTab$>
                </FillPages$>
            </Form$>
        }
        const fillCheck$ = !!form$.parameters$.fillCheck
        return <Form$ title$="Row entry" auto_fill_check$={fillCheck$ || undefined}
            on_fill_check_processing$={fillCheck$ ? event$ => {
                if (form$.parameters$.testRawStringError && form$.rows$.firstRow) {
                    event$.report_table_error_$(Grid$, form$.rows$.firstRow, "label$" as never, "Raw string must fail")
                }
                const seen$ = new Map<string, Row<line>>()
                for (const row$ of form$.rows$.iterate(true)) {
                    if (row$.typed$ === "BAD_ATTR") {
                        event$.report_table_error_$(Grid$, row$, line.fields_$.typed$, "Attr-field error")
                    }
                    const key$ = (row$.label$ ?? "").trim()
                    if (!key$) continue
                    if (seen$.has(key$)) event$.report_error_$({table$: Grid$, row$, field$: Grid$.rowPath_$.label$}, `Duplicate label "${key$}"`)
                    else seen$.set(key$, row$)
                }
            } : undefined}
            enter_key_behavior$={form$.parameters$.defaultButton ? enter.default_button$ : enter.control_navigation$}>
            {form$.parameters$.staticSettings && <RowCommands$ command_source$={Grid$}/>}
            {form$.parameters$.checkbox && <Standalone$ title$="Selected row actions"><SelectedRow$ command_source$={Grid$}
                command$={sys_ui_form_command.adjust_value$({title$: "Inspect selected row", current_row_use$: ui_enum_current_row_use.use$,
                    action$: () => trace$("inspect selected row")})}/></Standalone$>}
            <Grid$ selection_mode$={scenario$ === "single" ? ui_enum_table_selection_mode.single_row$ : undefined}
                row_actions_show_type$={scenario$ === "hidden" ? ui_enum_row_actions_show_type.dont_show$ : undefined} title$="Lines" data_path$={form$.parameters$.customRow ? path_$.custom_rows$ : form$.parameters$.nested ? path_$.nested_rows$ : path_$.rows$} footer$ height_in_table_rows$={5} row_selection_mode$={form$.parameters$.customRow ? selection.row$ : selection.cell$}
                on_change$={() => trace$("table changed")} on_before_add_row$={() => trace$("before add")}
                on_before_row_change$={e$ => {trace$("before change"); e$.cancel$ = !!form$.parameters$.veto}}
                on_start_edit$={e$ => {
                    trace$(`start ${e$.new_row$} ${e$.clone$}`)
                    if (form$.parameters$.customRow && e$.clone$ && e$.item$.current_data$) {
                        e$.item$.current_data$.typed$ = ""
                    }
                }}
                on_row_editor_open$={e$ => trace$(`editor open ${e$.row$.label$}|${e$.row$.typed$}`)}
                on_before_edit_end$={e$ => {trace$(`before end ${e$.new_row$} ${e$.cancel_edit$}`); e$.cancel$ = !!form$.parameters$.veto}}
                on_edit_end$={e$ => trace$(`end ${e$.new_row$} ${e$.cancel_edit$}`)}
                on_activate_row$={() => trace$("row")} on_activate_field$={e$ => trace$("field " + e$.item$.current_item$?.title$)}
                on_activate_cell$={() => trace$("cell")}>
                {scenario$ === "reuse" && <Checked$ title$="Select" data_path$={Grid$.rowPath_$.checked$}/>}
                <Label$ title$="Label" auto_mark_incomplete$={fillCheck$ || undefined} data_path$={Grid$.rowPath_$.label$} edit_mode$={form$.parameters$.customRow ? undefined : edit.enter$} footer_text$="Total"/>
                <Typed$ title$="Typed" auto_mark_incomplete$={fillCheck$ || undefined} data_path$={Grid$.rowPath_$.typed$} edit_mode$={form$.parameters$.customRow ? undefined : edit.enter_on_input$} on_change$={() => trace$("changed Typed")}/>
                <Skip$ title$="Skipped" auto_mark_incomplete$={fillCheck$ || undefined} visible$={fillCheck$ ? false : undefined} data_path$={Grid$.rowPath_$.skip$} edit_mode$={form$.parameters$.customRow ? undefined : edit.enter_on_input$} skip_on_input$
                    horizontal_align$={align.right$} header_horizontal_align$={align.center$}/>
                <Quantity$ title$="Quantity" spin_button$ width$={28} auto_width_in_table$={false} data_path$={Grid$.rowPath_$.quantity$} edit_mode$={form$.parameters$.customRow ? undefined : edit.directly$} footer_data_path$={path_$.rows$.totals_$.quantity$}/>
                {form$.parameters$.checkbox && <Checked$ title$="Checked" width$={8} horizontal_stretch$={false} data_path$={Grid$.rowPath_$.checked$} edit_mode$={edit.directly$} on_change$={() => trace$("changed Checked")}/>}
                <Date$ title$="Date" data_path$={Grid$.rowPath_$.date$} read_only$
                    {...(scenario$ === "reuse" ? {width$: 8, auto_width_in_table$: false, horizontal_align$: align.right$,
                        custom_table_cell$: () => <span>A long custom table cell that needs an overflow tooltip</span>} : {})}/>
                {fillCheck$ && <InCellGroup$ title$="Tag group" group$={ui_enum_columns_group.in_cell$}>
                    <InCellTag$ title$="Tag" auto_mark_incomplete$ data_path$={Grid$.rowPath_$.tag$}/>
                </InCellGroup$>}
            </Grid$>
            {scenario$ === "legacy" && <LegacyAction$ title$="Legacy form action"/>}
            {scenario$ === "legacy" && <LegacyClassAction$ command$={sys_ui_form_command.adjust_value$({
                title$: "Legacy class action", action$: () => trace$("legacy class clicked"),
            })}/>}
            {scenario$ && <RowCommands$ auto_fill$={false} command_source$={Grid$}>
                <Inspect$ shortcut$={shortcuts$ ? sys_ui_shortcut.adjust_value$({key$: "F7"}) : undefined} command$={sys_ui_form_command.adjust_value$({title$: "Inspect row",
                    shortcut$: shortcuts$ ? {key$: "F8"} : undefined, current_row_use$: ui_enum_current_row_use.use$,
                    action$: () => {trace$("inspect " + Grid$.current_data$?.label$)}})}/>
                <Process$ command$={sys_ui_form_command.adjust_value$({title$: "Process selected", parameter_usage_mode$: sys_command_parameter_usage_mode.multi_row$,
                    action$: () => {trace$("bulk " + Grid$.selected_rows$.join(","))}})}/>
            </RowCommands$>}
            {fillCheck$ ? <FillPages$>
                <MainTab$ title$="Main tab"><Note$ title$="Notes" data_path$={path_$.note$}/><Next$ title$="Next field" data_path$={path_$.note$}/></MainTab$>
                <HiddenTab$ title$="Hidden tab">
                    <HiddenGrid$ title$="Hidden Lines" data_path$={path_$.hidden_rows$} height_in_table_rows$={3} row_selection_mode$={selection.cell$}>
                        <HiddenLabel$ title$="Hidden Label" auto_mark_incomplete$ data_path$={HiddenGrid$.rowPath_$.label$} edit_mode$={edit.enter$}/>
                    </HiddenGrid$>
                </HiddenTab$>
            </FillPages$> : <><Note$ title$="Notes" data_path$={path_$.note$}/><Next$ title$="Next field" data_path$={path_$.note$}/></>}
            <Actions$ auto_fill$={false}>
                <Submit$ default_button$ command$={sys_ui_form_command.adjust_value$({title$: "Submit",
                    shortcut$: shortcuts$ ? {key$: "Enter", ctrl$: true} : undefined, action$: () => {trace$("default button")}})}/>
                {shortcuts$ && <Save$ command$={sys_ui_form_command.adjust_value$({title$: "Save", shortcut$: {key$: "S", ctrl$: true},
                    modifies_stored_data$: true, action$: () => {trace$("save")}})}/>}
                {shortcuts$ && <Reread$ command$={sys_ui_form_command.adjust_value$({title$: "Reread", shortcut$: {key$: "F5"},
                    tooltip$: "Reload the document", action$: () => {trace$("reread")}})}/>}
                {shortcuts$ && <Copy$ command$={sys_ui_form_command.adjust_value$({title$: "Copy", shortcut$: {key$: "F9"},
                    action$: () => {trace$("copy form")}})}/>}
            </Actions$>
        </Form$>
    }
}
export class tree_sort_editor extends md_form {
    declare tree$: attr_tree_wrapper<line>
    declare display_tree$: attr_tree_wrapper<line>
    declare parameters$: Sys_ui_form_parameters & {trace?: string[]}
    static spec_$: MdModelClassSpec<typeof tree_sort_editor> = {
        staticFieldValues$: () => ({code$: 63887, description$: "Tree sort editor"}),
        instanceFields$: () => ({
            tree$: {role: attr_tree, type: line, code$: 1, stored_data$: true},
            display_tree$: {role: attr_tree, type: line, code$: 2},
        }),
    }
    static render_form_$(form$: FForm<typeof tree_sort_editor>) {
        const {Form$, createMaterializedItems_$: items$, path_$} = form$
        const {TreeView$, DisplayTree$} = items$(sys_ui_f_tree_view<typeof form$.tree$>)
        const {TreeBar$, DisplayBar$} = items$(sys_ui_f_group_command_bar)
        const {Done$} = items$(sys_ui_f_field_check_box)
        const {Title$, Priority$, Custom$, DisplayTitle$, DisplayPriority$} = items$(sys_ui_f_field)
        return <Form$ title$="Tree sort and reorder">
            <TreeBar$ command_source$={TreeView$}/>
            <TreeView$ title$="Editable tree" data_path$={path_$.tree$} height_in_table_rows$={8} initial_tree_view_level$={-1}>
                <Done$ title$="Done" data_path$={TreeView$.rowPath_$.checked$} edit_mode$={edit.directly$}/>
                <Title$ title$="Title" data_path$={TreeView$.rowPath_$.label$}/>
                <Priority$ title$="Priority" data_path$={TreeView$.rowPath_$.quantity$}/>
                <Custom$ title$="Custom" custom_table_cell$={(use$, row$) => {
                    const [label$] = use$(row$.label$)
                    return <span>{label$}!</span>
                }}/>
            </TreeView$>
            <DisplayBar$ command_source$={DisplayTree$}/>
            <DisplayTree$ title$="Display tree" read_only$ data_path$={path_$.display_tree$} height_in_table_rows$={4} initial_tree_view_level$={-1}>
                <DisplayTitle$ title$="Display title" data_path$={DisplayTree$.rowPath_$.label$}/>
                <DisplayPriority$ title$="Display priority" data_path$={DisplayTree$.rowPath_$.quantity$}/>
            </DisplayTree$>
        </Form$>
    }
}
export class grid_metadata extends md_metadata {
    static spec_$: MdModelClassSpec<typeof grid_metadata> = {staticFieldValues$: () => ({code$: 63880}), children$: () => [grid_choice, owner_union, owned_card, recursive_line, recursive_group, required_line, required_card, required_group, required_document, plain_document, line, pair_part, paired_line, nested_line, custom_row_line, custom_row_line$editor, theme_scope_editor, grid_editor, tree_sort_editor]}
}

export function checkWindowSelection$(): string[] {
    type RecordKey = {key: string[]}
    const table = new TreeTableState<RecordKey>()
    const rows = table.data_path$ = new Tree<RecordKey>()
    const pinned = rows.addLast({key:["old","pinned"]})
    const portion = [1,2,3].map(n => rows.addLast({key:["current",String(n)]}))
    const start = 800_000
    const readIndices: number[] = []
    const item = {
        form$: {parameters$: {}}, selection_mode$: ui_enum_table_selection_mode.multi_row$,
        selection_key_$: (row: Row<RecordKey>) => row.key,
        selected_rows$: [pinned.key] as readonly FormRowKey$[],
        window_controller_$: {window_start_$: start, window_length_$: portion.length, window_total_$: 1_000_000,
            window_row_id_$: (index: number) => {readIndices.push(index); return portion[index-start]?.id}},
    }
    Object.assign(table, {item$:item, form$:item.form$})
    const selection = table.selection$
    selection.configure$(false)
    const passed: string[] = []
    function check(ok: boolean, title: string) { if (!ok) throw Error(title); passed.push(title) }
    const visibleRows = () => portion.map((row, index) => table.rowElement$(row, start + index))
    const checkedRows = visibleRows()
    item.selection_mode$ = ui_enum_table_selection_mode.single_row$
    selection.configure$(false)
    const plainRows = visibleRows()
    check(plainRows.every((row, i) => row !== checkedRows[i]), "removing the checkbox column updates every visible row")
    selection.configure$(false)
    check(visibleRows().every((row, i) => row === plainRows[i]), "unchanged selection mode keeps cached rows")
    item.selection_mode$ = ui_enum_table_selection_mode.multi_row$
    selection.configure$(false)
    check(visibleRows().every((row, i) => row !== plainRows[i]), "restoring the checkbox column updates every visible row")
    const loaded = selection.scope$()
    check(loaded.length === 3 && !loaded.includes(pinned), "header excludes pinned row and remote placeholders")
    check(readIndices.join() === [start,start+1,start+2].join(), "header visits just the loaded window of a million-row list")
    selection.all$(loaded,true)
    check(item.selected_rows$.length === 4 && selection.has$(["current","3"]), "selection uses complete composite keys and retains earlier pages")
    selection.all$(loaded,false)
    check(item.selected_rows$.length === 1 && selection.has$(pinned.key), "clearing the current window preserves other pages")
    check(!table.currentRow$, "header leaves focus alone")
    selection.clear$()
    check(!item.selected_rows$.length, "toolbar clears the entire selection")
    return passed
}

export async function checkTableFooter$(): Promise<string[]> {
    initMetadata(grid_metadata)
    const form$ = new RuntimeForm(grid_editor, {trace: []}) as FForm<typeof grid_editor>
    if (!isValidElement(form$.jsx_$)) throw Error("Expected a form element")
    const root$ = (form$.jsx_$.props as {content$: {type: new (props: object) => {render(): unknown}; props: object}}).content$
    const component$ = new root$.type(root$.props)
    component$.render()
    const {Grid$, Quantity$, Label$} = form$.items$
    const passed$: string[] = []
    const check$ = (ok$: boolean, label$: string) => {
        if (!ok$) throw Error(label$)
        passed$.push(label$)
    }
    class Plan$ extends md_characteristic_type_plan {}
    check$(standardFieldRequiredByDefault$(required_card, "owner$") &&
        standardFieldRequiredByDefault$(required_card, "description$") && !standardFieldRequiredByDefault$(required_card, "code$"),
        "Only the catalog's standard owner and description are required by default")
    check$(standardFieldRequiredByDefault$(Plan$, "description$") && !standardFieldRequiredByDefault$(Plan$, "owner$"),
        "A characteristic type plan requires its description by default")
    for (const register$ of [class extends md_info_register {}, class extends md_independent_info_register {},
        class extends md_accumulation_register {}, class extends md_turnover_register {}]) {
        check$(standardFieldRequiredByDefault$(register$, "period$") && !standardFieldRequiredByDefault$(register$, "recorder$"),
            "A register defaults to a required period only")
    }
    const recursiveRoot$ = recursive_line.adjust_value$({text$: "root"})
    const issues$ = () => missingRequiredFields$(recursiveRoot$, recursive_line)
    check$(!issues$().length, "An empty optional recursive table passes")
    const recursiveChild$ = recursiveRoot$.children$.addLast({})
    check$(issues$().length === 1 && issues$()[0].row$ === recursiveChild$, "A recursive child still requires text")
    recursiveChild$.text$ = "child"
    const grandchild$ = recursiveChild$.children$.addLast({})
    check$(issues$().length === 1 && issues$()[0].row$ === grandchild$ && issues$()[0].parents$?.[0].row$ === recursiveChild$,
        "A recursive grandchild keeps its parent address")
    grandchild$.text$ = "grandchild"
    const linked$ = recursiveRoot$.groups$.addLast({}).lines$.addLast({})
    check$(issues$().length === 1 && issues$()[0].row$ === linked$, "Mutually recursive tables reach required fields")
    linked$.text$ = "linked"
    check$(!issues$().length, "Corrected recursive fields pass")
    const card$ = required_card.adjust_value$({description$: "   "})
    const missing$ = () => missingRequiredFields$(card$, required_card).map(error$ => error$.field$.name$).sort().join()
    check$(missing$() === "description$,lines$,vendor$", "Type requires a nonblank standard field, a reference and at least one row")
    card$.description$ = "Item"
    card$.vendor$ = grid_choice.getRef$(1)
    const first$ = card$.lines$.addLast({quantity$: 1})
    const last$ = card$.lines$.addLast({quantity$: 0})
    check$(missing$() === "quantity$" && missingRequiredFields$(card$, required_card)[0].row$ === last$, "A later row with zero quantity is addressed by identity")
    last$.quantity$ = 3
    check$(!missing$(), "Required values are filled")
    first$.delete()
    last$.delete()
    check$(missing$() === "lines$", "Deleting the final row makes the collection empty again")
    const group$ = required_group.adjust_value$({})
    const groupIssues$ = () => missingRequiredFields$(group$, required_group).map(error$ => error$.path$.join(".")).sort().join()
    check$(groupIssues$() === "children$,inner$.quantity$,moment$,tags$", "Empty list, tree, nested value and date fail while false is filled")
    group$.inner$.quantity$ = 5
    group$.tags$.addLast({value$: "tag"})
    group$.moment$ = new Date("2026-01-01T00:00:00Z")
    const branch$ = group$.children$.addLast({quantity$: 1})
    const child$ = branch$.children.addLast({quantity$: 0})
    check$(groupIssues$() === "quantity$", "Hidden descendants participate in the required-field check")
    child$.quantity$ = 2
    check$(!groupIssues$(), "Valid owned values pass")
    check$(!supportsRequiredField$(required_card.fields_$.code$, required_card), "Auto-numbered code remains assignable by the writer")
    const invalid$ = attr_memory.adjust_value$({name$: "bad$", required$: true})
    let failed$ = false
    try { validateRequiredField$(invalid$, required_group) } catch (error$) { failed$ = error$ instanceof Error && error$.message.includes("required$") }
    check$(failed$, "An embedded container is checked through its fields")
    const doc$ = required_document.adjust_value$({})
    const edit$ = new RuntimeForm(sys_ui_memory_object_properties, {main$: doc$})
    check$(required_document.fields_$.date$.required$ === true && plain_document.fields_$.date$.required$ === false, "Standard date is required unless disabled")
    check$(required_line.fields_$.date$.required$ === null, "An ordinary row date has no document requirement")
    check$(await edit$.save_$() && !doc$.posted$, "Incomplete drafts can be saved")
    check$(!await edit$.check_filling_$(), "An explicit check still finds the missing table on the draft")
    check$(!await edit$["submit_$"](false, doc$, "post") && !doc$.posted$, "An incomplete document cannot be posted through its form")
    let blocked$ = false
    try { requireFilledForPosting$(doc$) } catch (error$) { blocked$ = String(error$).includes("lines$") }
    check$(blocked$, "Posting from the list checks the object without opening a form")
    doc$.date$ = new Date("2026-01-01T00:00:00Z")
    const line$ = doc$.lines$.addLast({quantity$: 1})
    check$(await edit$["submit_$"](false, doc$, "post") && doc$.posted$, "A complete draft can be posted")
    line$.quantity$ = 0
    check$(!await edit$.save_$() && doc$.posted$, "Save checks posted documents again")
    edit$.Form$.auto_fill_check$ = true
    check$(await edit$["submit_$"](false, doc$, "unpost") && !doc$.posted$, "Unposting does not require complete document fields")
    check$(await edit$.save_$(), "Automatic form checks also respect draft Save")
    const plain$ = new RuntimeForm(sys_ui_memory_object_properties, {main$: plain_document.adjust_value$({})})
    check$(!await plain$.save_$(), "A document without posting is checked when saving")
    plain$.Form$.auto_fill_check$ = false
    check$(await plain$.save_$() && !await plain$.check_filling_$(), "An explicit check remains available when automatic checks are disabled")
    const values$: number[] = []
    const unsubscribe$ = form$.use$(form$.path_$.rows$.totals_$.quantity$)(sum$ => values$.push(sum$))
    check$(Grid$.footer$ && Label$.footer_text$ === "Total" && Quantity$.footer_data_path$ === 0, "Footer label and empty sum")
    const row$ = form$.rows$.addLast({quantity$: 8})
    form$.doRender_$()
    row$.quantity$ = 13
    form$.doRender_$()
    row$.delete()
    form$.doRender_$()
    check$(values$.join(",") === "8,13,0", "Bound footer updates on insert, direct assignment and delete")
    Grid$.footer$ = false
    check$(Grid$.footer$ === false, "Footer can be disabled on the materialized table")
    unsubscribe$()
    form$.rows$.addLast({quantity$: 4})
    form$.doRender_$()
    check$(values$.length === 3, "Unmounted footer subscription releases its listener")

    // POST208-06: has_active_table_cell_error_$ must avoid linear numeric getById scans on large trees.
    const bigForm$ = new RuntimeForm(grid_editor, {trace: [], fillCheck: true}) as FForm<typeof grid_editor>
    if (!isValidElement(bigForm$.jsx_$)) throw Error("Expected a fill-check form element")
    const bigRoot$ = (bigForm$.jsx_$.props as {content$: {type: new (props: object) => {render(): unknown}; props: object}}).content$
    new bigRoot$.type(bigRoot$.props).render()
    const bigRows$: Row<line>[] = []
    for (let i$ = 0; i$ < 5000; i$++) {
        bigRows$.push(bigForm$.rows$.addLast({label$: `L${i$}`, typed$: `T${i$}`, skip$: `S${i$}`, quantity$: i$, tag$: `Tag${i$}`}))
    }
    const origGetById$ = Tree.prototype.getById
    let numericLookups$ = 0
    let anyLookups$ = 0
    Tree.prototype.getById = function (this: Tree<any>, idOrRow: number | Row<any>) {
        anyLookups$++
        if (typeof idOrRow === "number") numericLookups$++
        return origGetById$.call(this, idOrRow)
    }
    try {
        for (let i$ = 4800; i$ < 5000; i$++) {
            if (bigForm$.has_active_table_cell_error_$(bigForm$.items$.Grid$, bigRows$[i$], bigForm$.items$.Label$)) {
                throw Error("Unexpected error before fill check")
            }
        }
        check$(anyLookups$ === 0 && numericLookups$ === 0, "Empty messages list performs zero tree lookups across 200 cells")

        const lastRow$ = bigRows$[4999]
        lastRow$.label$ = ""
        check$(await bigForm$.check_filling_$() === false, "Fill check detects missing label on row 5000")
        anyLookups$ = 0
        numericLookups$ = 0
        let matchedCount$ = 0
        for (let i$ = 4800; i$ < 5000; i$++) {
            if (bigForm$.has_active_table_cell_error_$(bigForm$.items$.Grid$, bigRows$[i$], bigForm$.items$.Label$)) matchedCount$++
        }
        check$(matchedCount$ === 1 && numericLookups$ === 0 && anyLookups$ === 1,
            `Active error check uses O(1) Row overload only for matched cells with zero numeric scans (matched=${matchedCount$}, any=${anyLookups$}, numeric=${numericLookups$})`)

        lastRow$.delete()
        numericLookups$ = 0
        check$(bigForm$.has_active_table_cell_error_$(bigForm$.items$.Grid$, lastRow$, bigForm$.items$.Label$) === false && numericLookups$ === 0,
            "Deleted row clears active cell error via O(1) Row check with zero numeric scans")
        bigForm$.prune_deleted_table_fill_check_messages_$(bigForm$.items$.Grid$)
        check$(bigForm$.fill_check_state_$.messages$.length === 0 && numericLookups$ === 0,
            "Pruning deleted row messages uses O(1) Row check with zero numeric scans")

        // POST208-13: formatting displayed Messages computes row numbers in one pass per affected tree,
        // works across two different trees in one form, and stays accurate after sort, move, and delete.
        const msgForm$ = new RuntimeForm(grid_editor, {trace: [], fillCheck: true}) as FForm<typeof grid_editor>
        if (!isValidElement(msgForm$.jsx_$)) throw Error("Expected a messages form element")
        const msgRoot$ = (msgForm$.jsx_$.props as {content$: {type: new (props: object) => {render(): unknown}; props: object}}).content$
        new msgRoot$.type(msgRoot$.props).render()
        const mainRows$: Row<line>[] = []
        for (let i$ = 0; i$ < 60; i$++) {
            const missing$ = i$ >= 30
            mainRows$.push(msgForm$.rows$.addLast({
                label$: missing$ ? "" : `Row${String(i$ + 1).padStart(2, "0")}`,
                typed$: `T${i$}`, skip$: `S${i$}`, quantity$: 60 - i$, tag$: `Tag${i$}`,
            }))
        }
        const hiddenRows$: Row<line>[] = [
            msgForm$.hidden_rows$.addLast({label$: "H1", typed$: "TH1", skip$: "SH1", quantity$: 1, tag$: "TagH1"}),
            msgForm$.hidden_rows$.addLast({label$: "", typed$: "TH2", skip$: "SH2", quantity$: 2, tag$: "TagH2"}),
            msgForm$.hidden_rows$.addLast({label$: "", typed$: "TH3", skip$: "SH3", quantity$: 3, tag$: "TagH3"}),
        ]
        check$(await msgForm$.check_filling_$() === false, "Two-tree form detects 30 main + 2 hidden fill-check errors")
        const visibleMsgs$ = msgForm$.fill_check_state_$.messages$.filter(m$ => msgForm$.is_fill_check_message_valid_$(m$))
        check$(visibleMsgs$.length === 32, `Expected 32 visible table messages across two trees (got ${visibleMsgs$.length})`)

        const origIterate$ = Tree.prototype.iterate
        let iterateCalls$ = 0
        let iterateVisited$ = 0
        Tree.prototype.iterate = function* (this: Tree<any>, withChildren?: boolean) {
            iterateCalls$++
            for (const row$ of origIterate$.call(this, withChildren)) {
                iterateVisited$++
                yield row$
            }
        }
        try {
            numericLookups$ = 0
            const rowNumsByTree$ = msgForm$.fill_check_table_row_numbers_$(visibleMsgs$)
            const texts$ = visibleMsgs$.map(m$ => msgForm$.fill_check_message_display_text_$(m$, rowNumsByTree$))
            check$(iterateCalls$ === 2 && numericLookups$ === 0,
                `Single pass per affected tree across 32 messages on 2 trees (iterates=${iterateCalls$}, numeric=${numericLookups$}, visited=${iterateVisited$})`)
            check$(texts$[0].startsWith("Lines, row 31, Label:") && texts$[29].startsWith("Lines, row 60, Label:") &&
                texts$[30].startsWith("Hidden Lines, row 2, Hidden Label:") && texts$[31].startsWith("Hidden Lines, row 3, Hidden Label:"),
                `Exact row numbers across both trees: first=${texts$[0]}, lastMain=${texts$[29]}, hidden1=${texts$[30]}, hidden2=${texts$[31]}`)

            // Sort main rows descending by quantity$ (which reverses rows 1..60 -> 60..1, so old rows 31..60 become 1..30)
            msgForm$.rows$.sort((a$, b$) => (a$.quantity$ ?? 0) - (b$.quantity$ ?? 0))
            // Move hiddenRows$[2] up two positions -> hiddenRows$[2] becomes row 1, hiddenRows$[1] becomes row 3
            hiddenRows$[2].move(-2)
            // Delete mainRows$[59] (which is now at row 1 after sorting by quantity$)
            mainRows$[59].delete()
            iterateCalls$ = 0
            numericLookups$ = 0
            const afterMsgs$ = msgForm$.fill_check_state_$.messages$.filter(m$ => msgForm$.is_fill_check_message_valid_$(m$))
            const afterRowNums$ = msgForm$.fill_check_table_row_numbers_$(afterMsgs$)
            const afterTexts$ = afterMsgs$.map(m$ => msgForm$.fill_check_message_display_text_$(m$, afterRowNums$))
            check$(afterMsgs$.length === 31 && iterateCalls$ === 2 && numericLookups$ === 0,
                `After sort/move/delete still 1 pass per tree with deleted row excluded (count=${afterMsgs$.length}, iterates=${iterateCalls$}, numeric=${numericLookups$})`)
            const textByRow$ = new Map(afterMsgs$.map((m$, idx$) => [m$.table_cell_$?.row$, afterTexts$[idx$]]))
            check$(textByRow$.get(mainRows$[58])?.startsWith("Lines, row 1, Label:") === true &&
                textByRow$.get(mainRows$[30])?.startsWith("Lines, row 29, Label:") === true &&
                textByRow$.get(hiddenRows$[2])?.startsWith("Hidden Lines, row 1, Hidden Label:") === true &&
                textByRow$.get(hiddenRows$[1])?.startsWith("Hidden Lines, row 3, Hidden Label:") === true,
                `Updated row numbers after sort, move, and delete: m58=${textByRow$.get(mainRows$[58])}, m30=${textByRow$.get(mainRows$[30])}, h2=${textByRow$.get(hiddenRows$[2])}, h1=${textByRow$.get(hiddenRows$[1])}`)
        } finally {
            Tree.prototype.iterate = origIterate$
        }
    } finally {
        Tree.prototype.getById = origGetById$
    }
    return passed$
}
