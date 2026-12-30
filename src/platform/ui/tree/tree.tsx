import {resolveFormHeight$} from "src/platform/ui/form/form-height-units"
import {ui_enum_item_height_control_variant as tableHeightMode, ui_enum_form_item_title_location as titleLocation, ui_enum_item_vertical_align as cellAlign} from "src/platform/ui/model/ui-enums"
import {isSubtype$, stopEvent$} from "src/platform/core/utils"
import {proxyPath$} from "src/platform/core/helpers"
import {useContext} from "react"
import {allowsAction$, showStandardCommand$} from "src/platform/runtime/live-capabilities"
import {closeAllPortals$} from "src/platform/ui/common/DropDownPortal"
import {notifyAutoCommandSource$} from "src/platform/ui/common/CorpMenu"
import {RowCheck$, RowTools$, SelectionBar$, SelectRowsHeader$, TableMenuPopup$, type TableMenu$} from "src/platform/ui/tree/table-actions"
import {TableSelection$} from "src/platform/ui/tree/table-selection"
import type {FormRowKey$} from "src/platform/ui/form/form-row-runtime"
import type {TableCommandOption$} from "src/platform/ui/model/ui-items"
import {formItemFontStyle$} from "src/platform/ui/field/form-label/FormLabelJSX"
import {groupItemStyle$} from "src/platform/ui/group/group-usual/group-layout"
import {TableRowEdit$, InlineCell$} from "src/platform/ui/tree/table-row-edit"
import {tableCellText$} from "src/platform/ui/tree/table-cell-text";
import {WindowScrollGeometry$, measureScrollBudget$} from "src/platform/ui/tree/window-scroll-geometry";
import {TreeSearchRows$} from "src/platform/ui/tree/tree-search";
import {createInMemoryRowComparator$, isInMemoryColumnSortable$} from "src/platform/ui/tree/tree-sort";
import {createTreeInteraction$} from "src/platform/ui/common/tree-interaction";
import {uiElementAccessible$} from "src/platform/ui/contracts/ui-interaction";
import {nextUiLayout$} from "src/platform/ui/contracts/ui-tabs-interaction";
import * as React from "react";
import {createRef, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState} from "react";
import {PROXY_PATH, STORE_PATH} from "src/platform/core/constants";
import {sys_ui_addon, sys_ui_f_field, sys_ui_f_field_input, sys_ui_f_field_check_box, sys_ui_f_tree_view, sys_ui_f_group_columns, sys_ui_f_group_command_bar, sys_ui_form_command, sys_ui_picture, type Sys_ui_auto_command_group, type sys_ui_f_item, sys_ui_f_tree} from "src/platform/ui/model/ui-items";
import type {Row, RowInput, Tree, TreeDataPathRow} from "src/platform/metadata/impl-tree";
import type {RuntimeItem} from "src/platform/ui/form/runtime-form";
import type {Sys_ui_memory_object_properties_parameters} from "src/platform/ui/form/system-forms";
import {getFormDataByPath} from "src/platform/ui/form/form-data-path";
import styles from "src/platform/styles/table.module.css";
import alignmentStyles from "src/platform/styles/value-alignment.module.css";
import {invalidateUI} from "src/platform/runtime/globals";
import {identifierCaption$} from "src/platform/metadata/metadata-representations"
import {md_boolean, md_catalog, md_characteristic_type_plan, md_chart_of_accounts, md_document, md_enum, md_memory_object, md_number, md_object, md_persistent, sys_command_parameter_usage_mode, sys_number_mode, type Md_memory_object, type Md_root} from "src/platform/metadata/metadata";
import {ui_enum_fixing_in_table, ui_enum_current_row_use, ui_enum_column_edit_mode, ui_enum_table_row_input_mode, ui_enum_columns_group, ui_enum_form_view_mode, ui_enum_form_window_open_lock_mode, ui_enum_form_item_addition_type, ui_enum_item_horizontal_location, ui_enum_search_string_location, ui_enum_view_status_location} from "src/platform/ui/model/ui-enums";
import type {RuntimeTreeCell, Sys_ui_f_tree_row_props, UiTreeCommandActions} from "src/platform/ui/contracts/types-ui";
import type {Sys_ui_f_tree_view_on_user_click_event} from "src/platform/ui/contracts/types-ui-events";
import {getDevItemLocationJSX$, getItemJSX$} from "src/platform/ui/form/getItemChildren";
import fieldStyles from "src/platform/styles/ui-impl.module.css";
import {console_log} from "src/platform/auth/pre-helpers";
import {rowEditorChoiceLink$} from "src/platform/runtime/choice-parameters";
import {effectiveFormScalePercent$} from "src/platform/ui/form/form-width-units";
import {layoutTableColumnRegions$, type TableColumnLayoutResult$} from "src/platform/ui/tree/table-column-layout";
import {aggregateTableColumnWidthPolicies$, measureTableColumnHeaderFloor$, tableFieldColumnWidthPolicy$, type TableColumnWidthPolicy$} from "src/platform/ui/tree/table-column-width";
import {applyTableColumnWidthOffsets$, resizeTableColumnBoundary$} from "src/platform/ui/tree/table-column-resize";
import {
    browserListSettingsAddress$,
    browserListSettingsHaveOverrides$,
    readBrowserListSettings$,
    resetBrowserListSettings$,
    writeBrowserListSettings$,
    type BrowserListGroupingState$,
    type BrowserListQueryOverride$,
    type BrowserListSettingsAddress$,
    type BrowserListSettingsPayload$,
} from "src/platform/ui/form/form-browser-settings";
import {keyNames$} from "src/platform/core/key-names";
import {Icon} from "@iconify/react/offline";
import type {IconifyIcon} from "@iconify/types";
import {standardRowPicture$} from "src/platform/ui/tree/standard-row-picture";


const keyArrowDown$ = "ArrowDown"
const keyArrowUp$ = "ArrowUp"
const keyArrowRight$ = "ArrowRight"
const keyArrowLeft$ = "ArrowLeft"
const keyPageDown$ = "PageDown"
const keyPageUp$ = "PageUp"
const keyExpand$ = "+"
const keyCollapse$ = "-"

type TreeProps<R extends object> = sys_ui_f_tree<any> & {
    children?: ReactNode
    search_query$?: string
    row_search_text$?: (row$: Row<R>) => string
    fixed_row_height$?: number
    initial_tree_view_level$?: 0 | -1 | 1
    on_user_click$?: Sys_ui_f_tree_view_on_user_click_event<any>
    tr_props$?: Sys_ui_f_tree_row_props<R>
}

type TreeRuntimeItem<R extends object> = RuntimeItem<any> & sys_ui_f_tree<any> & UiTreeCommandActions & {
    readonly command_multi_select_$?: boolean
    selection_key_$?(row$: Row<R>): FormRowKey$ | undefined
    quick_filter_commands_$?(row$: Row<R>, column$: sys_ui_f_field): TableCommandOption$[]
    readonly quick_filters_$?: readonly {key$: string; title$: string; clear$(): Promise<void>}[]
    search_query$?: string
    select_parent_on_search_collapse_$?: boolean
    toggle_current_group_on_click_$?: boolean
    select_on_enter_$?: boolean
    open_current_row_$?(): unknown
    readonly rowPath_$: Row<R>
    source_$?: Tree<R>
    current_row$?: Row<R>
    readonly current_data$?: Row<R>
    fixed_row_height$?: number
    get_auto_commands_$?: () => Record<string, sys_ui_form_command> | undefined
    settings_identity$?: string
    get_list_settings_auto_commands_$?: () => Record<string, sys_ui_form_command>
    get_list_settings_auto_command_groups_$?: () => readonly Sys_ui_auto_command_group[]
    browser_query_settings_$?: () => {appearance$?: BrowserListQueryOverride$; filter$?: BrowserListQueryOverride$; order$?: BrowserListQueryOverride$; group$?: BrowserListGroupingState$}
    apply_browser_query_settings_$?: (value$: {appearance$?: BrowserListQueryOverride$; filter$?: BrowserListQueryOverride$; order$?: BrowserListQueryOverride$; group$?: BrowserListGroupingState$}) => boolean
    browser_settings_ready_$?: () => void
    reconcile_browser_columns_$?: () => void
    readonly preserve_unavailable_browser_columns_$?: boolean
    save_browser_settings_$?: () => void
    reload_reset_browser_settings_$?: () => Promise<void>
    reset_browser_order_settings_$?: () => void
    is_column_sortable_$?: (column$: sys_ui_f_field) => boolean
    get_column_sort_state_$?: (column$: sys_ui_f_field) => {
        readonly direction$: "asc" | "desc"
        readonly priority$: number
        readonly levels$: number
    } | undefined
    sort_by_column_$?: (column$: sys_ui_f_field, additive$: boolean) => Promise<void>
    refresh_$?: () => Promise<void>
}

type TreeDataPathProps<DataPath$> = TreeProps<TreeDataPathRow<DataPath$>>
type TreeDataPathRuntimeItem<DataPath$> = TreeRuntimeItem<TreeDataPathRow<DataPath$>>
type TreeDataPathTableState<DataPath$> = TreeTableState<TreeDataPathRow<DataPath$>>

export type TreeColumnFieldNode<R extends object> = {
    readonly type$: "field"
    readonly item$: sys_ui_f_field & RuntimeItem<any> & {readonly horizontal_stretch$?: boolean | null; readonly choice_folders_and_items$?: sys_ui_f_field_input["choice_folders_and_items$"]; bound_path_$?(key$: string): string[] | undefined}
    readonly path$: unknown
    readonly row_attribute_$?: {value_type$?: Md_root; code$?: number}
    readonly custom_cell$: RuntimeTreeCell<R> | null
    readonly check_box$: boolean
}

type TreeColumnGroupNode<R extends object> = {
    readonly type$: "group"
    readonly item$: sys_ui_f_group_columns & RuntimeItem<any>
    readonly mode$: ui_enum_columns_group
    readonly children$: TreeColumnNode<R>[]
    readonly fields$: TreeColumnFieldNode<R>[]
}

type TreeColumnNode<R extends object> = TreeColumnFieldNode<R> | TreeColumnGroupNode<R>

type TreeColumnPlan<R extends object> = {
    readonly columns$: TreeColumnNode<R>[]
    readonly fields$: TreeColumnFieldNode<R>[]
    readonly automatic$: boolean
    readonly fixing$: readonly ("left" | "right" | undefined)[]
    readonly leftEdge$: number
    readonly rightEdge$: number
}

type TreeColumnRuntimeItem = RuntimeItem<any> & sys_ui_f_item

function clippedCellText$(element$: HTMLElement): string | undefined {
    for (const child$ of element$.children) {
        if (!(child$ instanceof HTMLElement)) continue
        const text$ = clippedCellText$(child$)
        if (text$) return text$
    }
    if (element$.clientWidth <= 0 || element$.scrollWidth <= element$.clientWidth) return
    return element$.innerText.trim() || undefined
}

function updateCellOverflowTooltip$(event$: React.PointerEvent<HTMLTableCellElement>) {
    const cell$ = event$.currentTarget
    const text$ = clippedCellText$(cell$)
    if (text$) cell$.title = text$
    else cell$.removeAttribute("title")
}

function rowFieldAttribute$(field$: sys_ui_f_field & RuntimeItem<any>) {
    const path$ = proxyPath$(field$.data_path$)
    if (path$?.length !== 2 || !(path$[0] in {row$: 1})) return
    let parent$ = field$.parent$ as TreeColumnRuntimeItem | undefined
    while (parent$ && !isSubtype$(parent$.metadata_$, sys_ui_f_tree))
        parent$ = parent$.parent$ as TreeColumnRuntimeItem | undefined
    const table$ = parent$ as unknown as TreeRuntimeItem<any> | undefined
    return table$?.attributes$?.data_path$?.value_type$?.fields_$?.[path$[1]] ?? table$?.data_path$?.firstRow?.metadata_$?.fields_$?.[path$[1]]
}

function compileTreeColumnNode$<R extends object>(item$: TreeColumnRuntimeItem): TreeColumnNode<R> | undefined {
    if (item$.visible$ === false) return undefined
    const metadata$ = item$.metadata_$
    const field$ = isSubtype$(metadata$, sys_ui_f_field)
    if (field$) {
        const fieldItem$ = item$ as sys_ui_f_field & RuntimeItem<any>
        const checkBox$ = isSubtype$(metadata$, sys_ui_f_field_check_box)
        return {
            type$: "field",
            item$: fieldItem$,
            path$: fieldItem$.data_path$,
            row_attribute_$: rowFieldAttribute$(fieldItem$),
            custom_cell$: fieldItem$.custom_table_cell$ as RuntimeTreeCell<R> | null,
            check_box$: checkBox$,
        }
    }
    const group$ = isSubtype$(metadata$, sys_ui_f_group_columns)
    if (!group$) throw new Error(`${item$.name$} is not a FormField or ColumnsGroup`)
    const groupItem$ = item$ as sys_ui_f_group_columns & RuntimeItem<any>
    if (!groupItem$.child_items_$.length) throw new Error(`ColumnsGroup ${groupItem$.name$} is empty`)
    const children$ = groupItem$.child_items_$.flatMap(child$ => {
        const node$ = compileTreeColumnNode$<R>(child$ as unknown as TreeColumnRuntimeItem)
        return node$ ? [node$] : []
    })
    if (!children$.length) return undefined
    return {
        type$: "group",
        item$: groupItem$,
        mode$: groupItem$.group$ ?? ui_enum_columns_group.in_cell$,
        children$,
        fields$: children$.flatMap(child$ => child$.type$ === "field" ? [child$] : child$.fields$),
    }
}

function compileTreeColumnPlan$<R extends object>(item$: TreeRuntimeItem<R>): TreeColumnPlan<R> {
    const declaredColumns$ = item$.child_items_$
        .filter(child$ => {
            const metadata$ = child$.metadata_$
            return metadata$ !== sys_ui_f_group_command_bar && !(metadata$.prototype instanceof sys_ui_f_group_command_bar) && metadata$ !== sys_ui_addon && !(metadata$.prototype instanceof sys_ui_addon)
        })
    const columns$ = declaredColumns$
        .flatMap(child$ => {
            const node$ = compileTreeColumnNode$<R>(child$ as unknown as TreeColumnRuntimeItem)
            return node$ ? [node$] : []
        })
    const fixing$ = columns$.map(({item$}) => item$.fixing_in_table$ === ui_enum_fixing_in_table.left$ ? "left" :
        item$.fixing_in_table$ === ui_enum_fixing_in_table.right$ ? "right" : undefined)
    return {
        columns$,
        fields$: columns$.flatMap(column$ => column$.type$ === "field" ? [column$] : column$.fields$),
        automatic$: declaredColumns$.length === 0,
        fixing$, leftEdge$: fixing$.lastIndexOf("left"), rightEdge$: fixing$.indexOf("right"),
    }
}

function sameTreeColumnNode$<R extends object>(left$: TreeColumnNode<R>, right$: TreeColumnNode<R>): boolean {
    if (left$.type$ !== right$.type$ || left$.item$ !== right$.item$) return false
    if (left$.type$ === "field" && right$.type$ === "field") {
        return left$.path$ === right$.path$ && left$.custom_cell$ === right$.custom_cell$ && left$.check_box$ === right$.check_box$
    }
    if (left$.type$ !== "group" || right$.type$ !== "group" || left$.mode$ !== right$.mode$ || left$.children$.length !== right$.children$.length) return false
    return left$.children$.every((child$, index$) => sameTreeColumnNode$(child$, right$.children$[index$]))
}

function sameTreeColumnPlan$<R extends object>(left$: TreeColumnPlan<R>, right$: TreeColumnPlan<R>): boolean {
    return left$.automatic$ === right$.automatic$ && left$.columns$.length === right$.columns$.length &&
        left$.columns$.every((column$, index$) => left$.fixing$[index$] === right$.fixing$[index$] && sameTreeColumnNode$(column$, right$.columns$[index$]))
}

function treeColumnLayoutName$(group$: TreeColumnGroupNode<any>): "horizontal" | "vertical" | "in-cell" {
    if (group$.mode$ === ui_enum_columns_group.horizontal$) return "horizontal"
    if (group$.mode$ === ui_enum_columns_group.vertical$) return "vertical"
    return "in-cell"
}

function treeColumnTitle$(item$: (sys_ui_f_field | sys_ui_f_group_columns) & RuntimeItem<any>) {
    const field$ = isSubtype$(item$.metadata_$, sys_ui_f_field) ? rowFieldAttribute$(item$ as sys_ui_f_field & RuntimeItem<any>) : undefined
    return item$.title$ || field$?.description$ || item$.attributes$?.data_path$?.description$ ||
        identifierCaption$(field$?.name$ || item$.attributes$?.data_path$?.name$ || item$.name$)
}

function treeColumnTitleHidden$(column$: TreeColumnNode<any>) {
    return column$.type$ === "field" && column$.item$.title_location$ === titleLocation.none$
}

function treeColumnDeclaredItems$(item$: TreeRuntimeItem<any>) {
    return item$.child_items_$.filter(child$ => {
        const metadata$ = child$.metadata_$
        return metadata$ !== sys_ui_f_group_command_bar && !(metadata$.prototype instanceof sys_ui_f_group_command_bar) &&
            metadata$ !== sys_ui_addon && !(metadata$.prototype instanceof sys_ui_addon)
    }) as unknown as ((sys_ui_f_field | sys_ui_f_group_columns) & RuntimeItem<any> & {settings_identity$?: string})[]
}

function treeColumnFallbackIdentity$(item$: (sys_ui_f_field | sys_ui_f_group_columns) & RuntimeItem<any> & {settings_identity$?: string}) {
    if (item$.settings_identity$) return item$.settings_identity$
    const directField$ = item$.attributes$?.data_path$ as {code$?: unknown, name$?: string} | undefined
    const rowField$ = isSubtype$(item$.metadata_$, sys_ui_f_field)
        ? rowFieldAttribute$(item$ as sys_ui_f_field & RuntimeItem<any>) as {code$?: unknown, name$?: string} | undefined
        : undefined
    const field$ = directField$ ?? rowField$
    const code$ = Number(field$?.code$)
    if (Number.isSafeInteger(code$) && code$ !== 0) return `field:${code$}`
    if (field$?.name$) return `row:${field$.name$}`
    const path$ = isSubtype$(item$.metadata_$, sys_ui_f_field)
        ? proxyPath$((item$ as sys_ui_f_field & RuntimeItem<any>).data_path$)
        : undefined
    if (path$?.length === 2 && path$[0] in {row$: 1} && path$[1]) return `row:${path$[1]}`
    return item$.name$ || undefined
}

function treeColumnValueType$(column$: TreeColumnFieldNode<any>) {
    const item$ = column$.item$ as typeof column$.item$ & {readonly runtime_value_type_$?: Md_root}
    const restrictedType$ = item$.runtime_value_type_$ || item$.type_restriction$
    return restrictedType$?.code$ ? restrictedType$ : column$.row_attribute_$?.value_type$ ?? item$.attributes$?.data_path$?.value_type$
}

function treeColumnWidthVersionKey$(column$: TreeColumnNode<any>): string {
    const valueType$ = column$.type$ === "field" ? treeColumnValueType$(column$) : undefined
    const own$ = `${column$.item$.name$}:${column$.item$.version$}:${valueType$?.code$ ?? 0}`
    const mode$ = column$.type$ === "group" && column$.mode$ === ui_enum_columns_group.horizontal$ ? "horizontal"
        : column$.type$ === "group" && column$.mode$ === ui_enum_columns_group.vertical$ ? "vertical" : "in_cell"
    return column$.type$ === "field" ? own$ : `${own$}:${mode$}:${column$.children$.map(treeColumnWidthVersionKey$).join(",")}`
}

const nestedColumnWidths$ = new WeakMap<object, number>()
function columnPartStyle$(column$: TreeColumnNode<any>): React.CSSProperties {
    const align$ = column$.item$.vertical_align$
    return {"--column-part-weight": nestedColumnWidths$.get(column$.item$),
        justifyContent: align$ === cellAlign.top$ ? "flex-start" : align$ === cellAlign.bottom$ ? "flex-end" : undefined} as React.CSSProperties
}
function treeColumnWidthPolicy$<R extends object>(column$: TreeColumnNode<R>, settings$: {
    readonly form_scale_percent$: number
    readonly hierarchy$: boolean
    readonly font$: string
    readonly font_size_css_pixels$: number
    readonly document$: Document
    readonly header_visible$: boolean
}): TableColumnWidthPolicy$ {
    const policy$ = computeColumnWidthPolicy$(column$, settings$)
    nestedColumnWidths$.set(column$.item$, policy$.preferred_css_pixels$)
    return policy$
}
function computeColumnWidthPolicy$<R extends object>(column$: TreeColumnNode<R>, settings$: {
    readonly form_scale_percent$: number
    readonly hierarchy$: boolean
    readonly font$: string
    readonly font_size_css_pixels$: number
    readonly document$: Document
    readonly header_visible$: boolean
}): TableColumnWidthPolicy$ {
    const titleFloor$ = settings$.header_visible$ && !treeColumnTitleHidden$(column$) ? measureTableColumnHeaderFloor$({
        title$: treeColumnTitle$(column$.item$),
        font$: settings$.font$,
        font_size_css_pixels$: settings$.font_size_css_pixels$,
        document$: settings$.document$,
    }) : 0
    if (column$.type$ === "field") {
        const item$ = column$.item$ as typeof column$.item$ & {
            readonly width$?: number
            readonly auto_max_width$?: boolean | null
            readonly max_width$?: number
            readonly runtime_value_type_$?: Md_root
        }
        return tableFieldColumnWidthPolicy$({
            id$: treeColumnFallbackIdentity$(item$) ?? item$.name$,
            title_floor_css_pixels$: titleFloor$,
            value_type$: treeColumnValueType$(column$),
            width$: item$.width$,
            horizontal_stretch$: item$.horizontal_stretch$,
            auto_max_width$: item$.auto_max_width$,
            max_width$: item$.max_width$,
            form_scale_percent$: settings$.form_scale_percent$,
            cell_font_size_css_pixels$: settings$.font_size_css_pixels$,
            role$: column$.check_box$ ? "check_box" : settings$.hierarchy$ ? "tree" : "ordinary",
        })
    }
    const mode$ = column$.mode$ === ui_enum_columns_group.horizontal$ ? "horizontal"
        : column$.mode$ === ui_enum_columns_group.vertical$ ? "vertical" : "in_cell"
    const aggregate$ = aggregateTableColumnWidthPolicies$({
        id$: treeColumnFallbackIdentity$(column$.item$) ?? column$.item$.name$,
        mode$,
        title_floor_css_pixels$: titleFloor$,
        children$: column$.children$.map(child$ => treeColumnWidthPolicy$(child$, {...settings$, hierarchy$: false})),
    })
    const groupWidth$ = column$.item$.width$, stretch$ = column$.item$.horizontal_stretch$ ?? aggregate$.stretch$
    const explicit$ = groupWidth$ > 0 && !stretch$ ? Math.round(groupWidth$ * 10 * settings$.form_scale_percent$ / 100) : undefined
    const policy$ = {...aggregate$, stretch$, preferred_css_pixels$: explicit$ ?? aggregate$.preferred_css_pixels$,
        minimum_css_pixels$: explicit$ ?? aggregate$.minimum_css_pixels$, maximum_css_pixels$: explicit$ ?? aggregate$.maximum_css_pixels$}
    if (!settings$.hierarchy$) return policy$
    const treeFloor$ = Math.round(51 * settings$.form_scale_percent$ / 100)
    const hierarchyGutter$ = Math.ceil(settings$.font_size_css_pixels$)
    const preferred$ = Math.max(treeFloor$, policy$.preferred_css_pixels$ + hierarchyGutter$)
    return {...policy$, preferred_css_pixels$: preferred$,
        minimum_css_pixels$: policy$.stretch$ ? Math.max(treeFloor$, policy$.minimum_css_pixels$ + hierarchyGutter$) : preferred$,
        maximum_css_pixels$: policy$.maximum_css_pixels$ == null ? null :
            Math.max(preferred$, policy$.maximum_css_pixels$ + hierarchyGutter$)}
}

