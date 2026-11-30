import {isValidElement} from "react"
import {Tree, type Row} from "src/platform/metadata/impl-tree"
import {TreeTableState} from "src/platform/ui/tree/tree"
import type {FormRowKey$} from "src/platform/ui/form/form-row-runtime"
import {registerType, attr_scalar, attr_table, md_form, md_memory_object, md_metadata, sys_bool, sys_command_parameter_usage_mode, sys_integer, sys_string100, sys_timestamp} from "src/platform/metadata/metadata"
import {initMetadata} from "src/platform/metadata/metadata-init"
import type {attr_table_wrapper} from "src/platform/metadata/tree-wrappers"
import type {MdModelClassSpec} from "src/platform/types/types"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms"
import {RuntimeForm} from "src/platform/ui/form/runtime-form"
import {ui_enum_current_row_use, ui_enum_item_horizontal_location as align, ui_enum_row_actions_show_type, ui_enum_table_selection_mode, ui_enum_column_edit_mode as edit, ui_enum_enter_key_behavior_type as enter, ui_enum_table_row_selection_mode as selection} from "src/platform/ui/model/ui-enums"
import {sys_ui_f_button, sys_ui_f_field_check_box, sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_f_group_popup, sys_ui_f_table_view, sys_ui_form_command, sys_ui_shortcut} from "src/platform/ui/model/ui-items"

class line extends md_memory_object {
    declare label$: string
    declare typed$: string
    declare skip$: string
    declare quantity$: number
    declare date$: Date
    declare checked$: boolean
    static spec_$: MdModelClassSpec<typeof line> = {staticFieldValues$: () => ({code$: 63881}), instanceFields$: () => ({
        label$: {role: attr_scalar, type: sys_string100, code$: 1}, typed$: {role: attr_scalar, type: sys_string100, code$: 2},
        skip$: {role: attr_scalar, type: sys_string100, code$: 3}, quantity$: {role: attr_scalar, type: sys_integer, code$: 4},
        date$: {role: attr_scalar, type: sys_timestamp, code$: 5}, checked$: {role: attr_scalar, type: sys_bool, code$: 7},
    })}
}
class nested_line extends line {
    declare lots$: attr_table_wrapper<line>
    static spec_$: MdModelClassSpec<typeof nested_line> = {staticFieldValues$: () => ({code$: 63883}), instanceFields$: () => ({
        lots$: {role: attr_table, type: line, code$: 6},
    })}
}
class shortcut_button extends sys_ui_f_button {
    static spec_$ = registerType(this, {staticFieldValues$: () => ({description$: "Shortcut button"})} satisfies MdModelClassSpec<typeof shortcut_button>)
}

// Legacy forms register a React renderer with its metadata on the function.
const legacyAction$ = Object.assign(({title$}: {title$?: string}) => <button>{title$}</button>, {metadata_$: sys_ui_f_button})

