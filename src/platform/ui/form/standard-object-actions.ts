import type {MdJsonInstance} from "src/platform/types/types"
import {errorMessage$} from "src/platform/core/utils"
import {objectIsFolder$} from "src/platform/metadata/hierarchy"
import {parseShortcut$} from "src/platform/ui/common/shortcut"
import {sys_ui_form_command, sys_ui_shortcut} from "src/platform/ui/model/ui-items"
import {ui_enum_dialog_return_code, ui_enum_form_view_mode, ui_enum_form_window_open_lock_mode, ui_enum_question_dialog_mode} from "src/platform/ui/model/ui-enums"
import {doQueryBox$} from "src/platform/ui/form/system-forms"
import {md_catalog, md_document, type md_object_with_empty, type md_persistent, type Md_catalog, type Md_document} from "src/platform/metadata/metadata"
import {ObjectCharacteristicValuesDraft$} from "src/platform/runtime/characteristic-object-runtime"
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms"

type CommandOptions$<Item extends object> = Omit<MdJsonInstance<sys_ui_form_command<Item>>, keyof md_object_with_empty | "title$" | "action$">

export function formCommand$<Item extends object = object>(title$: string, action$: sys_ui_form_command<Item>["action$"], options$?: CommandOptions$<Item>) {
    const Command$ = sys_ui_form_command<Item>
    return Command$.adjust_value$({...options$, title$, action$})
}

export function standardObjectCommand$(title$: string, action$: (() => unknown) | undefined, shortcut$?: string, menu$ = false) {
    return formCommand$(title$, action$, {
        only_in_all_actions$: menu$,
        ...(shortcut$ ? {shortcut$: sys_ui_shortcut.adjust_value$(parseShortcut$(shortcut$))} : {}),
    })
}

export async function confirmObjectAction$(owner$: unknown, text$: string, title$: string) {
    const answer$ = await doQueryBox$(text$, ui_enum_question_dialog_mode.yes_no$, 0, ui_enum_dialog_return_code.no$, title$, undefined,
        {owner$, window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$, view_mode$: ui_enum_form_view_mode.floating$})
    return answer$ === ui_enum_dialog_return_code.yes$
}

export async function withObjectCommandErrors$<Result>(owner$: unknown, action$: () => Promise<Result>, title$ = "Object command") {
    try { return await action$() }
    catch (error$) {
        await doQueryBox$(errorMessage$(error$), ui_enum_question_dialog_mode.ok$, 0, undefined, title$, undefined,
            {owner$, window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$, view_mode$: ui_enum_form_view_mode.floating$})
        return false
    }
}

export function persistentEditorParameters$(object$: md_persistent, owner$: unknown) {
    const characteristics$ = (object$ instanceof md_catalog && !objectIsFolder$(object$) || object$ instanceof md_document) &&
        (object$.metadata_$ as Md_catalog | Md_document).characteristic_columns$
        ? new ObjectCharacteristicValuesDraft$(object$) : undefined
    return {
        main$: object$, owner$, window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$, view_mode$: ui_enum_form_view_mode.floating$,
        object_characteristics_$: characteristics$,
        before_accept$: (value$, form$, options$) => {
            if (value$ !== object$) throw new Error("Persistent editor draft identity changed")
            if (characteristics$ && !form$?.lifetime_signal_$) throw new Error("Characteristic editor occurrence is unavailable")
            return object$.write_$({...options$, characteristics$: characteristics$?.write_$(form$!.lifetime_signal_$!)}, "form")
        },
    } satisfies Sys_ui_form_parameters
}
