import {formItemLayout$, fieldCaptionDirection$} from "src/platform/ui/group/group-usual/group-layout"
import {resolveFormHeight$} from "src/platform/ui/form/form-height-units"
import {ui_enum_form_item_title_location as location} from "src/platform/ui/model/ui-enums"
import {useEffect, useRef, useState} from "react"
import {sys_ui_f_field} from "src/platform/ui/model/ui-items"
import {md_blob, registerType, sys_mime_type} from "src/platform/metadata/metadata"
import type {MdModelClassSpec, SpecStatic} from "src/platform/types/types"
import {BlobValue$} from "src/platform/runtime/impl-blob"
import type {RuntimeItem} from "src/platform/ui/form/runtime-form"
import type {Sys_ui_f_blob_field_on_change_event} from "src/platform/ui/contracts/types-ui-events"
import styles from "src/platform/styles/blob-file.module.css"

export type Sys_ui_f_field_blob_file = typeof sys_ui_f_field_blob_file
export class sys_ui_f_field_blob_file extends sys_ui_f_field {
    declare on_change$?: Sys_ui_f_blob_field_on_change_event<this>
    render$() {
        const runtime$ = this as this & RuntimeItem<any>
        runtime$.depend_on_item_version_$(runtime$.form$.Form$)
        return this.visible$ === false ? null : <FileField$ item$={this}/>
    }
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -129, description$: "Blob File Field"} as const satisfies SpecStatic<Sys_ui_f_field_blob_file>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_field_blob_file>)
}

function acceptedExtensions$(value$: string): string[] {
    const extensions$ = value$.split(",").map(extension$ => extension$.trim()).filter(Boolean)
    if (extensions$.some(extension$ => !/^\.[a-z0-9]+(?:[._+-][a-z0-9]+)*$/i.test(extension$))) {
        throw new Error(`Blob extensions$ must contain comma-separated dot-prefixed extensions: ${value$}`)
    }
    return extensions$
}

function fileType$(contentType$: string, extensions$: readonly string[]): string {
    return contentType$ || extensions$[0]?.slice(1).toUpperCase() || "Binary file"
}

function fileSize$(size$: number): string {
    if (size$ < 1024) return `${size$} B`
    if (size$ < 1048576) return `${(size$ / 1024).toFixed(size$ < 10240 ? 1 : 0)} KB`
    return `${(size$ / 1048576).toFixed(size$ < 10485760 ? 1 : 0)} MB`
}

function downloadName$(descriptorName$: string | undefined, contentType$: string, extensions$: readonly string[]): string {
    const base$ = (descriptorName$ || "file").replace(/\$$/, "")
    const extension$ = contentType$ === "application/pdf" ? ".pdf"
        : contentType$ === "image/jpeg" ? ".jpg"
        : contentType$ === "image/png" ? ".png"
        : extensions$[0] || ""
    return base$ + extension$
}

function defaultContentType$(blobType$: typeof md_blob): string {
    return blobType$.mime$ === sys_mime_type.empty_value_$ ? "application/octet-stream"
        : blobType$.mime$?.content_type$ || "application/octet-stream"
}

