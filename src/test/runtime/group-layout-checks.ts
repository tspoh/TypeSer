import {ui_enum_form_item_spacing as spacing} from "src/platform/ui/model/ui-enums"
import {app_user} from "../../../solutions.demo/empty_template/md"
import {sys_multi_line_text, sys_string100} from "src/platform/metadata/metadata"
import {formFieldAxisStyle$, formFieldWidthPolicy$} from "src/platform/ui/form/form-field-width"
import {groupAxis$, groupContentStyle$, groupItemStyle$, layoutStretch$, resolveFormItemLayout$} from "src/platform/ui/group/group-usual/group-layout"
import {sys_ui_f_field_input, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_usual, sys_ui_f_table_view} from "src/platform/ui/model/ui-items"
import {sys_ui_pages_mode as mode, ui_enum_child_form_items_group as grouping, ui_enum_item_horizontal_location as x,
    ui_enum_item_vertical_align as y, ui_enum_usual_group_behavior as behavior} from "src/platform/ui/model/ui-enums"

export function checkGroupLayout$() {
    const checks$: string[] = []
    function check$(condition$: unknown, name$: string) {
        if (!condition$) throw Error(name$)
        checks$.push(name$)
    }
    const table$ = {metadata_$: sys_ui_f_table_view}
    const text$ = {metadata_$: sys_ui_f_field_input, attributes$: {data_path$: {value_type$: sys_string100}}}
    const fixed$ = {...text$, horizontal_stretch$: false, width$: 12}
    const group$ = {metadata_$: sys_ui_f_group_usual, child_items_$: [fixed$]}
    const page$ = {metadata_$: sys_ui_f_group_page, child_items_$: [table$]}
    const pages$ = {metadata_$: sys_ui_f_group_pages, child_items_$: [page$]}
    const row$ = {axis$: "horizontal"} as const, column$ = {axis$: "vertical"} as const
    const nested$ = {...group$, child_items_$: [pages$]}
    check$(layoutStretch$(nested$, "horizontal") && layoutStretch$(nested$, "vertical"), "Auto follows a table through nested groups and pages on both axes")
    check$(!layoutStretch$(text$, "horizontal") && !layoutStretch$(text$, "vertical"), "Bounded single-line strings retain their fixed type policy")
    const markdown$ = {...text$, extended_edit$: true}
    const auto$ = formFieldWidthPolicy$(sys_multi_line_text, {}, true)
    check$(auto$.stretch$ && auto$.preferred_logical_width$ === 76 && auto$.max_logical_width$ === 76 &&
        layoutStretch$(markdown$, "horizontal"), "Auto Markdown editors grow across the group up to 76 units")
    check$(formFieldWidthPolicy$(sys_multi_line_text, {}).preferred_logical_width$ === 15 &&
        !layoutStretch$({...markdown$, password_mode$: true}, "horizontal") &&
        !layoutStretch$({...markdown$, list_choice_mode$: true}, "horizontal"), "Ordinary text, passwords and lists keep their widths")
    const fixedMarkdown$ = formFieldWidthPolicy$(sys_multi_line_text, {width$: 24}, true)
    check$(!fixedMarkdown$.stretch$ && fixedMarkdown$.preferred_logical_width$ === 24 &&
        !layoutStretch$({...markdown$, width$: 24}, "horizontal"), "An explicit Markdown width stays fixed")
    const capped$ = formFieldWidthPolicy$(sys_multi_line_text, {auto_max_width$: false, max_width$: 52}, true)
    check$(capped$.preferred_logical_width$ === 52 && capped$.max_logical_width$ === 52, "An explicit maximum caps the Markdown editor")
    const reference$ = {...text$, attributes$: {data_path$: {value_type$: app_user}}}
    check$(layoutStretch$({...group$, child_items_$: [reference$]}, "horizontal"), "Auto follows a reference field's horizontal type policy")
    check$(layoutStretch$({...group$, child_items_$: [{...text$, horizontal_stretch$: true}]}, "horizontal"), "Auto follows explicit field stretch")
    check$(layoutStretch$({...text$, attributes$: {data_path$: {value_type$: sys_multi_line_text}}}, "vertical"), "Auto follows multiline text metadata")
    check$(layoutStretch$({...text$, multi_line$: true}, "vertical"), "Multiline input contributes vertical stretch")
    check$(!layoutStretch$(group$, "horizontal"), "Explicit width and False keep the input rigid")
    check$(!layoutStretch$({...nested$, visible$: false}, "horizontal"), "Invisible branches contribute no stretch")
    check$(!layoutStretch$({...nested$, horizontal_stretch$: false}, "horizontal"), "Explicit False stops inherited horizontal stretch")
    check$(layoutStretch$({...group$, vertical_stretch$: true}, "vertical"), "Explicit True takes precedence over rigid descendants")
    check$(!layoutStretch$({...nested$, class_name$: "authored", vertical_stretch$: true}, "vertical"), "CSS group is a layout boundary")
    check$(!layoutStretch$({...nested$, behavior$: behavior.pop_up$}, "horizontal"), "Popup contents do not contribute stretch to the parent")
    check$(!layoutStretch$({...nested$, behavior$: behavior.collapsible$, collapsed$: true}, "vertical"), "Collapsed contents do not stretch ancestor groups")
    check$(!layoutStretch$({...pages$, pages_mode$: mode.only_tabs$}, "vertical"), "A tabs-only strip does not size itself from page contents")
    const single$ = {...pages$, pages_mode$: mode.single_page$, child_items_$: [{...page$, child_items_$: [fixed$]}, page$]}
    check$(!layoutStretch$(single$, "horizontal"), "Single-page mode uses the first visible page")
    check$(layoutStretch$({...single$, child_items_$: [{...page$, visible$: false}, page$]}, "horizontal"), "Single-page mode skips invisible first page")
    const wide$ = {...group$, horizontal_stretch$: true, vertical_stretch$: false}
    check$(groupItemStyle$(wide$, column$).flexGrow === 0 && groupItemStyle$(wide$, column$).alignSelf === "stretch", "X stretches across a column without growing vertically")
    check$(groupItemStyle$(wide$, row$).flexGrow === 1 && groupItemStyle$(wide$, row$).alignSelf !== "stretch", "X grows along a row without stretching vertically")
    check$(groupItemStyle$({...group$, vertical_stretch$: true}, column$).flexGrow === 1, "Y grows along a column")
    check$(groupItemStyle$({...group$, vertical_stretch$: true}, row$).alignSelf === "stretch", "Y stretches across a row")
    check$(groupItemStyle$({...wide$, horizontal_align_in_group$: x.right$}, column$).alignSelf === "stretch", "Cross-axis stretch precedes item placement")
    check$(groupItemStyle$({...group$, vertical_align_in_group$: y.bottom$}, column$).marginBlockStart === "auto", "Main-axis trailing alignment consumes free space before a group")
    check$(groupItemStyle$(group$, {...column$, crossAlign$: "center"}).alignSelf === "center", "Rigid children follow the parent's cross alignment")
    check$(Number(groupItemStyle$({...group$, width$: 20}, row$, 150).width) > Number(groupItemStyle$({...group$, width$: 20}, row$, 100).width), "Explicit group width uses the form scale")
    check$(groupAxis$({...group$, group$: grouping.auto$}) === "horizontal" && groupAxis$(nested$) === "vertical", "Auto rows contain simple inputs and mixed/nested content stacks")
    const flow$ = groupContentStyle$({...group$, group$: grouping.horizontal_if_possible$, child_items_horizontal_align$: x.right$,
        child_items_vertical_align$: y.center$, horizontal_spacing$: spacing.single$, vertical_spacing$: spacing.half$})
    check$(flow$.flexDirection === "row" && flow$.flexWrap === "nowrap", "Desktop HorizontalIfPossible preserves its row at reduced width")
    check$(flow$.justifyContent === "flex-end" && flow$.alignItems === "center", "Child alignments follow the selected axes")
    check$(flow$.rowGap === 5 && flow$.columnGap === 10, "Independent horizontal and vertical spacing")
    const axisCases$ = [
        {stretch$: false, stretch_weight$: 0, preferred_outer_css_pixels$: 120, min_outer_css_pixels$: 60, max_outer_css_pixels$: 240, axis$: "vertical" as const},
        {stretch$: true, stretch_weight$: 1, preferred_outer_css_pixels$: 120, min_outer_css_pixels$: 60, max_outer_css_pixels$: 240, axis$: "vertical" as const},
        {stretch$: false, stretch_weight$: 0, preferred_outer_css_pixels$: 120, min_outer_css_pixels$: 60, max_outer_css_pixels$: null, axis$: "horizontal" as const},
        {stretch$: true, stretch_weight$: 2, preferred_outer_css_pixels$: 120, min_outer_css_pixels$: 60, max_outer_css_pixels$: 320, axis$: "horizontal" as const},
    ]
    for (const axisCase$ of axisCases$) {
        const merged$ = {...resolveFormItemLayout$(text$, {axis$: axisCase$.axis$}, 100, "input"), ...formFieldAxisStyle$(axisCase$, axisCase$.axis$)}
        check$(!("flex" in merged$) && typeof merged$.flexGrow === "number" && typeof merged$.flexShrink === "number" && merged$.flexBasis !== undefined,
            `Axis ${axisCase$.axis$} stretch=${String(axisCase$.stretch$)} keeps longhand flex properties without shorthand flex`)
    }
    return checks$
}
