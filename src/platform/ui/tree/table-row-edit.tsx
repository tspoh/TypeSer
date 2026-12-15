import {createRef, useLayoutEffect, useState, type KeyboardEvent} from "react"
import {PROXY_PATH} from "src/platform/core/constants"
import {valuesIncludingInherited} from "src/platform/core/helpers"
import type {Row} from "src/platform/metadata/impl-tree"
import {attr_collection, attr_memory, attr_memory_union, attr_persistent, attr_ref, attr_ref_union, attr_scalar_ref_union, md_blob, md_boolean, md_enum, md_number, md_object, md_string, md_temporal, sys_enum} from "src/platform/metadata/metadata"
import {attr_table_wrapper} from "src/platform/metadata/tree-wrappers"
import {choiceRuntimeSourcePath$} from "src/platform/runtime/choice-parameters"
import {invalidateUI} from "src/platform/runtime/globals"
import {FieldInputJSX, type FieldCellHost$} from "src/platform/ui/field/field-input/FieldInputJSX"
import {ui_enum_column_edit_mode as mode, ui_enum_form_item_title_location, ui_enum_search_on_input, ui_enum_table_row_selection_mode} from "src/platform/ui/model/ui-enums"
import {skipOnDataEntry$, sys_ui_f_field_input} from "src/platform/ui/model/ui-items"
import type {RuntimeItem} from "src/platform/ui/form/runtime-form"
import type {TreeColumnFieldNode, TreeTableState} from "./tree"
import styles from "src/platform/styles/table.module.css"

type Field<R extends object> = TreeColumnFieldNode<R>
type Session<R extends object> = {
    row$: Row<R>; field$: Field<R>; new_row$: boolean; changed$: boolean; previous_row$?: Row<R>
    initial_text$?: string; control$?: FieldCellHost$
}

function fieldKey$(field$: Field<any>) {
    const path$ = (field$.path$ as {[PROXY_PATH]?: string[]})?.[PROXY_PATH]
    if (path$?.length === 2 && path$[0] in {row$: 1}) return path$[1]
}

/** A row remains in edit mode across cell changes until its own end event accepts departure. */
export class TableRowEdit$<R extends object> {
    session$?: Session<R>
    private pending$?: Promise<boolean>
    private endVeto$ = false
    private scrollTop$?: number
    private scrollLeft$?: number
    private userScroll$ = false
    constructor(readonly table$: TreeTableState<R>) {}

