import {MAX_SAFE_NUMBER_DIGITS$} from "src/platform/core/format"
import {checkPictureSource} from "./picture-source"
import {emptyDocument,intern,type TemplateJson,type DocumentJson,type Style,type Grid,type Row,type Cell,type Format,type Drawing} from "./schema"

function requireValue(ok:unknown,label:string):asserts ok {if(!ok) throw new Error("Invalid spreadsheet " + label)}
function integral(n:unknown,max:number){return typeof n==="number" && Number.isInteger(n) && n>0 && n<=max}
function measure(n:unknown){return typeof n==="number" && Number.isFinite(n) && n>0 && n<=10000}
const bounds=(value:unknown,min:number,max:number)=>typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max
const optional=(value:unknown,check:(v:unknown)=>boolean)=>value===undefined||check(value)
const color=(v:unknown)=>typeof v==='string'&&/^#[a-f\d]{6}$/i.test(v)
const flag=(v:unknown)=>typeof v==='boolean'
const word=(v:unknown)=>typeof v==='string'
const enumValue=(v:unknown,allowed:readonly string[])=>typeof v==='string'&&allowed.includes(v)

function validateAppearance(d:DocumentJson){
    for(const font of d.fonts){
        requireValue(font&&optional(font.family,v=>typeof v==='string'&&v.length<=160&&/^[\p{L}\p{N} ,._-]+$/u.test(v))&&optional(font.size_pt,v=>bounds(v,1,409)),'font')
        requireValue([font.bold,font.italic,font.underline,font.strikeout].every(v=>optional(v,flag)),'font option')
    }
    for(const border of d.borders)for(const [side,line] of Object.entries(border)){
        const style=typeof line==='string'?line:line?.style
        requireValue(['all','top','right','bottom','left'].includes(side)&&enumValue(style,['none','thin','medium','thick','dashed','dotted','double']),'border')
        if(typeof line==='object')requireValue(optional(line.color,color),'border color')
    }
    for(const f of d.formats){
        requireValue(optional(f.h_align,v=>enumValue(v,['auto','left','right','center','justify']))&&optional(f.v_align,v=>enumValue(v,['top','center','bottom'])),'alignment')
        requireValue(optional(f.text_placement,v=>enumValue(v,['auto','wrap','cut','clip']))&&optional(f.contains_value,v=>enumValue(v,['parameter','template','text'])),'cell mode')
        requireValue(optional(f.orientation,v=>Number.isInteger(v)&&bounds(v,-90,90))&&optional(f.indent,v=>Number.isInteger(v)&&bounds(v,0,250)),'rotation or indent')
        requireValue(optional(f.padding_mm,v=>Array.isArray(v)&&v.length>=1&&v.length<=4&&v.every(n=>bounds(n,0,100))),'cell padding')
        requireValue(optional(f.format?.date_only,flag)&&optional(f.format?.number_format,word),'value format')
    }
}
function validateSettings(d:DocumentJson){
    const p=d.page_settings, v=d.view_settings
    requireValue(typeof d.title==='string'&&flag(p.fit_to_page)&&optional(p.black_and_white,flag),'page options')
    requireValue([p.custom_width_mm,p.custom_height_mm].every(n=>optional(n,measure))&&optional(p.fit_to_pages_wide,n=>integral(n,255))&&optional(p.fit_to_pages_tall,n=>Number.isInteger(n)&&bounds(n,0,255)),'page dimensions')
    for(const [range,max] of [[p.repeat_rows,1048576],[p.repeat_columns,16384]] as const)if(range!=null)requireValue(integral(range.from,range.to)&&integral(range.to,max),'repeat range')
    for(const banner of [p.header,p.footer])if(banner)requireValue(flag(banner.enabled)&&[banner.left,banner.center,banner.right].every(t=>optional(t,word))&&optional(banner.start_page,n=>integral(n,65535))&&optional(banner.font_index,n=>Number.isInteger(n)&&bounds(n,0,d.fonts.length-1)),'page text')
    requireValue(v&&[v.read_only,v.show_groups,v.show_grid,v.show_headers].every(n=>optional(n,flag))&&[v.fixed_top_rows,v.fixed_left_cols].every(n=>optional(n,i=>Number.isInteger(i)&&bounds(i,0,1048576))),'view settings')
    requireValue(d.vertical_breaks.every(n=>integral(n,16384)),'vertical break')
}
function mergeStyle(base:Style,style:Style):Style {
    const {extends:parent,...own}=style
    return {...base,...own,font:{...base.font,...own.font},border:{...base.border,...own.border},format:{...base.format,...own.format}}
}
function addFormat(doc:DocumentJson,style:Style):number {
    const {font,border,extends:parent,...format}=style
    return intern(doc.formats,{...format,font:intern(doc.fonts,font??{}),border:intern(doc.borders,border??{})})
}
function checkDrawing(item:Drawing,maxRow:number){
    const a=item.anchor
    requireValue(['picture','line','rectangle','barcode','qr'].includes(item.kind)&&typeof item.id==='string'&&a&&integral(a.top_row,maxRow)&&integral(a.left_col,16384)&&measure(a.width_mm)&&measure(a.height_mm),'drawing '+item.id)
    requireValue(optional(a.offset_top_mm,v=>bounds(v,-10000,10000))&&optional(a.offset_left_mm,v=>bounds(v,-10000,10000))&&optional(item.z_index,v=>Number.isInteger(v)&&bounds(v,-10000,10000)),'drawing position')
    requireValue(optional(a.bottom_row,v=>integral(v,maxRow)&&Number(v)>=a.top_row)&&optional(a.right_col,v=>integral(v,16384)&&Number(v)>=a.left_col),'drawing end')
    requireValue(optional(item.source,word)&&optional(item.parameter,word)&&optional(item.barcode,v=>enumValue(v,['code128','ean13'])),'drawing content')
    if(item.kind==='picture' && item.source) checkPictureSource(item.source)
}
function compile(t:TemplateJson):DocumentJson {
    const d=emptyDocument(), cache=new Map<string,Style>(), styles=t.styles??{}
    const style=(name?:string,path:string[]=[]):Style=>{
        if(!name)return {}
        const hit=cache.get(name);if(hit)return hit
        requireValue(Object.hasOwn(styles,name)&&!path.includes(name),'style '+[...path,name].join(' → '))
        const value=mergeStyle(style(styles[name].extends,[...path,name]),styles[name]);cache.set(name,value);return value
    }
    for(const name of Object.keys(styles))style(name)
    requireValue(t.sections&&typeof t.sections==='object'&&!Array.isArray(t.sections)&&Object.keys(t.sections).length>0,'sections')
    d.kind='template';d.title=t.title??'';d.page_settings={...d.page_settings,...t.page_settings,margins_mm:{...d.page_settings.margins_mm,...t.page_settings?.margins_mm}}
    d.view_settings={...d.view_settings,...t.view_settings}
    for(const [name,section] of Object.entries(t.sections)){
        requireValue(name.length&&!name.includes('|')&&Array.isArray(section.rows)&&section.rows.length,'section '+name)
        requireValue(Array.isArray(section.col_widths_mm)&&section.col_widths_mm.length>0&&section.col_widths_mm.length<=16384&&section.col_widths_mm.every(measure),'column widths in '+name)
        const grid:Grid={default_col_width_mm:20,columns:Object.fromEntries(section.col_widths_mm.map((w,i)=>[i+1,w]))}
        const gridId=intern(d.column_format_sets,grid),first=d.rows.length+1
        for(const [index,source] of section.rows.entries()){
            const local=source.r??index+1
            requireValue(integral(local,1048576)&&local>=d.rows.length-first+2,'local row in '+name)
            while(d.rows.length<first+local-2)d.rows.push({r:d.rows.length+1,column_format_set_id:gridId,cells:[]})
            const cells=source.cells.map(({style:styleName,override,...cell})=>{
                requireValue(cell.c+(cell.col_span??1)-1<=section.col_widths_mm.length,'cell outside '+name)
                return {...cell,format:addFormat(d,mergeStyle(style(styleName),override??{}))}
            })
            d.rows.push({...source,cells,r:first+local-1,column_format_set_id:gridId})
        }
        const last=d.rows.length
        for(let i=first-1;i<last;i++)for(const cell of d.rows[i].cells)requireValue(i+(cell.row_span??1)<=last,'vertical merge outside '+name)
        d.named_areas.push({name,kind:'rows',r1:first,r2:last,c1:1,c2:section.col_widths_mm.length})
        for(const [col,[c1,c2]] of Object.entries(section.col_areas??{})){
            requireValue(integral(c1,c2)&&integral(c2,section.col_widths_mm.length),'column area '+col)
            d.named_areas.push({name:name+'|'+col,kind:'rectangle',r1:first,r2:last,c1,c2})
        }
        for(const item of section.drawings??[]){
            checkDrawing(item,last-first+1)
            d.drawings.push({...item,anchor:{...item.anchor,top_row:first+item.anchor.top_row-1,...(item.anchor.bottom_row?{bottom_row:first+item.anchor.bottom_row-1}:{})}})
        }
    }
    return d
}
function validate(d:DocumentJson){
    for(const list of [d.rows,d.formats,d.fonts,d.borders,d.drawings,d.column_format_sets,d.named_areas,d.row_groups,d.column_groups,d.vertical_breaks])requireValue(Array.isArray(list),'collection')
    requireValue(d.rows.length<=1048576 && d.formats.length>0 && d.fonts.length>0 && d.borders.length>0,'tables')
    const pg=d.page_settings
    requireValue(pg && ['a4','a5','letter','receipt_80mm','custom'].includes(pg.paper_size)&&['portrait','landscape'].includes(pg.orientation),'paper')
    requireValue(pg.margins_mm && ['top','right','bottom','left'].every(k=>{const v=pg.margins_mm[k as keyof typeof pg.margins_mm];return Number.isFinite(v)&&v>=0&&v<1000}),'page margins')
    requireValue(integral(pg.copies??1,99)&&integral(pg.scale_percent??100,400),'page scale or copies')
    validateSettings(d);validateAppearance(d)
    for(const g of d.column_format_sets)requireValue(g&&measure(g.default_col_width_mm)&&Object.entries(g.columns).every(([i,w])=>integral(Number(i),16384)&&measure(w)),'grid')
    const index=(n:number|undefined,limit:number)=>n===undefined || (Number.isInteger(n)&&n>=0&&n<limit)
    for(const f of d.formats){
        requireValue(index(f.font,d.fonts.length)&&index(f.border,d.borders.length),'style reference')
        for(const c of [f.back_color,f.text_color])if(c)requireValue(/^#[a-f\d]{6}$/i.test(c),'color')
        if(f.format?.decimals!==undefined)requireValue(Number.isInteger(f.format.decimals)&&f.format.decimals>=0&&f.format.decimals<=MAX_SAFE_NUMBER_DIGITS$,'precision')
    }
    let previous=0
    const normalized:Row[]=[], occupied=new Map<number,number>()
    let previousGrid:number|undefined,mergedThrough=0
    for(const row of d.rows){
        requireValue(integral(row.r,1048576)&&row.r>previous&&index(row.column_format_set_id,d.column_format_sets.length)&&Number.isInteger(row.column_format_set_id)&&index(row.format,d.formats.length)&&Array.isArray(row.cells),'row '+row.r)
        if(previousGrid!==undefined&&previousGrid!==row.column_format_set_id)requireValue(mergedThrough<=previous,'vertical merge across column formats')
        previousGrid=row.column_format_set_id
        while(previous<row.r-1)normalized.push({r:++previous,cells:[],column_format_set_id:row.column_format_set_id})
        if(row.min_height_mm!==undefined)requireValue(measure(row.min_height_mm),'minimum height')
        requireValue(optional(row.page_break_before,flag),'row break')
        if(row.height_mm!=null)requireValue(measure(row.height_mm),'row height')
        row.cells.sort((a,b)=>a.c-b.c)
        for(const cell of row.cells){
            requireValue(integral(cell.c,16384)&&integral(cell.col_span??1,16385-cell.c)&&integral(cell.row_span??1,1048577-row.r)&&index(cell.format,d.formats.length),'cell '+row.r+','+cell.c)
            mergedThrough=Math.max(mergedThrough,row.r+(cell.row_span??1)-1)
            for(let c=cell.c;c<cell.c+(cell.col_span??1);c++){requireValue((occupied.get(c)??0)<row.r,'overlapping cell');occupied.set(c,row.r+(cell.row_span??1)-1)}
            requireValue(optional(cell.parameter,word)&&optional(cell.details_parameter,word)&&optional(cell.note,word)&&optional(cell.hyperlink,flag)&&optional(cell.contains_value,v=>enumValue(v,['text','parameter','template'])),'cell attributes')
            const grid=d.column_format_sets[row.column_format_set_id],end=cell.c+(cell.col_span??1)-1
            if(grid.columns[end]===undefined)grid.columns[end]=grid.default_col_width_mm
            requireValue(cell.text===undefined||typeof cell.text==='string','cell text')
            if(cell.value){const {kind,raw}=cell.value;requireValue(kind==='number'?typeof raw==='number'&&Number.isFinite(raw):kind==='boolean'?typeof raw==='boolean': ['string','ref','date'].includes(kind)&&typeof raw==='string'&&(kind!=='date'||Number.isFinite(Date.parse(raw))),'typed cell value')}
        }
        normalized.push(row);previous=row.r
    }
    for(const end of occupied.values())requireValue(end<=previous,'vertical merge outside sheet')
    d.rows=normalized
    for(const a of d.named_areas)requireValue(typeof a.name==='string'&&['rows','columns','rectangle'].includes(a.kind)&&integral(a.r1??1,Math.max(previous,1))&&integral(a.r2??a.r1??1,Math.max(previous,1))&&(a.r1??1)<=(a.r2??previous)&&integral(a.c1??1,a.c2??16384)&&integral(a.c2??1,16384),'named area')
    for(const item of d.drawings)checkDrawing(item,previous)
    for(const groups of [d.row_groups,d.column_groups])for(const g of groups)requireValue(flag(g.collapsed)&&enumValue(g.summary_position,['top','bottom'])&&optional(g.name,word)&&integral(g.level,8)&&integral(g.start,g.end)&&integral(g.end,groups===d.row_groups?previous:16384),'group bounds')
    return d
}
export function readSpreadsheet(input:unknown):DocumentJson {
    const data=typeof input==='string'?JSON.parse(input):structuredClone(input)
    requireValue(data&&data.schema_version===1&&['template','document'].includes(data.kind),'schema version or kind')
    return validate('sections' in data?(requireValue(data.kind==='template','sections in document'),compile(data)):{...emptyDocument(),...data})
}