function explicitHorizontalAlignment$(alignment$: ui_enum_item_horizontal_location | null | undefined) {
    if (alignment$ === ui_enum_item_horizontal_location.left$) return "left" as const
    if (alignment$ === ui_enum_item_horizontal_location.right$) return "right" as const
    if (alignment$ === ui_enum_item_horizontal_location.center$) return "center" as const
}

function fieldValueAlignment$(column$: TreeColumnFieldNode<any>, value$: unknown, windowAlignment$?: string) {
    if (column$.check_box$) return "center"
    return explicitHorizontalAlignment$(column$.item$.horizontal_align$)
        ?? (windowAlignment$ === "left" || windowAlignment$ === "right" || windowAlignment$ === "center" ? windowAlignment$ : undefined)
        ?? treeColumnValueType$(column$)?.horizontal_align_value_$(value$) ?? "left"
}

function compactCheckClass$(column$: TreeColumnFieldNode<any>) {
    return column$.check_box$ && column$.item$.horizontal_stretch$ !== true ? styles.compactCheck : ""
}

function TreeColumnHeader$<R extends object>({column$, item$, onSelectField$}: {
    column$: TreeColumnNode<R>
    item$: TreeRuntimeItem<R>
    onSelectField$?: (field$: sys_ui_f_field) => void
}) {
    let sortOperation$: Promise<void> | undefined;
    const headerAlignment$ = explicitHorizontalAlignment$(column$.item$.header_horizontal_align$)
        ?? (column$.type$ === "field" && column$.check_box$ ? "center" : undefined)
    const alignment$ = headerAlignment$ ? alignmentStyles[headerAlignment$] : ""
    if (column$.type$ === "field") {
        const headerClass$ = `${styles.tableColumnPart} ${alignment$} ${compactCheckClass$(column$)}`
        if (column$.item$.show_in_header$ === false) return <div className={headerClass$} style={columnPartStyle$(column$)}/>
        const sortable$ = item$.is_column_sortable_$?.(column$.item$) ?? !!item$.sort_by_column_$
        const sort$ = sortable$ ? item$.get_column_sort_state_$?.(column$.item$) : undefined
        const title$ = treeColumnTitle$(column$.item$)
        const hideTitle$ = treeColumnTitleHidden$(column$)
        const sortAction$ = sort$?.direction$ === "asc"
            ? {label$: `${title$}: ascending sort, priority ${sort$.priority$}. Click for descending; Ctrl+click keeps other levels.`,
                title$: "Sort descending (Ctrl+click keeps other levels)"}
            : sort$
                ? {label$: `${title$}: descending sort, priority ${sort$.priority$}. Click to disable sorting; Ctrl+click removes only this level.`,
                    title$: "Disable sorting (Ctrl+click removes only this level)"}
                : {label$: `Sort ascending by ${title$}; Ctrl+click adds a sorting level.`,
                    title$: "Sort ascending (Ctrl+click adds a level)"}
        return <div className={headerClass$} style={columnPartStyle$(column$)}
            onPointerDown={() => { if (!item$.window_controller_$) onSelectField$?.(column$.item$) }}>
            <span className={styles.tableColumnHeaderText} title={column$.item$.tooltip$ || undefined} data-has-sort-indicator={sort$ ? "" : undefined}>{hideTitle$ ? null : title$}</span>
            {sortable$ && item$.sort_by_column_$ && <button type="button" draggable={false}
                ref={element$=>{
                    if(!element$){column$.item$.sort_interaction_$=undefined;return;}
                    column$.item$.sort_interaction_$={element$,get rect$(){return element$.getBoundingClientRect()},get accessible$(){return uiElementAccessible$(element$)&&column$.item$.enabled$!==false&&!item$.form$.lifetime_signal_$.aborted&&!item$.form$.layout_states_$.blocked$},async activate_$(signal$){if(signal$.aborted||!this.accessible$)return false;element$.click();await sortOperation$;return !signal$.aborted&&element$.isConnected;}};
                }}
                className={styles.tableColumnSortButton}
                data-sort-direction={sort$?.direction$}
                aria-label={sortAction$.label$}
                title={hideTitle$ ? title$ + " · " + sortAction$.title$ : sortAction$.title$}
                onPointerDown={event$ => event$.stopPropagation()}
                onClick={event$ => {
                    stopEvent$(event$)
                    sortOperation$=item$.sort_by_column_$?.(column$.item$, event$.ctrlKey);
                    void sortOperation$?.catch(error$ => console.error("Dynamic View column sorting failed", error$))
                }}>
                {sort$ ? <><span aria-hidden="true">{sort$.direction$ === "asc" ? "↑" : "↓"}</span>
                    {sort$.levels$ > 1 && <span className={styles.tableColumnSortPriority}>{sort$.priority$}</span>}</> :
                    <span className={styles.tableColumnSortHint} aria-hidden="true">↕</span>}
            </button>}
        </div>
    }
    const layoutName$ = treeColumnLayoutName$(column$)
    const inCell$ = column$.mode$ !== ui_enum_columns_group.horizontal$ && column$.mode$ !== ui_enum_columns_group.vertical$
    return <div className={styles.tableColumnGroup} style={columnPartStyle$(column$)} data-column-layout={layoutName$} data-column-header="">
        {column$.item$.show_title$ !== false && <div className={`${styles.tableColumnGroupTitle} ${alignment$}`}>
            <span className={styles.tableColumnHeaderText} title={column$.item$.tooltip$ || undefined}>{treeColumnTitle$(column$.item$)}</span>
        </div>}
        {!inCell$ && <div className={styles.tableColumnChildren}>
            {column$.children$.map(child$ => <TreeColumnHeader$ key={child$.item$.name$} column$={child$} item$={item$} onSelectField$={onSelectField$}/>)}
        </div>}
    </div>
}

function FooterField$({field$}: {field$: TreeColumnFieldNode<any>}) {
    const column$ = field$.item$
    const rerender$ = useState(0)[1]
    const path$ = column$.bound_path_$?.(Object.keys({footer_data_path$: 1})[0])
    useLayoutEffect(() => {
        if (!path$) return
        const proxy$ = path$.reduce((value$, key$) => value$[key$], column$.form$.path_$ as any)
        const unsubscribe$ = column$.form$.use$(proxy$)(() => rerender$(version$ => version$ + 1))
        return () => { unsubscribe$() }
    }, [column$, path$])
    if (column$.show_in_footer$ === false) return null
    const value$ = path$ ? column$.footer_data_path$ : undefined
    const type$ = column$.attributes$?.footer_data_path$?.value_type$
    const text$ = column$.password_mode$ && typeof value$ === "string" && value$ ? "••••••••" : path$ ? tableCellText$(value$, type$ ?? (typeof value$ === "number" ? treeColumnValueType$(field$) : undefined)) : column$.footer_text$
    const align$ = explicitHorizontalAlignment$(column$.footer_horizontal_align$) ?? (typeof value$ === "number" ? "right" : "left")
    const rgb$ = (key$: "footer_text_color$" | "footer_back_color$") => {
        const color$ = column$[key$]
        if (column$.has_explicit_prop_$?.(key$) || color$?.r$ || color$?.g$ || color$?.b$)
            return `rgb(${color$.r$} ${color$.g$} ${color$.b$})`
    }
    const icon$ = column$.footer_picture$?.icon$
    const picture$ = Array.isArray(icon$) ? icon$[0] : icon$
    return <div data-negative={column$.mark_negatives$ && typeof value$ === "number" && value$ < 0 ? "1" : undefined} className={styles.tableColumnPart} style={{...formItemFontStyle$(column$.footer_font$), color: rgb$(Object.keys({footer_text_color$: 1})[0] as "footer_text_color$"),
        backgroundColor: rgb$(Object.keys({footer_back_color$: 1})[0] as "footer_back_color$"), textAlign: align$, justifyContent: align$ === "right" ? "flex-end" : align$ === "center" ? "center" : "flex-start"}}>
        {picture$ && (typeof picture$ === "string" && /^(?:https?:|data:image\/|blob:|\/)/.test(picture$)
            ? <img className={styles.tableRowPicture} alt="" src={picture$}/> : <Icon icon={picture$} aria-hidden="true"/>)}
        {text$}
    </div>
}

function FooterColumn$({column$}: {column$: TreeColumnNode<any>}) {
    return column$.type$ === "field" ? <FooterField$ field$={column$}/> :
        <div className={styles.tableColumnGroup} style={columnPartStyle$(column$)} data-column-layout={treeColumnLayoutName$(column$)}><div className={styles.tableColumnChildren}>
            {column$.children$.map(child$ => <FooterColumn$ key={child$.item$.name$} column$={child$}/>)}
        </div></div>
}

export class TreeTableState<R extends object = any> {
    interaction_registration_$?: ReturnType<typeof createTreeInteraction$<Row<R>>>
    readonly inline$ = new TableRowEdit$(this)
    readonly selection$ = new TableSelection$(this)
    rowTools$ = false
    private lastSelection$?: readonly FormRowKey$[]
    private lastEnabled$?: boolean | null
    private lastCurrentItem$?: sys_ui_f_field
    contextField$?: sys_ui_f_field
    setContextField$(field$: sys_ui_f_field | undefined) {
        const previous$ = this.item$?.window_controller_$ ? undefined : this.activeSortField$()?.item$
        this.contextField$ = field$
        if (this.item$ && !this.item$.window_controller_$ && this.activeSortField$()?.item$ !== previous$) {
            notifyAutoCommandSource$(this.item$)
        }
    }
    private rowValueType$(): Md_root | undefined {
        return this.item$?.attributes$?.data_path$?.value_type$ ??
            (this.data_path$?.firstRow as (Row<R> & {metadata_$?: Md_root}) | undefined)?.metadata_$
    }
    private isFieldSortable$(field$: TreeColumnFieldNode<R>): boolean {
        return isInMemoryColumnSortable$(field$, this.rowValueType$(), this.isLockedCheckBoxItem$(field$.item$))
    }
    activeSortField$(): TreeColumnFieldNode<R> | undefined {
        if (!this.item$ || this.item$.window_controller_$) return
        const fields$ = this.column_plan$.fields$
        if (!fields$.length) return
        if (this.contextField$) {
            const matched$ = fields$.find(field$ => field$.item$ === this.contextField$)
            if (matched$) return matched$
        }
        if (this.item$.current_item$) {
            const matched$ = fields$.find(field$ => field$.item$ === this.item$.current_item$)
            if (matched$) return matched$
        }
        return fields$.find(field$ => this.isFieldSortable$(field$)) ?? fields$[0]
    }
    hasSortableColumns$ = (): boolean => {
        if (!this.item$ || this.item$.window_controller_$ || !this.data_path$?.editable_$) return false
        if (this.column_plan$.automatic$) return true
        return this.column_plan$.fields$.some(field$ => this.isFieldSortable$(field$))
    }
    canSortCurrentColumn$ = (): boolean => {
        if (!this.hasSortableColumns$()) return false
        if (this.column_plan$.automatic$) return true
        const field$ = this.activeSortField$()
        return !!field$ && this.isFieldSortable$(field$)
    }
    sortColumnTitle$ = (): string | undefined => {
        if (!this.item$ || this.item$.window_controller_$ || this.column_plan$.automatic$) return
        const field$ = this.activeSortField$()
        return field$ ? treeColumnTitle$(field$.item$) : undefined
    }
    sortByCurrentColumn$ = async (direction$: "asc" | "desc", recursive$: boolean): Promise<boolean> => {
        const item$ = this.item$
        if (!item$ || item$.window_controller_$ || this.modalEdit$ || item$.enabled$ === false ||
            item$.change_row_order$ === false || item$.choice_mode$ || this.form$.parameters$.choice_mode$ ||
            this.form$.parameters$.check_mode$ || item$.attributes$?.data_path$?.frozen$ === true) return false
        if (this.form$.item_stored_data_$(item$) && (item$.rows_read_only_$ || this.form$.Form$.read_only$ || this.form$.parameters$.read_only$)) return false
        if (this.inline$.session$ && !await this.inline$.finish$(false)) return false
        if (!this.canSortCurrentColumn$()) return false
        const field$ = this.column_plan$.automatic$ ? undefined : this.activeSortField$()
        if (!this.column_plan$.automatic$ && (!field$ || !this.isFieldSortable$(field$))) return false
        const comparator$ = createInMemoryRowComparator$(this.form$, field$, this.rowValueType$(), direction$)
        const targetRows$ = recursive$ ? this.data_path$ : (this.currentRow$?.parentRow?.children ?? this.data_path$)
        const changed$ = targetRows$.sort(comparator$, recursive$)
        if (!changed$) return false
        this.renderedRows$.clear()
        this.propsUpdated$ = true
        if (this.currentRow$) this.currentMakeVisible$ = 1
        this.form$.notify_interactive_change_$(item$)
        item$.on_change$?.({item$})
        this.rerenderTable$()
        this.rerenderBody$()
        invalidateUI()
        return true
    }
    sort_ascending_$ = () => this.sortByCurrentColumn$("asc", false)
    sort_descending_$ = () => this.sortByCurrentColumn$("desc", false)
    sort_recursive_ascending_$ = () => this.sortByCurrentColumn$("asc", true)
    sort_recursive_descending_$ = () => this.sortByCurrentColumn$("desc", true)
    showMenu$!: (menu$: TableMenu$) => void
    filterColumn$(row$: Row<R>, preferred$?: sys_ui_f_field) {
        const filters$ = this.item$.quick_filter_commands_$
        if (!filters$) return
        const eligible$ = (field$: sys_ui_f_field) => !!filters$.call(this.item$, row$, field$).length
        return preferred$ && eligible$(preferred$) ? preferred$ : this.column_plan$.fields$.find(column$ => eligible$(column$.item$))?.item$
    }
    get rowToolsWidth$() { return this.rowTools$ ? 32 : 0 }
    permittedOptions$(options$: readonly TableCommandOption$[]) {
        return options$.flatMap(option$ => {
            const {command$, disabled$} = option$
            if (command$.required_capability$ && showStandardCommand$(this.form$, command$.required_capability$) &&
                (!command$.action$ || !allowsAction$(this.form$, command$.required_capability$))) return [{...option$, disabled$: true}]
            return !disabled$ && !!command$.action$ &&
            (!command$.required_capability$ || allowsAction$(this.form$, command$.required_capability$)) &&
            !(command$.modifies_stored_data$ && (this.form$.Form$.read_only$ || this.form$.parameters$.read_only$ ||
                this.item$.rows_read_only_$ || this.form$.capability_read_only_$())) ? [option$] : []
        })
    }
    rowOptions$(row$: Row<R>) {
        const standard$ = this.item$.get_row_commands_$(row$)
        const authored$ = this.item$.authored_table_commands_$(standard$).filter(o$ => o$.command$.current_row_use$ === ui_enum_current_row_use.use$)
        const used$ = new Set(authored$.map(o$ => o$.command$))
        const keys$ = new Set(authored$.map(o$ => o$.key$))
        return this.permittedOptions$([...authored$, ...standard$.filter(o$ => !used$.has(o$.command$) && !keys$.has(o$.key$))])
    }
    dispatchShortcut$ = (event$: KeyboardEvent, current$: () => boolean, bound$: ReadonlySet<string>) => {
        const row$ = this.currentRow$
        const choice$ = this.item$.choice_mode$ || this.form$.parameters$.choice_mode$
        if (this.inline$.session$ && matchesShortcut$(event$, {key$: "Escape"})) {
            void runUiIntent$(this.form$, current$, () => this.inline$.finish$(true), undefined, this.tableRef$.current ?? undefined)
            return true
        }
        if (choice$) return false
        if (this.item$.selected_rows$.length) {
            const bulk$ = this.bulkOptions$().find(o$ => matchesShortcut$(event$, o$.shortcut$ ?? o$.command$.shortcut$))
            if (bulk$) { void this.invokeBulk$(bulk$.key$, current$); return true }
        }
        if (row$) {
            const option$ = this.rowOptions$(row$).find(o$ => !bound$.has(o$.key$) && matchesShortcut$(event$, o$.shortcut$ ?? o$.command$.shortcut$))
            if (option$) {
                void this.invokeRow$(row$, option$.key$, undefined, () => current$() && this.currentRow$ === row$)
                return true
            }
        }
        const options$ = () => Object.entries(this.item$.get_auto_commands_$() ?? {}).filter(([key$, command$]) =>
            !bound$.has(key$) && this.item$.allows_standard_row_command_$(command$) && command$.current_row_use$ !== ui_enum_current_row_use.use$ && matchesShortcut$(event$, command$.shortcut$))
        const hit$ = options$()[0]
        if (!hit$) return false
        const [key$] = hit$
        void runUiIntent$(this.form$, current$, async () => {
            const command$ = options$().find(entry$ => entry$[0] === key$)?.[1]
            if (!command$ || !this.permittedOptions$([{key$, command$}]).some(o$ => !o$.disabled$) ||
                command$ === this.item$.metadata_$.commands_$?.add_row$ &&
                (this.item$.change_row_set$ === false || this.item$.rows_read_only_$)) return false
            await this.form$.execute_command_$(command$, {item$: this.item$, command_source$: this.item$, current_source$: row$})
            return true
        })
        return true
    }
    quickActions$(options$: readonly TableCommandOption$[]) {
        return options$.filter(o$ => !o$.command$.only_in_all_actions$).slice(0, 4)
    }
    openRowMenu$(row$: Row<R>, field$: sys_ui_f_field | undefined, anchor$: HTMLElement, point$?: {x: number; y: number}, fullMenu$ = !!point$) {
        if (!this.item$.row_actions_enabled_$ || this.item$.enabled$ === false) return false
        const column$ = fullMenu$ ? field$ : this.filterColumn$(row$, field$)
        const options$ = this.item$.choice_mode$ || this.form$.parameters$.choice_mode$ ? [] : this.rowOptions$(row$)
        const filters$ = column$ ? this.item$.quick_filter_commands_$?.(row$, column$) ?? [] : []
        const touch$ = anchor$.ownerDocument.defaultView?.matchMedia("(max-width: 760px), (hover: none), (pointer: coarse)").matches
        const quick$ = !fullMenu$ && !touch$ && this.rowTools$ ? this.quickActions$(options$) : []
        const rest$ = options$.filter(o$ => !quick$.includes(o$))
        const entries$ = [...filters$, ...(rest$.length || filters$.length ? rest$ : options$)]
        if (!entries$.length) return false
        closeAllPortals$()
        this.showMenu$({anchor$, point$, options$: entries$, returnFocus$: fullMenu$ ? this.tableRef$.current : anchor$,
            invoke$: key$ => this.invokeRow$(row$, key$, column$)})
        return true
    }
    invokeRow$(row$: Row<R>, key$: string, column$?: sys_ui_f_field, occurrence$: () => boolean = () => true) {
        const current$ = () => occurrence$() && this.item$.enabled$ !== false && this.data_path$.getById(row$.id) === row$ && this.inSearchResult$(row$)
        return runUiIntent$(this.form$, current$, async () => {
            if (this.inline$.session$ && !await this.inline$.finish$(false, true)) return false
            if (!current$() || !this.activateRow$(row$)) return false
            const options$ = key$.startsWith("quick-") && column$ ? this.item$.quick_filter_commands_$?.(row$, column$) : this.rowOptions$(row$)
            const option$ = options$?.find(o$ => o$.key$ === key$)
            if (!option$ || option$.disabled$) return false
            await this.form$.execute_command_$(option$.command$, {item$: this.item$, command_source$: this.item$, current_source$: row$})
            return true
        })
    }
    bulkOptions$() { return this.permittedOptions$(this.item$.get_bulk_commands_$()) }
    invokeBulk$(key$: string, current$: () => boolean = () => true) {
        const selected$ = this.item$.selected_rows$
        return runUiIntent$(this.form$, () => current$() && this.selection$.enabled$ && this.item$.selected_rows$ === selected$, async () => {
            const option$ = this.bulkOptions$().find(o$ => o$.key$ === key$)
            if (!option$ || option$.disabled$) return false
            await this.form$.execute_command_$(option$.command$, {item$: this.item$, command_source$: this.item$, current_source$: selected$})
            return true
        })
    }
    interaction_live_$ = false
    initializeInteraction$() {
        this.interaction_live_$ = true
        this.interaction_registration_$ ??= createTreeInteraction$<Row<R>>({
            allowed_$: () => this.interaction_live_$ && this.item$.visible$ !== false && this.item$.enabled$ !== false &&
                !this.item$.form$.lifetime_signal_$.aborted && !this.item$.form$.layout_states_$.blocked$ &&
                !(this.item$.form$.layout_states_$.manager$ as {long_operation_active$?: boolean} | undefined)?.long_operation_active$,
            generation_$: () => this.item$.window_controller_$?.window_generation_$,
            contains_$: row$ => this.data_path$.getById(row$.id) === row$ && this.inSearchResult$(row$),
            enter_$: async current$ => {
                return runUiIntent$(this.item$.form$, current$, () => {
                    this.item$.form$.set_active_item_$(this.item$)
                    return true
                }, undefined, this.item$.elementRef$.current ?? undefined)
            },
            activate_$: (row$, current$) => {
                const s$ = this.inline$.session$
                if (s$ && s$.row$ !== row$) return this.inline$.finish$(false).then(ok$ => !!ok$ && this.onClick$(row$, current$))
                return this.onClick$(row$, current$)
            },
            edit_$: (row$, column$, current$) => {
                const field$ = this.column_plan$.fields$.find(field$ => field$.item$ === column$)
                if (!field$ || column$.enabled$ === false || column$.visible$ === false || column$.read_only$ === true ||
                    column$.read_only$ == null && field$.item$.attributes$?.data_path$?.frozen$ === true ||
                    this.form$.item_read_only_$(column$) || this.form$.item_read_only_$(this.item$)) return false
                return this.inline$.eligible$(row$, field$) ? this.inline$.select$(row$, field$, true) : this.onDoubleClick$(row$, current$)
            },
            expandable_$: row$ => this.hasExpandableChildren$(row$),
            expanded_$: row$ => this.isIdOpen$(row$),
            settle_$: signal$ => this.item$.window_controller_$?.window_settle_$(signal$) ?? Promise.resolve(!signal$.aborted),
            acquire_$: async (index$, signal$) => {
                const window$ = this.item$.window_controller_$
                const id$ = window$ && await window$.window_acquire_$(index$, signal$)
                return id$ === undefined ? undefined : this.data_path$.getById(id$)
            },
            reveal_$: async (row$, signal$) => {
                if (signal$.aborted || !this.containerRef$.current || !this.tableRef$.current || this.bodyHeight$ <= 0) return false
                const window$ = this.item$.window_controller_$
                let index$ = window$?.window_index_$(row$.id)
                if (window$) {
                    if (index$ === undefined || await window$.window_acquire_$(index$, signal$) !== row$.id) return false
                } else {
                    this.openAllParents$(row$)
                    index$ = this.rowsAfter$(row$, -1)
                }
                if (signal$.aborted || !this.interaction_live_$ || this.data_path$.getById(row$.id) !== row$ || index$ === undefined) return false
                this.currentMakeVisible$ = 0
                this.propsUpdated$ = 1
                const top$ = index$ * this.fixed_row_height$
                const physical$ = window$ ? this.windowGeometry$.physicalFor$(top$) : top$
                if (window$) this.windowGeometry$.applied$(top$, physical$)
                this.containerRef$.current!.scrollTop = physical$
                this.rerenderBody$()
                return nextUiLayout$(signal$)
            },
        })
        this.item$.interaction_$ = this.interaction_registration_$.controller$
    }
    disposeInteraction$() {
        this.interaction_live_$ = false
        this.interaction_registration_$?.dispose_$()
        if (this.item$.interaction_$ === this.interaction_registration_$?.controller$) delete this.item$.interaction_$
        delete this.interaction_registration_$
    }
    windowGeometry$ = new WindowScrollGeometry$()
    scrollBudget$?: number
    windowRowHeight$?: number
    wheelFrame$?: number
    containerRef$ = createRef<HTMLDivElement>()
    tableRef$ = createRef<HTMLTableElement>()
    bodyRef$ = createRef<HTMLTableSectionElement>()
    dataStartRowRef$ = createRef<HTMLTableRowElement>()
    dataEnsRowRef$ = createRef<HTMLTableRowElement>()

