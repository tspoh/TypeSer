import {commandCategory$, commandField$, commandGroup$, commandMode$, commandTitle$, commandTrigger$, commandTypes$, configurationCommands$, metadataIs$, relatedLists$} from "src/platform/metadata/configuration-commands"
import {md_persistent, sys_command_group, sys_command_group_category, sys_command_parameter_usage_mode,
    type attr_field, type CommandContext$, type Md_command, type Md_root} from "src/platform/metadata/metadata"
import {typeAllows$, TypeCapability, type CapabilityRequirement$} from "./live-capabilities"
import {listPresentation$} from "src/platform/metadata/metadata-representations"
import {callCustomTrigger$} from "src/platform/runtime/custom-trigger-runtime"
import {isRef$, type Ref} from "src/platform/runtime/impl-ref"
import type {ApplicationContext$} from "src/platform/runtime/application-context"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"
import type {Sys_ui_default_list_parameters} from "src/platform/ui/form/system-forms"
import {referenceWindow$} from "src/platform/ui/form/reference-tools"
import {withObjectCommandErrors$} from "src/platform/ui/form/standard-object-actions"
import {parseShortcut$} from "src/platform/ui/common/shortcut"
import {sys_ui_form_command, type Sys_ui_auto_command_group} from "src/platform/ui/model/ui-items"

type CommandSelection$ = () => readonly Ref<md_persistent>[]
type CommandManager$ = RuntimeForm<any> & {parameters$: {classes$?: readonly Md_root[], application_context$?: ApplicationContext$}}
function managerFor$(form$: RuntimeForm<any>) {
    return form$.layout_states_$.manager$ as CommandManager$ | undefined
}

export function formCommandContext$(form$: RuntimeForm<any>): CommandContext$ {
    return {form$, application$: managerFor$(form$)?.parameters$.application_context$}
}

export function formCommands$(form$: RuntimeForm<any>) {
    const manager$ = managerFor$(form$)
    const root$: Md_root | undefined = manager$?.parameters$.classes$?.[0]
    if (!root$ || !manager$) return []
    return manager$.configuration_commands_$ ??= configurationCommands$(root$)
}

export function commandRequirement$(command$: Md_command): CapabilityRequirement$ {
    return {command$: command$.code$, ...(command$.creation_target$ ? {type$: command$.creation_target$.code$, mask$: TypeCapability.create}
        : command$.list_target$ ? {type$: command$.list_target$.code$, mask$: TypeCapability.view} : {})}
}

export function commandAvailable$(command$: Md_command, context$: CommandContext$, refs$: readonly Ref<md_persistent>[]) {
    const form$ = context$.form$
    if (form$.lifetime_signal_$.aborted || command$.visible_for$?.(context$) === false || !typeAllows$(form$,commandRequirement$(command$))) return false
    const types$ = commandTypes$(command$), mode$ = commandMode$(command$, types$)
    if ((mode$ === sys_command_parameter_usage_mode.independent$ ? refs$.length !== 0 :
        mode$ === sys_command_parameter_usage_mode.multi_row$ ? refs$.length === 0 : refs$.length !== 1) ||
        refs$.some(ref$ => !isRef$(ref$) || ref$ === ref$.metadata_$.empty_value_$ || !types$.some(type$ => ref$ instanceof type$))) return false
    return !command$.modifies_data$ || (!form$.Form$.read_only$ && !form$.parameters$.read_only$ &&
        !form$.capability_read_only_$?.() && context$.application$?.can_write_command_$?.(command$, refs$) === true)
}

function openCommandList$(form$: RuntimeForm<any>, type$: Md_root, title$: string, field$?: attr_field, refs$: readonly Ref<md_persistent>[] = []) {
    const list$ = managerFor$(form$)?.form_class_$.standard_forms_$?.sys_ui_default_list
    if (!list$) throw new Error("The standard list form is unavailable")
    const parameters$: Sys_ui_default_list_parameters = {...referenceWindow$(form$), list_class$: type$, title$: title$,
        read_only$: form$.Form$.read_only$ === true || form$.parameters$.read_only$ === true, reference_filter_$: field$ && refs$.length ? {field$, refs$: [...refs$]} : undefined}
    return list$.open_$(parameters$)
}

