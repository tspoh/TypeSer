import {metadataFieldId$} from "src/platform/metadata/metadata"
import {fieldAppliesToObject$, objectIsFolder$, hasReferenceObjectForm$, resolveChoiceForm$, resolvePersistentObjectForm$, effectiveChoiceFoldersAndItems$, type FolderChoiceScope$} from "src/platform/metadata/hierarchy"
import {ui_enum_folders_and_items} from "src/platform/metadata/metadata"
import {changeObjectStatus$} from "src/platform/runtime/persistent-standard-commands"
import {fetchPost} from "src/platform/core/helpers"
import {identifierCaption$} from "src/platform/metadata/metadata-representations"
import {md_catalog, md_exchange_plan, md_document, md_characteristic_type_plan, md_chart_of_accounts, md_independent_info_register, type Md_object, type Md_persistent, type md_persistent, type Md_root, md_settings, md_string} from "src/platform/metadata/metadata"
import type {app_manager} from "src/platform/runtime/app-manager"
import {configurationRequestContext$} from "src/platform/runtime/configuration-version"
import {notifyChanged$} from "src/platform/runtime/data-change-notification"
import {isRef$, persistentTypeByCode$, type Ref} from "src/platform/runtime/impl-ref"
import {choicePathNames$, type ChoiceWireParameter$, type EffectiveChoiceParameter$} from "src/platform/runtime/choice-parameters"
import {getReferenceChoices$} from "src/platform/runtime/reference-choice-runtime"
import {operationResponseError$} from "src/platform/runtime/operation-messages"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import {ui_enum_form_view_mode, ui_enum_form_window_open_lock_mode} from "src/platform/ui/model/ui-enums"
import {allowsAction$, SystemCapability, TypeCapability, typeAllows$} from "src/platform/runtime/live-capabilities"
import type {RuntimeForm} from "./runtime-form"
import {persistentEditorParameters$} from "./standard-object-actions"

export type ReferenceHit = {
    target_ref: string
    source_type_id: string
    source_type: string
    source_ref: string | null
    source_key: Record<string, unknown> | null
    source_presentation: string
    source_is_deleted: boolean | null
    field_path: string
    storage_path: string[]
    leaf_type_id: string
    source_version: string
    clear_removes_value: boolean
    blocks_deletion: boolean
    recorder_ref: string | null
}
export type ReferenceTypeOption = {id: string, name: string}
export type MarkedObject = {ref: string, name: string, type: string, type_id: string, version: string,
    cycle?: boolean, status?: "ready" | "deleted" | "blocked" | "cycle" | "refused" | "changed", reason?: string}

export function referenceManager$(form$: RuntimeForm<any>) {
    const manager$ = form$.layout_states_$.manager$ as FForm<typeof app_manager> | undefined
    if (!manager$?.parameters$.classes$) throw new Error("Application manager is unavailable")
    return manager$
}

export function referenceWindow$(owner$: RuntimeForm<any>) {
    return {owner$, view_mode$: ui_enum_form_view_mode.floating$, window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$}
}

export async function referenceRequest$<T>(form$: RuntimeForm<any>, request$: Record<string, unknown>): Promise<T> {
    const root$ = referenceManager$(form$).parameters$.classes$[0]
    const response$ = await fetchPost<{ok: number, data: T}>("runtime/reference_tools", request$, configurationRequestContext$(root$))
    if (response$.ok !== 1 || !Object.hasOwn(response$,"data")) throw operationResponseError$(response$,"Reference operation failed")
    return response$.data
}

export function referenceType$(form$: RuntimeForm<any>, typeId$: string): Md_root {
    if (!/^1[0-9a-f]{4}$/.test(typeId$)) throw new Error("Invalid reference type identifier")
    const code$ = Number.parseInt(typeId$.slice(1), 16)
    const root$ = referenceManager$(form$).parameters$.classes$[0]
    const match$ = Object.values(root$.children).find(type$ => type$.code$ === code$)
        ?? (code$ >= 0x8000 ? persistentTypeByCode$(code$, type$ => type$.code$ < 0, root$) : null)
    if (!match$) throw new Error(`This type is unavailable in the application: ${typeId$}`)
    return match$
}

function referenceClass$(form$: RuntimeForm<any>, guid$: string): Md_persistent {
    const type$ = referenceType$(form$, "1" + guid$.slice(-4))
    if (!(type$.prototype instanceof md_catalog || type$.prototype instanceof md_document ||
        type$.prototype instanceof md_characteristic_type_plan || type$.prototype instanceof md_chart_of_accounts || type$.prototype instanceof md_exchange_plan)) throw new Error("The object type is unavailable in the application")
    return type$ as Md_persistent
}