    private renderedAppearance$?: object
    renderedRows$ = new Map<number, React.ReactElement<{index$: number}>>()
    viewport$ = {first$: 0, last$: 0, total$: 0, atStart$: true, atEnd$: true}
    publishViewport$?: (value$: typeof this.viewport$) => void

    get headerRows$() { return this.item$.header$ !== false && (this.column_plan$.columns$.length || this.selection$.enabled$) ? 1 : 0 }
    get footerRows$() { return this.item$.footer$ ? 1 : 0 }
    get headerHeight$() {
        if (!this.headerRows$) return 0
        const rows$ = Math.max(this.item$.header_height$ || 0, ...this.column_plan$.columns$.map(column$ => column$.item$.title_height$ || 0), 0)
        return resolveFormHeight$(rows$, this.form$.Form$.scale$, "header") ?? this.fixed_row_height$
    }
    get footerHeight$() {
        return this.footerRows$ * (resolveFormHeight$(this.item$.footer_height$, this.form$.Form$.scale$, "header") ?? this.fixed_row_height$)
    }
    get hierarchical$() {
        const type$ = this.item$.metadata_$
        return this.item$.window_controller_$?.window_hierarchy_$ ?? isSubtype$(type$, sys_ui_f_tree_view)
    }

    updateViewport$(top$: number, size$: number, total$: number) {
        const first$ = total$ && size$ > 0 ? Math.min(total$, Math.floor(top$) + 1) : 0
        const last$ = size$ > 0 ? Math.min(total$, Math.ceil(top$ + size$ - .00001)) : 0
        const atStart$ = top$ < .05
        const atEnd$ = size$ <= 0 || total$ - top$ - size$ < .05
        const old$ = this.viewport$
        if (first$ === old$.first$ && last$ === old$.last$ && total$ === old$.total$ && atStart$ === old$.atStart$ && atEnd$ === old$.atEnd$) return
        this.viewport$ = {first$, last$, total$, atStart$, atEnd$}
        this.publishViewport$?.(this.viewport$)
    }

    page$(direction$: "first" | "up" | "down" | "last") {
        const element$ = this.containerRef$.current
        if (!element$) return
        const height$ = this.fixed_row_height$
        const size$ = this.bodyHeight$ / height$
        const window$ = this.item$.window_controller_$
        const current$ = (window$ ? this.windowGeometry$.read$(element$.scrollTop) : element$.scrollTop) / height$
        const max$ = Math.max(0, this.viewport$.total$ - size$)
        const step$ = Math.max(1, Math.floor(size$))
        const target$ = direction$ === "first" ? 0 : direction$ === "last" ? max$
            : Math.min(max$, Math.max(0, current$ + (direction$ === "up" ? -step$ : step$)))
        element$.scrollTop = window$ ? this.windowGeometry$.physicalFor$(target$ * height$) : target$ * height$
        if (window$) {
            this.windowGeometry$.applied$(target$ * height$, element$.scrollTop)
            window$.window_viewport_$(target$, size$, true)
        }
        this.rerenderBody$()
    }

    rowElement$(row$: Row<R>, index$: number) {
        const cached$ = this.renderedRows$.get(row$.id)
        if (cached$?.props.index$ === index$) return cached$
        const jsx$ = <TreeTableRow tableState$={this} key={row$.id} row$={row$} index$={index$}/>
        this.renderedRows$.set(row$.id, jsx$)
        return jsx$
    }
    item$!: TreeRuntimeItem<R>
    form$!: any
    openClosedTreeSet$ = new Set<any>()
    searchRows$?: TreeSearchRows$<R>
    searchRefreshRequest$?: unknown
    data_path$!: Tree<R>
    column_plan$: TreeColumnPlan<R> = {columns$: [], fields$: [], automatic$: true, fixing$: [], leftEdge$: -1, rightEdge$: -1}
    column_width_policy_key$ = ""
    column_width_policies$: readonly TableColumnWidthPolicy$[] = []
    column_layout_key$ = ""
    column_layout$: TableColumnLayoutResult$ = layoutTableColumnRegions$([], 0)
    column_resize_offsets$ = new Map<string, number>()
    browser_settings_address$?: BrowserListSettingsAddress$
    browser_settings_generation$ = 0
    browser_settings_payload$: BrowserListSettingsPayload$ = {version$: 1}
    browser_settings_initialized$ = false
    browser_settings_reset_command_$ = sys_ui_form_command.adjust_value$({
        title$: "Reset settings",
        only_in_all_actions$: true,
    })
    browser_column_defaults$ = new Map<object, {readonly order$: number; visible$: boolean | null; applied$: boolean | null; override$?: boolean}>()
    browser_default_query_settings$?: {appearance$?: BrowserListQueryOverride$; filter$?: BrowserListQueryOverride$; order$?: BrowserListQueryOverride$; group$?: BrowserListGroupingState$}
    column_drag_item$?: (sys_ui_f_field | sys_ui_f_group_columns) & RuntimeItem<any>
    column_resize_gesture$?: {
        readonly pointer_id$: number
        readonly left_index$: number
        readonly start_client_x$: number
        readonly start_layout$: TableColumnLayoutResult$
        readonly start_offsets$: ReadonlyMap<string, number>
        readonly target$: HTMLSpanElement
        last_layout$: TableColumnLayoutResult$
        last_delta_css_pixels$: number
        last_ctrl$: boolean
    }
    container_client_width$ = 0
    fixed_row_height$ = 5
    initial_tree_view_level$: 0 | -1 | 1 = -1
    currentRow$?: Row<R>
    firstRow$?: Row<R>
    lastRow$?: Row<R>
    rowsBefore$ = 0
    totalRows$ = 0
    treeRowsVersion$?: number
    treeVersion$?: number
    currentMakeVisible$: any
    firstRenderedCurrentRow$?: Row<R>
    firstRenderedCurrentRowSet$ = false
    propsUpdated$: any
    tr_props$?: TreeProps<R>["tr_props$"]
    on_user_click$?: TreeProps<R>["on_user_click$"]

    columnIdentityMap$() {
        const columns$ = treeColumnDeclaredItems$(this.item$)
        const candidates$ = columns$.map(column$ => treeColumnFallbackIdentity$(column$))
        const counts$ = new Map<string, number>()
        for (const identity$ of candidates$) if (identity$) counts$.set(identity$, (counts$.get(identity$) ?? 0) + 1)
        return new Map(columns$.flatMap((column$, index$) => {
            const identity$ = candidates$[index$]
            return identity$ && counts$.get(identity$) === 1 ? [[column$, identity$] as const] : []
        }))
    }

    initializeBrowserSettings$() {
        const address$ = browserListSettingsAddress$(this.form$, this.item$)
        const addressKey$ = address$ && JSON.stringify(address$)
        const previousKey$ = this.browser_settings_address$ && JSON.stringify(this.browser_settings_address$)
        if (this.browser_settings_initialized$ && addressKey$ === previousKey$) return
        this.browser_settings_initialized$ = true
        this.browser_settings_address$ = address$
        this.browser_settings_generation$ = 0
        this.browser_settings_payload$ = {version$: 1}
        this.browser_column_defaults$.clear()
        treeColumnDeclaredItems$(this.item$).forEach((column$, index$) => {
            const visible$ = column$.visible$ ?? null
            this.browser_column_defaults$.set(column$, {order$: index$, visible$, applied$: visible$})
        })
        this.browser_default_query_settings$ = this.item$.browser_query_settings_$?.()
        this.item$.get_list_settings_auto_commands_$ = (): Record<string, sys_ui_form_command> =>
            address$ || this.browser_settings_reset_command_$.action$ ? {reset_settings$: this.browser_settings_reset_command_$} : {}
        this.item$.get_list_settings_auto_command_groups_$ = () => this.browserSettingsCommandGroups$()
        this.item$.save_browser_settings_$ = () => this.persistBrowserSettings$()
        this.item$.reload_reset_browser_settings_$ = address$ ? async () => {
            this.browser_settings_generation$ = readBrowserListSettings$(address$).snapshot$.generation$
            await this.applyBrowserDefaults$()
        } : undefined
        this.item$.reconcile_browser_columns_$ = () => this.reconcileBrowserColumns$()
        if (address$) {
            const read$ = readBrowserListSettings$(address$)
            this.browser_settings_generation$ = read$.snapshot$.generation$
            this.browser_settings_payload$ = read$.snapshot$.payload$ ?? {version$: 1}
            this.applyBrowserSettingsPayload$(this.browser_settings_payload$)
            if (read$.repaired$) console.warn(`Browser settings for ${this.item$.title$ || this.item$.name$} contained an unsupported payload and were repaired`)
            if (read$.error$) console.error("Browser settings are unavailable", read$.error$)
        }
        this.syncBrowserSettingsResetCommand$()
    }

    applyBrowserSettingsPayload$(payload$: BrowserListSettingsPayload$) {
        this.applyBrowserColumnSettingsPayload$(payload$)
        const query$ = {
            ...(this.browser_default_query_settings$ ?? {}),
            ...(payload$.appearance$ ? {appearance$: payload$.appearance$} : {}),
            ...(payload$.filter$ ? {filter$: payload$.filter$} : {}),
            ...(payload$.order$ ? {order$: payload$.order$} : {}),
            ...(payload$.group$ ? {group$: payload$.group$} : {}),
        }
        if (this.item$.apply_browser_query_settings_$?.(query$) === false) {
            console.warn(`Browser query settings for ${this.item$.title$ || this.item$.name$} were not applicable to current capabilities`)
        }
    }

    private syncProgrammaticColumnVisibility$() {
        for (const column$ of treeColumnDeclaredItems$(this.item$)) {
            const state$ = this.browser_column_defaults$.get(column$)
            const current$ = column$.visible$ ?? null
            if (!state$ || current$ === state$.applied$) continue
            state$.visible$ = state$.applied$ = current$
            state$.override$ = undefined
        }
    }

    reconcileBrowserColumns$() {
        this.syncProgrammaticColumnVisibility$()
        const columns$ = treeColumnDeclaredItems$(this.item$)
        const current$ = new Set<object>(columns$)
        let order$ = 0
        for (const [column$, state$] of this.browser_column_defaults$) {
            if (current$.has(column$)) order$ = Math.max(order$, state$.order$ + 1)
            else this.browser_column_defaults$.delete(column$)
        }
        for (const column$ of columns$) {
            if (!this.browser_column_defaults$.has(column$)) {
                const visible$ = column$.visible$ ?? null
                this.browser_column_defaults$.set(column$, {order$: order$++, visible$, applied$: visible$})
            }
        }
        this.applyBrowserColumnSettingsPayload$(this.browser_settings_payload$)
        this.notifyBrowserSettingsUi$()
    }

    private applyBrowserColumnSettingsPayload$(payload$: BrowserListSettingsPayload$) {
        const identityByColumn$ = this.columnIdentityMap$()
        const columnByIdentity$ = new Map([...identityByColumn$].map(([column$, identity$]) => [identity$, column$] as const))
        const hidden$ = new Set(payload$.hidden_columns$ ?? [])
        const shown$ = new Set(payload$.shown_columns$ ?? [])
        for (const [column$, identity$] of identityByColumn$) {
            const state$ = this.browser_column_defaults$.get(column$)
            const override$ = shown$.has(identity$) ? true : hidden$.has(identity$) ? false : undefined
            const effective$ = override$ ?? state$?.visible$ ?? null
            if (state$) { state$.override$ = override$; state$.applied$ = effective$ }
            column$.visible$ = effective$
        }
        if (payload$.column_order$) {
            const order$ = payload$.column_order$.flatMap(identity$ => columnByIdentity$.has(identity$) ? [columnByIdentity$.get(identity$)!] : [])
            for (const column$ of treeColumnDeclaredItems$(this.item$)) if (!order$.includes(column$)) order$.push(column$)
            order$.forEach((column$, index$) => column$.item_order_$ = index$)
        } else for (const [column$, defaults$] of this.browser_column_defaults$) {
            const item$ = column$ as (sys_ui_f_field | sys_ui_f_group_columns) & RuntimeItem<any>
            item$.item_order_$ = defaults$.order$
        }
        this.column_resize_offsets$ = new Map(Object.entries(payload$.column_geometry$ ?? {}))
    }

    currentBrowserSettingsPayload$(): BrowserListSettingsPayload$ {
        this.syncProgrammaticColumnVisibility$()
        const identityByColumn$ = this.columnIdentityMap$()
        const order$ = treeColumnDeclaredItems$(this.item$).flatMap(column$ => {
            const identity$ = identityByColumn$.get(column$)
            return identity$ ? [identity$] : []
        })
        const defaultOrder$ = [...identityByColumn$]
            .sort(([left$], [right$]) => (this.browser_column_defaults$.get(left$)?.order$ ?? 0) -
                (this.browser_column_defaults$.get(right$)?.order$ ?? 0))
            .map(([, identity$]) => identity$)
        const hidden$ = [...identityByColumn$].flatMap(([column$, identity$]) => {
            const s$ = this.browser_column_defaults$.get(column$)
            return s$?.override$ === false && s$.visible$ !== false ? [identity$] : []
        })
        const shown$ = [...identityByColumn$].flatMap(([column$, identity$]) => {
            const s$ = this.browser_column_defaults$.get(column$)
            return s$?.override$ === true && s$.visible$ === false ? [identity$] : []
        })
        if (this.item$.preserve_unavailable_browser_columns_$) {
            const known$ = new Set(identityByColumn$.values())
            const previous$ = this.browser_settings_payload$
            hidden$.push(...previous$.hidden_columns$?.filter(identity$ => !known$.has(identity$)) ?? [])
            shown$.push(...previous$.shown_columns$?.filter(identity$ => !known$.has(identity$)) ?? [])
            const priorOrder$ = previous$.column_order$ ?? []
            priorOrder$.forEach((identity$, index$) => {
                if (known$.has(identity$)) return
                const anchor$ = priorOrder$.slice(index$ + 1).find(next$ => known$.has(next$))
                order$.splice(anchor$ ? order$.indexOf(anchor$) : order$.length, 0, identity$)
            })
        }
        const geometry$: Record<string, number> = {}
        for (const [identity$, offset$] of this.column_resize_offsets$) if (Number.isFinite(offset$) && Math.abs(offset$) >= .001) geometry$[identity$] = offset$
        const query$ = this.item$.browser_query_settings_$?.() ?? {}
        const defaultQuery$ = this.browser_default_query_settings$ ?? {}
        const changed$ = (value$: BrowserListQueryOverride$ | undefined, defaultValue$: BrowserListQueryOverride$ | undefined) =>
            JSON.stringify(value$) !== JSON.stringify(defaultValue$)
        const groupingChanged$ = JSON.stringify(query$.group$) !== JSON.stringify(defaultQuery$.group$)
        return {
            version$: 1,
            ...(Object.keys(geometry$).length ? {column_geometry$: geometry$} : {}),
            ...(JSON.stringify(order$) !== JSON.stringify(defaultOrder$) ? {column_order$: order$} : {}),
            ...(hidden$.length ? {hidden_columns$: hidden$} : {}),
            ...(shown$.length ? {shown_columns$: shown$} : {}),
            ...(changed$(query$.appearance$, defaultQuery$.appearance$) && query$.appearance$ ? {appearance$: query$.appearance$} : {}),
            ...(changed$(query$.filter$, defaultQuery$.filter$) && query$.filter$ ? {filter$: query$.filter$} : {}),
            ...(changed$(query$.order$, defaultQuery$.order$) && query$.order$ ? {order$: query$.order$} : {}),
            ...(groupingChanged$ && query$.group$ ? {group$: query$.group$} : {}),
        }
    }

    persistBrowserSettings$() {
        const address$ = this.browser_settings_address$
        const payload$ = this.currentBrowserSettingsPayload$()
        const changed$ = JSON.stringify(payload$) !== JSON.stringify(this.browser_settings_payload$)
        if (!changed$) return
        if (!address$) {
            this.browser_settings_payload$ = payload$
            this.notifyBrowserSettingsUi$()
            return
        }
        let write$ = writeBrowserListSettings$(address$, this.browser_settings_generation$, payload$)
        if (write$.conflict$) {
            const current$ = readBrowserListSettings$(address$)
            this.browser_settings_generation$ = current$.snapshot$.generation$
            this.browser_settings_payload$ = current$.snapshot$.payload$ ?? {version$: 1}
            this.applyBrowserSettingsPayload$(this.browser_settings_payload$)
            this.column_width_policy_key$ = ""
            this.column_layout_key$ = ""
            this.rerenderTable$()
            console.warn(`Browser settings for ${this.item$.title$ || this.item$.name$} changed in another tab; the stale snapshot was not restored`)
            this.notifyBrowserSettingsUi$()
            return
        }
        if (write$.saved$) {
            this.browser_settings_generation$ = write$.generation$
            this.browser_settings_payload$ = payload$
        } else if (write$.error$) console.error("Browser settings could not be saved", write$.error$)
        this.notifyBrowserSettingsUi$()
    }

    notifyBrowserSettingsUi$() {
        this.syncBrowserSettingsResetCommand$()
        this.item$.update_$()
        notifyAutoCommandSource$(this.item$)
        invalidateUI()
    }

    syncBrowserSettingsResetCommand$() {
        const enabled$ = browserListSettingsHaveOverrides$(this.browser_settings_payload$)
        if (!!this.browser_settings_reset_command_$.action$ === enabled$) return
        this.browser_settings_reset_command_$.action$ = enabled$ ? () => this.resetBrowserSettings$() : undefined
    }

    async resetBrowserSettings$() {
        const address$ = this.browser_settings_address$
        if (address$) {
            let reset$ = resetBrowserListSettings$(address$, this.browser_settings_generation$)
            if (reset$.conflict$) {
                const current$ = readBrowserListSettings$(address$)
                this.browser_settings_generation$ = current$.snapshot$.generation$
                reset$ = resetBrowserListSettings$(address$, this.browser_settings_generation$)
            }
            if (!reset$.saved$) {
                if (reset$.error$) console.error("Browser settings could not be reset", reset$.error$)
                return
            }
            this.browser_settings_generation$ = reset$.generation$
        }
        await this.applyBrowserDefaults$()
    }

    private async applyBrowserDefaults$() {
        this.syncProgrammaticColumnVisibility$()
        for (const [column$, state$] of this.browser_column_defaults$) {
            const item$ = column$ as (sys_ui_f_field | sys_ui_f_group_columns) & RuntimeItem<any>
            item$.item_order_$ = state$.order$
            item$.visible$ = state$.applied$ = state$.visible$
            state$.override$ = undefined
        }
        this.column_resize_offsets$.clear()
        this.browser_settings_payload$ = {version$: 1}
        this.notifyBrowserSettingsUi$()
        this.item$.reset_browser_order_settings_$?.()
        this.item$.apply_browser_query_settings_$?.(this.browser_default_query_settings$ ?? {})
        this.column_width_policy_key$ = ""
        this.column_layout_key$ = ""
        this.rerenderTable$()
        await this.item$.refresh_$?.()
    }

