import {formItemLayout$} from "src/platform/ui/group/group-usual/group-layout"
import "./enums"
import {attr_unknown,registerType} from "src/platform/metadata/metadata"
import {ui_enum_form_field_type} from "src/platform/ui/model/ui-enums"
import {sys_spreadsheet_document} from "./document"
import {sys_ui_f_field} from "src/platform/ui/model/ui-items"
import type {RuntimeItem} from "src/platform/ui/form/runtime-form"
import {openReferenceObject$} from "src/platform/ui/form/reference-tools"
import {SpreadsheetViewer,type DetailEvent$,type ViewerProps} from "./viewer"
import {lazy, Suspense} from "react"
import type {PrintSheet} from "./preview"

const PrintPreview = lazy(async () => ({default: (await import("./preview")).PrintPreview}))
import type {DocumentJson} from "./schema"

export class sys_ui_f_field_spreadsheet_document extends sys_ui_f_field {
    declare document$:DocumentJson|undefined
    declare packet$:PrintSheet[]|undefined
    declare template_debug_overlay$:boolean
    declare debug$:boolean
    declare on_detail_processing$:(event:DetailEvent$)=>void
    declare on_detail_context$?:(event:DetailEvent$)=>boolean
    declare render_drawing$?:ViewerProps["renderDrawing"]
    static spec_$=/* @__PURE__ */ registerType(this,{
        staticFieldValues$:()=>({description$:"Spreadsheet document field"}),
        instance$:()=>({type$:ui_enum_form_field_type.sys_ui_f_field_spreadsheet_document$}),
        instanceFields$:()=>({template_debug_overlay$:{role:attr_unknown,type:null},document$:{role:attr_unknown,type:null},packet$:{role:attr_unknown,type:null},debug$:{role:attr_unknown,type:null},on_detail_processing$:{role:attr_unknown,type:null},on_detail_context$:{role:attr_unknown,type:null},render_drawing$:{role:attr_unknown,type:null}})
    })
    render$(){
        if (this.visible$ === false) return null
        const runtime=this as this & RuntimeItem<any>,open=(guid:string)=>{void openReferenceObject$(runtime.form$,guid)}
        runtime.depend_on_item_version_$(runtime.form$.Form$)
        const locked=this.read_only$===true || runtime.form$.Form$.read_only$ || runtime.form$.item_read_only_$(runtime)
        const wrap = (viewer: React.ReactNode) => <div ref={runtime.set_cover_element_$} className={this.class_name$ || undefined} style={formItemLayout$(this)}>{viewer}</div>
        if(this.packet$)return wrap(<Suspense fallback={<p role="status">Loading print preview…</p>}><PrintPreview readOnly={locked} sheets={this.packet$} openRef={open} onDetail={this.on_detail_processing$}/></Suspense>)
        const value=this.document$??this.data_path$,doc=value instanceof sys_spreadsheet_document?value.model:value as DocumentJson|undefined
        return doc?wrap(<SpreadsheetViewer doc={doc} readOnly={locked || doc.view_settings.read_only!==false} debug={this.template_debug_overlay$??this.debug$} onDetail={this.on_detail_processing$} onDetailContext={this.on_detail_context$} renderDrawing={this.render_drawing$} openRef={open}/>):null
    }
}