export async function runConfigurationCommand$(command$: Md_command, context$: CommandContext$, refs$: readonly Ref<md_persistent>[]) {
    if (!commandAvailable$(command$, context$, refs$)) return
    const form$ = context$.form$, mode$ = commandMode$(command$)
    const parameter$ = mode$ === sys_command_parameter_usage_mode.multi_row$ ? Object.freeze([...refs$]) : refs$[0]
    await withObjectCommandErrors$(form$, async () => {
        if (commandGroup$(command$) === sys_command_group.print$ && form$.modified$)
            throw new Error("Save the changes before printing this document.")
        if (command$.list_target$) {
            await openCommandList$(form$, command$.list_target$, commandTitle$(command$),
                commandField$(command$.list_target$, command$.filter_field_id$), refs$)
            return
        }
        const trigger$ = commandTrigger$(command$)
        if (trigger$?.in_type$ && trigger$.out_type$) {
            const field$ = commandField$(trigger$.in_type$, command$.trigger_field_id$)
            const input$ = trigger$.in_type$.adjust_value$(field$ ? {[field$.name$]: parameter$} : {})
            const result$ = await callCustomTrigger$(trigger$ as typeof trigger$ & {
                in_type$: NonNullable<typeof trigger$.in_type$>, out_type$: NonNullable<typeof trigger$.out_type$>}, input$)
            if (!result$.ok) throw new Error(result$.messages$.map(message$ => message$.text$).join("\n"))
            return
        }
        if (!command$.execute$) throw new Error(`Command has no handler: ${commandTitle$(command$)}`)
        // The metadata and the actual references have both been checked at this erased dispatch boundary.
        const main$ = command$.modifies_data$ && form$.parameters$.main$ instanceof md_persistent ? form$.parameters$.main$ : undefined
        const before$ = main$ && JSON.stringify(main$.toJSON())
        await command$.execute$(parameter$ as never, context$)
        if (main$ && before$ !== JSON.stringify(main$.toJSON())) form$.modified$ = true
    })
}

export function configurationCommandGroups$(form$: RuntimeForm<any>, source$: Md_root, selection$: CommandSelection$,
    {current$ = selection$, includeRelated$ = false, mode$, readOnly$}: {current$?: CommandSelection$, includeRelated$?: boolean, mode$?: sys_command_parameter_usage_mode, readOnly$?: boolean} = {}): Sys_ui_auto_command_group[] {
    const context$ = formCommandContext$(form$)
    const groups$ = new Map<string, {key$: string, title$: string, print_group_$?: boolean, options$: Sys_ui_auto_command_group["options$"][number][]}>()
    const groupFor$ = (key$: string, title$: string, print_group_$ = false) => {
        let group$ = groups$.get(key$)
        if (!group$) groups$.set(key$, group$ = {key$, title$, print_group_$, options$: []})
        return group$
    }
    for (const command$ of formCommands$(form$)) {
        const category$ = commandCategory$(command$)
        if (readOnly$ && command$.modifies_data$ || mode$ && commandMode$(command$) !== mode$) continue
        if (category$ !== sys_command_group_category.form_command_bar$ && !(includeRelated$ && category$ === sys_command_group_category.form_navigation$)) continue
        if (command$.visible_for$?.(context$) === false || !typeAllows$(form$,commandRequirement$(command$))) continue
        if (!commandTypes$(command$).some(type$ => metadataIs$(source$, type$))) continue
        const group$ = commandGroup$(command$)
        const key$ = group$ ? `group-${group$.metadata_$.code$}-${group$.predefined_name$}` : "commands"
        const refs$ = commandMode$(command$) === sys_command_parameter_usage_mode.multi_row$ ? selection$ : current$
        groupFor$(key$, group$?.description$ || "Commands", group$ === sys_command_group.print$).options$.push({
            key$: String(command$.code$), disabled$: !commandAvailable$(command$, context$, refs$()),
            command$: sys_ui_form_command.adjust_value$({modifies_stored_data$: command$.modifies_data$, required_capability$: commandRequirement$(command$), title$: command$.title_for$?.(context$) ?? commandTitle$(command$), tooltip$: command$.tooltip$,
                shortcut$: command$.shortcut$ ? parseShortcut$(command$.shortcut$) : undefined,
                picture$: command$.picture$ ? {icon$: command$.picture$} : undefined,
                action$: () => runConfigurationCommand$(command$, context$, refs$())}),
        })
    }
    const root$: Md_root | undefined = managerFor$(form$)?.parameters$.classes$?.[0]
    if (includeRelated$ && root$) {
        for (const {type$, field$} of relatedLists$(root$, source$)) {
            const required$ = {type$: type$.code$, mask$: TypeCapability.view}
            if (!typeAllows$(form$,required$)) continue
            const title$ = listPresentation$(type$), group$ = sys_command_group.go_to$
            groupFor$(`group-${group$.metadata_$.code$}-${group$.predefined_name$}`, group$.description$).options$.push({
                key$: `related-${type$.code$}`, disabled$: !current$().length,
                command$: sys_ui_form_command.adjust_value$({title$, required_capability$: required$, action$: () => {
                    const ref$ = current$()[0]
                    if (ref$) return withObjectCommandErrors$(form$, async () => openCommandList$(form$, type$, title$, field$, [ref$]))
                }}),
            })
        }
    }
    return [...groups$.values()].filter(group$ => group$.options$.some(option$ => !option$.disabled$))
}

export function objectCommandGroups$(form$: RuntimeForm<any>) {
    const object$ = form$.parameters$.main$
    if (!(object$ instanceof md_persistent) || form$.embedded_object_$) return []
    return configurationCommandGroups$(form$, object$.metadata_$, () => {
        const ref$ = object$.ref$
        return isRef$(ref$) && ref$ !== object$.metadata_$.empty_value_$ ? [ref$] : []
    }, {includeRelated$: true})
}