    browserSettingsCommandGroups$() {
        this.syncProgrammaticColumnVisibility$()
        const identityByColumn$ = this.columnIdentityMap$()
        const columns$ = treeColumnDeclaredItems$(this.item$).filter(column$ => identityByColumn$.has(column$))
        if (!columns$.length) return []
        const visibleCount$ = columns$.filter(column$ => column$.visible$ !== false).length
        const visibility$ = columns$.map(column$ => {
            const identity$ = identityByColumn$.get(column$)!
            return {
                key$: `visibility:${identity$}`,
                checked$: column$.visible$ !== false,
                disabled$: column$.visible$ !== false && visibleCount$ <= 1,
                command$: sys_ui_form_command.adjust_value$({title$: treeColumnTitle$(column$), action$: async () => {
                    this.syncProgrammaticColumnVisibility$()
                    if (column$.visible$ !== false && columns$.filter(candidate$ => candidate$.visible$ !== false).length <= 1) return
                    const nextVisible$ = column$.visible$ === false
                    const state$ = this.browser_column_defaults$.get(column$)
                    const defaultVisible$ = state$?.visible$ ?? null
                    const override$ = (nextVisible$ === false) === (defaultVisible$ === false) ? undefined : nextVisible$
                    const appliedVisible$ = override$ ?? defaultVisible$
                    if (state$) { state$.override$ = override$; state$.applied$ = appliedVisible$ }
                    column$.visible$ = appliedVisible$
                    this.persistBrowserSettings$()
                    this.column_width_policy_key$ = ""
                    this.rerenderTable$()
                    await this.item$.refresh_$?.()
                }}),
            }
        })
        const orderColumns$ = columns$.filter(column$ => !this.isLockedCheckBoxItem$(column$))
        const order$ = orderColumns$.flatMap((column$, index$) => {
            const identity$ = identityByColumn$.get(column$)!
            const move$ = (delta$: number) => {
                const current$ = treeColumnDeclaredItems$(this.item$).filter(candidate$ => !this.isLockedCheckBoxItem$(candidate$))
                const from$ = current$.indexOf(column$), to$ = from$ + delta$
                if (from$ < 0 || to$ < 0 || to$ >= current$.length) return
                this.moveColumnRelative$(column$, current$[to$], delta$ > 0)
            }
            return [{key$: `left:${identity$}`, disabled$: index$ === 0,
                command$: sys_ui_form_command.adjust_value$({title$: `Move ${treeColumnTitle$(column$)} left`, action$: () => move$(-1)})},
            {key$: `right:${identity$}`, disabled$: index$ === orderColumns$.length - 1,
                command$: sys_ui_form_command.adjust_value$({title$: `Move ${treeColumnTitle$(column$)} right`, action$: () => move$(1)})}]
        })
        return [{key$: "browser-column-visibility", title$: "Columns", options$: visibility$},
            {key$: "browser-column-order", title$: "Column order", options$: order$}]
    }

    moveColumnRelative$(
        source$: (sys_ui_f_field | sys_ui_f_group_columns) & RuntimeItem<any>,
        target$: (sys_ui_f_field | sys_ui_f_group_columns) & RuntimeItem<any>,
        after$: boolean,
    ) {
        if (source$ === target$) return false
        const current$ = treeColumnDeclaredItems$(this.item$)
        const from$ = current$.indexOf(source$)
        if (from$ < 0 || !current$.includes(target$)) return false
        current$.splice(from$, 1)
        const targetIndex$ = current$.indexOf(target$)
        current$.splice(targetIndex$ + (after$ ? 1 : 0), 0, source$)
        current$.forEach((candidate$, orderIndex$) => candidate$.item_order_$ = orderIndex$)
        this.persistBrowserSettings$()
        this.column_width_policy_key$ = ""
        this.rerenderTable$()
        return true
    }

    declaredColumnForNode$(column$: TreeColumnNode<R>) {
        const identity$ = treeColumnFallbackIdentity$(column$.item$)
        if (!identity$) return
        const matches$ = [...this.columnIdentityMap$()].filter(([, candidate$]) => candidate$ === identity$)
        return matches$.length === 1 ? matches$[0][0] : undefined
    }

    private isLockedCheckBoxItem$(item$: (sys_ui_f_field | sys_ui_f_group_columns) & RuntimeItem<any>) {
        return this.selection$.reusedCheck$?.item$ === item$ ||
            isSubtype$(item$.metadata_$, sys_ui_f_field_check_box) && (item$ as unknown as sys_ui_f_field_check_box).show_in_header$ === false
    }

    private resizableColumn$(column$: TreeColumnNode<R>) {
        return this.column_plan$.columns$.length > 1 && !(column$.type$ === "field" && column$.check_box$)
    }

    private reorderableColumn$(column$: TreeColumnNode<R>) {
        if (column$.type$ === "field" && this.isLockedCheckBoxItem$(column$.item$)) return false
        return this.column_plan$.columns$.filter(candidate$ =>
            !(candidate$.type$ === "field" && this.isLockedCheckBoxItem$(candidate$.item$))).length > 1
    }

    startColumnDrag$(column$: TreeColumnNode<R>, event$: React.DragEvent<HTMLTableCellElement>) {
        const item$ = this.declaredColumnForNode$(column$)
        const identity$ = item$ && this.columnIdentityMap$().get(item$)
        if (!this.reorderableColumn$(column$) || !item$ || !identity$) {
            event$.preventDefault()
            return
        }
        this.column_drag_item$ = item$
        event$.dataTransfer.effectAllowed = "move"
        event$.dataTransfer.setData("text/plain", identity$)
    }

    allowColumnDrop$(column$: TreeColumnNode<R>, event$: React.DragEvent<HTMLTableCellElement>) {
        const target$ = this.declaredColumnForNode$(column$)
        if (!this.reorderableColumn$(column$) || !target$ || !this.column_drag_item$ || this.column_drag_item$ === target$) return
        event$.preventDefault()
        event$.dataTransfer.dropEffect = "move"
    }

    dropColumn$(column$: TreeColumnNode<R>, event$: React.DragEvent<HTMLTableCellElement>) {
        const source$ = this.column_drag_item$
        this.column_drag_item$ = undefined
        const target$ = this.declaredColumnForNode$(column$)
        if (!this.reorderableColumn$(column$) || !source$ || !target$ || source$ === target$) return
        event$.preventDefault()
        const bounds$ = event$.currentTarget.getBoundingClientRect()
        this.moveColumnRelative$(source$, target$, event$.clientX >= bounds$.left + bounds$.width / 2)
    }

    async choiceProcessing$(row$: Row<R>) {
        const event$ = {item$: this.item$, selected_value$: row$, standard_processing$: true}
        await this.item$.on_choice_processing$?.(event$)
        if (!event$.standard_processing$) return
        const selectedRow$ = this.data_path$.getById(event$.selected_value$)
        if (selectedRow$) this.activateRow$(selectedRow$)
    }

    rowObjectJson$(row$: Row<R> & md_object) {
        const json$ = row$.toJSON() as Record<string, unknown>
        delete json$._r
        return json$
    }

    rowEditorAvailable$ = () => !this.item$.rows_read_only_$ && !this.form$.parameters$.check_mode$ && (this.column_plan$.automatic$ ||
        this.column_plan$.fields$.some(column$ => !(column$.check_box$ && column$.item$.edit_mode$ === ui_enum_column_edit_mode.directly$) && !column$.item$.read_only$))

    private modalEdit$?: {finish_$?: (cancel$: boolean) => Promise<boolean>}
    async openRowEditor$(row$: Row<R>, newRow$: boolean, clone$ = false) {
        const item$ = this.item$
        if (this.modalEdit$ || !newRow$ && !this.rowEditorAvailable$()) return
        if (!newRow$ && this.inline$.configured$()) {
            const event$ = {item$, cancel$: false}
            item$.on_before_row_change$?.(event$)
            if (event$.cancel$) return
        }
        const previousRow$ = this.currentRow$
        const object$ = row$ as Row<R> & md_object
        const resolutionRoot$ = (object$[STORE_PATH] as {type_resolution_root$?: Md_root}).type_resolution_root$
        let editorModified$ = false
        const objectPropertiesForm$ = (object$.metadata_$?.prototype instanceof md_memory_object
            ? (object$.metadata_$ as Md_memory_object).main_object_form$
            : undefined) ?? this.form$.layout_states_$?.manager$?.form_class_$?.standard_forms_$?.sys_ui_memory_object_properties
        if (!objectPropertiesForm$) throw new Error("Memory object properties form is unavailable")
        const session$: NonNullable<TreeTableState<R>["modalEdit$"]> = {}
        this.modalEdit$ = session$
        const acceptsEnd$ = (cancel_edit$: boolean) => {
            const event$ = {item$, new_row$: newRow$, cancel_edit$, cancel$: false}
            item$.on_before_edit_end$?.(event$)
            return !event$.cancel$
        }
        try {
            if (newRow$) {
                this.activateRow$(row$)
                item$.on_activate_row$?.({item$})
                this.form$.notify_interactive_change_$(item$)
                item$.on_change$?.({item$})
            }
            item$.on_start_edit$?.({item$, new_row$: newRow$, clone$})
            if (!this.data_path$.contains_current_row$(row$)) return
            const copy$ = (object$.metadata_$.adjust_value$ as (json$: unknown, root$?: Md_root) => R & md_object)(this.rowObjectJson$(object$), resolutionRoot$)
            const result$: unknown = await objectPropertiesForm$.open_$({
                main$: copy$,
                embedded_object_$: true,
                owner$: this.form$,
                auto_fill_check$: true,
                initialize_editor_$: (editor$: Parameters<NonNullable<Sys_ui_memory_object_properties_parameters["initialize_editor_$"]>>[0]) => {
                    session$.finish_$ = cancel$ => cancel$ ? editor$.request_close_$(undefined, {discard_changes$: true}) : editor$.accept_$(copy$)
                    item$.on_row_editor_open$?.({row$: copy$, path_$: editor$.path_$ as R & md_object, use$: editor$.use$})
                },
                before_discard_$: () => acceptsEnd$(true),
                field_input_properties$: new Map(this.column_plan$.fields$.flatMap(column$ => {
                    const path$ = proxyPath$(column$.path$)
                    const metadata$ = column$.item$.metadata_$
                    if (path$?.length !== 2 || !(path$[0] in {row$: 1}) ||
                        !isSubtype$(metadata$, sys_ui_f_field)) return []
                    const autoMark$ = isSubtype$(metadata$, sys_ui_f_field_input)
                        ? (column$.item$ as sys_ui_f_field_input & RuntimeItem<any>).auto_mark_incomplete$ : undefined
                    return [[path$[1], {auto_mark_incomplete$: autoMark$, read_only$: column$.item$.read_only$,
                        password_mode$: column$.item$.password_mode$, mark_negatives$: column$.item$.mark_negatives$}]] as const
                })),
                choice_context_$: this.form$.choice_editor_context_$(this.item$, copy$, () => this.data_path$.contains_current_row$(row$)),
                choice_fields_$: new Map(this.column_plan$.fields$.flatMap(column$ => {
                    const path$ = proxyPath$(column$.path$)
                    if (path$?.length !== 2 || !(path$[0] in {row$: 1})) return []
                    const {choice_parameters$, choice_parameter_links$, type_restriction$, choice_folders_and_items$} = column$.item$
                    return [[path$[1], {choice_folders_and_items$, choice_parameters$, type_restriction$, choice_parameter_links$: choice_parameter_links$?.map(link$ => rowEditorChoiceLink$(link$, object$.metadata_$))}] as const]
                })),
                title$: object$.metadata_$.description$ || object$.metadata_$.name$ || "Row",
                window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
                view_mode$: ui_enum_form_view_mode.floating$,
                before_accept$: (_value$: md_object, editorForm$?: {readonly modified$: boolean}) => {
                    if (!this.data_path$.contains_current_row$(row$)) throw new Error("The edited row is no longer in the collection")
                    editorModified$ = editorForm$?.modified$ === true
                    return acceptsEnd$(false)
                },
            })
            this.modalEdit$ = undefined
            if (!(result$ instanceof md_object)) {
                if (newRow$ && this.data_path$.contains_current_row$(row$)) {
                    row$.delete()
                    this.activateRow$(previousRow$)
                    item$.on_activate_row$?.({item$})
                }
                item$.on_edit_end$?.({item$, new_row$: newRow$, cancel_edit$: true})
                return
            }
            const previousJson$ = this.rowObjectJson$(object$)
            const resultJson$ = result$.toJSON() as Record<string, unknown>
            for (const key$ of new Set([...Object.keys(previousJson$), ...Object.keys(resultJson$)])) {
                object$.set(key$, resultJson$[key$])
            }
            this.form$.clear_changed_table_cells_$(item$, row$, previousJson$, resultJson$)
            this.form$.notify_interactive_change_$(item$, editorModified$)
            if (editorModified$) item$.on_change$?.({item$})
            item$.on_edit_end$?.({item$, new_row$: newRow$, cancel_edit$: false})
            return object$
        } catch (error$) {
            if (newRow$ && this.data_path$.contains_current_row$(row$)) row$.delete()
            throw error$
        } finally {
            if (this.modalEdit$ === session$) this.modalEdit$ = undefined
        }
    }

    addRowImpl$ = (parameter$: unknown, isFolder$: boolean, clone$ = false) => {
        if (this.modalEdit$ || this.item$.enabled$ === false || this.item$.change_row_set$ === false || this.item$.read_only$ || this.form$.item_read_only_$(this.item$)) return
        const currentRow$ = this.currentRow$
        const event$ = {
            item$: this.item$,
            cancel$: false,
            clone$,
            parent$: isFolder$ ? currentRow$ : currentRow$?.parentRow,
            is_folder$: isFolder$,
            parameter$,
        }
        this.item$.on_before_add_row$?.(event$)
        if (event$.cancel$) return

        const parent$ = event$.parent$ && typeof event$.parent$ === "object"
            ? this.data_path$.getById(event$.parent$ as Row<R>)
            : undefined
        const cloneSource$ = event$.clone$ ? currentRow$ as Row<R> & md_object | undefined : undefined
        const rowJson$ = cloneSource$ ? this.rowObjectJson$(cloneSource$) as RowInput<R> : undefined
        const collection$ = parent$ ? parent$.children : this.data_path$
        // Add/Insert appends to a document's ordered tabular section, including when RowInputMode is AfterCurrentRow.
        const documentPart$ = this.form$.parameters$.main$ instanceof md_persistent && this.form$.item_stored_data_$(this.item$)
        const mode$ = documentPart$ ? ui_enum_table_row_input_mode.end_of_list$ : this.item$.row_input_mode$
        let anchor$ = currentRow$
        if (mode$ === ui_enum_table_row_input_mode.end_of_window$ && this.firstRow$) {
            anchor$ = this.getRowAtShift$(this.firstRow$, Math.max(0, this.viewport$.last$ - this.rowsBefore$ - 1))
        }
        const relative$ = anchor$ && anchor$.parentRow === parent$ && (mode$ === ui_enum_table_row_input_mode.before_current_row$ ||
            mode$ === ui_enum_table_row_input_mode.after_current_row$ || mode$ === ui_enum_table_row_input_mode.end_of_window$)
        const row$ = relative$ ? collection$.insert(anchor$!.getIndex() + Number(mode$ !== ui_enum_table_row_input_mode.before_current_row$), rowJson$) : collection$.addLast(rowJson$)
        if (this.inline$.beginNew$(row$, event$.clone$, currentRow$)) return
        return this.openRowEditor$(row$, true, event$.clone$).then(result$ => {
            if (result$) return this.choiceProcessing$(row$)
        })
    }

    add_row_$ = async (parameter$?: unknown, clone$ = false) => {
        if (this.inline$.session$ && !await this.inline$.finish$(false)) return
        return this.addRowImpl$(parameter$, false, clone$)
    }
    add_sub_row_$ = (parameter$?: unknown) => this.addRowImpl$(parameter$, true)

    delete_row_$ = () => {
        if (this.modalEdit$ || this.item$.enabled$ === false || this.item$.read_only$ || this.item$.change_row_set$ === false || this.form$.item_read_only_$(this.item$)) return
        if (this.inline$.session$) return this.inline$.finish$(false).then(ok$ => { if (ok$) this.delete_row_$() })
        const row$ = this.currentRow$
        if (!row$) return
        const event$ = {item$: this.item$, cancel$: false}
        this.item$.on_before_delete_row$?.(event$)
        if (event$.cancel$) return
        const nextRow$ = row$.nextRow ?? row$.prevRow ?? row$.parentRow
        if (!this.activateRow$(nextRow$)) return
        row$.delete()
        this.form$.prune_deleted_table_fill_check_messages_$(this.item$)
        this.form$.notify_interactive_change_$(this.item$)
        this.item$.on_after_delete_row$?.({item$: this.item$})
        this.item$.on_change$?.({item$: this.item$})
    }

    focusFillCheckCellBound$ = (row$: Row<R>, column$?: sys_ui_f_field, fieldName$?: string, current$?: () => boolean) => this.focusFillCheckCell$(row$, column$, fieldName$, current$)

    focusFillCheckCell$(row$: Row<R>, column$?: sys_ui_f_field, fieldName$?: string, current$ = () => true): boolean {
        if (!current$() || this.data_path$.getById(row$) !== row$) return false
        this.form$.reveal_item_pages_$(this.item$)
        this.form$.set_active_item_$(this.item$)
        this.openAllParents$(row$)
        if (this.item$.search_query$ && !this.inSearchResult$(row$)) this.item$.search_query$ = ""
        // Find the matching VISIBLE column only — never unhide columns with visible$ === false!
        const visibleField$ = this.column_plan$.fields$.find(candidate$ => {
            if (column$) return candidate$.item$ === column$
            if (!fieldName$) return false
            const path$ = proxyPath$(candidate$.path$)
            return !!path$ && path$[0] in {row$: 1} && path$.slice(1).join(".") === fieldName$
        })
        if (visibleField$ && this.inline$.eligible$(row$, visibleField$)) {
            this.currentMakeVisible$ = 1
            void this.inline$.select$(row$, visibleField$, true, current$).then(ok$ => {
                if (!ok$ || !current$()) return
                this.currentMakeVisible$ = 1
                this.renderedRows$.delete(row$.id)
                this.rerenderBody$()
                requestAnimationFrame(() => {
                    if (!current$() || this.currentRow$ !== row$ || this.inline$.session$?.row$ !== row$ || this.inline$.session$?.field$.item$ !== visibleField$.item$) return
                    this.interaction_registration_$?.cell_element_$(row$, visibleField$.item$)?.scrollIntoView({block: "nearest", inline: "nearest"})
                    this.inline$.session$.control$?.focus_$?.()
                })
            })
            return true
        }
        const finishAndFocus$ = () => {
            if (!current$() || !this.activateRow$(row$)) return
            this.currentMakeVisible$ = 1
            this.item$.on_activate_row$?.({item$: this.item$})
            if (visibleField$) {
                this.item$.current_item$ = visibleField$.item$
                this.setContextField$(visibleField$.item$)
            }
            this.renderedRows$.delete(row$.id)
            this.rerenderBody$()
            requestAnimationFrame(() => {
                if (!current$() || this.currentRow$ !== row$) return
                if (visibleField$) {
                    const cellElement$ = this.interaction_registration_$?.cell_element_$(row$, visibleField$.item$)
                    cellElement$?.scrollIntoView({block: "nearest", inline: "nearest"})
                }
                this.tableRef$.current?.focus({preventScroll: true})
            })
        }
        if (this.inline$.session$) void this.inline$.finish$(false, true).then(ok$ => { if (ok$) finishAndFocus$() })
        else finishAndFocus$()
        return true
    }

    edit_row_$ = () => {
        if (!this.rowEditorAvailable$() || this.modalEdit$ || this.item$.enabled$ === false || this.item$.read_only$ || this.form$.item_read_only_$(this.item$)) return
        const row$ = this.currentRow$
        if (!row$) return
        if (this.inline$.simple$(row$)) { this.inline$.beginCurrent$(row$); return }
        return this.openRowEditor$(row$, false).then(result$ => {
            if (result$) return this.choiceProcessing$(row$)
        })
    }

    inSearchResult$(row$: Row<R>) {
        return !this.searchRows$ || this.searchRows$.indices$.has(row$.id)
    }

    isIdOpen$ = (row: Row<R> | undefined) => {
        if (!row) return false
        if (this.searchRows$) return this.searchRows$.isOpen$(row)
        const windowOpen$ = this.item$.window_controller_$?.window_is_expanded_$?.(row.id)
        if (windowOpen$ !== undefined) return windowOpen$
        const inSet = this.openClosedTreeSet$.has(row.id)
        if (this.initial_tree_view_level$ === 0) return inSet
        if (this.initial_tree_view_level$ === -1) return !inSet
        return row.depth ? inSet : !inSet
    }

    hasExpandableChildren$ = (row: Row<R> | undefined) => {
        if (!row) return false
        return this.item$.window_controller_$?.window_has_children_$?.(row.id) ?? !!row.children.firstRow
    }

    openAllParents$ = (row: Row<R> | undefined) => {
        if (this.searchRows$) return
        while ((row = row?.parentRow)) {
            if (!this.isIdOpen$(row)) this.reversHierarchy$(row)
        }
    }

    getNext$(row: Row<R> | undefined, shift: number): Row<R> | undefined {
        if (!row) return undefined
        if (this.searchRows$) {
            const index$ = this.searchRows$.indices$.get(row.id)
            return index$ === undefined ? undefined : this.searchRows$.rows$[index$ + shift]
        }
        if (shift < 0) {
            let result = row.prevRow
            while (result && this.isIdOpen$(result) && result.children.lastRow) {
                result = result.children.lastRow
            }
            return result || row.parentRow
        }
        if (shift > 0) {
            let result = this.isIdOpen$(row) && row.children.firstRow || row.nextRow
            let parent = row.parentRow
            while (!result && parent) {
                result = parent.nextRow
                parent = parent.parentRow
            }
            return result
        }

        const result = this.data_path$.getById(row)
        if (result) this.openAllParents$(result)
        return result
    }

