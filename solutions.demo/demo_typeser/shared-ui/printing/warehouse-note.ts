import {sys_spreadsheet_document} from "src/platform/spreadsheet/document"
import type {demo_print_document} from "../../md"

function usd(value: number) {
    const n = Number(value ?? 0)
    const abs = Math.abs(n).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2})
    return n < 0 ? "-$" + abs : "$" + abs
}

export function warehouseNote(data: demo_print_document, source: unknown, documentUrl: string) {
    const template = sys_spreadsheet_document.from_json_$(source)
    const note = template.create_document_$(template.title$ + " " + data.number$)
    const showFinance = data.show_finance$ === true
    const counterparty = data.counterparty_name$ || "—"
    const comment = data.comment$ || ""

    const header = template.get_area$("Header")
    header.parameters$.fill$({
        document_number: data.number$,
        date: data.date$,
        warehouse: data.warehouse_name$,
        destination: data.destination_name$,
        counterparty,
        comment,
        status: data.posted$ ? "Posted" : "Draft",
        qr_payload: documentUrl,
    })
    note.put$(header)
    note.repeat_rows$ = note.put$(template.get_area$("TableHeader"))

    const row = template.get_area$("Row")
    let lineNumber = 0, total = 0, surplus = 0, shortage = 0, totalAmount = 0, totalCost = 0, totalProfit = 0, totalSurplus = 0
    const units = new Set<string>()
    for (const line of data.lines$) {
        units.add(line.unit$)
        const deviation = line.actual$ - line.plan$
        if (units.size === 1 && line.unit$) {
            total += line.quantity$
            surplus += Math.max(0, deviation)
            shortage += Math.max(0, -deviation)
        }
        const lineAmount = Number(line.amount$ ?? 0)
        const linePrice = Number(line.price$ ?? 0)
        const lineCost = showFinance ? Number(line.cost$ ?? 0) : 0
        const lineProfit = showFinance ? Number(line.profit$ ?? 0) : 0
        const lineSurplus = showFinance ? Number(line.surplus$ ?? 0) : 0
        totalAmount += lineAmount
        totalCost += lineCost
        totalProfit += lineProfit
        totalSurplus += lineSurplus
        row.parameters$.fill$({
            row_no: ++lineNumber,
            sku_code: line.sku_code$,
            sku: line.sku_name$,
            uom: line.unit$,
            quantity: line.quantity$,
            plan: line.plan$,
            actual: line.actual$,
            deviation,
            price: linePrice,
            amount: lineAmount,
            cost: showFinance ? lineCost : null,
            profit: showFinance ? lineProfit : null,
            surplus: showFinance ? lineSurplus : null,
            expense_category: line.expense_category$ || "",
        })
        row.details$.set$("sku", {ref: line.sku$.ref_guid_$})
        note.put$(row)
    }

    const footer = template.get_area$("Footer")
    const [unit] = units
    const quantitiesHaveOneUnit = units.size === 1 && !!unit
    const countCaption = lineNumber + (lineNumber === 1 ? " line item" : " line items")
    const totalTitle = data.kind_name$ === "minimum$" ? "Total minimum quantity" : "Total quantity"
    const docTotalAmount = data.total_amount$ != null && data.total_amount$ !== 0 ? Number(data.total_amount$) : Math.round(totalAmount * 100) / 100
    const docTotalCost = showFinance ? (data.total_cost$ != null && data.total_cost$ !== 0 ? Number(data.total_cost$) : Math.round(totalCost * 100) / 100) : null
    const docGrossProfit = showFinance ? (data.gross_profit$ != null && data.gross_profit$ !== 0 ? Number(data.gross_profit$) : Math.round(totalProfit * 100) / 100) : null
    const docTotalSurplus = showFinance ? (data.total_surplus$ != null && data.total_surplus$ !== 0 ? Number(data.total_surplus$) : Math.round(totalSurplus * 100) / 100) : null
    const isCommercial = data.kind_name$ === "receipt$" || data.kind_name$ === "expense$"
    const financeLine = !showFinance || !data.posted$ ? ""
        : data.kind_name$ === "expense$" ? `COGS ${usd(docTotalCost ?? 0)} · Gross profit ${usd(docGrossProfit ?? 0)}`
        : data.kind_name$ === "write_off$" ? `Total written off: ${usd(docTotalCost ?? 0)}`
        : data.kind_name$ === "transfer$" ? `Transferred inventory cost: ${usd(docTotalCost ?? 0)}`
        : data.kind_name$ === "audit$" ? (
            (docTotalCost ?? 0) > 0 || (docTotalSurplus ?? 0) > 0
                ? `Shortage expense: ${usd(docTotalCost ?? 0)} · Surplus valuation: ${usd(docTotalSurplus ?? 0)}`
                : ""
        )
        : ""
    footer.parameters$.fill$({
        total_caption: isCommercial ? countCaption : (quantitiesHaveOneUnit ? totalTitle + " (" + unit + ")" : countCaption),
        total_quantity: isCommercial ? null : (quantitiesHaveOneUnit ? total : null),
        line_count_caption: countCaption,
        total_amount_caption: isCommercial ? `Total (USD) · ${countCaption}` : countCaption,
        total_amount: isCommercial ? docTotalAmount : null,
        total_cost_caption: showFinance ? "Total cost (USD)" : "",
        total_money: showFinance ? docTotalCost : null,
        total_cost: docTotalCost,
        gross_profit: docGrossProfit,
        finance_summary: financeLine,
        audit_caption: quantitiesHaveOneUnit ? "Surplus (" + unit + ")" : countCaption,
        audit_shortage_caption: quantitiesHaveOneUnit ? "Shortage (" + unit + ")" : "",
        surplus: quantitiesHaveOneUnit ? surplus : null,
        shortage: quantitiesHaveOneUnit ? shortage : null,
    })
    if (!note.check_put$(footer)) note.put_horizontal_page_break$()
    note.put$(footer)
    return note.to_json_$()
}
