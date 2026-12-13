import {md_form, registerType} from "src/platform/metadata/metadata"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms"
import {sys_ui_f_button, sys_ui_f_group_command_bar, sys_ui_form_command} from "src/platform/ui/model/ui-items"
import {SystemCapability, typeAllows$} from "src/platform/runtime/live-capabilities"
import {lazy, Suspense, type ComponentProps} from "react"
import type {DeletionToolbar} from "./reference-panels"

export function loadReferencePanels$() {
    return import("./reference-panels")
}
const FindPanel = lazy(async () => ({default: (await loadReferencePanels$()).FindReferencesPanel}))
const DeletePanel = lazy(async () => ({default: (await loadReferencePanels$()).DeletionPanel}))

function FindReferencesPanel(props: ComponentProps<typeof FindPanel>) {
    return <Suspense fallback={<p role="status">Loading references…</p>}><FindPanel {...props}/></Suspense>
}
function DeletionPanel(props: ComponentProps<typeof DeletePanel>) {
    return <Suspense fallback={<p role="status">Loading deletion tools…</p>}><DeletePanel {...props}/></Suspense>
}

export class sys_ui_find_references extends md_form {
    declare parameters$: Sys_ui_form_parameters & {target$?: string, target_label$?: string}
    declare static open_$: typeof md_form.open_$ & ((parameters$: sys_ui_find_references["parameters$"]) => Promise<unknown>)
    static render_form_$(form$: FForm<typeof sys_ui_find_references>) {
        const {Form$} = form$
        const {Results$} = form$.createItems_$(FindReferencesPanel)
        return <Form$><Results$ form$={form$} target$={form$.parameters$.target$} target_label$={form$.parameters$.target_label$}/></Form$>
    }
    static spec_$ = /* @__PURE__ */ registerType(this,{staticFieldValues$:()=>({description$:"Find references"})})
}

export class sys_ui_delete_marked_objects extends md_form {
    static render_form_$(form$: FForm<typeof sys_ui_delete_marked_objects>) {
        if (!typeAllows$(form$, {system$: SystemCapability.deleteMarked})) throw new Error("Administrator access is required")
        const {Form$} = form$
        const {Processing$} = form$.createItems_$(DeletionPanel)
        const {Actions$} = form$.createMaterializedItems_$(sys_ui_f_group_command_bar)
        const {Check$, Delete$, Close$} = form$.createMaterializedItems_$(sys_ui_f_button)
        let toolbar: DeletionToolbar | undefined
        const bindToolbar$ = (state: DeletionToolbar) => {
            toolbar = state
            Check$.enabled$ = state.canCheck
            Delete$.enabled$ = state.canDelete
            Delete$.title$ = state.retry ? "Retry deletion" : "Delete"
            Close$.enabled$ = !state.busy
        }
        return <Form$><Processing$ form$={form$} bindToolbar$={bindToolbar$}>
            <Actions$ auto_fill$={false} hide_all_actions$>
                <Check$ command$={sys_ui_form_command.adjust_value$({title$: "Check references", action$: () => toolbar?.check()})}/>
                <Delete$ command$={sys_ui_form_command.adjust_value$({title$: "Delete", action$: () => toolbar?.remove()})}/>
                <Close$ command$={sys_ui_form_command.adjust_value$({title$: "Close", action$: () => form$.close$()})}/>
            </Actions$>
        </Processing$></Form$>
    }
    static spec_$ = /* @__PURE__ */ registerType(this,{staticFieldValues$:()=>({description$:"Delete marked objects"})})
}

function SettingsRecord({fields$}: {fields$: Record<string,unknown> | null}) {
    if (!fields$) return <p>No settings record is visible to your account on this site.</p>
    return <dl>{Object.entries(fields$).map(([field,value])=><div key={field}><dt>{field}</dt>
        <dd>{value == null ? "—" : typeof value === "object" ? JSON.stringify(value) : String(value)}</dd></div>)}</dl>
}
export class sys_ui_reference_settings extends md_form {
    declare parameters$: Sys_ui_form_parameters & {fields$: Record<string,unknown> | null}
    declare static open_$: typeof md_form.open_$ & ((parameters$: sys_ui_reference_settings["parameters$"]) => Promise<unknown>)
    static render_form_$(form$: FForm<typeof sys_ui_reference_settings>) {
        const {Form$} = form$
        const {Record$} = form$.createItems_$(SettingsRecord)
        return <Form$ maximizable$={false} resizable$={false}><Record$ fields$={form$.parameters$.fields$}/></Form$>
    }
    static spec_$ = /* @__PURE__ */ registerType(this,{staticFieldValues$:()=>({description$:"Settings record"})})
}
