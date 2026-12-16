import type {Row} from "src/platform/metadata/impl-tree"
import type {FormRowKey$} from "src/platform/ui/form/form-row-runtime"
import {ui_enum_table_selection_mode} from "src/platform/ui/model/ui-enums"
import type {TreeTableState} from "src/platform/ui/tree/tree"
import {PROXY_PATH} from "src/platform/core/constants"

/** The checked set belongs to the form item; focus and viewport are independent. */
export class TableSelection$<R extends object> {
    constructor(private readonly table$: TreeTableState<R>) {}
    private anchor$?: string
    private snapshot$?: readonly FormRowKey$[]
    private keys$ = new Set<string>()
    enabled$ = false
    configure$(authoredBulk$: boolean) {
        const item$ = this.table$.item$
        const enabled$ = !item$.choice_mode$ && !item$.form$.parameters$.choice_mode$ &&
            item$.selection_mode$ !== ui_enum_table_selection_mode.single_row$ &&
            (item$.selection_mode$ === ui_enum_table_selection_mode.multi_row$ || authoredBulk$ || !!item$.command_multi_select_$)
        if (this.enabled$ === enabled$) return
        this.enabled$ = enabled$
        // Cached rows include the selection cell even when the data columns are unchanged.
        this.table$.renderedRows$.clear()
    }
    get reusedCheck$() {
        if (!this.enabled$) return
        const first$ = this.table$.column_plan$.columns$[0]
        return this.table$.form$.parameters$.check_mode$ && first$?.type$ === "field" && first$.check_box$ ? first$ : undefined
    }
    get width$() { return this.enabled$ && !this.reusedCheck$ ? 32 : 0 }
    key$(row$: Row<R>) {
        const item$ = this.table$.item$
        return item$.selection_key_$ ? item$.selection_key_$(row$) : row$.id
    }
    has$(key$: FormRowKey$) {
        const selected$ = this.table$.item$.selected_rows$
        if (this.snapshot$ !== selected$) {
            this.snapshot$ = selected$
            this.keys$ = new Set(selected$.map(k$ => JSON.stringify(k$)))
        }
        return this.keys$.has(JSON.stringify(key$))
    }
    scope$() {
        const t$ = this.table$, win$ = t$.item$.window_controller_$
        if (win$ && !win$.window_hierarchy_$) {
            const rows$: Row<R>[] = []
            for (let index$ = win$.window_start_$; index$ < win$.window_start_$ + win$.window_length_$; index$++) {
                const id$ = win$.window_row_id_$(index$)
                const row$ = id$ === undefined ? undefined : t$.data_path$.getById(id$)
                if (row$ && this.key$(row$) !== undefined) rows$.push(row$)
            }
            return rows$
        }
        if (win$) {
            // Collapsed branches and unloaded placeholders have no visible index.
            return [...t$.data_path$.iterate(true)].flatMap(row$ => {
                const index$ = win$.window_index_$(row$.id)
                return index$ === undefined || this.key$(row$) === undefined ? [] : [{row$, index$}]
            }).sort((a$, b$) => a$.index$ - b$.index$).map(entry$ => entry$.row$)
        }
        const rows$: Row<R>[] = []
        for (let row$ = t$.searchRows$?.rows$[0] ?? t$.data_path$.firstRow; row$; row$ = t$.getNext$(row$, 1)) {
            if (!t$.searchRows$ || t$.searchRows$.indices$.has(row$.id)) rows$.push(row$)
        }
        return rows$
    }
    assign$(keys$: readonly FormRowKey$[]) {
        const t$ = this.table$
        t$.item$.selected_rows$ = Object.freeze([...keys$])
        t$.renderedRows$.clear()
        t$.rerenderTable$()
        t$.rerenderBody$()
    }
    private get checkField$() {
        const path$ = (this.reusedCheck$?.path$ as {[PROXY_PATH]?: readonly string[]} | undefined)?.[PROXY_PATH]
        return path$?.length === 2 ? path$[1] : undefined
    }
    reconcileLocal$(replaced$: boolean) {
        const t$ = this.table$
        if (!this.enabled$ || t$.item$.window_controller_$) return
        const old$ = t$.item$.selected_rows$, field$ = this.checkField$
        const keys$ = field$ ? [...t$.data_path$.iterate(true)].filter(row$ => Reflect.get(row$, field$) === true).map(row$ => row$.id) :
            replaced$ ? [] : old$.filter(key$ => typeof key$ === "number" && !!t$.data_path$.getById(key$))
        if (keys$.length !== old$.length || keys$.some((key$, i$) => key$ !== old$[i$])) this.assign$(keys$)
    }
    private setRows$(rows$: readonly Row<R>[], checked$: boolean) {
        const selected$ = new Map(this.table$.item$.selected_rows$.map(k$ => [JSON.stringify(k$), k$]))
        const field$ = this.checkField$
        for (const row$ of rows$) {
            const key$ = this.key$(row$)
            if (key$ === undefined) continue
            if (checked$) selected$.set(JSON.stringify(key$), key$)
            else selected$.delete(JSON.stringify(key$))
            if (field$) Reflect.set(row$, field$, checked$)
        }
        this.assign$([...selected$.values()])
    }
    toggle$(row$: Row<R>, range$ = false, includeFocus$ = false) {
        const key$ = this.key$(row$)
        if (key$ === undefined) return
        const identity$ = JSON.stringify(key$), checked$ = !this.has$(key$)
        if (range$ && this.anchor$ !== undefined) {
            const rows$ = this.scope$(), from$ = rows$.findIndex(r$ => JSON.stringify(this.key$(r$)) === this.anchor$), to$ = rows$.indexOf(row$)
            if (from$ >= 0 && to$ >= 0) { this.setRows$(rows$.slice(Math.min(from$,to$), Math.max(from$,to$)+1), checked$); return }
        }
        this.anchor$ = identity$
        const focus$ = this.table$.currentRow$
        const seed$ = includeFocus$ && focus$ && focus$ !== row$ && !this.table$.item$.selected_rows$.length
        this.setRows$(seed$ ? [focus$, row$] : [row$], checked$)
    }
    all$(rows$: readonly Row<R>[], checked$: boolean) { this.anchor$ = undefined; this.setRows$(rows$, checked$) }
    clear$() {
        this.anchor$ = undefined
        const field$ = this.checkField$
        if (field$) for (const row$ of this.table$.data_path$.iterate(true)) {
            if (Reflect.get(row$, field$) === true) Reflect.set(row$, field$, false)
        }
        this.assign$([])
    }
}
