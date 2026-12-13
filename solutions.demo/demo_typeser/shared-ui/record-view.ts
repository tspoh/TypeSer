import {metadataFieldId$, sys_any_scalar_ref_union, type attr_field, type Md_object, type md_persistent} from "src/platform/metadata/metadata";
import {autoDynamicViewGuid$, md_dynamic_view, type DynamicViewResultRow} from "src/platform/query/dynamic-view";
import {q_comparison, q_settings_item_view_mode} from "src/platform/query/query-metadata";
import type {Ref} from "src/platform/runtime/impl-ref";

export type RecordView$<Source$ extends Md_object> = md_dynamic_view<DynamicViewResultRow<{main_table$: Source$}>>

export type RecordViewMatch$ =
    | {field$: attr_field; ref$: Ref<md_persistent> | md_persistent}
    | {field$: attr_field; value$: boolean | string | number}

/** A standard dynamic list, optionally restricted to a single reference or scalar value by its host form. */
export function recordView$<Source$ extends Md_object>(source$: Source$, match$?: RecordViewMatch$) {
    const rawValue$ = match$ ? ("ref$" in match$ ? match$.ref$ : match$.value$) : undefined
    return md_dynamic_view.adjust_value$({
        ref$: autoDynamicViewGuid$(source$),
        main_table$: source$,
        settings$: match$ ? [{filter$: {items$: [{filter_item$: {
            use$: true, view_mode$: q_settings_item_view_mode.inaccessible$,
            left_value$: {path$: [metadataFieldId$(match$.field$)]},
            comparison_type$: q_comparison.equal$, right_value$: {value$: sys_any_scalar_ref_union.adjust_value$(rawValue$ as any)},
        }}]}}] : [],
    }) as RecordView$<Source$>
}