function FileField$({item$}: {item$: sys_ui_f_field_blob_file}) {
    const runtime$ = item$ as sys_ui_f_field_blob_file & RuntimeItem<any>
    const value$ = item$.data_path$
    if (!(value$ instanceof BlobValue$)) throw new Error("File field requires a materialized blob value")
    const descriptor$ = runtime$.attributes$?.data_path$
    const type$ = descriptor$?.value_type$
    const blobType$ = type$ && (type$ === md_blob || type$.prototype instanceof md_blob) ? type$ as typeof md_blob : undefined
    if (!blobType$) throw new Error("File field requires an md_blob typed path")
    const extensions$ = acceptedExtensions$(blobType$.extensions$ || "")
    const readOnly$ = item$.enabled$ === false || item$.read_only$ === true || descriptor$?.frozen$ === true || runtime$.form$.item_read_only_$(runtime$)
    const input$ = useRef<HTMLInputElement>(null)
    const [localUrl$, setLocalUrl$] = useState<{readonly value$: BlobValue$, readonly url$: string}>()
    const [details$, setDetails$] = useState<{readonly value$: BlobValue$, readonly content_type$: string, readonly size$: number}>()
    const [availability$, setAvailability$] = useState<{readonly value$: BlobValue$, readonly exists$: boolean}>()
    const [error$, setError$] = useState("")
    useEffect(() => {
        if (!value$.pending_data$) return
        const release$ = value$.retainUrl$()
        setLocalUrl$({value$: value$, url$: value$.url$})
        return release$
    }, [value$])
    useEffect(() => {
        let active$ = true
        setDetails$(undefined)
        setAvailability$(undefined)
        if (value$.pending_data$) {
            setDetails$({value$: value$, content_type$: value$.pending_data$.type || defaultContentType$(blobType$), size$: value$.pending_data$.size})
            setAvailability$({value$: value$, exists$: true})
            return () => { active$ = false }
        }
        if (!value$.url$) {
            setAvailability$({value$: value$, exists$: false})
            return () => { active$ = false }
        }
        void value$.head$().then(details$ => {
            if (!active$) return
            if (details$) {
                setDetails$({value$: value$, ...details$})
                setAvailability$({value$: value$, exists$: true})
                setError$("")
            } else {
                setAvailability$({value$: value$, exists$: false})
                setError$("")
            }
        }).catch(error$ => {
            if (active$) {
                setAvailability$({value$: value$, exists$: false})
                setError$(error$ instanceof Error ? error$.message : "Cannot read file details")
            }
        })
        return () => { active$ = false }
    }, [value$, blobType$])
    const pendingDetails$ = value$.pending_data$ ? {
        value$: value$,
        content_type$: value$.pending_data$.type || defaultContentType$(blobType$),
        size$: value$.pending_data$.size,
    } : undefined
    const currentDetails$ = pendingDetails$ || (details$?.value$ === value$ ? details$ : undefined)
    const currentAvailability$ = availability$?.value$ === value$ ? availability$ : undefined
    const hasFile$ = value$.pending_data$ ? true : currentAvailability$?.exists$ === true
    const loading$ = !value$.pending_data$ && !!value$.url$ && currentAvailability$?.exists$ !== false && !currentDetails$
    const url$ = value$.pending_data$ ? localUrl$?.value$ === value$ ? localUrl$.url$ : "" : hasFile$ ? value$.url$ : ""
    const choose$ = (input$: HTMLInputElement) => {
        const file$ = input$.files?.[0]
        input$.value = ""
        if (!file$ || readOnly$) return
        const lowerName$ = file$.name.toLowerCase()
        if (extensions$.length && !extensions$.some(extension$ => lowerName$.endsWith(extension$.toLowerCase()))) {
            setError$(`Choose a ${extensions$.join(", ")} file`)
            return
        }
        if (file$.size > (blobType$.max_length$ || 67108864)) {
            setError$("File is too large")
            return
        }
        const replacement$ = value$.replace$(file$)
        setLocalUrl$({value$: replacement$, url$: replacement$.url$})
        setDetails$({value$: replacement$, content_type$: file$.type || defaultContentType$(blobType$), size$: file$.size})
        setAvailability$({value$: replacement$, exists$: true})
        const previous$ = item$.data_path$
        item$.data_path$ = replacement$
        const changed$ = !Object.is(previous$, item$.data_path$)
        runtime$.form$.notify_interactive_change_$(runtime$, changed$)
        if (changed$) item$.on_change$?.({item$, file$: file$})
        setError$("")
    }
    const persistedName$ = downloadName$(descriptor$?.name$, currentDetails$?.content_type$ || defaultContentType$(blobType$), extensions$)
    const downloadNameValue$ = value$.pending_data$ instanceof File ? value$.pending_data$.name : persistedName$
    return <div ref={runtime$.set_cover_element_$} className={[styles.field, item$.class_name$].filter(Boolean).join(" ")} style={item$.class_name$ ? undefined : {...formItemLayout$(item$), flexDirection: fieldCaptionDirection$(item$.title_location$)}}>
        {item$.title_location$ !== location.none$ && <span style={item$.class_name$ ? undefined : {minHeight: resolveFormHeight$(item$.title_height$, item$.form$.Form$.scale$)}}>{item$.title$ || descriptor$?.description$}</span>}
        <div className={styles.file}>
            <span className={styles.details}>{currentDetails$
                ? `${fileType$(currentDetails$.content_type$, extensions$)} · ${fileSize$(currentDetails$.size$)}`
                : loading$ ? "Reading file details…" : "No file"}</span>
            {item$.enabled$ !== false && url$ && <a href={url$} target="_blank" rel="noreferrer">View</a>}
            {item$.enabled$ !== false && url$ && <a href={url$} download={downloadNameValue$}>Download</a>}
            {!readOnly$ && <>
                <input ref={input$} type="file" accept={extensions$.join(",") || undefined} hidden
                       onChange={event$ => choose$(event$.currentTarget)}/>
                <button type="button" className={styles.link} onClick={() => input$.current?.click()}>{hasFile$ ? "Replace" : "Choose file"}</button>
                <button type="button" className={styles.clear} aria-label="Clear file" title="Clear" disabled={!hasFile$}
                        onClick={() => {
                            const cleared$ = value$.clear$()
                            setDetails$(undefined)
                            setAvailability$({value$: cleared$, exists$: false})
                            const previous$ = item$.data_path$
                            item$.data_path$ = cleared$
                            const changed$ = !Object.is(previous$, item$.data_path$)
                            runtime$.form$.notify_interactive_change_$(runtime$, changed$)
                            if (changed$) item$.on_change$?.({item$, file$: null})
                            setError$("")
                        }}>×</button>
            </>}
        </div>
        {error$ && <span role="alert" className={styles.error}>{error$}</span>}
    </div>
}
