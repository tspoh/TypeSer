import {readWorkbook} from './read-workbook.mjs'
import assert from "node:assert/strict"
import {readFile,mkdir,writeFile} from "node:fs/promises"
import path from "node:path"
import {fileURLToPath} from "node:url"
import {build} from "vite"
import QRCode from "qrcode"

const root=fileURLToPath(new URL("../../../../",import.meta.url))
const bundle=await build({root,configFile:false,logLevel:"silent",resolve:{alias:{src:path.join(root,"src")}},build:{rolldownOptions:{output:{codeSplitting:false}},minify:false,write:false,target:"esnext",lib:{entry:fileURLToPath(new URL("./fixture.ts",import.meta.url)),formats:["es"],fileName:"sheet"}}})
const code=[bundle].flat().flatMap(v=>v.output).find(c=>c.isEntry).code
const {Sheet,warehouseNote,readSpreadsheet,spreadsheetXlsx,standaloneHtml,drawingSource,loadQR,sys_spreadsheet_orientation,sys_spreadsheet_paper_size}=await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"))
// Keep the caller in the build: both sides must use the production property mangler.
const paperBundle = await build({root, configFile:false, logLevel:"silent", resolve:{alias:{src:path.join(root,"src")}},
    define:{__IS_DEV__:"0", __DEV_TOKEN__:'""'}, build:{minify:"terser",write:false,target:"esnext",
        terserOptions:{mangle:{properties:{regex:/\$$/}}},lib:{entry:fileURLToPath(new URL("./paper-size-fixture.ts",import.meta.url)),formats:["es"]}}})
