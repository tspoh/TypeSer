import {checkPictureSource} from "./picture-source"
import {formatNumber$,parseNumberFormat$} from "src/platform/core/format"
import {SpreadsheetPageSettings,SpreadsheetViewSettings} from "./page-settings"
import {readSpreadsheet} from "./compiler"
import {emptyDocument,gridWidths,intern,physicalPage,rowHeight,type Area,type Cell,type Detail,type DocumentJson,type Format,type Grid,type Group,type Range,type Row,type Value} from "./schema"

type Box={r1:number;r2:number;c1:number;c2:number}
type ReferenceParameter={readonly ref_guid_$:string;readonly description$?:string}
type Parameter=string|number|boolean|Date|null|undefined|ReferenceParameter|{raw:string;presentation:string}
function width(d:DocumentJson,row:Row){return Math.max(1,...Object.keys(d.column_format_sets[row.column_format_set_id]?.columns??{}).map(Number),...row.cells.map(c=>c.c+(c.col_span??1)-1))}
function cols(d:DocumentJson){return d.rows.reduce((n,r)=>Math.max(n,width(d,r)),1)}
function rect(d:DocumentJson,key:string):Box {
    const box=(a:Area):Box=>({r1:a.r1??1,r2:a.r2??d.rows.length,c1:a.c1??1,c2:a.c2??cols(d)})
    const named=d.named_areas.find(a=>a.name===key);if(named)return box(named)
    if(key.includes('|')){
        const [left,right,...extra]=key.split('|');if(extra.length)throw Error('Invalid intersection '+key)
        const a=rect(d,left),b=rect(d,right);return {r1:Math.max(a.r1,b.r1),r2:Math.min(a.r2,b.r2),c1:Math.max(a.c1,b.c1),c2:Math.min(a.c2,b.c2)}
    }
    let m=/^R(\d+)C(\d+)(?::R(\d+)C(\d+))?$/i.exec(key)
    if(m)return {r1:+m[1],c1:+m[2],r2:+(m[3]??m[1]),c2:+(m[4]??m[2])}
    m=/^([RC])(\d+)(?::\1(\d+))?$/i.exec(key)
    if(m){const lo=+m[2],hi=+(m[3]??m[2]);return m[1].toUpperCase()==='R'?{r1:lo,r2:hi,c1:1,c2:cols(d)}:{r1:1,r2:d.rows.length,c1:lo,c2:hi}}
    throw Error('Unknown spreadsheet area '+key)
}
function rawValue(value:Parameter):Value|undefined {
    if(value==null)return undefined
    if(value instanceof Date)return {kind:'date',raw:value.toISOString()}
    if(typeof value==='object')return {kind:'ref',raw:'raw' in value?value.raw:value.ref_guid_$}
    if(typeof value==='number'&&!Number.isFinite(value))throw Error('Non-finite spreadsheet value')
    return {kind:typeof value as 'string'|'boolean'|'number',raw:value}
}
function display(value:Parameter,format:Format){
    if(value==null)return ''
    if(value instanceof Date)return value.toISOString().slice(0,format.format?.date_only===false?19:10)
    if(typeof value==='object')return 'presentation' in value?value.presentation:value.description$??String(value)
    if(typeof value==='number'&&format.format?.decimals!==undefined)return formatNumber$(value,format.format.decimals,parseNumberFormat$(format.format.number_format))
    return String(value)
}
function binder<T,V=T>(normalize:(value:V)=>T=(value=>value as unknown as T)) {
    const map=new Map<string,T>()
    const set$=(key:string,value:V)=>{map.set(key.replace(/\$$/,''),normalize(value))}
    return {set$,fill$:(values:Record<string,V>)=>{map.clear();for(const [k,v] of Object.entries(values))set$(k,v)},has:(k:string)=>map.has(k.replace(/\$$/,'')),get:(k:string)=>map.get(k.replace(/\$$/,''))}
}
export class SpreadsheetArea$ {
    readonly parameters$=binder<Parameter>()
    readonly details$=binder<Detail,Detail|ReferenceParameter>(v=>v&&typeof v==='object'&&!Array.isArray(v)&&typeof v.ref_guid_$==='string'?{ref:v.ref_guid_$}:v as Detail)
    constructor(readonly model:DocumentJson){}
    filled():DocumentJson {
        const result=structuredClone(this.model)
        for(const row of result.rows)for(const cell of row.cells){
            const fmt=result.formats[cell.format??row.format??0],mode=cell.contains_value??fmt.contains_value
            if((result.kind==='template'||this.parameters$.has(cell.parameter??''))&&(mode==='parameter'||mode!=='template'&&cell.parameter)){const v=this.parameters$.get(cell.parameter??'');cell.value=rawValue(v);cell.text=display(v,fmt)}
            if(result.kind==='template'&&mode==='template')cell.text=(cell.text??'').replace(/\[\[|\[([^\]]+)\]/g,(match,key)=>match==='[['?'[':display(this.parameters$.get(key),fmt))
            if(cell.details_parameter&&(result.kind==='template'||this.details$.has(cell.details_parameter)))cell.details=this.details$.get(cell.details_parameter)
        }
        for(const item of result.drawings)if(item.parameter&&(result.kind==='template'||this.parameters$.has(item.parameter)))item.source=display(this.parameters$.get(item.parameter),{})
        for (const item of result.drawings) if (item.kind === "picture" && item.source) checkPictureSource(item.source)
        return result
    }
}
function cut(d:DocumentJson,a:Box):DocumentJson {
    if(a.r1<1||a.c1<1||a.r2<a.r1||a.c2<a.c1||a.r2>d.rows.length||a.c2>16384)throw Error('Spreadsheet area outside document')
    const out=emptyDocument()
    out.kind=d.kind;out.fonts=d.fonts;out.borders=d.borders;out.formats=d.formats
    const grids=new Map<number,number>()
    for(const row of d.rows.slice(a.r1-1,a.r2)){
        let grid=grids.get(row.column_format_set_id)
        if(grid===undefined){
            const original=d.column_format_sets[row.column_format_set_id],count=Math.min(a.c2,width(d,row))-a.c1+1
            const local:Grid={default_col_width_mm:original.default_col_width_mm,columns:Object.fromEntries(Array.from({length:Math.max(1,count)},(_,i)=>[i+1,original.columns[i+a.c1]??original.default_col_width_mm]))}
            grid=intern(out.column_format_sets,local);grids.set(row.column_format_set_id,grid)
        }
        out.rows.push({...row,r:row.r-a.r1+1,column_format_set_id:grid,cells:row.cells.filter(c=>c.c>=a.c1&&c.c<=a.c2).map(c=>({...c,c:c.c-a.c1+1,col_span:Math.min(c.col_span??1,a.c2-c.c+1),row_span:Math.min(c.row_span??1,a.r2-row.r+1)}))})
    }
    out.drawings=d.drawings.filter(i=>i.anchor.top_row>=a.r1&&i.anchor.top_row<=a.r2&&i.anchor.left_col>=a.c1&&i.anchor.left_col<=a.c2).map(i=>({...i,anchor:{...i.anchor,top_row:i.anchor.top_row-a.r1+1,left_col:i.anchor.left_col-a.c1+1,...(i.anchor.bottom_row?{bottom_row:Math.min(i.anchor.bottom_row,a.r2)-a.r1+1}:{}),...(i.anchor.right_col?{right_col:Math.min(i.anchor.right_col,a.c2)-a.c1+1}:{})}}))
    const groups=(gs:Group[],lo:number,hi:number)=>gs.filter(g=>g.start>=lo&&g.end<=hi).map(g=>({...g,start:g.start-lo+1,end:g.end-lo+1}))
    out.row_groups=groups(d.row_groups,a.r1,a.r2);out.column_groups=groups(d.column_groups,a.c1,a.c2)
    out.named_areas=d.named_areas.filter(n=>n.r1!==undefined&&n.r2!==undefined&&n.r1>=a.r1&&n.r2<=a.r2&&(n.c1??1)>=a.c1&&(n.c2??a.c2)<=a.c2).map(n=>({...n,r1:n.r1!-a.r1+1,r2:n.r2!-a.r1+1,c1:(n.c1??a.c1)-a.c1+1,c2:(n.c2??a.c2)-a.c1+1}))
    return structuredClone(out)
}
export class sys_spreadsheet_document {
    private lastStart=0
    private pendingBreak=false
    private rowStart:{start:number;name:string;open:boolean}[]=[]
    private colStart:{start:number;name:string;open:boolean}[]=[]
    constructor(public model=emptyDocument()){}
    static create_$(){return new this()}
    static from_json_$(json:unknown){return new this(readSpreadsheet(json))}
    to_json_$(){return structuredClone(this.model)}
    get title$() {return this.model.title}
    create_document_$(title$ = this.title$) {
        const document$ = sys_spreadsheet_document.create_$()
        document$.model.title = title$
        document$.model.page_settings = structuredClone(this.model.page_settings)
        document$.model.view_settings = structuredClone(this.model.view_settings)
        return document$
    }
    get page_settings$(){return new SpreadsheetPageSettings(this.model.page_settings)}
    get view_settings$(){return new SpreadsheetViewSettings(this.model.view_settings)}
    get column_format_sets$(){return this.model.column_format_sets}
    set repeat_rows$(r:Range|null){this.model.page_settings.repeat_rows=r}
    get repeat_rows$(){return this.model.page_settings.repeat_rows??null}
    get_area$(key:string){return new SpreadsheetArea$(cut(this.model,rect(this.model,key)))}
    clear$(){this.model=emptyDocument();this.lastStart=0;this.pendingBreak=false;this.rowStart=[];this.colStart=[]}
    freeze$(top:number,left:number){if(!Number.isInteger(top)||top<0||!Number.isInteger(left)||left<0)throw Error('Invalid frozen row or column count');this.model.view_settings.fixed_top_rows=top;this.model.view_settings.fixed_left_cols=left}
    put_horizontal_page_break$(){this.pendingBreak=this.model.rows.length>0}
    put_vertical_page_break$(){const end=cols(this.model);if(!this.model.vertical_breaks.includes(end))this.model.vertical_breaks.push(end)}
    start_row_group$(name='',open=true){this.rowStart.push({start:this.model.rows.length+1,name,open})}
    end_row_group$(){this.endGroup(this.rowStart,this.model.row_groups,this.model.rows.length)}
    start_column_group$(name='',open=true){this.colStart.push({start:this.model.rows.length?cols(this.model)+1:1,name,open})}
    end_column_group$(){this.endGroup(this.colStart,this.model.column_groups,cols(this.model))}
    private endGroup(stack:typeof this.rowStart,groups:Group[],end:number){const level=stack.length,g=stack.pop();if(!g||g.start>end||level>8)throw Error('Invalid spreadsheet group');groups.push({start:g.start,end,level,name:g.name,collapsed:!g.open,summary_position:'top'})}
    put$(area:SpreadsheetArea$,level?:number,name?:string,open=true){return this.insert(area,false,level,name,open)}
    join$(area:SpreadsheetArea$,level?:number,name?:string,open=true){return this.insert(area,true,level,name,open)}
    private insert(area:SpreadsheetArea$,join:boolean,level?:number,name?:string,open=true):Range{
        const dest=this.model,source=area.filled()
        const start=join?this.lastStart:dest.rows.length
        this.lastStart=start
        const left=join&&dest.rows[start]?dest.rows.slice(start).reduce((n,r)=>Math.max(n,width(dest,r)),0):0
        const base=left?gridWidths(dest.column_format_sets[dest.rows[start].column_format_set_id],left):[]
        const fonts=source.fonts.map(f=>intern(dest.fonts,f)),borders=source.borders.map(b=>intern(dest.borders,b))
        const fmts=source.formats.map(f=>intern(dest.formats,{...f,...(f.font===undefined?{}:{font:fonts[f.font]}),...(f.border===undefined?{}:{border:borders[f.border]})}))
        for(const [i,row] of source.rows.entries()){
            const target=dest.rows[start+i],g=source.column_format_sets[row.column_format_set_id]
            const widths=left?[...(target?gridWidths(dest.column_format_sets[target.column_format_set_id],left):base),...gridWidths(g)]:undefined
            const gridId=intern(dest.column_format_sets,widths?{default_col_width_mm:g.default_col_width_mm,columns:Object.fromEntries(widths.map((w,j)=>[j+1,w]))}:g)
            const cells=row.cells.map(c=>({...c,c:c.c+left,format:fmts[c.format??row.format??0]}))
            if(target){target.cells.push(...cells);target.column_format_set_id=gridId;target.height_mm=Math.max(rowHeight(target),rowHeight(row))}
            else dest.rows.push({...row,r:start+i+1,cells,column_format_set_id:gridId,format:fmts[row.format??0]})
        }
        if(this.pendingBreak&&dest.rows[start]){dest.rows[start].page_break_before=true;this.pendingBreak=false}
        for(const item of source.drawings){const a=item.anchor;dest.drawings.push({...item,id:item.id+'-'+(start+1)+'-'+left,anchor:{...a,top_row:a.top_row+start,left_col:a.left_col+left,...(a.bottom_row?{bottom_row:a.bottom_row+start}:{}),...(a.right_col?{right_col:a.right_col+left}:{})}})}
        const add=(source:Group[],target:Group[],offset:number)=>source.forEach(g=>target.push({...g,start:g.start+offset,end:g.end+offset}))
        add(source.row_groups,dest.row_groups,start);add(source.column_groups,dest.column_groups,left)
        for(const a of source.named_areas)if (!dest.named_areas.some(area=>area.name===a.name)) dest.named_areas.push({...a,r1:(a.r1??1)+start,r2:(a.r2??source.rows.length)+start,c1:(a.c1??1)+left,c2:(a.c2??cols(source))+left})
        if(level)dest.row_groups.push({start:start+1,end:start+source.rows.length,level,name,collapsed:!open,summary_position:'top'})
        return {from:start+1,to:start+source.rows.length}
    }
    check_put$(area:SpreadsheetArea$){
        const {capacity,used,header}=pageLayout(this.model)
        return (this.pendingBreak?header:used)+area.model.rows.reduce((n,r)=>n+rowHeight(r),0)<=capacity
    }
}
export function pageLayout(d:DocumentJson){
    const p=d.page_settings, [,height]=physicalPage(p), capacity=(height-p.margins_mm.top-p.margins_mm.bottom)/printScale(d)
    const repeat=p.repeat_rows,header=repeat?d.rows.slice(repeat.from-1,repeat.to).reduce((n,r)=>n+rowHeight(r),0):0
    const starts=new Set<number>()
    let used=0
    for(const row of d.rows){
        const next=rowHeight(row)
        if(row.page_break_before||used>0&&used+next>capacity){
            starts.add(row.r);used=repeat&&row.r>repeat.to?header:0
        }
        used+=next
    }
    return {starts,capacity,used,header}
}
export function printScale(d:DocumentJson){
    const p=d.page_settings,[width,height]=physicalPage(p),available=width-p.margins_mm.left-p.margins_mm.right
    const widest=Math.max(1,...d.column_format_sets.map(g=>gridWidths(g).reduce((n,w)=>n+w,0)))
    if(!p.fit_to_page)return (p.scale_percent??100)/100
    const pageHeight=height-p.margins_mm.top-p.margins_mm.bottom
    const tall=p.fit_to_pages_tall?Math.max(1,pageHeight)*p.fit_to_pages_tall/Math.max(1,d.rows.reduce((sum,row)=>sum+rowHeight(row),0)):1
    return Math.min(1,Math.max(1,available)*(p.fit_to_pages_wide??1)/widest,tall)
}
