import {openPrintPreview$} from "src/platform/spreadsheet/preview-form"
import type {Md_template} from "src/platform/metadata/metadata"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"
import {referenceWindow$} from "src/platform/ui/form/reference-tools"
import {sys_spreadsheet_document} from "src/platform/spreadsheet/document"
import {resolveTemplate$} from "src/platform/spreadsheet/templates"
import type {demo_stock_balance_row} from "../../md"

export async function printStock$(form:RuntimeForm<any>,rows:Iterable<demo_stock_balance_row>,warehouse:string,metadata:Md_template){
    const roots: demo_stock_balance_row[] = []
    const children = new Map<string, demo_stock_balance_row[]>()
    for (const item of rows) {
        if (item.folder$ === item.sku$.metadata_$.empty_value_$) roots.push(item)
        else {
            const parent = item.folder$.ref_guid_$
            const siblings = children.get(parent)
            if (siblings) siblings.push(item)
            else children.set(parent, [item])
        }
    }
    const template=await resolveTemplate$(metadata,form)
    function rebuild(source:unknown){
        const t=sys_spreadsheet_document.from_json_$(source),out=t.create_document_$('SKU stock · '+warehouse)
        out.repeat_rows$=out.put$(t.get_area$('Header'));out.freeze$(1,1)
        const group=t.get_area$('Group'),row=t.get_area$('Row')
        const shortage=t.model.named_areas.some(area => area.name === 'BelowMinimum') ? t.get_area$('BelowMinimum') : row
        function add(items:demo_stock_balance_row[]){
            for(const item of items){
                const name=item.sku$.description$||String(item.sku$)
                if(item.folder_row$){
                    group.parameters$.fill$({category:name});out.put$(group)
                    const nested=children.get(item.sku$.ref_guid_$)
                    if(nested){out.start_row_group$(name);add(nested);out.end_row_group$()}
                }else{
                    const below = item.has_minimum$ && item.quantity$ < item.minimum$
                    const line = below ? shortage : row
                    line.parameters$.fill$({sku:name,code:item.sku_code$,uom:item.uom$.description$||String(item.uom$),quantity:item.quantity$, minimum:item.has_minimum$ ? item.minimum$ : null, status:below ? "Below minimum" : ""})
                    line.details$.fill$({sku:{ref:item.sku$.ref_guid_$}});out.put$(line)
                }
            }
        }
        add(roots);return out.to_json_$()
    }
    await openPrintPreview$({...referenceWindow$(form),
        sheets$:[{document:rebuild(template.source),template:{...template,rebuild}}]})
}
