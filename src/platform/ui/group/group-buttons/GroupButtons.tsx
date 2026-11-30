import {formItemLayout$} from "src/platform/ui/group/group-usual/group-layout"
import type {sys_ui_f_group_buttons} from "src/platform/ui/model/ui-items";
import {getItemsJSX$} from "src/platform/ui/form/getItemChildren";
import type {ReactNode} from "react";
import {useInCorpMenu$} from "src/platform/ui/common/useCorpSubMenu";
import {ui_enum_button_group_representation} from "src/platform/ui/model/ui-enums";
import styles from "src/platform/ui/common/buttons.module.css";

export function CorpButtonGroup({representation$, children, item$}: {item$?: sys_ui_f_group_buttons, representation$: ui_enum_button_group_representation, children: ReactNode}) {
    const inMenu$ = useInCorpMenu$()
    if (!inMenu$ && representation$ === ui_enum_button_group_representation.compact$) {
        return <span role="group" className={[styles.compactGroup, item$?.class_name$].filter(Boolean).join(" ")} style={item$ && formItemLayout$(item$)}>{children}</span>
    }
    if (item$ && !inMenu$) return <div role="group" className={item$.class_name$ || undefined} style={formItemLayout$(item$)}>{children}</div>
    return <>{children}<div/></>
}

export function GroupButtonsJSX({item$}: {item$: sys_ui_f_group_buttons}) {
    if (item$.visible$ === false) return null
    return <CorpButtonGroup item$={item$} representation$={item$.representation$}>{getItemsJSX$(item$)}</CorpButtonGroup>
}
