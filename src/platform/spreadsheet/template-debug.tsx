import {useMemo,useState} from "react"
import type {Md_template} from "src/platform/metadata/metadata"
import {readSpreadsheet} from "./compiler"
import {SpreadsheetViewer} from "./viewer"
export function TemplateDebug({template}:{template:Md_template}){
    const [debug,setDebug]=useState(true),source=useMemo(()=>template.source$(),[template])
    const doc=useMemo(()=>readSpreadsheet(source),[source])
    return <section><label><input type="checkbox" checked={debug} onChange={e=>setDebug(e.target.checked)}/>Template Debug Overlay</label>
        <SpreadsheetViewer doc={doc} debug={debug}/><details><summary>Template source (.tsdoc.json)</summary><pre>{JSON.stringify(source,null,2)}</pre></details></section>
}