    rowsAfter$(row: Row<R> | undefined, shift: number): number {
        if (this.searchRows$) {
            const index$ = row && this.searchRows$.indices$.get(row.id)
            if (index$ === undefined) return 0
            return shift < 0 ? index$ : this.searchRows$.rows$.length - index$ - 1
        }
        let result = shift < 0 ? 0 : -1
        if (shift < 0) {
            const calcChildrenCount = (row: Row<R>) => {
                let child = row.children.firstRow
                if (!child || !this.isIdOpen$(row)) return
                do {
                    result++
                    calcChildrenCount(child)
                    child = child.nextRow
                } while (child)
            }

            if (row) result--
            while (row) {
                result++
                const prev = row.prevRow
                row = prev || row.parentRow
                if (prev) calcChildrenCount(prev)
            }
            return Math.max(0, result)
        }

        while (row) {
            result++
            let next = this.isIdOpen$(row) && row.children.firstRow || row.nextRow
            let parent = row.parentRow
            while (!next && parent) {
                next = parent.nextRow
                if (!next) parent = parent.parentRow
            }
            row = next
        }
        return Math.max(0, result)
    }

    updateCurrentRowIfHidden$() {
        const t = this
        let row = t.currentRow$ ? t.data_path$.getById(t.currentRow$) : t.data_path$.firstRow
        let nextCurrentRow = row
        while (row) {
            if (!t.isIdOpen$(row)) nextCurrentRow = row
            row = row.parentRow
        }
        nextCurrentRow = t.getNext$(nextCurrentRow, 0) || t.data_path$.firstRow
        const result = nextCurrentRow !== t.currentRow$
        if (result) {
            if (nextCurrentRow) t.renderedRows$.delete(nextCurrentRow.id)
            t.currentRow$ = nextCurrentRow
        }
        return result
    }

    rerenderBody$ = () => {
        ;(this as any).rerenderBody_$?.((v: number) => v + 1)
    }

    rerenderTable$ = () => {
        ;(this as any).rerenderTable_$?.((v: number) => v + 1)
    }

    hierarchyColumnIndex$() {
        if (this.item$.window_controller_$?.window_hierarchy_$ === false) return -1
        return Math.max(0, this.column_plan$.columns$.findIndex(column$ => column$.type$ !== "field" || !column$.check_box$))
    }

    removeColumnResizeListeners$(gesture$: NonNullable<TreeTableState<R>["column_resize_gesture$"]>) {
        const window$ = gesture$.target$.ownerDocument.defaultView
        window$?.removeEventListener("blur", this.onColumnResizeWindowBlur$)
    }

    finishColumnResize$(cancel$: boolean) {
        const gesture$ = this.column_resize_gesture$
        if (!gesture$) return
        this.column_resize_gesture$ = undefined
        this.removeColumnResizeListeners$(gesture$)
        if (gesture$.target$.hasPointerCapture(gesture$.pointer_id$)) gesture$.target$.releasePointerCapture(gesture$.pointer_id$)
        if (cancel$) {
            this.column_layout$ = gesture$.start_layout$
            this.column_resize_offsets$ = new Map(gesture$.start_offsets$)
        } else if (gesture$.last_delta_css_pixels$) {
            const add$ = (id$: string, delta$: number) => {
                const next$ = (gesture$.start_offsets$.get(id$) ?? 0) + delta$
                if (Math.abs(next$) < .001) this.column_resize_offsets$.delete(id$)
                else this.column_resize_offsets$.set(id$, next$)
            }
            gesture$.start_layout$.columns$.forEach((column$, index$) => {
                const delta$ = gesture$.last_layout$.columns$[index$].actual_css_pixels$ - column$.actual_css_pixels$
                if (delta$) add$(column$.id$, delta$)
            })
            this.column_layout$ = gesture$.last_layout$
            this.persistBrowserSettings$()
        }
        this.column_layout_key$ = ""
        this.rerenderTable$()
    }

    moveColumnResize$(clientX$: number, ctrl$: boolean) {
        const gesture$ = this.column_resize_gesture$
        if (!gesture$) return
        const transition$ = resizeTableColumnBoundary$(gesture$.start_layout$, gesture$.left_index$,
            clientX$ - gesture$.start_client_x$, ctrl$, this.hierarchyColumnIndex$(), effectiveFormScalePercent$(this.form$.Form$.scale$))
        gesture$.last_layout$ = transition$.layout$
        gesture$.last_delta_css_pixels$ = transition$.applied_delta_css_pixels$
        gesture$.last_ctrl$ = ctrl$
        this.column_layout$ = transition$.layout$
        this.rerenderTable$()
    }

    startColumnResize$ = (leftIndex$: number, event$: React.PointerEvent<HTMLSpanElement>) => {
        if (event$.button !== 0 || !event$.isPrimary) return
        stopEvent$(event$)
        this.finishColumnResize$(true)
        const target$ = event$.currentTarget
        target$.setPointerCapture(event$.pointerId)
        this.column_resize_gesture$ = {
            pointer_id$: event$.pointerId,
            left_index$: leftIndex$,
            start_client_x$: event$.clientX,
            start_layout$: this.column_layout$,
            start_offsets$: new Map(this.column_resize_offsets$),
            target$,
            last_layout$: this.column_layout$,
            last_delta_css_pixels$: 0,
            last_ctrl$: event$.ctrlKey,
        }
        target$.ownerDocument.defaultView?.addEventListener("blur", this.onColumnResizeWindowBlur$)
    }

    onColumnResizePointerMove$ = (event$: React.PointerEvent<HTMLSpanElement>) => {
        if (event$.pointerId !== this.column_resize_gesture$?.pointer_id$) return
        stopEvent$(event$)
        this.moveColumnResize$(event$.clientX, event$.ctrlKey)
    }

    onColumnResizePointerUp$ = (event$: React.PointerEvent<HTMLSpanElement>) => {
        if (event$.pointerId !== this.column_resize_gesture$?.pointer_id$) return
        stopEvent$(event$)
        this.moveColumnResize$(event$.clientX, event$.ctrlKey)
        this.finishColumnResize$(false)
    }

    onColumnResizePointerCancel$ = (event$: React.PointerEvent<HTMLSpanElement>) => {
        if (event$.pointerId === this.column_resize_gesture$?.pointer_id$) this.finishColumnResize$(true)
    }

    onColumnResizeLostCapture$ = (event$: React.PointerEvent<HTMLSpanElement>) => {
        if (event$.pointerId === this.column_resize_gesture$?.pointer_id$) this.finishColumnResize$(false)
    }

    onColumnResizeWindowBlur$ = () => this.finishColumnResize$(false)

    disposeColumnResize$() {
        const gesture$ = this.column_resize_gesture$
        if (!gesture$) return
        this.column_resize_gesture$ = undefined
        this.removeColumnResizeListeners$(gesture$)
        if (gesture$.target$.hasPointerCapture(gesture$.pointer_id$)) gesture$.target$.releasePointerCapture(gesture$.pointer_id$)
    }

    updateColumnLayout$() {
        const container$ = this.containerRef$.current
        const document$ = container$?.ownerDocument ?? (typeof document === "undefined" ? undefined : document)
        if (!document$) return
        const computed$ = container$ ? document$.defaultView?.getComputedStyle(container$) : undefined
        const font$ = computed$?.font || "13px sans-serif"
        const parsedFontSize$ = Number.parseFloat(computed$?.fontSize || "13")
        const fontSize$ = Number.isFinite(parsedFontSize$) && parsedFontSize$ > 0 ? parsedFontSize$ : 13
        const scale$ = effectiveFormScalePercent$(this.form$.Form$.scale$)
        const headerVisible$ = this.item$.header$ !== false
        const hierarchyIndex$ = this.hierarchyColumnIndex$()
        const singleRegionTableStretch$ = !this.item$.class_name$ && this.item$.horizontal_stretch$ === true && this.column_plan$.columns$.length === 1
        const policyKey$ = `${scale$}:${font$}:${fontSize$}:${headerVisible$ ? 1 : 0}:${singleRegionTableStretch$ ? 1 : 0}:${hierarchyIndex$}:${this.column_plan$.columns$.map(treeColumnWidthVersionKey$).join("|")}`
        if (policyKey$ !== this.column_width_policy_key$) {
            this.column_width_policy_key$ = policyKey$
            this.column_width_policies$ = this.column_plan$.columns$.map((column$, index$) => {
                const policy$ = treeColumnWidthPolicy$(column$, {
                    form_scale_percent$: scale$,
                    hierarchy$: index$ === hierarchyIndex$,
                    font$,
                    font_size_css_pixels$: fontSize$,
                    document$,
                    header_visible$: headerVisible$,
                })
                return singleRegionTableStretch$ ? {...policy$, stretch$: true} : policy$
            })
            this.column_layout_key$ = ""
        }
        const resizeKey$ = this.column_width_policies$.map(column$ => `${column$.id$}:${this.column_resize_offsets$.get(column$.id$) ?? 0}`).join("|")
        const usableWidth$ = Math.max(0, this.container_client_width$ - this.selection$.width$ - this.rowToolsWidth$)
        const layoutKey$ = `${policyKey$}:${usableWidth$}:${resizeKey$}`
        if (layoutKey$ === this.column_layout_key$) return
        this.column_layout_key$ = layoutKey$
        const automaticLayout$ = layoutTableColumnRegions$(this.column_width_policies$, usableWidth$)
        this.column_layout$ = applyTableColumnWidthOffsets$(automaticLayout$, this.column_resize_offsets$, hierarchyIndex$, scale$)
    }

    doUpdateTreeState$(item: TreeRuntimeItem<R>, props: TreeProps<R>, dataPath: Tree<R>) {
        const t = this
        const initialTreeViewLevel = props.initial_tree_view_level$ ?? -1
        const treeRowsVersion = dataPath.rVer
        const treeVersion = dataPath.ver
        t.item$ = item
        t.form$ = item.form$
        const authored$ = t.permittedOptions$(item.authored_table_commands_$())
        t.selection$.configure$(authored$.some(o$ => o$.command$.parameter_usage_mode$ === sys_command_parameter_usage_mode.multi_row$))
        t.initializeBrowserSettings$()
        t.syncProgrammaticColumnVisibility$()
        const nextColumnPlan$ = compileTreeColumnPlan$(item)
        const replaced$ = !!t.data_path$ && t.data_path$ !== dataPath
        useLayoutEffect(() => {
            t.selection$.reconcileLocal$(replaced$)
            t.form$.prune_deleted_table_fill_check_messages_$(item)
        }, [dataPath, treeRowsVersion, t.form$.parameters$.check_mode$ ? treeVersion : 0, t.selection$.enabled$])
        const rowEntry$ = t.inline$.configured$(dataPath, nextColumnPlan$)
        // Taxi reserves one full single-line editor before the user activates a cell.
        const minRowHeight = rowEntry$ ? Math.round(29 * effectiveFormScalePercent$(item.form$.Form$.scale$) / 100) : 15
        const fixedRowHeight = Math.max(props.fixed_row_height$ || 24, minRowHeight)
        const cellsChanged$ = !sameTreeColumnPlan$(nextColumnPlan$, t.column_plan$)

        ;(t as any).rerenderTable_$ = useState(0)[1]
        const visible$ = item.visible$ !== false
        useLayoutEffect(() => {
            item.browser_settings_ready_$?.()
            notifyAutoCommandSource$(item)
            if (!visible$) return
            item.focus_fill_check_cell_$ = t.focusFillCheckCellBound$
            t.form$.consume_pending_fill_check_table_focus_$(item)
            return () => {
                if (item.focus_fill_check_cell_$ === t.focusFillCheckCellBound$) delete item.focus_fill_check_cell_$
            }
        }, [item, visible$, dataPath])
        useLayoutEffect(() => {
            const container = t.containerRef$.current
            if (!container) return
            let active$ = true
            let height = container.clientHeight
            let width = container.clientWidth
            if (t.container_client_width$ !== width) {
                t.container_client_width$ = width
                t.rerenderTable$()
            }
            const observer = new ResizeObserver(() => {
                const nextHeight$ = container.clientHeight
                const nextWidth$ = container.clientWidth
                if (height !== nextHeight$) {
                    height = nextHeight$
                    t.propsUpdated$ = true
                    t.rerenderBody$()
                }
                if (width !== nextWidth$) {
                    width = nextWidth$
                    t.container_client_width$ = nextWidth$
                    t.rerenderTable$()
                }
            })
            observer.observe(container)
            void container.ownerDocument.fonts?.ready.then(() => {
                if (!active$) return
                t.column_width_policy_key$ = ""
                t.rerenderTable$()
            })
            return () => {
                active$ = false
                observer.disconnect()
                ;(t as any).rerenderTable_$ = undefined
            }
        }, [visible$])

        if (t.data_path$ !== dataPath || t.initial_tree_view_level$ !== initialTreeViewLevel) {
            t.openClosedTreeSet$.clear()
            if (t.data_path$ !== dataPath) {
                t.firstRenderedCurrentRow$ = undefined
                t.firstRenderedCurrentRowSet$ = false
            }
        }
        const previousSearch$ = t.searchRows$
        const rowText$ = props.row_search_text$ ?? (rowEntry$ ? t.editableRowSearchText$ : undefined)
        const query$ = rowText$ && !item.search_controller_$ && props.search_query$?.trim().toLocaleLowerCase()
        if (query$ && rowText$) {
            const sameQuery$ = previousSearch$?.query$ === query$ && previousSearch$.tree$ === dataPath
            if (!sameQuery$ || previousSearch$.text_$ !== rowText$ ||
                t.treeVersion$ !== treeVersion || t.searchRefreshRequest$ !== item.refresh_request$) {
                t.searchRows$ = new TreeSearchRows$(dataPath, query$, rowText$, sameQuery$ ? previousSearch$.expansion$ : undefined)
            }
        } else {
            t.searchRows$ = undefined
        }
        t.searchRefreshRequest$ = item.refresh_request$
        const searchChanged$ = previousSearch$ !== t.searchRows$
        if (searchChanged$) {
            t.firstRow$ = t.lastRow$ = undefined
            t.rowsBefore$ = t.totalRows$ = 0
        }
        if (searchChanged$ || t.lastSelection$ !== item.selected_rows$ || t.lastEnabled$ !== item.enabled$ ||
            t.data_path$ !== dataPath || t.treeRowsVersion$ !== treeRowsVersion || t.treeVersion$ !== treeVersion || t.fixed_row_height$ !== fixedRowHeight || t.initial_tree_view_level$ !== initialTreeViewLevel || cellsChanged$ || t.tr_props$ !== props.tr_props$) {
            t.renderedRows$.clear()
            t.propsUpdated$ = true
        }

        t.lastSelection$ = item.selected_rows$
        t.lastEnabled$ = item.enabled$
        t.data_path$ = dataPath
        t.treeRowsVersion$ = treeRowsVersion
        t.treeVersion$ = treeVersion
        t.fixed_row_height$ = fixedRowHeight
        t.initial_tree_view_level$ = initialTreeViewLevel
        if (cellsChanged$) t.column_plan$ = nextColumnPlan$
        item.row_editor_available_$ = t.rowEditorAvailable$
        const previousTools$ = t.rowTools$
        t.rowTools$ = false
        if (item.row_actions_enabled_$ && item.enabled$ !== false && dataPath.firstRow) {
            for (const row$ of dataPath.iterate(true)) {
                if (t.rowOptions$(row$).length || t.filterColumn$(row$)) { t.rowTools$ = true; break }
                if (!item.window_controller_$) break
            }
        }
        if (previousTools$ !== t.rowTools$) { t.column_layout_key$ = ""; t.renderedRows$.clear() }
        t.updateColumnLayout$()
        t.tr_props$ = props.tr_props$
        t.on_user_click$ = props.on_user_click$
        const currentRow$ = item.current_row$
        const resolvedCurrentRow$ = currentRow$ && dataPath.resolve_current_data$(currentRow$)
        if (t.searchRows$) {
            if (resolvedCurrentRow$ !== t.currentRow$) t.currentMakeVisible$ = 1
            t.currentRow$ = resolvedCurrentRow$
        } else if (item.window_controller_$) {
            const previous$ = t.currentRow$
            t.currentRow$ = resolvedCurrentRow$ ?? (currentRow$ ? undefined : dataPath.firstRow)
            if (resolvedCurrentRow$ && resolvedCurrentRow$ !== previous$) t.currentMakeVisible$ = 1
        } else if (resolvedCurrentRow$ && (previousSearch$ || resolvedCurrentRow$ !== t.currentRow$)) {
            t.currentRow$ = t.getNext$(resolvedCurrentRow$, 0) || dataPath.firstRow
            t.currentMakeVisible$ = 1
        } else {
            if (t.updateCurrentRowIfHidden$()) t.currentMakeVisible$ = true
        }
        if (!t.firstRenderedCurrentRowSet$ && t.currentRow$) {
            t.firstRenderedCurrentRow$ = dataPath.get_current_row$(t.currentRow$)
            t.firstRenderedCurrentRowSet$ = true
        }
        item.editing_$ = () => !!(t.inline$.session$ || t.modalEdit$)
        item.end_edit_row_$ = cancel$ => t.modalEdit$ ? t.modalEdit$.finish_$?.(cancel$) ?? Promise.resolve(false) : t.inline$.finish$(cancel$)
        item.invalidate_fill_check_marks_$ = () => { t.renderedRows$.clear(); t.rerenderBody$() }
        item.dispatch_table_shortcut_$ = t.dispatchShortcut$
        item.add_row_$ = t.add_row_$
        if (item.current_item$ !== t.lastCurrentItem$) {
            t.lastCurrentItem$ = item.current_item$
            if (item.current_item$) t.contextField$ = item.current_item$
        }
        if (!item.window_controller_$) {
            item.sort_ascending_$ = t.sort_ascending_$
            item.sort_descending_$ = t.sort_descending_$
            item.sort_recursive_ascending_$ = t.sort_recursive_ascending_$
            item.sort_recursive_descending_$ = t.sort_recursive_descending_$
            item.has_sortable_columns_$ = t.hasSortableColumns$
            item.can_sort_current_column_$ = t.canSortCurrentColumn$
            item.sort_column_title_$ = t.sortColumnTitle$
        }
        const sortStateKey$ = item.window_controller_$ ? "" :
            `${t.hasSortableColumns$()}:${t.canSortCurrentColumn$()}:${t.sortColumnTitle$() ?? ""}`
        useLayoutEffect(() => {
            if (sortStateKey$) notifyAutoCommandSource$(item)
        }, [item, sortStateKey$])
        if (t.currentRow$) {
            item.add_sub_row_$ = t.add_sub_row_$
            item.delete_row_$ = t.delete_row_$
            item.edit_row_$ = t.edit_row_$
        } else {
            delete item.add_sub_row_$
            delete item.delete_row_$
            delete item.edit_row_$
        }
        return t
    }

    onClick$ = (row: Row<R>, occurrenceCurrent$: () => boolean = () => true, toggleSelection$ = false) => {
        if (!occurrenceCurrent$()) return false
        const {currentRow$, renderedRows$, rerenderBody$, lastRow$, firstRow$, containerRef$: {current}, fixed_row_height$} = this
        this.on_user_click$?.({
            item$: this.item$,
            current_row$: this.data_path$.get_current_row$(row),
            current_data$: row,
        })
        if (!occurrenceCurrent$()) return false
        const select$ = () => {
            if (toggleSelection$ && this.selection$?.enabled$) this.selection$.toggle$(row, false, true)
        }
        if (currentRow$ === row) {
            select$()
            if (toggleSelection$ && this.selection$?.enabled$) return true
            if (this.item$.toggle_current_group_on_click_$) this.toggleHierarchy$(row)
            return true
        }
        const event$ = {item$: this.item$, cancel$: false}
        if (!this.inline$?.configured$()) this.item$.on_before_row_change$?.(event$)
        if (event$.cancel$ || !occurrenceCurrent$()) return false
        select$()
        this.currentRow$ = row
        this.item$.current_row$ = this.data_path$.get_current_row$(row)
        if (row === firstRow$) {
            current!.scrollTop -= fixed_row_height$
        } else if (row === lastRow$) {
            current!.scrollTop += fixed_row_height$
        }
        if (row) renderedRows$.delete(row.id)
        if (currentRow$) renderedRows$.delete(currentRow$.id)
        rerenderBody$();
        invalidateUI()
        return true
    }

    onDoubleClick$ = (row$: Row<R>, occurrenceCurrent$: () => boolean = () => true) => {
        if (!occurrenceCurrent$() || this.currentRow$ !== row$) return false
        const event$ = {
            item$: this.item$,
            current_row$: this.data_path$.get_current_row$(row$),
            standard_processing$: true,
        }
        this.item$.on_selection$?.(event$)
        if (!event$.standard_processing$ || !occurrenceCurrent$() || this.currentRow$ !== row$) return false
        if (this.item$.open_current_row_$) {
            void this.item$.open_current_row_$()
            return true
        }
        if (this.item$.get_auto_commands_$) {
            const commands$ = this.item$.get_auto_commands_$()
            const edit$ = commands$?.edit_catalog$ ?? commands$?.edit_document$ ?? commands$?.edit_register_record$
            if (edit$?.action$) {
                void edit$.action$({item$: this.item$, command_source$: this.item$, current_source$: row$})
                return true
            }
        }
        if (this.item$.rows_read_only_$ && row$.children.length && !this.item$.window_controller_$) {
            this.toggleHierarchy$(row$)
            return true
        }
        if (this.item$.rows_read_only_$ || !this.rowEditorAvailable$() || !this.item$.edit_row_$) return false
        void this.item$.edit_row_$()
        return true
    }

    activateRow$ = (row$: Row<R> | undefined, scrollTop$?: number) => {
        if (row$ === this.currentRow$) return true
        const event$ = {item$: this.item$, cancel$: false}
        if (!this.inline$?.configured$()) this.item$.on_before_row_change$?.(event$)
        if (event$.cancel$) return false

        const previousRow$ = this.currentRow$
        this.openAllParents$(row$)
        if (scrollTop$ !== undefined) this.containerRef$.current!.scrollTop = scrollTop$
        this.currentRow$ = row$
        this.item$.current_row$ = row$ && this.data_path$.get_current_row$(row$)
        this.currentMakeVisible$ = row$ ? 1 : 0
        if (previousRow$) this.renderedRows$.delete(previousRow$.id)
        if (row$) this.renderedRows$.delete(row$.id)
        this.rerenderBody$()
        invalidateUI()
        return true
    }

    getRowAtShift$ = (row$: Row<R> | undefined, shift$: number) => {
        let result$ = row$
        const direction$ = Math.sign(shift$)
        for (let i$ = Math.abs(shift$); result$ && i$ > 0; i$--) {
            const next$ = this.getNext$(result$, direction$)
            if (!next$) break
            result$ = next$
        }
        return result$
    }

