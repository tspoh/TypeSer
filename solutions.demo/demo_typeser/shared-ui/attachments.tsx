import {capabilitiesFor$, requireAction$, TypeCapability} from "src/platform/runtime/live-capabilities";
import {confirmObjectAction$} from "src/platform/ui/form/standard-object-actions";
import type {Md_form, md_persistent} from "src/platform/metadata/metadata";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {getProxy, type RuntimeForm} from "src/platform/ui/form/runtime-form";
import {ui_enum_current_row_use, ui_enum_row_actions_show_type, ui_enum_form_view_mode, ui_enum_form_window_open_lock_mode} from "src/platform/ui/model/ui-enums";
import {sys_ui_f_button, sys_ui_f_field, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_form_command} from "src/platform/ui/model/ui-items";
import type {demo_attachment, demo_attachment_owner} from "../md";
import {recordView$} from "./record-view";
import {isReadOnlyAccount$} from "./commerce-format";

type AttachmentOwner$ = NonNullable<demo_attachment["owner$"]>
type AttachmentHost$ = RuntimeForm<any>

export function attachmentView$(catalog$: typeof demo_attachment, owner$?: AttachmentOwner$ | null) {
    return recordView$(catalog$, owner$ ? {field$: catalog$.fields_$.owner$, ref$: owner$} : undefined)
}

export function attachmentActions$(form$: AttachmentHost$, catalog$: typeof demo_attachment,
    list$: Pick<sys_ui_f_dynamic_view, "path$" | "open_current_row_$" | "current_key_$" | "refresh_$">, owner$: () => AttachmentOwner$ | null) {
    const {AttachFile$, OpenAttachment$, DeleteAttachment$} = form$.createMaterializedItems_$(sys_ui_f_button)
    const sync$ = () => {
        const readonly$ = form$.Form$.read_only$ || form$.capability_read_only_$()
        for (const button$ of [AttachFile$, DeleteAttachment$]) {
            button$.enabled$ = !readonly$
            button$.tooltip$ = readonly$ ? form$.write_capability_$()?.object$?.object_capabilities_$?.reason || "This form is read only." : ""
        }
    }
    sync$()
    const unsubscribe$ = capabilitiesFor$(form$)?.subscribe$(() => {
        sync$()
        void Promise.resolve(form$.refresh_object_capabilities_$()).then(() => {if (!form$.lifetime_signal_$.aborted) sync$()})
    })
    if (unsubscribe$) form$.lifetime_signal_$.addEventListener("abort", unsubscribe$, {once: true})
    return <>
        <AttachFile$ command$={sys_ui_form_command.adjust_value$({title$: "Attach file", required_capability$: {type$: catalog$.code$, mask$: TypeCapability.create}, action$: async () => {
            const ref$ = owner$()
            if (!ref$ || form$.Form$.read_only$ || form$.capability_read_only_$()) return
            const draft$ = catalog$.create_new_$()
            draft$.owner$ = ref$
            await catalog$.main_object_form$.open_$({
                owner$: form$, main$: draft$, view_mode$: ui_enum_form_view_mode.floating$,
                window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
                before_accept$: () => draft$.write_$(),
            })
            await list$.refresh_$()
        }})}/>
        <OpenAttachment$ current_source$={list$.path$.current_row$} command$={sys_ui_form_command.adjust_value$({
            title$: "Open attachment", current_row_use$: ui_enum_current_row_use.use$, required_capability$: {type$: catalog$.code$, mask$: TypeCapability.view}, action$: () => list$.open_current_row_$(),
        })}/>
        <DeleteAttachment$ current_source$={list$.path$.current_row$} command$={sys_ui_form_command.adjust_value$({
            title$: "Delete", current_row_use$: ui_enum_current_row_use.use$, required_capability$: {type$: catalog$.code$, mask$: TypeCapability.delete},
            action$: async () => {
                const key$ = list$.current_key_$()
                if (typeof key$ !== "string" || form$.Form$.read_only$ || form$.capability_read_only_$()) return
                const file$ = await catalog$.getRef$(key$).get_object_$()
                if (!file$ || !await confirmObjectAction$(form$, "Delete “" + file$.file_name$ + "” and its file?", "Delete attachment")) return
                requireAction$(form$, {type$: catalog$.code$, mask$: TypeCapability.delete, object$: file$})
                await file$.delete_$()
                await list$.refresh_$()
            },
        })}/>
    </>
}

export function attachmentFilesTab$(
    form$: AttachmentHost$ & {readonly parameters$: {main$: md_persistent}, readonly path_$: {readonly ref$: md_persistent}},
    catalog$: typeof demo_attachment, ownerType$: typeof demo_attachment_owner,
) {
    const {Files$} = form$.createMaterializedItems_$(sys_ui_f_group_page)
    const {FileCommands$} = form$.createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {FileList$} = form$.createMaterializedItems_$(sys_ui_f_dynamic_view)
    const {FileName$, AddedBy$, AddedAt$, ChangedBy$, ChangedAt$} = form$.createMaterializedItems_$(sys_ui_f_field)
    const row$ = getProxy<{row$: demo_attachment}>().row$
    const showAuthors$ = !isReadOnlyAccount$(form$, catalog$)
    let owner$: AttachmentOwner$ | null = null
    const bindOwner$ = () => {
        const object$ = form$.parameters$.main$
        const next$ = object$.ref$ === object$.metadata_$.empty_value_$ ? null : ownerType$.adjust_value$(object$.ref$)
        if (next$ && next$ !== owner$) FileList$.data_path$ = attachmentView$(catalog$, next$)
        owner$ = next$
        Files$.visible$ = !!owner$
    }
    bindOwner$()
    form$.use$(form$.path_$.ref$)(bindOwner$)
    return <Files$ title$="Attachments" vertical_stretch$ horizontal_stretch$>
        <FileList$ use_alternation_row_color$ row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} vertical_stretch$ horizontal_stretch$ automatic_object_commands$={false} search_enabled$={false} read_only$>
            <FileCommands$ auto_fill$={false} command_source$={FileList$}>
                {attachmentActions$(form$, catalog$, FileList$, () => owner$)}
            </FileCommands$>
            <FileName$ data_path$={row$.file_name$} width$={26} horizontal_stretch$/>
            <AddedBy$ visible$={showAuthors$} data_path$={row$.created_by$} width$={14}/>
            <AddedAt$ data_path$={row$.created_at$} width$={24}/>
            <ChangedBy$ visible$={showAuthors$} data_path$={row$.updated_by$} width$={14}/>
            <ChangedAt$ data_path$={row$.updated_at$} width$={24}/>
        </FileList$>
    </Files$>
}
