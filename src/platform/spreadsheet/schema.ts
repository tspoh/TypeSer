/** Stable JSON keys are shared by authors, the compiler and export adapters. */
export interface Font { family?: string; size_pt?: number; bold?: boolean; italic?: boolean; underline?: boolean; strikeout?: boolean }
export type EdgeStyle = 'none' | 'thin' | 'medium' | 'thick' | 'dashed' | 'dotted' | 'double'
export type Edge = EdgeStyle | {style: EdgeStyle; color?: string}
export type Border = Partial<Record<'all'|'top'|'right'|'bottom'|'left', Edge>>
export interface Format {
    font?: number; border?: number; text_color?: string; back_color?: string
    h_align?: 'auto'|'left'|'center'|'right'|'justify'; v_align?: 'top'|'center'|'bottom'
    text_placement?: 'cut'|'wrap'|'auto'|'clip'; orientation?: number; indent?: number
    padding_mm?: number[]; format?: {decimals?: number; number_format?: string; date_only?: boolean}
    contains_value?: 'parameter'|'template'|'text'
}
export interface Style extends Omit<Format,'font'|'border'> {extends?: string; font?: Font; border?: Border}
export interface Value {kind:'number'|'date'|'string'|'boolean'|'ref'; raw:number|string|boolean}
export type Detail = string|number|boolean|null|{[key:string]:Detail}|Detail[]
export interface Cell {
    c:number; format?:number; text?:string; parameter?:string; contains_value?: Format['contains_value']
    value?:Value; details?:Detail; details_parameter?:string; col_span?:number; row_span?:number; hyperlink?:boolean; note?:string
}
export interface Row {r:number; height_mm?:number|null; min_height_mm?:number; column_format_set_id:number; format?:number; page_break_before?:boolean; cells:Cell[]}
export interface Area {name:string; kind:'rows'|'columns'|'rectangle'; r1?:number; r2?:number; c1?:number; c2?:number}
export interface Grid {default_col_width_mm:number; columns:Record<number,number>}
export interface Drawing {
    id:string; kind:'picture'|'qr'|'barcode'|'line'|'rectangle'; source?:string; parameter?:string; barcode?:'ean13'|'code128'; z_index?:number
    anchor:{top_row:number;left_col:number;width_mm:number;height_mm:number;offset_top_mm?:number;offset_left_mm?:number;bottom_row?:number;right_col?:number}
}
export interface Group {start:number;end:number;level:number;name?:string;collapsed:boolean;summary_position:'top'|'bottom'}
export interface Range {from:number;to:number}
export interface PageText {enabled:boolean;left?:string;center?:string;right?:string;start_page?:number;font_index?:number}
export interface Page {
    paper_size:'a4'|'a5'|'letter'|'receipt_80mm'|'custom'; orientation:'portrait'|'landscape'; custom_width_mm?:number;custom_height_mm?:number
    margins_mm:{top:number;right:number;bottom:number;left:number}; fit_to_page:boolean;fit_to_pages_wide?:number;fit_to_pages_tall?:number;scale_percent?:number
    repeat_rows?:Range|null;repeat_columns?:Range|null;header?:PageText;footer?:PageText;black_and_white?:boolean;copies?:number
}
export interface View {fixed_top_rows?:number;fixed_left_cols?:number;show_groups?:boolean;show_grid?:boolean;show_headers?:boolean;read_only?:boolean}
export interface DocumentJson {
    schema_version:1;kind:'document'|'template';title:string;fonts:Font[];borders:Border[];formats:Format[];column_format_sets:Grid[]
    rows:Row[];named_areas:Area[];drawings:Drawing[];row_groups:Group[];column_groups:Group[];vertical_breaks:number[];page_settings:Page;view_settings:View
}
export interface TemplateCell extends Omit<Cell,'format'> {style?:string;override?:Style}
export interface Section {col_widths_mm:number[];rows:(Omit<Partial<Row>,'cells'> & {cells:TemplateCell[]})[];col_areas?:Record<string,[number,number]>;drawings?:Drawing[]}
export interface TemplateJson {schema_version:1;kind:'template';title?:string;styles?:Record<string,Style>;sections:Record<string,Section>;page_settings?:Partial<Page>;view_settings?:View}
export function emptyDocument():DocumentJson {
    return {schema_version:1,kind:'document',title:'',fonts:[{}],borders:[{}],formats:[{}],column_format_sets:[],rows:[],named_areas:[],drawings:[],row_groups:[],column_groups:[],vertical_breaks:[],
        page_settings:{paper_size:'a4',orientation:'portrait',margins_mm:{top:10,right:10,bottom:10,left:15},fit_to_page:true,copies:1},view_settings:{read_only:true,show_groups:true}}
}
export function gridWidths(grid:Grid,count=Object.keys(grid.columns).reduce((max,key)=>Math.max(max,Number(key)),0)):number[] {
    return Array.from({length:count},(_,i)=>grid.columns[i+1]??grid.default_col_width_mm)
}
export function physicalPage(page:Page):[number,number] {
    const sizes={a4:[210,297],a5:[148,210],letter:[215.9,279.4],receipt_80mm:[80,200],custom:[page.custom_width_mm??210,page.custom_height_mm??297]}
    const [w,h]=sizes[page.paper_size]
    return page.orientation==='landscape'?[h,w]:[w,h]
}
export function rowHeight(row:Row){return Math.max(row.min_height_mm??0,row.height_mm??6)}
export function intern<T>(table:T[],value:T):number {
    const key=JSON.stringify(value), index=table.findIndex(item=>JSON.stringify(item)===key)
    return index<0?table.push(value)-1:index
}
