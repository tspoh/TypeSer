import type {ComponentProps, ComponentType, HTMLAttributes, ReactElement, ReactNode, RefObject} from "react";
import type {Row, Tree} from "src/platform/metadata/impl-tree";
import type {RuntimeForm} from "src/platform/ui/form/runtime-form";
import type {Md_form, Md_object} from "src/platform/metadata/metadata";
import type {sys_ui_f_item, sys_ui_f_tree} from "src/platform/ui/model/ui-items";
import type {sys_ui_form} from "src/platform/ui/model/ui-forms";
import type {ReadonlyKeys} from "src/platform/core/constants";
import type {ChoiceFixedInput$, ChoiceLinkInput$} from "src/platform/types/choice-parameters";
import type {attr_table_wrapper} from "src/platform/metadata/tree-wrappers";
import type {UiMenuLayoutInteraction$} from "src/platform/ui/contracts/ui-tabs-interaction";

export type UiCommandItem = sys_ui_f_item | sys_ui_form
export type DevJsxModuleLocation = {name: string, path: string}
export type CorpMenuLayoutItem = UiFormItemComponent & {
    readonly elementRef$?: {readonly current: HTMLElement | null}
    readonly only_in_all_actions$?: unknown
}
export type CorpMenuLayoutProps = {
    style?: React.CSSProperties
    portal_host$?: RefObject<HTMLElement | null>
    interaction_ref_$?: RefObject<UiMenuLayoutInteraction$ | null>
    children: ReactNode
    all_actions_children$?: ReactNode
    toolbar_children$?: ReactNode
    items$: readonly CorpMenuLayoutItem[]
    default_item$?: CorpMenuLayoutItem
    forced_default_child$?: ReactElement<Record<string, unknown>>
    forced_default_ref$?: RefObject<HTMLButtonElement | null>
    aria_label$: string
    class_name$?: string
    content_role$?: HTMLAttributes<HTMLDivElement>["role"]
    has_extra_actions_$?: () => boolean
    hide_all_actions$?: boolean
    all_actions_text$?: string | null
}
export type UiFormItemComponent<T extends sys_ui_f_item = sys_ui_f_item> = ComponentType<any> & T
type MaterializedUiItemValue<T> = T extends sys_ui_f_item ? UiFormItemComponent<T> : T
export type MaterializedUiItem<T extends object> = {
    [K in keyof T]: MaterializedUiItemValue<T[K]>
}
export type UiTreeCommandActions = {
    add_row_$?(parameter$?: unknown, clone$?: boolean): unknown
    add_sub_row_$?(parameter$?: unknown): unknown
    delete_row_$?(): unknown
    edit_row_$?(): unknown
    sort_ascending_$?(): unknown
    sort_descending_$?(): unknown
    sort_recursive_ascending_$?(): unknown
    sort_recursive_descending_$?(): unknown
}
export type UiCommandRuntimeItem = UiCommandItem & UiTreeCommandActions & {readonly form$?: RuntimeForm<any>}

export type Sys_ui_event<Item, Details extends object = object> =
    (event$: {readonly item$: Item} & Details) => void
export type Sys_ui_command_event<Item> = Sys_ui_event<Item, {
    readonly command_source$: unknown
    readonly current_source$: unknown
    readonly ctrl_key$?: boolean
}>
export type Sys_ui_standard_processing_event<Item, Details extends object = object> =
    Sys_ui_event<Item, Details & {standard_processing$: boolean}>

export type RuntimeUiClass = Md_object
type RuntimeItemComponentProps<T extends ComponentType<any>> = ComponentProps<T> & { path$: ComponentProps<T> } & (ComponentProps<T> extends Tree<infer R> ? {
    rowPath$: R
} : {})
export type RuntimeTreeCell<R extends object> = (use$: <P extends any[]>(...p: P) => P, row$: Row<R>) => ReactNode
export type Sys_ui_f_tree_row_html_attributes = Omit<HTMLAttributes<HTMLTableRowElement>, "children" | "onClick">
export type Sys_ui_f_tree_row_props<R extends object = any> = {
    bivarianceHack(use$: <P extends any[]>(...p: P) => P, row$: Row<R>): Sys_ui_f_tree_row_html_attributes
}["bivarianceHack"]
export type RuntimeUiChildren<T extends RuntimeUiClass> = ReactNode
type RuntimeUiPropKey<T extends object> = Exclude<Exclude<Exclude<keyof T, ReadonlyKeys<T>>, `${string}_$`>, "children">
export type RuntimeUiClassProps<T extends RuntimeUiClass> =
    Partial<Pick<InstanceType<T>, Exclude<RuntimeUiPropKey<InstanceType<T>>, "choice_parameters$" | "choice_parameter_links$">>> &
    {children?: RuntimeUiChildren<T>} &
    (InstanceType<T> extends {choice_parameters$: unknown} ? {choice_parameters$?: readonly ChoiceFixedInput$[]; choice_parameter_links$?: readonly ChoiceLinkInput$[]} : object)
export type RuntimeFormItem<T extends ComponentType<any> | RuntimeUiClass> = T extends RuntimeUiClass
    ? ((props: RuntimeUiClassProps<T>) => ReactNode) & InstanceType<T> & {path$: RuntimeUiClassProps<T>}
    : T extends ComponentType<any>
        ? T & RuntimeItemComponentProps<T>
        : never

export type MaterializedRuntimeFormItem<T extends RuntimeUiClass> =
    ComponentType<RuntimeUiClassProps<T>> &
    InstanceType<T> & {readonly path$: Partial<InstanceType<T>>}

type InlineFormItemIdentity = {name$?: string, class_name$?: string}
export type InlineMaterializedRuntimeFormItem<T extends RuntimeUiClass> =
    ComponentType<Omit<RuntimeUiClassProps<T>, "name$" | "class_name$"> & InlineFormItemIdentity> &
    InstanceType<T> & {readonly path$: Partial<InstanceType<T>>}

export function inlineMaterializedFormItem$<T extends RuntimeUiClass & {prototype: sys_ui_f_item}>(RuntimeClass$: T) {
    return RuntimeClass$ as unknown as InlineMaterializedRuntimeFormItem<T>
}

export type CreateRuntimeFormItems = <T extends ComponentType<any> | RuntimeUiClass>(Component: T, addToItems?:boolean) => {
    [x: string]: RuntimeFormItem<T>
}

export type FForm<T extends Md_form | Md_object> = InstanceType<T> & RuntimeForm<T>;
export {OverlayThemeScope$, useOverlayThemeScope$} from "src/platform/ui/common/overlay-theme-scope";
