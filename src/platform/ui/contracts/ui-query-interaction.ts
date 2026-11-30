import type {ui_enum_dialog_return_code} from "src/platform/ui/model/ui-enums"
import type {sys_ui_f_button} from "src/platform/ui/model/ui-items"
import type {UiButtonTarget$} from "src/platform/ui/contracts/ui-interaction"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"

/** One actual request_close_$ invocation; never a business-dialog classification. */
export type UiFormCloseOperation$ = {
    readonly owner$: RuntimeForm<any>
    /** Aborted on cancellation, owner disposal, or completion of this invocation. */
    readonly signal$: AbortSignal
    get_confirmation_$(): UiQueryInteraction$ | undefined
}

/** Ephemeral query renderer registration, outside metadata and persistence. */
export type UiQueryInteraction$ = {
    readonly form$: RuntimeForm<any>
    readonly close_operation_$?: UiFormCloseOperation$
    get_button_$(code$: ui_enum_dialog_return_code): sys_ui_f_button | undefined
    get_target_$(code$: ui_enum_dialog_return_code): UiButtonTarget$ | undefined
}
