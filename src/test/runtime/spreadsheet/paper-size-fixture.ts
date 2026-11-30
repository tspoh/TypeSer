import {sys_spreadsheet_document} from "src/platform/spreadsheet/document"
import {sys_spreadsheet_paper_size as paper} from "src/platform/spreadsheet/enums"

export function roundTrip() {
    const sheet = sys_spreadsheet_document.create_$()
    return [paper.a4$, paper.a5$, paper.letter$, paper.receipt_80mm$, paper.custom$].map(size => {
        sheet.page_settings$.paper_size$ = size
        return [sheet.model.page_settings.paper_size, sheet.page_settings$.paper_size$ === size]
    })
}

export function referenceParameters() {
    const template = sys_spreadsheet_document.from_json_$({schema_version:1,kind:"template",
        sections:{Row:{col_widths_mm:[18,18],rows:[{cells:[{c:1,parameter:"item"},{c:2,parameter:"other"}]}]}}})
    const area = template.get_area$("Row")
    const reference = {ref_guid_$:"fixture-ref",description$:"Rolled oats"}
    area.parameters$.fill$({item:reference})
    area.parameters$.set$("other",reference)
    return area.filled().rows[0].cells.map(cell => [cell.value?.raw,cell.text])
}