    onKeyDown$ = (event$: React.KeyboardEvent<HTMLTableElement>) => {
        const key$ = event$.key
        if (key$ === " " && (event$.ctrlKey || event$.metaKey) && this.currentRow$ && this.selection$?.enabled$ &&
            event$.target === event$.currentTarget) {
            stopEvent$(event$)
            this.onClick$(this.currentRow$, undefined, true)
            return
        }
        if (key$ === "Enter" && (this.item$.open_current_row_$ || this.item$.select_on_enter_$ || this.item$.choice_mode$ || this.form$.parameters$.choice_mode$) && this.currentRow$ &&
            event$.target === event$.currentTarget && !event$.ctrlKey && !event$.altKey && !event$.metaKey && !event$.shiftKey) {
            stopEvent$(event$)
            if (!this.item$.choice_mode$ && !this.form$.parameters$.choice_mode$ && this.hasExpandableChildren$(this.currentRow$)) this.toggleHierarchy$(this.currentRow$)
            else this.onDoubleClick$(this.currentRow$)
            return
        }
        if (key$ === "Escape" && this.searchRows$) {
            stopEvent$(event$)
            this.item$.search_query$ = ""
            return
        }
        const window$ = this.item$.window_controller_$
        if (window$ && key$ in {Home: 1, End: 1, [keyArrowDown$]: 1, [keyArrowUp$]: 1, [keyPageDown$]: 1, [keyPageUp$]: 1}) {
            if (event$.altKey || event$.metaKey || event$.shiftKey) return
            const total$ = window$.window_total_$ ?? 0
            if (!total$) return
            stopEvent$(event$)
            const screen$ = Math.max(1, Math.floor(this.bodyHeight$ / this.fixed_row_height$))
            // A completed request may publish current_row$ before the next table render.
            const currentRow$ = this.item$.current_row$ ?? this.currentRow$
            const current$ = window$.window_navigation_$ ?? (currentRow$ && window$.window_index_$(currentRow$.id)) ??
                Math.floor(this.windowGeometry$.read$(this.containerRef$.current!.scrollTop) / this.fixed_row_height$)
            const target$ = Math.max(0, Math.min(total$ - 1, key$ === "Home" ? 0 : key$ === "End" ? total$ - 1 :
                current$ + (key$ === keyArrowUp$ ? -1 : key$ === keyArrowDown$ ? 1 : key$ === keyPageUp$ ? -Math.max(1, screen$ - 1) : Math.max(1, screen$ - 1))))
            const rowId$ = window$.window_row_id_$(target$)
            const row$ = rowId$ === undefined ? undefined : this.data_path$.getById(rowId$)
            if (row$ && window$.window_navigation_$ === undefined) {
                if (row$ === this.currentRow$) {
                    // Home/End must reveal an already-current row after mouse scrolling.
                    this.currentMakeVisible$ = 1
                    this.rerenderBody$()
                } else if (!this.activateRow$(row$)) return
                const top$ = this.windowGeometry$.read$(this.containerRef$.current!.scrollTop) / this.fixed_row_height$
                const visibleSize$ = this.bodyHeight$ / this.fixed_row_height$
                window$.window_viewport_$(target$ < top$ ? target$ : Math.max(top$, target$ + 1 - visibleSize$), visibleSize$, true)
            } else window$.window_navigate_$(target$)
            return
        }
        if ((event$.ctrlKey || event$.altKey || event$.metaKey || event$.shiftKey) && key$ in {
            [keyArrowDown$]: 1,
            [keyArrowUp$]: 1,
            [keyArrowRight$]: 1,
            [keyArrowLeft$]: 1,
            [keyPageDown$]: 1,
            [keyPageUp$]: 1,
            [keyExpand$]: 1,
            [keyCollapse$]: 1,
        }) return
        const currentRow$ = this.currentRow$ && this.inSearchResult$(this.currentRow$) ? this.currentRow$ : undefined
        if (key$ === keyExpand$ || key$ === keyArrowRight$) {
            if (!currentRow$ || !this.hasExpandableChildren$(currentRow$) || this.isIdOpen$(currentRow$)) return
            this.onClickHierarchy$(currentRow$, event$)
            return
        }
        if (key$ === keyCollapse$ || key$ === keyArrowLeft$) {
            if (key$ === keyArrowLeft$ && currentRow$ && (!this.hasExpandableChildren$(currentRow$) || !this.isIdOpen$(currentRow$))) {
                if (!currentRow$.parentRow) return
                stopEvent$(event$)
                this.activateRow$(currentRow$.parentRow)
                return
            }
            if (!currentRow$ || !this.hasExpandableChildren$(currentRow$) || !this.isIdOpen$(currentRow$)) return
            this.onClickHierarchy$(currentRow$, event$)
            return
        }
        if (currentRow$ && (key$ === "Home" || key$ === "End") && !event$.ctrlKey && !event$.altKey && !event$.metaKey && !event$.shiftKey) {
            stopEvent$(event$)
            const direction$ = key$ === "Home" ? -1 : 1
            this.activateRow$(this.getRowAtShift$(currentRow$, direction$ * this.rowsAfter$(currentRow$, direction$)))
            this.page$(direction$ < 0 ? "first" : "last")
            return
        }
        if (key$ !== keyArrowDown$ && key$ !== keyArrowUp$ && key$ !== keyPageDown$ && key$ !== keyPageUp$) return

        if (!currentRow$) {
            const firstRow$ = this.searchRows$ ? this.searchRows$.rows$[0] : this.data_path$.firstRow
            if (!firstRow$) return
            stopEvent$(event$)
            this.activateRow$(firstRow$)
            return
        }

        if (key$ === keyArrowDown$ || key$ === keyArrowUp$) {
            const nextRow$ = this.getNext$(currentRow$, key$ === keyArrowDown$ ? 1 : -1)
            if (!nextRow$) return
            stopEvent$(event$)
            this.activateRow$(nextRow$)
            return
        }

        const rowHeight$ = this.fixed_row_height$
        const bodyHeight$ = this.bodyHeight$
        const visibleRowCount$ = Math.max(1, Math.floor(bodyHeight$ / rowHeight$))
        const currentIndex$ = this.rowsAfter$(currentRow$, -1)
        const visibleTop$ = this.containerRef$.current!.scrollTop
        const firstVisibleIndex$ = Math.ceil(visibleTop$ / rowHeight$)
        const lastVisibleIndex$ = Math.floor((visibleTop$ + bodyHeight$) / rowHeight$) - 1

        if (key$ === keyPageDown$) {
            const shift$ = currentIndex$ < lastVisibleIndex$
                ? lastVisibleIndex$ - currentIndex$
                : visibleRowCount$ - 1
            const targetRow$ = this.getRowAtShift$(currentRow$, Math.max(1, shift$))
            if (targetRow$ === currentRow$) return
            const targetIndex$ = this.rowsAfter$(targetRow$, -1)
            const scrollTop$ = Math.max(0, (targetIndex$ + 1) * rowHeight$ + 10 - bodyHeight$)
            stopEvent$(event$)
            this.activateRow$(targetRow$, scrollTop$)
            return
        }

        const shift$ = currentIndex$ > firstVisibleIndex$
            ? currentIndex$ - firstVisibleIndex$
            : visibleRowCount$ - 1
        const targetRow$ = this.getRowAtShift$(currentRow$, -Math.max(1, shift$))
        if (targetRow$ === currentRow$) return
        const targetIndex$ = this.rowsAfter$(targetRow$, -1)
        stopEvent$(event$)
        this.activateRow$(targetRow$, Math.max(0, targetIndex$ * rowHeight$ - 10))
    }

    reversHierarchy$ = (row: Row<R>) => {
        const id = row.id
        const toggle$ = this.item$.window_controller_$?.window_toggle_expansion_$
        if (toggle$) {
            toggle$(id, !this.isIdOpen$(row))
            return
        }
        if (this.openClosedTreeSet$.has(id)) this.openClosedTreeSet$.delete(id)
        else this.openClosedTreeSet$.add(id)
    }

    onClickHierarchy$ = (row: Row<R>, e: any) => {
        stopEvent$(e)
        this.toggleHierarchy$(row)
    }

    toggleHierarchy$ = (row: Row<R>) => {
        if (!this.hasExpandableChildren$(row)) return
        if (row) this.renderedRows$.delete(row.id)
        if (this.searchRows$) {
            const current$ = this.currentRow$
            const selectedWasVisible$ = this.item$.select_parent_on_search_collapse_$ && current$ && this.inSearchResult$(current$)
            this.searchRows$.toggle$(row)
            if (selectedWasVisible$ && !this.inSearchResult$(current$) && !this.activateRow$(row)) this.searchRows$.toggle$(row)
            this.propsUpdated$ = 1
            this.rerenderTable$()
            return
        }
        this.reversHierarchy$(row)
        if (this.item$.window_controller_$?.window_toggle_expansion_$) {
            // A window controller may remove hidden payload rows while collapsing.
            // Resolve its selected parent before trying to navigate the old child.
            const current$ = this.item$.current_row$
            this.currentRow$ = current$ ? this.data_path$.resolve_current_data$(current$) : undefined
            this.propsUpdated$ = 1
            this.rerenderTable$()
            return
        }
        const previousCurrentRow$ = this.currentRow$
        if (this.updateCurrentRowIfHidden$()) {
            const event$ = {item$: this.item$, cancel$: false}
            this.item$.on_before_row_change$?.(event$)
            if (event$.cancel$) {
                this.currentRow$ = previousCurrentRow$
                this.reversHierarchy$(row)
            } else if (this.currentRow$) {
                this.item$.current_row$ = this.data_path$.get_current_row$(this.currentRow$)
            }
        }
        this.propsUpdated$ = 1
        this.rerenderTable$()
    }

    editableRowSearchText$ = (row$: Row<R>) => this.column_plan$.fields$.map(field$ => {
        const path$ = proxyPath$(field$.path$)
        return path$ ? tableCellText$(getFormDataByPath(this.form$, path$, row$), treeColumnValueType$(field$)) : ""
    }).join(" ")

    onScroll$ = () => {
        if (this.inline$.handleScroll$()) return
        const {containerRef$: {current}, fixed_row_height$, rowsBefore$} = this
        const top$ = this.item$.window_controller_$ ? this.windowGeometry$.read$(current!.scrollTop) : current!.scrollTop
        this.item$.window_controller_$?.window_viewport_$(top$ / fixed_row_height$, this.bodyHeight$ / fixed_row_height$)
        const expectBefore = Math.floor(Math.max(0, top$ - this.bodyHeight$ / 2) / fixed_row_height$)
        if (expectBefore !== rowsBefore$ || Math.floor(top$ / fixed_row_height$) + 1 !== this.viewport$.first$ ||
            Math.ceil((top$ + this.bodyHeight$) / fixed_row_height$) !== this.viewport$.last$) this.rerenderBody$()
    }

    onWindowWheel$ = (event$: WheelEvent) => {
        if (!this.item$.window_controller_$ || !this.windowGeometry$.compressed$ || !event$.deltaY || event$.ctrlKey || event$.shiftKey) return
        event$.preventDefault()
        const unit$ = event$.deltaMode === 1 ? this.fixed_row_height$ : event$.deltaMode === 2 ? this.bodyHeight$ : 1
        if (event$.deltaX && this.containerRef$.current) this.containerRef$.current.scrollLeft += event$.deltaX * unit$
        this.windowGeometry$.move$(event$.deltaY * unit$)
        this.wheelFrame$ ??= requestAnimationFrame(() => {
            this.wheelFrame$ = undefined
            this.rerenderBody$()
        })
    }

   TColgroup$ = () => {
        const columns$ = this.column_layout$.columns$
        return <colgroup>{this.selection$.width$ > 0 && <col style={{width: this.selection$.width$}}/>}{columns$.length
            ? columns$.map((column$, index$) => <col key={column$.id$}
                data-width-source={__IS_DEV__ ? this.column_width_policies$[index$]?.source$ : undefined}
                data-logical-width={__IS_DEV__ ? this.column_width_policies$[index$]?.logical_width$ ?? undefined : undefined}
                data-width-type={__IS_DEV__ ? this.column_width_policies$[index$]?.trace$?.type_name$ : undefined}
                style={{
                width: column$.actual_css_pixels$,
                minWidth: column$.actual_css_pixels$,
                maxWidth: column$.actual_css_pixels$,
            }}/>)
            : this.column_plan$.automatic$ ? <col key="auto$"/> : null}{this.rowTools$ && <col style={{width: this.rowToolsWidth$}}/>}</colgroup>
    }

    // Cached virtual rows inherit live pixel offsets from the table during a drag.
    fixedOffsets$() {
        const sides$ = this.column_plan$.fixing$
        const css$: Record<string, string> = {}
        for (const side$ of ["left", "right"] as const) {
            let offset$ = side$ === "left" ? this.selection$.width$ : this.rowToolsWidth$
            for (let step$ = 0; step$ < sides$.length; step$++) {
                const index$ = side$ === "left" ? step$ : sides$.length - 1 - step$
                if (sides$[index$] !== side$) continue
                css$["--ts-fixed-" + index$] = offset$ + "px"
                offset$ += this.column_layout$.columns$[index$]?.actual_css_pixels$ ?? 0
            }
        }
        return css$
    }

    fixedCellProps$(index$: number | "selection" | "tools") {
        const sides$ = this.column_plan$.fixing$
        const side$ = index$ === "selection" ? "left" : index$ === "tools" ? "right" : sides$[index$]
        if (!side$) return
        const edge$ = side$ === "left" ? this.column_plan$.leftEdge$ : this.column_plan$.rightEdge$
        if (edge$ < 0) return
        return {"data-fixed": side$, "data-fixed-edge": index$ === edge$ ? "1" : undefined,
            style: {[side$]: typeof index$ === "number" ? "var(--ts-fixed-" + index$ + ")" : 0}}
    }

    THead$ = () => {
        const columns$ = this.column_plan$.columns$
        if (this.item$.header$ === false || !columns$.length && !this.selection$.enabled$) return null
        return <thead data-wrap={this.item$.header_height$ > 1 || columns$.some(column$ => column$.item$.title_height$ > 1) || undefined}><tr aria-rowindex={1} style={{height: this.headerHeight$}}>{this.selection$.width$ > 0 && <th {...this.fixedCellProps$("selection")} className={styles.selectionCell}><SelectRowsHeader$ table$={this}/></th>}{columns$.map((column$, index$) => <th key={column$.item$.name$} {...this.fixedCellProps$(index$)}
            className={this.selection$.reusedCheck$ === column$ ? styles.selectionCell : undefined}
            data-column-id={__IS_DEV__ ? column$.item$.name$ : undefined}
            aria-label={column$.type$ === "field" && column$.check_box$ && column$.item$.show_in_header$ === false ? "Selected"
                : treeColumnTitleHidden$(column$) ? treeColumnTitle$(column$.item$) : undefined}
            title={treeColumnTitleHidden$(column$) ? column$.item$.tooltip$ || treeColumnTitle$(column$.item$) : undefined}
            draggable={this.reorderableColumn$(column$) && !!this.declaredColumnForNode$(column$)}
            onDragStart={event$ => this.startColumnDrag$(column$, event$)}
            onDragOver={event$ => this.allowColumnDrop$(column$, event$)}
            onDrop={event$ => this.dropColumn$(column$, event$)}
            onDragEnd={() => this.column_drag_item$ = undefined}>
            {this.selection$.reusedCheck$ === column$ ? <SelectRowsHeader$ table$={this}/> : <TreeColumnHeader$ column$={column$} item$={this.item$} onSelectField$={field$ => this.setContextField$(field$)}/>}
            {this.resizableColumn$(column$) && <span className={styles.tableColumnResizeHandle}
                draggable={false}
                role="separator" aria-orientation="vertical" aria-label={`Resize ${treeColumnTitle$(column$.item$)}`}
                data-column-resize={__IS_DEV__ ? column$.item$.name$ : undefined}
                onPointerDown={event$ => this.startColumnResize$(index$, event$)}
                onPointerMove={this.onColumnResizePointerMove$}
                onPointerUp={this.onColumnResizePointerUp$}
                onPointerCancel={this.onColumnResizePointerCancel$}
                onLostPointerCapture={this.onColumnResizeLostCapture$}/>}
        </th>)}{!columns$.length && this.column_plan$.automatic$ && <th/>}{this.rowTools$ && <th {...this.fixedCellProps$("tools")} aria-hidden="true"/>}</tr></thead>
    }

    get bodyHeight$() {
        const {containerRef$, tableRef$} = this
        // clientHeight is rounded, while the header can have a fractional CSS height.
        // Leave one pixel for that rounding so a short window cannot create a scrollbar.
        return Math.max(0, Math.floor(containerRef$.current!.clientHeight
            - (tableRef$.current!.tHead?.getBoundingClientRect().height ?? 0) - (tableRef$.current!.tFoot?.getBoundingClientRect().height ?? 0) - 1))
    }

    WindowBody$ = () => {
        const t = this
        ;(t as any).rerenderBody_$ = useState(0)[1]
        useEffect(() => () => { (t as any).rerenderBody_$ = undefined }, [])
        const window$ = t.item$.window_controller_$!
        const height$ = t.fixed_row_height$
        const bodyHeight$ = t.containerRef$.current && t.tableRef$.current ? Math.max(0, t.bodyHeight$) : 0
        const screen$ = Math.max(1, Math.ceil(bodyHeight$ / height$))
        // Unknown total has no logical rows yet; viewport measurement still starts the initial request.
        const total$ = window$.window_total_$ ?? 0
        const geometry$ = t.windowGeometry$
        const previousTop$ = geometry$.read$(t.containerRef$.current?.scrollTop ?? 0) / (t.windowRowHeight$ ?? height$)
        t.windowRowHeight$ = height$
        if (t.containerRef$.current) t.scrollBudget$ ??= measureScrollBudget$(t.containerRef$.current.ownerDocument)
        geometry$.configure$(total$ * height$, bodyHeight$, t.scrollBudget$ ?? total$ * height$)
        const wheelTop$ = geometry$.take$()
        const explicitTop$ = window$.window_scroll_$
        let top$ = explicitTop$ ?? (wheelTop$ === undefined ? previousTop$ : wheelTop$ / height$)
        if (t.currentMakeVisible$ && explicitTop$ === undefined && t.currentRow$) {
            const index$ = window$.window_index_$(t.currentRow$.id)
            if (index$ !== undefined && (index$ < top$ || index$ + 1 > top$ + bodyHeight$ / height$))
                top$ = index$ < top$ ? index$ : index$ + 1 - bodyHeight$ / height$
        }
        top$ = Math.max(0, Math.min(top$, Math.max(0, total$ - bodyHeight$ / height$)))
        const physicalTop$ = geometry$.physicalFor$(top$ * height$)
        const first$ = Math.max(0, Math.floor(top$ - screen$ / 2))
        const last$ = Math.min(total$, Math.ceil(top$ + screen$ * 1.5))
        t.rowsBefore$ = first$
        if (t.propsUpdated$ || t.renderedAppearance$ !== window$.window_appearance_plan_$) {
            t.renderedAppearance$ = window$.window_appearance_plan_$
            t.renderedRows$.clear()
        }
        t.propsUpdated$ = 0
        t.currentMakeVisible$ = 0
        const keep$ = new Set<number>()
        const rows$: ReactNode[] = []
        t.firstRow$ = t.lastRow$ = undefined
        for (let index$ = first$; index$ < last$; index$++) {
            const id$ = window$.window_row_id_$(index$)
            const row$ = id$ === undefined ? undefined : t.data_path$.getById(id$)
            if (row$) {
                keep$.add(row$.id)
                t.firstRow$ ??= row$
                t.lastRow$ = row$
                rows$.push(t.rowElement$(row$, index$ + 1 + t.headerRows$))
            } else {
                // Placeholders have no Tree row, subscriptions, click or animation.
                rows$.push(<tr key={`loading-${index$}`} data-loading-row="" aria-rowindex={index$ + 1 + t.headerRows$} aria-label="Loading row"
                    style={{height: height$ + "px", "--v-t-row-height": height$ + "px"} as React.CSSProperties}>
                    {t.selection$.width$ > 0 && <td {...t.fixedCellProps$("selection")}/>}
                    {(t.column_plan$.columns$.length ? t.column_plan$.columns$.map(column$ => column$.item$.name$)
                        : t.column_plan$.automatic$ ? ["auto$"] : []).map((key$, index$) =>
                        <td key={key$} {...t.fixedCellProps$(index$)}><div className={styles.tableCellContent}><div className={styles.tableColumnPart}>…</div></div></td>)}
                    {t.rowTools$ && <td {...t.fixedCellProps$("tools")}/>}
                </tr>)
            }
        }
        for (const id$ of t.renderedRows$.keys()) if (!keep$.has(id$)) t.renderedRows$.delete(id$)
        useLayoutEffect(() => {
            const container$ = t.containerRef$.current
            if (!container$ || !t.tableRef$.current) return
            if (bodyHeight$ > 0) {
                if (explicitTop$ !== undefined) window$.window_take_scroll_$()
                if (Math.abs(container$.scrollTop - physicalTop$) > 0.5) container$.scrollTop = physicalTop$
                geometry$.applied$(top$ * height$, container$.scrollTop)
                t.updateViewport$(top$, t.bodyHeight$ / height$, total$)
                window$.window_viewport_$(top$, t.bodyHeight$ / height$)
            } else if (t.bodyHeight$ > 0) t.rerenderBody$()
        })
        return <tbody ref={t.bodyRef$} data-row-offset-odd={first$ % 2 === 1 || undefined}
                      data-window-start={window$.window_start_$} data-window-length={window$.window_length_$} data-window-total={window$.window_total_$}>
            {!!first$ && <tr aria-hidden="true" data-start="" ref={t.dataStartRowRef$} style={{height: Math.max(0, physicalTop$ - (top$ - first$) * height$) + "px"}}/>}
            {rows$}
            {total$ > 0 && <tr aria-hidden="true" data-end="" ref={t.dataEnsRowRef$} style={{height: Math.max(0, Math.max(geometry$.physicalHeight$, bodyHeight$) - physicalTop$ - (last$ - top$) * height$) + "px"}}/>}
        </tbody>
    }

