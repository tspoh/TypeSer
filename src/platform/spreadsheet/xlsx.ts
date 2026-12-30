import {drawingSource,rasterMark} from "./graphics"
import {escapeXml as x} from "./output"
import {gridWidths,intern,rowHeight,type Border,type Cell,type DocumentJson,type Drawing,type PageText,type Row} from "./schema"
import {zipFiles} from "./zip"

function column(n:number){let label='';while(n>0){label=String.fromCharCode(65+(n-1)%26)+label;n=Math.floor((n-1)/26)}return label}
// A timestamp without a zone is a spreadsheet wall time, independent of the exporter's time zone.
function dateMillis(raw:string){
    return Date.parse(/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/.test(raw) ? raw.replace(" ","T")+"Z" : raw)
}
function sharedGrid(doc:DocumentJson){
    const edges=doc.column_format_sets.map(g=>{const boundaries=[0];for(const width of gridWidths(g))boundaries.push(boundaries[boundaries.length-1]+width);return boundaries})
    const points:number[]=[], indices=edges.map(():number[]=>[])
    const byPosition=new Map<number,{grid:number;edge:number}[]>()
    edges.forEach((grid, index)=>grid.forEach((position,edge)=>{
        const members=byPosition.get(position)??[]
        members.push({grid:index,edge});byPosition.set(position,members)
    }))
    const seen=new Set<number>()
    for(const [position,members] of [...byPosition].sort(([a],[b])=>a-b)){
        if(!points.length||position-points.at(-1)!>0.8||members.some(item=>seen.has(item.grid))){
            points.push(position);seen.clear()
        }
        for(const {grid,edge} of members){indices[grid][edge]=points.length-1;seen.add(grid)}
    }
    if(points.length>16385)throw Error("Worksheet exceeds Excel's column limit")
    return {points,at:(grid:number,col:number)=>indices[grid]?.[Math.min(col-1,indices[grid].length-1)]??0}

}
function borderXml(border:Border){
    return '<border>'+(['left','right','top','bottom'] as const).map(side=>{const line=border[side]??border.all,style=typeof line==='string'?line:line?.style
        return line&&style!=='none'?' <'+side+' style="'+x(style)+'"><color rgb="FF'+x((typeof line==='string'?'#333333':line.color??'#333333').slice(1))+'"/></'+side+'>':'<'+side+'/>'
    }).join('')+'<diagonal/></border>'
}
async function media(d:Drawing){
    if(d.kind!=='picture'){const bytes=await rasterMark(d);return bytes?{ext:'png',bytes}:undefined}
    const src=drawingSource(d);if(!src)return
    if(typeof document!=='undefined'&&!src.startsWith('data:image/png')){
        const img=new Image();if(new URL(src,location.href).origin!==location.origin&&!src.startsWith('data:'))img.crossOrigin='anonymous';img.src=src;await img.decode()
        const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.ceil(d.anchor.width_mm*10));canvas.height=Math.max(1,Math.ceil(d.anchor.height_mm*10))
        canvas.getContext('2d')!.drawImage(img,0,0,canvas.width,canvas.height)
        const raw=canvas.toDataURL('image/png').split(',')[1];return {ext:'png',bytes:Uint8Array.from(atob(raw),c=>c.charCodeAt(0))}
    }
    if(!src.startsWith('data:'))throw Error('Workbook images must be embedded or loaded in a browser')
    const comma=src.indexOf(','),type=src.slice(5,comma),ext=type.includes('svg')?'svg':type.includes('jpeg')?'jpeg':type.includes('png')?'png':type.includes('gif')?'gif':'webp'
    if(ext==='svg'||ext==='webp')throw Error('Rasterize SVG and WebP spreadsheet pictures in a browser before Node export')
    const bytes=type.includes(';base64')?Uint8Array.from(atob(src.slice(comma+1)),c=>c.charCodeAt(0)):new TextEncoder().encode(decodeURIComponent(src.slice(comma+1)))
    return {ext,bytes}
}
export async function spreadsheetXlsx(doc:DocumentJson):Promise<ArrayBuffer>{
    const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',pkg='http://schemas.openxmlformats.org/package/2006/relationships'
    const files=new Map<string,string|Uint8Array>(),relationship=(items:[string,string][])=>'<Relationships xmlns="'+pkg+'">'+items.map(([type,path],i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/'+type+'" Target="'+path+'"/>').join('')+'</Relationships>'
    const grid=sharedGrid(doc),shared:string[]=[],strings=new Map<string,number>(),merges:string[]=[],formats:string[]=[],fonts:string[]=[],fills=['<fill><patternFill patternType="none"/></fill>','<fill><patternFill patternType="gray125"/></fill>'],numFmts:string[]=[]
    const borders=doc.borders.map(borderXml)
    function format(row:Row,cell:Cell,borderId?:number){
        const f=doc.formats[cell.format??row.format??0],font=doc.fonts[f.font??0]
        const fontId=intern(fonts,'<font>'+(font.bold?'<b/>':'')+(font.italic?'<i/>':'')+(font.underline?'<u/>':'')+(font.strikeout?'<strike/>':'')+'<sz val="'+(font.size_pt??9)+'"/><color rgb="FF'+(f.text_color??'#171717').slice(1)+'"/><name val="'+x(font.family??'Arial')+'"/></font>')
        const fill=f.back_color?intern(fills,'<fill><patternFill patternType="solid"><fgColor rgb="FF'+f.back_color.slice(1)+'"/><bgColor indexed="64"/></patternFill></fill>'):0
        const decimals=f.format?.decimals
        const number=cell.value?.kind==='date'?(f.format?.date_only===false?22:14):decimals===undefined?0:164+intern(numFmts,'#,##0'+(decimals?'.'+'0'.repeat(decimals):''))
        return intern(formats,'<xf numFmtId="'+number+'" fontId="'+fontId+'" fillId="'+fill+'" borderId="'+(borderId??f.border??0)+'" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="'+(f.h_align&&f.h_align!=='auto'?f.h_align:'general')+'" vertical="'+(f.v_align??'center')+'" wrapText="'+(f.text_placement==='wrap'?1:0)+'" textRotation="'+((f.orientation??0)<0?90-(f.orientation??0):f.orientation??0)+'" indent="'+(f.indent??0)+'"/></xf>')
    }
    format({cells:[],r:1,column_format_set_id:0},{c:1})
    const cellsByRow=new Map<number,Map<number,string>>()
    const put=(row:number,col:number,xml:string)=>{
        const cells=cellsByRow.get(row)??new Map<number,string>()
        if(cells.has(col))throw Error("Overlapping spreadsheet cells at "+column(col)+row)
        cells.set(col,xml);cellsByRow.set(row,cells)
    }
    for(const row of doc.rows)for(const cell of row.cells){
        const c=grid.at(row.column_format_set_id,cell.c)+1,end=Math.max(c,grid.at(row.column_format_set_id,cell.c+(cell.col_span??1))),endRow=row.r+(cell.row_span??1)-1
        const addr=column(c)+row.r, value=cell.value
        const millis=value?.kind==='date'?dateMillis(String(value.raw)):NaN
        let type='s',v:string|number|undefined
        if(value==null&&cell.text==null)v=undefined
        else if(value?.kind==='number'){type='n';v=Number(value.raw)}
        else if(millis>=Date.UTC(1900,0,1)){type='n';v=millis/86400000+25569;if(Number(v)<61)v--}
        else if(value?.kind==='boolean'){type='b';v=value.raw?1:0}
        else {const text=cell.text??String(value?.raw??'');let index=strings.get(text);if(index===undefined){index=shared.push(text)-1;strings.set(text,index)}v=index}
        const content=v===undefined?'"/>':'" t="'+type+'"><v>'+v+'</v></c>'
        if(end===c&&endRow===row.r){
            put(row.r,c,'<c r="'+addr+'" s="'+format(row,cell)+content)
            continue
        }
        merges.push('<mergeCell ref="'+addr+':'+column(end)+endRow+'"/>')
        const base=doc.borders[doc.formats[cell.format??row.format??0].border??0]
        for(let y=row.r;y<=endRow;y++)for(let x=c;x<=end;x++){
            const edge:Border={}
            if(x===c)edge.left=base.left??base.all
            if(x===end)edge.right=base.right??base.all
            if(y===row.r)edge.top=base.top??base.all
            if(y===endRow)edge.bottom=base.bottom??base.all
            const id=format(row,cell,intern(borders,borderXml(edge)))
            const payload=y===row.r&&x===c ? content : '"/>'
            put(y,x,'<c r="'+column(x)+y+'" s="'+id+payload)
        }
    }
    const rowXml=doc.rows.map(row=>{
        const groups=doc.row_groups.filter(g=>row.r>=g.start&&row.r<=g.end)
        const summary=doc.row_groups.some(g=>g.collapsed&&(g.summary_position==='top'?g.start-1:g.end+1)===row.r)
        const height=row.height_mm==null?'':' ht="'+(rowHeight(row)*72/25.4).toFixed(3)+'" customHeight="1"'
        const cells=[...(cellsByRow.get(row.r)??[])].sort(([a],[b])=>a-b).map(([,value])=>value).join('')
        return '<row r="'+row.r+'"'+height+' outlineLevel="'+Math.min(7,Math.max(0,...groups.map(g=>g.level)))+'"'+(groups.some(g=>g.collapsed)?' hidden="1"':'')+(summary?' collapsed="1"':'')+'>'+cells+'</row>'
    }).join('')
    const styles='<styleSheet xmlns="'+main+'"><numFmts count="'+numFmts.length+'">'+numFmts.map((s,i)=>'<numFmt numFmtId="'+(164+i)+'" formatCode="'+x(s)+'"/>').join('')+'</numFmts><fonts count="'+fonts.length+'">'+fonts.join('')+'</fonts><fills count="'+fills.length+'">'+fills.join('')+'</fills><borders count="'+borders.length+'">'+borders.join('')+'</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="'+formats.length+'">'+formats.join('')+'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
    files.set('xl/styles.xml',styles)
    files.set('xl/sharedStrings.xml','<sst xmlns="'+main+'" uniqueCount="'+shared.length+'">'+shared.map(t=>'<si><t xml:space="preserve">'+x(t)+'</t></si>').join('')+'</sst>')
    const overrides:Record<string,string>={'/xl/workbook.xml':'spreadsheetml.sheet.main','/xl/worksheets/sheet1.xml':'spreadsheetml.worksheet','/xl/styles.xml':'spreadsheetml.styles','/xl/sharedStrings.xml':'spreadsheetml.sharedStrings'}
    const images:[string,string][]=[],anchors:string[]=[],types=new Map<string,string>()
    for(const drawing of doc.drawings){
        const asset=await media(drawing);if(!asset)continue
        const a=drawing.anchor,n=anchors.length+1,path='media/image'+n+'.'+asset.ext,emu=(mm:number)=>Math.round(mm*36000)
        files.set('xl/'+path,asset.bytes);images.push(['image','../'+path]);types.set(asset.ext,asset.ext==='svg'?'image/svg+xml':'image/'+asset.ext)
        anchors.push('<xdr:oneCellAnchor><xdr:from><xdr:col>'+grid.at(doc.rows[a.top_row-1].column_format_set_id,a.left_col)+'</xdr:col><xdr:colOff>'+emu(a.offset_left_mm??0)+'</xdr:colOff><xdr:row>'+(a.top_row-1)+'</xdr:row><xdr:rowOff>'+emu(a.offset_top_mm??0)+'</xdr:rowOff></xdr:from><xdr:ext cx="'+emu(a.width_mm)+'" cy="'+emu(a.height_mm)+'"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="'+n+'" name="'+x(drawing.id)+'"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId'+n+'"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+emu(a.width_mm)+'" cy="'+emu(a.height_mm)+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>')
    }
    if(images.length){
        overrides['/xl/drawings/drawing1.xml']='drawing'
        files.set('xl/drawings/drawing1.xml','<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="'+rel+'">'+anchors.join('')+'</xdr:wsDr>')
        files.set('xl/drawings/_rels/drawing1.xml.rels',relationship(images));files.set('xl/worksheets/_rels/sheet1.xml.rels',relationship([['drawing','../drawings/drawing1.xml']]))
    }
    const viewGrid=doc.rows[0]?.column_format_set_id??0
    const p=doc.page_settings,m=p.margins_mm,rep=p.repeat_rows,rc=p.repeat_columns,titles=[...(rep?['Sheet1!$'+rep.from+':$'+rep.to]:[]),...(rc?['Sheet1!$'+column(grid.at(viewGrid,rc.from)+1)+':$'+column(grid.at(viewGrid,rc.to+1))]:[])]
    files.set('xl/workbook.xml','<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets>'+(titles.length?'<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'+titles.join(',')+'</definedName></definedNames>':'')+'</workbook>')
    const breaks=(name:string,input:number[],limit:number)=>{
        const indices=[...new Set(input)].sort((a,b)=>a-b)
        return indices.length?'<'+name+' count="'+indices.length+'" manualBreakCount="'+indices.length+'">'+indices.map(i=>'<brk id="'+i+'" min="0" max="'+limit+'" man="1"/>').join('')+'</'+name+'>':''
    }
    const columns=grid.points.slice(1).map((pos,i)=>{const gs=doc.column_groups.filter(g=>i>=grid.at(viewGrid,g.start)&&i<grid.at(viewGrid,g.end+1));return '<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+Math.max(.1,(pos-grid.points[i])*96/25.4/7).toFixed(4)+'" customWidth="1" outlineLevel="'+Math.min(7,Math.max(0,...gs.map(g=>g.level)))+'"'+(gs.some(g=>g.collapsed)?' hidden="1"':'')+'/>'})
    const bannerText=(banner:PageText|undefined)=>{
        if(!banner?.enabled)return ''
        const macros:Record<string,string>={'[&Page]':'&P','[&Pages]':'&N','[&Date]':'&D','[&Time]':'&T','[&Title]':doc.title.replaceAll('&','&&')}
        const parts=[['L',banner.left],['C',banner.center],['R',banner.right]] as const
        return x(parts.filter(([,value])=>value).map(([position,value])=>'&'+position+value!.split(/(\[&(?:Page|Pages|Date|Time|Title)\])/g).map(part=>macros[part]??part.replaceAll('&','&&')).join('')).join(''))
    }
    const top=doc.view_settings.fixed_top_rows??0,left=doc.view_settings.fixed_left_cols??0
    const xSplit=left&&doc.rows.length?grid.at(doc.rows[0].column_format_set_id,left+1):0
    const panes=top||xSplit?'<sheetViews><sheetView workbookViewId="0"><pane xSplit="'+xSplit+'" ySplit="'+top+'" topLeftCell="'+column(xSplit+1)+(top+1)+'" activePane="'+(xSplit&&top?'bottomRight':top?'bottomLeft':'topRight')+'" state="frozen"/></sheetView></sheetViews>':''
    const headers=p.header?.enabled||p.footer?.enabled?'<headerFooter><oddHeader>'+bannerText(p.header)+'</oddHeader><oddFooter>'+bannerText(p.footer)+'</oddFooter></headerFooter>':''
    const paperSize=p.paper_size==='custom'||p.paper_size==='receipt_80mm'?'paperWidth="'+(p.paper_size==='receipt_80mm'?80:p.custom_width_mm??210)+'mm" paperHeight="'+(p.paper_size==='receipt_80mm'?200:p.custom_height_mm??297)+'mm"':'paperSize="'+({a4:9,a5:11,letter:1}[p.paper_size])+'"'
    const firstPage=p.header?.start_page??p.footer?.start_page
    const numbering=firstPage?' firstPageNumber="'+firstPage+'" useFirstPageNumber="1"':''
    files.set('xl/worksheets/sheet1.xml','<worksheet xmlns="'+main+'" xmlns:r="'+rel+'"><sheetPr><outlinePr summaryBelow="'+(doc.row_groups.length>0&&doc.row_groups.every(g=>g.summary_position==='bottom')?1:0)+'"/><pageSetUpPr fitToPage="'+(p.fit_to_page?1:0)+'"/></sheetPr>'+panes+(columns.length?'<cols>'+columns.join('')+'</cols>':'')+'<sheetData>'+rowXml+'</sheetData>'+(merges.length?'<mergeCells count="'+merges.length+'">'+merges.join('')+'</mergeCells>':'')+'<pageMargins left="'+m.left/25.4+'" right="'+m.right/25.4+'" top="'+m.top/25.4+'" bottom="'+m.bottom/25.4+'" header="0.2" footer="0.2"/><pageSetup '+paperSize+numbering+' blackAndWhite="'+(p.black_and_white?1:0)+'" orientation="'+p.orientation+'" fitToWidth="'+(p.fit_to_pages_wide??1)+'" fitToHeight="'+(p.fit_to_pages_tall??0)+'" scale="'+(p.scale_percent??100)+'"/>'+headers+breaks('rowBreaks',doc.rows.filter(r=>r.page_break_before&&r.r>1).map(r=>r.r-1),16383)+breaks('colBreaks',doc.vertical_breaks.map(c=>grid.at(viewGrid,c+1)).filter(i=>i>0),1048575)+(images.length?'<drawing r:id="rId1"/>':'')+'</worksheet>')
    files.set('xl/_rels/workbook.xml.rels',relationship([['worksheet','worksheets/sheet1.xml'],['styles','styles.xml'],['sharedStrings','sharedStrings.xml']]))
    files.set('_rels/.rels',relationship([['officeDocument','xl/workbook.xml']]))
    files.set('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+Array.from(types,([ext,mime])=>'<Default Extension="'+ext+'" ContentType="'+mime+'"/>').join('')+Object.entries(overrides).map(([path,type])=>'<Override PartName="'+path+'" ContentType="application/vnd.openxmlformats-officedocument.'+type+'+xml"/>').join('')+'</Types>')
    return zipFiles(files)
}
