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
if (params.has("preview")) {
    const protectedSheet = {...doc, title:"Protected", rows:doc.rows.slice(0,3)}
    const editableSheet = {...protectedSheet, title:"Editable", view_settings:{read_only:false}}
    root.render(<PrintPreview readOnly={params.has("locked")} sheets={[{document:protectedSheet},{document:editableSheet}]}/>)
} else root.render(<SpreadsheetViewer doc={doc} readOnly={false} debug/>)
