import {checkPictureSource} from "./picture-source"
import {drawingSource,loadQR} from "./graphics"
import {pageLayout,printScale,sys_spreadsheet_document} from "./document"
import {gridWidths,physicalPage,rowHeight,type Cell,type DocumentJson,type Edge,type PageText,type Row} from "./schema"

export function escapeXml(value:unknown){return String(value??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;')}
export function styleOf(doc:DocumentJson,row:Row,cell:Cell):Record<string,string|number>{
    const f=doc.formats[cell.format??row.format??0],font=doc.fonts[f.font??0],border=doc.borders[f.border??0]
    const style:Record<string,string|number>={fontFamily:font.family??'Arial, sans-serif',fontSize:(font.size_pt??9)+'pt',fontWeight:font.bold?'bold':'normal',fontStyle:font.italic?'italic':'normal',
        textDecoration:[font.underline?'underline':'',font.strikeout?'line-through':''].filter(Boolean).join(' '),color:f.text_color??'#171717',backgroundColor:f.back_color??'transparent',
        verticalAlign:f.v_align==='center'?'middle':f.v_align??'middle',textAlign:f.h_align==='auto'||!f.h_align?(cell.value?.kind==='number'?'right':'left'):f.h_align,
        whiteSpace:f.text_placement==='wrap'?'pre-wrap':'pre',overflow:f.text_placement==='auto'?'visible':'hidden',padding:(f.padding_mm??[0.6,1.2]).map(n=>n+'mm').join(' ')}
    if(f.indent)style.paddingInlineStart=(f.indent*3+1.2)+'mm'
    if(Math.abs(f.orientation??0)===90)style.writingMode=f.orientation!>0?'sideways-lr':'vertical-rl'
    for(const side of ['top','right','bottom','left'] as const){
        const edge:Edge|undefined=border[side]??border.all;if(!edge)continue
        const kind=typeof edge==='string'?edge:edge.style
        style['border'+side[0].toUpperCase()+side.slice(1)]=({none:'0',thin:'0.2mm',medium:'0.4mm',thick:'0.7mm',dashed:'0.25mm',dotted:'0.25mm',double:'0.8mm'}[kind])+' '+(['dashed','dotted','double'].includes(kind)?kind:'solid')+' '+(typeof edge==='string'?'#333':edge.color??'#333')
    }
    return style
}
function css(style:Record<string,string|number>){return Object.entries(style).map(([k,v])=>k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())+':'+String(v).replace(/[;{}<>]/g,'')).join(';')}
export function spreadsheetRows(doc:DocumentJson):Cell[][]{
    const occupied:number[]=[],result:Cell[][]=[]
    for(const row of doc.rows){
        const cells:Cell[]=[],byCol=new Map(row.cells.map(c=>[c.c,c]))
        const grid=doc.column_format_sets[row.column_format_set_id],count=Math.max(1,...Object.keys(grid.columns).map(Number),...row.cells.map(c=>c.c+(c.col_span??1)-1))
        for(let col=1;col<=count;col++){
            if((occupied[col]??0)>=row.r)continue
            const cell=byCol.get(col)??{c:col}
            cells.push(cell)
            for(let c=col;c<col+(cell.col_span??1);c++)occupied[c]=row.r+(cell.row_span??1)-1
            col+=(cell.col_span??1)-1
        }
        result.push(cells)
    }
    return result
}
export function tableHtml(d:DocumentJson,rows:Row[],repeat:Row[]=[],materialized=spreadsheetRows(d), qr?: Awaited<ReturnType<typeof loadQR>>){
    if(!rows.length)return ''
    const grid=d.column_format_sets[rows[0].column_format_set_id],widths=gridWidths(grid)
    const rowHtml=(r:Row)=>'<tr style="height:'+rowHeight(r)+'mm">'+materialized[r.r-1].map(c=>{
        const pictures=d.drawings.filter(i=>i.anchor.top_row===r.r&&i.anchor.left_col===c.c).map(i=>{
            const a=i.anchor,src=drawingSource(i,qr);return src?'<img alt="" style="position:absolute;top:'+(a.offset_top_mm??0)+'mm;left:'+(a.offset_left_mm??0)+'mm;width:'+a.width_mm+'mm;height:'+a.height_mm+'mm;z-index:'+(i.z_index??1)+'" src="'+escapeXml(src)+'">':''
        }).join('')
        const angle=d.formats[c.format??r.format??0].orientation??0,text=escapeXml(c.text??c.value?.raw)
        const content=angle&&Math.abs(angle)!==90?'<span style="display:inline-block;transform:rotate('+(-angle)+'deg)">'+text+'</span>':text
        return '<td colspan="'+(c.col_span??1)+'" rowspan="'+(c.row_span??1)+'" style="position:relative;'+escapeXml(css(styleOf(d,r,c)))+'">'+content+pictures+'</td>'
    }).join('')+'</tr>'
    return '<table style="width:'+widths.reduce((a,b)=>a+b,0)+'mm"><colgroup>'+widths.map(w=>'<col style="width:'+w+'mm">').join('')+'</colgroup>'+(repeat.length?'<thead>'+repeat.map(rowHtml).join('')+'</thead>':'')+'<tbody>'+rows.map(rowHtml).join('')+'</tbody></table>'
}
function pageContent(text:string,d:DocumentJson,counter:string,totalPages:number){
    const date=new Date()
    return text.split(/(\[&(?:Page|Pages|Date|Time|Title)\])/g).map(t=>t==='[&Page]'?'counter('+counter+')':t==='[&Pages]'?JSON.stringify(String(totalPages)):JSON.stringify(t==='[&Title]'?d.title:t==='[&Date]'?[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-'):t==='[&Time]'?date.toTimeString().slice(0,5):t).replace(/</g,'\\3c ')).join(' ')
}
function printBands(d:DocumentJson):DocumentJson[]{
    if(!d.vertical_breaks.length||!d.rows.length)return [d]
    const end=d.column_format_sets.reduce((max,g)=>Math.max(max,gridWidths(g).length),0)
    const stops=[...new Set(d.vertical_breaks.filter(n=>n>0&&n<end))].sort((a,b)=>a-b)
    if(!stops.length)return [d]
    const original=new sys_spreadsheet_document(d),result:DocumentJson[]=[]
    let next=1
    for(const last of [...stops,end]){
        const band=new sys_spreadsheet_document(),repeat=d.page_settings.repeat_columns
        if(next>1&&repeat&&repeat.from<next){
            band.put$(original.get_area$('C'+repeat.from+':C'+Math.min(next-1,repeat.to)))
            band.join$(original.get_area$('C'+next+':C'+last))
        }else band.put$(original.get_area$('C'+next+':C'+last))
        Object.assign(band.model,{title:d.title,page_settings:d.page_settings,view_settings:d.view_settings})
        result.push(band.model);next=last+1
    }
    return result
}
export async function standaloneHtml(documents:DocumentJson[],copies=1){
    const qr = documents.some(d => d.drawings.some(i => i.kind === "qr" && i.source)) ? await loadQR() : undefined
    if(!Number.isInteger(copies)||copies<1||copies>99)throw Error('Copies must be between 1 and 99')
    const pages:string[]=[],styles:string[]=[],counters:string[]=[]
    const bands=documents.flatMap((document,index)=>{
        const parts=printBands(document)
        const totalPages=parts.reduce((sum,part)=>sum+1+pageLayout(part).starts.size,0)
        return parts.map((part,band)=>({part,documentIndex:index,band,totalPages}))
    })
    for(let copy=0;copy<copies;copy++)for(const {part:d,documentIndex,band,totalPages} of bands){
        const sheetName='sheet'+copy+'_'+documentIndex
        const name=band===0?sheetName:sheetName+'Band'+band
        const p=d.page_settings,m=p.margins_mm,[w,h]=physicalPage(p),materialized=spreadsheetRows(d)
        const firstPage=p.header?.start_page??p.footer?.start_page??1,counter=sheetName+'Number'
        if(band===0)counters.push(counter+' '+(firstPage-1))
        function marginBox(edge:string,group?:PageText){
            if(!group?.enabled)return ''
            const font=group.font_index===undefined?undefined:d.fonts[group.font_index]
            const appearance=font?';'+css({fontFamily:font.family??'Arial',fontWeight:font.bold?'bold':'normal',fontStyle:font.italic?'italic':'normal',fontSize:(font.size_pt??9)+'pt'}):''
            return (['left','center','right'] as const).map(k=>'@'+edge+'-'+k+'{content:'+pageContent(group[k]??'',d,counter,totalPages)+appearance+'}').join('')
        }
        styles.push('@page '+name+'{size:'+w+'mm '+h+'mm;margin:'+m.top+'mm '+m.right+'mm '+m.bottom+'mm '+m.left+'mm;'+'counter-increment:page '+counter+';'+marginBox('top',p.header)+marginBox('bottom',p.footer)+'}')
        if (p.black_and_white) styles.push('article[data-sheet="'+name+'"] td{color:black!important;background-color:white!important;border-color:black!important}article[data-sheet="'+name+'"] img{filter:grayscale(1)}')
        const headers=p.repeat_rows?d.rows.slice(p.repeat_rows.from-1,p.repeat_rows.to):[]
        let html='',block:Row[]=[],afterBreak=false
        function flush(){
            if(!block.length)return
            const match=headers.length&&block[0].r>=headers[0].r&&block[0].column_format_set_id===headers[0].column_format_set_id
            const body=match?block.filter(r=>!headers.includes(r)):block
            if(body.length)html+='<div'+(afterBreak?' class="page-break"':'')+'>'+tableHtml(d,body,match?headers:[],materialized,qr)+'</div>'
            else html+=tableHtml(d,block,[],materialized,qr)
            block=[]
        }
        for(const row of d.rows){
            if(row.page_break_before||block.length&&block[0].column_format_set_id!==row.column_format_set_id){flush();afterBreak=!!row.page_break_before}
            block.push(row)
        }
        flush()
        pages.push('<article data-sheet="'+name+'" style="page:'+name+';"><div style="zoom:'+printScale(d)+'">'+html+'</div></article>')
    }
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>'+escapeXml(documents[0]?.title??'Print')+'</title><style>body{margin:0;background:white;color:black}table{border-collapse:collapse;table-layout:fixed}td{box-sizing:border-box}tr{break-inside:avoid}thead{display:table-header-group}article+article,.page-break{break-before:page}*{print-color-adjust:exact}'+styles.join('')+(counters.length?'html{counter-reset:'+counters.join(' ')+'}':'')+'</style></head><body>'+pages.join('')+'</body></html>'
}
/** Resolve application assets while the user still has an authenticated session. */
export async function downloadableHtml(documents:DocumentJson[]){
    const sources=new Map<string,Promise<string>>()
    const copies=documents.map(d=>({...d,drawings:d.drawings.map(item=>({...item}))}))
    for(const doc of copies)for(const picture of doc.drawings){
        if(picture.kind!=='picture'||!picture.source||picture.source.startsWith('data:'))continue
        let embedded=sources.get(picture.source)
        if(!embedded){
            const source=checkPictureSource(picture.source)
            embedded=fetch(source,{credentials:new URL(source,location.origin).origin===location.origin?'same-origin':'omit',redirect:'error'}).then(async response=>{
                if(!/^image\/(png|jpeg|gif|webp|svg\+xml)(?:;|$)/i.test(response.headers.get('Content-Type')??''))throw Error('Expected a spreadsheet image')
                if(!response.ok)throw Error('Could not embed spreadsheet image ('+response.status+')')
                const blob=await response.blob()
                return new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob)})
            })
            sources.set(picture.source,embedded)
        }
        picture.source=await embedded
    }
    return standaloneHtml(copies)
}
export async function printDocuments(documents:DocumentJson[],copies=1){
    const frame=document.createElement('iframe')
    frame.title='Print documents';frame.style.cssText='position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0'
    const ready=new Promise<void>((ok,fail)=>{frame.onload=()=>ok();frame.onerror=()=>fail(Error('Print frame failed to load'))})
    frame.srcdoc=await standaloneHtml(documents,copies);document.body.appendChild(frame)
    try{await ready;const w=frame.contentWindow!,d=w.document
        await Promise.all([d.fonts.ready,...Array.from(d.images,i=>i.decode())])
        w.addEventListener('afterprint',()=>frame.remove(),{once:true});w.focus();w.print()
    }catch(error){frame.remove();throw error}
}
export function downloadFile(name:string,content:BlobPart,type:string){const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