export type FieldReferenceChoice$ = FolderChoiceScope$ & {
    field_choice_parameters_$: readonly EffectiveChoiceParameter$[]
    row$?: Ref<md_persistent>
    field_creation_$: {
        allowed_$(): boolean
        open_$(owner$: RuntimeForm<any>): Promise<Ref<md_persistent> | undefined>
    }
}

export async function chooseReference$(form$: RuntimeForm<any>, source$: string | Md_persistent, field$?: FieldReferenceChoice$ | FolderChoiceScope$) {
    const type$ = typeof source$ === "string" ? referenceType$(form$, source$) as Md_persistent : source$
    if (!typeAllows$(form$, {type$: type$.code$})) return
    const forms$ = referenceManager$(form$).form_class_$.standard_forms_$
    const mode$ = field$?.choice_folders_and_items$ ?? effectiveChoiceFoldersAndItems$(undefined, undefined, type$)
    const choice$ = resolveChoiceForm$(type$, mode$, forms$.sys_ui_default_list)
    const parameters$ = {...referenceWindow$(form$), list_class$: type$, choice_mode$: true, ...field$, choice_folders_and_items$: mode$}
    const chosen$ = await choice$.open_$(parameters$)
    if (isRef$(chosen$) && chosen$.metadata_$ === type$ && chosen$ !== type$.empty_value_$) return chosen$
}

async function createReference$(form$: RuntimeForm<any>, type$: Md_persistent, text$: string,
    parameters$: readonly EffectiveChoiceParameter$[], scope$: FolderChoiceScope$) {
    if (!typeAllows$(form$, {type$: type$.code$, mask$: TypeCapability.create | TypeCapability.view})) return
    const draft$ = type$.create_new_$(scope$.choice_folders_and_items$ === ui_enum_folders_and_items.folders$)
    const description$ = type$.fields_$.description$
    if (text$ && description$?.value_type$?.prototype instanceof md_string && !description$.frozen$)
        Reflect.set(draft$, description$.name$, text$)
    for (const {parameter$, values$} of parameters$) {
        const target$ = parameter$.field$
        if (!target$ || target$.root_type$ !== type$ || values$.length !== 1) continue
        const path$ = choicePathNames$(target$)
        // A filter across a reference describes its target. It cannot initialize a field on this draft.
        if (path$.length !== 1) continue
        const field$ = type$.fields_$[path$[0] as keyof typeof type$.fields_$]
        if (fieldAppliesToObject$(field$, type$, objectIsFolder$(draft$)) && !field$.frozen$ && !(field$.name$ in {ref$: 1, version$: 1, predefined_name$: 1}))
            Reflect.set(draft$, field$.name$, field$.value_type$!.adjust_value$(values$[0]))
    }
    const editor$ = resolvePersistentObjectForm$(type$, draft$, referenceManager$(form$).form_class_$.standard_forms_$)!
    const accepted$ = await editor$.open_$({...persistentEditorParameters$(draft$, form$), close_on_save_$: true})
    if (accepted$ === draft$ && isRef$(draft$.ref$) && draft$.ref$ !== type$.empty_value_$) return draft$.ref$
}

export type ReferenceFieldRequest$ = FolderChoiceScope$ & {
    row$?: Ref<md_persistent>
    text$: string
    parameters$: readonly EffectiveChoiceParameter$[]
    wire$: readonly ChoiceWireParameter$[]
    can_create_$(): boolean
    current_$(): boolean
}

export async function chooseFieldReference$(form$: RuntimeForm<any>, type$: Md_persistent, field$: ReferenceFieldRequest$, create$: boolean) {
    let created$: Ref<md_persistent> | undefined
    const creation$ = {
        allowed_$: field$.can_create_$,
        open_$: async (owner$: RuntimeForm<any>) => {
            if (!field$.can_create_$()) return
            created$ = await createReference$(owner$, type$, field$.text$, field$.parameters$, field$)
            return created$
        },
    }
    const ref$ = create$ ? await creation$.open_$(form$) : await chooseReference$(form$, type$, {
        choice_folders_and_items$: field$.choice_folders_and_items$, exclude_subtree_ref$: field$.exclude_subtree_ref$,
        row$: field$.row$, field_choice_parameters_$: field$.parameters$, field_creation_$: creation$,
    })
    if (!ref$ || !field$.current_$()) return
    if (created$ === ref$ || field$.wire$.length || field$.choice_folders_and_items$ || field$.exclude_subtree_ref$) {
        // A custom picker can return an out-of-filter row. The response also carries the saved presentation.
        const choices$ = await getReferenceChoices$(type$, "", ref$, field$.wire$, field$)
        if (!field$.current_$()) return
        if (!choices$.apply$().includes(ref$)) throw new Error(created$ === ref$
            ? "The new object was saved but is unavailable under this field’s choice filter."
            : "The selected object is unavailable under this field’s choice filter.")
    }
    return {ref$, by_adding$: ref$ === created$}
}