    Tbody$ = () => {
        const t = this

        ;(t as any).rerenderBody_$ = useState(0)[1]
        useEffect(() => () => (t as any).rerenderBody_$ = undefined, [])
        useLayoutEffect(() => {
            t.form$?.prune_deleted_table_fill_check_messages_$(t.item$)
        }, [t.data_path$, t.data_path$?.rVer])

        const {
            containerRef$,
            rerenderBody$,
            renderedRows$,
            bodyRef$,
            dataStartRowRef$,
            dataEnsRowRef$,
            propsUpdated$,
            fixed_row_height$
        } = t
        // A filtered-out selection still owns the form's details and route. Only the viewport needs a visible anchor.
        const currentRow$ = t.currentRow$ && t.inSearchResult$(t.currentRow$) ? t.currentRow$ : t.searchRows$?.rows$[0]

        const containerCurrent = containerRef$.current
        const bodyHeight$ = containerCurrent ? t.bodyHeight$ : 0
        // Reconciliation can remove the viewport anchor while retaining the selected row.
        // Rebuild from that live row instead of traversing an absent/deleted anchor.
        if (currentRow$ && (bodyHeight$ <= 0 || !t.firstRow$ ||
            propsUpdated$ && (!t.data_path$.getById(t.firstRow$) || !t.inSearchResult$(t.firstRow$)))) t.currentMakeVisible$ = 1
        const currentMakeVisible$ = t.currentMakeVisible$
        const doRerender = currentRow$ && !containerCurrent
        let scrollTopToSet$: number | undefined
        const result: Row<R>[] = []
        if (!currentRow$) {
            t.firstRow$ = t.lastRow$ = undefined
            t.rowsBefore$ = t.totalRows$ = 0
        } else if (containerCurrent) {
            let firstRow: Row<R> | undefined

            if (currentMakeVisible$ && bodyHeight$ > 0) {
                const currentIndex$ = t.rowsAfter$(currentRow$, -1)
                t.totalRows$ = currentIndex$ + 1 + t.rowsAfter$(currentRow$, 1)
                const currentTop$ = currentIndex$ * fixed_row_height$
                const currentBottom$ = currentTop$ + fixed_row_height$
                const visibleTop$ = containerCurrent.scrollTop
                const visibleBottom$ = visibleTop$ + bodyHeight$
                let targetScrollTop$ = visibleTop$
                const nextCurrentRow$ = t.data_path$.get_current_row$(currentRow$)
                const firstRenderedCurrentRow$ = t.firstRenderedCurrentRow$
                const isFirstRenderedCurrentRow$ = firstRenderedCurrentRow$ &&
                    t.data_path$.same_current_row$(firstRenderedCurrentRow$, nextCurrentRow$)
                if (isFirstRenderedCurrentRow$) {
                    targetScrollTop$ = currentTop$ + fixed_row_height$ / 2 - bodyHeight$ / 2
                } else if (currentTop$ < visibleTop$) {
                    targetScrollTop$ = currentTop$ - 10
                } else if (currentBottom$ > visibleBottom$) {
                    targetScrollTop$ = currentBottom$ + 10 - bodyHeight$
                }
                const maxScrollTop$ = Math.max(0, t.totalRows$ * fixed_row_height$ - bodyHeight$)
                targetScrollTop$ = Math.max(0, Math.min(targetScrollTop$, maxScrollTop$))
                if (targetScrollTop$ !== visibleTop$) scrollTopToSet$ = targetScrollTop$

                const expectBefore$ = ~~(Math.max(0, targetScrollTop$ - bodyHeight$ / 2) / fixed_row_height$)
                firstRow = currentRow$
                let firstRowIndex$ = currentIndex$
                while (firstRow && firstRowIndex$ > expectBefore$) {
                    firstRow = t.getNext$(firstRow, -1)
                    firstRowIndex$--
                }
                t.rowsBefore$ = firstRowIndex$
            } else {
                // An auto-sized list needs a real row to acquire its first viewport height.
                firstRow = t.firstRow$ ?? currentRow$
                if (propsUpdated$) {
                    firstRow = t.getNext$(firstRow, 0)
                    t.rowsBefore$ = t.rowsAfter$(firstRow, -1)
                    t.totalRows$ = firstRow ? t.rowsBefore$ + 1 + t.rowsAfter$(firstRow, 1) : 0
                }
                const expectBefore = Math.floor(Math.max(0, containerCurrent.scrollTop - bodyHeight$ / 2) / fixed_row_height$)
                while (firstRow && t.rowsBefore$ !== expectBefore) {
                    const shift = t.rowsBefore$ > expectBefore ? -1 : 1
                    firstRow = t.getNext$(firstRow, shift)
                    t.rowsBefore$ += shift
                }
            }

            const windowSize$ = Math.ceil(bodyHeight$ * 2 / fixed_row_height$) + 1
            for (let row$ = firstRow; row$ && result.length < windowSize$; row$ = t.getNext$(row$, 1)) {
                result.push(row$)
            }
            t.firstRow$ = result[0]
            t.lastRow$ = result.at(-1)

            if (bodyHeight$ > 0 && (propsUpdated$ || t.currentMakeVisible$)) {
                t.propsUpdated$ = 0
                t.currentMakeVisible$ = 0
                renderedRows$.clear()
            }
        }

        useLayoutEffect(() => {
            const container$ = containerRef$.current
            if (!container$ || !t.tableRef$.current) return
            if (scrollTopToSet$ !== undefined) {
                container$.scrollTop = scrollTopToSet$
                if (currentRow$ && t.inline$.session$?.row$ === currentRow$) t.inline$.session$?.control$?.focus_$?.()
            }
            // The pager changes the available height. Using the pre-commit height here
            // can alternately show and hide it when a row just fits after a resize.
            const layoutHeight$ = t.bodyHeight$
            if (doRerender || currentRow$ && bodyHeight$ <= 0 && layoutHeight$ > 0) rerenderBody$()
            t.updateViewport$(container$.scrollTop / fixed_row_height$, layoutHeight$ / fixed_row_height$, t.totalRows$)
        })

        // Keep a vetoed editor mounted while the user scrolls past its virtual window.
        const visible$ = result.map((row$, offset$) => ({row$, index$: t.rowsBefore$ + offset$}))
        const active$ = t.inline$.session$?.row$
        if (active$ && !result.includes(active$) && t.data_path$.getById(active$.id) === active$) {
            const pinned$ = {row$: active$, index$: t.rowsAfter$(active$, -1)}
            if (pinned$.index$ < t.rowsBefore$) visible$.unshift(pinned$)
            else visible$.push(pinned$)
        }
        const nodes$: ReactNode[] = []
        let cursor$ = 0
        for (const {row$, index$} of visible$) {
            if (index$ > cursor$) nodes$.push(<tr key={`gap-${cursor$}`} aria-hidden="true" data-start=""
                ref={cursor$ === 0 ? dataStartRowRef$ : undefined} style={{height: (index$ - cursor$) * fixed_row_height$}}/>)
            nodes$.push(t.rowElement$(row$, index$ + t.headerRows$ + 1))
            cursor$ = index$ + 1
        }
        nodes$.push(<tr key="end" aria-hidden="true" data-end="" ref={dataEnsRowRef$}
            style={bodyHeight$ > 0 ? {height: Math.max(0, Math.max(t.totalRows$ * fixed_row_height$, bodyHeight$) - cursor$ * fixed_row_height$)} : undefined}/>)
        return <tbody ref={bodyRef$} data-row-offset-odd={t.rowsBefore$ % 2 === 1 || undefined}>{nodes$}</tbody>
    }
}

function AutoCell<R extends object>({row$, use$}: {row$: Row<R>, use$: <T extends any[]>(...p: T) => T}) {
    const [row] = use$(row$)
    return <>{String(row)}</>
}

function TreeTableRow<R extends object>({tableState$, row$, index$}: {tableState$: TreeTableState<R>, row$: Row<R>, index$: number}) {
    const rowRef$ = useRef<HTMLTableRowElement>(null)
    const [hot$, setHot$] = useState(false)
    const disclosureRef$ = useRef<HTMLDivElement>(null)
    const cellRefs$ = useRef(new Map<TreeColumnFieldNode<R>, {element$?: HTMLElement; ref_$(element$: HTMLElement | null): (() => void) | undefined}>())
    const cellAppearance$ = useRef<(field$: TreeColumnFieldNode<R>, element$: HTMLElement) => void>(undefined)
    useLayoutEffect(() => {
        for (const [field$, entry$] of cellRefs$.current) if (entry$.element$) cellAppearance$.current?.(field$, entry$.element$)
    })
    useLayoutEffect(() => {
        if (!rowRef$.current) return
        if (!tableState$.interaction_registration_$) tableState$.initializeInteraction$()
        return tableState$.interaction_registration_$?.register_$(row$, rowRef$.current, () => disclosureRef$.current)
    }, [tableState$, row$])
    const {onClickHierarchy$, fixed_row_height$, currentRow$, isIdOpen$, tr_props$} = tableState$
    const setState = useState(0)[1]
    const {renderedRows$, form$, item$} = tableState$
    const activeCheck$ = tableState$.inline$.session$
    const checkItem$ = activeCheck$?.row$ === row$ && activeCheck$.field$.check_box$ ? activeCheck$.field$.item$ : undefined
    useLayoutEffect(() => {
        if (!checkItem$) return
        const el$ = rowRef$.current?.querySelector<HTMLInputElement>('[data-editing-cell] input[type="checkbox"]')
        if (!el$) return
        el$.focus({preventScroll: true})
        const leave$ = () => tableState$.inline$.session$ === activeCheck$ ? tableState$.inline$.finish$(false, true) : true
        item$.try_deactivate_$ = leave$
        item$.contains_element_$ = element$ => !!tableState$.containerRef$.current?.contains(element$)
        return () => {
            if (item$.try_deactivate_$ === leave$) {
                delete item$.try_deactivate_$
                delete item$.contains_element_$
            }
        }
    }, [checkItem$, activeCheck$, row$, tableState$, item$])
    const rowPath$ = item$.rowPath_$
    const paths$ = new Map()
    const id = row$.id
    form$.listeners_$.set(setState, {paths$, row$})
    useEffect(() => () => {
        form$.listeners_$.delete(setState)
        renderedRows$.delete(id)
    }, [])

    const use$ = <T extends any[]>(...p: T) => p.map(dep => {
        const path = dep?.[PROXY_PATH]
        if (path) {
            dep = getFormDataByPath(form$, path, row$, "binding")
            paths$.set(path, {value$: dep, valueString$: "" + dep, attribute$: 0})
        }
        return dep
    }) as T

    const trProps = tr_props$?.(use$, rowPath$)
    const rowProps: any = {
        ...trProps,
        "aria-rowindex": index$,
        "aria-selected": trProps?.["aria-selected"] ?? (tableState$.selection$.enabled$ ? tableState$.selection$.has$(tableState$.selection$.key$(row$) ?? []) : currentRow$ === row$),
        "aria-level": tableState$.hierarchical$ ? row$.depth + 1 : undefined,
        "aria-expanded": tableState$.hierarchical$ && tableState$.hasExpandableChildren$(row$) ? isIdOpen$(row$) : undefined,
        ref: rowRef$,
        onPointerEnter: () => {if (tableState$.rowTools$) setHot$(true)},
        onPointerLeave: () => setHot$(false),
        onFocus: () => {if (tableState$.rowTools$) setHot$(true)},
        onContextMenu: (event$: React.MouseEvent<HTMLTableRowElement>) => {
            const tr$ = event$.currentTarget
            const start$ = tableState$.selection$.width$ ? 1 : 0
            // The hover toolbar may paint over a data cell. A context click still refers to the column underneath.
            const column$ = tableState$.column_plan$.columns$.find((_, index$) => {
                const rect$ = tr$.cells[start$ + index$]?.getBoundingClientRect()
                return rect$ && event$.clientX >= rect$.left && event$.clientX < rect$.right
            })
            const field$ = column$?.type$ === "field" ? column$.item$ : undefined
            if (tableState$.openRowMenu$(row$, field$, tr$, {x: event$.clientX, y: event$.clientY})) event$.preventDefault()
        },
        style: {
            ...trProps?.style,
            "--ts-fixed-row-bg": trProps?.style?.backgroundColor,
            height: fixed_row_height$ + "px",
            "--v-t-row-height": fixed_row_height$ + "px",
        },
        onClick: async (event$: React.MouseEvent) => {
            const toggle$ = event$.ctrlKey || event$.metaKey
            if (tableState$.inline$.session$ && !await tableState$.inline$.finish$(false)) return
            tableState$.onClick$(row$, undefined, toggle$)
        },
        onDoubleClick: (event$: React.MouseEvent<HTMLTableRowElement>) => {
            trProps?.onDoubleClick?.(event$)
            if (event$.defaultPrevented || event$.target instanceof HTMLInputElement ||
                event$.target instanceof HTMLButtonElement ||
                event$.target instanceof HTMLElement && event$.target.dataset.hierarchy !== undefined) return
            tableState$.onDoubleClick$(row$)
        },
    }

    if (currentRow$ === row$) rowProps["data-active"] = ""
    if (tableState$.searchRows$?.matches$.has(row$.id)) rowProps["data-search-match"] = ""
    if (row$.depth) rowProps.style["--lvl"] = row$.depth

    const hierarchy = !tableState$.hasExpandableChildren$(row$) ? 2 : isIdOpen$(row$) ? 1 : 0
    const hierarchyEnabled$ = item$.window_controller_$?.window_hierarchy_$ !== false
    const {columns$, fields$} = tableState$.column_plan$
    const [groupCaption$] = use$(item$.window_controller_$?.window_group_caption_$?.(rowPath$))
    if (typeof groupCaption$ === "string") return <tr {...rowProps} data-group-row="">
        <td colSpan={Math.max(1, columns$.length) + (tableState$.selection$.width$ ? 1 : 0) + Number(tableState$.rowTools$)} onPointerEnter={updateCellOverflowTooltip$}>
            <div className={styles.tableCellContent}>
                {hierarchyEnabled$ && <div ref={disclosureRef$} data-hierarchy={hierarchy} onClick={e => onClickHierarchy$(row$, e)}/>}
                <div className={styles.tableColumnPart}><div className={styles.tableColumnValue}>{groupCaption$}</div></div>
            </div>
        </td>
    </tr>
    const pathValues$ = use$(...fields$.map(field$ => field$.path$))
    const fieldValues$ = new Map(fields$.map((field$, index$) => [field$, pathValues$[index$]]))
    const mainTable$ = (item$.data_path$ as {main_table$?: Md_root | null} | undefined)?.main_table$
    const standardPictureSet$ = typeof mainTable$ === "function" && [md_document, md_catalog, md_enum, md_characteristic_type_plan, md_chart_of_accounts]
        .some(base$ => isSubtype$(mainTable$, base$))
    const rowPicturePath$ = item$.row_picture_data_path$ || (standardPictureSet$
        ? (rowPath$ as Record<string, unknown>)[keyNames$.default_picture_$]
        : undefined)
    const [rowPictureValue$] = rowPicturePath$ === undefined ? [undefined] : use$(rowPicturePath$)
    const rowPictureValueType$ = rowPicturePath$ && (typeof rowPicturePath$ === "object" || typeof rowPicturePath$ === "function")
        ? item$.window_controller_$?.window_row_value_type_$?.(rowPicturePath$ as object)
        : undefined
    const normalizedRowPictureValue$ = rowPictureValue$ != null && isSubtype$(rowPictureValueType$, md_boolean)
        ? rowPictureValue$ === true || rowPictureValue$ === 1
        : rowPictureValue$
    const suppliedPicture$ = item$.rows_picture$?.icon$
    const pictureSet$: readonly (IconifyIcon | string)[] | undefined = Array.isArray(suppliedPicture$)
        ? suppliedPicture$ as readonly (IconifyIcon | string)[]
        : suppliedPicture$ ? [suppliedPicture$ as IconifyIcon | string] : undefined
    let rowPictureLabel$: string | undefined
    let rowPictureIcon$: IconifyIcon | string | undefined
    if (normalizedRowPictureValue$ instanceof sys_ui_picture) {
        const icon$ = normalizedRowPictureValue$.icon$
        rowPictureIcon$ = Array.isArray(icon$) ? icon$[0] : icon$
    } else if (typeof normalizedRowPictureValue$ === "string") {
        rowPictureIcon$ = normalizedRowPictureValue$ || undefined
    } else {
        const index$ = typeof normalizedRowPictureValue$ === "boolean"
            ? normalizedRowPictureValue$ ? 0 : 1
            : typeof normalizedRowPictureValue$ === "number" && Number.isInteger(normalizedRowPictureValue$) ? normalizedRowPictureValue$ : -1
        if (index$ >= 0) {
            const defaultPath$ = proxyPath$(rowPicturePath$)
            const standardIndex$ = defaultPath$?.length === 2 && defaultPath$[1] === keyNames$.default_picture_$
            if (!suppliedPicture$ && standardPictureSet$ && mainTable$ && (standardIndex$ || index$ <= 1)) {
                const picture$ = standardRowPicture$(mainTable$, index$, hierarchy === 1)
                rowPictureIcon$ = picture$.icon$
                rowPictureLabel$ = picture$.label$
            } else rowPictureIcon$ = pictureSet$?.[standardIndex$ ? index$ & 1 : index$]
        }
    }
    const rowPicture$ = !rowPictureIcon$ ? null
        : typeof rowPictureIcon$ === "string" && /^(?:https?:\/\/|data:image\/|blob:|\/)/.test(rowPictureIcon$)
            ? <img className={styles.tableRowPicture} src={rowPictureIcon$} alt="" aria-hidden="true"
                   onError={event$ => { event$.currentTarget.hidden = true }}/>
            : rowPictureLabel$ ? <span role="img" aria-label={rowPictureLabel$} title={rowPictureLabel$}><Icon className={styles.tableRowPicture} icon={rowPictureIcon$} aria-hidden="true"/></span>
                : <Icon className={styles.tableRowPicture} icon={rowPictureIcon$} aria-hidden="true"/>
    const appearance$ = item$.window_controller_$?.window_row_appearance_$?.(name$ =>
        use$((rowPath$ as Record<string, unknown>)[name$])[0])
    const fieldAppearance$ = new Map(fields$.map(field$ => [field$, appearance$?.(field$.item$, !!field$.custom_cell$)]))
    cellAppearance$.current = (field$, element$) => {
        const format$ = fieldAppearance$.get(field$)
        const previous$ = element$.dataset.appearanceClass
        if (previous$ && previous$ !== format$?.className$) element$.classList.remove(...previous$.split(/\s+/).filter(Boolean))
        if (format$?.className$) {
            element$.classList.add(...format$.className$.split(/\s+/).filter(Boolean))
            element$.dataset.appearanceClass = format$.className$
        } else delete element$.dataset.appearanceClass
        if (format$?.css$ || element$.style.length) element$.style.cssText = format$?.css$ ?? ""
    }
    const appearanceRef$ = (field$: TreeColumnFieldNode<R>) => {
        let entry$ = cellRefs$.current.get(field$)
        if (!entry$) {
            const next$ = {element$: undefined as HTMLElement | undefined, ref_$(element$: HTMLElement | null) {
                if (!element$) return
                next$.element$ = element$
                cellAppearance$.current?.(field$, element$)
                const unregister$ = tableState$.interaction_registration_$?.register_cell_$(row$, field$.item$, element$)
                return () => { unregister$?.(); next$.element$ = undefined; cellRefs$.current.delete(field$) }
            }}
            cellRefs$.current.set(field$, entry$ = next$)
        }
        return entry$.ref_$
    }
    const renderCheckBox$ = (field$: TreeColumnFieldNode<R>) => {
            const checkField$ = field$.item$ as sys_ui_f_field_check_box & RuntimeItem<any>
            const [rowValue$] = use$(rowPath$)
            const value$ = fieldValues$.get(field$)
            const valueType$ = treeColumnValueType$(field$)
            const numberMode$ = valueType$ && isSubtype$(valueType$, md_number)
                ? (valueType$ as typeof md_number).mode$
                : undefined
            const numeric$ = numberMode$ === sys_number_mode.checkbox$
            const numericValue$ = value$ === 1 ? 1 : value$ === 2 ? 2 : 0
            const threeState$ = checkField$.three_state$ === true || numeric$
            const indeterminate$ = threeState$ && (numeric$ ? numericValue$ === 2 : value$ == null)
            const directly$ = checkField$.edit_mode$ === ui_enum_column_edit_mode.directly$
            const readOnly$ = checkField$.read_only$ === true ||
                checkField$.read_only$ == null && checkField$.attributes$?.data_path$?.frozen$ === true ||
                form$.item_read_only_$(checkField$)
            const inline$ = tableState$.inline$, configured$ = inline$.configured$()
            const active$ = inline$.session$?.row$ === row$ && inline$.session$?.field$.item$ === checkField$
            const editable$ = (directly$ || active$) && item$.enabled$ !== false && checkField$.enabled$ !== false &&
                !readOnly$ && !item$.read_only$ && !form$.item_read_only_$(item$)
            const changeValue$ = () => {
                const path$ = proxyPath$(checkField$.data_path$)
                if (!path$?.length) throw new Error(`Checkbox column ${checkField$.name$} has no data path`)
                let target$ = rowValue$ as Record<string, unknown>
                for (const key$ of path$.slice(1, -1)) target$ = target$[key$] as Record<string, unknown>
                target$[path$.at(-1)!] = numeric$
                    ? numericValue$ === 0 ? 1 : numericValue$ === 1 ? 2 : 0
                    : threeState$ ? value$ == null ? true : value$ === true ? false : null
                        : value$ !== true
                form$.clear_fill_check_messages_for_table_cell_$(item$, row$, checkField$)
                form$.notify_interactive_change_$(checkField$)
                checkField$.on_change$?.({item$: checkField$})
                if (configured$ && inline$.session$?.row$ === row$) {
                    inline$.session$.changed$ = true
                    item$.on_change$?.({item$})
                }
            }
            return <label
                className={`${fieldStyles.fieldCheckBox} ${fieldStyles.fieldCheckBoxCell}`}
                data-direct={directly$ || undefined}
                data-editable={editable$ || undefined}
                onClick={event$ => {
                    if (directly$) event$.stopPropagation()
                }}
            >
                <input
                    type="checkbox"
                    aria-label={checkField$.title$ || checkField$.attributes$?.data_path$?.description$ || "Checked"}
                    aria-readonly={!editable$ || undefined}
                    tabIndex={editable$ && !configured$ ? 0 : -1}
                    checked={numeric$ ? numericValue$ === 1 : value$ === true}
                    disabled={directly$ && !editable$}
                    ref={element$ => {
                        if (element$) element$.indeterminate = indeterminate$
                    }}
                    onClick={event$ => {
                        if (!editable$) return
                        event$.stopPropagation()
                        if (configured$) {
                            if (!inline$.simple$(row$)) {
                                if (tableState$.activateRow$(row$)) void tableState$.edit_row_$()
                                return
                            }
                            void inline$.select$(row$, field$, true).then(ok$ => {
                                if (ok$ && inline$.eligible$(row$, field$) && inline$.session$?.row$ === row$ &&
                                    inline$.session$?.field$.item$ === checkField$) changeValue$()
                            })
                        } else if (tableState$.onClick$(row$)) changeValue$()
                        else event$.preventDefault()
                    }}
                    onKeyDown={event$ => {
                        if (!active$ || event$.ctrlKey || event$.metaKey || event$.altKey ||
                            !["Tab", "Enter", "Escape", "F2", "ArrowUp", "ArrowDown"].includes(event$.key)) return
                        stopEvent$(event$)
                        void inline$.keyInCell$(event$.key, event$.shiftKey)
                    }}
                    onChange={() => undefined}
                />
            </label>
    }
    const renderField$ = (field$: TreeColumnFieldNode<R>, inCell$ = false): ReactNode => {
        const raw$ = fieldValues$.get(field$)
        if (field$.item$.password_mode$ && typeof raw$ === "string") return raw$ ? "••••••••" : ""
        if (!inCell$ && field$.custom_cell$) return field$.custom_cell$(use$, rowPath$)
        if (!inCell$ && field$.check_box$) return tableState$.selection$.reusedCheck$ === field$
            ? <RowCheck$ table$={tableState$} row$={row$} index$={index$}/> : renderCheckBox$(field$)
        const content$ = field$.custom_cell$ ? field$.custom_cell$(use$, rowPath$) : fieldValues$.get(field$)
        const text$ = () => {
            if (field$.custom_cell$) return String(content$ ?? "")
            const path$ = proxyPath$(field$.path$)
            const fieldName$ = field$.item$.attributes$?.data_path$?.name$ ?? path$?.at(-1)
            return tableCellText$(content$, treeColumnValueType$(field$), fieldName$)
        }
        if (inCell$) {
            if (content$ == null || content$ === "") return null
            return React.isValidElement(content$) ? content$ : text$()
        }
        return text$()
    }
    const negative$ = (field$: TreeColumnFieldNode<R>) => {
        const value$ = fieldValues$.get(field$)
        return field$.item$.mark_negatives$ && typeof value$ === "number" && value$ < 0 ? "1" : undefined
    }
    const fieldInvalid$ = (field$: TreeColumnFieldNode<R>) => {
        const path$ = proxyPath$(field$.path$)
        const rowFieldName$ = path$ && path$[0] in {row$: 1} ? path$.slice(1).join(".") : undefined
        return form$.has_active_table_cell_error_$(item$, row$, field$.item$, rowFieldName$)
    }
    const renderColumn$ = (column$: TreeColumnNode<R>): ReactNode => {
        if (column$.type$ === "field") {
            const cellInvalid$ = fieldInvalid$(column$)
            return <div ref={appearanceRef$(column$)} data-negative={negative$(column$)} data-invalid-cell={cellInvalid$ ? "1" : undefined} aria-invalid={cellInvalid$ || undefined} style={columnPartStyle$(column$)}
                onPointerDown={() => {tableState$.setContextField$(column$.item$)}}
                onContextMenu={e$ => {if (tableState$.openRowMenu$(row$, column$.item$, e$.currentTarget, {x: e$.clientX, y: e$.clientY})) {e$.preventDefault(); e$.stopPropagation()}}}
                data-editing-cell={tableState$.inline$.session$?.row$ === row$ && tableState$.inline$.session$?.field$.item$ === column$.item$ || undefined}
                data-current-cell={currentRow$ === row$ && item$.current_item$ === column$.item$ || undefined}
                onClick={event$ => {
                    if (event$.ctrlKey || event$.metaKey || !tableState$.inline$.configured$() || column$.custom_cell$) return
                    event$.stopPropagation()
                    void tableState$.inline$.select$(row$, column$)
                }}
                onDoubleClick={event$ => {
                    if (!tableState$.inline$.eligible$(row$, column$)) return
                    event$.stopPropagation()
                    void tableState$.inline$.select$(row$, column$, true)
                }} className={`${styles.tableColumnPart} ${compactCheckClass$(column$)} ${alignmentStyles[fieldValueAlignment$(column$, fieldValues$.get(column$), fieldAppearance$.get(column$)?.default_alignment$)] ?? ""} ${column$.item$.class_name$ || ""}`}>
                {!column$.check_box$ && tableState$.inline$.session$?.row$ === row$ && tableState$.inline$.session$?.field$.item$ === column$.item$
                    ? <InlineCell$ key={column$.item$.name$} edit$={tableState$.inline$} session$={tableState$.inline$.session$}/>
                    : column$.check_box$ && !column$.custom_cell$ ? renderField$(column$) : <div className={styles.tableColumnValue}>{renderField$(column$)}</div>}
            </div>
        }
        const layoutName$ = treeColumnLayoutName$(column$)
        const inCell$ = column$.mode$ !== ui_enum_columns_group.horizontal$ && column$.mode$ !== ui_enum_columns_group.vertical$
        if (inCell$) {
            const groupInvalid$ = column$.fields$.some(fieldInvalid$)
            const values$ = column$.fields$
                .map(field$ => ({field$, value$: renderField$(field$, true)}))
                .filter(value$ => value$.value$ != null)
            return <div className={styles.tableColumnGroup} style={columnPartStyle$(column$)} data-column-layout={layoutName$}>
                <div className={styles.tableColumnPart} data-invalid-cell={groupInvalid$ ? "1" : undefined} aria-invalid={groupInvalid$ || undefined}>{values$.map(({field$, value$}, index$) => <span className={styles.tableColumnInline} data-negative={negative$(field$)} ref={appearanceRef$(field$)} key={field$.item$.name$}
                    onPointerDown={() => {tableState$.setContextField$(field$.item$)}}>
                    <span className={styles.tableColumnForeground}>{index$ > 0 && ", "}{value$}</span>
                </span>)}</div>
            </div>
        }
        return <div className={styles.tableColumnGroup} style={columnPartStyle$(column$)} data-column-layout={layoutName$}>
            <div className={styles.tableColumnChildren}>
                {column$.children$.map(child$ => <React.Fragment key={child$.item$.name$}>{renderColumn$(child$)}</React.Fragment>)}
            </div>
        </div>
    }
    const cells$ = columns$.length
        ? columns$.map(column$ => ({
            key$: column$.item$.name$,
            content$: renderColumn$(column$),
            compact$: column$.type$ === "field" && column$.check_box$,
            field$: column$.type$ === "field" ? column$.item$ : undefined,
        }))
        : tableState$.column_plan$.automatic$
            ? [{key$: "auto$", content$: <div className={styles.tableColumnPart}><AutoCell row$={rowPath$} use$={use$}/></div>, compact$: false, field$: undefined}]
            : []
    const hierarchyCellIndex$ = Math.max(0, cells$.findIndex(cell$ => !cell$.compact$))

    return <tr {...rowProps}>
        {tableState$.selection$.width$ > 0 && <td {...tableState$.fixedCellProps$("selection")} className={styles.selectionCell}><RowCheck$ table$={tableState$} row$={row$} index$={index$}/></td>}
        {cells$.map(({key$, content$, compact$, field$}, index$) => <td key={key$} {...tableState$.fixedCellProps$(index$)} data-checkbox-column={compact$ || undefined}
                                                                     className={tableState$.selection$.reusedCheck$?.item$.name$ === key$ ? styles.selectionCell : undefined}
                                                                     onPointerDown={field$ ? () => {tableState$.setContextField$(field$)} : undefined}
                                                                     onPointerEnter={updateCellOverflowTooltip$}>
            <div className={styles.tableCellContent}>
                {hierarchyEnabled$ && index$ === hierarchyCellIndex$ && <div ref={disclosureRef$} data-hierarchy={hierarchy} onClick={e => onClickHierarchy$(row$, e)}/>}
                {index$ === hierarchyCellIndex$ && rowPicture$}
                {content$}
            </div>
        </td>)}
        {tableState$.rowTools$ && (tableState$.inline$.session$ ? <td {...tableState$.fixedCellProps$("tools")} role="presentation"/> : <RowTools$ table$={tableState$} row$={row$} active$={hot$}/>)}
    </tr>
}

