import type {JSX} from "react"
import {isSubtype$} from "src/platform/core/utils"
import {attr_scalar, attr_table, md_accounting_register, md_accumulation_register, md_form, md_memory_object, registerType,
    sys_bool, sys_string} from "src/platform/metadata/metadata"
import type {attr_table_wrapper} from "src/platform/metadata/tree-wrappers"
import type {app_manager} from "src/platform/runtime/app-manager"
import {SystemCapability} from "src/platform/runtime/live-capabilities"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms"
import {loadReferencePanels$} from "./reference-forms"
import {referenceWindow$} from "./reference-tools"
import type {RuntimeForm} from "./runtime-form"

class sys_ui_totals_register extends md_memory_object {
    declare selected$: boolean
    declare type_id$: string
    declare caption$: string
    declare monthly$: string
    declare current$: string

    static spec_$ = /* @__PURE__ */ registerType(this, {instanceFields$: () => ({
        selected$: {role: attr_scalar, type: sys_bool}, type_id$: {role: attr_scalar, type: sys_string},
        caption$: {role: attr_scalar, type: sys_string}, monthly$: {role: attr_scalar, type: sys_string},
        current$: {role: attr_scalar, type: sys_string},
    })})
}

export class sys_ui_recalculate_totals extends md_form {
    declare parameters$: Sys_ui_form_parameters & {
        render_totals_$: (form$: FForm<typeof sys_ui_recalculate_totals>) => JSX.Element
    }
    declare registers$: attr_table_wrapper<sys_ui_totals_register>

    static available_$(manager$: FForm<typeof app_manager>) {
        const access$ = manager$.capabilities$
        return !!access$?.allows$({system$: SystemCapability.recalculateTotals}) &&
            Object.values(manager$.parameters$.classes$[0].children).some(type$ =>
                (isSubtype$(type$, md_accumulation_register) || isSubtype$(type$, md_accounting_register)) && access$.allows$({type$: type$.code$}))
    }

    static async openFor_$(owner$: RuntimeForm<any>, manager$: FForm<typeof app_manager>) {
        if (!this.available_$(manager$)) return
        const {renderRegisterTotals$} = await loadReferencePanels$()
        if (owner$.lifetime_signal_$.aborted || !this.available_$(manager$)) return
        const parameters$: sys_ui_recalculate_totals["parameters$"] = {
            ...referenceWindow$(owner$), render_totals_$: renderRegisterTotals$,
        }
        return this.open_$(parameters$)
    }

    static render_form_$(form$: FForm<typeof sys_ui_recalculate_totals>) {
        return form$.parameters$.render_totals_$(form$)
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Recalculate totals"}),
        instanceFields$: () => ({registers$: {role: attr_table, type: sys_ui_totals_register}}),
    })
}
