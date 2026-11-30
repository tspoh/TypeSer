import {openPrintPreview$} from "src/platform/spreadsheet/preview-form"
import {shareableFormUrl$} from "src/platform/runtime/app-system-menu"
import type {Md_template} from "src/platform/metadata/metadata"
import type {Ref} from "src/platform/runtime/impl-ref"
import {callCustomTrigger$} from "src/platform/runtime/custom-trigger-runtime"
import {operationResponseError$} from "src/platform/runtime/operation-messages"
import {referenceWindow$} from "src/platform/ui/form/reference-tools"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"
import {sys_spreadsheet_document} from "src/platform/spreadsheet/document"
import {resolveTemplate$} from "src/platform/spreadsheet/templates"
import type {PrintSheet} from "src/platform/spreadsheet/preview"
import type {demo_print_document, demo_print_request, demo_stock_document, trigger} from "./md"

function warehouseNote(data: demo_print_document, source: unknown) {
    const template = sys_spreadsheet_document.from_json_$(source)
    const note = template.create_document_$(template.title$ + " " + data.number$)

    const header = template.get_area$("Header")
    header.parameters$.fill$({
        document_number: data.number$,
        date: data.date$,
        warehouse: data.warehouse_name$,
        destination: data.destination_name$,
        status: data.posted$ ? "Posted" : "Draft",
        qr_payload: shareableFormUrl$("/warehouse-documents", data.document_ref$.ref_guid_$, true, false),
    })
    note.put$(header)
    note.repeat_rows$ = note.put$(template.get_area$("TableHeader"))

    const row = template.get_area$("Row")
    let lineNumber = 0, total = 0, surplus = 0, shortage = 0
    for (const line of data.lines$) {
        const deviation = line.actual$ - line.plan$
        total += line.quantity$
        surplus += Math.max(0, deviation)
        shortage += Math.max(0, -deviation)
        row.parameters$.fill$({
            row_no: ++lineNumber,
            sku_code: line.sku_code$,
            sku: line.sku_name$,
            uom: line.unit$,
            quantity: line.quantity$,
            plan: line.plan$,
            actual: line.actual$,
            deviation,
        })
        row.details$.set$("sku", {ref: line.sku$.ref_guid_$})
        note.put$(row)
    }

    const footer = template.get_area$("Footer")
    footer.parameters$.fill$({total_quantity: total, surplus, shortage})
    if (!note.check_put$(footer)) note.put_horizontal_page_break$()
    note.put$(footer)
    return note.to_json_$()
}

export async function warehousePrint$(
    selected: readonly Ref<demo_stock_document>[],
    form: RuntimeForm<any>,
    requestType: typeof demo_print_request,
    operation: typeof trigger.demo_stock_print$,
    templateForKind: (kind: string) => Md_template | undefined,
) {
    if (!selected.length) return
    const request = requestType.adjust_value$()
    for (const ref of selected) request.documents$.addLast({value$: ref})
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
        const rebuild = (source: unknown) => warehouseNote(data, source)
        sheets.push({document: rebuild(template.source), template: {...template, rebuild}})
    }
    await openPrintPreview$({...referenceWindow$(form), sheets$: sheets})
}
