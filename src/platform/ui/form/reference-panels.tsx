import {ui_enum_folders_and_items} from "src/platform/metadata/metadata"
import {useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode} from "react"
import type {RuntimeForm} from "./runtime-form"
import {confirmObjectAction$} from "./standard-object-actions"
import {changeReferenceMark$, chooseReference$, notifyReferenceWrite$, openReferenceObject$, openReferenceSource$,
    referenceRequest$, referenceType$, type MarkedObject, type ReferenceHit, type ReferenceTypeOption} from "./reference-tools"
import styles from "./reference-panels.module.css"
export {renderRegisterTotals$} from "./register-totals-panel"

type Form = RuntimeForm<any>

// These panels display request snapshots. Object and register edits open the
// same typed editors as their application lists.
function usePanelAction$(form$: Form) {
    const [error,setError] = useState("")
    const [busy,setBusy] = useState(false)
    const active = useRef(false)
    const run = async (action: () => Promise<unknown>) => {
        if (active.current) return
        active.current = true
        setBusy(true)
        setError("")
        try { await action() }
        catch (failure) { if (!form$.lifetime_signal_$.aborted) setError(failure instanceof Error ? failure.message : String(failure)) }
        finally {
            active.current = false
            if (!form$.lifetime_signal_$.aborted) setBusy(false)
        }
    }
    return {busy,error,run}
}

function TargetPicker({form$, caption, onChoose, disabled, leafType}: {
    form$: Form, caption: string, leafType?: string, onChoose: (guid: string, label: string) => void, disabled: boolean
}) {
    const [types,setTypes] = useState<ReferenceTypeOption[]>([])
    const [type,setType] = useState("")
    const action = usePanelAction$(form$)
    const [loadError,setLoadError] = useState("")
    useEffect(() => {
        let current = true
        referenceRequest$<ReferenceTypeOption[]>(form$,{action:"types",include_ids:true,leaf_type_id:leafType}).then(options => {
            if (current) {setTypes(options);setType(options[0]?.id ?? "")}
        },failure=>{if (current) setLoadError(String(failure))})
        return () => {current = false}
    },[form$,leafType])
    return <div className={styles.controls}>
        <select aria-label={caption + " type"} value={type} disabled={disabled || action.busy}
            onChange={event => setType(event.target.value)}>
            {types.map(({id,name}) => <option key={id} value={id}>{referenceType$(form$,id).description$ || name}</option>)}
        </select>
        <button type="button" disabled={!type || disabled || action.busy} onClick={() => void action.run(async () => {
            const choice = await chooseReference$(form$,type,{choice_folders_and_items$:ui_enum_folders_and_items.folders_and_items$})
            if (choice) onChoose(choice.ref_guid_$, String(choice))
        })}>{caption}</button>
        {(loadError || action.error) && <span role="alert">{loadError || action.error}</span>}
    </div>
}

function useReferences$(form$: Form, target: string, revision: number) {
    const [state,setState] = useState<{target: string, revision: number, rows: ReferenceHit[], error?: string}>()
    useEffect(() => {
        if (!target) return
        let current = true
        referenceRequest$<ReferenceHit[]>(form$,{action:"find",target}).then(rows => {
            if (current) setState({target,revision,rows})
        }, failure => {if (current) setState({target,revision,rows:[],error:String(failure)})})
        return () => {current = false}
    },[form$,target,revision])
    return state?.target === target && state.revision === revision ? state : undefined
}

function rowId(hit: ReferenceHit) {
    return JSON.stringify([hit.source_type_id,hit.source_ref,hit.source_key,hit.storage_path])
}

function Hits({form$, target, revision, selected, select, unresolved}: {form$: Form, target: string, revision: number,
    selected?: string, select?: (hit: ReferenceHit) => void, unresolved?: boolean}) {
    const data = useReferences$(form$,target,revision)
    const action = usePanelAction$(form$)
    if (!target) return null
    if (!data) return <p role="status">Looking for references…</p>
    if (data.error) return <p role="alert">{data.error}</p>
    const rows = unresolved ? data.rows.filter(hit=>hit.blocks_deletion) : data.rows
    if (!rows.length) return <p role="status">{unresolved ? "No blocking source is visible on this site." : "No visible references found."}</p>
    return <div className={styles.tableScroll}>
        <table><thead><tr><th>Type</th><th>Object or register row</th><th>Field path</th><th>Marked for deletion</th></tr></thead>
            <tbody>{rows.map(hit => {
                const id = rowId(hit)
                const open = () => void action.run(() => openReferenceSource$(form$,hit))
                return <tr key={id} data-selected={selected === id} onClick={() => select?.(hit)} onDoubleClick={open}>
                    <td>{referenceType$(form$,hit.source_type_id).description$ || hit.source_type}</td>
                    <td><button type="button" onClick={() => select ? select(hit) : open()}
                        onKeyDown={event => {if (select && event.key === "Enter") open()}}>{hit.source_presentation}</button></td>
                    <td><code>{hit.field_path}</code>{!hit.blocks_deletion && <small> · Removed with recorder</small>}</td><td>{hit.source_is_deleted === null ? "—" : hit.source_is_deleted ? "Yes" : "No"}</td>
                </tr>
            })}</tbody>
        </table>{action.error && <p role="alert">{action.error}</p>}
    </div>
}

