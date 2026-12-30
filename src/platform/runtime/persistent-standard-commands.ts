import {fieldAppliesToObject$, objectIsFolder$} from "src/platform/metadata/hierarchy"
import {keyNames$} from "src/platform/core/key-names"
import {STORE_PATH} from "src/platform/core/constants"
import {valuesIncludingInherited} from "src/platform/core/helpers"
import {documentDay$, attr_standard, md_boolean, md_catalog, md_exchange_plan, md_characteristic_type_plan, md_chart_of_accounts, md_document, md_persistent, sys_document_write_mode, type Md_root} from "src/platform/metadata/metadata"
import {BlobValue$} from "src/platform/runtime/impl-blob"
import {isRef$, type Ref} from "src/platform/runtime/impl-ref"

export function standardObjectType$(type$: Md_root | undefined) {
    return !!type$ && [md_catalog, md_exchange_plan, md_characteristic_type_plan, md_chart_of_accounts, md_document].some(base$ => type$ === base$ || type$.prototype instanceof base$)
}

export function postingField$(type$: Md_root | undefined) {
    if (!type$ || !(type$ === md_document || type$.prototype instanceof md_document)) return
    for (const field$ of [type$.fields_$.is_logged$, type$.fields_$.posted$]) {
        if (field$ && (field$ instanceof attr_standard || field$ === type$.fields_$.posted$) &&
            (field$.value_type$ === md_boolean || field$.value_type$?.prototype instanceof md_boolean)) return field$
    }
}

export function savedObject$(object$: md_persistent) {
    return isRef$(object$.ref$) && object$.ref$ !== object$.metadata_$.empty_value_$
}

export function objectMarked$(object$: md_persistent) {
    return Reflect.get(object$, keyNames$.is_deleted$) === true
}

export function objectPosted$(object$: md_persistent) {
    const field$ = postingField$(object$.metadata_$)
    return !!field$ && Reflect.get(object$, field$.name$) === true
}

export type ObjectStatusAction$ = "post" | "unpost" | "mark" | "unmark"

export function documentWriteMode$(object$: md_persistent, action$?: ObjectStatusAction$) {
    if (!postingField$(object$.metadata_$)) return
    return action$ === "post" ? sys_document_write_mode.post$ :
        action$ === "unpost" ? sys_document_write_mode.undo$ : sys_document_write_mode.save$
}

export async function writeObjectStatus$(object$: md_persistent, action$: ObjectStatusAction$) {
    const mode$ = documentWriteMode$(object$, action$)
    if (md_persistent.writePending_$(object$) && (action$ === "post" || action$ === "unpost"))
        return object$.write_$({document_write_mode$: mode$})
    const restore$ = changeObjectStatus$(object$, action$)
    try {
        return await object$.write_$(mode$ ? {document_write_mode$: mode$} : undefined)
    } catch (error$) {
        restore$()
        throw error$
    }
}

/** A mark and its posting reversal must reach BeforeWrite in a single candidate. */
export function changeObjectStatus$(object$: md_persistent, action$: ObjectStatusAction$) {
    if (md_persistent.writePending_$(object$)) throw new Error("Another write command is in progress.")
    const posted$ = postingField$(object$.metadata_$)
    const deleted$ = object$.metadata_$.fields_$.is_deleted$
    const previousPost$ = posted$ && Reflect.get(object$, posted$.name$)
    const previousMark$ = deleted$ && Reflect.get(object$, deleted$.name$)
    if (action$ === "mark" || action$ === "unmark") {
        if (!(deleted$ instanceof attr_standard)) throw new Error("This object has no deletion mark")
        Reflect.set(object$, deleted$.name$, action$ === "mark")
        if (posted$ && action$ === "mark") Reflect.set(object$, posted$.name$, false)
    } else {
        if (!posted$) throw new Error("This document does not support posting")
        if (action$ === "post" && previousMark$) throw new Error("A document marked for deletion cannot be posted.")
        Reflect.set(object$, posted$.name$, action$ === "post")
    }
    return () => {
        if (deleted$) Reflect.set(object$, deleted$.name$, previousMark$)
        if (posted$) Reflect.set(object$, posted$.name$, previousPost$)
    }
}

export function createGroupSupported$(type$: Md_root) {
    return (type$.prototype instanceof md_catalog || type$.prototype instanceof md_characteristic_type_plan) &&
        type$.fields_$.is_group$ instanceof attr_standard && type$.fields_$.parent$ instanceof attr_standard
}

export function setCreationParent$(draft$: md_persistent, selected$: md_persistent) {
    const parent$ = Reflect.get(selected$, keyNames$.is_group$) === true ? selected$.ref$ : Reflect.get(selected$, keyNames$.parent$)
    if (parent$) Reflect.set(draft$, keyNames$.parent$, parent$)
}

export async function copyPersistentDraft$(source$: md_persistent) {
    const copy$ = source$.copy_object_$()
    const store$ = copy$[STORE_PATH] as Record<string, unknown>
    for (const name$ of Object.keys({ref$: 1, version$: 1, code$: 1, predefined_name$: 1})) delete store$[name$]
    if (source$ instanceof md_exchange_plan) {
        for (const name$ of Object.keys({sent_no$: 1, received_no$: 1, exchange_date$: 1})) delete store$[name$]
    }
    const fields$ = source$.metadata_$.fields_$
    if (fields$.is_deleted$ instanceof attr_standard) Reflect.set(copy$, keyNames$.is_deleted$, false)
    const posting$ = postingField$(source$.metadata_$)
    if (posting$) Reflect.set(copy$, posting$.name$, false)
    if (source$ instanceof md_document && fields$.date$ instanceof attr_standard) Reflect.set(copy$, keyNames$.date$, documentDay$())
    for (const field$ of valuesIncludingInherited(fields$)) {
        if (!fieldAppliesToObject$(field$, source$.metadata_$, objectIsFolder$(source$))) {
            delete store$[field$.name$]
            continue
        }
        const value$: unknown = Reflect.get(source$, field$.name$)
        if (!(value$ instanceof BlobValue$)) continue
        const bytes$ = await value$.get()
        if (!bytes$ && value$.version$ && value$.pending_data$ !== null) throw new Error("The attachment could not be copied.")
        Reflect.set(copy$, field$.name$, bytes$ ? new BlobValue$(0, undefined, 0, bytes$, value$.mime$) : undefined)
    }
    return copy$
}

export async function readPersistentObject$(object$: md_persistent) {
    if (!savedObject$(object$)) throw new Error("Save the object before rereading it.")
    const fresh$ = await (object$.ref$ as unknown as Ref<md_persistent>).get_object_$()
    if (!fresh$) throw new Error("The object is no longer available.")
    return fresh$
}

/** Preserve the identity captured by the editor, its owner and application callbacks. */
export function replacePersistentDraft$(draft$: md_persistent, fresh$: md_persistent) {
    if (draft$.metadata_$ !== fresh$.metadata_$ || draft$.ref$ !== fresh$.ref$) throw new Error("Reread returned a different object.")
    const target$ = draft$[STORE_PATH] as Record<string, unknown>
    for (const name$ of Object.keys(target$))
        if (name$ in draft$.metadata_$.fields_$ || name$ in {ref$: 1, version$: 1}) delete target$[name$]
    Object.assign(target$, fresh$[STORE_PATH])
    draft$.object_capabilities_$ = fresh$.object_capabilities_$
}
