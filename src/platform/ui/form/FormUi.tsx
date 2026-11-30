import type {MdModelClassSpec} from "src/platform/types/types";
import {registerType} from "src/platform/metadata/metadata";
import {Sys_ui_form, sys_ui_form} from "src/platform/ui/model/ui-forms";
import type {RuntimeForm} from "src/platform/ui/form/runtime-form";

export class FormUi extends sys_ui_form {
    declare static readonly materializedSuper: Sys_ui_form
    declare readonly form$: RuntimeForm<any>

    after_set_value_$(key$: string) {
        if (key$ in {read_only$: 1}) this.form$.invalidate_form_items_$()
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {} as const satisfies MdModelClassSpec<typeof FormUi>)
}