export class grid_editor extends md_form {
    declare rows$: attr_table_wrapper<line>
    declare nested_rows$: attr_table_wrapper<nested_line>
    declare note$: string
    declare parameters$: Sys_ui_form_parameters & {trace: string[]; veto?: boolean; nested?: boolean; defaultButton?: boolean; checkbox?: boolean; check_mode$?: boolean; choice_mode$?: boolean; actionScenario?: string; mainTable?: boolean}
    static spec_$: MdModelClassSpec<typeof grid_editor> = {staticFieldValues$: () => ({code$: 63882}), instanceFields$: () => ({
        nested_rows$: {role: attr_table, type: nested_line, code$: 3}, rows$: {role: attr_table, type: line, code$: 1, stored_data$: true}, note$: {role: attr_scalar, type: sys_string100, code$: 2},
    })}
    static render_form_$(form$: FForm<typeof grid_editor>) {
        const {Form$, createMaterializedItems_$: items$, path_$} = form$
        const {Grid$} = items$(sys_ui_f_table_view<typeof form$.rows$ | typeof form$.nested_rows$>)
        const {Label$, Typed$, Skip$, Quantity$, Date$, Note$, Next$} = items$(sys_ui_f_field_input)
        const {Checked$} = items$(sys_ui_f_field_check_box)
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
        return <Form$ title$="Row entry" enter_key_behavior$={form$.parameters$.defaultButton ? enter.default_button$ : enter.control_navigation$}>
            {form$.parameters$.checkbox && <Standalone$ title$="Selected row actions"><SelectedRow$ command_source$={Grid$}
                command$={sys_ui_form_command.adjust_value$({title$: "Inspect selected row", current_row_use$: ui_enum_current_row_use.use$,
                    action$: () => trace$("inspect selected row")})}/></Standalone$>}
            <Grid$ selection_mode$={scenario$ === "single" ? ui_enum_table_selection_mode.single_row$ : undefined}
                row_actions_show_type$={scenario$ === "hidden" ? ui_enum_row_actions_show_type.dont_show$ : undefined} title$="Lines" data_path$={form$.parameters$.nested ? path_$.nested_rows$ : path_$.rows$} footer$ height_in_table_rows$={5} row_selection_mode$={selection.cell$}
                on_change$={() => trace$("table changed")} on_before_add_row$={() => trace$("before add")}
                on_before_row_change$={e$ => {trace$("before change"); e$.cancel$ = !!form$.parameters$.veto}}
                on_start_edit$={e$ => trace$(`start ${e$.new_row$} ${e$.clone$}`)}
                on_before_edit_end$={e$ => {trace$(`before end ${e$.new_row$} ${e$.cancel_edit$}`); e$.cancel$ = !!form$.parameters$.veto}}
                on_edit_end$={e$ => trace$(`end ${e$.new_row$} ${e$.cancel_edit$}`)}
                on_activate_row$={() => trace$("row")} on_activate_field$={e$ => trace$("field " + e$.item$.current_item$?.title$)}
                on_activate_cell$={() => trace$("cell")}>
                {scenario$ === "reuse" && <Checked$ title$="Select" data_path$={Grid$.rowPath_$.checked$}/>}
                <Label$ title$="Label" data_path$={Grid$.rowPath_$.label$} edit_mode$={edit.enter$} footer_text$="Total"/>
                <Typed$ title$="Typed" data_path$={Grid$.rowPath_$.typed$} edit_mode$={edit.enter_on_input$} on_change$={() => trace$("changed Typed")}/>
                <Skip$ title$="Skipped" data_path$={Grid$.rowPath_$.skip$} edit_mode$={edit.enter_on_input$} skip_on_input$
                    horizontal_align$={align.right$} header_horizontal_align$={align.center$}/>
                <Quantity$ title$="Quantity" spin_button$ width$={28} auto_width_in_table$={false} data_path$={Grid$.rowPath_$.quantity$} edit_mode$={edit.directly$} footer_data_path$={path_$.rows$.totals_$.quantity$}/>
                {form$.parameters$.checkbox && <Checked$ title$="Checked" width$={8} horizontal_stretch$={false} data_path$={Grid$.rowPath_$.checked$} edit_mode$={edit.directly$} on_change$={() => trace$("changed Checked")}/>}
                <Date$ title$="Date" data_path$={Grid$.rowPath_$.date$} read_only$
                    {...(scenario$ === "reuse" ? {width$: 8, auto_width_in_table$: false, horizontal_align$: align.right$,
                        custom_table_cell$: () => <span>A long custom table cell that needs an overflow tooltip</span>} : {})}/>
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
            <Note$ title$="Notes" data_path$={path_$.note$}/><Next$ title$="Next field" data_path$={path_$.note$}/>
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
export class grid_metadata extends md_metadata {
    static spec_$: MdModelClassSpec<typeof grid_metadata> = {staticFieldValues$: () => ({code$: 63880}), children$: () => [line, nested_line, grid_editor]}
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

export function checkTableFooter$(): string[] {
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
    return passed$
}