export function findReferencesForm$(form$: RuntimeForm<any>, target$?: string, label$?: string) {
    if (!typeAllows$(form$,{system$: SystemCapability.findReferences})) return
    return referenceManager$(form$).form_class_$.standard_forms_$.sys_ui_find_references.open_$({
        ...referenceWindow$(form$), target$: target$, target_label$: label$, read_only$: false,
    })
}

export async function openReferenceObject$(form$: RuntimeForm<any>, value$: string | import("src/platform/runtime/impl-ref").Ref<md_persistent>,
    current$: () => boolean = () => true) {
    const ref$ = typeof value$ === "string" ? referenceClass$(form$, value$).getRef$(value$) : value$
    const type$ = ref$.metadata_$ as Md_persistent
    if (!current$() || !hasReferenceObjectForm$(type$) || !typeAllows$(form$, {type$: type$.code$})) return
    const obj$ = await ref$.get_object_$()
    if (!obj$ || !current$() || form$.lifetime_signal_$.aborted || !allowsAction$(form$, {type$: type$.code$, mask$: TypeCapability.view, object$: obj$})) return
    const editor$ = resolvePersistentObjectForm$(type$, obj$, referenceManager$(form$).form_class_$.standard_forms_$)!
    return editor$.open_$({...persistentEditorParameters$(obj$,form$),read_only$: !typeAllows$(form$, {type$: type$.code$, mask$: TypeCapability.edit})})
}

export async function openSettingsRecord$(form$: RuntimeForm<any>, type$: Md_root, guid$: string) {
    const data$ = await referenceRequest$<Record<string, unknown> | null>(form$, {action: "settings", target: guid$})
    if (form$.lifetime_signal_$.aborted) return
    const fields$ = data$ && Object.fromEntries(Object.values(type$.fields_$).flatMap(field$ => {
        const key$ = String(metadataFieldId$(field$))
        return Object.hasOwn(data$,key$) ? [[field$.description$ || identifierCaption$(field$.name$),data$[key$]]] : []
    }))
    return referenceManager$(form$).form_class_$.standard_forms_$.sys_ui_reference_settings.open_$({
        ...referenceWindow$(form$), title$: type$.description$, fields$,
    })
}

export async function openReferenceSource$(form$: RuntimeForm<any>, hit$: ReferenceHit) {
    const type$ = referenceType$(form$,hit$.source_type_id)
    const forms$ = referenceManager$(form$).form_class_$.standard_forms_$
    if (hit$.recorder_ref) return openReferenceObject$(form$,hit$.recorder_ref)
    if (type$.prototype instanceof md_settings && hit$.source_ref) return openSettingsRecord$(form$,type$,hit$.source_ref)
    if (hit$.source_ref) return openReferenceObject$(form$,hit$.source_ref)
    if (!(type$.prototype instanceof md_independent_info_register)) throw new Error("Source record is unavailable")
    const key$ = await referenceRequest$<Record<string,unknown>>(form$,{action:"register_key",target:hit$.target_ref,hit:hit$})
    const register$ = type$ as typeof md_independent_info_register
    const manager$ = register$.create_record_manager_$(key$ as never,key$)
    await manager$.read_$()
    const draft$ = manager$.record_$
    const characteristic$ = register$.characteristic_editor_$?.()
    const required$ = {type$: type$.code$, mask$: TypeCapability.edit}
    const readOnly$ = form$.parameters$.read_only$ === true || !typeAllows$(form$, required$)
    return forms$.sys_ui_memory_object_properties.open_$({
        ...referenceWindow$(form$), main$:draft$, read_only$:readOnly$, write_capability_$: required$,
        characteristic_editor$:characteristic$,
        before_accept$: readOnly$ ? undefined : async value$ => {
            if (!allowsAction$(form$, required$)) return false
            if (value$ !== draft$) throw new Error("The register draft changed")
            if (characteristic$ && Reflect.get(draft$,characteristic$.value$.name$) == null) await manager$.delete_$()
            else await manager$.write_$()
            await notifyChanged$(register$)
            return true
        },
    })
}

export async function changeReferenceMark$(form$: RuntimeForm<any>, guid$: string, version$: string, mark$: boolean) {
    const obj$ = await referenceClass$(form$,guid$).getRef$(guid$).get_object_$()
    if (!obj$ || String(obj$.version$) !== version$) throw new Error("The object changed. Refresh the list.")
    changeObjectStatus$(obj$,mark$ ? "mark" : "unmark")
    await obj$.write_$()
}

export async function notifyReferenceWrite$(form$: RuntimeForm<any>, typeId$: string) {
    await notifyChanged$(referenceType$(form$,typeId$) as Md_object)
}
