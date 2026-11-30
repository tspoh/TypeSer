import type {U} from "src/platform/types/types";
import type {Md_root, sys_any_scalar_ref_union} from "src/platform/metadata/metadata";
import {q_comparison, q_conditional_appearance, q_conditional_appearance_item, q_field, q_filter, q_filter_item, q_filter_item_group, q_filter_items_group_type, q_group, q_group_field, q_order, q_order_item, q_parameter, q_setting_structure_item_collection, q_settings_item_state, q_sort_direction} from "src/platform/query/query-metadata";
import {qFieldPathIds$} from "src/platform/query/dynamic-view-settings-context";

/** Application-provided, already projected bindings. Wire names never become SQL or runtime property paths. */
export type DynamicViewOperationField$ = Readonly<{
    name$: string;
    field$: q_field;
    comparisons$: readonly Readonly<{name$: string; comparison$: q_comparison}>[];
    decode_value_$: (value$: unknown) => U<typeof sys_any_scalar_ref_union>;
    orderable$: boolean;
    groupable$: boolean;
    value_family$: string;
    value_schema$: Readonly<Record<string, unknown>>;
}>;

/** Model boundary schema from the caller's projected bindings. Context/revision are supplied by
 * the authenticated application, never selected by the model. A schema is not query authority.
 */
export function dynamicViewOperationToolSchema$(policy$: DynamicViewOperationPolicy$): Readonly<Record<string, unknown>> {
    if (!policy$.fields$.length) throw new Error("A view proposal needs projected fields.");
    function object$(properties$: Record<string, unknown>) {
        return {type: "object", properties: properties$, required: Object.keys(properties$), additionalProperties: false};
    }
    function list$(items$: unknown, maximum$: number) { return {type: "array", items: items$, maxItems: maximum$}; }
    function nullable$(schema$: unknown) { return {anyOf: [schema$, {type: "null"}]}; }
    const nodes$: unknown[] = [];
    for (const field$ of policy$.fields$) {
        for (const kind$ of ["scalar", "list", "unary"]) {
            const comparisons$ = field$.comparisons$.filter(value$ => operationComparisonKind$(value$.comparison$) === kind$).map(value$ => value$.name$);
            if (!comparisons$.length) continue;
            nodes$.push(object$({field: {type: "string", enum: [field$.name$]}, comparison: {type: "string", enum: comparisons$},
                value: kind$ === "list" ? list$(field$.value_schema$, 256) : kind$ === "unary" ? {type: "null"} : field$.value_schema$}));
            if (kind$ === "scalar") nodes$.push(object$({field: {type: "string", enum: [field$.name$]}, comparison: {type: "string", enum: comparisons$},
                right_field: {type: "string", enum: policy$.fields$.filter(right$ => right$.value_family$ === field$.value_family$).map(right$ => right$.name$)}}));
        }
    }
    const nodeRef$ = {$ref: "#/$defs/filter_node"};
    nodes$.push(object$({operator: {type: "string", enum: ["and", "or", "not"]}, conditions: {...list$(nodeRef$, 64), minItems: 1}}));
    const order$ = {anyOf: policy$.fields$.filter(field$ => field$.orderable$).map(field$ => object$({field: {type: "string", enum: [field$.name$]}, direction: {type: "string", enum: ["asc", "desc"]}}))};
    if (!order$.anyOf.length) throw new Error("A view proposal needs an orderable field.");
    return {...object$({filter: nullable$(list$(nodeRef$, 64)), order: nullable$(list$(order$, 16)),
        group: nullable$(list$({type: "string", enum: policy$.fields$.filter(field$ => field$.groupable$).map(field$ => field$.name$)}, 16)),
        appearance: nullable$(list$(object$({conditions: list$(nodeRef$, 64), fields: list$({type: "string", enum: policy$.fields$.map(field$ => field$.name$)}, 16),
            background_color: nullable$({type: "string", minLength: 1, maxLength: 256}),
            text_color: nullable$({type: "string", minLength: 1, maxLength: 256})}), 16)),
        reset: {type: "boolean"}}), $defs: {filter_node: {anyOf: nodes$}}};
}
export type DynamicViewOperationPolicy$ = Readonly<{
    metadata_root$: Md_root;
    fields$: readonly DynamicViewOperationField$[];
}>;
export type DynamicViewOperationPatch$ = Readonly<{
    filter$?: q_filter;
    order$?: q_order;
    structure$?: q_setting_structure_item_collection;
    conditional_appearance$?: q_conditional_appearance;
    reset$: boolean;
}>;

