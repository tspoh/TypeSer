import {isRegisterClass$, isSubtype$} from "src/platform/core/utils"
import {objectIsFolder$} from "src/platform/metadata/hierarchy"
import {useLayoutEffect, useState, useSyncExternalStore} from "react"
import {objectMarked$, objectPosted$, standardObjectType$} from "src/platform/runtime/persistent-standard-commands"
import {proxyPath$} from "src/platform/core/helpers"
import {md_enum, md_independent_info_register, md_catalog, md_persistent, md_document, md_characteristic_type_plan, md_chart_of_accounts, md_exchange_plan, type Md_root, type md_object} from "src/platform/metadata/metadata"
import {
    extendedListPresentation$,
    extendedObjectPresentation$,
    metadataPresentation$,
} from "src/platform/metadata/metadata-representations"
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms"
import {getFormBinding$} from "src/platform/ui/form/form-data-path"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"

function persistentClassFromMain$(main$: md_object | undefined): Md_root | undefined {
    const metadata$ = main$?.metadata_$ as Md_root | undefined
    return metadata$ && (isSubtype$(metadata$, md_catalog) || isSubtype$(metadata$, md_document) || isSubtype$(metadata$, md_characteristic_type_plan) || isSubtype$(metadata$, md_chart_of_accounts) || isSubtype$(metadata$, md_exchange_plan) || isSubtype$(metadata$, md_independent_info_register))
        ? metadata$
        : undefined
}

function listedPersistentClass$(form$: RuntimeForm<any>): Md_root | undefined {
    const parameters$ = form$.parameters$ as Sys_ui_form_parameters & {list_class$?: Md_root}
    const listed$ = parameters$.list_class$
    const isListed$ = (type$: Md_root) => isRegisterClass$(type$) ||
        [md_catalog, md_document, md_characteristic_type_plan, md_chart_of_accounts, md_exchange_plan, md_enum].some(base$ => isSubtype$(type$, base$))
    if (listed$ && isListed$(listed$)) return listed$
    const formClass$ = form$.form_class_$ as Md_root & {owner$?: Md_root, main_list_form$?: boolean, main_choice_form$?: boolean, main_folder_choice_form$?: boolean}
    const owner$ = formClass$.owner$
    return owner$ && (formClass$.main_list_form$ || formClass$.main_choice_form$ || formClass$.main_folder_choice_form$) &&
        isListed$(owner$)
        ? owner$
        : undefined
}

function automaticObjectFormTitle$(main$: md_object, objectClass$: Md_root): string {
    const presentation$ = extendedObjectPresentation$(objectClass$)
    if (isSubtype$(objectClass$, md_independent_info_register)) return presentation$
    const ref$ = (main$ as md_object & {ref$?: unknown}).ref$
    const newObject$ = ref$ === (objectClass$ as Md_root & {empty_value_$?: unknown}).empty_value_$
    if (newObject$) return `${presentation$} (${objectIsFolder$(main$) ? "Create group" : "Creation"})`
    const objectValuePresentation$ = String(main$)
    return isSubtype$(objectClass$, md_document)
        ? objectValuePresentation$
        : `${objectValuePresentation$} (${presentation$})`
}

export function automaticFormTitle$(form$: RuntimeForm<any>): string {
    const parameters$ = form$.parameters$ as Sys_ui_form_parameters
    const main$ = parameters$.main$
    const objectClass$ = persistentClassFromMain$(main$)
    if (main$ && objectClass$) return automaticObjectFormTitle$(main$, objectClass$)
    const listedClass$ = listedPersistentClass$(form$)
    if (listedClass$) return extendedListPresentation$(listedClass$)
    return metadataPresentation$(form$.form_class_$ as Md_root)
}

export function effectiveFormTitle$(form$: RuntimeForm<any>): string {
    const parameters$ = form$.parameters$ as Sys_ui_form_parameters
    const manualTitle$ = parameters$.title$ !== undefined ? parameters$.title$ : form$.Form$.title$ || ""
    const title$ = parameters$.title$ !== undefined || form$.Form$.auto_title$ === false
        ? manualTitle$
        : [manualTitle$, automaticFormTitle$(form$)].filter(Boolean).join(" ")
    const main$ = parameters$.main$
    const status$ = main$ instanceof md_persistent && standardObjectType$(main$.metadata_$) && !parameters$.embedded_object_$
        ? objectMarked$(main$) ? "Marked for deletion" : objectPosted$(main$) ? "Posted" : "" : ""
    const caption$ = status$ ? title$ + " · " + status$ : title$
    return form$.modified_with_descendants_$() ? `*${caption$ ? ` ${caption$}` : ""}` : caption$
}

function formTitlePaths$(form$: RuntimeForm<any>): unknown[] {
    const dataPath$ = form$.path_$ as unknown as Record<string, unknown>
    const paths$: unknown[] = [
        form$.path_$.control_items_$.Form$.title$,
        form$.path_$.control_items_$.Form$.auto_title$,
        dataPath$.description$,
        dataPath$.code$,
        dataPath$.number$,
        dataPath$.date$,
        dataPath$.posted$,
        dataPath$.is_logged$,
        dataPath$.is_deleted$,
        dataPath$.ref$,
    ]
    return paths$
}

export function useFormTitle$(form$: RuntimeForm<any>): string {
    const setVersion$ = useState(0)[1]
    useSyncExternalStore(form$.subscribe_modified_$, form$.modified_with_descendants_$)
    const paths$ = new Map()
    for (const dependency$ of formTitlePaths$(form$)) {
        const path$ = proxyPath$(dependency$)
        if (!path$) continue
        const value$ = getFormBinding$(form$, path$)
        paths$.set(path$, {value$, valueString$: String(value$), attribute$: 0})
    }
    form$.listeners_$.set(setVersion$, {paths$})
    useLayoutEffect(() => {
        setVersion$(version$ => version$ + 1)
        return () => {
            form$.listeners_$.delete(setVersion$)
        }
    }, [form$, setVersion$])
    return effectiveFormTitle$(form$)
}
