import {authLaunchApp} from "src/platform/auth/pre-auth";
import "src/platform/styles/common-preload.css"
import "src/platform/styles/corp-preload.css"
import {rootReact, initSearch} from "src/platform/auth/pre-helpers"
import {initResponse$} from "src/platform/auth/pre-auth"
import {app_manager} from "src/platform/runtime/app-manager"
import {md_form, md_memory_object, md_metadata, attr_scalar, sys_string} from "src/platform/metadata/metadata"
import type {MdModelClassSpec, SpecFields, SpecStatic} from "src/platform/types/types"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms"
import type {UiScalarInputTarget$} from "src/platform/ui/contracts/ui-interaction"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"
import {sys_ui_f_button, sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_form_command} from "src/platform/ui/model/ui-items"
import {ui_enum_dialog_return_code, ui_enum_form_window_open_lock_mode, ui_enum_form_view_mode} from "src/platform/ui/model/ui-enums"
import {awaitUiInteraction$} from "src/platform/ui/common/scalar-input-interaction"
import {Decoration} from "src/platform/ui/field/decoration/Decoration"

export function runChildFormInteractionChecks$(schemaName$: string) {
    if (!__IS_DEV__ || new URLSearchParams(initSearch).get("token") !== "1" || initResponse$.ok !== 1)
        throw new Error("Open this development fixture with ?token=1.")
    const assert$ = (value$: unknown, message$: string) => { if (!value$) throw new Error(message$) }
    const gate$ = () => {
        let release$: () => void = () => undefined
        const promise$ = new Promise<void>(resolve$ => { release$ = resolve$ })
        return {promise$, release$}
    }
    const ready$ = async <Value$,>(read$: () => Value$ | undefined, signal$: AbortSignal): Promise<Value$ | undefined> => {
        const end$ = performance.now() + 5000
        while (!signal$.aborted && performance.now() < end$) {
            const value$ = read$()
            if (value$ !== undefined) return value$
            await new Promise<void>(resolve$ => requestAnimationFrame(() => resolve$()))
        }
        if (signal$.aborted) return
        throw new Error("Owned child/registered target did not become ready")
    }
    type EditorParameters$ = Sys_ui_form_parameters & {
        initialization_$?: Promise<void>, text_end_$?: () => Promise<void>, save_wait_$?: () => Promise<void>
    }
    let nextParameters$: EditorParameters$ = {}, nestedParameters$: EditorParameters$ = {}, saves$ = 0
    const opening$ = (owner$: RuntimeForm<any>, parameters$: EditorParameters$) => ({
        main$: md_memory_object.adjust_value$(), ...parameters$, owner$: owner$,
        window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
        view_mode$: ui_enum_form_view_mode.floating$,
        before_accept$: async () => { await parameters$.save_wait_$?.(); saves$++; return true },
    })
    class Editor$ extends md_form {
        declare parameters$: EditorParameters$
        declare text$: string
        static render_form_$(form$: FForm<typeof Editor$>) {
            const {Form$, createMaterializedItems_$, path_$} = form$
            const {Text$} = createMaterializedItems_$(sys_ui_f_field_input)
            const {Bar$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
            const {Save$, Accept$, Close$, Nested$} = createMaterializedItems_$(sys_ui_f_button)
            const standard$ = form$.get_form_extension_commands_$()
            if (form$.parameters$.initialization_$) form$.wait_for_initialization_$(form$.parameters$.initialization_$)
            return <Form$>
                <Text$ title$="Child text" data_path$={path_$.text$} on_text_edit_end$={event$ => {
                    if (event$.text$ === "wait") return form$.parameters$.text_end_$?.()
                }}/>
                <Bar$ auto_fill$={false} hide_all_actions$>
                    <Save$ command$={standard$?.save_object$}/>
                    <Accept$ command$={standard$?.accept_object$} default_button$/>
                    <Close$ command$={sys_ui_form_command.adjust_value$({title$: "Close child", action$: () => form$.request_close_$()})}/>
                    <Nested$ command$={sys_ui_form_command.adjust_value$({title$: "Open nested child", action$: () => {
                        void Editor$.open_$(opening$(form$, nestedParameters$))
                    }})}/>
                </Bar$>
            </Form$>
        }
        static spec_$ = {
            staticFieldValues$: () => ({code$: 31622, description$: "Ordinary child editor"} satisfies SpecStatic<typeof Editor$>),
            instanceFields$: () => ({text$: {role: attr_scalar, type: sys_string, stored_data$: true, code$: 1}} satisfies SpecFields<typeof Editor$>),
        } satisfies MdModelClassSpec<typeof Editor$>
    }
    // Known public names from this fixture's declared form contract, narrowed by class token.
    const button$ = (form$: RuntimeForm<any>, item$: unknown): sys_ui_f_button => {
        if ((typeof item$ !== "function" && typeof item$ !== "object") || item$ === null ||
            Reflect.get(item$, Reflect.ownKeys({metadata_$: 1})[0]) !== sys_ui_f_button ||
            Reflect.get(item$, Reflect.ownKeys({form$: 1})[0]) !== form$) throw new Error("Declared button is not registered on exact form")
        return item$ as sys_ui_f_button
    }
    const input$ = (form$: RuntimeForm<any>): sys_ui_f_field_input => {
        const item$: unknown = form$.items$.Text$
        if ((typeof item$ !== "function" && typeof item$ !== "object") || item$ === null ||
            Reflect.get(item$, Reflect.ownKeys({metadata_$: 1})[0]) !== sys_ui_f_field_input ||
            Reflect.get(item$, Reflect.ownKeys({form$: 1})[0]) !== form$) throw new Error("Declared input is not registered on exact form")
        return item$ as sys_ui_f_field_input
    }
    const press$ = async (form$: RuntimeForm<any>, item$: unknown, signal$: AbortSignal) => {
        const target$ = await ready$(() => button$(form$, item$).interaction_$?.get_targets_$().find(target$ => target$.accessible$), signal$)
        return target$ ? target$.activate_$(signal$) : false
    }
    const editorTarget$ = async (form$: RuntimeForm<any>, signal$: AbortSignal): Promise<UiScalarInputTarget$ | undefined> => {
        if (!await awaitUiInteraction$(form$.when_initialized_$(), signal$) || signal$.aborted) return
        return ready$(() => {
            if (form$.lifetime_signal_$.aborted || !form$.layout_states_$.visible$) return
            const target$ = input$(form$).interaction_$?.get_target_$()
            return target$?.accessible$ ? target$ : undefined
        }, signal$)
    }
    const acquire$ = (owner$: RuntimeForm<any>, identity$: object, signal$: AbortSignal) => ready$(() => {
        const child$ = owner$.visible_child_$
        return child$?.form_class_$ === Editor$ && child$.owner_form_$ === owner$ && child$.parameters$.unique$ === identity$ &&
            !child$.lifetime_signal_$.aborted ? child$ as FForm<typeof Editor$> : undefined
    }, signal$)
    class Home$ extends md_form {
        declare result$: string
        static render_form_$(home$: FForm<typeof Home$>) {
            const {Form$, createMaterializedItems_$, path_$} = home$
            const {Bar$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
            const {Run$, Open$} = createMaterializedItems_$(sys_ui_f_button)
            const {Result$} = createMaterializedItems_$(Decoration)
            const exercise$ = async () => {
                const actor$ = new AbortController(), removeDispose$ = home$.on_dispose_$(() => actor$.abort())
                const signal$ = actor$.signal
                const open$ = async (parameters$: EditorParameters$ = {}) => {
                    const identity$ = {}, previous$ = home$.visible_child_$
                    nextParameters$ = {...parameters$, unique$: identity$}
                    assert$(await press$(home$, Open$, signal$), "Ordinary Open child was refused")
                    const child$ = await acquire$(home$, identity$, signal$)
                    if (!child$ || child$ === previous$) throw new Error("Fresh exact child was not acquired")
                    return child$
                }
                const edit$ = async (child$: RuntimeForm<any>, text$: string, selectedSignal$ = signal$) => {
                    const target$ = await editorTarget$(child$, selectedSignal$)
                    assert$(target$ && await target$.edit_$(text$, selectedSignal$) && await target$.commit_$(selectedSignal$), "Ordinary child scalar edit/commit failed")
                    return target$!
                }
                const closeWith$ = async (child$: RuntimeForm<any>, code$: ui_enum_dialog_return_code) => {
                    const activation$ = press$(child$, child$.items$.Close$, signal$)
                    const operation$ = await ready$(() => child$.get_close_operation_$(), signal$)
                    const answer$ = await ready$(() => operation$?.get_confirmation_$()?.get_target_$(code$), signal$)
                    assert$(answer$ && await answer$.activate_$(signal$), "Scoped ordinary close-confirmation response failed")
                    assert$(await activation$, "Ordinary Close command failed to settle")
                }
                try {
                    const rootOpenTarget$ = await ready$(() => Open$.interaction_$?.get_targets_$().find(target$ => target$.accessible$), signal$)
                    if (!rootOpenTarget$) throw new Error("Root Open target unavailable")
                    const saveGate$ = gate$()
                    let saveStarted$ = false
                    const child$ = await open$({save_wait_$: async () => { saveStarted$ = true; await saveGate$.promise$ }})
                    assert$(child$.parent_form_$ === home$.layout_states_$.manager$ && child$.owner_form_$ === home$, "Parent/owner separation is not represented")
                    const firstTarget$ = await edit$(child$, "alpha")
                    assert$(child$.text$ === "alpha" && child$.modified$, "Child commit must follow ordinary stored-data lifecycle")
                    assert$(home$.layout_states_$.blocked$ && !await rootOpenTarget$.activate_$(signal$) &&
                        home$.visible_child_$ === child$, "Blocked parent dispatched an action")
                    const beforeSave$ = saves$
                    let saveSettled$ = false
                    const saveActivation$ = press$(child$, child$.items$.Save$, signal$).then(result$ => { saveSettled$ = true; return result$ })
                    await ready$(() => saveStarted$ ? true : undefined, signal$)
                    await new Promise<void>(resolve$ => requestAnimationFrame(() => resolve$()))
                    assert$(!saveSettled$ && child$.modified$ && saves$ === beforeSave$, "Standard Save target settled before its pending handler")
                    saveGate$.release$()
                    assert$(await saveActivation$ && saves$ === beforeSave$ + 1 && !child$.modified$, "Normal Save did not complete before button result")
                    const parentSaveTarget$ = await ready$(() => button$(child$, child$.items$.Save$).interaction_$?.get_targets_$().find(target$ => target$.accessible$), signal$)
                    if (!parentSaveTarget$) throw new Error("Parent Save target unavailable")
                    const nestedIdentity$ = {}
                    nestedParameters$ = {unique$: nestedIdentity$}
                    assert$(await press$(child$, child$.items$.Nested$, signal$), "Nested opening failed")
                    const nested$ = await acquire$(child$, nestedIdentity$, signal$)
                    if (!nested$) throw new Error("Nested child not acquired")
                    assert$(child$.layout_states_$.blocked$ && !await firstTarget$.edit_$("blocked", signal$) &&
                        !await parentSaveTarget$.activate_$(signal$), "Nested child lock was bypassed")
                    const nestedTarget$ = await edit$(nested$, "beta")
                    await closeWith$(nested$, ui_enum_dialog_return_code.cancel$)
                    assert$(!nested$.lifetime_signal_$.aborted && nested$.modified$ && nested$.text$ === "beta", "Cancel lost nested draft")
                    await closeWith$(nested$, ui_enum_dialog_return_code.no$)
                    assert$(await nested$.close_promise_$ === undefined && nested$.lifetime_signal_$.aborted &&
                        !await nestedTarget$.edit_$("late", signal$) && !child$.layout_states_$.blocked$, "Closed nested form accepted late input or retained owner lock")
                    const acceptedMain$ = child$.parameters$.main$
                    assert$(await press$(child$, child$.items$.Accept$, signal$), "Ordinary child OK was refused")
                    assert$(await child$.close_promise_$ === acceptedMain$ && child$.lifetime_signal_$.aborted &&
                        !home$.layout_states_$.blocked$, "Normal child acceptance did not return to owner")

                    const initializationGate$ = gate$(), initializing$ = await open$({initialization_$: initializationGate$.promise$})
                    const mountingActor$ = new AbortController()
                    const awaitingMount$ = editorTarget$(initializing$, mountingActor$.signal)
                    mountingActor$.abort()
                    assert$(await awaitingMount$ === undefined, "Cancelled initializer wait acquired an action target")
                    initializationGate$.release$()
                    assert$(await initializing$.when_initialized_$(), "Initializer never settled")
                    assert$(await press$(initializing$, initializing$.items$.Close$, signal$), "Initializing child cleanup failed")

                    const validationGate$ = gate$(), pending$ = await open$({text_end_$: () => validationGate$.promise$})
                    const pendingTarget$ = await editorTarget$(pending$, signal$)
                    if (!pendingTarget$) throw new Error("Pending-validation target not mounted")
                    const validationActor$ = new AbortController()
                    assert$(await pendingTarget$.edit_$("wait", validationActor$.signal), "Pending draft edit failed")
                    const commit$ = pendingTarget$.commit_$(validationActor$.signal)
                    validationActor$.abort()
                    assert$(!await commit$ && pending$.text$ === "", "Cancelled validation assigned child data")
                    validationGate$.release$()
                    await ready$(() => pendingTarget$.accessible$ ? true : undefined, signal$)
                    assert$(pending$.text$ === "", "Validation wrote late after cancellation")
                    await edit$(pending$, "retry")
                    assert$(await press$(pending$, pending$.items$.Accept$, signal$), "Retry acceptance failed")

                    const dispatchedSaveGate$ = gate$()
                    let dispatchedSaveStarted$ = false
                    const saving$ = await open$({save_wait_$: async () => { dispatchedSaveStarted$ = true; await dispatchedSaveGate$.promise$ }})
                    await edit$(saving$, "dispatched")
                    const saveActor$ = new AbortController(), beforeDispatchedSave$ = saves$
                    const dispatchedSave$ = press$(saving$, saving$.items$.Save$, saveActor$.signal)
                    await ready$(() => dispatchedSaveStarted$ ? true : undefined, signal$)
                    saveActor$.abort()
                    const refusedReset$ = await saving$.reinitialize_$({...saving$.parameters$, main$: md_memory_object.adjust_value$()}, {ask_save$: false})
                    assert$(refusedReset$ === undefined && !saving$.lifetime_signal_$.aborted, "Replacement bypassed pending normal save")
                    dispatchedSaveGate$.release$()
                    assert$(!await dispatchedSave$ && saves$ === beforeDispatchedSave$ + 1 && !saving$.modified$ &&
                        !await press$(saving$, saving$.items$.Close$, saveActor$.signal), "Cancelled actor dispatched late action or pretended to roll back Save")
                    assert$(await press$(saving$, saving$.items$.Close$, signal$), "Dispatched-save fixture cleanup failed")

                    const replacementGate$ = gate$(), previous$ = await open$({text_end_$: () => replacementGate$.promise$})
                    const previousTarget$ = await editorTarget$(previous$, signal$)
                    if (!previousTarget$) throw new Error("Replacement target unavailable")
                    assert$(await previousTarget$.edit_$("wait", signal$), "Replacement draft edit failed")
                    const oldCommit$ = previousTarget$.commit_$(signal$)
                    const fresh$ = await previous$.reinitialize_$({...previous$.parameters$, main$: md_memory_object.adjust_value$(), text_end_$: undefined}, {ask_save$: false})
                    assert$(fresh$ && fresh$ !== previous$ && previous$.lifetime_signal_$.aborted, "Owned child replacement failed")
                    replacementGate$.release$()
                    assert$(!await oldCommit$ && !await previousTarget$.edit_$("late", signal$), "Disposed predecessor accepted late edit/commit")
                    if (!fresh$) throw new Error("Fresh child unavailable")
                    const freshTarget$ = await editorTarget$(fresh$, signal$)
                    assert$(freshTarget$ && freshTarget$ !== previousTarget$ && fresh$.text$ === "", "Replacement reused old renderer/data")
                    assert$(await press$(fresh$, fresh$.items$.Close$, signal$), "Replacement cleanup failed")

                    const foreign$ = await open$(), expectedIdentity$ = {}, foreignActor$ = new AbortController()
                    const foreignAcquisition$ = acquire$(home$, expectedIdentity$, foreignActor$.signal)
                    foreignActor$.abort()
                    assert$(await foreignAcquisition$ === undefined && foreign$.text$ === "" && !foreign$.modified$, "Foreign child was acquired/mutated")
                    assert$(await press$(foreign$, foreign$.items$.Close$, signal$), "Foreign fixture cleanup failed")
                    assert$(!home$.visible_child_$ && !home$.layout_states_$.blocked$, "Fixture left owned forms/locks")
                    home$.result$ = "PASS ordinary child scalar/awaited Save/OK; nested Cancel/No; blocked parent; initializer/validation cancellation; pending-save reset refusal; replacement; foreign identity; no stale actions"
                } finally { removeDispose$(); actor$.abort() }
            }
            return <Form$><Bar$ auto_fill$={false} hide_all_actions$>
                <Run$ command$={sys_ui_form_command.adjust_value$({title$: "Run ordinary child checks", action$: () => {
                    home$.result$ = "Running"; void exercise$().catch(error$ => { home$.result$ = `FAIL ${error$ instanceof Error ? error$.message : String(error$)}` })
                }})}/>
                <Open$ command$={sys_ui_form_command.adjust_value$({title$: "Open ordinary child", action$: () => { void Editor$.open_$(opening$(home$, nextParameters$)) }})}/>
            </Bar$><Result$ title$={path_$.result$}/></Form$>
        }
        static spec_$ = {
            staticFieldValues$: () => ({code$: 31621, description$: "Ordinary child form checks", main_home_form$: true} satisfies SpecStatic<typeof Home$>),
            instanceFields$: () => ({result$: {role: attr_scalar, type: sys_string, code$: 1}} satisfies SpecFields<typeof Home$>),
        } satisfies MdModelClassSpec<typeof Home$>
    }
    class Configuration$ extends md_metadata {
        static spec_$ = {
            staticFieldValues$: () => ({code$: 31620, schema_name$: schemaName$, description$: "Ordinary child interaction fixture"} satisfies SpecStatic<typeof Configuration$>),
            children$: () => [Home$, Editor$],
        } satisfies MdModelClassSpec<typeof Configuration$>
    }
    const Manager$ = app_manager.Launcher$()
    authLaunchApp(context$ => <Manager$ application_context$={context$} classes$={[Configuration$]}/>)
}