const paperCode = [paperBundle].flat().flatMap(v=>v.output).find(c=>c.isEntry).code
assert.ok(!paperCode.includes(".receipt_80mm$"))
const {roundTrip,referenceParameters} = await import("data:text/javascript;base64," + Buffer.from(paperCode).toString("base64"))
assert.deepEqual(roundTrip(), ["a4","a5","letter","receipt_80mm","custom"].map(size=>[size,true]))
assert.deepEqual(referenceParameters(), [['fixture-ref','Rolled oats'],['fixture-ref','Rolled oats']]);
const standalone=Sheet.create_$()
standalone.page_settings$.orientation$=sys_spreadsheet_orientation.landscape$
assert.equal(standalone.model.page_settings.orientation,'landscape')
for(const size of ['letter','a5','receipt_80mm','a4']){
    standalone.page_settings$.paper_size$=sys_spreadsheet_paper_size[size+'$']
    assert.equal(standalone.model.page_settings.paper_size,size)
}
const samples=path.join(root,"solutions.demo/demo_typeser/templates"),outArg=process.argv.find(a=>a.startsWith("--output="))?.slice(9)
if(outArg)await mkdir(outArg,{recursive:true})
const stock=Sheet.from_json_$(JSON.parse(await readFile(path.join(samples,"sku_stock.tsdoc.json"),"utf8")))
assert.equal(stock.get_area$("Group").model.rows[0].cells[0].col_span,6)
for(const name of ["Row","BelowMinimum"]){
    const line=stock.get_area$(name)
    line.details$.fill$({sku:{ref:"sample-sku"}})
    const report=Sheet.create_$()
    report.put$(line)
    const cells=report.model.rows[0].cells
    assert.ok(cells[1].hyperlink && cells[1].details.ref==="sample-sku")
    for(const cell of cells){
        const format=report.model.formats[cell.format??0]
        assert.equal(format.back_color==="#FFE5DA",name==="BelowMinimum")
        if(cell.c===4||cell.c===5)assert.equal(format.format.decimals,3)
    }
}
const source=JSON.parse(await readFile(path.join(samples,"demo_stock_document$receipt.tsdoc.json"),"utf8"))
const sample=structuredClone(source)
// The browser resolves the template's approved public URL. This offline exporter embeds the same bytes.
const logo=sample.sections.Header.drawings.find(d=>d.kind==="picture")
assert.equal(logo.source,"/assets/warehouse-logo.png")
logo.source="data:image/png;base64,"+(await readFile(path.join(samples,"../app/public",logo.source.slice(1)))).toString("base64")
sample.sections.Row.col_areas={Amounts:[4,5]}
const parsed=Sheet.from_json_$(sample)
assert.equal(parsed.column_format_sets$.length,3)
assert.deepEqual(parsed.to_json_$(),Sheet.from_json_$(parsed.to_json_$()).to_json_$())
const cropped=parsed.get_area$("Row|Amounts")
assert.equal(cropped.model.rows[0].cells.length,2)
assert.deepEqual(cropped.model.column_format_sets[0].columns,{"1":16,"2":24})
const t=Sheet.from_json_$({schema_version:1,kind:"template",sections:{A:{col_widths_mm:[15],rows:[{cells:[{c:1,text:"left"}]}]},B:{col_widths_mm:[21],rows:[{cells:[{c:1,text:"right"}]},{cells:[{c:1,text:"bottom"}]}]}}})
const join=Sheet.create_$();join.put$(t.get_area$("A"));join.join$(t.get_area$("B"));assert.deepEqual(join.model.rows.map(r=>r.cells.map(c=>[c.c,c.text])),[[[1,"left"],[2,"right"]],[[2,"bottom"]]])
assert.equal(join.get_area$("R2C2").model.rows[0].cells[0].text,"bottom")
const doc=Sheet.create_$();doc.model.title="Receipt acceptance";doc.model.page_settings=structuredClone(parsed.model.page_settings)
const h=parsed.get_area$("Header");h.parameters$.fill$({document_number:"INV-0042",date:new Date("2026-11-28T00:00:00.000Z"),warehouse:"North",qr_payload:"INV-0042"})
doc.put$(h);doc.repeat_rows$=doc.put$(parsed.get_area$("TableHeader"));doc.start_row_group$("Items");doc.freeze$(1,1)
const row=parsed.get_area$("Row")
for(let i=1;i<=115;i++){row.parameters$.fill$({row_no:i,sku_code:1000+i,sku:"Product "+i,uom:"kg",quantity:i+0.125});row.details$.set$("sku",{ref:"test-"+i});doc.put$(row)}
doc.end_row_group$()
assert.equal(doc.model.rows[5].cells[4].value.raw,1.125)
assert.equal(doc.model.rows[6].cells[4].text,"2.125")
assert.deepEqual(doc.model.rows[5].cells[2].details,{ref:"test-1"})
assert.equal(parsed.get_area$("Row").model.rows[0].cells[4].value,undefined)
assert.equal(doc.model.row_groups[0].end,120);assert.equal(doc.model.view_settings.fixed_left_cols,1)
assert.equal(doc.check_put$(doc.get_area$("R6:R115")),false)
doc.put_horizontal_page_break$();const footer=parsed.get_area$("Footer");footer.parameters$.set$("total_amount",6684.38);doc.put$(footer)
assert.equal(doc.model.rows[120].page_break_before,true)
assert.equal(doc.model.drawings[1].source,"INV-0042");assert.match(drawingSource(doc.model.drawings[1], await loadQR()),/^data:image\/svg/)
const matrixEncoder = await loadQR()
for (const value of ["INV-0042", "Склад №1", "A9".repeat(200)]) {
    const options = {errorCorrectionLevel: "M"}
    const actual = matrixEncoder.create(value, options).modules
    const expected = QRCode.create(value, options).modules
    assert.equal(actual.size, expected.size)
    assert.deepEqual(Array.from(actual.data), Array.from(expected.data))
}
for(const barcode of ["ean13","code128"]){const source=barcode==="ean13"?"4006381333931":"TS-192";assert.match(drawingSource({...doc.model.drawings[1],kind:"barcode",source,barcode}),/^data:image\/svg/)}
assert.throws(()=>drawingSource({...doc.model.drawings[1],kind:"barcode",barcode:"ean13",source:"4006381333932"}),/check digit/)
for(const bad of [ {...sample,schema_version:4},{...sample,styles:{base:{extends:"base"}}},{...sample,sections:{X:{col_widths_mm:[0],rows:[{cells:[]}]}}}])assert.throws(()=>readSpreadsheet(bad))
// A saved document can be cut and reassembled without rebinding or losing its numeric cells.
const duplicate=Sheet.create_$();duplicate.put$(doc.get_area$("R6:R6"))
assert.equal(duplicate.model.rows[0].cells[4].value.raw,1.125)
const horizontal=Sheet.from_json_$(doc.to_json_$())
horizontal.page_settings$.repeat_columns$={from:1,to:1}
horizontal.model.vertical_breaks=[2]
horizontal.model.page_settings.footer={enabled:true,center:"[&Page] / [&Pages]",start_page:1}
const bands=await standaloneHtml([horizontal.model]);assert.equal((bands.match(/<article /g)??[]).length,2);assert.match(bands,/1\.125/)
assert.ok(bands.includes('sheet0_0Band1'))
assert.ok((bands.match(/counter\(sheet0_0Number\)/g)??[]).length>=2, "Horizontal bands share the document page count")
assert.ok(!bands.includes("Band1Number"))
const sparse=Sheet.from_json_$(join.to_json_$());sparse.model.column_format_sets[sparse.model.rows[0].column_format_set_id].columns={1:15,4:9}
assert.equal(sparse.get_area$('R1C4').model.column_format_sets[0].columns[1],9)
const decimalBoundary = doc.to_json_$();
decimalBoundary.formats[0].format = {decimals:15};
assert.equal(readSpreadsheet(decimalBoundary).formats[0].format.decimals,15);
decimalBoundary.formats[0].format.decimals = 16;
assert.throws(() => readSpreadsheet(decimalBoundary),/precision/);
const badFonts=doc.to_json_$();badFonts.fonts=[{size_pt:-2}];assert.throws(()=>readSpreadsheet(badFonts),/font/)
const badAnchor=doc.to_json_$();badAnchor.drawings[0].anchor.offset_left_mm="invalid";assert.throws(()=>readSpreadsheet(badAnchor),/drawing position/)
const typed=parsed.get_area$('Row')
typed.parameters$.fill$({quantity$:2.5,sku$:{ref_guid_$:'test-ref',description$:'Flour'}})
typed.details$.set$('sku$',{ref_guid_$:'test-ref'})
const original=typed.filled().rows[0].cells;assert.equal(original[2].text,'Flour');assert.deepEqual(original[2].details,{ref:'test-ref'})
const scalarTemplate=Sheet.from_json_$({schema_version:1,kind:'template',sections:{Row:{col_widths_mm:[15,20],rows:[{cells:[{c:1,parameter:'when'},{c:2,parameter:'marked'}]}]}}})
const scalarRow=scalarTemplate.get_area$('Row');scalarRow.parameters$.fill$({when:new Date('2025-01-01T00:00:00Z'),marked:true})
const scalars=Sheet.create_$();scalars.put$(scalarRow)
const scalarBook=readWorkbook(Buffer.from(await spreadsheetXlsx(scalars.model))).get('xl/worksheets/sheet1.xml').toString()
// Exercise the Warehouse document builder with its shipped templates and both print exporters.
const oats = {sku$: {ref_guid_$: 'sku-1'}, sku_code$: 101, sku_name$: 'Rolled oats', unit$: 'Kilogram', quantity$: 100, plan$: 10, actual$: 12, price$: 10, amount$: 1000, cost$: 12, profit$: 80, surplus$: 0, expense_category$: 'Customer samples'}
const tea = {sku$: {ref_guid_$: 'sku-2'}, sku_code$: 102, sku_name$: 'Black tea', unit$: 'Box', quantity$: 24, plan$: 10, actual$: 7, price$: 25, amount$: 600, cost$: 24, profit$: 0, surplus$: 0, expense_category$: 'Internal consumption'}
const printData = {number$: 'NTH000001', date$: new Date('2025-01-06T09:00:00Z'), posted$: true, warehouse_name$: 'North warehouse', destination_name$: '', counterparty_name$: 'Meadow Foods', comment$: '', total_amount$: 1600, total_cost$: 36, gross_profit$: 80, total_surplus$: 0, show_finance$: true}
const documentUrl = 'https://warehouse.example.test/warehouse-documents?row=receipt'
for (const kind of ['receipt', 'expense', 'transfer', 'write_off', 'minimum', 'audit']) {
    const template = JSON.parse(await readFile(path.join(samples, `demo_stock_document$${kind}.tsdoc.json`), 'utf8'))
    template.sections.Header.drawings.find(d => d.kind === 'picture').source = logo.source
    const buildNote = (lines, overrides = {}) => warehouseNote({...printData, kind_name$: kind + '$', lines$: lines, ...overrides}, template, documentUrl)
    const footerCells = note => note.rows.at(-template.sections.Footer.rows.length).cells
    const contents = cells => cells.map(cell => cell.text?.trim() || '').filter(Boolean)
    const mixed = buildNote([oats, tea])
    if (kind === 'receipt' || kind === 'expense') {
        assert.deepEqual(contents(footerCells(mixed)), ['Total (USD) · 2 line items', '1,600.00'], kind + ': mixed units commercial total')
        assert.equal(footerCells(mixed).at(-1).value.raw, 1600)
        const empty = buildNote([], {total_amount$: 0})
        assert.deepEqual(contents(footerCells(empty)), ['Total (USD) · 0 line items', '0.00'], kind + ': empty commercial document')
    } else if (kind === 'write_off') {
        const costCells = note => note.rows.at(1 - template.sections.Footer.rows.length).cells
        assert.deepEqual(contents(footerCells(mixed)), ['2 line items'], kind + ': mixed units')
        assert.deepEqual(contents(costCells(mixed)), ['Total cost (USD)', '36.00'], kind + ': write-off with finance visible')
        assert.equal(costCells(mixed).at(-1).value.raw, 36)
        const restricted = buildNote([oats, tea], {show_finance$: false})
        assert.deepEqual(contents(footerCells(restricted)), ['2 line items'])
        assert.deepEqual(contents(costCells(restricted)), [], kind + ': write-off hides cost without finance access')
        assert.ok(!costCells(restricted).some(cell => cell.value?.raw === 36))
    } else {
        assert.deepEqual(contents(footerCells(mixed)), ['2 line items'], kind + ': mixed units')
        const sameNameDistinct = buildNote([{...oats, unit$: 'Carton'}, {...tea, unit$: 'Carton (unit 2)'}])
        assert.deepEqual(contents(footerCells(sameNameDistinct)), ['2 line items'], kind + ': same-name distinct catalog units must not sum')
        assert.deepEqual(contents(footerCells(buildNote([]))), ['0 line items'], kind + ': empty document')
        const same = buildNote([{...oats, quantity$: 1.25}, {...tea, quantity$: 2.5, unit$: 'Kilogram'}])
        const label = kind === 'minimum' ? 'Total minimum quantity (Kilogram)' : 'Total quantity (Kilogram)'
        if (kind === 'audit') {
            assert.deepEqual(contents(footerCells(same)), ['Surplus (Kilogram) 2.000', 'Shortage (Kilogram) 3.000'])
        } else {
            assert.deepEqual(contents(footerCells(same)), [label, '3.750'])
            assert.equal(footerCells(same).at(-1).value.raw, 3.75)
        }
    }
    if (kind === 'receipt') {
        const html = await standaloneHtml([mixed])
        for (const value of ['Rolled oats', '100.000', 'Black tea', '24.000', 'Meadow Foods', 'Total (USD) · 2 line items', '1,600.00', 'Received by']) assert.ok(html.includes(value), value)
        assert.ok(!html.includes('124.000'))
        const archive = readWorkbook(Buffer.from(await spreadsheetXlsx(mixed)))
        const strings = archive.get('xl/sharedStrings.xml').toString()
        const sheet = archive.get('xl/worksheets/sheet1.xml').toString()
        assert.ok(strings.includes('Total (USD) · 2 line items'))
        assert.ok(archive.has('xl/media/image2.png'), 'QR code exported')
        const footer = sheet.match(/<row r="8"[^>]*>(.*?)<\/row>/s)[1]
        const numericValues = [...footer.matchAll(/t="n"><v>([^<]+)<\/v>/g)].map(match => Number(match[1]))
        assert.deepEqual(numericValues, [1600])
        for (const qty of [100, 24]) assert.ok(sheet.includes('t="n"><v>' + qty + '</v>'))
        assert.ok(!sheet.includes('<v>124</v>'))
    }
    if (kind === 'expense') {
        const restrictedHtml = await standaloneHtml([buildNote([oats], {total_amount$: 160, show_finance$: false})])
        assert.ok(!restrictedHtml.includes('COGS') && !restrictedHtml.includes('Gross profit'), 'restricted sales invoice print hides COGS and profit')
        const fullHtml = await standaloneHtml([buildNote([oats], {total_amount$: 160, total_cost$: 80, gross_profit$: 80, show_finance$: true})])
        assert.ok(fullHtml.includes('COGS $80.00') && fullHtml.includes('Gross profit $80.00'), 'authorized sales invoice print includes COGS and profit')
    }
}
console.log('PASS warehouse print totals for six templates, mixed and matching units, commercial USD totals, finance RLS hiding, HTML and XLSX')
horizontal.model.vertical_breaks=[2,1,2]
const breakSheet=readWorkbook(Buffer.from(await spreadsheetXlsx(horizontal.model))).get('xl/worksheets/sheet1.xml').toString()
const columnBreaks=[...breakSheet.match(/<colBreaks[^>]*>(.*?)<\/colBreaks>/s)[1].matchAll(/<brk id="(\d+)"/g)].map(m=>Number(m[1]))
assert.deepEqual(columnBreaks,[2,6],"column breaks follow the receipt's physical grid without duplicates")

