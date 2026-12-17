import type {Md_form} from "typeser";
import {md_dynamic_view} from "typeser/query/dynamic-view";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import type {RuntimeForm} from "src/platform/ui/form/runtime-form";
import {Decoration} from "typeser/ui/decoration";
import {sys_ui_f_group_command_bar} from "typeser/ui-items";
import {ui_enum_table_representation} from "typeser/ui-enums";
import styles from "./feature-list.module.css";

/** Use the same standard list commands and object editor as the application navigation. */
export function featureList$(form$: Pick<RuntimeForm<Md_form>, "createMaterializedItems_$" | "set_main_item_$">,
    view$: md_dynamic_view, exercise$: string, observation$: string, tree$ = false, settingsIdentity$ = "feature-list", initialLevel$: 0 | 1 = 1) {
    const {Try$, Observe$} = form$.createMaterializedItems_$(Decoration)
    const {Commands$} = form$.createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Records$} = form$.createMaterializedItems_$(sys_ui_f_dynamic_view)
    Records$.start_grouping_at_root_$ = initialLevel$ === 0
    form$.set_main_item_$(Records$)
    return <>
        <Try$ title$={exercise$} class_name$={styles.exercise}/>
        <Observe$ title$={observation$} class_name$={styles.observation}/>
        <Commands$/>
        <Records$ settings_identity$={settingsIdentity$} data_path$={view$} read_only$ class_name$={styles.records}
            representation$={tree$ ? ui_enum_table_representation.tree$ : ui_enum_table_representation.list$}
            initial_tree_view_level$={initialLevel$}/>
    </>
}
