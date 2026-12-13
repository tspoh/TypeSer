import {openPrintPreview$} from "src/platform/spreadsheet/preview-form"
import {shareableFormUrl$} from "src/platform/runtime/app-system-menu"
import type {Md_template} from "src/platform/metadata/metadata"
import type {Ref} from "src/platform/runtime/impl-ref"
import {callCustomTrigger$} from "src/platform/runtime/custom-trigger-runtime"
import {operationResponseError$} from "src/platform/runtime/operation-messages"
import {referenceWindow$} from "src/platform/ui/form/reference-tools"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"
import {warehouseNote} from "./warehouse-note"
import {resolveTemplate$} from "src/platform/spreadsheet/templates"
import type {PrintSheet} from "src/platform/spreadsheet/preview"
import type {demo_print_request, trigger} from "../../md"

export async function warehousePrint$(
    selected: readonly Ref<any>[],
    form: RuntimeForm<any>,
    requestType: typeof demo_print_request,
    operation: typeof trigger.demo_stock_print$,
    templateForKind: (kind: string) => Md_template | undefined,
) {
    if (!selected.length) return
    const request = requestType.adjust_value$()
    for (const ref of selected) request.documents$.addLast({value$: ref as any})
    const result = await callCustomTrigger$(operation, request)
    if (!result.ok) throw operationResponseError$({msg: result.msg}, "Could not read warehouse documents")

    const sheets: PrintSheet[] = []
    const resolved = new Map<Md_template, Awaited<ReturnType<typeof resolveTemplate$>>>()
    for (const data of result.data.documents$) {
        const metadata = templateForKind(data.kind_name$)
        if (!metadata) throw Error("Unknown warehouse document type " + data.kind_name$)
        let template = resolved.get(metadata)
        if (!template) {
            template = await resolveTemplate$(metadata, form)
            resolved.set(metadata, template)
        }
        const docRef = data.document_ref$
        const routePath = (docRef?.metadata_$ as {route_path$?: string} | undefined)?.route_path$ || "goods-receipts"
        const documentUrl = docRef ? shareableFormUrl$("/" + routePath, docRef.ref_guid_$, true, false) : ""
        const rebuild = (source: unknown) => warehouseNote(data, source, documentUrl)
        sheets.push({document: rebuild(template.source), template: {...template, rebuild}})
    }
    await openPrintPreview$({...referenceWindow$(form), sheets$: sheets})
}
