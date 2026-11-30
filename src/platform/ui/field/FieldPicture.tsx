import {formItemLayout$, fieldCaptionDirection$} from "src/platform/ui/group/group-usual/group-layout"
import {resolveFormHeight$} from "src/platform/ui/form/form-height-units"
import {ui_enum_form_item_title_location as location} from "src/platform/ui/model/ui-enums"
import {useEffect, useRef, useState, type CSSProperties} from "react"
import {sys_ui_f_field_picture} from "src/platform/ui/model/ui-items"
import {md_blob, registerType, sys_blob_image_processing} from "src/platform/metadata/metadata"
import type {MdModelClassSpec, SpecStatic} from "src/platform/types/types"
import {BlobValue$} from "src/platform/runtime/impl-blob"
import type {RuntimeItem} from "src/platform/ui/form/runtime-form"
import type {Sys_ui_f_blob_field_on_change_event} from "src/platform/ui/contracts/types-ui-events"
import {ui_enum_picture_size} from "src/platform/ui/model/ui-enums"
import styles from "src/platform/styles/blob-picture.module.css"

export type Sys_ui_f_field_blob_picture = typeof sys_ui_f_field_blob_picture
export class sys_ui_f_field_blob_picture extends sys_ui_f_field_picture {
    declare on_change$?: Sys_ui_f_blob_field_on_change_event<this>
    render$() {
        const runtime$ = this as this & RuntimeItem<any>
        runtime$.depend_on_item_version_$(runtime$.form$.Form$)
        return this.visible$ === false ? null : <PictureField$ item$={this} form_scale$={runtime$.form$.Form$.scale$}/>
    }
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -128, description$: "Blob Picture Field"} as const satisfies SpecStatic<Sys_ui_f_field_blob_picture>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_field_blob_picture>)
}

export function BlobPicture$({url$, fit$ = "contain", onLoad$}: {url$: string, fit$?: CSSProperties["objectFit"], onLoad$?: () => void}) {
    const [failedUrl$, setFailedUrl$] = useState<string>()
    return url$ && failedUrl$ !== url$
        ? <img className={styles.image} src={url$} alt="" loading="lazy" style={{objectFit: fit$}}
               onLoad={onLoad$} onError={() => setFailedUrl$(url$)}/>
        : <span className={styles.placeholder}>no image</span>
}