    configured$(data_path$ = this.table$.data_path$, column_plan$ = this.table$.column_plan$) {
        const {item$} = this.table$
        return data_path$ instanceof attr_table_wrapper && !item$.window_controller_$ &&
            (item$.row_selection_mode$ === ui_enum_table_row_selection_mode.cell$ ||
                column_plan$.fields$.some(f$ => [mode.enter$, mode.enter_on_input$, mode.directly$].includes(f$.item$.edit_mode$)))
    }
    searchInput$ = createRef<HTMLInputElement>()
    searchOpen$ = false
    private startSearch$(text$: string) {
        const t$ = this.table$
        const addition$ = t$.item$.child_items_$.find(child$ => (child$ as {search_interaction_$?: unknown}).search_interaction_$)
        t$.item$.search_query$ = text$
        if (addition$) (addition$ as unknown as RuntimeItem<any>).elementRef$.current?.focus()
        else {
            this.searchOpen$ = true
            t$.rerenderTable$()
            requestAnimationFrame(() => this.searchInput$.current?.focus())
        }
    }
    simple$(row$: Row<R>) {
        if (!this.configured$() || this.table$.containerRef$.current?.ownerDocument.defaultView?.matchMedia("(max-width: 760px), (pointer: coarse)").matches) return false
        const type$ = (row$ as Row<R> & md_object).metadata_$
        if (!type$) return false
        return !valuesIncludingInherited(type$.fields_$).some(f$ => f$ instanceof attr_collection || f$ instanceof attr_persistent ||
            f$ instanceof attr_memory_union || f$.value_type$?.prototype instanceof md_blob || f$.value_type$ === md_blob ||
            f$ instanceof attr_memory && !(f$.value_type$?.prototype instanceof sys_enum))
    }
    eligible$(row$: Row<R>, field$: Field<R>) {
        const {item$, form$} = this.table$
        const key$ = fieldKey$(field$)
        const attr$ = key$ && (row$ as Row<R> & md_object).metadata_$?.fields_$[key$ as never]
        const f$ = field$.item$
        if (!attr$ || !this.simple$(row$) || field$.custom_cell$ ||
            item$.read_only$ || item$.enabled$ === false || f$.enabled$ === false || f$.visible$ === false || f$.read_only$ ||
            attr$.frozen$ || form$.item_read_only_$(item$) || form$.item_read_only_$(f$)) return false
        if (field$.check_box$) return true
        if (f$.metadata_$ !== sys_ui_f_field_input && !(f$.metadata_$.prototype instanceof sys_ui_f_field_input)) return false
        const type$ = attr$.value_type$
        return attr$ instanceof attr_ref || attr$ instanceof attr_ref_union || attr$ instanceof attr_scalar_ref_union || [md_number, md_string, md_temporal, md_boolean, md_enum, sys_enum].some(base$ => type$ === base$ || type$?.prototype instanceof base$)
    }
    private fields$(row$: Row<R>) { return this.table$.column_plan$.fields$.filter(f$ => this.eligible$(row$, f$)) }
    private restoringFocus$ = false
    private focusGrid$() {
        this.restoringFocus$ = true
        try { this.table$.tableRef$.current?.focus({preventScroll: true}) }
        finally { this.restoringFocus$ = false }
    }
    focusEmpty$() {
        if (this.restoringFocus$) return
        const t$ = this.table$, item$ = t$.item$
        if (!t$.data_path$.firstRow && this.configured$() && !this.session$ &&
            (item$.auto_add_incomplete$ ?? (item$.mark_incomplete$ || item$.auto_mark_incomplete$))) void t$.add_row_$()
    }
    private currentField$(row$: Row<R>) {
        const fields$ = this.fields$(row$)
        return fields$.find(f$ => f$.item$ === this.table$.item$.current_item$) ?? fields$[0]
    }
    private redraw$(row$: Row<R>) {
        this.table$.renderedRows$.delete(row$.id)
        this.table$.rerenderBody$()
        invalidateUI()
    }
    private activate$(row$: Row<R>, field$: Field<R>) {
        const t$ = this.table$, item$ = t$.item$, differentRow$ = t$.currentRow$ !== row$
        const differentField$ = item$.current_item$ !== field$.item$
        if (differentRow$ && !t$.activateRow$(row$)) return false
        if (differentRow$) item$.on_activate_row$?.({item$})
        if (differentField$) {
            item$.current_item$ = field$.item$
            t$.setContextField$(field$.item$)
            item$.on_activate_field$?.({item$})
        }
        if (differentField$ || differentRow$) {
            item$.on_activate_cell$?.({item$})
            this.redraw$(row$)
        }
        return true
    }
    private begin$(row$: Row<R>, field$: Field<R>, newRow$ = false, clone$ = false, initial$?: string, previous$?: Row<R>) {
        if (!this.eligible$(row$, field$) || !this.activate$(row$, field$)) return false
        const item$ = this.table$.item$
        if (!newRow$) {
            const event$ = {item$, cancel$: false}
            item$.on_before_row_change$?.(event$)
            if (event$.cancel$) return false
        }
        this.session$ = {row$, field$, new_row$: newRow$, changed$: clone$, previous_row$: previous$, initial_text$: initial$}
        this.userScroll$ = false
        this.rememberScroll$()
        if (newRow$) {
            this.table$.form$.notify_interactive_change_$(item$)
            item$.on_change$?.({item$})
        }
        item$.on_start_edit$?.({item$, new_row$: newRow$, clone$})
        this.redraw$(row$)
        return true
    }
    beginCurrent$(row$: Row<R>, initial$?: string) {
        const field$ = this.currentField$(row$)
        return !!field$ && (!!this.session$ || this.begin$(row$, field$, false, false, initial$))
    }
    beginNew$(row$: Row<R>, clone$: boolean, previous$?: Row<R>) {
        const field$ = this.fields$(row$).find(f$ => !skipOnDataEntry$(f$.item$))
        return !!field$ && this.begin$(row$, field$, true, clone$, undefined, previous$)
    }
    async select$(row$: Row<R>, field$: Field<R>, edit$ = false, current$?: () => boolean) {
        const session$ = this.session$
        if (session$?.row$ === row$ && session$.field$.item$ === field$.item$) return true
        if (session$ && !await this.moveFromCell$(session$, row$, field$)) return false
        if (current$ && !current$()) return false
        if (!this.activate$(row$, field$)) return false
        if (session$ === this.session$ && session$) {
            session$.field$ = field$
            session$.initial_text$ = undefined
            session$.control$ = undefined
            this.redraw$(row$)
            return true
        }
        if ((edit$ || field$.item$.edit_mode$ === mode.directly$) && this.eligible$(row$, field$)) return this.begin$(row$, field$)
        this.focusGrid$()
        return true
    }
    private async moveFromCell$(session$: Session<R>, row$: Row<R>, field$: Field<R>) {
        if (row$ !== session$.row$ || !this.eligible$(row$, field$)) return this.finish$(false, true)
        return await session$.control$?.flush_$?.() !== false && this.session$ === session$
    }
    finish$(cancel$: boolean, leaving$ = false): Promise<boolean> {
        if (this.pending$) return this.pending$
        const s$ = this.session$
        if (!s$) return Promise.resolve(true)
        const result$ = this.finishSession$(s$, cancel$, leaving$)
        this.pending$ = result$
        return result$.finally(() => { if (this.pending$ === result$) this.pending$ = undefined })
    }
    private async finishSession$(s$: Session<R>, cancel$: boolean, leaving$: boolean) {
        this.endVeto$ = false
        if (!cancel$ && await s$.control$?.flush_$?.() === false) return false
        if (this.session$ !== s$) return false
        const t$ = this.table$, item$ = t$.item$
        const discard$ = cancel$ || !!(leaving$ && s$.new_row$ && !s$.changed$ && item$.auto_insert_new_row$)
        const end$ = {item$, new_row$: s$.new_row$, cancel_edit$: discard$, cancel$: false}
        item$.on_before_edit_end$?.(end$)
        if (end$.cancel$) { this.endVeto$ = true; s$.control$?.focus_$?.(); return false }
        this.session$ = undefined
        if (discard$ && s$.new_row$ && t$.data_path$.getById(s$.row$.id) === s$.row$) {
            const restore$ = s$.previous_row$ && t$.data_path$.getById(s$.previous_row$.id) || s$.row$.nextRow || s$.row$.prevRow
            s$.row$.delete()
            t$.activateRow$(restore$)
            item$.on_activate_row$?.({item$})
        }
        item$.on_edit_end$?.({item$, new_row$: s$.new_row$, cancel_edit$: discard$})
        this.redraw$(s$.row$)
        return true
    }
    async keyInCell$(key$: string, shift$: boolean) {
        const s$ = this.session$
        if (!s$) return
        const control$ = s$.control$
        const table$ = this.table$
        if (key$ === "Delete") { await table$.delete_row_$(); return }
        if (["PageUp", "PageDown", "Home", "End"].includes(key$)) {
            const direction$ = key$ === "PageUp" || key$ === "Home" ? -1 : 1
            const distance$ = key$ === "Home" || key$ === "End" ? table$.rowsAfter$(s$.row$, direction$)
                : Math.max(1, Math.floor(table$.bodyHeight$ / table$.fixed_row_height$) - 1)
            const target$ = table$.getRowAtShift$(s$.row$, direction$ * distance$)
            if (target$ && target$ !== s$.row$) await this.select$(target$, s$.field$)
            return
        }
        if (key$ === "Escape" && control$?.discard_draft_$?.()) return
        if (key$ === "Escape" || key$ === "F2" || key$ === "Enter" && !s$.new_row$ && s$.field$.item$.edit_mode$ !== mode.directly$) {
            if (!await this.finish$(key$ === "Escape")) return
            if (key$ === "F2" && !shift$) this.begin$(s$.row$, s$.field$)
            else this.focusGrid$()
            return
        }
        if (key$ === "ArrowUp" || key$ === "ArrowDown") {
            const row$ = this.table$.getNext$(s$.row$, key$ === "ArrowUp" ? -1 : 1)
            if (row$) await this.select$(row$, s$.field$)
            return
        }
        const delta$ = shift$ ? -1 : 1
        const all$ = this.fields$(s$.row$)
        const candidates$ = delta$ > 0 ? all$.slice(all$.findIndex(f$ => f$.item$ === s$.field$.item$) + 1) : all$.slice(0, all$.findIndex(f$ => f$.item$ === s$.field$.item$)).reverse()
        const next$ = candidates$.find(f$ => key$ === "Tab" || !skipOnDataEntry$(f$.item$))
        if (next$) { await this.select$(s$.row$, next$, true); return }
        if (key$ === "Tab") {
            if (await this.finish$(false, true)) this.table$.form$.focus_adjacent_item_$(this.table$.item$, delta$)
            return
        }
        const nextRow$ = this.table$.getNext$(s$.row$, delta$)
        if (!await this.finish$(false)) return
        if (delta$ > 0 && s$.new_row$ && this.table$.item$.auto_insert_new_row$) { await this.table$.add_row_$(); return }
        if (nextRow$) {
            const fields$ = this.fields$(nextRow$).filter(f$ => key$ === "Tab" || !skipOnDataEntry$(f$.item$))
            const first$ = delta$ > 0 ? fields$[0] : fields$.at(-1)
            if (first$) { await this.select$(nextRow$, first$, true); return }
        } else if (delta$ > 0 && this.table$.item$.auto_insert_new_row$) { await this.table$.add_row_$(); return }
        this.focusGrid$()
    }
    gridKey$(event$: KeyboardEvent<HTMLTableElement>) {
        if (event$.nativeEvent.isComposing || event$.target !== event$.currentTarget || event$.ctrlKey || event$.altKey || event$.metaKey || !this.configured$()) return false
        const t$ = this.table$, key$ = event$.key, row$ = t$.currentRow$ ?? t$.data_path$.firstRow
        const field$ = row$ && this.currentField$(row$)
        let action$: (() => unknown) | undefined
        if (row$ && key$ === "Enter") action$ = () => t$.edit_row_$()
        else if (row$ && field$ && key$.length === 1 && [mode.enter_on_input$, mode.directly$].includes(field$.item$.edit_mode$) && (!t$.item$.current_item$ || t$.item$.current_item$ === field$.item$)) action$ = () => this.beginCurrent$(row$, key$)
        else if (key$.length === 1 && !t$.item$.search_controller_$ && t$.item$.search_on_input$ !== ui_enum_search_on_input.dont_use$)
            action$ = () => this.startSearch$(key$)
        else if (row$ && (key$ === "ArrowUp" || key$ === "ArrowDown")) {
            const nextRow$ = t$.getNext$(row$, key$ === "ArrowUp" ? -1 : 1)
            const current$ = t$.column_plan$.fields$.find(f$ => f$.item$ === t$.item$.current_item$) ?? field$
            if (nextRow$ && current$) action$ = () => this.select$(nextRow$, current$)
        }
        else if (row$ && field$ && ["ArrowLeft","ArrowRight","Tab"].includes(key$)) {
            const fields$ = this.fields$(row$), i$ = fields$.indexOf(field$) + (key$ === "ArrowLeft" || event$.shiftKey ? -1 : 1)
            if (fields$[i$]) action$ = () => this.select$(row$, fields$[i$])
        }
        if (!action$) return false
        event$.preventDefault(); event$.stopPropagation(); void action$()
        return true
    }
    rememberScroll$() {
        this.scrollTop$ = this.table$.containerRef$.current?.scrollTop
        this.scrollLeft$ = this.table$.containerRef$.current?.scrollLeft
    }
    scrollIntent$() { this.userScroll$ = true; this.rememberScroll$() }
    handleScroll$() {
        const el$ = this.table$.containerRef$.current
        if (!el$ || !this.session$ || !this.userScroll$ || this.scrollTop$ === el$.scrollTop && this.scrollLeft$ === el$.scrollLeft) return false
        const editing$ = this.session$
        this.userScroll$ = false
        void this.finish$(false).then(async ok$ => {
            if (!ok$ && this.endVeto$ && this.session$ === editing$) await this.finish$(true)
            this.table$.onScroll$()
        })
        return true
    }
}

