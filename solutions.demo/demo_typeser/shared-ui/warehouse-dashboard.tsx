import {useEffect,useState} from "react"
import type {ApplicationContext$} from "src/platform/runtime/application-context"
import {isEmptyRef$, sameRef$, type Ref} from "typeser/ref"
import type {demo_sku, demo_warehouse, demo_warehouse_position, demo_warehouse_summary} from "../md"
import {WarehousePerspectives} from "./warehouse-perspectives"
import {formatQtyWithUnit$} from "./commerce-format"
import styles from "./warehouse-portal.module.css"

type Warehouse = Ref<demo_warehouse>
type OverviewEntry = {document$: {ref_guid_$?: string} | null; number$: string; kind$: string; date$: Date; warehouse$: string; destination$: string; posted$: boolean}
type OverviewMovement = {label$: string; number$: string; date$: Date; quantity$: number}
type OverviewData = {
    warehouses$: Iterable<demo_warehouse_summary>
    positions$: Iterable<demo_warehouse_position>
    documents$: Iterable<OverviewEntry>
    movements$: Iterable<OverviewMovement>
}
type Section = "Overview & Stock" | "Documents" | "Movements" | "Warehouses"
const format = (n:number) => n.toLocaleString("en-US",{maximumFractionDigits:3})

export function WarehouseDashboard({context,warehouse,result,sku,filter,loading,error,search,select,print,retry}: {
    context: ApplicationContext$
    warehouse: Warehouse
    result: OverviewData
    sku: Ref<demo_sku>
    filter: string
    loading: boolean
    error: string
    select: (warehouse: Warehouse) => void
    search: (filter: string) => void
    print: (warehouse: Warehouse) => Promise<void>
    retry: () => void
}) {
    const [section,tab] = useState<Section>("Overview & Stock")
    const [limit,more] = useState(50)
    const [printing,setPrinting] = useState(false)
    const [dark,theme] = useState(() => {
        try {
            const saved = localStorage.getItem("warehouse-theme")
            if (saved === "dark" || saved === "light") return saved === "dark"
        } catch { /* Storage is optional. */ }
        return matchMedia("(prefers-color-scheme: dark)").matches
    })
    useEffect(() => {
        const root = document.documentElement
        const previous = root.style.colorScheme
        root.style.colorScheme = dark ? "dark" : "light"
        try { localStorage.setItem("warehouse-theme", root.style.colorScheme) } catch { /* Storage is optional. */ }
        return () => { root.style.colorScheme = previous }
    }, [dark])
    useEffect(() => { more(50) }, [warehouse, sku, filter])
    const warehouses = [...result.warehouses$]
    const active = warehouses.find(w=>w.warehouse$.ref_guid_$===warehouse?.ref_guid_$) ?? warehouses[0]
    const privateAccess = warehouses.some(w=>!w.public$)
    const allPositions = [...result.positions$]
    const focusedPosition = isEmptyRef$(sku) ? undefined : allPositions.find(r => sameRef$(r.sku$, sku))
    const term = filter.toLowerCase()
    const rows = isEmptyRef$(sku) ? allPositions.filter(r => !term || r.label$.toLowerCase().includes(term)
        || r.sku$.ref_guid_$.toLowerCase() === term) : focusedPosition ? [focusedPosition] : []
    const docs = [...result.documents$], movements = [...result.movements$]
    async function printStock() {
        if (!active || printing || loading) return
        setPrinting(true)
        try {await print(active.warehouse$)} finally {setPrinting(false)}
    }
    const cards = <div className={styles.cards}>{warehouses.map(w=><button type="button" key={w.warehouse$.ref_guid_$}
        aria-pressed={active?.warehouse$.ref_guid_$===w.warehouse$.ref_guid_$} onClick={()=>select(w.warehouse$)}>
        <span className={styles.badge}>{w.public$ ? "Public" : "Private · RLS"}</span><strong>{w.label$}</strong>
        <span>{format(w.items$)} SKUs · {format(w.documents$)} documents</span><span className={w.shortages$?styles.warn:undefined}>{format(w.shortages$)} below minimum</span>
    </button>)}</div>
    return <div className={styles.portal} data-theme={dark?"dark":"light"}>
        <header className={styles.header}><div className={styles.brand}><span aria-hidden="true">▤</span> TypeSer <b>Warehouse</b></div>
            <div className={styles.account}>{context.init$.impersonated === true && <span className={styles.scope}>Viewing as {String(context.init$.email)}</span>}<span>{context.init$.email==="<undefined>"?"Guest":String(context.init$.name || context.init$.email)}</span>
            <button type="button" onClick={()=>theme(!dark)}>{dark?"Light theme":"Dark theme"}</button></div></header>
        <nav className={styles.tabs} aria-label="Warehouse sections">{(["Overview & Stock","Documents","Movements","Warehouses"] as const).map(s=>
            <button type="button" key={s} aria-current={section===s?"page":undefined} onClick={()=>tab(s)}>{s}</button>)}</nav>
        <div className={styles.body}><div className={styles.heading}>
            <div>
                <h1>{section}</h1>
                <strong>TypeSer feature showcase</strong>
            </div>
            <span className={styles.scope}>{privateAccess?"Public + Private (RLS)":"Public only"}</span>
        </div>
        {error && <p role="alert">{error} <button type="button" onClick={retry}>Retry</button></p>}{loading && <p role="status">Loading warehouse data…</p>}
        {cards}
        {section==="Warehouses" ? <WarehousePerspectives context={context}/> : active && !loading && <section className={styles.panel}>
        <div className={styles.tools}><h2>{active.label$}</h2>{section==="Overview & Stock" && <>
            <input aria-label="Search stock" type="search" placeholder="Search SKU" value={focusedPosition?.label$ ?? filter} onChange={e=>search(e.target.value)}/>
            <button type="button" disabled={printing} onClick={printStock}>Print stock</button></>}</div>
        {section==="Overview & Stock" && !isEmptyRef$(sku) && !focusedPosition &&
            <p className={styles.scope} role="status">No stock or minimum level for this SKU at {active.label$}.</p>}
        {section==="Overview & Stock" && focusedPosition && <p className={focusedPosition.has_minimum$ && focusedPosition.quantity$ < focusedPosition.minimum$ ? styles.warn : styles.scope}>
            {active.label$} · <strong>{focusedPosition.label$}</strong>: {formatQtyWithUnit$(focusedPosition.quantity$, focusedPosition.unit$)}
            {focusedPosition.has_minimum$ ? ` (minimum ${formatQtyWithUnit$(focusedPosition.minimum$, focusedPosition.unit$)})` : ""}
        </p>}
        <div className={styles.scroll}>{section==="Overview & Stock" ? <table><thead><tr><th>SKU</th><th>On hand</th><th>Minimum</th></tr></thead>
            <tbody>{rows.slice(0,limit).map(r=><tr key={r.sku$.ref_guid_$}><td>{r.label$}</td>
            <td className={r.has_minimum$ && r.quantity$<r.minimum$ ? styles.shortage:undefined}>{formatQtyWithUnit$(r.quantity$, r.unit$)}</td>
            <td>{r.has_minimum$?formatQtyWithUnit$(r.minimum$, r.unit$):"—"}</td></tr>)}</tbody></table>
            : section==="Documents" ? <table><thead><tr><th>Number</th><th>Document</th><th>Date</th><th>Warehouse</th><th>Destination</th><th>Status</th></tr></thead>
            <tbody>{docs.map((r, i)=><tr key={r.document$?.ref_guid_$ ?? `${r.number$}-${i}`}><td>{r.number$}</td><td>{r.kind$}</td><td>{r.date$.toLocaleDateString()}</td><td>{r.warehouse$}</td><td>{r.destination$||"—"}</td><td>{r.posted$?"Posted":"Draft"}</td></tr>)}</tbody></table>
            : <table><thead><tr><th>SKU</th><th>Document</th><th>Date</th><th>Change</th></tr></thead><tbody>{movements.map((r,i)=><tr key={i}>
                <td>{r.label$}</td><td>{r.number$}</td><td>{r.date$.toLocaleDateString()}</td><td>{format(r.quantity$)}</td></tr>)}</tbody></table>}</div>
        {section==="Overview & Stock" ? <footer>{format(rows.length)} {rows.length === 1 ? "SKU" : "SKUs"} {rows.length>limit && <button type="button" onClick={()=>more(limit+50)}>Show more</button>}</footer> :
            <footer>{section==="Documents"?docs.length:movements.length} most recent {section.toLowerCase()}</footer>}</section>}
        {section!=="Warehouses" && <WarehousePerspectives context={context}/>}</div></div>
}
