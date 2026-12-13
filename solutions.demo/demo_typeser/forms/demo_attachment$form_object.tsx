import {isReadOnlyAccount$} from "../shared-ui/commerce-format";
import {md_form, sys_include_in_interface} from "src/platform/metadata/metadata";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import {app_site, demo_attachment} from "../md";
import type {Ref} from "src/platform/runtime/impl-ref";
import {sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_f_group_usual} from "src/platform/ui/model/ui-items";
import {sys_ui_f_field_blob_file} from "src/platform/ui/field/FieldFile";
import {sys_ui_f_field_blob_picture} from "src/platform/ui/field/FieldPicture";

// auto code here:
/*<<MD*/
export type Form = typeof demo_attachment$form_object
export class demo_attachment$form_object extends md_form {
    static readonly owner$: typeof demo_attachment
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({owner$: demo_attachment, render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, sites$: [app_site.app$], main_object_form$: true, code$: 2111, description$: "Attachment"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
export interface demo_attachment$form_object extends demo_attachment {
    parameters$: Sys_ui_form_parameters & {main$: demo_attachment}
}

function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$, path_$} = form$
    const {Commands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Owner$, Name$, AddedBy$, AddedAt$, ChangedBy$, ChangedAt$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {File$} = createMaterializedItems_$(sys_ui_f_field_blob_file)
    const {Preview$} = createMaterializedItems_$(sys_ui_f_field_blob_picture)
    const {ImageGroup$} = createMaterializedItems_$(sys_ui_f_group_usual)
    const showAuthors$ = !isReadOnlyAccount$(form$, demo_attachment)
    const syncPreview$ = () => {
        const value$ = form$.file$
        const show$ = (visible$: boolean) => {
            if (!form$.lifetime_signal_$.aborted && form$.file$ === value$) ImageGroup$.visible$ = visible$
        }
        show$(value$.pending_data$?.type.startsWith("image/") === true)
        if (!value$.changed$ && value$.version$)
            void value$.head$().then(details$ => show$(details$?.content_type$.startsWith("image/") === true),
                () => show$(false)) // The file control reports a failed read.
    }
    syncPreview$()
    form$.use$(path_$.file$)(syncPreview$)
    return <Form$ auto_fill_check$>
        <Commands$/>
        <Owner$ data_path$={path_$.owner$} auto_mark_incomplete$/>
        <File$ title$="File (up to 16 MiB)" data_path$={path_$.file$} on_change$={({file$}) => {
            if (file$) form$.file_name$ = file$.name
        }}/>
        <Name$ data_path$={path_$.file_name$} auto_mark_incomplete$/>
        <ImageGroup$ show_title$={false}>
            <Preview$ title$="Image preview" data_path$={path_$.file$} read_only$/>
        </ImageGroup$>
        <AddedBy$ visible$={showAuthors$} data_path$={path_$.created_by$} read_only$/>
        <AddedAt$ data_path$={path_$.created_at$} read_only$/>
        <ChangedBy$ visible$={showAuthors$} data_path$={path_$.updated_by$} read_only$/>
        <ChangedAt$ data_path$={path_$.updated_at$} read_only$/>
    </Form$>
}
