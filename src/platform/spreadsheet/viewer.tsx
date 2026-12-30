import {Fragment,useEffect,useMemo,useRef,useState,type CSSProperties,type KeyboardEvent,type ReactNode} from "react"
import {gridWidths,rowHeight,type Cell,type Detail,type DocumentJson,type Drawing,type Group,type Row} from "./schema"
import {spreadsheetRows,styleOf,escapeXml} from "./output"
import {pageLayout,printScale} from "./document"
import {drawingSource,loadQR} from "./graphics"
import styles from "./viewer.module.css"

export type DetailMenuAnchor$={anchor$:HTMLElement;returnFocus$:HTMLElement|null;point$?:{x:number;y:number}}
export type DetailEvent$={details$:Detail;cell$:Cell;selectedCells$?:Cell[];standard_processing$:boolean;restoreFocus$?:()=>void;menuAnchor$?:DetailMenuAnchor$}
export interface ViewerProps {doc:DocumentJson;debug?:boolean;readOnly?:boolean;onDetail?:(e:DetailEvent$)=>void;onDetailContext?:(e:DetailEvent$)=>boolean;renderDrawing?:(drawing:Drawing)=>ReactNode;openRef?:(guid:string)=>void;onEdit?:()=>void}
type Pos={r:number;c:number}
function firstVisible(rows:number[],at:number){
    let a=0,b=rows.length
    while(a<b){const m=(a+b)>>1;if(rows[m]<at)a=m+1;else b=m}
    return a
}
export function SpreadsheetViewer({doc,debug=false,readOnly=true,onDetail,onDetailContext,renderDrawing,openRef,onEdit}:ViewerProps){
    const [anchor,setAnchor]=useState<Pos>({r:1,c:1}),[focus,setFocus]=useState(anchor),[edit,setEdit]=useState<Pos|null>(null)
    const [query,setQuery]=useState<string|null>(null),[scroll,setScroll]=useState(0),[rev,update]=useState(0)
    const viewport=useRef<HTMLDivElement>(null),search=useRef<HTMLInputElement>(null),drag=useRef(false),cancelEdit=useRef(false)
    const focusedCell=useRef<HTMLTableCellElement>(null)
    const outlines=useRef(new WeakMap<DocumentJson,Set<Group>>())
    const initial=()=>outlines.current.get(doc)??new Set([...doc.row_groups,...doc.column_groups].filter(g=>g.collapsed))
    const [folded,setFolded]=useState(initial)
    const [height,setHeight]=useState(700)
    useEffect(()=>{
        const element=viewport.current
        if(!element)return
        const resize=new ResizeObserver(()=>setHeight(element.clientHeight))
        resize.observe(element)
        return ()=>resize.disconnect()
    },[])
    const summaryRow=(g:Group)=>g.summary_position==="bottom"?Math.min(doc.rows.length,g.end+1):Math.max(1,g.start-1)
    useEffect(()=>{setFolded(initial());if(viewport.current)viewport.current.scrollTop=0;setAnchor({r:1,c:1});setFocus({r:1,c:1});setEdit(null);setScroll(0)},[doc])
    useEffect(()=>{if(readOnly)setEdit(null)},[readOnly])
    const cells=useMemo(()=>spreadsheetRows(doc),[doc,rev])
    const groups=useMemo(()=>[...doc.row_groups,...doc.column_groups],[doc])
    const visible=useMemo(()=>{
        const ranges=doc.row_groups.filter(g=>folded.has(g)).map(g=>({
            start:g.start+Number(summaryRow(g)===g.start),
            end:g.end-Number(summaryRow(g)===g.end)
        })).sort((a,b)=>a.start-b.start)
        let index=0,end=0
        return doc.rows.filter(r=>{while(index<ranges.length&&ranges[index].start<=r.r)end=Math.max(end,ranges[index++].end);return r.r>end})
    },[doc,folded])
    const offsets=useMemo(()=>{const a=[0];for(const r of visible)a.push(a[a.length-1]+rowHeight(r)*96/25.4);return a},[visible])
    const windowed=visible.length>500
    const firstAfter=(y:number)=>{let lo=0,hi=visible.length;while(lo<hi){const mid=(lo+hi)>>1;if(offsets[mid]<y)lo=mid+1;else hi=mid}return lo}
    let first=windowed?Math.max(0,firstAfter(scroll)-8):0
    const last=windowed?Math.min(visible.length,firstAfter(scroll+height)+8):visible.length
    const [r1,r2]=[Math.min(anchor.r,focus.r),Math.max(anchor.r,focus.r)],[c1,c2]=[Math.min(anchor.c,focus.c),Math.max(anchor.c,focus.c)]
    const picked=(r:number,c:number)=>r>=r1&&r<=r2&&c>=c1&&c<=c2
    const selection=useMemo(()=>visible.filter(r=>r.r>=r1&&r.r<=r2).flatMap(r=>r.cells.filter(c=>c.c>=c1&&c.c<=c2)),[visible,rev,r1,r2,c1,c2])
    const numericCount=selection.filter(c=>c.value?.kind==='number').length
    const sum=selection.reduce((n,c)=>n+(c.value?.kind==='number'?Number(c.value.raw):0),0)
    function move(pos:Pos,extend:boolean){if(!extend)setAnchor(pos);setFocus(pos)}
    function applyFolds(next:Set<Group>){
        outlines.current.set(doc,next)
        setFolded(next)
    }
    function toggle(g:Group){
        const next=new Set(folded)
        if(next.has(g))next.delete(g)
        else next.add(g)
        applyFolds(next)
    }
    function locate(pos:Pos){move(pos,false);const i=visible.findIndex(r=>r.r===pos.r);if(i>=0&&viewport.current)viewport.current.scrollTop=Math.max(0,offsets[i]-36)}
    function findNext(){if(!query)return;const hits=visible.flatMap(r=>r.cells.filter(c=>c.text?.toLowerCase().includes(query.toLowerCase())).map(c=>({r:r.r,c:c.c})));const next=hits.find(p=>p.r>focus.r||p.r===focus.r&&p.c>focus.c)??hits[0];if(next)locate(next)}
    function key(e:KeyboardEvent){
        if(edit)return
        if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){e.preventDefault();setQuery(query??'');requestAnimationFrame(()=>search.current?.focus());return}
        if(e.target===search.current || e.target instanceof HTMLButtonElement)return
        if(readOnly && onDetailContext && focusedCell.current && (e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10'))){
            const cell=cells[focus.r-1]?.find(c=>c.c===focus.c)
            if(cell && detail(cell,focusedCell.current,true)){
                e.preventDefault()
                e.stopPropagation()
            }
            return
        }
        if(!readOnly&&['Enter','F2'].includes(e.key)){e.preventDefault();setEdit(focus);return}
        const dx=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0,dy=e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0
        if((dx||dy)&&visible.length){e.preventDefault();const nr=visible[Math.max(0,Math.min(visible.length-1,visible.findIndex(row=>row.r===focus.r)+dy))].r,nc=Math.max(1,Math.min(gridWidths(doc.column_format_sets[doc.rows[nr-1].column_format_set_id]).length,focus.c+dx));move({r:nr,c:nc},e.shiftKey)}
    }
    function detail(c:Cell,element:HTMLTableCellElement,context:boolean){
        if(c.details==null)return false
        const restoreFocus$=()=>viewport.current?.focus({preventScroll:true})
        const event:DetailEvent$={details$:c.details,cell$:c,selectedCells$:selection,standard_processing$:true,restoreFocus$,
            menuAnchor$:{anchor$:element,returnFocus$:viewport.current}}
        // Only an explicit menu provider may consume a context click. Ordinary links still open on double-click.
        if(context)return onDetailContext?.(event)===true
        onDetail?.(event)
        const ref=typeof c.details==='string'&&/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(c.details)?c.details:typeof c.details==='object'&&!Array.isArray(c.details)?c.details.ref:undefined
        if(event.standard_processing$&&typeof ref==='string')openRef?.(ref)
        return true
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
    const railWidth=showGroups && doc.row_groups.length ? 5+17*doc.row_groups.reduce((n,g)=>Math.max(n,g.level),0) : 0
    // The rail is a sticky row heading, so the browser lays it out at the
    // actual cell heights, including wrapped text, merged areas and zoom.
    const tracks=useMemo(()=>{
        const byRow=new Map<number,{group:Group;node:boolean;top:boolean;bottom:boolean;id:number}[]>()
        if(!railWidth)return byRow
        const numbers=visible.map(r=>r.r)
        const index=new Map(numbers.map((n,i)=>[n,i]))
        doc.row_groups.forEach((group,id)=>{
            const node=summaryRow(group)
            if(!index.has(node))return // ancestor folded
            const lo=folded.has(group)?node:Math.min(node,group.start)
            const hi=folded.has(group)?node:Math.max(node,group.end)
            const start=firstVisible(numbers,lo),end=firstVisible(numbers,hi+1)
            for(let i=start;i<end;i++){
                const r=numbers[i],line=byRow.get(r)??[]
                line.push({group,node:r===node,top:i>start,bottom:i+1<end,id})
                byRow.set(r,line)
            }
        })
        return byRow
    },[doc,folded,visible,railWidth])
    function rail(r:number){
        if(!railWidth)return null
        return <th className={styles.rail} scope="row" data-outline-row={r}>
            {tracks.get(r)?.map(({group:g,node,top,bottom,id})=>{
                const title=g.name||("Rows "+g.start+"–"+g.end)
                return <span key={id} className={styles.branch} style={{left:10+(g.level-1)*17}}
                    data-up={top} data-down={bottom} data-join={node && g.level>1 && tracks.get(r)?.some(x=>x.group.level===g.level-1)} data-turn={node||!top||!bottom}>
                    {node && <button type="button" aria-label={title} title={title} data-level={g.level}
                        aria-expanded={!folded.has(g)} onClick={()=>toggle(g)}
                        onKeyDown={e=>{
                            if(e.key==="ArrowRight"||e.key==="ArrowLeft"){
                                e.stopPropagation()
                                e.preventDefault()
                                if((e.key==="ArrowRight")===folded.has(g))toggle(g)
                            }
                        }}>{folded.has(g)?"+":"−"}</button>}
                </span>
            })}
        </th>
    }
    const groupControl=(g:Group,index:number)=><button className={styles.group} aria-expanded={!folded.has(g)} key={index}
        title={g.name??(g.start+'–'+g.end)} style={{marginInlineStart:Math.max(0,g.level-1)*.6+'em'}}
        onClick={()=>toggle(g)}>{folded.has(g)?'+':'−'} {g.name??g.start+'–'+g.end}</button>
    const rulers=doc.view_settings.show_headers??!readOnly
    const letter=(n:number):string=>n>26?letter(Math.floor((n-1)/26))+letter((n-1)%26+1):String.fromCharCode(64+n)
    const pageStarts=useMemo(()=>pageLayout(doc).starts,[doc])
    return <div className={styles.viewer} onKeyDown={key} onCopy={copy}>
        {(showGroups||query!==null)&&<div className={styles.tools}>
            {showGroups&&Array.from({length:groups.reduce((n,g)=>Math.max(n,g.level),0)+1},(_,i)=><button key={i} aria-label={`Show level ${i+1}`} onClick={()=>applyFolds(new Set(groups.filter(g=>g.level>=i+1)))}>{i+1}</button>)}
            {showGroups&&doc.column_groups.map(groupControl)}
            {query!==null&&<><input ref={search} aria-label="Find in sheet" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();findNext()}if(e.key==='Escape')setQuery(null)}}/><button onClick={findNext}>Next</button><button onClick={()=>setQuery(null)}>Close search</button></>}
        </div>}
        <div className={styles.sheetBody}>
        <div className={styles.viewport} tabIndex={0} ref={viewport} onScroll={e=>setScroll(e.currentTarget.scrollTop)} onPointerUp={()=>drag.current=false} onPointerLeave={()=>drag.current=false}>
        <div className={styles.paper+' '+(debug||(doc.view_settings.show_grid??!readOnly)?styles.grid:'')+' '+(rulers?styles.rulers:'')} style={{paddingBottom:offsets[visible.length]-offsets[last]}}>
        {[pinned,visible.slice(first,last)].map((rows,part)=><div key={part} className={part===0?styles.fixedRows:undefined} style={part===1?{paddingTop:offsets[first]-offsets[pinned.length]}:undefined}>{rowBlocks(rows).map(block=>{const grid=gridWidths(doc.column_format_sets[block[0].column_format_set_id]);const hidden=(i:number)=>doc.column_groups.some(g=>folded.has(g)&&i>=g.start&&i<=g.end)
            return <table key={block[0].r} aria-label={doc.title} style={{width:'calc('+grid.reduce((n,w,i)=>n+(hidden(i+1)?0:w),0)+'mm + '+railWidth+'px)'}}><colgroup>{railWidth>0&&<col style={{width:railWidth}}/>}{grid.map((w,i)=><col key={i} style={{width:hidden(i+1)?0:w+'mm',visibility:hidden(i+1)?'collapse':undefined}}/>)}</colgroup>
            {debug&&<caption className={styles.section}>{grid.map(w=>w+' mm').join(' · ')}</caption>}
            {rulers && block[0] === rows[0] && (!pinned.length || part === 0) && <thead aria-hidden="true"><tr>{railWidth>0&&<th/>}{grid.map((_,i)=><th key={i}>{letter(i+1)}</th>)}</tr></thead>}
            <tbody>{block.map(row=><tr key={row.r} data-row-label={rulers?row.r:undefined} className={debug&&pageStarts.has(row.r)?styles.pageBoundary:undefined} style={{height:rowHeight(row)+'mm'}}>
            {rail(row.r)}
            {cells[row.r-1].map(c=>{const pos={r:row.r,c:c.c},editing=!readOnly&&edit?.r===row.r&&edit.c===c.c
                const stickyRow=row.r<=(doc.view_settings.fixed_top_rows??0),stickyCol=c.c<=(doc.view_settings.fixed_left_cols??0)
                const angle=doc.formats[c.format??row.format??0].orientation??0,content=c.text??String(c.value?.raw??'')
                return <td key={c.c} data-row={row.r} data-col={c.c} aria-selected={picked(row.r,c.c)} data-detail={c.details!=null} data-hyperlink={!!c.hyperlink} data-match={!!query&&c.text?.toLowerCase().includes(query.toLowerCase())} title={c.note}
                    className={stickyRow||stickyCol?styles.sticky:undefined} style={{...styleOf(doc,row,c),top:stickyRow?(offsets[row.r-1]??0):undefined,left:stickyCol?'calc('+grid.slice(0,c.c-1).reduce((a,b)=>a+b,0)+'mm + '+railWidth+'px)':undefined} as CSSProperties}
                    ref={focus.r===row.r&&focus.c===c.c?focusedCell:undefined}
                    rowSpan={c.row_span} colSpan={c.col_span} onPointerDown={e=>{
                        if(editing)return
                        viewport.current?.focus({preventScroll:true})
                        if(e.button!==2 || !picked(row.r,c.c))move(pos,e.shiftKey&&e.button===0)
                        drag.current=e.button===0
                    }}
                    onPointerEnter={()=>{if(drag.current)setFocus(pos)}}
                    onContextMenu={e=>{
                        if(readOnly && onDetailContext && detail(c,e.currentTarget,true)){
                            e.preventDefault()
                            e.stopPropagation()
                        }
                    }}
                    onDoubleClick={e=>{if(readOnly)detail(c,e.currentTarget,false);else setEdit(pos)}}>
                    {debug&&doc.named_areas.filter(a=>(a.r1??1)===row.r&&(a.c1??1)===c.c).map((a,i)=><span className={styles.badge} key={i}>{a.name} </span>)}
                    {editing?<input autoFocus defaultValue={c.text??String(c.value?.raw??'')} onFocus={e=>e.target.select()} onBlur={e=>commit(row,c,e.target.value)} onKeyDown={e=>{if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();e.stopPropagation();cancelEdit.current=e.key==='Escape';e.currentTarget.blur();viewport.current?.focus({preventScroll:true})}}}/>:angle&&Math.abs(angle)!==90?<span style={{display:'inline-block',transform:'rotate('+(-angle)+'deg)'}}>{content}</span>:content}
                    {debug&&c.parameter&&<span className={styles.badge}>[{c.parameter}]</span>}
                    {doc.drawings.filter(i=>i.anchor.top_row===row.r&&i.anchor.left_col===c.c).map(i=><Fragment key={i.id}>{renderDrawing?.(i)??<SheetDrawing item={i}/>}</Fragment>)}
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
