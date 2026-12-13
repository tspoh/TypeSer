import {useEffect,useMemo,useRef,useState,type CSSProperties,type KeyboardEvent} from "react"
import {gridWidths,rowHeight,type Cell,type Detail,type DocumentJson,type Drawing,type Group,type Row} from "./schema"
import {spreadsheetRows,styleOf,escapeXml} from "./output"
import {pageLayout,printScale} from "./document"
import {drawingSource,loadQR} from "./graphics"
import styles from "./viewer.module.css"

export type DetailEvent$={details$:Detail;cell$:Cell;standard_processing$:boolean}
export interface ViewerProps {doc:DocumentJson;debug?:boolean;readOnly?:boolean;onDetail?:(e:DetailEvent$)=>void;openRef?:(guid:string)=>void;onEdit?:()=>void}
type Pos={r:number;c:number}
export function SpreadsheetViewer({doc,debug=false,readOnly=true,onDetail,openRef,onEdit}:ViewerProps){
    const [anchor,setAnchor]=useState<Pos>({r:1,c:1}),[focus,setFocus]=useState(anchor),[edit,setEdit]=useState<Pos|null>(null)
    const [query,setQuery]=useState<string|null>(null),[scroll,setScroll]=useState(0),[rev,update]=useState(0)
    const viewport=useRef<HTMLDivElement>(null),search=useRef<HTMLInputElement>(null),drag=useRef(false),cancelEdit=useRef(false)
    const [folded,setFolded]=useState(()=>new Set([...doc.row_groups,...doc.column_groups].filter(g=>g.collapsed)))
    useEffect(()=>{setFolded(new Set([...doc.row_groups,...doc.column_groups].filter(g=>g.collapsed)));setAnchor({r:1,c:1});setFocus({r:1,c:1});setEdit(null);setScroll(0)},[doc])
    useEffect(()=>{if(readOnly)setEdit(null)},[readOnly])
    const cells=useMemo(()=>spreadsheetRows(doc),[doc,rev])
    const groups=[...doc.row_groups,...doc.column_groups]
    const visible=useMemo(()=>{
        const ranges=doc.row_groups.filter(g=>folded.has(g)).sort((a,b)=>a.start-b.start)
        let index=0,end=0
        return doc.rows.filter(r=>{while(index<ranges.length&&ranges[index].start<=r.r)end=Math.max(end,ranges[index++].end);return r.r>end})
    },[doc,folded])
    const offsets=useMemo(()=>{const a=[0];for(const r of visible)a.push(a[a.length-1]+rowHeight(r)*96/25.4);return a},[visible])
    const windowed=visible.length>500
    const firstAfter=(y:number)=>{let lo=0,hi=visible.length;while(lo<hi){const mid=(lo+hi)>>1;if(offsets[mid]<y)lo=mid+1;else hi=mid}return lo}
    let first=windowed?Math.max(0,firstAfter(scroll)-8):0
    const last=windowed?Math.min(visible.length,firstAfter(scroll+(viewport.current?.clientHeight??700))+8):visible.length
    const [r1,r2]=[Math.min(anchor.r,focus.r),Math.max(anchor.r,focus.r)],[c1,c2]=[Math.min(anchor.c,focus.c),Math.max(anchor.c,focus.c)]
    const picked=(r:number,c:number)=>r>=r1&&r<=r2&&c>=c1&&c<=c2
    const selection=useMemo(()=>visible.filter(r=>r.r>=r1&&r.r<=r2).flatMap(r=>r.cells.filter(c=>c.c>=c1&&c.c<=c2)),[visible,rev,r1,r2,c1,c2])
    const numericCount=selection.filter(c=>c.value?.kind==='number').length
    const sum=selection.reduce((n,c)=>n+(c.value?.kind==='number'?Number(c.value.raw):0),0)
    function move(pos:Pos,extend:boolean){if(!extend)setAnchor(pos);setFocus(pos)}
    function toggle(g:Group){setFolded(prev=>{const next=new Set(prev);if(next.has(g))next.delete(g);else next.add(g);return next})}
    function locate(pos:Pos){move(pos,false);const i=visible.findIndex(r=>r.r===pos.r);if(i>=0&&viewport.current)viewport.current.scrollTop=Math.max(0,offsets[i]-36)}
    function findNext(){if(!query)return;const hits=visible.flatMap(r=>r.cells.filter(c=>c.text?.toLowerCase().includes(query.toLowerCase())).map(c=>({r:r.r,c:c.c})));const next=hits.find(p=>p.r>focus.r||p.r===focus.r&&p.c>focus.c)??hits[0];if(next)locate(next)}
    function key(e:KeyboardEvent){
        if(edit)return
        if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){e.preventDefault();setQuery(query??'');requestAnimationFrame(()=>search.current?.focus());return}
        if(e.target===search.current)return
        if(!readOnly&&['Enter','F2'].includes(e.key)){e.preventDefault();setEdit(focus);return}
        const dx=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0,dy=e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0
        if((dx||dy)&&visible.length){e.preventDefault();const nr=visible[Math.max(0,Math.min(visible.length-1,visible.findIndex(row=>row.r===focus.r)+dy))].r,nc=Math.max(1,Math.min(gridWidths(doc.column_format_sets[doc.rows[nr-1].column_format_set_id]).length,focus.c+dx));move({r:nr,c:nc},e.shiftKey)}
    }
    function double(row:Row,c:Cell){
        if(!readOnly){setEdit({r:row.r,c:c.c});return}
        if(c.details==null)return
        const event={details$:c.details,cell$:c,standard_processing$:true};onDetail?.(event)
        const ref=typeof c.details==='string'&&/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(c.details)?c.details:typeof c.details==='object'&&!Array.isArray(c.details)?c.details.ref:undefined
        if(event.standard_processing$&&typeof ref==='string')openRef?.(ref)
    }
    function commit(row:Row,c:Cell,text:string){
        if(readOnly||cancelEdit.current||text===(c.text??String(c.value?.raw??''))){cancelEdit.current=false;setEdit(null);return}
        const real=row.cells.find(v=>v.c===c.c)??c
        if(!row.cells.includes(real)){row.cells.push(real);row.cells.sort((a,b)=>a.c-b.c)}
        const kind = real.value?.kind
        if (kind === "number") {
            const number = Number(text.trim().replace(/[,\u0020\u00a0\u202f]/g, ""))
            if (!text.trim() || !Number.isFinite(number)) {setEdit(null); return}
            real.value = {kind, raw: number}
        } else if (kind === "date") {
            const stamp = Date.parse(text)
            if (!Number.isFinite(stamp)) {setEdit(null); return}
            real.value = {kind, raw: new Date(stamp).toISOString()}
        } else if (kind === "boolean") {
            if (!/^(true|false)$/i.test(text)) {setEdit(null); return}
            real.value = {kind, raw: text.toLowerCase() === "true"}
        } else real.value = {kind:"string", raw:text}
        real.text=text;setEdit(null);update(n=>n+1);onEdit?.()
    }
    function copy(e:React.ClipboardEvent){
        if(edit)return;const rows=visible.filter(r=>r.r>=r1&&r.r<=r2),tsv:string[]=[],html:string[]=[]
        for(const r of rows){const line=Array.from({length:c2-c1+1},(_,j)=>r.cells.find(c=>c.c===j+c1));tsv.push(line.map(c=>c?.text??'').join('\t'));html.push('<tr>'+line.map(c=>'<td'+(c?' style="'+escapeXml(Object.entries(styleOf(doc,r,c)).map(([k,v])=>k.replace(/[A-Z]/g,m=>'-'+m.toLowerCase())+':'+v).join(';'))+'"':'')+'>'+escapeXml(c?.text)+'</td>').join('')+'</tr>')}
        e.preventDefault();e.clipboardData.setData('text/plain',tsv.join('\n'));e.clipboardData.setData('text/html','<table>'+html.join('')+'</table>')
    }
    const pinned=visible.filter(r=>r.r<=(doc.view_settings.fixed_top_rows??0))
    first=Math.max(pinned.length,first)
    function rowBlocks(rows:Row[]){
        const blocks:Row[][]=[]
        for(const r of rows){const previous=blocks.at(-1);if(previous&&previous[0].column_format_set_id===r.column_format_set_id&&!r.page_break_before)previous.push(r);else blocks.push([r])}
        return blocks
    }
    const showGroups=doc.view_settings.show_groups!==false&&groups.length>0
    const visibleGroups=windowed?groups.filter(g=>doc.column_groups.includes(g)||g.start<=(visible[last-1]?.r??0)&&g.end>=(visible[first]?.r??0)||folded.has(g)):groups
    const rowGroups=showGroups?visibleGroups.filter(g=>doc.row_groups.includes(g)):[]
    const groupControl=(g:Group,index:number)=><button className={styles.group} aria-expanded={!folded.has(g)} key={index}
        title={g.name??(g.start+'–'+g.end)} style={{marginInlineStart:Math.max(0,g.level-1)*.6+'em'}}
        onClick={()=>toggle(g)}>{folded.has(g)?'+':'−'} {g.name??g.start+'–'+g.end}</button>
    const rulers=doc.view_settings.show_headers??!readOnly
    const letter=(n:number):string=>n>26?letter(Math.floor((n-1)/26))+letter((n-1)%26+1):String.fromCharCode(64+n)
    const pageStarts=useMemo(()=>pageLayout(doc).starts,[doc])
    return <div className={styles.viewer} onKeyDown={key} onCopy={copy}>
        {(showGroups||query!==null)&&<div className={styles.tools}>
            {showGroups&&Array.from({length:Math.max(...groups.map(g=>g.level))+1},(_,i)=><button key={i} onClick={()=>setFolded(new Set(groups.filter(g=>g.level>=i+1)))}>{i+1}</button>)}
            {showGroups&&visibleGroups.filter(g=>doc.column_groups.includes(g)).map(groupControl)}
            {query!==null&&<><input ref={search} aria-label="Find in sheet" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();findNext()}if(e.key==='Escape')setQuery(null)}}/><button onClick={findNext}>Next</button><button onClick={()=>setQuery(null)}>Close search</button></>}
        </div>}
        <div className={styles.sheetBody}>
        {rowGroups.length>0&&<aside className={styles.rowOutline} aria-label="Row groups">{rowGroups.map(groupControl)}</aside>}
        <div className={styles.viewport} tabIndex={0} ref={viewport} onScroll={e=>setScroll(e.currentTarget.scrollTop)} onPointerUp={()=>drag.current=false} onPointerLeave={()=>drag.current=false}>
        <div className={styles.paper+' '+(debug||(doc.view_settings.show_grid??!readOnly)?styles.grid:'')+' '+(rulers?styles.rulers:'')} style={{paddingBottom:offsets[visible.length]-offsets[last]}}>
        {[pinned,visible.slice(first,last)].map((rows,part)=><div key={part} className={part===0?styles.fixedRows:undefined} style={part===1?{paddingTop:offsets[first]-offsets[pinned.length]}:undefined}>{rowBlocks(rows).map(block=>{const grid=gridWidths(doc.column_format_sets[block[0].column_format_set_id]);const hidden=(i:number)=>doc.column_groups.some(g=>folded.has(g)&&i>=g.start&&i<=g.end)
            return <table key={block[0].r} aria-label={doc.title} style={{width:grid.reduce((n,w,i)=>n+(hidden(i+1)?0:w),0)+'mm'}}><colgroup>{grid.map((w,i)=><col key={i} style={{width:hidden(i+1)?0:w+'mm',visibility:hidden(i+1)?'collapse':undefined}}/>)}</colgroup>
            {debug&&<caption className={styles.section}>{grid.map(w=>w+' mm').join(' · ')}</caption>}
            {rulers && block[0] === rows[0] && (!pinned.length || part === 0) && <thead aria-hidden="true"><tr>{grid.map((_,i)=><th key={i}>{letter(i+1)}</th>)}</tr></thead>}
            <tbody>{block.map(row=><tr key={row.r} data-row-label={rulers?row.r:undefined} className={debug&&pageStarts.has(row.r)?styles.pageBoundary:undefined} style={{height:rowHeight(row)+'mm'}}>
            {cells[row.r-1].map(c=>{const pos={r:row.r,c:c.c},editing=!readOnly&&edit?.r===row.r&&edit.c===c.c
                const stickyRow=row.r<=(doc.view_settings.fixed_top_rows??0),stickyCol=c.c<=(doc.view_settings.fixed_left_cols??0)
                const angle=doc.formats[c.format??row.format??0].orientation??0,content=c.text??String(c.value?.raw??'')
                return <td key={c.c} data-row={row.r} data-col={c.c} aria-selected={picked(row.r,c.c)} data-detail={c.details!=null} data-hyperlink={!!c.hyperlink} data-match={!!query&&c.text?.toLowerCase().includes(query.toLowerCase())} title={c.note}
                    className={stickyRow||stickyCol?styles.sticky:undefined} style={{...styleOf(doc,row,c),top:stickyRow?(offsets[row.r-1]??0):undefined,left:stickyCol?grid.slice(0,c.c-1).reduce((a,b)=>a+b,0)+'mm':undefined} as CSSProperties}
                    rowSpan={c.row_span} colSpan={c.col_span} onPointerDown={e=>{if(!editing){viewport.current?.focus({preventScroll:true});move(pos,e.shiftKey);drag.current=true}}}
                    onPointerEnter={()=>{if(drag.current)setFocus(pos)}} onDoubleClick={()=>double(row,c)}>
                    {debug&&doc.named_areas.filter(a=>(a.r1??1)===row.r&&(a.c1??1)===c.c).map((a,i)=><span className={styles.badge} key={i}>{a.name} </span>)}
                    {editing?<input autoFocus defaultValue={c.text??String(c.value?.raw??'')} onFocus={e=>e.target.select()} onBlur={e=>commit(row,c,e.target.value)} onKeyDown={e=>{if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();e.stopPropagation();cancelEdit.current=e.key==='Escape';e.currentTarget.blur();viewport.current?.focus({preventScroll:true})}}}/>:angle&&Math.abs(angle)!==90?<span style={{display:'inline-block',transform:'rotate('+(-angle)+'deg)'}}>{content}</span>:content}
                    {debug&&c.parameter&&<span className={styles.badge}>[{c.parameter}]</span>}
                    {doc.drawings.filter(i=>i.anchor.top_row===row.r&&i.anchor.left_col===c.c).map(i=><SheetDrawing key={i.id} item={i}/>)}
                </td>})}</tr>)}</tbody></table>})}</div>)}</div></div>
        </div>
        <output className={styles.status}>{numericCount > 0 && <>Selection · Count: {numericCount} · Sum: {sum.toLocaleString('en-US',{maximumFractionDigits:8})} · </>}~{pageStarts.size+1} {pageStarts.size ? 'pages' : 'page'} · {Math.round(printScale(doc)*100)}%</output>
    </div>
}

function SheetDrawing({item}: {item: Drawing}) {
    const [qr,setQR] = useState<Awaited<ReturnType<typeof loadQR>>>()
    const [error,setError] = useState("")
    const needsQR = item.kind === "qr" && !!item.source
    useEffect(() => {
        if (!needsQR) return
        let active = true
        loadQR().then(library => {if (active) setQR(() => library)}, e => {if (active) setError(String(e.message))})
        return () => {active = false}
    }, [needsQR])
    if (needsQR && !qr) return error ? <span role="alert">{error}</span> : null
    let src: string
    try { src = drawingSource(item, qr) }
    catch { return <span role="img" aria-label={"Invalid graphic " + item.id}>Invalid graphic</span> }
    const a = item.anchor
    return src ? <img alt={item.id} src={src} style={{position:"absolute",pointerEvents:"none",top:(a.offset_top_mm??0)+"mm",
        left:(a.offset_left_mm??0)+"mm",width:a.width_mm+"mm",height:a.height_mm+"mm",zIndex:item.z_index??1}}/> : null
}
