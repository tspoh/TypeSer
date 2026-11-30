import {configurationRequestContext$} from "src/platform/runtime/configuration-version"
import {fetchPost} from "src/platform/core/helpers"
import {md_memory_object, md_trigger, sys_trigger_type} from "src/platform/metadata/metadata"
import type {Sys_ui_operation_message} from "src/platform/ui/contracts/types-ui-events"
import {decodeOperationMessages$} from "src/platform/runtime/operation-messages"
import {normalizeServerTemporalJson$} from "src/platform/runtime/server-temporal-wire"
import {metadataTypeRoot$} from "src/platform/metadata/impl-attr"
import {applyPreparedReferencePresentations$, prepareReferencePresentations$} from "src/platform/runtime/reference-presentation-runtime"

export type CustomTriggerContract$<
    Input$ extends typeof md_memory_object = typeof md_memory_object,
    Output$ extends typeof md_memory_object = typeof md_memory_object,
> = md_trigger & {
    readonly in_type$: Input$
    readonly out_type$: Output$
}

export type CustomTriggerResult$<Output$ extends typeof md_memory_object> =
    | {readonly ok: 1; readonly data: InstanceType<Output$>; readonly msg: readonly string[]; readonly messages$: readonly Sys_ui_operation_message[]}
    | {readonly ok: 0; readonly data: null; readonly msg: readonly string[]; readonly messages$: readonly Sys_ui_operation_message[]}

function customTriggerMessages$(response$: Record<string, unknown>) {
    const messages$ = Array.isArray(response$.msg)
        ? response$.msg.filter((value$): value$ is string => typeof value$ === "string")
        : []
    if (typeof response$.er === "string" && response$.er) messages$.push(`e:${response$.er}`)
    return messages$
}

export async function callCustomTrigger$<
    Input$ extends typeof md_memory_object,
    Output$ extends typeof md_memory_object,
>(
    trigger$: CustomTriggerContract$<Input$, Output$>,
    value$: InstanceType<Input$>,
    options$: {operation_id$?: string} = {},
): Promise<CustomTriggerResult$<Output$>> {
    const failed$ = (message$: string, debug$?: unknown, messages$: readonly string[] = []): CustomTriggerResult$<Output$> => {
        const msg$ = [
            ...messages$,
            `e:${message$}`,
            ...(debug$ === undefined ? [] : [`d:${debug$ instanceof Error ? debug$.stack ?? debug$.message : String(debug$)}`]),
        ]
        return {ok: 0, data: null, msg: msg$, messages$: decodeOperationMessages$({msg: msg$})}
    }

    try {
        if (!(trigger$ instanceof md_trigger) || trigger$.trigger_type$ !== sys_trigger_type.custom_trigger$) {
            return failed$("callCustomTrigger$ expects CustomTrigger metadata")
        }
        const triggerId$ = Number(trigger$.code$)
        if (!Number.isSafeInteger(triggerId$) || triggerId$ <= 0) {
            return failed$(`CustomTrigger ${trigger$.predefined_name$} has no published positive code$`)
        }
        const inputType$ = trigger$.in_type$
        const outputType$ = trigger$.out_type$
        if (inputType$ === md_memory_object || !(inputType$.prototype instanceof md_memory_object) ||
            outputType$ === md_memory_object || !(outputType$.prototype instanceof md_memory_object)) {
            return failed$(`CustomTrigger ${trigger$.predefined_name$} has invalid input/output metadata`)
        }
        if (!(value$ instanceof inputType$)) {
            return failed$(`CustomTrigger ${trigger$.predefined_name$} input must be ${inputType$.name}`)
        }
        const inputJson$ = value$.toJSON("0")
        if (!inputJson$ || typeof inputJson$ !== "object" || Array.isArray(inputJson$)) {
            return failed$(`CustomTrigger ${trigger$.predefined_name$} input must serialize to an ID-mode object`)
        }
        const response$ = await fetchPost<Record<string, unknown>>("runtime/custom_trigger", {
            trigger_id: triggerId$,
            value: inputJson$,
            ...(options$.operation_id$ ? {operation_id: options$.operation_id$} : {}),
        }, configurationRequestContext$(inputType$)) as Record<string, unknown>
        const messages$ = customTriggerMessages$(response$)
        const decodedMessages$ = decodeOperationMessages$({msg: messages$})
        if (response$.ok !== 1) {
            return {
                ok: 0,
                data: null,
                msg: messages$.length ? messages$ : ["e:CustomTrigger call failed"],
                messages$: messages$.length ? decodedMessages$
                    : [{text$: "CustomTrigger call failed", level$: "error"}],
            }
        }
        const data$ = response$.data
        if (!data$ || typeof data$ !== "object" || Array.isArray(data$)) {
            return failed$(`CustomTrigger ${trigger$.predefined_name$} response data must be an ID-mode object`, undefined, messages$)
        }
        try {
            const references$ = prepareReferencePresentations$(response$.refs ?? [], metadataTypeRoot$(outputType$), `CustomTrigger ${trigger$.predefined_name$}`)
            const materialized$ = outputType$.adjust_value$(normalizeServerTemporalJson$(outputType$, data$, `CustomTrigger ${trigger$.predefined_name$}`) as never) as InstanceType<Output$>
            if (!(materialized$ instanceof outputType$)) {
                return failed$(`CustomTrigger ${trigger$.predefined_name$} response was not materialized as ${outputType$.name}`, undefined, messages$)
            }
            applyPreparedReferencePresentations$(references$)
            return {ok: 1, data: materialized$, msg: messages$, messages$: decodedMessages$}
        } catch (error$) {
            return failed$(`CustomTrigger ${trigger$.predefined_name$} response materialization failed`, error$, messages$)
        }
    } catch (error$) {
        return failed$("CustomTrigger call failed", error$)
    }
}