/** Own JSON properties only, with no ignored model arguments or arbitrary prototype objects. */
function operationRecord$(value$: unknown, keys$: readonly string[], required$: readonly string[] = []): Record<string, unknown> {
    if (!value$ || typeof value$ !== "object" || Array.isArray(value$)) throw new Error("Operation must be an object.");
    const prototype$ = Object.getPrototypeOf(value$);
    if (prototype$ !== Object.prototype && prototype$ !== null) throw new Error("Operation must contain plain JSON objects.");
    const record$ = value$ as Record<string, unknown>;
    if (Reflect.ownKeys(record$).some(key$ => typeof key$ !== "string" || !keys$.includes(key$))) throw new Error("Unsupported operation argument.");
    if (required$.some(key$ => !Object.hasOwn(record$, key$))) throw new Error("Required operation argument is missing.");
    return record$;
}
function operationList$(value$: unknown, maximum$: number): readonly unknown[] {
    if (!Array.isArray(value$) || value$.length > maximum$) throw new Error("Operation collection exceeds its supported limit.");
    return value$;
}
function operationColor$(value$: unknown): string | undefined {
    if (value$ === null) return;
    if (typeof value$ !== "string" || !value$.length || value$.length > 256) throw new Error("Color must be a nonempty CSS string or null.");
    return value$;
}
function operationField$(name$: unknown, policy$: DynamicViewOperationPolicy$): DynamicViewOperationField$ {
    const matches$ = policy$.fields$.filter(field$ => field$.name$ === name$);
    if (matches$.length !== 1) throw new Error("Field is unavailable in this view.");
    const field$ = matches$[0];
    const path$ = qFieldPathIds$(field$.field$);
    if (!path$.length || path$.length > 8 || path$.some(id$ => !Number.isSafeInteger(id$) || id$ === 0)) throw new Error("Operation field binding is invalid.");
    return field$;
}
function operationComparisonKind$(comparison$: q_comparison) {
    return comparison$ === q_comparison.in_list$ || comparison$ === q_comparison.not_in_list$ ? "list"
        : comparison$ === q_comparison.filled$ || comparison$ === q_comparison.not_filled$ ? "unary" : "scalar";
}
/** Structural checks use runtime slash escaping; PostgreSQL validates regex ranges at admission. */
function operationLikePattern$(value$: unknown) {
    if (typeof value$ !== "string") throw new Error("LIKE pattern must be text.");
    let inClass$ = false, classStart$ = false, classMembers$ = 0;
    for (let index$ = 0; index$ < value$.length; ++index$) {
        let character$ = value$[index$], escaped$ = false;
        if (character$ === "/") {
            if (++index$ === value$.length) throw new Error("Invalid LIKE pattern: trailing escape.");
            character$ = value$[index$]; escaped$ = true;
        }
        if (inClass$) {
            if (!escaped$ && character$ === "]") {
                if (!classMembers$) throw new Error("Invalid LIKE pattern: empty class.");
                inClass$ = false;
            } else {
                if (escaped$ || character$ !== "^" || !classStart$) ++classMembers$;
                classStart$ = false;
            }
        } else if (!escaped$ && character$ === "[") { inClass$ = true; classStart$ = true; classMembers$ = 0; }
    }
    if (inClass$) throw new Error("Invalid LIKE pattern: unclosed class.");
}
function operationFilter$(value$: unknown, policy$: DynamicViewOperationPolicy$): q_filter {
    const filter$ = q_filter.adjust_value$({}, policy$.metadata_root$);
    let nodes$ = 0;
    function append$(values$: unknown, tree$: Pick<typeof filter$.items$, "addLast">, depth$: number) {
      if (depth$ > 8) throw new Error("Filter nesting exceeds eight levels.");
      for (const conditionValue$ of operationList$(values$, 64)) {
        if (++nodes$ > 64) throw new Error("Filter exceeds 64 nodes.");
        const condition$ = operationRecord$(conditionValue$, ["operator", "conditions", "field", "comparison", "value", "right_field"]);
        if (Object.hasOwn(condition$, "operator")) {
            operationRecord$(condition$, ["operator", "conditions"], ["operator", "conditions"]);
            const groupType$ = condition$.operator === "and" ? q_filter_items_group_type.and_group$ : condition$.operator === "or" ? q_filter_items_group_type.or_group$ : condition$.operator === "not" ? q_filter_items_group_type.not_group$ : undefined;
            if (!groupType$ || !operationList$(condition$.conditions, 64).length) throw new Error("Invalid logical group.");
            const row$ = tree$.addLast({filter_item_group$: q_filter_item_group.adjust_value$({use$: true, group_type$: groupType$}, policy$.metadata_root$)});
            append$(condition$.conditions, row$.children, depth$ + 1);
            continue;
        }
        const fieldOperand$ = Object.hasOwn(condition$, "right_field");
        operationRecord$(condition$, fieldOperand$ ? ["field", "comparison", "right_field"] : ["field", "comparison", "value"], fieldOperand$ ? ["field", "comparison", "right_field"] : ["field", "comparison", "value"]);
        const field$ = operationField$(condition$.field, policy$);
        const comparisons$ = field$.comparisons$.filter(comparison$ => comparison$.name$ === condition$.comparison);
        if (comparisons$.length !== 1) throw new Error("Comparison is unavailable for this field.");
        const comparison$ = comparisons$[0].comparison$;
        const kind$ = operationComparisonKind$(comparison$);
        const right$ = fieldOperand$ ? operationField$(condition$.right_field, policy$) : undefined;
        if (right$ && (kind$ !== "scalar" || right$.value_family$ !== field$.value_family$)) throw new Error("Right field has an incompatible type.");
        if (kind$ === "unary" && condition$.value !== null) throw new Error("Filled comparison requires null as its unused operand.");
        if (!right$ && (comparison$ === q_comparison.like$ || comparison$ === q_comparison.not_like$)) operationLikePattern$(condition$.value);
        const values$ = kind$ === "list" ? operationList$(condition$.value, 256).map(value$ => field$.decode_value_$(value$)) : undefined;
        const item$ = q_filter_item.adjust_value$({use$: true, left_value$: {path$: [...qFieldPathIds$(field$.field$)]}, comparison_type$: comparison$,
            right_value$: right$ ? {field$: {path$: [...qFieldPathIds$(right$.field$)]}} : kind$ === "unary" ? {} : values$ ? {values$: []} : {value$: field$.decode_value_$(condition$.value)}}, policy$.metadata_root$);
        if (values$) for (const value$ of values$) item$.right_value$.values$.addLast({value$});
        tree$.addLast({filter_item$: item$});
      }
    }
    append$(value$, filter$.items$, 0);
    return filter$;
}

