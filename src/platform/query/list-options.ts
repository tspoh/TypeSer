import type {ReactNode} from "react"
import {STORE_PATH} from "src/platform/core/constants"
import type {Row, Rows} from "src/platform/metadata/impl-tree"
import {attr_event, attr_scalar, md_form, registerType, sys_bool, type Md_root} from "src/platform/metadata/metadata"
import {metadataTypeRoot$} from "src/platform/metadata/impl-attr"
import {getRef$} from "src/platform/runtime/impl-ref"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import {referenceWindow$} from "src/platform/ui/form/reference-tools"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms"
import {sys_ui_f_decoration} from "src/platform/ui/model/ui-items"
import type {md_dynamic_view} from "./dynamic-view"
import type {ListOptionsDraft$, OptionsChanges$, OptionsLiteral$} from "./list-options-model"
import {q_group, q_settings_item_state, q_settings_item_view_mode, type q_group_field, type q_setting_structure_item_collection, type q_conditional_appearance_item, type q_filter, type q_filter$items} from "./query-metadata"

// Form types participate in startup metadata. The lazy module uses stable ES export names.
let renderers$: typeof import("./list-options-form")

type ValuesParams$ = Sys_ui_form_parameters & {values$: OptionsLiteral$[]; types$: readonly Md_root[]; nullable$: boolean}
export class sys_ui_list_filter_values extends md_form {
    declare parameters$: ValuesParams$
    declare static open_$: typeof md_form.open_$ & ((params$: ValuesParams$) => Promise<unknown>)
    static render_form_$(form$: FForm<typeof sys_ui_list_filter_values>) { return renderers$.renderValues(form$) }
    static spec_$ = /* @__PURE__ */ registerType(this, {staticFieldValues$: () => ({description$: "Value list"})})
}

type OptionsParams$ = Sys_ui_form_parameters & {draft$: ListOptionsDraft$; rule$?: q_conditional_appearance_item; apply$: (changes$: OptionsChanges$) => Promise<void>}
export async function openListOptions$(owner$: RuntimeForm<any>, view$: md_dynamic_view, titles$: ReadonlyMap<string,string>, apply$: OptionsParams$["apply$"], sourceHierarchy$?: boolean) {
    renderers$ = await import("./list-options-form")
    const draft$ = new renderers$.ListOptionsDraft(view$, titles$, undefined, metadataTypeRoot$(owner$.form_class_$), sourceHierarchy$)
    return sys_ui_list_options.open_$({...referenceWindow$(owner$), title$: "List settings", draft$, apply$})
}

export class AppearancePanel extends sys_ui_f_decoration {
    declare content$: () => ReactNode
    static spec_$ = /* @__PURE__ */ registerType(this, {
        instanceFields$: () => ({content$: {role: attr_event, type: null, code$: 1}}),
    })
    render$() {return this.content$()}
}

export class sys_ui_list_options extends md_form {
    static readonly hierarchyGroupId$ = "list-source-hierarchy"
    // Browser preferences scope these IDs by configuration, site, user, form and list.
    static readonly defaultFilterId$ = "33412f72-1577-4b05-8b25-d06721abae18"
    static readonly defaultAppearanceId$ = "fab89275-ec15-438b-9d80-3efec7b67ead"
    declare parameters$: OptionsParams$
    declare use_source_hierarchy$: boolean
    declare static open_$: typeof md_form.open_$ & ((params$: OptionsParams$) => Promise<unknown>)
    static render_form_$(form$: FForm<typeof sys_ui_list_options>) { return renderers$.renderOptions(form$) }
    static spec_$ = /* @__PURE__ */ registerType(this, {staticFieldValues$: () => ({description$: "List settings"}),
        instanceFields$: () => ({use_source_hierarchy$: {role: attr_scalar, type: sys_bool}})})
}

export function locked$(mode$: {ref_guid_$: string} | null | undefined) {
    return mode$?.ref_guid_$ === q_settings_item_view_mode.inaccessible$.ref_guid_$
}

/** Replace all editable levels. Only the children of a suspension wrapper may own fields. */
export function replaceListGroupingFields$(structure$: q_setting_structure_item_collection, fields$: readonly q_group_field[]) {
    const wrapper$ = [...structure$.items$].find(row$ => row$[STORE_PATH].group$?.id$ === sys_ui_list_options.hierarchyGroupId$)
    for (const row$ of structure$.items$.iterate(true)) {
        const group$ = row$[STORE_PATH].group$
        if (!group$) continue
        group$.use$ = false
        group$.group_fields$.items$.clear()
    }
    if (!fields$.length) return
    if (wrapper$) wrapper$.group$.use$ = true
    const siblings$ = wrapper$?.children ?? structure$.items$
    const owner$ = [...siblings$].find(row$ => row$[STORE_PATH].group$ &&
        row$.group$.state$?.ref_guid_$ !== q_settings_item_state.deleted_by_user$.ref_guid_$)?.group$ ??
        siblings$.addLast({group$: q_group.adjust_value$({})}).group$
    owner$.use$ = true
    owner$.state$ = getRef$(q_settings_item_state, q_settings_item_state.enabled$.ref_guid_$)
    for (const field$ of fields$) owner$.group_fields$.items$.addLast({group_field$: field$})
}

export function protectedFilterBranch$(row$: Row<q_filter$items>): boolean {
    const node$ = row$[STORE_PATH].filter_item$ ?? row$[STORE_PATH].filter_item_group$
    return locked$(node$?.view_mode$) || [...row$.children].some(protectedFilterBranch$)
}

/** Keep current form-owned predicates when a browser preference originates from an older opening. */
export function restoreProtectedListFilters$(incoming$: q_filter, current$: q_filter | undefined) {
    const roots$ = current$ ? [...current$.items$].filter(protectedFilterBranch$) : []
    for (const row$ of [...incoming$.items$].filter(protectedFilterBranch$)) row$.delete()
    function append$(row$: Row<q_filter$items>, target$: Rows<q_filter$items>) {
        const item$ = row$[STORE_PATH].filter_item$
        const added$ = item$ ? target$.addLast({filter_item$: item$}) : target$.addLast({filter_item_group$: row$.filter_item_group$})
        for (const child$ of row$.children) append$(child$, added$.children)
    }
    for (const row$ of roots$) append$(row$, incoming$.items$)
}