function PictureField$({item$, form_scale$}: {item$: sys_ui_f_field_blob_picture, form_scale$: number | undefined}) {
    const runtime$ = item$ as sys_ui_f_field_blob_picture & RuntimeItem<any>
    const value$ = item$.data_path$
    if (!(value$ instanceof BlobValue$) && typeof value$ !== "string") throw new Error("Picture field requires a blob or an image URL")
    const descriptor$ = runtime$.attributes$?.data_path$
    const type$ = descriptor$?.value_type$
    const blobType$ = type$ && (type$ === md_blob || type$.prototype instanceof md_blob) ? type$ as typeof md_blob : undefined
    const processedSource$ = blobType$?.image_processing$ === sys_blob_image_processing.source$
    const processedVariant$ = blobType$?.image_processing$ === sys_blob_image_processing.variant$
    const readOnly$ = item$.enabled$ === false || processedVariant$ || item$.read_only$ === true || descriptor$?.frozen$ === true || runtime$.form$.item_read_only_$(runtime$)
    const fileInput$ = useRef<HTMLInputElement>(null)
    const cameraInput$ = useRef<HTMLInputElement>(null)
    const selection$ = useRef(0)
    const [loadedUrl$, setLoadedUrl$] = useState("")
    const [preview$, setPreview$] = useState<{value$: BlobValue$, url$: string}>()
    const [error$, setError$] = useState("")
    useEffect(() => {
        if (!(value$ instanceof BlobValue$) || !value$.pending_data$) return
        const release$ = value$.retainUrl$()
        setPreview$({value$, url$: value$.url$})
        return release$
    }, [value$])
    useEffect(() => () => { selection$.current++ }, [])
    const url$ = typeof value$ === "string" ? value$ : value$.pending_data$
        ? preview$?.value$ === value$ ? preview$.url$ : "" : value$.url$
    const hasImage$ = !!url$ && (url$ === loadedUrl$ || value$ instanceof BlobValue$ && !!value$.pending_data$)
    const choose$ = async (input$: HTMLInputElement) => {
        const file$ = input$.files?.[0]
        input$.value = ""
        if (!file$ || readOnly$ || !blobType$) return
        const serial$ = ++selection$.current
        try {
            if (processedSource$ && !['image/jpeg', 'image/png', 'image/webp'].includes(file$.type)) throw new Error("Choose a JPEG, PNG, or WebP image")
            if (file$.size > (blobType$.max_length$ || 67108864)) throw new Error("Image file is too large")
            const decoded$ = await createImageBitmap(file$)
            const pixels$ = decoded$.width * decoded$.height
            decoded$.close()
            if (pixels$ > (blobType$.image_max_pixels$ || 40000000)) throw new Error("Image exceeds the published pixel limit")
            if (serial$ !== selection$.current || item$.data_path$ !== value$ || item$.enabled$ === false || item$.read_only$ || runtime$.form$.item_read_only_$(runtime$)) return
            if (!(value$ instanceof BlobValue$)) throw new Error("Image URL is read-only")
            const previous$ = item$.data_path$
            item$.data_path$ = value$.replace$(file$)
            const changed$ = !Object.is(previous$, item$.data_path$)
            runtime$.form$.notify_interactive_change_$(runtime$, changed$)
            if (changed$) item$.on_change$?.({item$, file$: file$})
            setError$("")
        } catch (error$) {
            if (serial$ === selection$.current) setError$(error$ instanceof Error ? error$.message : "Cannot decode image")
        }
    }
    const editable$ = !!blobType$ && !readOnly$
    const areaStyle$ = item$.class_name$ ? undefined : {width: item$.width$ || item$.horizontal_stretch$ ? "100%" : undefined, height: resolveFormHeight$(item$.height$, form_scale$, "picture") ?? Math.round(130 * (form_scale$ || 100) / 100)}
    const fit$ = item$.picture_size$ === ui_enum_picture_size.stretch$ ? "fill"
        : item$.picture_size$ === ui_enum_picture_size.real_size$ || item$.picture_size$ === ui_enum_picture_size.real_size_ignore_scale$ ? "none" : "contain"
    return <div ref={runtime$.set_cover_element_$} className={[styles.field, item$.class_name$].filter(Boolean).join(" ")} style={item$.class_name$ ? undefined : {...formItemLayout$(item$, "picture"), height: undefined, flexDirection: fieldCaptionDirection$(item$.title_location$)}}>
        {item$.title_location$ !== location.none$ && <span style={item$.class_name$ ? undefined : {minHeight: resolveFormHeight$(item$.title_height$, item$.form$.Form$.scale$)}}>{item$.title$ || descriptor$?.description$}</span>}
        <div className={styles.content}>
            {editable$ ? <button id={item$.html_id$ || undefined} type="button" className={styles.area}
                    style={areaStyle$}
                    aria-label={hasImage$ ? "Replace image" : "Add image"} onClick={() => fileInput$.current?.click()}>
                <BlobPicture$ url$={url$} fit$={fit$} onLoad$={() => setLoadedUrl$(url$)}/>
            </button> : <div className={styles.area} id={item$.html_id$ || undefined} style={areaStyle$}><BlobPicture$ url$={url$} fit$={fit$}/></div>}
            {editable$ && <div className={styles.actions}>
                <input ref={fileInput$} type="file" accept={processedSource$ ? "image/jpeg,image/png,image/webp" : "image/*"} hidden onChange={event$ => void choose$(event$.currentTarget)}/>
                <input ref={cameraInput$} type="file" accept={processedSource$ ? "image/jpeg,image/png,image/webp" : "image/*"} capture="environment" hidden onChange={event$ => void choose$(event$.currentTarget)}/>
                <button type="button" onClick={() => fileInput$.current?.click()}>Choose image</button>
                <button type="button" onClick={() => cameraInput$.current?.click()}>Camera</button>
                <button type="button" disabled={!hasImage$} onClick={() => {
                    if (!(value$ instanceof BlobValue$)) return
                    selection$.current++
                    const previous$ = item$.data_path$
                    item$.data_path$ = value$.clear$()
                    const changed$ = !Object.is(previous$, item$.data_path$)
                    runtime$.form$.notify_interactive_change_$(runtime$, changed$)
                    if (changed$) item$.on_change$?.({item$, file$: null})
                    setError$("")
                }}>Clear</button>
            </div>}
            {error$ && <span role="alert" className={styles.error}>{error$}</span>}
        </div>
    </div>
}
