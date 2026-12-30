import {md_form, registerType} from "src/platform/metadata/metadata"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms"
import {sys_ui_f_field_spreadsheet_document} from "./field"
import type {PrintSheet} from "./preview"
import type {DetailEvent$} from "./viewer"

export class sys_ui_print_preview extends md_form {
    declare parameters$: Sys_ui_form_parameters & {sheets$: PrintSheet[]; on_detail_processing$?: (event: DetailEvent$) => void}
    declare static open_$: typeof md_form.open_$ & ((parameters$: sys_ui_print_preview["parameters$"]) => Promise<unknown>)
    static render_form_$(form$: FForm<typeof sys_ui_print_preview>) {
        const {Form$,createMaterializedItems_$}=form$
        const {Sheet$}=createMaterializedItems_$(sys_ui_f_field_spreadsheet_document)
        Sheet$.packet$=form$.parameters$.sheets$
        if(form$.parameters$.on_detail_processing$)Sheet$.on_detail_processing$=form$.parameters$.on_detail_processing$
        return <Form$><Sheet$/></Form$>
    }
    static spec_$=/* @__PURE__ */ registerType(this,{staticFieldValues$:()=>({description$:"Print preview"})})
}

export function openPrintPreview$(parameters$: Sys_ui_form_parameters & {sheets$: PrintSheet[]; on_detail_processing$?: (event: DetailEvent$) => void}) {
    return sys_ui_print_preview.open_$(parameters$)
}
