import {Tree, type Row, type RowInput} from "src/platform/metadata/impl-tree"
import {DynamicViewBranchIndex$, type DynamicViewBranchNode$, type DynamicViewBranchWindow$} from
    "src/platform/query/dynamic-view-branch-index"

/** Keeps only index-retained visible business rows in the materialized Tree. */
export class DynamicViewBranchTree$<RowData$ extends object, Payload$> {
    readonly index$: DynamicViewBranchIndex$<Payload$>
    private readonly rows_by_identity_$ = new Map<string, Row<RowData$>>()
    private readonly identities_by_row_id_$ = new Map<number, string>()
    private readonly nodes_by_identity_$ = new Map<string, DynamicViewBranchNode$<Payload$>>()

    constructor(readonly source$: Tree<RowData$>, readonly root_scope$: string, payloadBudget$: number,
        private readonly create_data_$: (payload$: Payload$) => RowInput<RowData$>,
        private readonly update_data_$: (row$: Row<RowData$>, payload$: Payload$) => void,
        initialTreeViewLevel$: number = 0) {
        this.index$ = new DynamicViewBranchIndex$<Payload$>(payloadBudget$, initialTreeViewLevel$)
    }

    get generation$() { return this.index$.generation$ }
    get visible_total_$() {
        return this.index$.scope_total_$(this.root_scope$) === undefined
            ? undefined : this.index$.visible_total_$(this.root_scope$)
    }

    reset_$() {
        this.index$.invalidate_$()
        this.source$.clear()
        this.rows_by_identity_$.clear()
        this.identities_by_row_id_$.clear()
        this.nodes_by_identity_$.clear()
    }

    row_id_at_$(index$: number): number | undefined {
        const node$ = this.index$.visible_position_$(this.root_scope$, index$)?.node$
        return node$ ? this.rows_by_identity_$.get(node$.identity$)?.id : undefined
    }

    row_index_$(rowId$: number): number | undefined {
        const identity$ = this.identities_by_row_id_$.get(rowId$)
        return identity$ ? this.index$.visible_identity_position_$(this.root_scope$, identity$) : undefined
    }

    row_identity_$(rowId$: number): string | undefined { return this.identities_by_row_id_$.get(rowId$) }
    row_for_identity_$(identity$: string): Row<RowData$> | undefined { return this.rows_by_identity_$.get(identity$) }
    node_for_row_$(rowId$: number): DynamicViewBranchNode$<Payload$> | undefined {
        const identity$ = this.identities_by_row_id_$.get(rowId$)
        return identity$ ? this.nodes_by_identity_$.get(identity$) : undefined
    }
    is_expanded_$(rowId$: number): boolean | undefined {
        const identity$ = this.identities_by_row_id_$.get(rowId$)
        return identity$ ? this.index$.is_expanded_$(identity$) : undefined
    }
    set_expanded_$(rowId$: number, expanded$: boolean): string | undefined {
        const node$ = this.node_for_row_$(rowId$)
        if (!node$?.children_scope$) return undefined
        this.index$.set_expanded_$(node$.identity$, expanded$, node$.depth$)
        this.reconcile_$()
        return expanded$ ? node$.children_scope$ : undefined
    }

    missing_window_$(top$: number, screen$: number, maxRows$: number, preferredIndex$?: number) {
        return this.index$.scope_total_$(this.root_scope$) === undefined ? undefined
            : this.index$.missing_window_$(this.root_scope$, top$, screen$, maxRows$, preferredIndex$)
    }

    replace_window_$(window$: DynamicViewBranchWindow$<Payload$>, generation$: number): boolean {
        if (!this.index$.replace_window_$(window$, generation$)) return false
        this.reconcile_$()
        return true
    }

    private remove_row_$(identity$: string) {
        const row$ = this.rows_by_identity_$.get(identity$)
        if (!row$) return
        for (const [otherIdentity$, otherRow$] of this.rows_by_identity_$) {
            let ancestor$ = otherRow$.parentRow
            while (ancestor$) {
                if (ancestor$ === row$) {
                    this.rows_by_identity_$.delete(otherIdentity$)
                    this.identities_by_row_id_$.delete(otherRow$.id)
                    this.nodes_by_identity_$.delete(otherIdentity$)
                    break
                }
                ancestor$ = ancestor$.parentRow
            }
        }
        row$.delete()
        this.rows_by_identity_$.delete(identity$)
        this.identities_by_row_id_$.delete(row$.id)
        this.nodes_by_identity_$.delete(identity$)
    }

    private reconcile_$() {
        if (this.index$.scope_total_$(this.root_scope$) === undefined) return
        const segments$ = this.index$.visible_segments_$(this.root_scope$)
        const retained$ = new Set(segments$.flatMap(segment$ => segment$.node$ ? [segment$.node$.identity$] : []))
        for (const [identity$] of this.rows_by_identity_$) if (!retained$.has(identity$)) this.remove_row_$(identity$)
        const parent_by_scope$ = new Map<string, Row<RowData$> | undefined>([[this.root_scope$, undefined]])
        const sibling_index$ = new Map<Row<RowData$> | undefined, number>()
        for (const segment$ of segments$) {
            const node$ = segment$.node$
            if (!node$) continue
            if (!parent_by_scope$.has(segment$.scope$)) continue
            const parent$ = parent_by_scope$.get(segment$.scope$)
            let row$ = this.rows_by_identity_$.get(node$.identity$)
            if (row$ && row$.parentRow !== parent$) {
                this.remove_row_$(node$.identity$)
                row$ = undefined
            }
            if (!row$) {
                row$ = parent$ ? parent$.addChild(this.create_data_$(node$.payload$))
                    : this.source$.addLast(this.create_data_$(node$.payload$))
                this.rows_by_identity_$.set(node$.identity$, row$)
                this.identities_by_row_id_$.set(row$.id, node$.identity$)
            } else this.update_data_$(row$, node$.payload$)
            const targetIndex$ = sibling_index$.get(parent$) ?? 0
            row$.move(targetIndex$ - row$.getIndex())
            sibling_index$.set(parent$, targetIndex$ + 1)
            this.nodes_by_identity_$.set(node$.identity$, node$)
            if (node$.children_scope$) parent_by_scope$.set(node$.children_scope$, row$)
        }
    }
}