/** Validate the complete request before touching settings. Context checks do not replace server authentication/RLS. */
export function parseDynamicViewOperation$(payload$: unknown, policy$: DynamicViewOperationPolicy$, context$: Readonly<{id$: string; revision$: number}>): DynamicViewOperationPatch$ {
    const request$ = operationRecord$(payload$, ["context_id", "expected_revision", "filter", "order", "group", "appearance", "reset"], ["context_id", "expected_revision"]);
    if (request$.context_id !== context$.id$ || !context$.id$) throw new Error("Operation belongs to another view context.");
    if (!Number.isSafeInteger(request$.expected_revision) || request$.expected_revision !== context$.revision$) throw new Error("View revision has changed. Read its current conditions first.");
    if (Object.hasOwn(request$, "reset") && typeof request$.reset !== "boolean") throw new Error("Reset must be a boolean.");
    const reset$ = request$.reset === true;
    const hasPatch$ = ["filter", "order", "group", "appearance"].some(key$ => request$[key$] !== undefined && request$[key$] !== null);
    if (reset$ && hasPatch$) throw new Error("Reset cannot be combined with another settings change.");
    if (!reset$ && !hasPatch$) throw new Error("Operation has no settings change.");
    const filter$ = request$.filter == null ? undefined : operationFilter$(request$.filter, policy$);
    let order$: q_order | undefined;
    if (request$.order != null) {
        order$ = q_order.adjust_value$({}, policy$.metadata_root$);
        const used$ = new Set<DynamicViewOperationField$>();
        for (const value$ of operationList$(request$.order, 16)) {
            const item$ = operationRecord$(value$, ["field", "direction"], ["field", "direction"]);
            const field$ = operationField$(item$.field, policy$);
            if (!field$.orderable$ || used$.has(field$)) throw new Error("Order field is unavailable or repeated.");
            const direction$ = item$.direction === "asc" ? q_sort_direction.asc$ : item$.direction === "desc" ? q_sort_direction.desc$ : undefined;
            if (!direction$) throw new Error("Unsupported order direction.");
            used$.add(field$);
            order$.items$.addLast({order_item$: q_order_item.adjust_value$({use$: true, field$: {path$: [...qFieldPathIds$(field$.field$)]}, order_type$: direction$})});
        }
    }
    let structure$: q_setting_structure_item_collection | undefined;
    if (request$.group != null) {
        structure$ = q_setting_structure_item_collection.adjust_value$({}, policy$.metadata_root$);
        const names$ = operationList$(request$.group, 16);
        const used$ = new Set<DynamicViewOperationField$>();
        if (names$.length) {
            const group$ = q_group.adjust_value$({use$: true, state$: q_settings_item_state.enabled$}, policy$.metadata_root$);
            for (const name$ of names$) {
                const field$ = operationField$(name$, policy$);
                if (!field$.groupable$ || used$.has(field$)) throw new Error("Group field is unavailable or repeated.");
                used$.add(field$);
                group$.group_fields$.items$.addLast({group_field$: q_group_field.adjust_value$({use$: true, field$: {path$: [...qFieldPathIds$(field$.field$)]}}, policy$.metadata_root$)});
            }
            structure$.items$.addLast({group$: group$});
        }
    }
    let conditional_appearance$: q_conditional_appearance | undefined;
    if (request$.appearance != null) {
        conditional_appearance$ = q_conditional_appearance.adjust_value$({}, policy$.metadata_root$);
        for (const value$ of operationList$(request$.appearance, 16)) {
            const item$ = operationRecord$(value$, ["conditions", "fields", "background_color", "text_color"], ["conditions", "fields", "background_color", "text_color"]);
            const background$ = operationColor$(item$.background_color);
            const text$ = operationColor$(item$.text_color);
            if (!background$ && !text$) throw new Error("Appearance needs a background or text color.");
            const rule$ = q_conditional_appearance_item.adjust_value$({use$: true}, policy$.metadata_root$);
            rule$.filter$ = operationFilter$(item$.conditions, policy$);
            if (background$) rule$.appearance$.items$.addLast({use$: true, parameter$: q_parameter.adjust_value$({name$: "background-color"}, policy$.metadata_root$), value$: background$});
            if (text$) rule$.appearance$.items$.addLast({use$: true, parameter$: q_parameter.adjust_value$({name$: "color"}, policy$.metadata_root$), value$: text$});
            const targets$ = new Set<DynamicViewOperationField$>();
            for (const name$ of operationList$(item$.fields, 16)) {
                const field$ = operationField$(name$, policy$);
                if (targets$.has(field$)) throw new Error("Appearance target is repeated.");
                targets$.add(field$);
                rule$.fields$.items$.addLast({use$: true, field$: q_field.adjust_value$({path$: [...qFieldPathIds$(field$.field$)]}, policy$.metadata_root$)});
            }
            conditional_appearance$.items$.addLast({item$: rule$});
        }
    }
    return {filter$, order$, structure$, conditional_appearance$, reset$};
}

/** Merge independent slices; callers own context revision, refresh, lifecycle and authoritative fixed settings. */
export function applyDynamicViewOperation$(settings$: {filter$: q_filter; order$: q_order; structure$: q_setting_structure_item_collection; conditional_appearance$: q_conditional_appearance}, patch$: DynamicViewOperationPatch$): void {
    if (patch$.reset$) throw new Error("Reset requires the application's declared baseline.");
    if (patch$.filter$) settings$.filter$ = patch$.filter$;
    if (patch$.order$) settings$.order$ = patch$.order$;
    if (patch$.structure$) settings$.structure$ = patch$.structure$;
    if (patch$.conditional_appearance$) settings$.conditional_appearance$ = patch$.conditional_appearance$;
}
