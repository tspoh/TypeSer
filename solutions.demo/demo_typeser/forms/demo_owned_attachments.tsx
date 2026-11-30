// auto imports here:
/*<<MD*/
import {md_form, sys_include_in_interface} from "src/platform/metadata/metadata";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import {app_site, demo_attachment, demo_attachment_owner} from "../md";
import type {Ref} from "src/platform/runtime/impl-ref";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {sys_ui_f_group_command_bar} from "src/platform/ui/model/ui-items";
import {ui_enum_row_actions_show_type} from "src/platform/ui/model/ui-enums";
/*MD>>*/
// custom imports here:

import {attachmentActions$, attachmentView$} from "../attachments";
// auto code here:
/*<<MD*/
export type Form = typeof demo_owned_attachments
export class demo_owned_attachments extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({owner$: demo_attachment, render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, sites$: [app_site.app$], main_list_form$: true, code$: 2112, description$: "Attachments"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
export interface demo_owned_attachments {
    parameters$: Sys_ui_form_parameters & {attachment_owner$?: NonNullable<demo_attachment["owner$"]>}
}

function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form$
    const owner$ = demo_attachment_owner.adjust_value$(form$.parameters$.attachment_owner$)
    const view$ = attachmentView$(demo_attachment, owner$)
    const {List$} = createMaterializedItems_$(sys_ui_f_dynamic_view)
    const {Commands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    form$.set_main_item_$(List$)
    return <Form$>
        <Commands$ auto_fill$={!owner$} hide_all_actions$={!!owner$}>
            {owner$ && attachmentActions$(form$, demo_attachment, List$, () => owner$)}
        </Commands$>
        <List$ use_alternation_row_color$ row_actions_show_type$={owner$ ? ui_enum_row_actions_show_type.dont_show$ : ui_enum_row_actions_show_type.auto$} data_path$={view$} automatic_object_commands$={!owner$} read_only$={!!owner$}/>
    </Form$>
}
