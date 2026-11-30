import {formItemLayout$} from "src/platform/ui/group/group-usual/group-layout"
import type {sys_ui_f_group_popup} from "src/platform/ui/model/ui-items";
import {CorpSubMenu} from "src/platform/ui/common/CorpSubMenu";
import type {IconifyIcon} from "@iconify/types";
import {getItemsJSX$} from "src/platform/ui/form/getItemChildren";

export function GroupPopupJSX({item$, available$}: {item$: sys_ui_f_group_popup; available$: boolean}) {
    if (!available$) return null
    return <CorpSubMenu
        className={item$.class_name$ || undefined} style={formItemLayout$(item$)}
        label$={item$.title$}
        tabIndex={item$.keyboard_focusable_$ ? 0 : undefined}
        picture$={item$.picture$?.icon$ as IconifyIcon | string | undefined}
        buttonRepresentation$={item$.representation$}
        tooltip$={item$.tooltip$}
        disabled={item$.enabled$ === false}
    >{getItemsJSX$(item$)}</CorpSubMenu>
}
