import {useState,type ReactNode} from "react"
import {sys_spreadsheet_document} from "./document"
import {readSpreadsheet} from "./compiler"
import {downloadFile,printDocuments,downloadableHtml} from "./output"
import {SpreadsheetViewer,type DetailEvent$} from "./viewer"
import type {DocumentJson,Page} from "./schema"
import styles from "./viewer.module.css"

export interface TemplateControl {key:string;source:unknown;original:unknown;editable:boolean;save:(source:unknown|null)=>Promise<void>;rebuild:(source:unknown)=>DocumentJson}
export interface PrintSheet {document:DocumentJson;template?:TemplateControl}
export function PrintPreview({sheets,openRef,onDetail,readOnly=false}:{sheets:PrintSheet[];readOnly?:boolean;openRef?:(v:string)=>void;onDetail?:(e:DetailEvent$)=>void}){
    const [docs,setDocs]=useState(()=>sheets.map(s=>structuredClone(s.document))),[tab,setTab]=useState(0),[copies,setCopies]=useState(docs[0]?.page_settings.copies??1)
    const [edit,setEdit]=useState(false),[setup,setSetup]=useState(false),[menu,setMenu]=useState(false),[templates,setTemplates]=useState(false),[error,setError]=useState('')
    const [candidate,setCandidate]=useState<unknown>(undefined),[debug,setDebug]=useState(true),[busy,setBusy]=useState(false)
    const [activeSources,setActiveSources]=useState(()=>new Map(sheets.flatMap(s=>s.template?[[s.template.key,s.template.source] as const]:[])))
    const doc=docs[tab],template=sheets[tab]?.template;if(!doc)return <p>No documents selected.</p>
    const editable=!readOnly && doc.view_settings.read_only===false
    const page=doc.page_settings,downloadName=doc.title.replace(/[\\/:*?"<>|]/g,'-')||'Spreadsheet'
    function changePage(p:Partial<Page>){setDocs(current=>current.map((d,i)=>i===tab?{...d,page_settings:{...d.page_settings,...p}}:d))}
    async function run(task:()=>Promise<unknown>){try{setBusy(true);setError('');await task()}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}}
    const print=()=>run(()=>printDocuments(docs,copies))
    const numeric=(label:string,value:number,update:(n:number)=>void,min=0,max=999,disabled=false):ReactNode=><label>{label}<input type="number" disabled={disabled} min={min} max={max} value={value} onChange={e=>{if(e.target.value&&e.target.validity.valid)update(Number(e.target.value))}}/></label>
    async function apply(source:unknown|null){if(!template)return;const current=source??template.original;const next=docs.map((d,i)=>sheets[i].template?.key===template.key?sheets[i].template!.rebuild(current):d);await template.save(source);setActiveSources(values=>new Map(values).set(template.key,current));setDocs(next);setTemplates(false)}
    return <section className={styles.preview} onKeyDown={e=>{if(e.key==="Escape"&&menu){e.preventDefault();e.stopPropagation();setMenu(false);return}if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='p'){e.preventDefault();void print()}}}>
        <h2>{doc.title}</h2>
        <div className={styles.tools}><button disabled={busy} onClick={print}>Print</button><button aria-expanded={menu} onClick={()=>setMenu(!menu)}>Download ▾</button>
        {menu&&<><button onClick={print}>PDF</button><button onClick={()=>run(async()=>downloadFile(downloadName+'.xlsx',await (await import("./xlsx")).spreadsheetXlsx(doc),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))}>Excel (.xlsx)</button>
        <button onClick={()=>run(async()=>downloadFile(downloadName+'.html',await downloadableHtml(docs),'text/html'))}>HTML</button></>}
        {numeric('Copies',copies,setCopies,1,99)}<button aria-expanded={setup} onClick={()=>setSetup(!setup)}>Page setup…</button>
        {editable && <label><input type="checkbox" checked={edit} onChange={e=>setEdit(e.target.checked)}/>Edit before print</label>}
        {template?.editable&&<button onClick={()=>{setTemplates(!templates);setCandidate(activeSources.get(template.key))}}>Template…</button>}</div>
        {docs.length>1&&<div role="tablist">{docs.map((d,i)=><button role="tab" aria-selected={tab===i} key={i} onClick={()=>{setTab(i);setEdit(false);setTemplates(false)}}>{d.title}</button>)}</div>}
        {setup&&<fieldset><legend>Page setup</legend><label>Paper<select value={page.paper_size} onChange={e=>changePage({paper_size:e.target.value as Page['paper_size']})}>{Object.entries({a4:'A4',a5:'A5',letter:'US Letter',receipt_80mm:'Receipt (80 mm)',custom:'Custom size'}).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        {page.paper_size==='custom'&&<>{numeric('Width (mm)',page.custom_width_mm??210,n=>changePage({custom_width_mm:n}),1)}{numeric('Height (mm)',page.custom_height_mm??297,n=>changePage({custom_height_mm:n}),1)}</>}
        <label>Orientation<select value={page.orientation} onChange={e=>changePage({orientation:e.target.value as Page['orientation']})}><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label>
        {(['top','right','bottom','left'] as const).map(k=><span key={k}>{numeric(k[0].toUpperCase()+k.slice(1)+' margin (mm)',page.margins_mm[k],n=>changePage({margins_mm:{...page.margins_mm,[k]:n}}),0,100)}</span>)}
        <label><input type="checkbox" checked={page.fit_to_page} onChange={e=>changePage({fit_to_page:e.target.checked})}/>Fit to page width</label>{numeric('Scale (%)',page.scale_percent??100,n=>changePage({scale_percent:n}),10,400,!!page.fit_to_page)}
        {(['header','footer'] as const).map(k=><fieldset key={k}><legend>{k==="header" ? "Header" : "Footer"}</legend>
            {(['left','center','right'] as const).map(zone=><label key={zone}>{zone[0].toUpperCase()+zone.slice(1)}<input value={page[k]?.[zone]??''} onChange={e=>{
                const text={...page[k],[zone]:e.target.value}
                changePage({[k]:{...text,enabled:!!(text.left||text.center||text.right)}})
            }}/></label>)}</fieldset>)}
        <label><input type="checkbox" checked={!!page.black_and_white} onChange={e=>changePage({black_and_white:e.target.checked})}/>Black and white</label></fieldset>}
        {error&&<p role="alert" className={styles.error}>{error}</p>}
        {templates&&template?<fieldset><legend>Template</legend><button onClick={()=>downloadFile(downloadName+'.tsdoc.json',JSON.stringify(candidate,null,2),'application/json')}>Download template</button>
            <label>Upload template<input type="file" accept=".json" onChange={e=>{const f=e.target.files?.[0];if(f)void run(async()=>{const value=JSON.parse(await f.text());if(readSpreadsheet(value).kind!=='template')throw Error('Choose a template');template.rebuild(value);setCandidate(value)})}}/></label>
            <label><input type="checkbox" checked={debug} onChange={e=>setDebug(e.target.checked)}/>Template Debug Overlay</label>
            <button disabled={busy} onClick={()=>run(()=>apply(candidate))}>Save template</button><button disabled={busy} onClick={()=>run(()=>apply(null))}>Restore default template</button>
            <SpreadsheetViewer doc={sys_spreadsheet_document.from_json_$(candidate).model} debug={debug}/></fieldset>:
            <SpreadsheetViewer key={tab} doc={doc} readOnly={!editable || !edit} onDetail={onDetail} openRef={openRef}/>}
    </section>
}