export function FindReferencesPanel({form$, target$, target_label$}: {form$: Form, target$?: string, target_label$?: string}) {
    const [target,setTarget] = useState(target$ ?? "")
    const [label,setLabel] = useState(target_label$ || target$ || "")
    const [revision,setRevision] = useState(0)
    return <section className={styles.panel} aria-label="Find references">
        <TargetPicker form$={form$} caption="Choose object" disabled={false} onChoose={(id,name) => {setTarget(id);setLabel(name)}}/>
        {target && <div className={styles.controls}><strong>{label}</strong><button type="button" onClick={() => setRevision(x=>x+1)}>Refresh</button></div>}
        <Hits form$={form$} target={target} revision={revision}/>
    </section>
}

function grouped(rows: MarkedObject[]) {
    const groups = new Map<string,MarkedObject[]>()
    for (const row of rows) {
        const group = groups.get(row.type_id)
        if (group) group.push(row)
        else groups.set(row.type_id,[row])
    }
    return groups
}

function statusText(row: MarkedObject) {
    switch (row.status) {
        case "blocked": return "Blocking references"
        case "cycle": return "Cyclic reference"
        case "refused": return (row.cycle ? "Cyclic reference · " : "") + (row.reason || "BeforeDelete refused deletion")
        case "changed": return "Object changed"
        default: return ""
    }
}

export type DeletionToolbar = {
    canCheck: boolean
    canDelete: boolean
    busy: boolean
    retry: boolean
    check: () => void
    remove: () => void
}

