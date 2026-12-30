import {isSubtype$} from "src/platform/core/utils"
import {metadataPathFieldByCode$} from "src/platform/metadata/impl-attr"
import {
    attr_field, attr_ref, attr_ref_list, attr_ref_union, attr_ref_union_list, attr_scalar_ref_union, attr_standard, md_accounting_register, md_accumulation_register, md_catalog, md_command, md_command_group,
    md_info_register, md_independent_info_register, md_persistent, md_root, md_trigger, md_turnover_register, md_union,
    sys_command_group, sys_command_group_category, sys_command_parameter_usage_mode, sys_trigger_type,
    type Md_command, type Md_persistent, type Md_root,
} from "src/platform/metadata/metadata"

export {isSubtype$ as metadataIs$} from "src/platform/core/utils"

export function commandTypes$(command$: Md_command, owner$ = command$.parent_$): Md_persistent[] {
    const explicit$ = [...command$.parameter_types$].map(row$ => row$.value$)
    return explicit$.length || !owner$ || !isSubtype$(owner$, md_persistent) ? explicit$ : [owner$ as Md_persistent]
}

/** A command is reachable only when its owner, targets and handler are available on this site. */
export function commandSiteDependencies$(command$: Md_command, owner$: Md_root | undefined,
    hasType$: (type$: Md_root) => boolean, hasTrigger$: (trigger$: md_trigger) => boolean) {
    const trigger$ = commandTrigger$(command$)
    return (!owner$ || hasType$(owner$)) && commandTypes$(command$, owner$).every(hasType$) &&
        (!command$.creation_target$ || hasType$(command$.creation_target$)) && (!command$.list_target$ || hasType$(command$.list_target$)) && (!trigger$ || hasTrigger$(trigger$))
}

export function commandMode$(command$: Md_command, types$ = commandTypes$(command$)) {
    const mode$ = command$.parameter_usage_mode$
    return mode$ === sys_command_parameter_usage_mode.empty_value_$ || !mode$
        ? types$.length ? sys_command_parameter_usage_mode.single_row$ : sys_command_parameter_usage_mode.independent$ : mode$
}

export function commandGroup$(command$: Md_command) {
    const group$ = command$.group$
    return group$ instanceof md_command_group && group$ !== group$.metadata_$.empty_value_$ ? group$ : undefined
}

export function commandTrigger$(command$: Md_command) {
    const trigger$ = command$.custom_trigger$
    return trigger$ instanceof md_trigger && trigger$ !== trigger$.metadata_$.empty_value_$ ? trigger$ : undefined
}

export function commandCategory$(command$: Md_command) {
    return commandGroup$(command$)?.category$ ?? (commandMode$(command$) === sys_command_parameter_usage_mode.independent$
        ? sys_command_group_category.navigation$ : sys_command_group_category.form_command_bar$)
}

export function commandTitle$(command$: Md_command) {
    return command$.representation$ || command$.description$ || command$.name$
}

export function configurationCommands$(configuration$: Md_root): Md_command[] {
    return Object.values(configuration$.children).flatMap(type$ =>
        type$.prototype instanceof md_command ? [type$ as Md_command] :
            type$.prototype instanceof md_persistent ? Object.values(type$.children).filter(child$ =>
                child$.prototype instanceof md_command) as Md_command[] : [])
}

export function commandField$(type$: Md_root, id$: number) {
    return id$ ? metadataPathFieldByCode$(type$, id$) : undefined
}

export function fieldAcceptsReference$(field$: attr_field, type$: Md_root) {
    if (!(field$ instanceof attr_ref || field$ instanceof attr_standard || field$ instanceof attr_ref_union ||
        field$ instanceof attr_scalar_ref_union || field$ instanceof attr_ref_list || field$ instanceof attr_ref_union_list)) return false
    const target$ = field$.value_type$
    if (typeof target$ !== "function") return false
    const members$ = isSubtype$(target$, md_union) ? (target$ as typeof md_union).types_$ : [target$]
    return members$.some(member$ => isSubtype$(type$, member$))
}

