import {useState} from "react"
import {SpreadsheetArea$,sys_spreadsheet_document} from "src/platform/spreadsheet/document"
import {createRoot} from "react-dom/client"
import {SpreadsheetViewer} from "src/platform/spreadsheet/viewer"
import {PrintPreview} from "src/platform/spreadsheet/preview"
import {emptyDocument} from "src/platform/spreadsheet/schema"

const doc = emptyDocument()
doc.title = "Warehouse quantities"
doc.column_format_sets.push({default_col_width_mm:35,columns:{1:45,2:30}})
doc.view_settings.fixed_top_rows = 1
doc.named_areas.push({name:"Items",kind:"rows",r1:1,r2:20000})
for(let r=1;r<=20000;r++)doc.rows.push({r,column_format_set_id:0,cells:[
    {c:1,text:r===1?"Item":"Item "+r},{c:2,text:String(r),value:{kind:"number",raw:r}}
]})
const root = createRoot(document.getElementById("root")!)
const params = new URLSearchParams(location.search)
// Small, ordinary print report. Each category line is written BEFORE its children.
function stockSheet(){
    const sheet=sys_spreadsheet_document.create_$()
    sheet.model.title="Stock by category"
    sheet.model.view_settings.fixed_top_rows=1
    function put(label:string,amount:number|string,level:number,ref?:string){
        const area=emptyDocument()
        area.column_format_sets.push({default_col_width_mm:36,columns:{1:84,2:34}})
        area.fonts.push({bold:level!==3,size_pt:10})
        area.formats.push({font:1,indent:level,back_color:["#244461","#DCE8F3","#EDF3F9","#FFFFFF"][level],
            text_color:level===0?"#FFFFFF":ref?"#135EA6":"#152942"})
        area.rows.push({r:1,column_format_set_id:0,height_mm:[9,8,6,7][level],format:1,cells:[
            {c:1,text:label,details:ref,hyperlink:!!ref},
            {c:2,text:String(amount),value:typeof amount==="number"?{kind:"number",raw:amount}:undefined},
        ]})
        sheet.put$(new SpreadsheetArea$(area))
    }
    put("Category / Item","In stock",0)
    for(const [label,count,children] of [
        ["Hardware",18,[["Accessories","Cable",5],["Storage","Drive",13]]],
        ["Office",9,[["Accessories","Binder",9]]],
    ] as const){
        put(label,count,1)
        sheet.start_row_group$(label)
        for(const [category,item,qty] of children){
            put(category,qty,2)
            sheet.start_row_group$(category)
            put(item,qty,3,item==="Cable"?"00000000-0000-0000-0000-000000000042":undefined)
            sheet.end_row_group$()
        }
        sheet.end_row_group$()
    }
    const model=sheet.model
    if(params.has("flat")) model.row_groups=[]
    if(params.has("noGroups")) model.view_settings.show_groups=false
    return model
}
function StockPreview(){
    const [stock]=useState(stockSheet)
    const [opened,show]=useState("")
    return <>
        <div hidden={!!opened}><PrintPreview readOnly sheets={[{document:stock}]} openRef={show}/></div>
        {opened==="00000000-0000-0000-0000-000000000042" && <section><h2>Cable · item card</h2>
            <p>Hardware / Accessories · 5 in stock</p><button onClick={()=>show("")}>Back</button></section>}
    </>
}
if(params.has("stock")){
    root.render(<StockPreview/>)
} else if(params.has("tree")){
    doc.view_settings.show_grid=true
    doc.view_settings.fixed_left_cols=1
    doc.column_format_sets[0].columns[2]=440
    for(const row of doc.rows)row.height_mm=5+(row.r%5)*1.1
    for(let i=2;i<20000;i+=100){
        const end=Math.min(i+99,20000)
        for(let j=i+1;j<end;j+=10)doc.row_groups.push({name:"Section",level:2,start:j+1,end:Math.min(end,j+9),collapsed:false,summary_position:"top"})
        doc.row_groups.push({name:"Department",level:1,start:i+1,end,collapsed:false,summary_position:"top"})
    }
    root.render(<SpreadsheetViewer doc={doc}/>)
} else if (params.has("preview")) {
    const protectedSheet = {...doc, title:"Protected", rows:doc.rows.slice(0,3)}
    const editableSheet = {...protectedSheet, title:"Editable", view_settings:{read_only:false}}
    root.render(<PrintPreview readOnly={params.has("locked")} sheets={[{document:protectedSheet},{document:editableSheet}]}/>)
} else root.render(<SpreadsheetViewer doc={doc} readOnly={false} debug/>)
