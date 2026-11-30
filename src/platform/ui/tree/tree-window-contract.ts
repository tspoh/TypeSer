import type {Md_root} from "src/platform/metadata/metadata"

/** Optional flat-window capability. IDs are runtime Tree row IDs, never domain keys. */
export interface TreeWindowController$ {
    /** Whether this window currently exposes expandable hierarchy rows. */
    readonly window_hierarchy_$?: boolean
    readonly window_total_$: number | undefined
    readonly window_start_$: number
    readonly window_length_$: number
    readonly window_scroll_$: number | undefined
    readonly window_navigation_$: number | undefined
    window_row_id_$(index$: number): number | undefined
    window_index_$(rowId$: number): number | undefined
    window_viewport_$(top$: number, screen$: number, keyboard$?: boolean): void
    window_take_scroll_$(): number | undefined
    window_navigate_$(index$: number): void
    /** Query/source generation, stable across same-query viewport acquisition. */
    readonly window_generation_$?: number
    /** Acquire the current-order index without selecting it. Cancellation never activates a row. */
    window_acquire_$(index$: number, signal$: AbortSignal): Promise<number | undefined>
    window_settle_$(signal$: AbortSignal): Promise<boolean>
    /** Optional lazy-tree authority; undefined retains the ordinary in-memory child test. */
    window_has_children_$?(rowId$: number): boolean | undefined
    window_is_expanded_$?(rowId$: number): boolean | undefined
    window_toggle_expansion_$?(rowId$: number, expanded$: boolean): void
    /** Synthetic group caption path. Defined only for a group row; the table spans it across all columns. */
    window_group_caption_$?(rowPath$: object): unknown
    /** Evaluate once per real row; the reader records ordinary row-path subscriptions. */
    readonly window_appearance_plan_$?: object
    window_row_appearance_$?(read$: (name$: string) => unknown): (item$: object, custom$: boolean) =>
        {css$: string; className$?: string; default_alignment$?: string} | undefined
    /** Resolve the declared type of a row value path when transport values need type-aware presentation. */
    window_row_value_type_$?(path$: object): Md_root | undefined
}