export function commandFieldAccepts$(command$: Md_command, field$: attr_field, trigger$: boolean, types$ = commandTypes$(command$)) {
    const expectsList$ = trigger$ && commandMode$(command$, types$) === sys_command_parameter_usage_mode.multi_row$
    return types$.length > 0 && expectsList$ === (field$ instanceof attr_ref_list || field$ instanceof attr_ref_union_list) &&
        types$.every(type$ => fieldAcceptsReference$(field$, type$))
}

export function isCommandListTarget$(type$: Md_root) {
    return [md_persistent, md_info_register, md_independent_info_register, md_accumulation_register, md_turnover_register, md_accounting_register]
        .some(base$ => type$.prototype instanceof base$)
}

/** Check the command contract before emitting it into a site. */
export function validateCommand$(command$: Md_command, owner$ = command$.parent_$) {
    const types$ = commandTypes$(command$, owner$), mode$ = commandMode$(command$, types$)
    const independent$ = mode$ === sys_command_parameter_usage_mode.independent$
    const group$ = commandGroup$(command$), target$ = command$.list_target$, trigger$ = commandTrigger$(command$)
    const fail$ = (reason$: string): never => {throw new Error(`${command$.name}: ${reason$}`)}
    if (command$.creation_target$ && target$) fail$("Choose either a creation target or a list target")
    if (group$ === sys_command_group.create_based_on$ && !command$.creation_target$)
        fail$("Choose the persistent type created by this command")
    if (command$.creation_target$ && !isSubtype$(command$.creation_target$, md_persistent))
        fail$("Create based on requires a persistent target")
    if (types$.some(type$ => !isSubtype$(type$, md_persistent)) ||
        independent$ !== (types$.length === 0)) fail$("Parameter types must match the command usage mode")
    if (group$ && (group$.category$ === sys_command_group_category.empty_value_$ ||
        independent$ !== (group$.category$ === sys_command_group_category.navigation$))) fail$("Group category does not match command parameters")
    if (Number(!!target$) + Number(!!trigger$) + Number(typeof command$.execute$ === "function") !== 1)
        fail$("Choose one list target, custom trigger or execute$ handler")
    if (target$) {
        if (!isCommandListTarget$(target$)) fail$("Choose a persistent list or register")
        const field$ = commandField$(target$, command$.filter_field_id$)
        if (independent$ ? !!command$.filter_field_id$ : !field$ || !commandFieldAccepts$(command$, field$, false, types$))
            fail$("List filter must accept every command parameter type")
    }
    if (trigger$) {
        if (trigger$.trigger_type$ !== sys_trigger_type.custom_trigger$ || !trigger$.in_type$ || !trigger$.out_type$) fail$("Choose a published CustomTrigger")
        const field$ = commandField$(trigger$.in_type$!, command$.trigger_field_id$)
        if (independent$ ? !!command$.trigger_field_id$ : !field$ || !commandFieldAccepts$(command$, field$, true, types$))
            fail$("Trigger input field must accept the command parameter")
    }
}

export function relatedLists$(configuration$: Md_root, source$: Md_root) {
    return Object.values(configuration$.children).flatMap(type$ => {
        const field$ = type$.prototype instanceof md_catalog ? type$.fields_$.owner$ :
            [md_info_register, md_accumulation_register, md_turnover_register, md_accounting_register].some(base$ => type$.prototype instanceof base$)
                ? type$.fields_$.recorder$ : undefined
        return field$ && fieldAcceptsReference$(field$, source$) ? [{type$, field$}] : []
    })
}

export function serviceCommand$(command$: Md_command) {
    return commandCategory$(command$) === sys_command_group_category.navigation$ &&
        (commandGroup$(command$) === sys_command_group.service$ ||
            !commandGroup$(command$) && command$.sub_system$ === command$.sub_system$?.metadata_$.empty_value_$)
}