function TreeRenderer<DataPath$>({item$, props$, dataPath$}: {
    dataPath$: Tree<TreeDataPathRow<DataPath$>>
    item$: TreeDataPathRuntimeItem<DataPath$>
    props$: TreeDataPathProps<DataPath$>
}) {
    const parentLayout$ = useContext(item$.form$.group_layout_context_$)
    const tableHRef$ = useRef<TreeDataPathTableState<DataPath$>>(undefined)
    const tableH = tableHRef$.current ??= new TreeTableState<TreeDataPathRow<DataPath$>>()
    const {Tbody$, WindowBody$, TColgroup$, THead$, onScroll$, containerRef$, tableRef$} = tableH.doUpdateTreeState$(item$, props$, dataPath$)
    useLayoutEffect(() => {
        const first$ = tableH.column_plan$.fields$[0]?.item$
        if (!tableH.currentRow$ || !first$ || item$.current_item$ || !tableH.inline$.configured$()) return
        item$.current_item$ = first$
        tableH.setContextField$(first$)
        item$.on_activate_field$?.({item$})
        item$.on_activate_cell$?.({item$})
        item$.on_activate_row$?.({item$})
    }, [tableH, item$, tableH.currentRow$, tableH.column_plan$])
    const [menu$, setMenu$] = useState<TableMenu$>()
    tableH.showMenu$ = setMenu$
    const closeMenu$ = useCallback(() => setMenu$(undefined), [])
    const [viewport$, setViewport$] = useState(tableH.viewport$)
    tableH.publishViewport$ = setViewport$
    tableH.initializeInteraction$()
    useLayoutEffect(() => {
        tableH.initializeInteraction$()
        return () => tableH.disposeInteraction$()
    }, [tableH])
    useEffect(() => {
        const element$ = containerRef$.current
        element$?.addEventListener("wheel", tableH.onWindowWheel$, {passive: false})
        return () => {
            tableH.disposeColumnResize$()
            element$?.removeEventListener("wheel", tableH.onWindowWheel$)
            if (tableH.wheelFrame$ !== undefined) cancelAnimationFrame(tableH.wheelFrame$)
            tableH.wheelFrame$ = undefined
        }
    }, [tableH, containerRef$, item$.visible$])
    const currentRow$ = tableH.currentRow$
    const commandBars$ = item$.child_items_$
        .filter(child$ => child$.metadata_$ === sys_ui_f_group_command_bar ||
            child$.metadata_$.prototype instanceof sys_ui_f_group_command_bar)
    const additions$ = item$.child_items_$.filter((child$): child$ is typeof child$ & sys_ui_addon =>
        isSubtype$(child$.metadata_$, sys_ui_addon))
    const statusAddition$ = additions$.find(addition$ => addition$.type$ === ui_enum_form_item_addition_type.view_status_representation$)
        ?? (item$.view_status_representation$ === sys_ui_addon.empty_value_$ ? undefined : item$.view_status_representation$)
    const belowTable$ = (addition$: sys_ui_addon) => addition$.type$ === ui_enum_form_item_addition_type.search_string_representation$
        ? addition$.owner$?.search_controller_$?.search_string_location$ === ui_enum_search_string_location.bottom$
        : addition$.type$ === ui_enum_form_item_addition_type.view_status_representation$ &&
            addition$.owner$?.search_controller_$?.view_status_location$ === ui_enum_view_status_location.bottom$
    // A new callback on every render detaches the table before the body's layout
    // effect and makes keyboard scroll application miss its registered element.
    const setTableElement$ = useCallback((element$: HTMLTableElement | null) => {
        tableRef$.current = element$
        item$.set_element_$(element$)
    }, [item$, tableRef$])
    useEffect(() => {
        const nextCurrentRow$ = currentRow$ && dataPath$.get_current_row$(currentRow$)
        const publishedCurrentRow$ = item$.current_row$
        const same$ = publishedCurrentRow$ && nextCurrentRow$
            ? dataPath$.same_current_row$(publishedCurrentRow$, nextCurrentRow$)
            : publishedCurrentRow$ === nextCurrentRow$
        if (!same$) item$.current_row$ = nextCurrentRow$
    }, [item$, dataPath$, currentRow$])
    if (item$.visible$ === false) return null
    const preferredWidth$ = tableH.column_layout$.preferred_table_css_pixels$
    const scale$ = item$.form$.Form$.scale$
    const headerAndFooter$ = tableH.headerHeight$ + tableH.footerHeight$
    const mode$ = item$.height_control_variant$
    const heightInForm$ = mode$ === tableHeightMode.use_height_in_form_rows$ ||
        mode$ !== tableHeightMode.use_height_in_table_rows$ && mode$ !== tableHeightMode.use_content_height$ && !item$.height_in_table_rows$ && item$.height$ > 0
    const contentRows$ = mode$ === tableHeightMode.use_content_height$ ? (item$.window_controller_$?.window_total_$ ?? tableH.totalRows$) : undefined
    const preferredRows$ = contentRows$ ?? (item$.height_in_table_rows$ || (item$.window_controller_$ ? 16 : 8))
    const rowLimit$ = item$.auto_max_height_in_table_rows$ === false && item$.max_height_in_table_rows$ > 0 ? item$.max_height_in_table_rows$ : Infinity
    const preferredHeight$ = heightInForm$ ? resolveFormHeight$(item$.height$, scale$, "table") :
        Math.min(preferredRows$, rowLimit$) * tableH.fixed_row_height$ + headerAndFooter$
    const coverStyle$ = item$.class_name$ ? undefined : {
        ...groupItemStyle$(item$, parentLayout$, scale$), minHeight: 0, minWidth: 0, height: undefined,
        maxHeight: item$.auto_max_height$ === false && item$.max_height$ && (item$.vertical_stretch$ !== false || !item$.height$)
            ? resolveFormHeight$(item$.max_height$, scale$, "table") : undefined,
        "--table-maximum-height": !heightInForm$ && Number.isFinite(rowLimit$) && (item$.vertical_stretch$ !== false || !item$.height_in_table_rows$) ? String(rowLimit$ * tableH.fixed_row_height$ + headerAndFooter$) + "px" : undefined,
        "--table-preferred-width": preferredWidth$ > 0 ? String(preferredWidth$) + "px" : undefined,
        "--table-preferred-height": preferredHeight$ == null ? undefined : String(preferredHeight$) + "px",
    }
    const coverClassName$ = [styles.tableCoverDefault, item$.class_name$].filter(Boolean).join(" ")

    return <div
        ref={item$.set_cover_element_$}
        className={coverClassName$}
        inert={item$.enabled$ === false}
        style={{...coverStyle$, "--v-grid-scale": effectiveFormScalePercent$(item$.form$.Form$.scale$) / 100} as React.CSSProperties}
        data-active={item$.form$.layout_states_$.active_item$ === item$ ? 1 : undefined}
        onFocusCapture={event$ => {
            item$.form$.set_active_item_$(item$)
            if (event$.target === tableH.tableRef$.current) tableH.inline$.focusEmpty$()
        }}
    >
        {commandBars$.map(getItemJSX$)}
        {!!item$.quick_filters_$?.length && <div className={styles.filterChips} role="group" aria-label="Quick filters">
            {item$.quick_filters_$.map(chip$ => <button key={chip$.key$} type="button" aria-label={"Clear filter: " + chip$.title$}
                onClick={() => void chip$.clear$()}>{chip$.title$} ×</button>)}
        </div>}
        <SelectionBar$ table$={tableH}/>
        {menu$ && <TableMenuPopup$ menu$={menu$} close$={closeMenu$}/>}

        {tableH.inline$.searchOpen$ && <input ref={tableH.inline$.searchInput$} type="search" aria-label="Search table"
            placeholder="Search table" value={item$.search_query$ ?? ""} onChange={event$ => { item$.search_query$ = event$.currentTarget.value }}
            onKeyDown={event$ => {
                if (event$.key !== "Escape" && event$.key !== "Enter" || event$.nativeEvent.isComposing) return
                stopEvent$(event$)
                if (event$.key === "Escape") item$.search_query$ = ""
                tableH.inline$.searchOpen$ = !!item$.search_query$
                tableH.rerenderTable$()
                tableRef$.current?.focus({preventScroll: true})
            }}/>}
        {additions$.filter(addition$ => !belowTable$(addition$)).map(getItemJSX$)}
        {item$.title$ && item$.title_location$ !== titleLocation.none$ && <div className={styles.tableCaption}
            style={item$.class_name$ ? undefined : {minHeight: resolveFormHeight$(item$.title_height$, scale$),
                order: item$.title_location$ === titleLocation.bottom$ ? 1 : undefined}}>{item$.title$}</div>}
        <div className={styles.tableViewport} data-natural-size={item$.class_name$ ? undefined : true}>
          <div className={styles.tableContainer} onScroll={onScroll$} ref={containerRef$}
               style={{scrollPaddingBlockStart: tableH.headerHeight$, scrollPaddingBlockEnd: tableH.footerHeight$}}
               onWheelCapture={() => tableH.inline$.scrollIntent$()} onPointerDownCapture={e$ => { if (e$.target === e$.currentTarget) tableH.inline$.scrollIntent$() }}>
            <table ref={setTableElement$} tabIndex={0} role={tableH.hierarchical$ ? "treegrid" : "grid"} aria-disabled={item$.enabled$ === false || undefined} aria-multiselectable={tableH.selection$.enabled$ || undefined}
                   aria-label={item$.title$ || undefined}
                   aria-readonly={item$.rows_read_only_$ || undefined}
                   aria-rowcount={item$.window_controller_$ && item$.window_controller_$.window_total_$ == null ? -1 : viewport$.total$ + tableH.headerRows$ + tableH.footerRows$}
                   data-row-entry={tableH.inline$.configured$() || undefined}
                   data-alternating-rows={item$.use_alternation_row_color$ === true || undefined}
                   data-layout-width={__IS_DEV__ ? tableH.column_layout$.actual_table_css_pixels$ : undefined}
                   data-layout-preferred={__IS_DEV__ ? tableH.column_layout$.preferred_table_css_pixels$ : undefined}
                   data-layout-unused={__IS_DEV__ ? tableH.column_layout$.unused_css_pixels$ || undefined : undefined}
                   data-layout-overflow={__IS_DEV__ ? tableH.column_layout$.overflow_css_pixels$ || undefined : undefined}
                   style={tableH.column_layout$.columns$.length ? {
                       ...tableH.fixedOffsets$(),
                       width: tableH.column_layout$.actual_table_css_pixels$ + tableH.selection$.width$ + tableH.rowToolsWidth$,
                       minWidth: tableH.column_layout$.actual_table_css_pixels$ + tableH.selection$.width$ + tableH.rowToolsWidth$,
                       maxWidth: tableH.column_layout$.actual_table_css_pixels$ + tableH.selection$.width$ + tableH.rowToolsWidth$,
                   } : undefined}
                   onKeyDown={event$ => { if (event$.key === "F10" && event$.shiftKey && tableH.currentRow$ &&
                       tableH.openRowMenu$(tableH.currentRow$, tableH.contextField$,
                           event$.currentTarget.querySelector<HTMLElement>("tbody tr[data-active] td") ?? event$.currentTarget, undefined, true)) {
                       event$.preventDefault(); event$.stopPropagation(); return
                   }
                   if (event$.target !== event$.currentTarget) return
                   if (!tableH.inline$.gridKey$(event$) && !item$.search_controller_$?.search_key_down_$(event$)) tableH.onKeyDown$(event$) }}>
                <TColgroup$/>
                <THead$/>
                {item$.window_controller_$ ? <WindowBody$/> : <Tbody$/>}
                {item$.footer$ && <tfoot><tr style={{height: tableH.footerHeight$}} aria-rowindex={viewport$.total$ + tableH.headerRows$ + 1}>
                    {tableH.selection$.width$ > 0 && <td {...tableH.fixedCellProps$("selection")}/>}
                    {tableH.column_plan$.columns$.length ? tableH.column_plan$.columns$.map((column$, index$) =>
                        <td {...tableH.fixedCellProps$(index$)} key={column$.item$.name$}><FooterColumn$ column$={column$}/></td>) : <td/>}
                    {tableH.rowTools$ && <td {...tableH.fixedCellProps$("tools")} aria-hidden="true"/>}
                </tr></tfoot>}
            </table>
          </div>
          {tableH.searchRows$?.rows$.length === 0 && <span className={styles.statusOverlay} role="status">No results</span>}
          {statusAddition$?.visible$ !== false && item$.search_controller_$ &&
            (statusAddition$ && item$.search_controller_$.search_loading_$ || item$.search_controller_$.list_empty_$ || item$.search_controller_$.search_empty_$) &&
            <span className={styles.statusOverlay} role="status">{item$.search_controller_$.search_loading_$ ? "Loading data..."
                : item$.search_controller_$.search_empty_$ ? "No results" : "No records to show"}</span>}
        </div>
        {item$.show_pager$ !== false && (item$.window_controller_$ || !viewport$.atStart$ || !viewport$.atEnd$) && <div className={styles.pager} role="group" aria-label="Page navigation">
            {([["first", "First page", "⤒"], ["up", "Page up", "▲"], ["down", "Page down", "▼"], ["last", "Last page", "⤓"]] as const)
                .map(([direction$, title$, icon$]) => <button key={direction$} type="button" title={title$}
                    aria-label={title$ + " (showing rows " + viewport$.first$ + "–" + viewport$.last$ + " of " + viewport$.total$ + ")"}
                    disabled={!viewport$.total$ || (direction$ === "first" || direction$ === "up" ? viewport$.atStart$ : viewport$.atEnd$)}
                    onClick={() => tableH.page$(direction$)}>{icon$}</button>)}
        </div>}
        {additions$.filter(belowTable$).map(getItemJSX$)}
        {getDevItemLocationJSX$(item$, styles.tableCoverDefault)}
    </div>
}

export function MaterializedTreeJSX<DataPath$>({item$}: {
    item$: unknown
}) {
    const treeItem$ = item$ as TreeDataPathRuntimeItem<DataPath$>
    // A dependent binding can disappear before its enclosing group observes the parent deletion.
    const dataPath$ = treeItem$.source_$ ?? treeItem$.data_path$
    if (!dataPath$) return null
    return <TreeRenderer<DataPath$> item$={treeItem$} props$={treeItem$ as TreeDataPathProps<DataPath$>} dataPath$={dataPath$}/>
}
import {matchesShortcut$} from "src/platform/ui/common/shortcut"
import {runUiIntent$} from "src/platform/runtime/ui-intent"
