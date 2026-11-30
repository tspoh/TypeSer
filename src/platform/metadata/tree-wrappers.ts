import type {MdModelClassSpec, MdNewResult} from "src/platform/types/types";
import {md_persistent, type Md_root, registerType, value_list_item_any} from "src/platform/metadata/metadata";
import folderTableOutline from "@iconify-icons/mdi/folder-table-outline";
import formatListBulleted from "@iconify-icons/mdi/format-list-bulleted";
import {Tree, type RowInput, type RowMaterializer} from "src/platform/metadata/impl-tree";
import {MetadataClass} from "src/platform/types/types-todo";
import type {Ref} from "src/platform/runtime/impl-ref";
import {keyNames$} from "src/platform/core/key-names";
import {standardAttributeIds} from "src/platform/core/constants";

export type Attr_list_value<Type extends Md_root> = Type extends typeof md_persistent ? Ref<InstanceType<Type>> : MdNewResult<Type>
export type Attr_list_item<Type extends Md_root, Value = Attr_list_value<Type>> = value_list_item_any & {value$: Value}


export type Attr_wrappers = typeof attr_wrappers
export class attr_wrappers<T extends object> extends Tree<T> {
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: ()=>({description$: __IS_DEV__ ? "Attribute Wrappers" : ""}),
    } as const satisfies MdModelClassSpec<Attr_wrappers>)
}

export type Attr_tree_wrapper = typeof attr_tree_wrapper
export class attr_tree_wrapper<T extends object> extends Tree<T> {
    declare static readonly icon$: unknown

    constructor(
        json?: Iterable<RowInput<T> & {readonly [standardAttributeIds.parent_id$]?: number | null}>,
        materializeRow$?: RowMaterializer<T>,
    ) {
        super(undefined, materializeRow$)
        if (!json) return
        const rows$: ReturnType<attr_tree_wrapper<T>["addLast"]>[] = []
        for (const input$ of json) {
            const {[standardAttributeIds.parent_id$]: parentId$, ...row$} = input$
            if (parentId$ === undefined || parentId$ === null) {
                rows$.push(this.addLast(row$ as RowInput<T>))
                continue
            }
            if (!Number.isInteger(parentId$) || parentId$ <= 0 || parentId$ > rows$.length) {
                throw new Error(
                    `Tree parent_id$ (${standardAttributeIds.parent_id$}) must reference a preceding 1-based row, received ${parentId$}`,
                )
            }
            rows$.push(rows$[parentId$ - 1].addChild(row$ as RowInput<T>))
        }
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: ()=>({description$: __IS_DEV__ ? "Metadata Tree" : "", icon$: __IS_DEV__ ? folderTableOutline : undefined}),
    } as const satisfies MdModelClassSpec<Attr_tree_wrapper>)
}


export type Attr_list_wrapper = typeof attr_list_wrapper
export class attr_list_wrapper<Type extends Md_root, Value = Attr_list_value<Type>> extends Tree<Attr_list_item<Type, Value>> {
    declare static readonly icon$: unknown

    constructor(
        json?: Iterable<Value | RowInput<Attr_list_item<Type, Value>>>,
        materializeRow$?: RowMaterializer<Attr_list_item<Type, Value>>,
    ) {
        super(json && Array.from(json, value$ =>
            value$ && typeof value$ === "object" && Object.hasOwn(value$, keyNames$.value$)
                ? value$ as RowInput<Attr_list_item<Type, Value>>
                : {value$: value$} as RowInput<Attr_list_item<Type, Value>>,
        ), materializeRow$)
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: ()=>({description$: __IS_DEV__ ? "Metadata List" : "", icon$: __IS_DEV__ ? formatListBulleted : undefined}),
    } as const satisfies MdModelClassSpec<Attr_list_wrapper>)
}

export type attr_type_list_wrapper<Type extends Md_root = Md_root> = attr_list_wrapper<Type, Type>

export type Attr_table_wrapper = typeof attr_table_wrapper
export class attr_table_wrapper<T extends object> extends Tree<T> {
    declare readonly metadata_$: MetadataClass<Attr_table_wrapper>
    declare static readonly icon$: unknown

    constructor(
        json?: Iterable<RowInput<T> & {readonly [standardAttributeIds.parent_id$]?: never}>,
        materializeRow$?: RowMaterializer<T>,
    ) {
        super(undefined, materializeRow$)
        if (!json) return
        for (const input$ of json) {
            if (standardAttributeIds.parent_id$ in input$) {
                throw new Error(`Table row JSON cannot contain parent_id$ (${standardAttributeIds.parent_id$})`)
            }
            if ("_r" in input$) throw new Error("Table row cannot contain child rows")
            this.addLast(input$)
        }
    }

    /** Read a numeric column total through a form data path, including on an empty table. */
    get totals_$(): {readonly [K in keyof T as T[K] extends number ? K : never]: number} {
        return this.#totals ??= new Proxy(Object.create(null), {
            get: (_target$, field$) => {
                if (typeof field$ !== "string" || field$ in {metadata_$: 1, static_fields_$: 1}) return
                let total$ = 0
                for (const row$ of this) {
                    const value$ = Reflect.get(row$, field$)
                    if (typeof value$ === "number") total$ += value$
                }
                return total$
            },
        })
    }
    #totals?: {readonly [K in keyof T as T[K] extends number ? K : never]: number}

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: ()=>({description$: __IS_DEV__ ? "Metadata Table" : "", icon$: __IS_DEV__ ? folderTableOutline : undefined}),
    } as const satisfies MdModelClassSpec<Attr_table_wrapper>)
}
