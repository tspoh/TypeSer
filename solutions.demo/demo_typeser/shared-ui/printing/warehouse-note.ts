import {sys_spreadsheet_document} from "src/platform/spreadsheet/document"
import type {demo_print_document} from "../../md"

export function warehouseNote(data: demo_print_document, source: unknown, documentUrl: string) {
    const template = sys_spreadsheet_document.from_json_$(source)
    const note = template.create_document_$(template.title$ + " " + data.number$)

    const header = template.get_area$("Header")
    header.parameters$.fill$({
        document_number: data.number$,
        date: data.date$,
        warehouse: data.warehouse_name$,
        destination: data.destination_name$,
        status: data.posted$ ? "Posted" : "Draft",
        qr_payload: documentUrl,
    })
    note.put$(header)
    note.repeat_rows$ = note.put$(template.get_area$("TableHeader"))

    const row = template.get_area$("Row")
    let lineNumber = 0, total = 0, surplus = 0, shortage = 0
    const units = new Set<string>()
    for (const line of data.lines$) {
        units.add(line.unit$)
        const deviation = line.actual$ - line.plan$
        if (units.size === 1 && line.unit$) {
            total += line.quantity$
            surplus += Math.max(0, deviation)
            shortage += Math.max(0, -deviation)
        }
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
    const [unit] = units
    const quantitiesHaveOneUnit = units.size === 1 && !!unit
    const countCaption = lineNumber + (lineNumber === 1 ? " line item" : " line items")
    const totalTitle = data.kind_name$ === "minimum$" ? "Total minimum quantity" : "Total quantity"
    footer.parameters$.fill$({
        total_caption: quantitiesHaveOneUnit ? totalTitle + " (" + unit + ")" : countCaption,
        total_quantity: quantitiesHaveOneUnit ? total : null,
        audit_caption: quantitiesHaveOneUnit ? "Surplus (" + unit + ")" : countCaption,
        audit_shortage_caption: quantitiesHaveOneUnit ? "Shortage (" + unit + ")" : "",
        surplus: quantitiesHaveOneUnit ? surplus : null,
        shortage: quantitiesHaveOneUnit ? shortage : null,
    })
    if (!note.check_put$(footer)) note.put_horizontal_page_break$()
    note.put$(footer)
    return note.to_json_$()
}
