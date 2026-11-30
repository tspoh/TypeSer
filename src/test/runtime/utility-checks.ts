import {md_accumulation_register, md_catalog, md_document, md_independent_info_register, md_info_register, md_turnover_register} from "typeser"
import {formCommand$, standardObjectCommand$, withObjectCommandErrors$} from "typeser/commands"
import {isEmptyRef$, sameRef$, refGuid$} from "typeser/ref"
import {errorMessage$, isRegisterClass$, isSubtype$, listen$, stopEvent$} from "typeser/utils"
import {app_user} from "../../../solutions.demo/empty_template/md"
import {PROXY_PATH, STORE_PATH} from "src/platform/core/constants"
import {proxyPath$, storeOf$} from "src/platform/core/helpers"

export async function checkPlatformUtilities$(): Promise<string[]> {
    const passed$: string[] = []
    function check$(value$: unknown, label$: string) {
        if (!value$) throw new Error(label$)
        passed$.push(label$)
    }

    class DerivedRegister$ extends md_info_register {}
    check$(isSubtype$(app_user, md_catalog) && isSubtype$(md_catalog, md_catalog), "subtype and base class")
    check$(!isSubtype$(null, md_catalog) && !isSubtype$(undefined, md_catalog) && !isSubtype$(app_user, md_document), "missing or unrelated type")
    check$([md_info_register, DerivedRegister$, md_independent_info_register, md_accumulation_register, md_turnover_register].every(isRegisterClass$), "four register families and their subclasses")
    check$(!isRegisterClass$(app_user) && !isRegisterClass$(undefined), "nonregister metadata")
    check$(errorMessage$(new TypeError("invalid"), "fallback") === "invalid", "native error message")
    check$(errorMessage$("rejected") === "rejected" && errorMessage$(null, "offline") === "offline", "thrown values and fallback")

    const target$ = new EventTarget()
    const options$ = {capture: false}
    let calls$ = 0
    function cancel$(event$: Event) {
        calls$++
        stopEvent$(event$)
    }
    const detach$ = listen$(target$, "apply", cancel$, options$)
    const event$ = new Event("apply", {cancelable: true})
    check$(!target$.dispatchEvent(event$) && event$.defaultPrevented && event$.cancelBubble, "cancel default and stop propagation")
    options$.capture = true
    detach$()
    detach$()
    target$.dispatchEvent(new Event("apply"))
    check$(calls$ === 1, "listener cleanup uses original capture flag")
    const controller$ = new AbortController()
    listen$(target$, "abortable", cancel$, {signal: controller$.signal})
    controller$.abort()
    target$.dispatchEvent(new Event("abortable"))
    check$(calls$ === 1, "listener respects abort signal")

    const empty$ = app_user.getRef$()
    const user$ = app_user.getRef$(1)
    const draft$ = app_user.adjust_value$({ref$: refGuid$(user$)})
    check$(isEmptyRef$(undefined) && isEmptyRef$(null) && isEmptyRef$(empty$) && !isEmptyRef$(user$), "absent, typed-empty and populated references")
    check$(refGuid$(empty$) === empty$.ref_guid_$ && refGuid$(undefined) === undefined, "typed empty UUID and absent UUID")
    check$(sameRef$(draft$, user$) && refGuid$(draft$) === user$.ref_guid_$, "object and its reference")
    check$(sameRef$(undefined, null) && !sameRef$(undefined, empty$), "absent versus typed empty")
    check$(!sameRef$(empty$, md_catalog.getRef$()) && !sameRef$(user$, app_user.getRef$(2)), "references of different metadata or identity")

    const path$ = ["header$", "quantity$"]
    const store$ = {quantity$: 3}
    check$(proxyPath$({[PROXY_PATH]: path$}) === path$ && proxyPath$(null) === undefined && proxyPath$(false) === undefined, "hidden path access")
    check$(storeOf$({[STORE_PATH]: store$}) === store$, "typed symbol storage")
    let applied$ = ""
    const command$ = formCommand$("Apply", () => { applied$ = "yes" }, {tooltip$: "Apply changes", modifies_stored_data$: true})
    check$(command$.title$ === "Apply" && command$.tooltip$ === "Apply changes" && command$.modifies_stored_data$, "command options materialize")
    command$.action$?.({item$: command$, command_source$: undefined, current_source$: undefined})
    check$(applied$ === "yes", "materialized action executes")
    const standard$ = standardObjectCommand$("Open", undefined, "Ctrl+Enter", true)
    check$(standard$.shortcut$.ctrl$ && standard$.shortcut$.key$ === "Enter", "standard command shortcut")
    check$(await withObjectCommandErrors$(undefined, async () => 42) === 42, "object command result")
    return passed$
}
