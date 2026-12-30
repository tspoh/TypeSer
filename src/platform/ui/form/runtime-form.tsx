import {isSubtype$} from "src/platform/core/utils"
import {fieldAppliesToObject$, objectIsFolder$, folderCatalog$} from "src/platform/metadata/hierarchy"
import {identifierCaption$} from "src/platform/metadata/metadata-representations"
import {missingRequiredFields$} from "src/platform/runtime/required-fields"
import {attr_table_wrapper as RuntimeAttrTable} from "src/platform/metadata/tree-wrappers"
import {md_enum, md_independent_info_register, type value_list_item_any} from "src/platform/metadata/metadata"
import {chooseFieldReference$, findReferencesForm$, openReferenceObject$, type ReferenceFieldRequest$} from "src/platform/ui/form/reference-tools"
import type {Ref} from "src/platform/runtime/impl-ref"
import {attr_field, attr_standard} from "src/platform/metadata/metadata"
import {lockDataForEdit_$, renewEditLocks_$, unlockDataForEdit_$} from "src/platform/runtime/persistent-runtime-api"
import {changeObjectStatus$, documentWriteMode$, copyPersistentDraft$, objectMarked$, objectPosted$, postingField$, readPersistentObject$, replacePersistentDraft$, savedObject$, standardObjectType$, type ObjectStatusAction$} from "src/platform/runtime/persistent-standard-commands"
import {confirmObjectAction$, persistentEditorParameters$, standardObjectCommand$, withObjectCommandErrors$} from "src/platform/ui/form/standard-object-actions"
import {uiElementExposed$} from "src/platform/ui/contracts/ui-exposure"
import {keyNames$} from "src/platform/core/key-names"
import type {ChoicePathInput$} from "src/platform/types/choice-parameters";
import type {UiIntentState$} from "src/platform/runtime/ui-intent";
import type {GoogleMapsSession$} from "src/platform/ui/map/google-maps-session";
import {attr_dynamic_view, md_form, type Md_form, type Md_object, md_object, md_persistent, md_info_register, md_root, md_memory_union, type PersistentWriteOptions$} from "src/platform/metadata/metadata";
import {assign, entriesIncludingInherited, freeze, freezeAll, getProxyPrototype, hasOwn, isString, proxyPath$, setPrototypeOf, valuesIncludingInherited} from "src/platform/core/helpers";
import {Tree, type Row} from "src/platform/metadata/impl-tree";
import {Children, cloneElement, Component, ComponentClass, ComponentType, createContext, createElement, createRef, FC, isValidElement, type JSX, type ReactElement, type ReactNode, useLayoutEffect, useState} from "react";
import {allowsAction$, capabilitiesFor$, permittedCommands$, TypeCapability, type LiveCapabilities$} from "src/platform/runtime/live-capabilities"
import {gAllOpenForms, invalidateUI} from "src/platform/runtime/globals";
import {Sys_ui_form, sys_ui_form, type Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import {ui_enum_dialog_return_code, ui_enum_enter_key_behavior_type, ui_enum_form_view_mode, ui_enum_form_window_open_lock_mode, ui_enum_question_dialog_mode} from "src/platform/ui/model/ui-enums";
import {skipOnDataEntry$, sys_ui_addon, sys_ui_f_button, sys_ui_f_field, sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_f_group_page, type sys_ui_f_group_pages, sys_ui_f_item, sys_ui_f_tree, sys_ui_form_command} from "src/platform/ui/model/ui-items";
import {objectCommandGroups$} from "src/platform/runtime/configuration-commands"
import {choiceSourceType$, characteristicOwnerChoice$, choicePathNames$, choiceParametersToWire$, choiceRuntimeSourcePath$, choiceValueIsFilled$, clearLinkedChoices$, effectiveChoicePolicy$, resolveChoiceParameters$, type ChoicePolicy$} from "src/platform/runtime/choice-parameters";
import {DEV_JSX_MODULE_LOCATION_$, PROXY_PATH, STORE_PATH} from "src/platform/core/constants";
import {CreateRuntimeFormItems, DevJsxModuleLocation, type MaterializedRuntimeFormItem, RuntimeFormItem, RuntimeUiClassProps, type Sys_ui_command_event, type UiFormItemComponent} from "src/platform/ui/contracts/types-ui";
import {PureComponent} from "react";
import {console_log} from "src/platform/auth/pre-helpers";
import {FormUi} from "src/platform/ui/form/FormUi";
import {FormRender} from "src/platform/ui/form/FormJSX";
import {getItemChildren$} from "src/platform/ui/form/getItemChildren";
import {RuntimeRenderError} from "src/platform/ui/form/RuntimeRenderError";
import {md_dynamic_view} from "src/platform/query/dynamic-view";
import {doQueryBox$} from "src/platform/ui/form/system-forms";
import type {UiFormCloseOperation$, UiQueryInteraction$} from "src/platform/ui/contracts/ui-query-interaction";
import {encodeFormRow$, type FormRowController$} from "src/platform/ui/form/form-row-runtime";
import {awaitUiInteraction$} from "src/platform/ui/common/scalar-input-interaction";
import type {
    Sys_ui_checked_attributes,
    Sys_ui_fill_check_field_target,
    Sys_ui_fill_check_path,
    Sys_ui_fill_check_table_cell,
    Sys_ui_fill_check_table_target,
    Sys_ui_operation_error,
    Sys_ui_operation_message,
    Sys_ui_operation_message_level,
    Sys_ui_operation_result,
} from "src/platform/ui/contracts/types-ui-events";

import {getFormDataByPath, getFormBinding$, getAttributeByPath, formPathOwner$, pathRoot$, getDataByPath} from "src/platform/ui/form/form-data-path";
export {getFormDataByPath, getAttributeByPath, getDataByPath} from "src/platform/ui/form/form-data-path";

export function propStylePart(p: any) {
    return (isString(p) && p.startsWith("s$"))
        ? p.substr(2)
        : "";
}

export function setDataByPath(source: any, path: any, value: any) {
    const target$ = formPathOwner$(source, path)
    if (source?.form_class_$ && (target$ === source.items$ || target$ === source && path.at(-1) in {items$: 1, control_items_$: 1}))
        throw new Error("Cannot assign to the form control registry. Bind to a declared data field or a control property.")
    const key$ = path.at(-1)
    target$[key$] = value
    invalidateUI();
}

export function getProxyData(source: any, pprops: any, rowSource?: any): any {
    const result = {} as any
    const attributes = {} as any
    const paths = new Map();
    for (const prop in pprops) {
        const path = pprops?.[prop]?.[PROXY_PATH];
        if (path) {
            if (paths.has(path)) {
                const {value$, attribute$} = paths.get(path)
                result[prop] = value$
                attributes[prop] = attribute$
            } else {
                const value$ = result[prop] = getFormDataByPath(source, path, rowSource, "binding");
                paths.set(path, {value$, valueString$: "" + value$, attribute$: attributes[prop] = getAttributeByPath(source, path, rowSource)});
            }

        } else {
            result[prop] = pprops[prop];
        }

    }

    return [result, attributes, paths];
}

export const getProxy: <T>(t?: T) => T = (v) => getProxyPrototype(PROXY_PATH) as any

type RuntimeFormMetadata = Md_form | Md_object
type FormRouteTabs$ = {
    index$: number
    select_$(index$: number): void
    changed_$?: () => void
}

export type FormWindowRect = { left$: number, top$: number, width$: number, height$: number }
export type RuntimeFormCloseOptions = {
    exit$?: boolean
    skip_before_close$?: boolean
}
export type RuntimeFormCloseRequestOptions = Omit<RuntimeFormCloseOptions, "skip_before_close$"> & {
    /** Explicit Cancel: discard the working copy without committing an active input or offering Save. */
    discard_changes$?: boolean
    /** Explicit form close can offer to discard an unselected reference, even on a clean model. */
    confirm_choice_draft$?: boolean
    /** Cancels this request and removes its confirmation without answering it. */
    signal$?: AbortSignal
}

export type RuntimeFormReinitializeOptions = {
    /** Default true. False explicitly discards this form's owned drafts without saving. */
    ask_save$?: boolean
}

type RuntimeFormRoot$ = ComponentClass<Partial<InstanceType<Sys_ui_form>> & {children?: ReactNode}> &
    Omit<InstanceType<Sys_ui_form>, "on_before_close$" | "on_close$" | "on_fill_check_processing$"> & {
    readonly path$: Partial<InstanceType<Sys_ui_form>>
    readonly version$: number
    readonly update_$: () => void
    on_before_close$?: (event$: {
        readonly item$: RuntimeFormRoot$
        cancel$: boolean
        readonly exit$: boolean
        warning_text$: string
        standard_processing$: boolean
    }) => void
    on_close$?: (event$: {readonly item$: RuntimeFormRoot$, readonly exit$: boolean}) => void
    on_fill_check_processing$?: (event$: {
        readonly item$: RuntimeFormRoot$
        cancel$: boolean
        readonly checked_attributes$: Sys_ui_checked_attributes
        readonly report_error_$: (path$: Sys_ui_fill_check_path | Sys_ui_fill_check_table_cell, text$: string) => void
        readonly report_table_error_$: <R extends object = any>(
            table$: Sys_ui_fill_check_table_target,
            row$: Row<R>,
            field$: Sys_ui_fill_check_field_target,
            text$: string,
        ) => void
    }) => void | Promise<void>
}

export type RuntimeFormFillCheckTableCell$ = {
    readonly table$: sys_ui_f_tree<any> & RuntimeItem<any>
    readonly row$: Row<any>
    readonly column$?: sys_ui_f_field & RuntimeItem<any>
    readonly field_name$: string
    readonly field_path$: readonly string[]
    readonly parents$?: Sys_ui_fill_check_table_cell["parents$"]
    readonly column_title$: string
    readonly table_title$: string
}

export type RuntimeFormFillCheckMessage = {
    readonly text$: string
    readonly path$?: readonly string[]
    readonly item$?: sys_ui_f_field_input & RuntimeItem<any>
    readonly table_cell_$?: RuntimeFormFillCheckTableCell$
    readonly table_item_$?: sys_ui_f_tree<any> & RuntimeItem<any>
    readonly table_collection_$?: Pick<RuntimeFormFillCheckTableCell$, "table$" | "parents$"> & {tree$: Tree<any>}
    readonly source$: "handler" | "system" | "server"
    readonly level$: Sys_ui_operation_message_level
    mark_active$: boolean
}

function fillCheckTableTree$(table$: sys_ui_f_tree<any> & RuntimeItem<any>): Tree<any> | undefined {
    const valueType$ = table$.attributes$?.data_path$?.value_type$
    if ((table$ as {window_controller_$?: unknown}).window_controller_$ ||
        valueType$ === md_dynamic_view || valueType$?.prototype instanceof md_dynamic_view) return
    const data$ = (table$ as {source_$?: unknown}).source_$ ?? table$.data_path$
    return data$ instanceof Tree ? data$ : undefined
}

function fillCheckTableTitle$(table$: sys_ui_f_tree<any> & RuntimeItem<any>) {
    return table$.title$ || table$.attributes$?.data_path$?.description$ || identifierCaption$(table$.attributes$?.data_path$?.name$ || table$.name$)
}

function fillCheckTableColumns$(table$: sys_ui_f_tree<any> & RuntimeItem<any>) {
    const result$: {readonly column$: sys_ui_f_field & RuntimeItem<any>; readonly field_name$: string; readonly field_path$: string[]; readonly title$: string; readonly row_attr$?: attr_field}[] = []
    const rowType$ = table$.attributes$?.data_path$?.value_type$ ?? (fillCheckTableTree$(table$)?.firstRow as (Row<any> & md_object) | undefined)?.metadata_$
    const visit$ = (parent$: {readonly child_items_$?: readonly sys_ui_f_item[]}) => {
        for (const child$ of parent$.child_items_$ ?? []) {
            const metadata$ = child$.metadata_$
            if (isSubtype$(metadata$, sys_ui_f_group_command_bar) || isSubtype$(metadata$, sys_ui_addon)) continue
            if (isSubtype$(metadata$, sys_ui_f_field)) {
                const column$ = child$ as sys_ui_f_field & RuntimeItem<any>
                const path$ = proxyPath$(column$.data_path$)
                if (path$ && path$.length >= 2 && path$[0] in {row$: 1}) {
                    const parts$ = path$.slice(1)
                    let owner$ = rowType$
                    for (const part$ of parts$.slice(0, -1)) owner$ = owner$?.fields_$?.[part$]?.value_type$
                    const rowAttr$ = owner$?.fields_$?.[parts$.at(-1)!]
                    result$.push({column$, field_name$: parts$.join("."), field_path$: parts$,
                        title$: column$.title$ || rowAttr$?.description$ || identifierCaption$(parts$.at(-1)!), row_attr$: rowAttr$})
                }
                continue
            }
            visit$(child$)
        }
    }
    visit$(table$)
    return result$
}

function currentRowItem$(form$: RuntimeForm<any>, path$: readonly string[]) {
    if (path$.length < 4 || !(path$[2] in {current_data$: 1}) || !(path$[0] in {control_items_$: 1, items$: 1})) return
    // A legacy items$ path may name a model field called current_data$. Resolve it with the leaf intact.
    if (path$[0] in {items$: 1} && pathRoot$(form$, path$, "binding") !== form$) return
    const item$ = form$.items$[path$[1]] as sys_ui_f_item | undefined
    return item$ && isSubtype$(item$.metadata_$, sys_ui_f_tree) ? item$ as sys_ui_f_tree<any> : undefined
}

// Read each binding relative to the addressed row, independent of the current selection.
function addressedTree$(
    cell$: Pick<RuntimeFormFillCheckTableCell$, "table$" | "parents$">,
    visitParent$?: (tree$: Tree<any>, row$: Row<any>, table$: RuntimeFormFillCheckTableCell$["table$"]) => void,
) {
    const parents$ = cell$.parents$
    if (!parents$?.length) return fillCheckTableTree$(cell$.table$)
    let tree$ = fillCheckTableTree$(parents$[0].table$ as RuntimeFormFillCheckTableCell$["table$"])
    for (const [i$, {table$, row$}] of parents$.entries()) {
        const child$ = (parents$[i$ + 1]?.table$ ?? cell$.table$) as RuntimeFormFillCheckTableCell$["table$"] & {
            bound_path_$?(key$: string): readonly string[] | undefined
            window_controller_$?: unknown
        }
        const path$ = child$.bound_path_$?.(Object.keys({data_path$: 1})[0])
        if (!tree$ || !row$ || tree$.getById(row$) !== row$ || child$.window_controller_$ ||
            !path$ || child$.form$ !== cell$.table$.form$ || currentRowItem$(child$.form$, path$) !== table$) return
        const detail$ = getDataByPath(row$, path$.slice(3))
        if (!(detail$ instanceof Tree)) return
        visitParent$?.(tree$, row$, table$ as RuntimeFormFillCheckTableCell$["table$"])
        tree$ = detail$
    }
    return tree$
}

function resolveFillCheckTableCell$(
    tableInput$: Sys_ui_fill_check_table_target,
    row$: Row<any>,
    field$: Sys_ui_fill_check_field_target,
    parents$?: Sys_ui_fill_check_table_cell["parents$"],
): RuntimeFormFillCheckTableCell$ {
    const table$ = tableInput$ as sys_ui_f_tree<any> & RuntimeItem<any>
    const tree$ = addressedTree$({table$, parents$})
    if (!tree$) throw new Error("Fill-check table address requires a local editable table in this form and valid parent bindings")
    if (!row$ || tree$.getById(row$) !== row$) throw new Error("Fill-check row does not belong to the target table")
    const columns$ = fillCheckTableColumns$(table$)
    const proxy$ = proxyPath$(field$)
    const path$ = proxy$ && (proxy$[0] in {row$: 1} ? proxy$.slice(1) : proxy$.length === 1 ? proxy$ : undefined)
    const descriptor$ = field$ instanceof attr_field ? field$ : undefined
    const matches$ = columns$.filter(c$ => path$ ? c$.field_name$ === path$.join(".")
        : descriptor$ ? c$.row_attr$ === descriptor$ : c$.column$ === field$)
    if (matches$.length > 1) throw new Error("Ambiguous fill-check field. Address the exact table column.")
    const match$ = matches$[0]
    const parts$ = match$?.field_path$ ?? path$ ?? (descriptor$ && [descriptor$.name$])
    if (!parts$?.length) throw new Error("Fill-check table field address must be a table column item, metadata field descriptor, or typed row path")
    const attribute$ = getAttributeByPath(row$, parts$)
    if (!match$ && (!attribute$ || descriptor$ && descriptor$ !== attribute$))
        throw new Error("Fill-check table field path must address a field of the table row")
    return {table$, row$, parents$, column$: match$?.column$, field_path$: parts$, field_name$: parts$.join("."),
        column_title$: match$?.title$ ?? (attribute$?.description$ || identifierCaption$(parts$.at(-1)!)),
        table_title$: fillCheckTableTitle$(table$)}
}

function currentCell$(cell$: RuntimeFormFillCheckTableCell$) {
    return !cell$.parents$?.some(p$ => (p$.table$ as sys_ui_f_tree).current_row$ !== p$.row$) &&
        fillCheckTableTree$(cell$.table$)?.getById(cell$.row$) === cell$.row$ &&
        addressedTree$(cell$)?.getById(cell$.row$) === cell$.row$
}

function isFillCheckTableReady$(table$: sys_ui_f_tree<any> & RuntimeItem<any>) {
    const el$ = table$.elementRef$?.current
    return !!table$.focus_fill_check_cell_$ && !!el$?.isConnected && !!el$.getClientRects().length && uiElementExposed$(el$)
}

function focusAddressedCell$(form$: RuntimeForm<any>, cell$: RuntimeFormFillCheckTableCell$) {
    const state$ = form$.fill_check_state_$
    const selected$ = state$.messages$[state$.selected_index$]
    const current$ = () => !form$.lifetime_signal_$.aborted && state$.pane_visible$ &&
        state$.messages$[state$.selected_index$] === selected$ && currentCell$(cell$)
    return current$() && cell$.table$.focus_fill_check_cell_$?.(cell$.row$, cell$.column$, cell$.field_name$, current$)
}

function scheduleFillCheckTableFocus$(form$: RuntimeForm<any>, cell$: RuntimeFormFillCheckTableCell$, retries$ = 2) {
    const state$ = form$.fill_check_state_$
    if (typeof requestAnimationFrame !== "function") {
        state$.pending_table_focus_$ = undefined
        return
    }
    requestAnimationFrame(() => {
        if (state$.pending_table_focus_$ !== cell$) return
        if (!form$.lifetime_signal_$.aborted && gAllOpenForms.has(form$) && currentCell$(cell$)) {
            // The item getter changes synchronously. The mounted view can still own
            // the previous tree until its layout effect registers the new binding.
            if (isFillCheckTableReady$(cell$.table$) && focusAddressedCell$(form$, cell$)) {
                state$.pending_table_focus_$ = undefined
                return
            }
            if (retries$ > 0) return scheduleFillCheckTableFocus$(form$, cell$, retries$ - 1)
        }
        state$.pending_table_focus_$ = undefined
    })
}

class RuntimeCheckedAttributes implements Sys_ui_checked_attributes {
    private readonly entries_$ = new Map<string, {readonly input$: Sys_ui_fill_check_path, readonly parts$: readonly string[]}>()

    constructor(private readonly normalize_$: (input$: Sys_ui_fill_check_path) => readonly string[]) {}

    get size() { return this.entries_$.size }

    add(path$: Sys_ui_fill_check_path) {
        const parts$ = this.normalize_$(path$)
        this.entries_$.set(parts$.join("\u001f"), {input$: path$, parts$})
        return this
    }

    clear() { this.entries_$.clear() }

    delete(path$: Sys_ui_fill_check_path) {
        return this.entries_$.delete(this.normalize_$(path$).join("\u001f"))
    }

    has(path$: Sys_ui_fill_check_path) {
        return this.entries_$.has(this.normalize_$(path$).join("\u001f"))
    }

    *[Symbol.iterator]() {
        for (const entry$ of this.entries_$.values()) yield entry$.input$
    }

    readonly paths_$ = () => [...this.entries_$.values()].map(entry$ => entry$.parts$)
}

export type RuntimeFormLayoutStates = {
    manager$?: RuntimeForm<any>
    active_item$?: RuntimeItem<any>
    last_active_item$?: RuntimeItem<any>
    view_mode$?: ui_enum_form_view_mode
    readonly visible$: boolean
    readonly blocked$: boolean
    modified$: boolean
    active$: boolean
    workspace_active$: boolean
    title_as_tab$: boolean
    z_index$: number
    child_forms_version$: number
    close_request$?: Promise<boolean>
    reinitialize_$?: (parameters$: object, options$: RuntimeFormReinitializeOptions) => Promise<RuntimeForm<any> | undefined>
    element$?: HTMLElement
    floating_area$?: HTMLElement
    maximized$: boolean
    rect$?: FormWindowRect
}

let nextRuntimeFormId = 1

export interface RuntimeForm<T extends RuntimeFormMetadata> extends md_object {
}
export type RuntimeFormParameters<T extends RuntimeFormMetadata> = T extends Md_form
    ? InstanceType<T>["parameters$"]
    : T extends { jsx_$: (props: infer Props) => unknown } ? Props : {}

function collectClosingForms$(root$: RuntimeForm<any>) {
    const closing = new Set<RuntimeForm<any>>()
    const collect = (owner: RuntimeForm<any>) => {
        closing.add(owner)
        for (const candidate of gAllOpenForms as Set<RuntimeForm<any>>) {
            if (!closing.has(candidate) && (
                candidate.parent_form_$ === owner || candidate.owner_form_$ === owner ||
                candidate.parameters$?.close_on_owner_close$ === owner || candidate.layout_states_$.manager$ === owner
            )) collect(candidate)
        }
    }
    collect(root$)
    return closing
}

export class RuntimeForm<T extends RuntimeFormMetadata> {
    declare capabilities$?: LiveCapabilities$
    private readonly object_access_$: {epoch$?: string, pending$?: Promise<void>, scopeAllowed$?: boolean} = {}
    readonly refresh_object_capabilities_$ = () => {
        const main$ = (this.parameters$ as Sys_ui_form_parameters).main$
        const store$ = capabilitiesFor$(this)
        if (!(main$ instanceof md_persistent) || !store$?.epoch$() || !savedObject$(main$) ||
            !store$.allows$({type$: main$.metadata_$.code$})) return
        if (!store$.checksObjects$(main$.metadata_$.code$) && !main$.object_capabilities_$) return
        const epoch$ = store$.epoch$()
        const state$ = this.object_access_$
        if (state$.pending$) return state$.pending$
        state$.epoch$ ??= main$.object_capabilities_$?.epoch ?? epoch$
        if ((main$.object_capabilities_$?.epoch ?? state$.epoch$) === epoch$) {state$.epoch$ = epoch$; return}
        // A previously unrestricted object can become read-only while its draft is open.
        const previous$ = main$.object_capabilities_$ ??= {mask: 0, epoch: state$.epoch$}
        const pending$ = readPersistentObject$(main$).then(fresh$ => {
            if (this.lifetime_signal_$.aborted || epoch$ !== store$.epoch$() || previous$ !== main$.object_capabilities_$) return
            main$.object_capabilities_$ = fresh$.object_capabilities_$
            state$.epoch$ = epoch$
            this.invalidate_form_items_$()
        }).catch(() => { /* Keep stale restrictions until the next successful read. */ })
            .finally(() => {state$.pending$ = undefined})
        state$.pending$ = pending$
        return pending$
    }
    readonly form_instance_id_$ = crypto.randomUUID()
    private edit_lock_timer_$?: ReturnType<typeof setInterval>
    private edit_lock_dispose_$?: () => void
    private edit_lock_release_$?: () => Promise<void>
    private edit_lock_request_$?: Promise<boolean>

    readonly lock_data_for_edit_$ = (): Promise<boolean> => {
        if (this.edit_lock_request_$) return this.edit_lock_request_$
        const main$ = (this.parameters$ as Sys_ui_form_parameters).main$
        if (!(main$ instanceof md_persistent) || !savedObject$(main$) || this.lifetime_signal_$.aborted)
            return Promise.resolve(false)
        const report$ = (err$: unknown) => {
            if (!this.lifetime_signal_$.aborted)
                this.show_operation_messages_$([{level$: "error", text$: err$ instanceof Error ? err$.message : String(err$)}])
        }
        const type$ = main$.metadata_$
        this.edit_lock_request_$ = lockDataForEdit_$(type$,main$.ref$.ref_guid_$,this.form_instance_id_$,main$.version$)
            .then(async () => {
                if (this.lifetime_signal_$.aborted) { await unlockDataForEdit_$(type$,this.form_instance_id_$); return false }
                if (this.edit_lock_timer_$ === undefined) {
                    const timer$ = setInterval(() => {
                        void renewEditLocks_$(type$,this.form_instance_id_$).catch((err$: unknown) => {
                            if (this.edit_lock_timer_$ !== timer$) return
                            if (err$ instanceof Error && Object.hasOwn(err$, Object.keys({operation_messages_$: 1})[0])) {
                                clearInterval(timer$)
                                this.edit_lock_timer_$ = undefined
                            }
                            report$(err$)
                        })
                    }, 300_000)
                    this.edit_lock_timer_$ = timer$
                    this.edit_lock_release_$ = () => unlockDataForEdit_$(type$,this.form_instance_id_$)
                    this.edit_lock_dispose_$ ??= this.on_dispose_$(() => { void this.unlock_data_for_edit_$().catch(() => undefined) })
                }
                return true
            }).catch(err$ => { report$(err$); return false }).finally(() => { this.edit_lock_request_$ = undefined })
        return this.edit_lock_request_$
    }

    readonly unlock_data_for_edit_$ = async () => {
        if (this.edit_lock_request_$) await this.edit_lock_request_$
        if (this.edit_lock_timer_$ !== undefined) clearInterval(this.edit_lock_timer_$)
        this.edit_lock_timer_$ = undefined
        this.edit_lock_dispose_$?.()
        this.edit_lock_dispose_$ = undefined
        const release$ = this.edit_lock_release_$
        this.edit_lock_release_$ = undefined
        await release$?.()
    }
    readonly write_capability_$ = () => {
        const parameters$ = this.parameters$ as Sys_ui_form_parameters
        if (parameters$.write_capability_$) return parameters$.write_capability_$
        const main$ = parameters$.main$
        if (main$ instanceof md_persistent && !this.embedded_object_$) return {
            type$: main$.metadata_$.code$, mask$: savedObject$(main$) ? TypeCapability.edit : TypeCapability.create, object$: main$,
        }
    }
    readonly capability_read_only_$ = () => {
        const required$ = this.write_capability_$()
        return !!required$ && !allowsAction$(this,required$, true)
    }
    readonly group_layout_context_$ = createContext<import("src/platform/ui/group/group-usual/group-layout").GroupLayoutContext$>({axis$: "vertical"})
    declare parameters$: RuntimeFormParameters<T>
    private readonly lifetime_$ = {
        modified_revision$: 0,
        controller$: new AbortController(),
        disposers$: new Set<() => void>(),
        initialization$: new Set<Promise<unknown>>(),
        error$: undefined as unknown,
        initialization_failed$: false,
        reinitialize_request$: undefined as Promise<RuntimeForm<T> & InstanceType<T> | undefined> | undefined,
        close_operation$: undefined as UiFormCloseOperation$ | undefined,
    }
    private readonly pending_input_departures_$ = new Map<RuntimeItem<any>, AbortController>()
    readonly lifetime_signal_$ = this.lifetime_$.controller$.signal
    readonly get_close_operation_$ = () => this.lifetime_$.close_operation$
    readonly on_dispose_$ = (dispose$: () => void) => {
        if (this.lifetime_signal_$.aborted) { dispose$(); return () => undefined }
        this.lifetime_$.disposers$.add(dispose$)
        return () => { this.lifetime_$.disposers$.delete(dispose$) }
    }
    /** Register asynchronous initializer work; reset waits for it after mounting. */
    readonly wait_for_initialization_$ = <Result$,>(request$: Promise<Result$>) => {
        this.lifetime_$.initialization$.add(request$)
        void request$.then(() => this.lifetime_$.initialization$.delete(request$), error$ => {
            this.lifetime_$.error$ = error$
            this.lifetime_$.initialization_failed$ = true
            this.lifetime_$.initialization$.delete(request$)
        })
        return request$
    }
    readonly when_initialized_$ = async () => {
        while (this.lifetime_$.initialization$.size) {
            if (this.lifetime_signal_$.aborted) return false
            await Promise.race([
                Promise.all(this.lifetime_$.initialization$),
                new Promise<void>(resolve$ => {
                    const aborted$ = () => resolve$()
                    this.lifetime_signal_$.addEventListener("abort", aborted$, {once: true})
                    void Promise.allSettled(this.lifetime_$.initialization$).then(() =>
                        this.lifetime_signal_$.removeEventListener("abort", aborted$))
                }),
            ])
        }
        if (this.lifetime_signal_$.aborted) return false
        if (this.lifetime_$.initialization_failed$) throw this.lifetime_$.error$
        return true
    }
    readonly reinitialize_$ = (parameters$: RuntimeFormParameters<T>, options$: RuntimeFormReinitializeOptions = {}) => {
        if (this.lifetime_signal_$.aborted || !gAllOpenForms.has(this)) return Promise.resolve(undefined)
        if (this.lifetime_$.reinitialize_request$) return this.lifetime_$.reinitialize_request$
        const replace$ = this.layout_states_$.reinitialize_$
        if (!replace$) return Promise.reject(new Error("Form reinitialization requires a managed form."))
        const request$ = replace$({...parameters$}, {...options$}).then(form$ => form$ as RuntimeForm<T> & InstanceType<T> | undefined)
            .finally(() => {
                if (this.lifetime_$.reinitialize_request$ === request$) this.lifetime_$.reinitialize_request$ = undefined
            })
        this.lifetime_$.reinitialize_request$ = request$
        return request$
    }
    /** Opt in to sharing a parameterized result instead of the transient cursor of its main grid. */
    readonly result_route_$: {values$?: Readonly<Record<string, string | null>>} = {}
    readonly set_result_query_$ = (values$: Readonly<Record<string, string | null>>) => {
        for (const key$ of ["token", "by_user", "open", "new", "tab", "row"]) {
            if (Object.hasOwn(values$, key$)) throw new Error("Reserved workspace query parameter: " + key$)
        }
        this.result_route_$.values$ = values$
        this.publish_row_url_$()
    }
    declare route_tabs_$?: FormRouteTabs$
    /** Bind one page group to the workspace route. Its child order defines the public index. */
    readonly bind_route_tabs_$ = (group$: Pick<MaterializedRuntimeFormItem<typeof sys_ui_f_group_pages>, "child_items_$" | "current_page$" | "path$">) => {
        if (this.route_tabs_$) throw new Error("A form can bind only one group of tabs to its route.")
        const pages$ = (): sys_ui_f_group_page[] => group$.child_items_$.filter((child$): child$ is UiFormItemComponent<sys_ui_f_group_page> =>
            isSubtype$(child$.metadata_$, sys_ui_f_group_page))
        const binding$: FormRouteTabs$ = {
            index$: (this.parameters$ as Sys_ui_form_parameters).tab_index_$ ?? 0,
            select_$: index$ => {
                binding$.index$ = index$
                const children$ = pages$()
                if (!children$.length) return // The root collects JSX children on its first render.
                const available$ = (page$: sys_ui_f_group_page | undefined) => page$ && page$.visible$ !== false && page$.enabled$ !== false
                const page$ = available$(children$[index$]) ? children$[index$] : children$.find(available$)
                binding$.index$ = page$ ? children$.indexOf(page$) : 0
                if (page$ && group$.current_page$ !== page$) group$.current_page$ = page$
            },
        }
        this.route_tabs_$ = binding$
        this.use$(group$.path$.current_page$)(() => {
            const index$ = pages$().indexOf(group$.current_page$)
            if (index$ < 0 || index$ === binding$.index$) return
            binding$.index$ = index$
            binding$.changed_$?.()
        })
    }
    readonly row_state_$: {
        controller$?: FormRowController$
        changed$?: () => void
        request$?: {parameters$: Sys_ui_form_parameters, saved$?: boolean}
        applying$?: object
        items_ready$?: boolean
        object_form$?: RuntimeForm<any>
        new_object$?: boolean
        push_open_route$?: (route$: string) => void
        navigating_object$?: boolean
        open_ignored$?: boolean
    } = {}
    readonly row_url_$ = (): string | undefined => {
        const key$ = this.row_state_$.controller$?.read$()
        return key$ === undefined ? undefined : encodeFormRow$(key$)
    }
    readonly row_pending_$ = () => !!this.row_state_$.request$
    readonly publish_row_url_$ = () => {
        if (!this.row_pending_$() && gAllOpenForms.has(this)) this.row_state_$.changed$?.()
    }
    private readonly route_parameter_listeners_$ = new Set<(parameters$: Sys_ui_form_parameters) => void>()
    readonly on_route_parameters_$ = (listener$: (parameters$: Sys_ui_form_parameters) => void) => {
        this.route_parameter_listeners_$.add(listener$)
        return () => { this.route_parameter_listeners_$.delete(listener$) }
    }
    readonly apply_route_parameters_$ = (parameters$: Sys_ui_form_parameters) => {
        for (const listener$ of this.route_parameter_listeners_$) listener$(parameters$)
    }
    readonly request_row_$ = (parameters$: Sys_ui_form_parameters, saved$ = false) => {
        if (parameters$.row$ === undefined && parameters$.row_url_$ === undefined && !parameters$.new_row_$) return
        if (this.row_state_$.items_ready$ && !this.has_row_target_$()) return
        this.row_state_$.request$ = {parameters$, saved$}
        this.row_state_$.open_ignored$ = false
        this.apply_requested_row_$()
    }
    private readonly has_row_target_$ = () =>
        (this.main_field_$ as (sys_ui_f_item & {data_path$?: unknown}) | undefined)?.data_path$ instanceof md_dynamic_view
    readonly resume_row_$ = () => {
        if (this.row_pending_$()) return
        const row$ = this.row_state_$.controller$?.resume$()
        if (row$ !== undefined) this.request_row_$({row$})
    }
    readonly register_row_controller_$ = (controller$: FormRowController$) => {
        if (this.main_field_$ !== controller$.item$) return
        this.row_state_$.controller$ = controller$
        this.apply_requested_row_$()
    }
    private readonly apply_requested_row_$ = () => {
        const request$ = this.row_state_$.request$, controller$ = this.row_state_$.controller$
        if (!request$ || !controller$ || this.row_state_$.applying$ === request$) return
        this.row_state_$.applying$ = request$
        if (request$.parameters$.new_row_$) {
            delete this.row_state_$.request$
            if (!this.row_state_$.object_form$) {
                if (!controller$.new$) throw new Error("This list does not support creating objects.")
                controller$.new$()
            }
            this.publish_row_url_$()
            return
        }
        const current$ = () => this.row_state_$.request$ === request$ && this.row_state_$.controller$ === controller$ && gAllOpenForms.has(this)
        void controller$.apply$(request$.parameters$.row$, request$.parameters$.row_url_$, current$).then(async found$ => {
            if (!current$()) return
            if (found$ && request$.parameters$.open_row_$ && !this.row_state_$.object_form$)
                await controller$.open$?.(current$)
            if (!current$()) return
            this.row_state_$.open_ignored$ = request$.parameters$.open_row_$ === true && !this.row_state_$.object_form$
            delete this.row_state_$.request$
            this.publish_row_url_$()
            if (!found$ && !request$.parameters$.open_row_$) return doQueryBox$(
                request$.saved$
                    ? "The object was saved, but its row is not available in the current list. It may be filtered out or unavailable to your account. The list is showing available rows."
                    : "The requested row is not available in the current list. It may be filtered out, deleted, or unavailable to your account. The list is showing available rows.",
                ui_enum_question_dialog_mode.ok$, 0, undefined, request$.saved$ ? "Saved row unavailable" : "Row unavailable", undefined,
                {owner$: this, window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$, view_mode$: ui_enum_form_view_mode.floating$})
        }).catch(error$ => {
            if (!current$()) return
            this.row_state_$.open_ignored$ = request$.parameters$.open_row_$ === true
            delete this.row_state_$.request$
            this.publish_row_url_$()
            if (request$.parameters$.open_row_$) return
            const message$ = error$ instanceof Error ? error$.message : String(error$)
            void doQueryBox$(request$.saved$
                    ? `The object was saved, but its row could not be checked in the current list. Use Refresh to retry.\n\n${message$}`
                    : message$,
                ui_enum_question_dialog_mode.ok$, 0, undefined, request$.saved$ ? "Saved row update warning" : "Cannot select row", undefined,
                {owner$: this, window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$, view_mode$: ui_enum_form_view_mode.floating$})
        })
    }
    readonly form_class_$: T
    readonly parent_form_$: RuntimeForm<any> | undefined
    readonly owner_form_$: RuntimeForm<any> | undefined
    /** UI SDK resources belong to the form lifetime, outside materialized/domain storage. */
    readonly map_resources_$: {google_maps_$?: GoogleMapsSession$} = {}
    readonly ui_intent_state_$: UiIntentState$ = {}
    readonly owner_item_$: sys_ui_f_item | undefined
    readonly open_id_$ = nextRuntimeFormId++
    readonly layout_states_$: RuntimeFormLayoutStates
    readonly jsx_$: ReactNode
    private readonly opening_enter_key_behavior_$?: ui_enum_enter_key_behavior_type
    readonly render_state_$ = {failed$: false, error$: undefined as unknown, listeners$: new Set<() => void>()}
    readonly report_render_error_$ = (error$: unknown) => {
        if (this.render_state_$.failed$) return
        this.render_state_$.error$ = error$
        this.render_state_$.failed$ = true
        console.log("Runtime form reactive render failed", this.form_class_$, this.open_id_$, error$)
        this.render_state_$.listeners$.forEach(listener$ => listener$())
    }
    private resolveClose_$!: (result: unknown) => void
    readonly close_promise_$ = new Promise<unknown>(resolve => this.resolveClose_$ = resolve)
    readonly this = this
    private readonly modified_listeners_$ = new Set<() => void>()
    readonly choice_context_$: {readonly root$: md_object | undefined, readonly valid$: boolean}
    readonly fill_check_state_$: {
        readonly messages$: RuntimeFormFillCheckMessage[]
        selected_index$: number
        pane_visible$: boolean
        balloon_visible$: boolean
        check_request$?: Promise<boolean>
        accept_request$?: Promise<boolean>
        accept_status$?: ObjectStatusAction$
        pending_table_focus_$?: RuntimeFormFillCheckTableCell$
    } = {
        messages$: [],
        selected_index$: -1,
        pane_visible$: false,
        balloon_visible$: false,
    }

    get embedded_object_$() {
        const parameters$ = this.parameters$ as Sys_ui_form_parameters
        return !!parameters$.main$ && (parameters$.embedded_object_$ === true ||
            !(parameters$.main$ instanceof md_persistent || parameters$.main$ instanceof md_info_register || parameters$.main$ instanceof md_independent_info_register))
    }

    private readonly persistent_commands_$ = (main$: md_persistent, parameters$: Sys_ui_form_parameters) => {
        const saved$ = savedObject$(main$)
        const writable$ = !!parameters$.before_accept$ && (!parameters$.write_capability_$ || allowsAction$(this, parameters$.write_capability_$)) && !parameters$.read_only$ && this.Form$.read_only$ !== true
        const show$ = capabilitiesFor$(this)?.showUnavailable$(main$.metadata_$.code$)
        const posting$ = !!postingField$(main$.metadata_$)
        const mark$ = objectMarked$(main$)
        const protected$ = !!Reflect.get(main$, keyNames$.predefined_name$)
        const command$ = standardObjectCommand$
        const run$ = (action$: () => Promise<unknown>) => () => withObjectCommandErrors$(this, action$)
        const submit$ = (close$: boolean, action$?: ObjectStatusAction$) => this.submit_$(close$, main$, action$)
        return permittedCommands$(this, {
            ...(writable$ || show$ ? {
                accept_object$: command$(posting$ ? "Post and close" : "Save and close", posting$ && mark$ ? undefined :
                    () => submit$(true, posting$ ? "post" : undefined), "Ctrl+Enter"),
                save_object$: command$("Save", () => submit$(false), "Ctrl+S"),
                ...(posting$ ? {post_object$: command$("Post", mark$ ? undefined : () => submit$(false, "post")),
                    ...(saved$ && objectPosted$(main$) ? {cancel_posting$: command$("Cancel posting", () => submit$(false, "unpost"), undefined, true)} : {})} : {}),
            } : {}),
            ...(saved$ ? {find_references$: command$("Find references",() => findReferencesForm$(this, main$.ref$.ref_guid_$, String(main$)),undefined,true),
            reread_object$: command$("Reread", run$(async () => {
                if (await this.finish_input_validation_$() === false) return
                if (this.modified$ && !await confirmObjectAction$(this, "Data has been modified. Reread data?", "Reread")) return
                const revision$ = this.modified_revision_$
                const fresh$ = await readPersistentObject$(main$)
                if (this.lifetime_signal_$.aborted || revision$ !== this.modified_revision_$) return
                replacePersistentDraft$(main$, fresh$)
                this.modified$ = false
                this.invalidate_form_items_$()
                invalidateUI()
                await parameters$.object_characteristics_$?.discard_changes_$()
            }), "F5", true)} : {}),
            copy_object$: command$("Copy", run$(async () => {
                if (await this.finish_input_validation_$() === false) return
                const copy$ = await copyPersistentDraft$(main$)
                if (!this.lifetime_signal_$.aborted && allowsAction$(this,{type$: main$.metadata_$.code$, mask$: TypeCapability.create, object$: main$}))
                    void (this.form_class_$ as Md_form).open_$(persistentEditorParameters$(copy$, this))
            }), "F9", true),
            ...(saved$ && (writable$ || show$) && main$.metadata_$.fields_$.is_deleted$ instanceof attr_standard ? {
                toggle_deletion_mark$: command$(mark$ ? "Unmark for deletion" : "Mark for deletion", run$(async () => {
                    const title$ = mark$ ? "Unmark for deletion" : "Mark for deletion"
                    if (await confirmObjectAction$(this, title$ + ' “' + String(main$) + '”?', title$))
                        return submit$(false, mark$ ? "unmark" : "mark")
                }), undefined, true),
            } : {}),
            ...(saved$ && (writable$ || show$) && !protected$ ? {delete_object$: command$("Delete permanently", run$(async () => {
                if (!await confirmObjectAction$(this, 'Permanently delete “' + String(main$) + '”?', "Delete permanently")) return
                if (!allowsAction$(this,{type$: main$.metadata_$.code$, mask$: TypeCapability.delete, object$: main$})) return
                await main$.delete_$()
                this.close$(undefined, {skip_before_close$: true})
            }), undefined, true)} : {}),
        }, main$.metadata_$.code$, main$, saved$ ? TypeCapability.edit : TypeCapability.create, posting$, undefined, !!show$ && !writable$)
    }

    declare configuration_commands_$?: readonly import("src/platform/metadata/metadata").Md_command[]
    readonly choose_field_reference_$ = (type$: typeof md_persistent, field$: ReferenceFieldRequest$, create$: boolean) =>
        withObjectCommandErrors$(this, () => chooseFieldReference$(this, type$, field$, create$))
    readonly open_field_reference_$ = (ref$: Ref<md_persistent>, current$: () => boolean) =>
        withObjectCommandErrors$(this, () => openReferenceObject$(this, ref$, current$))

    readonly get_configuration_command_groups_$ = () => objectCommandGroups$(this)

    readonly get_form_extension_commands_$ = () => {
        const parameters$ = this.parameters$ as Sys_ui_form_parameters
        if (!parameters$.main$) return
        const required$ = parameters$.write_capability_$
        const denied$ = required$ && !allowsAction$(this,required$)
        const show$ = required$?.type$ !== undefined && capabilitiesFor$(this)?.showUnavailable$(required$.type$)
        if (denied$ && !show$) return
        if (!this.embedded_object_$ && parameters$.main$ instanceof md_persistent && standardObjectType$(parameters$.main$.metadata_$))
            return this.persistent_commands_$(parameters$.main$, parameters$)
        const canSave$ = !parameters$.read_only$ && !this.Form$?.read_only$
        if (show$ && !this.embedded_object_$ && (denied$ || !canSave$ || !parameters$.before_accept$)) {
            return permittedCommands$(this, {
                save_object$: standardObjectCommand$("Save", undefined, "Ctrl+S"),
                accept_object$: standardObjectCommand$("Save and close", undefined, "Ctrl+Enter"),
            }, required$.type$!, undefined, required$.mask$, false, undefined, true)
        }
        if (!canSave$ || !this.embedded_object_$ && (parameters$.main$ instanceof md_enum || !parameters$.before_accept$)) return
        return {
            accept_object$: sys_ui_form_command.adjust_value$({
                title$: this.embedded_object_$ ? "OK" : "Save and close",
                shortcut$: {ctrl$: true, key$: "Enter"},
                action$: () => this.accept_$(),
            }),
            ...(this.embedded_object_$ ? {
                cancel_object$: sys_ui_form_command.adjust_value$({
                    title$: "Cancel",
                    action$: () => this.request_close_$(undefined, {discard_changes$: true}),
                }),
            } : {}),
            ...(!this.embedded_object_$ && parameters$.before_accept$ ? {
                save_object$: sys_ui_form_command.adjust_value$({
                    title$: "Save",
                    shortcut$: {ctrl$: true, key$: "S"},
                    action$: () => this.save_$(),
                }),
            } : {}),
        }
    }

    constructor(md: T, props: RuntimeFormParameters<T>, manager$?: RuntimeForm<any>) {
        this.form_class_$ = md
        const formStorePath$ = Symbol()
        const formStorageTarget$ = this as unknown as Record<symbol, Record<string, unknown>>
        formStorageTarget$[formStorePath$] = {}

        this.parameters$ = props
        this.request_row_$(props as Sys_ui_form_parameters)
        const choiceProps$ = props as Sys_ui_form_parameters
        this.choice_context_$ = {
            get root$() { return choiceProps$.choice_context_$?.root$() ?? choiceProps$.main$ },
            get valid$() { return choiceProps$.choice_context_$?.valid$() ?? true },
        }
        const main$ = (props as RuntimeFormParameters<T> & { main$?: md_object }).main$
        const formParameters$ = props as RuntimeFormParameters<T> & {
            parent$?: RuntimeForm<any>
            owner$?: RuntimeForm<any>
        }
        this.parent_form_$ = formParameters$.parent$
        this.owner_form_$ = formParameters$.owner$
        const ownerItem$ = this.owner_form_$?.layout_states_$.active_item$
        this.owner_item_$ = (ownerItem$?.proxyItem$ ?? ownerItem$) as unknown as sys_ui_f_item | undefined
        const runtimeForm$ = this as RuntimeForm<any>
        this.layout_states_$ = {
            manager$,
            get visible$() {
                const ownVisible$ = this.view_mode$ !== ui_enum_form_view_mode.workspace$ || this.workspace_active$
                const owner$ = runtimeForm$.owner_form_$
                return ownVisible$ && (!owner$ || owner$.layout_states_$.visible$ && owner$.visible_child_$ === runtimeForm$)
            },
            get blocked$() {
                const child$ = runtimeForm$.visible_child_$
                const mode$ = child$?.parameters$?.window_opening_mode$
                return !!child$ && child$.layout_states_$.visible$ && (
                    mode$ === ui_enum_form_window_open_lock_mode.lock_owner$ ||
                    mode$ === ui_enum_form_window_open_lock_mode.lock_whole_interface$
                )
            },
            modified$: false,
            active$: false,
            workspace_active$: false,
            title_as_tab$: true,
            maximized$: false,
            z_index$: 0,
            child_forms_version$: 0,
        }
        const fields_$ = md.fields_$;
        const metadata$ = {fields_$: Object.fromEntries([
            ...entriesIncludingInherited(main$?.metadata_$?.fields_$ ?? {}),
            ...entriesIncludingInherited(fields_$),
        ])}
        ;(this as unknown as { metadata_$: typeof metadata$ }).metadata_$ = metadata$
        for (const fieldName$ in fields_$) {
            // if (hasOwn(this, fieldName$)) continue
            const field$ = fields_$[fieldName$ as keyof typeof fields_$]
            Object.defineProperty(this, fieldName$, field$.getDescriptor$(formStorePath$))
            if (field$.metadata_$ === attr_dynamic_view) {
                const source$ = field$.value_type$ as unknown
                const json$ = typeof source$ === "function" ? (source$ as () => unknown)() : source$
                formStorageTarget$[formStorePath$][fieldName$] = md_dynamic_view.adjust_value$(json$ as any, md.parent_$ ?? undefined)
            }
        }


        let descriptorSource$: object | null = new md
        while (descriptorSource$ && descriptorSource$ !== md_form.prototype) {
            for (const key$ of Reflect.ownKeys(descriptorSource$)) {
                if (key$ in {[STORE_PATH]: 1, constructor: 1, metadata_$: 1} || key$ in fields_$) continue
                const descriptor$ = Object.getOwnPropertyDescriptor(descriptorSource$, key$)
                if (descriptor$) Object.defineProperty(this, key$, descriptor$)
            }
            descriptorSource$ = Object.getPrototypeOf(descriptorSource$)
        }
        const mainFieldKey$ = Reflect.ownKeys({main_field_$: 1})[0]
        Object.defineProperty(this, mainFieldKey$, Object.getOwnPropertyDescriptor(RuntimeForm.prototype, mainFieldKey$)!)
        const visibleChildKey$ = Reflect.ownKeys({visible_child_$: 1})[0]
        Object.defineProperty(this, visibleChildKey$, Object.getOwnPropertyDescriptor(RuntimeForm.prototype, visibleChildKey$)!)
        const modifiedKey$ = Reflect.ownKeys({modified$: 1})[0]
        Object.defineProperty(this, modifiedKey$, Object.getOwnPropertyDescriptor(RuntimeForm.prototype, modifiedKey$)!)
        const modifiedRevisionKey$ = Reflect.ownKeys({modified_revision_$: 1})[0]
        Object.defineProperty(this, modifiedRevisionKey$, Object.getOwnPropertyDescriptor(RuntimeForm.prototype, modifiedRevisionKey$)!)
        const embeddedObjectKey$ = Reflect.ownKeys({embedded_object_$: 1})[0]
        Object.defineProperty(this, embeddedObjectKey$, Object.getOwnPropertyDescriptor(RuntimeForm.prototype, embeddedObjectKey$)!)
        setPrototypeOf(this, main$ ?? new md_root());

        this.Form$ = this.createMaterializedItems_$(FormUi).Form$ as unknown as RuntimeFormRoot$
        this.Form$.auto_title$ = true
        this.Form$.show_close_button$ = true
        if ((props as Sys_ui_form_parameters).read_only$) this.Form$.read_only$ = true
        const autoCheck$ = (props as Sys_ui_form_parameters).auto_fill_check$
        if (autoCheck$ !== undefined) this.Form$.auto_fill_check$ = autoCheck$
        gAllOpenForms.add(this)
        void this.refresh_object_capabilities_$()
        try {
            ;(props as Sys_ui_form_parameters).initialize_editor_$?.(this as unknown as Parameters<NonNullable<Sys_ui_form_parameters["initialize_editor_$"]>>[0])
            this.jsx_$ = (md as any).render_form_$(this)
            if (isValidElement(this.jsx_$) && this.jsx_$.type === this.Form$) {
                const rootFormProps$ = this.jsx_$.props as {title$?: unknown, auto_title$?: unknown, maximizable$?: boolean, resizable$?: boolean, show_close_button$?: boolean, enter_key_behavior$?: ui_enum_enter_key_behavior_type}
                if (rootFormProps$.maximizable$ !== undefined) this.Form$.maximizable$ = rootFormProps$.maximizable$
                if (rootFormProps$.resizable$ !== undefined) this.Form$.resizable$ = rootFormProps$.resizable$
                if (rootFormProps$.show_close_button$ !== undefined) this.Form$.show_close_button$ = rootFormProps$.show_close_button$
                this.opening_enter_key_behavior_$ = rootFormProps$.enter_key_behavior$ ?? this.Form$.enter_key_behavior$
                if (typeof rootFormProps$.title$ === "string") this.Form$.title$ = rootFormProps$.title$
                if (typeof rootFormProps$.auto_title$ === "boolean") this.Form$.auto_title$ = rootFormProps$.auto_title$
            }
        } catch (error$) {
            this.lifetime_$.error$ = error$
            this.lifetime_$.initialization_failed$ = true
            console.error(error$)
            this.jsx_$ = <RuntimeRenderError error$={error$} location$={md.src_path_$
                ? [{name: "src", path: md.src_path_$}]
                : undefined}/>
        }
        this.jsx_$ = <RuntimeFormContent$ form$={this} content$={this.jsx_$}/>
        freeze(this);
    }

    readonly path_$ = getProxy(this);
    private readonly normalize_fill_check_path_$ = (input$: Sys_ui_fill_check_path) => {
        const parts$ = (input$ as {[PROXY_PATH]?: readonly string[]} | null)?.[PROXY_PATH]
        if (!parts$?.length) throw new Error("Fill-check address must be a typed form data path")
        return [...parts$]
    }
    private readonly fill_check_path_key_$ = (parts$: readonly string[]) => parts$.join("\u001f")
    private readonly fill_check_input_items_$ = () => {
        const result$: (sys_ui_f_field_input & RuntimeItem<any>)[] = []
        const visit$ = (parent$: {readonly child_items_$?: readonly sys_ui_f_item[]}) => {
            for (const child$ of parent$.child_items_$ ?? []) {
                const metadata$ = child$.metadata_$
                if (metadata$ === sys_ui_f_field_input || metadata$?.prototype instanceof sys_ui_f_field_input) {
                    const input$ = child$ as sys_ui_f_field_input & RuntimeItem<any>
                    const path$ = this.fill_check_item_path_$(input$)
                    // Table columns bind a row template, not a value of this form.
                    if (path$?.length && !(path$[0] in {row$: 1})) result$.push(input$)
                }
                visit$(child$)
            }
        }
        visit$(this.Form$)
        return result$
    }
    private readonly fill_check_item_path_$ = (item$: sys_ui_f_field_input & RuntimeItem<any>) => {
        const dataPathKey$ = Reflect.ownKeys({data_path$: 1})[0] as string
        return (item$ as typeof item$ & {bound_path_$?(key$: string): readonly string[] | undefined})
            .bound_path_$?.(dataPathKey$)
    }
    private readonly fill_check_item_title_$ = (item$: sys_ui_f_field_input & RuntimeItem<any>, parts$: readonly string[]) => {
        const attribute$ = getAttributeByPath(this, [...parts$])
        return item$.title$ || attribute$?.description$ || identifierCaption$(attribute$?.name$ || parts$.at(-1) || "Field")
    }
    private readonly fill_check_local_tables_$ = (includeUnbound$ = false) => {
        const result$: (sys_ui_f_tree<any> & RuntimeItem<any>)[] = []
        const visit$ = (parent$: {readonly child_items_$?: readonly sys_ui_f_item[]}) => {
            for (const child$ of parent$.child_items_$ ?? []) {
                if (isSubtype$(child$.metadata_$, sys_ui_f_tree)) {
                    const table$ = child$ as sys_ui_f_tree<any> & RuntimeItem<any>
                    if (table$.visible$ !== false && table$.enabled$ !== false && table$.read_only$ !== true &&
                        !this.item_read_only_$(table$) && this.item_applies_to_object_$(table$) && (includeUnbound$ || fillCheckTableTree$(table$))) {
                        result$.push(table$)
                    }
                    continue
                }
                visit$(child$)
            }
        }
        visit$(this.Form$)
        return result$
    }
    readonly fill_check_table_row_number_$ = (cell$: RuntimeFormFillCheckTableCell$): number | undefined => {
        const tree$ = addressedTree$(cell$)
        if (!tree$ || tree$.getById(cell$.row$) !== cell$.row$) return undefined
        let index$ = 0
        for (const candidate$ of tree$.iterate(true)) {
            index$++
            if (candidate$ === cell$.row$) return index$
        }
        return undefined
    }
    readonly fill_check_table_row_numbers_$ = (
        messages$: readonly RuntimeFormFillCheckMessage[],
    ): ReadonlyMap<Tree<any>, ReadonlyMap<Row<any>, number>> => {
        const neededByTree$ = new Map<Tree<any>, Set<Row<any>>>()
        const requestRow$ = (tree$: Tree<any>, row$: Row<any>) => {
            let needed$ = neededByTree$.get(tree$)
            if (!needed$) {
                needed$ = new Set<Row<any>>()
                neededByTree$.set(tree$, needed$)
            }
            needed$.add(row$)
        }
        for (const message$ of messages$) {
            const collection$ = message$.table_collection_$
            if (collection$?.parents$?.length) addressedTree$(collection$, requestRow$)
            const cell$ = message$.table_cell_$
            if (!cell$) continue
            const tree$ = addressedTree$(cell$, requestRow$)
            if (tree$ && tree$.getById(cell$.row$) === cell$.row$) requestRow$(tree$, cell$.row$)
        }
        const numbersByTree$ = new Map<Tree<any>, Map<Row<any>, number>>()
        for (const [tree$, needed$] of neededByTree$) {
            const rowNumbers$ = new Map<Row<any>, number>()
            let index$ = 0
            let remaining$ = needed$.size
            for (const candidate$ of tree$.iterate(true)) {
                index$++
                if (needed$.has(candidate$)) {
                    rowNumbers$.set(candidate$, index$)
                    if (--remaining$ === 0) break
                }
            }
            numbersByTree$.set(tree$, rowNumbers$)
        }
        return numbersByTree$
    }
    readonly is_fill_check_message_valid_$ = (message$: RuntimeFormFillCheckMessage): boolean => {
        const cell$ = message$.table_cell_$
        const collection$ = message$.table_collection_$
        if (collection$) return addressedTree$(collection$) === collection$.tree$
        if (!cell$) return true
        const tree$ = addressedTree$(cell$)
        return !!tree$ && tree$.getById(cell$.row$) === cell$.row$
    }
    readonly fill_check_message_display_text_$ = (
        message$: RuntimeFormFillCheckMessage,
        rowNumbersByTree$?: ReadonlyMap<Tree<any>, ReadonlyMap<Row<any>, number>>,
    ): string => {
        const cell$ = message$.table_cell_$
        const collection$ = message$.table_collection_$
        const address$ = cell$ ?? collection$
        if (!address$) return message$.text$
        const numbers$ = rowNumbersByTree$ ?? this.fill_check_table_row_numbers_$([message$])
        const path$: string[] = []
        const tree$ = addressedTree$(address$, (parentTree$, row$, table$) => {
            const number$ = numbers$.get(parentTree$)?.get(row$)
            if (number$ !== undefined) path$.push(`${fillCheckTableTitle$(table$)}, row ${number$}`)
        })
        if (cell$) {
            const rowNum$ = tree$ && numbers$.get(tree$)?.get(cell$.row$)
            path$.push(rowNum$ !== undefined
                ? `${cell$.table_title$}, row ${rowNum$}, ${cell$.column_title$}`
                : `${cell$.table_title$}, ${cell$.column_title$}`)
        } else if (tree$ !== collection$?.tree$) return message$.text$
        return path$.length ? `${path$.join(" / ")}: ${message$.text$}` : message$.text$
    }
    readonly has_active_table_cell_error_$ = (
        table$: sys_ui_f_tree<any>,
        row$: Row<any>,
        column$?: sys_ui_f_field,
        fieldName$?: string,
    ): boolean => {
        const messages$ = this.fill_check_state_$.messages$
        if (!messages$.length) return false
        const matched$ = messages$.some(message$ => {
            const cell$ = message$.table_cell_$
            if (!message$.mark_active$ || !cell$ || cell$.table$ !== table$ || cell$.row$ !== row$) return false
            if (column$ && cell$.column$) return cell$.column$ === column$
            return !!fieldName$ && cell$.field_name$ === fieldName$
        })
        if (!matched$) return false
        const tree$ = fillCheckTableTree$(table$ as sys_ui_f_tree<any> & RuntimeItem<any>)
        return !!tree$ && tree$.getById(row$) === row$
    }
    readonly clear_changed_table_cells_$ = (table$: sys_ui_f_tree<any>, row$: Row<any>, before$: object, after$: object) => {
        for (const {table_cell_$: cell$} of this.fill_check_state_$.messages$) {
            if (cell$?.table$ !== table$ || cell$.row$ !== row$) continue
            if (JSON.stringify(getDataByPath(before$, cell$.field_path$)) !== JSON.stringify(getDataByPath(after$, cell$.field_path$)))
                this.clear_fill_check_messages_for_table_cell_$(table$, row$, cell$.field_name$)
        }
    }
    readonly clear_fill_check_messages_for_table_cell_$ = (
        table$: sys_ui_f_tree<any>,
        row$: Row<any>,
        fieldOrColumn$: sys_ui_f_field | string,
    ): boolean => {
        let changed$ = false
        for (const message$ of this.fill_check_state_$.messages$) {
            const cell$ = message$.table_cell_$
            if (!message$.mark_active$ || !cell$ || cell$.table$ !== table$ || cell$.row$ !== row$) continue
            const matches$ = typeof fieldOrColumn$ === "string"
                ? cell$.field_name$ === fieldOrColumn$
                : cell$.column$ === fieldOrColumn$
            if (!matches$) continue
            message$.mark_active$ = false
            changed$ = true
        }
        if (!changed$) return false
        ;(table$ as sys_ui_f_tree<any> & RuntimeItem<any>).invalidate_fill_check_marks_$?.()
        this.Form$.update_$()
        return true
    }
    readonly prune_deleted_table_fill_check_messages_$ = (table$?: sys_ui_f_tree<any>) => {
        const tableItem$ = table$ as (sys_ui_f_tree<any> & RuntimeItem<any>) | undefined
        const messages$ = this.fill_check_state_$.messages$
        let changed$ = false
        for (let index$ = messages$.length - 1; index$ >= 0; index$--) {
            const message$ = messages$[index$]
            const cell$ = message$.table_cell_$ ?? message$.table_collection_$
            if (!cell$ || tableItem$ && cell$.table$ !== tableItem$ && !cell$.parents$?.some(p$ => p$.table$ === tableItem$)) continue
            if (this.is_fill_check_message_valid_$(message$)) continue
            message$.mark_active$ = false
            messages$.splice(index$, 1)
            if (index$ < this.fill_check_state_$.selected_index$) this.fill_check_state_$.selected_index$--
            changed$ = true
        }
        const pending$ = this.fill_check_state_$.pending_table_focus_$
        if (pending$ && addressedTree$(pending$)?.getById(pending$.row$) !== pending$.row$) {
            this.fill_check_state_$.pending_table_focus_$ = undefined
        }
        if (!changed$) return false
        if (this.fill_check_state_$.selected_index$ >= messages$.length) {
            this.fill_check_state_$.selected_index$ = messages$.length ? 0 : -1
        }
        if (!messages$.length) {
            this.fill_check_state_$.pane_visible$ = false
            this.fill_check_state_$.balloon_visible$ = false
        }
        tableItem$?.invalidate_fill_check_marks_$?.()
        this.Form$.update_$()
        return true
    }
    private readonly replace_fill_check_messages_$ = (messages$: readonly RuntimeFormFillCheckMessage[]) => {
        const previousItems$ = new Set(this.fill_check_state_$.messages$.flatMap(message$ => message$.item$ ? [message$.item$] : []))
        const affectedTables$ = new Set(this.fill_check_state_$.messages$.flatMap(message$ => {
            const table$ = message$.table_cell_$?.table$ ?? message$.table_item_$
            return table$ ? [table$] : []
        }))
        this.fill_check_state_$.messages$.splice(0, this.fill_check_state_$.messages$.length, ...messages$)
        this.fill_check_state_$.selected_index$ = messages$.length ? 0 : -1
        this.fill_check_state_$.pane_visible$ = messages$.length > 0
        this.fill_check_state_$.balloon_visible$ = !!messages$[0]?.item$
        this.fill_check_state_$.pending_table_focus_$ = undefined
        for (const message$ of messages$) {
            if (message$.item$) previousItems$.add(message$.item$)
            const table$ = message$.table_cell_$?.table$ ?? message$.table_item_$
            if (table$) affectedTables$.add(table$)
        }
        previousItems$.forEach(item$ => item$.update_$?.())
        affectedTables$.forEach(table$ => table$.invalidate_fill_check_marks_$?.())
        this.Form$.update_$()
    }
    readonly fill_check_messages_for_item_$ = (item$: sys_ui_f_field_input & RuntimeItem<any>) => {
        const path$ = this.fill_check_item_path_$(item$)
        if (!path$) return []
        const key$ = this.fill_check_path_key_$(path$)
        return this.fill_check_state_$.messages$.filter(message$ => message$.mark_active$ &&
            message$.path$ && this.fill_check_path_key_$(message$.path$) === key$)
    }
    readonly clear_fill_check_messages_for_item_$ = (item$: sys_ui_f_field_input & RuntimeItem<any>) => {
        const path$ = this.fill_check_item_path_$(item$)
        if (!path$) return false
        const key$ = this.fill_check_path_key_$(path$)
        const messages$ = this.fill_check_state_$.messages$
        const selected$ = messages$[this.fill_check_state_$.selected_index$]
        let changed$ = false
        for (const message$ of messages$) {
            if (message$.mark_active$ && message$.path$ && this.fill_check_path_key_$(message$.path$) === key$) {
                message$.mark_active$ = false
                changed$ = true
            }
        }
        if (this.fill_check_state_$.balloon_visible$ && selected$ &&
            selected$.path$ && this.fill_check_path_key_$(selected$.path$) === key$) {
            this.fill_check_state_$.balloon_visible$ = false
            changed$ = true
        }
        if (!changed$) return false
        item$.update_$?.()
        return true
    }
    readonly selected_fill_check_message_for_item_$ = (item$: sys_ui_f_field_input & RuntimeItem<any>) => {
        if (!this.fill_check_state_$.balloon_visible$) return
        const message$ = this.fill_check_state_$.messages$[this.fill_check_state_$.selected_index$]
        return message$?.item$ === item$ ? message$ : undefined
    }
    readonly consume_pending_fill_check_table_focus_$ = (table$: sys_ui_f_tree<any>) => {
        const pending$ = this.fill_check_state_$.pending_table_focus_$
        if (!pending$ || pending$.table$ !== table$) return
        scheduleFillCheckTableFocus$(this, pending$)
    }
    readonly select_fill_check_message_$ = (index$: number, focus$ = true) => {
        if (!Number.isInteger(index$) || index$ < 0 || index$ >= this.fill_check_state_$.messages$.length) return false
        if (!this.is_fill_check_message_valid_$(this.fill_check_state_$.messages$[index$])) return false
        const previous$ = this.fill_check_state_$.messages$[this.fill_check_state_$.selected_index$]
        const next$ = this.fill_check_state_$.messages$[index$]
        this.fill_check_state_$.selected_index$ = index$
        this.fill_check_state_$.pane_visible$ = true
        this.fill_check_state_$.balloon_visible$ = !!next$.item$
        this.fill_check_state_$.pending_table_focus_$ = undefined
        previous$?.item$?.update_$?.()
        if (previous$?.item$ !== next$.item$) next$.item$?.update_$?.()
        this.Form$.update_$()
        if (focus$) {
            const address$ = next$.table_cell_$ ?? next$.table_collection_$
            for (const parent$ of address$?.parents$ ?? []) {
                const table$ = parent$.table$ as sys_ui_f_tree<any>
                this.reveal_item_pages_$(table$)
                table$.current_row$ = parent$.row$
            }
            if (next$.table_cell_$) {
                const cell$ = next$.table_cell_$
                this.reveal_item_pages_$(cell$.table$)
                if (!isFillCheckTableReady$(cell$.table$) || !focusAddressedCell$(this, cell$)) {
                    this.fill_check_state_$.pending_table_focus_$ = cell$
                    scheduleFillCheckTableFocus$(this, cell$)
                }
            } else if (next$.table_item_$) {
                this.reveal_item_pages_$(next$.table_item_$)
                this.init_focus_$(next$.table_item_$)
            } else if (next$.item$) {
                this.init_focus_$(next$.item$)
            }
        }
        return true
    }
    readonly show_fill_check_message_for_item_$ = (item$: sys_ui_f_field_input & RuntimeItem<any>) => {
        const path$ = this.fill_check_item_path_$(item$)
        if (!path$) return false
        const key$ = this.fill_check_path_key_$(path$)
        const index$ = this.fill_check_state_$.messages$.findIndex(message$ => message$.mark_active$ &&
            message$.path$ && this.fill_check_path_key_$(message$.path$) === key$)
        return index$ < 0 ? false : this.select_fill_check_message_$(index$, false)
    }
    readonly close_fill_check_balloon_$ = () => {
        if (!this.fill_check_state_$.balloon_visible$) return
        const selected$ = this.fill_check_state_$.messages$[this.fill_check_state_$.selected_index$]
        this.fill_check_state_$.balloon_visible$ = false
        selected$?.item$?.update_$?.()
    }
    readonly refresh_fill_check_balloon_$ = () => {
        if (!this.fill_check_state_$.balloon_visible$) return
        const item$ = this.fill_check_state_$.messages$[this.fill_check_state_$.selected_index$]?.item$
        const anchor$ = item$?.coverRef$.current
        if (!anchor$?.isConnected || !anchor$.getClientRects().length) {
            this.close_fill_check_balloon_$()
            return
        }
        item$?.update_$?.()
    }
    readonly close_fill_check_pane_$ = () => {
        if (!this.fill_check_state_$.pane_visible$ && !this.fill_check_state_$.balloon_visible$) return
        const selected$ = this.fill_check_state_$.messages$[this.fill_check_state_$.selected_index$]
        this.fill_check_state_$.pane_visible$ = false
        this.fill_check_state_$.balloon_visible$ = false
        this.fill_check_state_$.pending_table_focus_$ = undefined
        selected$?.item$?.update_$?.()
        this.Form$.update_$()
    }
    readonly show_operation_messages_$ = (messages$: readonly Sys_ui_operation_message[]) => {
        const itemsByPath$ = new Map<string, sys_ui_f_field_input & RuntimeItem<any>>()
        for (const item$ of this.fill_check_input_items_$()) {
            const path$ = this.fill_check_item_path_$(item$)
            if (path$?.length) itemsByPath$.set(this.fill_check_path_key_$(path$), item$)
        }
        this.replace_fill_check_messages_$(messages$.map(message$ => {
            const path$ = message$.path$
            const item$ = path$ ? itemsByPath$.get(this.fill_check_path_key_$(path$)) : undefined
            return {
                ...message$,
                ...(path$ ? {path$} : {}),
                ...(item$ ? {item$} : {}),
                source$: "server" as const,
                mark_active$: !!item$ && message$.level$ === "error",
            }
        }))
    }
    private readonly append_required_errors_$ = (messages$: RuntimeFormFillCheckMessage[], value$?: md_object) => {
        const missing$ = value$?.metadata_$ ? missingRequiredFields$(value$, value$.metadata_$) : []
        if (this.form_class_$) missing$.push(...missingRequiredFields$(this, this.form_class_$))
        if (!missing$.length) return
        const inputs$ = new Map<string, NonNullable<RuntimeFormFillCheckMessage["item$"]>>()
        for (const input$ of this.fill_check_input_items_$()) {
            const key$ = this.fill_check_path_key_$(this.fill_check_item_path_$(input$)!)
            if (!inputs$.has(key$)) inputs$.set(key$, input$)
        }
        const local$ = this.fill_check_local_tables_$(true)
        type Table = RuntimeFormFillCheckTableCell$["table$"]
        type Address = Pick<RuntimeFormFillCheckTableCell$, "table$" | "parents$">
        const tables$ = new Map<Tree<any>, Address>()
        for (const table$ of local$) {
            const tree$ = fillCheckTableTree$(table$)
            if (tree$) tables$.set(tree$, {table$})
        }
        const columns$ = new Map<Table, ReturnType<typeof fillCheckTableColumns$>>()
        const address$ = (issue$: (typeof missing$)[number]) => {
            const tree$ = issue$.collection$ ?? issue$.table$
            if (!tree$) return
            const chain$ = issue$.collection$ && issue$.table$ && issue$.row$
                ? [...(issue$.parents$ ?? []), {table$: issue$.table$, row$: issue$.row$}]
                : issue$.parents$
            if (!chain$?.length) return tables$.get(tree$)
            const current$ = tables$.get(tree$)
            if (current$?.parents$) return current$
            let parents$: NonNullable<Address["parents$"]> = []
            for (const parent$ of chain$) {
                const table$ = parents$.length
                    ? local$.find(table$ => addressedTree$({table$, parents$}) === parent$.table$)
                    : tables$.get(parent$.table$)?.table$
                if (!table$) return current$
                parents$ = [...parents$, {table$, row$: parent$.row$}]
            }
            const table$ = local$.find(table$ => addressedTree$({table$, parents$}) === tree$)
            if (table$) tables$.set(tree$, {table$, parents$})
            return tables$.get(tree$)
        }
        // A marked column may already have an error for every row. Index those messages once.
        const seenItems$ = new Set<RuntimeFormFillCheckMessage["item$"]>()
        const seenTables$ = new Map<Tree<any>, number>()
        const seenCells$ = new Map<Row<any>, Map<string, number>>()
        for (const [index$, message$] of messages$.entries()) {
            if (message$.level$ !== "error") continue
            if (message$.item$) seenItems$.add(message$.item$)
            if (message$.table_item_$) {
                const tree$ = fillCheckTableTree$(message$.table_item_$)
                if (tree$) seenTables$.set(tree$, index$)
            }
            if (message$.table_cell_$) {
                const {row$, field_name$} = message$.table_cell_$
                if (!seenCells$.has(row$)) seenCells$.set(row$, new Map())
                seenCells$.get(row$)!.set(field_name$, index$)
            }
        }
        for (const issue$ of missing$) {
            const {field$, path$, row$, collection$} = issue$
            const target$ = address$(issue$)
            const table$ = target$?.table$
            const name$ = path$.join(".")
            const item$ = !row$ ? inputs$.get(this.fill_check_path_key_$(path$)) : undefined
            if (seenItems$.has(item$)) continue
            const collectionAddress$ = collection$ && target$ ? {...target$, tree$: collection$} : undefined
            const seen$ = collection$ && seenTables$.get(collection$)
            if (seen$ !== undefined) {
                if (collectionAddress$) messages$[seen$] = {...messages$[seen$], table_collection_$: collectionAddress$}
                continue
            }
            const existing$ = row$ && seenCells$.get(row$)?.get(name$)
            if (existing$ !== undefined && messages$[existing$].source$ === "handler") continue
            let cell$: RuntimeFormFillCheckTableCell$ | undefined
            if (table$ && row$ && !collection$) {
                if (!columns$.has(table$)) columns$.set(table$, fillCheckTableColumns$(table$))
                const match$ = columns$.get(table$)!.find(c$ => c$.field_name$ === name$ &&
                    c$.column$.visible$ !== false && c$.column$.enabled$ !== false)
                cell$ = {table$, row$, parents$: target$?.parents$, column$: match$?.column$,
                    field_name$: name$, field_path$: path$, table_title$: fillCheckTableTitle$(table$),
                    column_title$: match$?.title$ ?? (field$.description$ || identifierCaption$(field$.name$))}
            }
            if (existing$ !== undefined) {
                // Keep the marked column's message and attach the full address for later navigation.
                if (cell$) messages$[existing$] = {...messages$[existing$], table_cell_$: cell$}
                continue
            }
            const title$ = cell$?.column_title$ ?? (item$ && this.fill_check_item_title_$(item$, path$)) ??
                (table$ && collection$ ? fillCheckTableTitle$(table$) : issue$.labels$.join(" / "))
            messages$.push({
                text$: collection$ ? `Table "${title$}" must contain at least one row.` : `Field "${title$}" is not filled.`,
                source$: "system", level$: "error", mark_active$: true,
                ...(item$ ? {item$, path$} : {}),
                ...(cell$ ? {table_cell_$: cell$} : {}),
                ...(collectionAddress$ ? {table_item_$: table$, table_collection_$: collectionAddress$} : {}),
            })
        }
    }
    private readonly run_fill_check_$ = async () => {
        const inputs$ = this.fill_check_input_items_$()
        const itemsByPath$ = new Map<string, (sys_ui_f_field_input & RuntimeItem<any>)[]>()
        const pathByKey$ = new Map<string, readonly string[]>()
        for (const item$ of inputs$) {
            const path$ = this.fill_check_item_path_$(item$)
            if (!path$?.length) continue
            const key$ = this.fill_check_path_key_$(path$)
            const pathItems$ = itemsByPath$.get(key$) ?? []
            pathItems$.push(item$)
            itemsByPath$.set(key$, pathItems$)
            pathByKey$.set(key$, path$)
        }

        const checkedAttributes$ = new RuntimeCheckedAttributes(this.normalize_fill_check_path_$)
        for (const item$ of inputs$) {
            if (item$.auto_mark_incomplete$ !== true || !this.item_applies_to_object_$(item$)) continue
            const path$ = this.fill_check_item_path_$(item$)
            if (!path$?.length) continue
            if (typeof getFormBinding$(this, path$) === "boolean") continue
            let proxy$: any = this.path_$
            for (const part$ of path$) proxy$ = proxy$[part$]
            checkedAttributes$.add(proxy$)
        }

        const localTables$ = this.fill_check_local_tables_$()
        const messages$: RuntimeFormFillCheckMessage[] = []
        const reportTableError$ = <R extends object = any>(
            table$: Sys_ui_fill_check_table_target,
            row$: Row<R>,
            field$: Sys_ui_fill_check_field_target,
            text$: string,
            parents$?: Sys_ui_fill_check_table_cell["parents$"],
        ) => {
            if ((table$ as sys_ui_f_tree).form$ !== this) throw new Error("Fill-check table belongs to another form")
            const cell$ = resolveFillCheckTableCell$(table$, row$, field$, parents$)
            messages$.push({text$: String(text$), table_cell_$: cell$, source$: "handler", level$: "error", mark_active$: true})
            event$.cancel$ = true
        }
        const event$ = {
            item$: this.Form$,
            cancel$: false,
            checked_attributes$: checkedAttributes$ as Sys_ui_checked_attributes,
            report_error_$: (pathInput$: Sys_ui_fill_check_path | Sys_ui_fill_check_table_cell, text$: string) => {
                const candidate$ = pathInput$ && typeof pathInput$ === "object" && !proxyPath$(pathInput$)
                    ? pathInput$ as Partial<Sys_ui_fill_check_table_cell>
                    : undefined
                if (candidate$?.table$ !== undefined && candidate$.row$ !== undefined && candidate$.field$ !== undefined) {
                    reportTableError$(candidate$.table$, candidate$.row$, candidate$.field$, text$, candidate$.parents$)
                    return
                }
                const path$ = this.normalize_fill_check_path_$(pathInput$ as Sys_ui_fill_check_path)
                const item$ = itemsByPath$.get(this.fill_check_path_key_$(path$))?.[0]
                if (!item$) throw new Error("Fill-check address is not bound to a sys_ui_f_field_input in this form")
                messages$.push({text$: String(text$), path$, item$, source$: "handler", level$: "error", mark_active$: true})
                event$.cancel$ = true
            },
            report_table_error_$: reportTableError$,
        }
        await this.Form$.on_fill_check_processing$?.(event$)

        for (const path$ of checkedAttributes$.paths_$()) {
            const key$ = this.fill_check_path_key_$(path$)
            const item$ = itemsByPath$.get(key$)?.[0]
            if (!item$) throw new Error("Checked attribute is not bound to a sys_ui_f_field_input in this form")
            if (!this.item_applies_to_object_$(item$) || choiceValueIsFilled$(getFormBinding$(this, path$), getAttributeByPath(this, [...path$])?.value_type$)) continue
            messages$.push({
                text$: `Field "${this.fill_check_item_title_$(item$, path$)}" is not filled.`,
                path$: pathByKey$.get(key$) ?? path$,
                item$,
                source$: "system",
                level$: "error",
                mark_active$: true,
            })
            event$.cancel$ = true
        }

        for (const table$ of localTables$) {
            const tree$ = fillCheckTableTree$(table$)
            if (!tree$) continue
            const tableTitle$ = fillCheckTableTitle$(table$)
            const requiredColumns$ = fillCheckTableColumns$(table$).filter(({column$}) =>
                isSubtype$(column$.metadata_$, sys_ui_f_field_input) &&
                (column$ as sys_ui_f_field_input & RuntimeItem<any>).auto_mark_incomplete$ === true &&
                column$.read_only$ !== true &&
                column$.enabled$ !== false &&
                !this.item_read_only_$(column$),
            )
            // Hidden required columns still validate, but prefer a visible binding for navigation.
            const unique$ = new Map<string, (typeof requiredColumns$)[number]>()
            for (const col$ of requiredColumns$) {
                const previous$ = unique$.get(col$.field_name$)
                if (!previous$ || previous$.column$.visible$ === false && col$.column$.visible$ !== false)
                    unique$.set(col$.field_name$, col$)
            }
            if (table$.auto_mark_incomplete$ === true && !tree$.firstRow) {
                messages$.push({
                    text$: `Table "${tableTitle$}" is not filled.`,
                    table_item_$: table$,
                    source$: "system",
                    level$: "error",
                    mark_active$: true,
                })
                event$.cancel$ = true
                continue
            }
            if (!requiredColumns$.length) continue
            for (const row$ of tree$.iterate(true)) {
                const rowObj$ = row$ as Row<any> & md_object
                const rowMetadata$ = rowObj$.metadata_$
                const rowIsFolder$ = rowMetadata$ ? objectIsFolder$(rowObj$) : false
                for (const col$ of unique$.values()) {
                    const rowAttr$ = rowMetadata$?.fields_$?.[col$.field_name$] ?? col$.row_attr$
                    if (rowAttr$ && rowMetadata$ && !fieldAppliesToObject$(rowAttr$, rowMetadata$, rowIsFolder$)) continue
                    const value$ = getDataByPath(row$, col$.field_path$)
                    if (typeof value$ === "boolean") continue
                    const valueType$ = col$.column$.type_restriction$?.code$ ? col$.column$.type_restriction$ : rowAttr$?.value_type$
                    if (choiceValueIsFilled$(value$, valueType$)) continue
                    messages$.push({
                        text$: `Field "${col$.title$}" is not filled.`,
                        table_cell_$: {
                            table$,
                            row$,
                            column$: col$.column$,
                            field_name$: col$.field_name$,
                            field_path$: col$.field_path$,
                            column_title$: col$.title$,
                            table_title$: tableTitle$,
                        },
                        source$: "system",
                        level$: "error",
                        mark_active$: true,
                    })
                    event$.cancel$ = true
                }
            }
        }

        this.append_required_errors_$(messages$, (this.parameters$ as Sys_ui_form_parameters).main$)
        if (messages$.length) event$.cancel$ = true
        this.replace_fill_check_messages_$(messages$)
        if (event$.cancel$ && messages$.length) this.select_fill_check_message_$(0)
        return !event$.cancel$
    }
    readonly track_input_departure_$ = (item$: RuntimeItem<any>, pending$: boolean) => {
        const previous$ = this.pending_input_departures_$.get(item$)
        if (pending$) {
            if (!previous$ && !this.lifetime_signal_$.aborted) this.pending_input_departures_$.set(item$, new AbortController())
        } else if (previous$) {
            this.pending_input_departures_$.delete(item$)
            previous$.abort()
        }
    }
    readonly finish_input_validation_$ = (deferredChoice$?: RuntimeItem<any>) => {
        const deactivateActive$ = () => {
            const active$ = this.layout_states_$.active_item$
            if (active$ !== deferredChoice$) return active$?.try_deactivate_$?.()
        }
        if (!this.pending_input_departures_$.size) return deactivateActive$()
        return (async () => {
            for (const [item$, departure$] of this.pending_input_departures_$) {
                if (item$ === deferredChoice$) continue
                const deactivated$ = await awaitUiInteraction$(item$.try_deactivate_$?.(), departure$.signal)
                if (this.lifetime_signal_$.aborted) return false
                // Clearing or unmounting an editor removes its departure. A veto keeps its draft pending.
                if (this.pending_input_departures_$.get(item$) !== departure$) continue
                if (deactivated$ === false) return false
                this.track_input_departure_$(item$, false)
            }
            return deactivateActive$()
        })()
    }
    readonly check_filling_$ = () => {
        if (this.fill_check_state_$.check_request$) return this.fill_check_state_$.check_request$
        const request$ = (async () => {
            const deactivated$ = await this.finish_input_validation_$()
            if (deactivated$ === false) return false
            return this.run_fill_check_$()
        })().finally(() => {
            if (this.fill_check_state_$.check_request$ === request$) this.fill_check_state_$.check_request$ = undefined
        })
        this.fill_check_state_$.check_request$ = request$
        return request$
    }
    readonly child_forms_listeners_$ = new Set<() => void>()
    readonly subscribe_child_forms_$ = (listener$: () => void) => {
        this.child_forms_listeners_$.add(listener$)
        return () => this.child_forms_listeners_$.delete(listener$)
    }
    readonly invalidate_child_forms_$ = () => {
        this.layout_states_$.child_forms_version$++
        this.child_forms_listeners_$.forEach(listener$ => listener$())
    }
    get visible_child_$(): RuntimeForm<any> | undefined {
        return Array.from(gAllOpenForms as Set<RuntimeForm<any>>).findLast(form$ => form$.owner_form_$ === this)
    }
    readonly listeners_$ = new Map();
    readonly hooks_$: [(() => void), unknown][] = []
    readonly useHooks$ = <Hooks extends (() => void)[]>(...hooks: Hooks): { [K in keyof Hooks]: ReturnType<Hooks[K]> } => {
        return hooks.map((hook, index) => {
            this.hooks_$.push([hook, undefined])
            return this.path_$.hooks_$[index][1]
        }) as { [K in keyof Hooks]: ReturnType<Hooks[K]> }
    }
    readonly use$ = <T extends any[]>(...paths: T) => {
        return (listener: (...values: T) => void) => {
            let registered = false
            const update = () => {
                const [values, , resolvedPaths] = getProxyData(this, paths)
                this.listeners_$.set(update, {paths$: resolvedPaths})
                if (registered) listener(...Object.values(values) as T)
                registered = true
            }
            update()
            return () => this.listeners_$.delete(update)
        }
    }
    readonly viewport_ref_$ = createRef<HTMLDivElement>()
    dismiss_popup_$?: () => boolean
    readonly native_popovers_$ = new Set<HTMLElement>()
    readonly items$: any = {}
    // A distinct root keeps item paths unambiguous even after slicing or copying their segments.
    readonly control_items_$ = this.items$
    private explicit_main_item_$?: sys_ui_f_item
    private explicit_main_item_stored_data_$ = false
    readonly set_main_item_$ = (item$: sys_ui_f_item, storedData$ = false) => {
        if (item$.form$ !== this) throw new Error("Main form item belongs to another form")
        if (this.explicit_main_item_$ && this.explicit_main_item_$ !== item$) {
            throw new Error("Main form item is already registered")
        }
        this.explicit_main_item_$ = item$
        this.explicit_main_item_stored_data_$ = storedData$
    }
    get main_field_$(): sys_ui_f_item | undefined {
        if (this.explicit_main_item_$) return this.explicit_main_item_$

        const mainField$ = entriesIncludingInherited(this.metadata_$.fields_$ ?? {})
            .find(([, field$]) => field$.main_field$ === true)
        if (!mainField$) return

        const [fieldName$] = mainField$
        const mainValue$ = getFormDataByPath(this, [fieldName$])
        const dataPathKey$ = Reflect.ownKeys({data_path$: 1})[0]
        let valueMatch$: sys_ui_f_item | undefined
        for (const item$ of Object.values(this.items$) as sys_ui_f_item[]) {
            const store$ = item$[STORE_PATH] as Record<PropertyKey, unknown>
            const dataPath$ = store$[dataPathKey$]
            const path$ = (dataPath$ as {[PROXY_PATH]?: readonly string[]} | undefined)?.[PROXY_PATH]
            if (path$?.length === 1 && path$[0] === fieldName$) return item$
            if (dataPath$ !== undefined && Object.is(dataPath$, mainValue$)) valueMatch$ ??= item$
        }
        return valueMatch$
    }

    get modified$() {
        return this.layout_states_$.modified$
    }
    get modified_revision_$(): number {
        return this.lifetime_$.modified_revision$
    }
    readonly modified_with_descendants_$ = () => {
        if (this.modified$) return true
        return Array.from(gAllOpenForms as Set<RuntimeForm<any>>).some(candidate$ => {
            if (!candidate$.modified$) return false
            const visited$ = new Set<RuntimeForm<any>>()
            let owner$ = candidate$.owner_form_$
            while (owner$ && !visited$.has(owner$)) {
                if (owner$ === this) return true
                visited$.add(owner$)
                owner$ = owner$.owner_form_$
            }
            return false
        })
    }
    private readonly notify_modified_tree_$ = () => {
        this.modified_listeners_$.forEach(listener$ => listener$())
        this.owner_form_$?.notify_modified_tree_$()
    }
    set modified$(value$: boolean) {
        const next$ = value$ === true
        if (next$) this.lifetime_$.modified_revision$++
        if (this.layout_states_$.modified$ === next$) return
        this.layout_states_$.modified$ = next$
        this.notify_modified_tree_$()
        this.parent_form_$?.invalidate_child_forms_$()
        invalidateUI()
    }
    readonly subscribe_modified_$ = (listener$: () => void) => {
        this.modified_listeners_$.add(listener$)
        return () => this.modified_listeners_$.delete(listener$)
    }
    private readonly path_stored_data_$ = (path$: readonly string[]) => {
        const fieldName$ = path$[0]
        if (!fieldName$ || fieldName$ in {row$: 1}) return false
        const formFields$: Record<string, attr_field> = this.form_class_$.fields_$
        const formField$ = formFields$?.[fieldName$]
        if (formField$) return formField$.stored_data$ === true
        return pathRoot$(this, path$, "binding") !== this
    }
    readonly item_stored_data_$ = (item$: sys_ui_f_item | undefined): boolean => {
        let candidate$ = item$ as (sys_ui_f_item & {
            bound_path_$?(key$: string): readonly string[] | undefined
            data_path$?: unknown
        }) | undefined
        const dataPathKey$ = Reflect.ownKeys({data_path$: 1})[0] as string
        while (candidate$) {
            if (candidate$ === this.explicit_main_item_$ && this.explicit_main_item_stored_data_$) return true
            const path$ = candidate$.bound_path_$?.(dataPathKey$)
            if (path$ && !(path$[0] in {row$: 1})) return this.path_stored_data_$(path$)
            if (!path$) {
                const value$ = candidate$.data_path$
                if (value$ !== null && typeof value$ === "object") {
                    for (const field$ of valuesIncludingInherited(this.form_class_$.fields_$ ?? {})) {
                        if (Object.is(Reflect.get(this, field$.name$), value$)) return field$.stored_data$ === true
                    }
                    const main$ = (this.parameters$ as RuntimeFormParameters<T> & {main$?: md_object}).main$
                    if (Object.is(main$, value$)) return true
                }
            }
            candidate$ = candidate$.parent$ as typeof candidate$
        }
        return false
    }
    private readonly item_applies_to_object_$ = (item$: sys_ui_f_item | undefined) => {
        const main$ = (this.parameters$ as Sys_ui_form_parameters).main$
        if (!item$ || !main$ || !folderCatalog$(main$.metadata_$)) return true
        for (let control$: sys_ui_f_item | undefined = item$; control$; control$ = control$.parent$ as sys_ui_f_item | undefined) {
            const path$ = (control$ as sys_ui_f_item & {bound_path_$?(key$: string): readonly string[]})
                .bound_path_$?.(Object.keys({data_path$: 1})[0])
            const first$ = path$?.[0]
            if (!first$ || this.form_class_$.fields_$[first$ as keyof typeof this.form_class_$.fields_$]) continue
            const field$ = main$.metadata_$.fields_$[first$ as keyof typeof main$.metadata_$.fields_$]
            if (field$) return fieldAppliesToObject$(field$, main$.metadata_$, objectIsFolder$(main$))
        }
        return true
    }
    readonly confirm_edit_$ = (message$: string, title$: string) => confirmObjectAction$(this, message$, title$)

    readonly item_read_only_$ = (item$: sys_ui_f_item | undefined) =>
        (this.Form$.read_only$ === true || this.capability_read_only_$()) && this.item_stored_data_$(item$)
    readonly notify_interactive_change_$ = (item$: sys_ui_f_item | undefined, changed$ = true) => {
        if (!changed$) return
        const binding$ = item$ && this.choice_binding_$(item$)
        let clearedStored$ = false
        if (binding$) {
            const policies$ = new Map<object, Map<string, ChoicePolicy$>>()
            const key$ = Object.keys({data_path$: 1})[0]
            for (const candidate$ of Object.values(this.items$) as unknown as (sys_ui_f_field & {bound_path_$?(key$: string): readonly string[]})[]) {
                if (!isSubtype$(candidate$.metadata_$, sys_ui_f_field) ||
                    !(candidate$.choice_parameter_links$?.length || candidate$.choice_parameters$?.length)) continue
                const path$ = candidate$.bound_path_$?.(key$)
                if (!path$?.length) continue
                let owner$: object | undefined
                if (path$.length === 2 && path$[0] in {row$: 1}) {
                    let parent$ = candidate$.parent$ as sys_ui_f_item | undefined
                    while (parent$ && !isSubtype$(parent$.metadata_$, sys_ui_f_tree)) parent$ = parent$.parent$ as typeof parent$
                    owner$ = (parent$ as sys_ui_f_tree | undefined)?.data_path$
                } else owner$ = this.choice_binding_$(candidate$)?.local$
                if (!owner$) continue
                const map$ = policies$.get(owner$) ?? new Map<string, ChoicePolicy$>()
                map$.set(path$.at(-1)!, candidate$)
                policies$.set(owner$, map$)
            }
            const cleared$ = clearLinkedChoices$(binding$.local$, binding$.field_name$, (name$, _field$, local$) =>
                policies$.get(local$)?.get(name$) ?? policies$.get(Reflect.get(local$, "rootRows"))?.get(name$), binding$.local_type$, {
                root$: binding$.root$, form$: this,
                runtime_owner_$: (path$, row$) => path$.length === 1 ? this.choice_path_owner_$(path$[0]) :
                    formPathOwner$(this, path$, row$),
                cleared_$: (local$, field$, top$) => {
                    if (binding$.local$ === this && (top$?.stored_data$ || (local$ === this ? field$.stored_data$ : !top$))) clearedStored$ = true
                },
            })
            if (cleared$) this.invalidate_form_items_$()
        }
        if (clearedStored$ || this.item_stored_data_$(item$)) this.modified$ = true
    }
    private readonly choice_path_owner_$ = (name$: string) => this.form_class_$.fields_$[name$ as keyof typeof this.form_class_$.fields_$]
        ? this : (this.parameters$ as Sys_ui_form_parameters).main$ ?? this
    readonly choice_binding_$ = (item$: sys_ui_f_item) => {
        const bound$ = (item$ as sys_ui_f_item & {bound_path_$?(key$: string): readonly string[]}).bound_path_$?.(Object.keys({data_path$: 1})[0])
        if (!bound$?.length || bound$[0] in {row$: 1}) return
        const localPath$ = bound$.slice(0, -1)
        const parameters$ = this.parameters$ as Sys_ui_form_parameters
        const main$ = parameters$.main$
        const localValue$: unknown = localPath$.length ? formPathOwner$(this, bound$) : this.choice_path_owner_$(bound$[0])
        // Collection rows retain metadata identity through their registered runtime wrapper.
        const local$ = localValue$ === this ? this : localValue$ instanceof md_object ? localValue$
            : localValue$ && typeof localValue$ === "object" && (localValue$ as md_object).metadata_$?.prototype instanceof md_object ? localValue$ as md_object : undefined
        if (!local$) return
        let root$ = main$, rootPath$: string[] = []
        for (let length$ = 1; !root$ && length$ <= localPath$.length; length$++) {
            const candidate$ = getFormDataByPath(this, localPath$.slice(0, length$))
            if (candidate$ instanceof md_object) { root$ = candidate$; rootPath$ = localPath$.slice(0, length$) }
        }
        const ownerItem$ = currentRowItem$(this, bound$)
        if (ownerItem$) {
            const ownerBinding$ = this.choice_binding_$(ownerItem$)
            if (ownerBinding$) { root$ = ownerBinding$.root$; rootPath$ = ownerBinding$.rootPath$ }
        }
        if (parameters$.choice_context_$) {
            if (!this.choice_context_$.valid$) throw new Error("Choice editor occurrence is no longer available")
            root$ = this.choice_context_$.root$
            rootPath$ = [Object.keys({choice_context_$: 1})[0], Object.keys({root$: 1})[0]]
        }
        return {local$, local_type$: local$ === this ? this.form_class_$ : local$.metadata_$, root$: root$ ?? local$, localPath$, rootPath$, field_name$: bound$.at(-1)!}
    }
    readonly choice_parameters_$ = (item$: sys_ui_f_item & ChoicePolicy$) => {
        const binding$ = this.choice_binding_$(item$)
        const attribute$ = binding$?.local_type$.fields_$?.[binding$.field_name$ as keyof typeof binding$.local_type$.fields_$]
        const policy$ = effectiveChoicePolicy$(attribute$, item$)
        if (!policy$.fixed$.length && !policy$.links$.length) {
            const ownerChoice$ = binding$ && characteristicOwnerChoice$(binding$.local$, attribute$, (item$ as sys_ui_f_field).type_restriction$)
            const parameters$ = ownerChoice$ ? [ownerChoice$] : []
            return {parameters$, wire$: choiceParametersToWire$(parameters$), dependencies$: [] as string[][]}
        }
        if (isSubtype$(attribute$?.value_type$, md_memory_union)) throw new Error("Choice policies require a reference or scalar field")
        if (!binding$) throw new Error("Choice field has no available data occurrence")
        let sourceForm$: RuntimeForm<any> = this
        const formPath$: string[] = []
        while (sourceForm$.parameters$.choice_context_$ && sourceForm$.owner_form_$) {
            sourceForm$ = sourceForm$.owner_form_$
            formPath$.push(Object.keys({owner_form_$: 1})[0])
        }
        const parameters$ = resolveChoiceParameters$(policy$, {...binding$, form$: sourceForm$, form_type$: sourceForm$.form_class_$,
            runtime_source_type_$: path$ => {
                const parent$ = path$.length === 1 ? this : formPathOwner$(this, path$)
                const owner$ = parent$ instanceof RuntimeForm ? parent$.choice_path_owner_$(path$.at(-1)!) : parent$
                const type$ = owner$ instanceof RuntimeForm ? owner$.form_class_$ : owner$?.metadata_$
                const field$ = type$?.fields_$?.[path$.at(-1)!]
                return field$?.value_type$ && choiceSourceType$(field$)
            },
            read_runtime_source_$: path$ => getFormBinding$(this, path$),
        })
        return {parameters$, wire$: choiceParametersToWire$(parameters$), dependencies$: policy$.links$.map(link$ => choiceRuntimeSourcePath$(link$) ? [...choiceRuntimeSourcePath$(link$)!] : [
            ...(link$.scope$ || "Local") === "Local" ? binding$.localPath$ : (link$.scope$ || "Local") === "Root" ? binding$.rootPath$ : formPath$,
            ...choicePathNames$(link$.source$ as ChoicePathInput$),
        ])}
    }
    readonly choice_editor_context_$ = (item$: sys_ui_f_item, fallback$: md_object, valid$: () => boolean) => ({
        root$: () => this.choice_binding_$(item$)?.root$ ?? this.choice_context_$.root$ ?? fallback$,
        valid$: () => this.choice_context_$.valid$ && valid$(),
    })
    readonly invalidate_form_items_$ = () => {
        for (const item$ of Object.values(this.items$) as {update_$?: () => void}[]) item$.update_$?.()
    }
    readonly execute_command_$ = <TEvent$ extends object>(command$: sys_ui_form_command<TEvent$>, event$: Parameters<Sys_ui_command_event<TEvent$>>[0]) => {
        if (command$.required_capability$ && !allowsAction$(this,command$.required_capability$)) return
        if (command$.modifies_stored_data$ && (this.Form$.read_only$ || this.capability_read_only_$())) return
        if (command$.modifies_stored_data$) this.modified$ = true
        return command$.action$?.(event$)
    }

    readonly doRender_$ = () => {
        if (this.render_state_$.failed$) return
        if (!this.layout_states_$.visible$) return
        // A draft may move into or out of a writable scope without changing
        // either the saved record or the session epoch. Keep the field editable.
        const access$ = capabilitiesFor$(this)
        const main$ = (this.parameters$ as Sys_ui_form_parameters).main$
        if (main$ instanceof md_persistent && access$) {
            const allowed$ = access$.scopeAllows$({type$: main$.metadata_$.code$, mask$: TypeCapability.edit, object$: main$})
            if (allowed$ !== this.object_access_$.scopeAllowed$) {
                this.object_access_$.scopeAllowed$ = allowed$
                this.invalidate_form_items_$()
            }
        }
        this.listeners_$.forEach(({paths$, row$}, setState) => {
            for (const [path, {value$, valueString$, attribute$}] of paths$) {
                const itemVersion$ = path.version$
                const isVersion$ = itemVersion$ !== undefined
                const newValue = isVersion$ ? itemVersion$ : getFormDataByPath(this, path, row$, "binding");
                const mutable$ = newValue !== null && (typeof newValue === "object" || typeof newValue === "function")
                if (newValue !== value$ || !isVersion$ && (
                    mutable$ && "" + newValue !== valueString$ ||
                    attribute$ !== 0 && attribute$ !== getAttributeByPath(this, path, row$))) {
                    return setState((v: any) => v + 1)
                }
            }

        })
    }
    createMaterializedItems_$ = <RuntimeClass$ extends typeof md_object>(
        RuntimeClass$: RuntimeClass$ & { prototype: InstanceType<RuntimeClass$> & { render$?(): ReactNode } },
        addToItems$ = true,
    ) => {
        const form$ = this
        type RuntimeItem$ = InstanceType<RuntimeClass$> & {
            name$?: string
            render$?(): ReactNode
            after_set_value_$?(key$: string, previous$: unknown, value$: unknown): void
            depend_on_item_version_$?(...items$: {readonly version$: number}[]): void
            release_nested_value_owners_$?(): void
        }
        type Props$ = RuntimeUiClassProps<RuntimeClass$>
        type Path$ = Partial<InstanceType<RuntimeClass$>>
        type RuntimeComponent$ = ComponentType<Props$> & RuntimeItem$ & { readonly path$: Path$ }

        const items$ = {} as Record<string, RuntimeComponent$>
        const runtimeFields$ = RuntimeClass$.fields_$ as Record<string, unknown>

        return new Proxy(items$, {
            get(target$, property$: string | symbol) {
                if (typeof property$ !== "string") return Reflect.get(target$, property$)
                if (Object.hasOwn(target$, property$)) return target$[property$]
                const name$ = property$
                const runtime$ = new RuntimeClass$() as RuntimeItem$
                if (runtime$ instanceof sys_ui_f_tree) runtime$.selected_rows$ = Object.freeze([])
                const runtimeStore$ = runtime$[STORE_PATH] as Record<PropertyKey, unknown>
                if (Reflect.ownKeys({name$: 1})[0] in runtimeFields$) runtime$.name$ = name$
                const itemPath$ = form$.path_$.control_items_$[name$] as Path$
                const mountedComponents$ = new Set<{update_$(): void}>()
                const coverRef$ = createRef<HTMLElement>()
                const elementRef$ = createRef<HTMLElement>()
                let authoredProps$: Props$ | undefined
                let assignedProps$: Set<string> | undefined
                let version$ = 1
                const nestedValuesByField$ = new Map<string, md_object>()
                const nestedValueReferenceCounts$ = new Map<md_object, number>()
                const bumpOwnerVersion$ = () => { version$++ }
                const detachNestedValue$ = (value$: md_object) => {
                    const storage$ = value$[STORE_PATH] as {owner_item_version_updates_$?: Set<() => void>}
                    const updates$ = storage$.owner_item_version_updates_$
                    updates$?.delete(bumpOwnerVersion$)
                    if (updates$?.size === 0) delete storage$.owner_item_version_updates_$
                }
                const releaseNestedValueOwners$ = () => {
                    for (const value$ of nestedValueReferenceCounts$.keys()) detachNestedValue$(value$)
                    nestedValuesByField$.clear()
                    nestedValueReferenceCounts$.clear()
                }
                const bindNestedValue$ = (fieldName$: string, value$: unknown) => {
                    const previous$ = nestedValuesByField$.get(fieldName$)
                    const next$ = value$ instanceof md_object && !Object.isFrozen(value$[STORE_PATH]) ? value$ : undefined
                    if (previous$ === next$) return
                    if (previous$) {
                        const previousCount$ = (nestedValueReferenceCounts$.get(previous$) ?? 1) - 1
                        if (previousCount$) nestedValueReferenceCounts$.set(previous$, previousCount$)
                        else {
                            nestedValueReferenceCounts$.delete(previous$)
                            detachNestedValue$(previous$)
                        }
                        nestedValuesByField$.delete(fieldName$)
                    }
                    if (!next$) return
                    nestedValuesByField$.set(fieldName$, next$)
                    const nextCount$ = nestedValueReferenceCounts$.get(next$) ?? 0
                    nestedValueReferenceCounts$.set(next$, nextCount$ + 1)
                    if (!nextCount$) {
                        const storage$ = next$[STORE_PATH] as {owner_item_version_updates_$?: Set<() => void>}
                        if (!storage$.owner_item_version_updates_$) {
                            Object.defineProperty(storage$, Reflect.ownKeys({owner_item_version_updates_$: 1})[0], {
                                value: new Set<() => void>(),
                                configurable: true,
                                enumerable: false,
                            })
                        }
                        storage$.owner_item_version_updates_$!.add(bumpOwnerVersion$)
                    }
                }
                let attributes$: Record<string, unknown> = {}
                const boundPaths$ = new Map<string, string[]>()
                let parent$: unknown
                let itemOrder$ = 0
                let nextCollectedItemOrder$ = 0
                let itemJSX$: ReactElement
                let collectedItemJSX$ = false
                let firstItemsCollection$ = true
                let validateUniqueItemNames$ = false
                const collectedItemNames$ = new Set<string>()
                const nameKey$ = Reflect.ownKeys({name$: 1})[0]
                const applyCollectedPropsKey$ = Reflect.ownKeys({apply_collected_props_$: 1})[0]
                const collectItemJSXKey$ = Reflect.ownKeys({collect_item_jsx_$: 1})[0]
                const parentKey$ = Reflect.ownKeys({parent$: 1})[0]
                const childItemsKey$ = Reflect.ownKeys({child_items_$: 1})[0]
                const childrenKey$ = Reflect.ownKeys({children$: 1})[0]
                const itemOrderKey$ = Reflect.ownKeys({item_order_$: 1})[0]
                const boundPathKey$ = Reflect.ownKeys({bound_path_$: 1})[0]
                const dependOnItemVersionKey$ = Reflect.ownKeys({depend_on_item_version_$: 1})[0]
                const releaseNestedValueOwnersKey$ = Reflect.ownKeys({release_nested_value_owners_$: 1})[0]
                let renderDependencyPaths$: Map<any, any> | undefined

                const storeChildren$ = (children$: unknown) => {
                    if (hasOwn(runtimeStore$, "children")) return
                    runtimeStore$.children = typeof children$ === "function" ||
                        Array.isArray(children$) && children$.some(child$ => typeof child$ === "function")
                        ? children$
                        : Children.toArray(children$ as ReactNode)
                }

                const applyCollectedProps$ = (props$: Props$) => {
                    if (!authoredProps$) {
                        const devLocation$ = __IS_DEV__ ? (props$ as Record<string, unknown>)["data-dev-jsx-module-location"] : undefined
                        if (typeof devLocation$ === "string") {
                            runtimeStore$[DEV_JSX_MODULE_LOCATION_$] = [{name: "src", path: devLocation$}] satisfies DevJsxModuleLocation[]
                        }
                        for (const key$ of Object.keys(props$)) {
                            if (key$ in {children: 1, "data-dev-jsx-module-location": 1}) continue
                            const input$ = Reflect.get(props$, key$)
                            // A form declaration keeps the actual form proxy until its field resolves it.
                            const value$ = input$
                            if (!(key$ in runtimeFields$)) {
                                runtimeStore$[key$] = value$
                                Object.defineProperty(ItemComponent$, key$, {
                                    get: () => runtimeStore$[key$],
                                    set: nextValue$ => {
                                        if (Object.is(runtimeStore$[key$], nextValue$)) return
                                        runtimeStore$[key$] = nextValue$
                                        version$++
                                        invalidateUI()
                                    },
                                    configurable: false,
                                    enumerable: true,
                                })
                                continue
                            }
                            const path$ = (value$ as { [PROXY_PATH]?: string[] } | null | undefined)?.[PROXY_PATH]
                            if (path$) {
                                boundPaths$.set(key$, path$)
                                runtimeStore$[key$] = value$
                            }
                            else if (typeof value$ === "function" && hasOwn(value$, STORE_PATH)) {
                                runtimeStore$[key$] = value$
                            } else {
                                Reflect.set(runtime$, key$, value$, runtime$)
                                bindNestedValue$(key$, Reflect.get(runtime$, key$, runtime$))
                            }
                        }
                        authoredProps$ = props$
                    }
                    storeChildren$(props$.children)
                }

                const registerCollectedItemName$ = (item$: object, explicitName$?: string, location$?: unknown) => {
                    if (!validateUniqueItemNames$) return
                    const itemName$ = explicitName$ ?? Reflect.get(item$, nameKey$)
                    if (typeof itemName$ !== "string" || !itemName$) {
                        throw new Error("Materialized form item name is required")
                    }
                    if (collectedItemNames$.has(itemName$)) {
                        const error$ = new Error(`Duplicate form item name: ${itemName$}`)
                        if (__IS_DEV__ && typeof location$ === "string") {
                            Object.defineProperty(error$, DEV_JSX_MODULE_LOCATION_$, {
                                value: [{name: "src", path: location$}] satisfies DevJsxModuleLocation[],
                            })
                        }
                        throw error$
                    }
                    collectedItemNames$.add(itemName$)
                }

                const collectItems$ = (value$: unknown, owner$: unknown): void => {
                    if (isValidElement(value$)) {
                        let itemNameRegistered$ = false
                        let element$ = value$
                        let type$ = element$.type as unknown as Record<PropertyKey, unknown>
                        let applyProps$ = type$?.[applyCollectedPropsKey$]
                        const rawProps$ = element$.props as Record<string, unknown>
                        const devLocation$ = __IS_DEV__ ? rawProps$["data-dev-jsx-module-location"] : undefined
                        if (typeof devLocation$ === "string") {
                            const props$ = {...rawProps$}
                            delete props$["data-dev-jsx-module-location"]
                            element$ = createElement(element$.type as ComponentType<any>,
                                element$.key == null ? props$ : {...props$, key: element$.key})
                        }
                        if (typeof applyProps$ !== "function" && typeof element$.type === "function" &&
                            element$.type.prototype instanceof sys_ui_f_item) {
                            const RuntimeItemClass$ = element$.type as unknown as typeof md_object & {
                                prototype: sys_ui_f_item & {render$?(): ReactNode}
                            }
                            let props$ = element$.props as Record<string, unknown>
                            const inlineName$ = props$.name$ === "-" || !props$.name$ && !props$.class_name$
                                ? crypto.randomUUID()
                                : props$.name$ || props$.class_name$
                            if (typeof inlineName$ !== "string" || !inlineName$.trim()) {
                                throw new Error(`${RuntimeItemClass$.name} has an invalid inline item name`)
                            }
                            props$ = {...props$, name$: inlineName$}
                            registerCollectedItemName$(RuntimeItemClass$, inlineName$, devLocation$)
                            itemNameRegistered$ = true
                            let materializedItem$ = form$.items$[inlineName$] as RuntimeComponent$ | undefined
                            if (materializedItem$ && materializedItem$.metadata_$ !== RuntimeItemClass$) {
                                throw new Error(`Form item ${inlineName$} is already materialized with another class`)
                            }
                            materializedItem$ ??= form$.createMaterializedItems_$(RuntimeItemClass$)[inlineName$] as RuntimeComponent$
                            type$ = materializedItem$ as unknown as Record<PropertyKey, unknown>
                            element$ = createElement(materializedItem$ as ComponentType<any>, {...props$, key: inlineName$})
                            applyProps$ = type$[applyCollectedPropsKey$]
                        }
                        if (typeof applyProps$ === "function") {
                            if (!itemNameRegistered$) registerCollectedItemName$(type$, undefined, devLocation$)
                            if (typeof devLocation$ === "string" &&
                                (type$ as {prototype?: unknown}).prototype instanceof PureComponent) {
                                ;(type$[STORE_PATH] as Record<PropertyKey, unknown>)[DEV_JSX_MODULE_LOCATION_$] =
                                    [{name: "src", path: devLocation$}] satisfies DevJsxModuleLocation[]
                            }
                            Reflect.apply(applyProps$, type$, [element$.props])
                            const collectItemJSX$ = type$[collectItemJSXKey$]
                            if (typeof collectItemJSX$ === "function") Reflect.apply(collectItemJSX$, type$, [element$])
                            Reflect.set(type$, parentKey$, owner$)
                            Reflect.set(type$, itemOrderKey$, nextCollectedItemOrder$++)
                            const props$ = element$.props as Record<string, unknown>
                            for (const key$ of Object.keys(props$)) {
                                if (key$ in {children: 1}) continue
                                const field$ = (type$ as {metadata_$?: {fields_$?: Record<string, {value_type$?: typeof md_object}>}})
                                    .metadata_$?.fields_$?.[key$]
                                if (field$ && !(field$.value_type$?.prototype instanceof sys_ui_f_item)) continue
                                collectItems$(props$[key$], type$)
                            }
                            collectItems$(props$.children, type$)
                        } else {
                            collectItems$((element$.props as {children?: unknown}).children, owner$)
                        }
                        return
                    }
                    if (Array.isArray(value$)) {
                        for (const child$ of value$) collectItems$(child$, owner$)
                        return
                    }
                    if ((typeof value$ === "function" || typeof value$ === "object" && value$ !== null) &&
                        typeof (value$ as Record<PropertyKey, unknown>)[applyCollectedPropsKey$] === "function") {
                        registerCollectedItemName$(value$ as object)
                        Reflect.set(value$ as object, parentKey$, owner$)
                        Reflect.set(value$ as object, itemOrderKey$, nextCollectedItemOrder$++)
                    }
                }

                class ItemComponent$ extends PureComponent<Props$> {
                    readonly update_$ = () => this.forceUpdate()

                    constructor(props$: Props$) {
                        super(props$)
                        applyCollectedProps$(props$)
                    }

                    componentDidMount() {
                        mountedComponents$.add(this)
                        if (runtime$ instanceof sys_ui_form) form$.publish_row_url_$()
                    }

                    componentWillUnmount() {
                        mountedComponents$.delete(this)
                        form$.listeners_$.delete(this.update_$)
                        if (!mountedComponents$.size) releaseNestedValueOwners$()
                    }

                    render() {
                        try {
                            const {props} = this
                            const [, nextAttributes$, paths$] = getProxyData(form$, props)
                            for (const [key$, path$] of boundPaths$) {
                                if (path$[0] in {row$: 1}) {
                                    paths$.delete(path$)
                                    continue
                                }
                                const value$ = getFormBinding$(form$, path$)
                                if (!Object.is(Reflect.get(runtime$, key$, runtime$), value$)) Reflect.set(runtime$, key$, value$, runtime$)
                                bindNestedValue$(key$, value$)
                                const attribute$ = getAttributeByPath(form$, path$)
                                nextAttributes$[key$] = attribute$
                                paths$.set(path$, {value$, valueString$: "" + value$, attribute$})
                            }
                            attributes$ = nextAttributes$
                            if (runtime$ instanceof sys_ui_f_field) {
                                for (const path$ of form$.choice_parameters_$(ItemComponent$ as unknown as sys_ui_f_field).dependencies$) {
                                    const value$ = getFormBinding$(form$, path$)
                                    paths$.set(path$, {value$, valueString$: "" + value$, attribute$: getAttributeByPath(form$, path$)})
                                }
                            }
                            form$.listeners_$.set(this.update_$, {paths$})
                            storeChildren$(props.children)
                            paths$.set(ItemComponent$, {value$: version$})
                            if (runtime$ instanceof sys_ui_form) {
                                if (firstItemsCollection$) {
                                    nextCollectedItemOrder$ = 0
                                    validateUniqueItemNames$ = true
                                    collectedItemNames$.clear()
                                    collectedItemNames$.add(name$)
                                    const existingItemNames$ = new Set(Object.keys(form$.items$))
                                    try {
                                        for (const key$ of Object.keys(props)) {
                                            if (key$ in {children: 1}) continue
                                            collectItems$((props as Record<string, unknown>)[key$], ItemComponent$)
                                        }
                                        collectItems$(props.children, ItemComponent$)
                                        firstItemsCollection$ = false
                                        form$.route_tabs_$?.select_$(form$.route_tabs_$.index$)
                                        // JSX data_path$ bindings are available only after collection, including auto lists.
                                        form$.row_state_$.items_ready$ = true
                                        if (!form$.has_row_target_$()) delete form$.row_state_$.request$
                                    } catch (error$) {
                                        for (const itemName$ of Object.keys(form$.items$)) {
                                            if (!existingItemNames$.has(itemName$)) delete form$.items$[itemName$]
                                        }
                                        throw error$
                                    } finally {
                                        validateUniqueItemNames$ = false
                                    }
                                }
                                return <FormRender form$={form$}/>
                            }
                            if (!runtime$.render$) throw new Error(`${RuntimeClass$.name}.render$ is required`)
                            renderDependencyPaths$ = paths$
                            try {
                                if (!(ItemComponent$ as unknown as sys_ui_f_item).class_name$) {
                                    if (form$.Form$.version$ !== undefined) paths$.set(form$.Form$, {value$: form$.Form$.version$})
                                    let parent$ = (ItemComponent$ as unknown as sys_ui_f_item).parent$
                                    while (parent$ && parent$ !== form$.Form$) {
                                        const supplier$ = parent$ as typeof parent$ & {version$: number}
                                        if (supplier$.version$ !== undefined) paths$.set(supplier$, {value$: supplier$.version$})
                                        if (parent$.class_name$) break
                                        parent$ = (parent$ as sys_ui_f_item).parent$
                                    }
                                }
                                return Reflect.apply(runtime$.render$, ItemComponent$, [])
                            } finally {
                                renderDependencyPaths$ = undefined
                            }
                        } catch (error$) {
                            console.error(error$)
                            return <RuntimeRenderError
                                error$={error$}
                                location$={runtimeStore$[DEV_JSX_MODULE_LOCATION_$] as DevJsxModuleLocation[] | undefined}
                            />
                        }
                    }
                }

                itemJSX$ = createElement(ItemComponent$ as ComponentType<any>, {key: name$})
                runtimeStore$.jsx_$ = itemJSX$

                Object.defineProperty(ItemComponent$, Reflect.ownKeys({update_$: 1})[0], {
                    value: () => {
                        version$++
                        for (const mountedComponent$ of mountedComponents$) mountedComponent$.update_$()
                        invalidateUI()
                    },
                    configurable: false,
                    enumerable: false,
                    writable: false,
                })
                Object.defineProperty(ItemComponent$, nameKey$, {
                    get: () => name$,
                    configurable: false,
                    enumerable: true,
                })

                Object.defineProperty(ItemComponent$, applyCollectedPropsKey$, {
                    value: applyCollectedProps$,
                    configurable: false,
                    enumerable: false,
                    writable: false,
                })
                Object.defineProperty(ItemComponent$, collectItemJSXKey$, {
                    value: (element$: ReactElement) => {
                        if (collectedItemJSX$) return
                        collectedItemJSX$ = true
                        itemJSX$ = cloneElement(element$, {key: name$})
                        runtimeStore$.jsx_$ = itemJSX$
                    },
                    configurable: false,
                    enumerable: false,
                    writable: false,
                })
                Object.defineProperty(ItemComponent$, parentKey$, {
                    get: () => parent$,
                    set: nextParent$ => {
                        if (parent$ === nextParent$) return
                        const previousParent$ = parent$ as {update_$?: () => void} | undefined
                        parent$ = nextParent$
                        previousParent$?.update_$?.()
                        ;(nextParent$ as {update_$?: () => void} | undefined)?.update_$?.()
                    },
                    configurable: false,
                    enumerable: false,
                })
                Object.defineProperty(ItemComponent$, childrenKey$, {
                    get: () => getItemChildren$(ItemComponent$ as unknown as Parameters<typeof getItemChildren$>[0]),
                    configurable: false,
                    enumerable: false,
                })
                Object.defineProperty(ItemComponent$, childItemsKey$, {
                    get: () => getItemChildren$(ItemComponent$ as unknown as Parameters<typeof getItemChildren$>[0]),
                    configurable: false,
                    enumerable: false,
                })
                Object.defineProperty(ItemComponent$, itemOrderKey$, {
                    get: () => itemOrder$,
                    set: value$ => itemOrder$ = value$ as number,
                    configurable: false,
                    enumerable: false,
                })
                Object.defineProperty(ItemComponent$, Reflect.ownKeys({has_explicit_prop_$: 1})[0], {
                    value: (key$: string) => !!(authoredProps$ && Object.hasOwn(authoredProps$, key$) || assignedProps$?.has(key$)),
                })
                Object.defineProperty(ItemComponent$, boundPathKey$, {
                    value: (key$: string) => boundPaths$.get(key$),
                    configurable: false,
                    enumerable: false,
                    writable: false,
                })
                Object.defineProperty(ItemComponent$, Reflect.ownKeys({depend_on_paths_$: 1})[0], {
                    value: (...paths$: unknown[]) => {
                        if (!renderDependencyPaths$) throw new Error("depend_on_paths_$ is available only while rendering a materialized item")
                        const [, , dependencies$] = getProxyData(form$, paths$)
                        for (const [path$, state$] of dependencies$) renderDependencyPaths$.set(path$, state$)
                    },
                })
                Object.defineProperty(ItemComponent$, dependOnItemVersionKey$, {
                    value: (...items$: {readonly version$: number}[]) => {
                        if (!renderDependencyPaths$) throw new Error("depend_on_item_version_$ is available only while rendering a materialized item")
                        for (const item$ of items$) {
                            if (!item$ || !Number.isSafeInteger(item$.version$) || item$.version$ < 1) {
                                throw new Error("depend_on_item_version_$ requires materialized items")
                            }
                            renderDependencyPaths$.set(item$, {value$: item$.version$})
                        }
                    },
                    configurable: false,
                    enumerable: false,
                    writable: false,
                })
                Object.defineProperty(ItemComponent$, releaseNestedValueOwnersKey$, {
                    value: releaseNestedValueOwners$,
                    configurable: false,
                    enumerable: false,
                    writable: false,
                })

                // const forwarded$ = new Set<PropertyKey>()

                for (const key$ in runtimeFields$) {
                    if (key$ === nameKey$) continue
                    Object.defineProperty(ItemComponent$, key$, {
                        get: () => {
                            const path$ = boundPaths$.get(key$)
                            if (!path$) {
                                const value$ = Reflect.get(runtime$, key$, runtime$)
                                bindNestedValue$(key$, value$)
                                return value$
                            }
                            return path$[0] in {row$: 1}
                                ? runtimeStore$[key$]
                                : getFormBinding$(form$, path$)
                        },
                        set: value$ => {
                            if (!authoredProps$ || !Object.hasOwn(authoredProps$, key$)) (assignedProps$ ??= new Set()).add(key$)
                            const nextPath$ = (value$ as { [PROXY_PATH]?: string[] } | null | undefined)?.[PROXY_PATH]
                            if (nextPath$) {
                                boundPaths$.set(key$, nextPath$)
                                runtimeStore$[key$] = value$
                                bindNestedValue$(key$, getFormBinding$(form$, nextPath$))
                                version$++
                                invalidateUI()
                                return
                            }
                            const path$ = boundPaths$.get(key$)
                            if (path$) {
                                setDataByPath(form$, path$, value$)
                                return
                            }
                            const previous$ = Reflect.get(runtime$, key$, runtime$)
                            if (typeof value$ === "function" && hasOwn(value$, STORE_PATH)) {
                                runtimeStore$[key$] = value$
                            } else Reflect.set(runtime$, key$, value$, runtime$)
                            const new$ = Reflect.get(runtime$, key$, runtime$);
                            if (!Object.is(previous$, new$)) {
                                bindNestedValue$(key$, new$)
                                version$++
                                const afterSetValue$ = runtime$.after_set_value_$
                                if (afterSetValue$) Reflect.apply(afterSetValue$, ItemComponent$, [key$, previous$, new$])

                                invalidateUI()
                            }
                        },
                        configurable: false,
                        enumerable: true,
                    })
                }

                Object.defineProperty(ItemComponent$, Reflect.ownKeys({version$: 1})[0], {
                    get: () => version$,
                    configurable: false,
                    enumerable: false,
                })

                const sources$: object[] = [RuntimeClass$.prototype]
                if (runtime$ instanceof sys_ui_f_item) {
                    while (sources$.at(-1) !== sys_ui_f_item.prototype) sources$.push(Object.getPrototypeOf(sources$.at(-1)!))
                }
                for (const source$ of sources$) for (const key$ of Reflect.ownKeys(source$)) {
                    if (typeof key$ !== "string" || key$ in {constructor: 1, render$: 1, metadata_$: 1} ||
                        key$ in runtimeFields$ || Object.hasOwn(ItemComponent$, key$)) continue
                    const descriptor$ = Object.getOwnPropertyDescriptor(source$, key$)
                    if (!descriptor$) continue
                    if (descriptor$.get || descriptor$.set) {
                        Object.defineProperty(ItemComponent$, key$, {
                            get: descriptor$.get ? () => Reflect.apply(descriptor$.get!, ItemComponent$, []) : undefined,
                            set: descriptor$.set ? value$ => Reflect.apply(descriptor$.set!, ItemComponent$, [value$]) : undefined,
                            configurable: false,
                            enumerable: descriptor$.enumerable,
                        })
                    } else if (typeof descriptor$.value === "function") {
                        Object.defineProperty(ItemComponent$, key$, {
                            value: (...args$: unknown[]) => Reflect.apply(descriptor$.value, ItemComponent$, args$),
                            configurable: false,
                            enumerable: descriptor$.enumerable,
                            writable: false,
                        })
                    }
                }

                Object.defineProperty(ItemComponent$, STORE_PATH, {
                    get: () => runtimeStore$,
                    configurable: false,
                    enumerable: false,
                })

                Object.defineProperties(ItemComponent$, {
                    form$: {value: form$, configurable: false, enumerable: false, writable: false},
                    attributes$: {get: () => attributes$, configurable: false, enumerable: false},
                    coverRef$: {value: coverRef$, configurable: false, enumerable: false, writable: false},
                    elementRef$: {value: elementRef$, configurable: false, enumerable: false, writable: false},
                    set_cover_element_$: {value: (element$: HTMLElement | null) => coverRef$.current = element$, configurable: false, enumerable: false, writable: false},
                    set_element_$: {value: (element$: HTMLElement | null) => elementRef$.current = element$, configurable: false, enumerable: false, writable: false},
                })

                Object.defineProperty(ItemComponent$, Reflect.ownKeys({path$: 1})[0], {
                    get: () => itemPath$,
                    configurable: false,
                    enumerable: false,
                })
                if (runtime$ instanceof sys_ui_f_tree) {
                    Object.defineProperty(ItemComponent$, Reflect.ownKeys({rowPath_$: 1})[0], {
                        get: () => (form$.path_$ as any).row$,
                        configurable: false,
                        enumerable: false,
                    })
                }
                Object.defineProperty(ItemComponent$, Reflect.ownKeys({metadata_$: 1})[0], {
                    get: () => runtime$.metadata_$,
                    configurable: false,
                    enumerable: false,
                })

                const component$ = ItemComponent$ as typeof ItemComponent$ & RuntimeItem$ & { readonly path$: Path$ }
                target$[name$] = component$
                if (addToItems$) form$.items$[name$] = component$
                return component$
            },
            set: () => false,
        })
    }
    createItems_$: CreateRuntimeFormItems = (Component, addToItems = true) => {
        // Current UI classes render their instance. Legacy classes with a static
        // React renderer still use RuntimeItem below.
        if (isSubtype$(Component, sys_ui_f_item) && typeof (Component as {render$?: unknown}).render$ !== "function")
            return this.createMaterializedItems_$<typeof sys_ui_f_item>(Component, addToItems)
        const constructor = this;
        return new Proxy({}, {
            get(target, p: string): any {
                // const FormItemClass = (Component as any).FormItem$ || FormItem;
                const item = new RuntimeItem(constructor, Component, p).proxyItem$
                if (addToItems) constructor.items$[p] = item;
                return item;
            },
            set: () => false
        });
    }
    declare Form$: RuntimeFormRoot$
    readonly set_layout_element_$ = (element$: HTMLElement | null) => {
        const next = element$ ?? undefined
        if (this.layout_states_$.element$ === next) return
        if (!next && this.layout_states_$.element$ && this.layout_states_$.rect$ && !this.layout_states_$.maximized$) {
            const rect$ = this.layout_states_$.element$.getBoundingClientRect()
            if (rect$.width && rect$.height) Object.assign(this.layout_states_$.rect$, {
                left$: rect$.left,
                top$: rect$.top,
                width$: rect$.width,
                height$: rect$.height,
            })
        }
        this.layout_states_$.element$ = next
    }
    readonly set_active_item_$ = (item$: RuntimeItem<any> | undefined) => {
        const previous$ = this.layout_states_$.active_item$
        if (item$) this.layout_states_$.last_active_item$ = item$
        if (previous$ === item$) return
        this.layout_states_$.active_item$ = item$
        for (const changed$ of [previous$, item$]) {
            const update$ = (changed$ as RuntimeItem<any> & {update_$?: () => void} | undefined)?.update_$
            if (update$) update$()
            else changed$?.setState$?.((value$: number) => value$ + 1)
        }
    }
    /** Traverse the materialized form in declaration order. Grid columns belong to their table's own keyboard scope. */
    readonly focus_adjacent_item_$ = (source$: sys_ui_f_item, step$: number, skipOnInput$ = false) => {
        type FocusItem = sys_ui_f_item & RuntimeItem<any> & {child_items_$?: readonly FocusItem[]; skip_on_input$?: boolean}
        const items$: FocusItem[] = []
        const collect$ = (parent$: FocusItem) => {
            for (const child$ of parent$.child_items_$ ?? []) {
                if (child$.visible$ === false || child$.enabled$ === false) continue
                const el$ = child$.elementRef$?.current
                if (el$ && !el$.matches(":disabled") && el$.tabIndex >= 0 && el$.getClientRects().length &&
                    uiElementExposed$(el$) && (child$ === source$ || !skipOnInput$ || !skipOnDataEntry$(child$))) items$.push(child$)
                if (!(child$.metadata_$ === sys_ui_f_tree || child$.metadata_$?.prototype instanceof sys_ui_f_tree)) collect$(child$)
            }
        }
        collect$(this.Form$ as unknown as FocusItem)
        const index$ = items$.findIndex(item$ => item$ === source$)
        if (index$ < 0 || items$.length < 2) return false
        const next$ = items$[(index$ + step$ + items$.length) % items$.length]
        next$.elementRef$.current?.focus()
        return true
    }
    readonly field_enter_$ = (source$: sys_ui_f_field_input) => {
        if ((this.opening_enter_key_behavior_$ ?? this.Form$.enter_key_behavior$) === ui_enum_enter_key_behavior_type.control_navigation$)
            return this.focus_adjacent_item_$(source$, 1, true)
        const buttons$ = new Set<sys_ui_f_button>()
        for (const item$ of Object.values(this.items$) as sys_ui_f_item[]) {
            if (item$.metadata_$ === sys_ui_f_group_command_bar || item$.metadata_$?.prototype instanceof sys_ui_f_group_command_bar) {
                const bar$ = item$ as sys_ui_f_group_command_bar
                if (bar$.visible$ !== false && bar$.enabled$ !== false)
                    for (const button$ of bar$.interaction_$?.get_buttons_$() ?? []) buttons$.add(button$)
            } else if (item$.metadata_$ === sys_ui_f_button || item$.metadata_$?.prototype instanceof sys_ui_f_button)
                buttons$.add(item$ as sys_ui_f_button)
        }
        for (const button$ of buttons$) {
            const el$ = (button$ as sys_ui_f_button & RuntimeItem<any>).elementRef$?.current
            if (!button$.default_button$ || !el$?.getClientRects().length || !uiElementExposed$(el$) || button$.resolve_activation_$?.()?.disabled !== false) continue
            void button$.activate_button_$?.()
            return true
        }
        return this.focus_adjacent_item_$(source$, 1, true)
    }
    readonly reveal_item_pages_$ = (item$: sys_ui_f_item | undefined) => {
        let ancestor$ = item$ as {readonly metadata_$?: typeof sys_ui_f_item, readonly parent$?: unknown} | undefined
        while (ancestor$) {
            if (ancestor$.metadata_$ === sys_ui_f_group_page || ancestor$.metadata_$?.prototype instanceof sys_ui_f_group_page) {
                ;(ancestor$ as unknown as sys_ui_f_group_page).active$ = true
            }
            ancestor$ = ancestor$.parent$ as typeof ancestor$
        }
    }
    readonly init_focus_$ = (parent$?: sys_ui_f_item) => {
        const pendingTable$ = this.fill_check_state_$.pending_table_focus_$?.table$
        if (pendingTable$) {
            for (let ancestor$: unknown = pendingTable$; ancestor$; ancestor$ = (ancestor$ as {readonly parent$?: unknown}).parent$) {
                if (!parent$ || ancestor$ === parent$) return
            }
        }
        type FocusItem$ = sys_ui_f_item & RuntimeItem<any> & {
            readonly child_items_$: readonly FocusItem$[]
            readonly default_item$?: unknown
            readonly form$?: RuntimeForm<any>
            readonly metadata_$?: typeof sys_ui_f_item
            readonly elementRef$?: {current: HTMLElement | null}
            readonly coverRef$?: {current: HTMLElement | null}
        }
        const root$ = (parent$ ?? this.Form$) as unknown as FocusItem$
        const items$: FocusItem$[] = []
        const collect$ = (item$: FocusItem$) => {
            for (const child$ of item$.child_items_$ ?? []) {
                items$.push(child$)
                collect$(child$)
            }
        }
        collect$(root$)
        const itemSet$ = new Set(items$)
        const itemIsAvailable$ = (item$: FocusItem$) => {
            let current$: FocusItem$ | undefined = item$
            while (current$ && current$ !== this.Form$ as unknown) {
                if (current$.visible$ === false) return false
                current$ = current$.parent$ as FocusItem$ | undefined
            }
            return true
        }
        const itemHasFocusTarget$ = (item$: FocusItem$ | undefined, requested$ = false) => {
            if (!item$ || !itemIsAvailable$(item$)) return false
            const element$ = item$.elementRef$?.current
            return !!element$ && (requested$ || !!element$.getClientRects().length && uiElementExposed$(element$)) && !element$.matches(":disabled") && element$.tabIndex >= 0 &&
                !element$.hasAttribute("data-skip-form-auto-focus")
        }
        const acceptsEntry$ = (item$: FocusItem$) => itemHasFocusTarget$(item$) && !skipOnDataEntry$(item$)
        const itemHasAutoFocus$ = (item$: FocusItem$) => itemHasFocusTarget$(item$) &&
            item$.elementRef$?.current?.hasAttribute("autofocus") === true
        const restored$ = this.layout_states_$.last_active_item$ as unknown as FocusItem$ | undefined
        const restoredAvailable$ = restored$ && itemSet$.has(restored$) && itemIsAvailable$(restored$) &&
            (itemHasFocusTarget$(restored$) || !!restored$.coverRef$?.current?.getClientRects().length && uiElementExposed$(restored$.coverRef$.current))
        const target$ = parent$ && itemHasFocusTarget$(root$, true) ? root$ : restoredAvailable$ ? restored$ :
            items$.find(item$ => item$.default_item$ === true && itemHasFocusTarget$(item$)) ??
            (!parent$ && itemSet$.has(this.main_field_$ as FocusItem$) && acceptsEntry$(this.main_field_$ as FocusItem$)
                ? this.main_field_$ as FocusItem$
                : items$.find(itemHasAutoFocus$) ?? items$.find(acceptsEntry$) ?? items$.find(item$ => itemHasFocusTarget$(item$)))

        // Page activation must restore the requested field, not the page's first input.
        if (target$) this.layout_states_$.last_active_item$ = target$
        this.reveal_item_pages_$(target$)

        requestAnimationFrame(() => {
            if (this.lifetime_signal_$.aborted || !gAllOpenForms.has(this)) return
            const element$ = target$?.elementRef$?.current
            const focusTarget$ = element$ && itemHasFocusTarget$(target$) && element$.getClientRects().length ? element$ : undefined
            const fallback$ = target$?.coverRef$?.current ??
                (parent$ ? (parent$ as FocusItem$).coverRef$?.current : this.layout_states_$.element$)
            this.set_active_item_$((target$ ?? parent$) as RuntimeItem<any> | undefined)
            const nextFocus$ = focusTarget$ ?? fallback$
            if (nextFocus$ && uiElementExposed$(nextFocus$)) nextFocus$.focus({preventScroll: true})
        })
    }
    private readonly before_close_event_$ = (exit$: boolean) => {
        const event$ = {
            item$: this.Form$,
            cancel$: false,
            exit$,
            warning_text$: "",
            standard_processing$: true,
        }
        this.Form$.on_before_close$?.(event$)
        return event$
    }
    readonly before_close_$ = (exit$ = false) => {
        if (!gAllOpenForms.has(this)) return true
        const event$ = this.before_close_event_$(exit$)
        if (event$.cancel$) return false
        return !(exit$ && event$.standard_processing$ && this.modified$)
    }
    declare accept_dialog_$?: () => Promise<boolean>
    readonly request_close_$ = (result?: unknown, options$: RuntimeFormCloseRequestOptions = {}) => {
        if (!gAllOpenForms.has(this) || options$.signal$?.aborted) return Promise.resolve(false)
        if (this.layout_states_$.close_request$) return this.layout_states_$.close_request$
        const controller$ = new AbortController()
        let confirmation$: UiQueryInteraction$ | undefined
        const operation$: UiFormCloseOperation$ = {
            owner$: this, signal$: controller$.signal,
            get_confirmation_$: () => !controller$.signal.aborted && !confirmation$?.form$.lifetime_signal_$.aborted
                ? confirmation$ : undefined,
        }
        this.lifetime_$.close_operation$ = operation$
        const cancel$ = () => controller$.abort()
        options$.signal$?.addEventListener("abort", cancel$, {once: true})
        const removeDispose$ = this.on_dispose_$(cancel$)
        const current$ = () => !controller$.signal.aborted && this.lifetime_$.close_operation$ === operation$ && gAllOpenForms.has(this)
        const editor$ = options$.confirm_choice_draft$ && !options$.discard_changes$ && !options$.exit$
            ? this.layout_states_$.active_item$ : undefined
        const draft$ = editor$?.choice_draft_$?.()
        const request$ = (async () => {
            draft$?.suspend_$()
            const deactivated$ = options$.discard_changes$ ? undefined : await this.finish_input_validation_$(draft$ ? editor$ : undefined)
            if (!current$() || deactivated$ === false || draft$ && !draft$.current_$()) return false
            const exit$ = options$.exit$ === true
            const event$ = this.before_close_event_$(exit$)
            if (event$.cancel$) return false
            if (event$.standard_processing$ && (draft$ || this.modified$) && !options$.discard_changes$) {
                if (exit$) return false
                const question$ = draft$
                    ? `No value was selected for “${draft$.caption$}”. Close without saving your changes?`
                    : "Save changes before closing the form?"
                const buttons$ = draft$ ? new RuntimeAttrTable<value_list_item_any>([
                    {presentation$: "Keep editing", value$: ui_enum_dialog_return_code.cancel$},
                    {presentation$: "Discard changes", value$: ui_enum_dialog_return_code.no$},
                ]) : ui_enum_question_dialog_mode.yes_no_cancel$
                const answer$ = await doQueryBox$(
                    [event$.warning_text$, question$].filter(Boolean).join("\n\n"),
                    buttons$,
                    0,
                    draft$ ? ui_enum_dialog_return_code.cancel$ : ui_enum_dialog_return_code.yes$,
                    "Unsaved changes",
                    undefined,
                    {
                        owner$: this,
                        window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
                        view_mode$: ui_enum_form_view_mode.floating$,
                        close_operation_$: operation$,
                        on_query_ready_$: interaction$ => { if (current$()) confirmation$ = interaction$ },
                    },
                )
                if (!current$()) return false
                if (draft$ && (answer$ !== ui_enum_dialog_return_code.no$ || !draft$.current_$())) return false
                if (answer$ === ui_enum_dialog_return_code.cancel$ || answer$ === undefined) return false
                if (answer$ === ui_enum_dialog_return_code.yes$) {
                    const main$ = (this.parameters$ as RuntimeFormParameters<T> & {main$?: md_object}).main$
                    if (this.accept_dialog_$) return this.accept_dialog_$()
                    if (main$) return this.accept_$(main$)
                    await doQueryBox$(
                        "This form has no standard save target.",
                        ui_enum_question_dialog_mode.ok$,
                        0,
                        undefined,
                        "Save unavailable",
                        undefined,
                        {
                            owner$: this,
                            window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
                            view_mode$: ui_enum_form_view_mode.floating$,
                        },
                    )
                    return false
                } else if (answer$ !== ui_enum_dialog_return_code.no$) return false
            }
            if (!current$()) return false
            return this.close$(result, {...options$, skip_before_close$: true})
        })().finally(() => {
            removeDispose$()
            options$.signal$?.removeEventListener("abort", cancel$)
            controller$.abort()
            if (this.lifetime_$.close_operation$ === operation$) this.lifetime_$.close_operation$ = undefined
            if (this.layout_states_$.close_request$ === request$) this.layout_states_$.close_request$ = undefined
            if (draft$ && gAllOpenForms.has(this) && !this.lifetime_signal_$.aborted) draft$.resume_$()
        })
        this.layout_states_$.close_request$ = request$
        return request$
    }
    private readonly submit_$ = (close$: boolean, result$?: md_object, status$?: ObjectStatusAction$, options$?: Pick<PersistentWriteOptions$, "params$">) => {
        if (this.fill_check_state_$.accept_request$) return this.fill_check_state_$.accept_status$ === status$
            ? this.fill_check_state_$.accept_request$ : Promise.resolve(false)
        const request$ = (async () => {
            const current$ = () => !this.lifetime_signal_$.aborted && gAllOpenForms.has(this)
            if (!current$()) return false
            const parameters$ = this.parameters$ as Sys_ui_form_parameters
            const value$ = result$ ?? parameters$.main$
            if (!value$) throw new Error("Accepted form value is unavailable")
            if (this.write_capability_$() && (this.Form$.read_only$ || parameters$.read_only$)) return false
            try {
                // The requested action precedes changeObjectStatus$. A plain Save preserves the posting state.
                const auto$ = this.Form$.auto_fill_check$
                const check$ = auto$ !== false && (status$ ? status$ === "post" :
                    !(value$ instanceof md_persistent) || !postingField$(value$.metadata_$) || objectPosted$(value$))
                if (check$ && auto$ === true) {
                    if (!await this.check_filling_$() || !current$()) return false
                } else {
                    const deactivated$ = await this.finish_input_validation_$()
                    if (deactivated$ === false || !current$()) return false
                    if (check$) {
                        const messages$: RuntimeFormFillCheckMessage[] = []
                        this.append_required_errors_$(messages$, value$)
                        if (messages$.length || this.fill_check_state_$.messages$.length) this.replace_fill_check_messages_$(messages$)
                        if (messages$.length) {
                            this.select_fill_check_message_$(0)
                            return false
                        }
                    }
                }
                const revision$ = this.lifetime_$.modified_revision$
                if (value$ instanceof md_persistent && parameters$.before_accept$ && !this.embedded_object_$) {
                    const write$ = savedObject$(value$) ? TypeCapability.edit : TypeCapability.create
                    const bit$ = status$ === "post" ? TypeCapability.post : status$ === "unpost" ? TypeCapability.unpost : status$ ? TypeCapability.mark : write$
                    const required$ = bit$ | (!savedObject$(value$) || this.modified$ ? write$ : 0)
                    if (!allowsAction$(this,{type$: value$.metadata_$.code$, mask$: required$, object$: value$})) return false
                }
                const mode$ = value$ instanceof md_persistent && !this.embedded_object_$ ? documentWriteMode$(value$, status$) : undefined
                const restore$ = status$ && value$ instanceof md_persistent ? changeObjectStatus$(value$, status$) : undefined
                let beforeAcceptResult$
                try {
                    beforeAcceptResult$ = await parameters$.before_accept$?.(value$, this, mode$ ? {...options$, document_write_mode$: mode$} : options$)
                    if (beforeAcceptResult$ === false) restore$?.()
                } catch (error$) {
                    restore$?.()
                    throw error$
                } finally {
                    if (value$ instanceof md_persistent) this.invalidate_form_items_$()
                    invalidateUI()
                }
                if (!current$() || beforeAcceptResult$ === false) return false
                if (beforeAcceptResult$ && typeof beforeAcceptResult$ === "object" &&
                    Reflect.ownKeys(beforeAcceptResult$).some(key$ => key$ in {messages$: 1})) {
                    this.show_operation_messages_$((beforeAcceptResult$ as Sys_ui_operation_result).messages$)
                }
                if (!current$() || this.lifetime_$.modified_revision$ !== revision$) return false
            } catch (error$) {
                if (!current$()) return false
                const operationMessages$ = error$ && typeof error$ === "object" &&
                    Reflect.ownKeys(error$).some(key$ => key$ in {operation_messages_$: 1})
                    ? (error$ as Sys_ui_operation_error).operation_messages_$ : undefined
                if (operationMessages$) {
                    this.show_operation_messages_$(operationMessages$)
                    return false
                }
                const message$ = error$ instanceof Error ? error$.message : String(error$)
                await doQueryBox$(message$, ui_enum_question_dialog_mode.ok$, 0, undefined, "Save error", undefined, {
                    owner$: this,
                    window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
                    view_mode$: ui_enum_form_view_mode.floating$,
                })
                return false
            }
            this.modified$ = false
            return close$ || parameters$.close_on_save_$ ? this.close$(value$, {skip_before_close$: true}) : true
        })().finally(() => {
            if (this.fill_check_state_$.accept_request$ === request$) {
                this.fill_check_state_$.accept_request$ = undefined
                this.fill_check_state_$.accept_status$ = undefined
            }
        })
        this.fill_check_state_$.accept_status$ = status$
        this.fill_check_state_$.accept_request$ = request$
        return request$
    }
    readonly accept_$ = (result$?: md_object, options$?: Pick<PersistentWriteOptions$, "params$">) => this.submit_$(true, result$, undefined, options$)
    readonly save_$ = (result$?: md_object, options$?: Pick<PersistentWriteOptions$, "params$">) => this.submit_$(false, result$, undefined, options$)
    /** Confirm each owned draft before removing a workspace tab and its children. */
    readonly request_close_tree_$ = async () => {
        const forms$ = [...collectClosingForms$(this)]
        if (forms$.some(form$ => form$.layout_states_$.close_request$ || form$.fill_check_state_$.accept_request$)) return false
        for (const form$ of forms$.reverse()) {
            if (form$.lifetime_signal_$.aborted) continue
            if (collectClosingForms$(form$).size > 1 || !await form$.request_close_$(undefined, {confirm_choice_draft$: form$ === this})) return false
        }
        return true
    }
    readonly close$ = (result?: unknown, options$: RuntimeFormCloseOptions = {}) => {
        if (!gAllOpenForms.has(this)) return false
        const exit$ = options$.exit$ === true
        if (!options$.skip_before_close$ && !exit$ && this.modified$) {
            void this.request_close_$(result, options$)
            return false
        }
        if (!options$.skip_before_close$ && !this.before_close_$(exit$)) return false
        if (result === undefined && (this.parameters$ as Sys_ui_form_parameters).before_discard_$?.() === false) return false
        const closing = collectClosingForms$(this)
        const managers = new Set<RuntimeForm<any> & { forms_removed$(forms: ReadonlySet<RuntimeForm<any>>): void }>()
        const retainedOwners$ = new Set(Array.from(closing, form => form.owner_form_$)
            .filter((owner): owner is RuntimeForm<any> => !!owner && !closing.has(owner)))
        for (const form of closing) {
            const manager = form.layout_states_$.manager$ as RuntimeForm<any> & { forms_removed$(forms: ReadonlySet<RuntimeForm<any>>): void } | undefined
            if (manager && manager !== form) managers.add(manager)
            gAllOpenForms.delete(form)
            form.layout_states_$.element$ = undefined
        }
        let closeError$: unknown
        for (const form of closing) {
            form.lifetime_$.controller$.abort()
            for (const item$ of form.pending_input_departures_$.keys()) form.track_input_departure_$(item$, false)
            for (const dispose$ of form.lifetime_$.disposers$) {
                try { dispose$() } catch (error$) { closeError$ ??= error$ }
            }
            form.lifetime_$.disposers$.clear()
        }
        retainedOwners$.forEach(owner$ => owner$.notify_modified_tree_$())
        for (const manager of managers) {
            if (gAllOpenForms.has(manager)) manager.forms_removed$(closing)
        }
        for (const form of [...closing].reverse()) {
            try {
                form.Form$.on_close$?.({item$: form.Form$, exit$})
            } catch (error$) {
                closeError$ ??= error$
            }
        }
        for (const form of closing) {
            form.map_resources_$.google_maps_$?.dispose_$()
            for (const item$ of Object.values(form.items$) as {release_nested_value_owners_$?(): void}[]) {
                item$.release_nested_value_owners_$?.()
            }
        }
        for (const form of closing) form.resolveClose_$(form === this ? result : undefined)
        invalidateUI()
        if (closeError$) throw closeError$
        return true
    }

}

export class RuntimeItem<T extends any> {
    declare form$: RuntimeForm<any>
    declare render_function$: ComponentType<any>
    declare materialized_ui_item$?: md_object
    declare proxyItem$: any
    declare itemStore$: {jsx_$: ReactElement}
    declare parent$?: unknown
    declare item_order_$?: number
    declare itemPath$: any;
    declare name$: string;
    declare props$: sys_ui_f_item & { style: any };
    declare setState$: any // for rendered only
    declare attributes$: any//
    version$ = 1;
    rerenderCount$ = 0;
    coverRef$ = createRef<HTMLElement>()
    elementRef$ = createRef<HTMLElement>()
    readonly set_cover_element_$ = (element$: HTMLElement | null) => {
        this.coverRef$.current = element$
    }
    readonly set_element_$ = (element$: HTMLElement | null) => {
        this.elementRef$.current = element$
    }
    declare contains_element_$?: (element$: HTMLElement) => boolean
    declare choice_draft_$?: () => {
        caption$: string
        current_$(): boolean
        suspend_$(): void
        resume_$(): void
    } | undefined
    declare try_deactivate_$?: () => boolean | Promise<boolean>
    declare depend_on_paths_$: (...paths$: unknown[]) => void
    declare depend_on_item_version_$: (...items$: {readonly version$: number}[]) => void
    declare release_nested_value_owners_$: () => void
    declare has_explicit_prop_$?: (key$: string) => boolean

    declare reset$: () => void

    constructor(form$: RuntimeForm<any>, render_function$: RuntimeFormItem<any>, name$: string) {
        const this$ = this
        let collectedItemJSX$ = false
        if (isSubtype$(render_function$, md_object)) {
            this$.materialized_ui_item$ = render_function$.adjust_value$()
            render_function$ = render_function$.render$
        }
        this$.form$ = form$;
        this$.render_function$ = render_function$

        this$.name$ = name$;
        this$.itemPath$ = form$.path_$.control_items_$[name$]
        const setInitProps = (initProps: any) => {
            const {autoDataVersions$ = {}, ...defaults$} = (render_function$ as any).defaults$ || {};
            // if (materialized_ui_item$ !== render_function$) defaults$.UiElement$ = render_function$;
            const path$ = this$.itemPath$;
            for (const addDataVersionKey$ in autoDataVersions$) {
                if (initProps[addDataVersionKey$]) defaults$[addDataVersionKey$ + "--version"] = path$[addDataVersionKey$][autoDataVersions$[addDataVersionKey$]]
            }
            this$.props$ = {...defaults$, ...initProps}

        }

        this$.proxyItem$ = new Proxy(render_function$, {
            apply(render_function$, thisArg, [initProps]: any[]) {
                let {materialized_ui_item$, name$, itemPath$: path$, form$, props$} = this$

                const rerenderItem$ = useState(0)[1]
                this$.rerenderCount$++
                if (this$.setState$ !== rerenderItem$) {
                    if (this$.setState$) {
                        // throw new Error("multiple items")
                    }
                    this$.setState$ = rerenderItem$;
                    this$.reset$?.();
                }

                if (!props$) setInitProps(initProps)
                else if (this$.rerenderCount$ === 1) setInitProps({...initProps, ...props$})
                const {version$, rerenderCount$, props$: itemProps$, proxyItem$} = this$;
                const {listeners_$} = form$
                let [newProps, attributes$, paths$] = getProxyData(form$, itemProps$);
                this$.attributes$ = attributes$
                paths$.set(this$, {value$: version$})
                listeners_$.set(rerenderItem$, {paths$});

                useLayoutEffect(() => () => {
                    listeners_$.delete(rerenderItem$);
                    this$.setState$ = undefined
                }, [listeners_$, rerenderItem$]);
                if (__IS_DEV__) newProps["data-rendered"] = rerenderCount$;
                if (materialized_ui_item$) {
                    const store = (materialized_ui_item$ as any)[STORE_PATH];
                    for (const key of Object.keys(store)) {
                        delete store[key];
                    }
                    assign(store, newProps);
                    newProps = materialized_ui_item$
                } else {
                    freezeAll(newProps)
                }

                return Reflect.apply(render_function$, this$, [newProps])
            },
            get(render_function$: FC, p: string | symbol, receiver: any): any {
                let {materialized_ui_item$, name$, itemPath$, form$, props$} = this$
                if (p in {name: 1, displayName: 1}) {
                    return "Controlled " + render_function$.name + "(" + name$ + ")";
                }
                if (p in {name$: 1}) {
                    return name$
                }
                if (p in {path$: 1}) {
                    return itemPath$
                }
                if (p in {rowPath$: 1}) {
                    return (form$.path_$ as any).row$
                }
                if (p in {form$: 1}) {
                    return form$
                }
                if (p === STORE_PATH) {
                    return this$.itemStore$
                }
                if (p in {apply_collected_props_$: 1}) {
                    return (nextProps$: object) => {
                        setInitProps(this$.props$ ? {...nextProps$, ...this$.props$} : nextProps$)
                    }
                }
                if (p in {collect_item_jsx_$: 1}) {
                    return (element$: ReactElement) => {
                        if (collectedItemJSX$) return
                        collectedItemJSX$ = true
                        this$.itemStore$.jsx_$ = cloneElement(element$, {key: name$})
                    }
                }
                if (p in {parent$: 1}) {
                    return this$.parent$
                }
                if (p in {children$: 1}) {
                    return getItemChildren$(this$.proxyItem$)
                }
                if (p in {child_items_$: 1}) {
                    return getItemChildren$(this$.proxyItem$)
                }
                if (p in {item_order_$: 1}) {
                    return this$.item_order_$
                }
                if (props$) {

                    const stylePart = propStylePart(p)

                    if (stylePart) {
                        p = stylePart;
                        props$ = props$.style;
                    }
                    if (props$ && hasOwn(props$, p)) {
                        let result = (props$ as any)[p];
                        const proxyPath = result?.[PROXY_PATH];
                        if (proxyPath) {
                            result = getFormBinding$(form$, proxyPath)
                        }
                        return result;
                    }
                }
                if (materialized_ui_item$ && p in materialized_ui_item$) {
                    return Reflect.get(materialized_ui_item$, p, materialized_ui_item$)
                }
                return Reflect.get(render_function$, p, receiver)
            },
            set(render_function$: FC, p: string | symbol, newValue: any, receiver: any): boolean {
                if (p in {parent$: 1}) {
                    if (this$.parent$ === newValue) return true
                    const previousParent$ = this$.parent$ as {update_$?: () => void, setState$?: (value$: (state$: number) => number) => void} | undefined
                    this$.parent$ = newValue
                    previousParent$?.update_$?.()
                    previousParent$?.setState$?.((value$: number) => value$ + 1)
                    const nextParent$ = newValue as {update_$?: () => void, setState$?: (value$: (state$: number) => number) => void} | undefined
                    nextParent$?.update_$?.()
                    nextParent$?.setState$?.((value$: number) => value$ + 1)
                    return true
                }
                if (p in {item_order_$: 1}) {
                    this$.item_order_$ = newValue
                    return true
                }
                if (!this$.props$) {
                    setInitProps({})
                }
                const {props$, name$, form$, setState$} = this$
                let oldValue;
                const stylePart = propStylePart(p)
                if (stylePart) {
                    p = "style"
                    oldValue = (props$ as any)[p]?.[stylePart];
                    newValue = oldValue === newValue ? props$.style : {...props$.style, [stylePart]: newValue};
                }
                oldValue = (props$ as any)[p];
                const proxyPath = oldValue?.[PROXY_PATH];
                let itemPropertyChanged$ = false
                if (newValue?.[PROXY_PATH]) {
                    (props$ as any)[p] = newValue
                    itemPropertyChanged$ = true
                } else if (proxyPath) {
                    oldValue = getFormBinding$(form$, proxyPath)
                    setDataByPath(form$, proxyPath, newValue);
                    newValue = getFormBinding$(form$, proxyPath)
                } else {
                    (props$ as any)[p] = newValue
                    itemPropertyChanged$ = true
                }

                if (itemPropertyChanged$) {
                    this$.version$++;
                    setState$?.((v: any) => v + 1);
                }

                if (oldValue !== newValue) {
                    invalidateUI();
                }
                return true
            }
        });
        this$.itemStore$ = {jsx_$: createElement(this$.proxyItem$, {key: name$})}

    }

}

freezeAll(RuntimeForm, RuntimeItem);

type RuntimeAppManager = RuntimeForm<any> & {
    open_form$(md: Md_form, parameters: object): Promise<unknown>
}

function openManagedForm(md: Md_form, parameters: object) {
    const manager = Array.from(gAllOpenForms).findLast((form: any) => typeof form.open_form$ === "function") as RuntimeAppManager | undefined
    if (!manager) return Promise.reject(new Error("app_manager is not open"))
    return manager.open_form$(md, parameters)
}

function RuntimeFormContent$({form$, content$}: {form$: RuntimeForm<any>, content$: ReactNode}) {
    const [, update$] = useState(0)
    useLayoutEffect(() => {
        const notify$ = () => update$(value$ => value$ + 1)
        form$.render_state_$.listeners$.add(notify$)
        // An invalidation can fail between render and subscription installation.
        if (form$.render_state_$.failed$) notify$()
        return () => {form$.render_state_$.listeners$.delete(notify$)}
    }, [form$])
    return form$.render_state_$.failed$
        ? <RuntimeRenderError error$={form$.render_state_$.error$} location$={form$.form_class_$.src_path_$
            ? [{name: "src", path: form$.form_class_$.src_path_$}] : undefined}/>
        : content$
}

export function FormLoader<T extends RuntimeFormMetadata>(md: T) {
    const FormComponent = class extends Component<RuntimeFormParameters<T>> {
        readonly form$ = new RuntimeForm(md, this.props as RuntimeFormParameters<T>)

        componentWillUnmount() {
            this.form$.close$(undefined, {skip_before_close$: true})
        }

        render() {
            return this.form$.jsx_$ as JSX.Element
        }
    }
    return {
        jsx_$: FormComponent as unknown as (props: RuntimeFormParameters<T>) => JSX.Element,
        open_$: (parameters: RuntimeFormParameters<T> = {} as RuntimeFormParameters<T>) => openManagedForm(md as Md_form, parameters),
    }
}

export function formJSX<T extends Md_form>(form: T) {
    return form.jsx_$ as (props: RuntimeFormParameters<T>) => JSX.Element
}