export function DeletionPanel({form$, bindToolbar$, children}: {form$: Form,
    bindToolbar$: (toolbar: DeletionToolbar) => void, children?: ReactNode}) {
    const [candidates,setCandidates] = useState<MarkedObject[]>([])
    const deletionModeId = useId()
    const [selective,setSelective] = useState(false)
    const [checked,setChecked] = useState(new Set<string>())
    const [results,setResults] = useState<MarkedObject[]>()
    const [processed,setProcessed] = useState(false)
    const [focus,setFocus] = useState("")
    const [hit,setHit] = useState<ReferenceHit>()
    const [replacement,setReplacement] = useState<{id:string,label:string}>()
    const [revision,setRevision] = useState(0)
    const action = usePanelAction$(form$)
    const refresh = async () => {
        const rows = await referenceRequest$<MarkedObject[]>(form$,{action:"candidates"})
        setCandidates(rows)
        setChecked(old => new Set(rows.map(row=>row.ref).filter(id=>old.has(id))))
    }
    useEffect(() => {void action.run(refresh)},[form$])
    const choose = (id: string) => {setFocus(id);setHit(undefined);setReplacement(undefined)}
    const check = async (remove: boolean) => {
        if (remove && !await confirmObjectAction$(form$,"Permanently delete the selected marked objects that pass reference checks?", "Delete marked objects")) return
        const rows = await referenceRequest$<MarkedObject[]>(form$,{action: remove ? "delete" : "check",selected:selective ? [...checked] : null})
        setResults(rows)
        const failures = rows.filter(row=>statusText(row))
        choose(failures.find(row=>row.ref === focus)?.ref ?? failures[0]?.ref ?? "")
        setRevision(value=>value+1)
        if (remove) {
            setProcessed(true)
            await Promise.all([...new Set(rows.filter(row=>row.status==="deleted").map(row=>row.type_id))].map(type=>notifyReferenceWrite$(form$,type)))
            await refresh()
        }
    }
    const reset = () => {setResults(undefined);setProcessed(false);choose("")}
    const selectGroup = (rows: MarkedObject[], include: boolean) => {
        setChecked(old=>{const next = new Set(old); for (const row of rows) {if (include) next.add(row.ref); else next.delete(row.ref)} return next})
        reset()
    }
    const failures = results?.filter(row=>statusText(row))
    const left = (failures ?? candidates).find(row=>row.ref === focus)
    const button = (title: string, callback: () => Promise<unknown>, enabled = true) => <button type="button" disabled={action.busy || !enabled}
        onClick={() => void action.run(callback)}>{title}</button>
    const repair = async (clear: boolean) => {
        if (!hit || !clear && !replacement) return
        const removeValue = clear && hit.clear_removes_value
        const prompt = removeValue ? "Remove this characteristic value record from " + hit.source_presentation + "?"
            : (clear ? "Clear " : "Replace ") + hit.field_path + " in " + hit.source_presentation + "?"
        if (!await confirmObjectAction$(form$,prompt,"Change reference")) return
        await referenceRequest$(form$,{action:"replace",target:focus,hit,remove_value:removeValue,replacement:clear ? null : replacement?.id})
        await notifyReferenceWrite$(form$,hit.source_type_id)
        await check(false)
    }
    useLayoutEffect(() => {
        const hasSelection = !selective || checked.size > 0
        bindToolbar$({
            canCheck: !action.busy && hasSelection && candidates.length > 0,
            canDelete: !action.busy && hasSelection && candidates.length > 0,
            busy: action.busy, retry: processed,
            check: () => {void action.run(() => check(false))},
            remove: () => {void action.run(() => check(true))},
        })
    })
    return <section className={styles.panel} aria-label="Delete marked objects">
        <div className={styles.controls}>{["Full deletion","Selective deletion"].map((name,index)=>
            <label key={name}><input type="radio" name={deletionModeId} checked={selective === !!index} disabled={action.busy} onChange={() => {setSelective(!!index);reset()}}/>{name}</label>)}
            {button("Refresh marked objects",async()=>{await refresh();reset()})}
        </div>
        {(!results || selective) && <div aria-label="Marked objects by type">{[...grouped(candidates)].map(([type,rows])=>
            <details key={type}><summary>{referenceType$(form$,type).description$ || rows[0].type} ({rows.length})</summary>
                {selective && <label><input type="checkbox" disabled={action.busy} checked={rows.every(row=>checked.has(row.ref))}
                    onChange={e=>selectGroup(rows,e.target.checked)}/>Select group</label>}
                {rows.map(row=><div key={row.ref} data-selected={focus===row.ref} onDoubleClick={()=>void action.run(()=>openReferenceObject$(form$,row.ref))}>
                    {selective && <input aria-label={"Select " + row.name} type="checkbox" disabled={action.busy} checked={checked.has(row.ref)}
                        onChange={e=>selectGroup([row],e.target.checked)}/>}
                    <button type="button" aria-pressed={focus===row.ref} onClick={()=>choose(row.ref)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();void action.run(()=>openReferenceObject$(form$,row.ref))}}}>{row.name}</button>
                </div>)}
            </details>)}{!candidates.length && !action.busy && <p>No marked objects.</p>}</div>}
        {children}
        {action.error && <p role="alert">{action.error}</p>}
        {results && <><p role="status">{results.filter(row=>row.status==="deleted").length} deleted · {results.filter(row=>row.status==="ready").length} ready · {failures?.length} unresolved</p>
            {!!failures?.length && <div className={styles.panes}><section><h3>Objects that could not be deleted</h3>
                {failures?.map(row=><div key={row.ref} data-selected={focus===row.ref} className={styles.conflict}
                    onDoubleClick={()=>void action.run(()=>openReferenceObject$(form$,row.ref))}>
                    <button type="button" aria-pressed={focus===row.ref} onClick={()=>choose(row.ref)}>{row.name}</button><small>{statusText(row)}</small>
                </div>)}
                {left && <div className={styles.controls}>{button("Open object",()=>openReferenceObject$(form$,left.ref))}
                    {button("Unmark",async()=>{await changeReferenceMark$(form$,left.ref,left.version,false);await refresh();await check(false)})}</div>}
            </section><section><h3>Objects containing references</h3>
                <Hits form$={form$} target={focus} revision={revision} selected={hit && rowId(hit)} select={row=>{setHit(row);setReplacement(undefined)}}
                    unresolved={left?.status==="blocked" || left?.status==="cycle"}/>
                {hit && <div className={styles.repair}>
                    {button(hit.recorder_ref ? "Open recorder" : "Open source",()=>openReferenceSource$(form$,hit))}
                    {hit.source_ref && hit.source_is_deleted === false && button("Mark source for deletion",async()=>{
                        await changeReferenceMark$(form$,hit.source_ref!,hit.source_version,true);await refresh();await check(false)
                    })}
                    {!hit.recorder_ref && <><TargetPicker form$={form$} caption="Choose replacement" leafType={hit.leaf_type_id} disabled={action.busy}
                        onChoose={(id,label)=>setReplacement({id,label})}/>{replacement && <span>{replacement.label}</span>}
                        {button("Replace reference",()=>repair(false),!!replacement)}{button(hit.clear_removes_value ? "Remove characteristic value" : "Clear reference",()=>repair(true))}</>}
                </div>}
            </section></div>}</>}
    </section>
}