assert.match(scalarBook,/t="n"><v>45658<\/v>/);assert.match(scalarBook,/t="b"><v>1<\/v>/)
const html=await standaloneHtml([doc.model],2);assert.match(html,/<thead>/);assert.match(html,/counter\(sheet0_0Number\)/);assert.match(html,/counter\(sheet1_0Number\)/);assert.doesNotMatch(html,/counter\(pages\)/);assert.equal((html.match(/<article/g)??[]).length,2)
const xlsx=Buffer.from(await spreadsheetXlsx(doc.model)),entries=readWorkbook(xlsx)

for(const required of ["[Content_Types].xml","xl/workbook.xml","xl/styles.xml","xl/worksheets/sheet1.xml","xl/drawings/drawing1.xml"])assert.ok(entries.has(required),required)
assert.ok(entries.has('xl/media/image1.png')&&entries.has('xl/media/image2.png'))
assert.match(entries.get("xl/worksheets/sheet1.xml").toString(),/t="n"><v>1.125<\/v>/);assert.match(entries.get("xl/worksheets/sheet1.xml").toString(),/outlineLevel="1"/);assert.match(entries.get("xl/workbook.xml").toString(),/_xlnm.Print_Titles/)
const sheetXml=entries.get("xl/worksheets/sheet1.xml").toString()
const cells=new Map([...sheetXml.matchAll(/<c\s+r="([A-Z]+\d+)"\s+s="(\d+)"/g)].map(m=>[m[1],Number(m[2])]))
assert.equal(cells.size,[...sheetXml.matchAll(/<c\s+r="/g)].length,"unique cell addresses")
assert.doesNotMatch(sheetXml,/<cols>\s*<\/cols>|<brk id="0"/)
const stylesXml=entries.get("xl/styles.xml").toString()
const xfs=[...stylesXml.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)[1].matchAll(/<xf\b[^>]*borderId="(\d+)"/g)].map(m=>Number(m[1]))
const borders=[...stylesXml.match(/<borders[^>]*>([\s\S]*?)<\/borders>/)[1].matchAll(/<border>([\s\S]*?)<\/border>/g)].map(m=>m[1])
const excelCol=n=>n>26?excelCol(Math.floor((n-1)/26))+excelCol((n-1)%26+1):String.fromCharCode(64+n)
const colIndex=s=>[...s].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)
const hasEdge=(address,side)=>new RegExp("<"+side+' style="').test(borders[xfs[cells.get(address)]])
let merged=0,segments=0
for(const [,left,top,right,bottom] of sheetXml.matchAll(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"/g)) {
    merged++
    if(left!==right)assert.equal(hasEdge(left+top,'right'),false,'master contains an interior right border')
    if(top!==bottom)assert.equal(hasEdge(left+top,'bottom'),false,'master contains an interior bottom border')
    for(let r=Number(top);r<=Number(bottom);r++)for(let c=colIndex(left);c<=colIndex(right);c++)
        assert.ok(cells.has(excelCol(c)+r),"missing merged cell "+excelCol(c)+r)
    for(const [side,row] of [["top",top],["bottom",bottom]]) if(hasEdge(left+row,side))
        for(let c=colIndex(left);c<=colIndex(right);c++){assert.ok(hasEdge(excelCol(c)+row,side),side+" edge");segments++}
    for(const [side,col] of [["left",left],["right",right]]) if(hasEdge(col+top,side))
        for(let r=Number(top);r<=Number(bottom);r++){assert.ok(hasEdge(col+r,side),side+" edge");segments++}
}
assert.ok(merged>100&&segments>=900,"receipt merge geometry and edge coverage")
if(outArg){await writeFile(path.join(outArg,"receipt.xlsx"),xlsx);await writeFile(path.join(outArg,"receipt.html"),await standaloneHtml([doc.model]));await writeFile(path.join(outArg,"receipt.tsdoc.json"),JSON.stringify(doc.to_json_$()))}
console.log("PASS compiler, deterministic JSON, areas, Join, groups, typed values, pagination, graphics, HTML and OOXML")