/** Keep the normal field's parsers, choice list and validation, bound to one row occurrence. */
export function InlineCell$<R extends object>({edit$, session$}: {edit$: TableRowEdit$<R>; session$: Session<R>}) {
    const field$ = session$.field$, row$ = session$.row$, t$ = edit$.table$, key$ = fieldKey$(field$)!
    const refresh$ = useState(0)[1]
    const [binding$] = useState(() => {
        const column$ = field$.item$ as sys_ui_f_field_input & RuntimeItem<any>
        const input$ = createRef<HTMLElement>(), cover$ = createRef<HTMLElement>()
        const rowPath$ = t$.form$.path_$.control_items_$[t$.item$.name$].current_data$
        const bound$ = rowPath$[key$][PROXY_PATH]
        const links$ = column$.choice_parameter_links$?.map(link$ => {
            const path$ = choiceRuntimeSourcePath$(link$)
            return path$?.length && path$[0] in {row$: 1} ? {...link$, source$: path$!.slice(1).reduce((v$, k$) => v$[k$], rowPath$)} : link$
        })
        const item$ = Object.create(column$, {
            data_path$: {get: () => Reflect.get(row$, key$), set: value$ => {
                if (edit$.session$ !== session$ || !edit$.eligible$(row$, field$) || t$.data_path$.getById(row$) !== row$) throw Error("This cell is no longer editable")
                row$.set(key$, value$)
                t$.form$.clear_fill_check_messages_for_table_cell_$(t$.item$, row$, key$)
            }},
            attributes$: {value: {data_path$: (row$ as Row<R> & md_object).metadata_$.fields_$[key$ as never]}},
            bound_path_$: {value: () => bound$}, choice_parameter_links$: {value: links$},
            title_location$: {value: ui_enum_form_item_title_location.none$},
            elementRef$: {value: input$}, coverRef$: {value: cover$},
            update_$: {value: () => refresh$(v$ => v$ + 1)},
            set_element_$: {value: (el$: HTMLElement | null) => { input$.current = el$ }},
            set_cover_element_$: {value: (el$: HTMLElement | null) => { cover$.current = el$ }},
        }) as typeof column$
        const cell$: FieldCellHost$ = {initial_text$: session$.initial_text$,
            direct$: column$.edit_mode$ === mode.directly$,
            current_$: editor$ => editor$ === item$ && editor$.form$ === t$.form$ &&
                edit$.session$ === session$ && session$.control$ === cell$ && session$.row$ === row$ &&
                session$.field$.item$ === column$ && t$.item$.current_item$ === column$ &&
                t$.currentRow$ === row$ && t$.data_path$.getById(row$.id) === row$,
            key_$: (key$, shift$) => edit$.keyInCell$(key$, shift$),
            contains_$: element$ => !!element$ && (!!t$.containerRef$.current?.contains(element$) || !!input$.current?.contains(element$)),
            leave_$: () => edit$.session$ === session$ && session$.field$.item$ === field$.item$ ? edit$.finish$(false, true) : true,
            changed_$: changed$ => {
                if (changed$) {
                    session$.changed$ = true
                    t$.form$.clear_fill_check_messages_for_table_cell_$(t$.item$, row$, key$)
                    t$.form$.notify_interactive_change_$(item$)
                    column$.on_change$?.({item$: column$})
                    t$.form$.notify_interactive_change_$(t$.item$)
                    t$.item$.on_change$?.({item$: t$.item$})
                }
            },
        }
        return {item$, cell$}
    })
    useLayoutEffect(() => {
        session$.control$ = binding$.cell$
        return () => { if (session$.control$ === binding$.cell$) session$.control$ = undefined }
    }, [session$, binding$])
    const editor$ = FieldInputJSX(binding$.item$, refresh$, t$.form$.Form$.scale$, "", binding$.cell$)
    return <div className={styles.inlineEditor} onClick={e$ => e$.stopPropagation()} onDoubleClick={e$ => e$.stopPropagation()}>{editor$}</div>
}
